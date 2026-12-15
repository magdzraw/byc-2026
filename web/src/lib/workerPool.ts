import type {
  BiodiversityResult,
  ConsensusResult,
  EooAooResult,
  FloraRecord,
  GeneticDiversitySummary,
  GenotypeInput,
  McmcConfig,
  McmcRunResult,
} from '../types/models';

interface PendingTask {
  resolve: (val: any) => void;
  reject: (err: Error) => void;
}

class WasmWorkerClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, PendingTask>();

  constructor() {
    this.worker = new Worker(new URL('../workers/analysis.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker.onmessage = (ev: MessageEvent) => {
      const { id, ok, result, error } = ev.data;
      const task = this.pending.get(id);
      if (!task) return;
      this.pending.delete(id);
      if (ok) task.resolve(result);
      else task.reject(new Error(error || 'Error en Web Worker WASM'));
    };
    this.worker.onerror = (err) => {
      for (const [, p] of this.pending) {
        p.reject(new Error(err.message || 'Fallo crítico del Worker WASM'));
      }
      this.pending.clear();
    };
  }

  call<T>(type: string, payload: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, payload }, transfer);
    });
  }

  terminate() {
    this.worker.terminate();
    for (const [, p] of this.pending) {
      p.reject(new Error('Ejecución cancelada por el usuario'));
    }
    this.pending.clear();
  }
}

let sharedWorker: WasmWorkerClient | null = null;
function getMainWorker(): WasmWorkerClient {
  if (!sharedWorker) sharedWorker = new WasmWorkerClient();
  return sharedWorker;
}

export function computeGeneticDiversityWasm(input: GenotypeInput): Promise<GeneticDiversitySummary> {
  return getMainWorker().call('GENETIC_DIVERSITY', { input });
}

export function runFastEmWasm(input: GenotypeInput, k: number, maxIters = 120, seed = 42): Promise<McmcRunResult> {
  return getMainWorker().call('RUN_FAST_EM', { input, k, maxIters, seed });
}

export function computeEvannoConsensusWasm(
  runs: McmcRunResult[],
  popNames: string[],
  popIndices: number[],
  popLats: number[],
  selectedK = 0
): Promise<ConsensusResult> {
  return getMainWorker().call('EVANNO_CONSENSUS', {
    runs,
    popNames,
    popIndices,
    popLats,
    selectedK,
  });
}

export function computeEooAooWasm(
  points: { lon: number; lat: number }[],
  landMaskGeojson: string | null,
  aooSteps = 10,
  litGridM = 0
): Promise<EooAooResult> {
  return getMainWorker().call('COMPUTE_EOO_AOO', {
    points,
    landMaskGeojson,
    aooSteps,
    litGridM,
  });
}

export function computeBiodiversityWasm(
  focalPoints: { lon: number; lat: number }[],
  flora: FloraRecord[],
  hexRadiusM = 2500,
  bufferM = 7500,
  nMinReliable = 15
): Promise<BiodiversityResult> {
  return getMainWorker().call('COMPUTE_BIODIVERSITY', {
    focalPoints,
    flora,
    hexRadiusM,
    bufferM,
    nMinReliable,
  });
}

export function analyzeBufferRasterWasm(payload: {
  lulcBands: Uint8Array;
  nBands: number;
  fuegoBands?: Uint8Array;
  width: number;
  height: number;
  winXmin: number;
  winYmin: number;
  winXmax: number;
  winYmax: number;
  centerLon: number;
  centerLat: number;
  radiusM: number;
  dtYears: number;
}): Promise<any> {
  return getMainWorker().call('ANALYZE_BUFFER_RASTER', payload);
}

export function renderMapBiomasRgbaWasm(
  lulcIni: Uint8Array,
  lulcFin: Uint8Array,
  fuegoFreq: Uint8Array | undefined,
  mode: 0 | 1
): Promise<Uint8Array> {
  return getMainWorker().call('RENDER_MAPBIOMAS_RGBA', {
    lulcIni,
    lulcFin,
    fuegoFreq,
    mode,
  });
}

export function projectUtmSouthWasm(coords: Float64Array, zone: 18 | 19): Promise<Float64Array> {
  return getMainWorker().call('PROJECT_UTM', { coords, zone });
}

export interface ParallelMcmcProgress {
  completed: number;
  total: number;
  lastRun?: McmcRunResult;
  workersUsed: number;
}

/**
 * Ejecuta una grilla completa K = kMin..kMax × nReps en paralelo sobre un pool de Web Workers Rust/WASM.
 */
export async function runParallelBayesianGrid(
  input: GenotypeInput,
  params: {
    kMin: number;
    kMax: number;
    nReps: number;
    burnin: number;
    mcmcReps: number;
    correlatedFreqs: boolean;
    alphaInit: number;
    lambda: number;
  },
  onProgress?: (p: ParallelMcmcProgress) => void,
  abortSignal?: AbortSignal
): Promise<McmcRunResult[]> {
  const jobs: McmcConfig[] = [];
  let seedBase = 2026001;
  for (let k = params.kMin; k <= params.kMax; k++) {
    for (let rep = 1; rep <= params.nReps; rep++) {
      jobs.push({
        k,
        burnin: params.burnin,
        mcmc_reps: params.mcmcReps,
        thin: 10,
        correlated_freqs: params.correlatedFreqs,
        alpha_init: params.alphaInit,
        lambda: params.lambda,
        seed: seedBase,
        replicate_id: rep,
      });
      seedBase += 7919;
    }
  }

  const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const poolSize = Math.max(1, Math.min(hw, 8, jobs.length));
  const workers = Array.from({ length: poolSize }, () => new WasmWorkerClient());

  let aborted = false;
  const onAbort = () => {
    aborted = true;
    workers.forEach((w) => w.terminate());
  };
  abortSignal?.addEventListener('abort', onAbort, { once: true });

  const results: McmcRunResult[] = [];
  let nextJobIdx = 0;
  let completed = 0;

  try {
    onProgress?.({ completed: 0, total: jobs.length, workersUsed: poolSize });
    await Promise.all(
      workers.map(async (worker) => {
        while (!aborted) {
          const idx = nextJobIdx++;
          if (idx >= jobs.length) break;
          const res = await worker.call<McmcRunResult>('RUN_MCMC', {
            input,
            config: jobs[idx],
          });
          if (aborted) break;
          results.push(res);
          completed++;
          onProgress?.({
            completed,
            total: jobs.length,
            lastRun: res,
            workersUsed: poolSize,
          });
        }
      })
    );
    if (aborted) throw new Error('Corrida bayesiana cancelada.');
    return results;
  } finally {
    abortSignal?.removeEventListener('abort', onAbort);
    workers.forEach((w) => w.terminate());
  }
}
