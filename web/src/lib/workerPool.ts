import AnalysisWorker from '../workers/analysis.worker.ts?worker';
import { executeWasmOperation } from './wasmOps';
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
  type: string;
  payload: Record<string, unknown>;
  resolve: (val: any) => void;
  reject: (err: Error) => void;
}

let workersUnsupported = false;

async function runDirectWasm<T>(type: string, payload: Record<string, unknown>): Promise<T> {
  const { result } = await executeWasmOperation(type, payload);
  return result as T;
}

class WasmWorkerClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, PendingTask>();
  private broken = false;

  constructor(private onFatal?: () => void) {
    this.worker = new AnalysisWorker();
    this.worker.onmessage = (ev: MessageEvent) => {
      const { id, ok, result, error } = ev.data;
      const task = this.pending.get(id);
      if (!task) return;
      this.pending.delete(id);
      if (ok) task.resolve(result);
      else task.reject(new Error(error || 'Error en Web Worker WASM'));
    };
    this.worker.onerror = (err) => {
      console.warn(
        'Web Worker WASM no disponible en este navegador; cambiando automáticamente a ejecución directa WASM.',
        err.message || err
      );
      this.broken = true;
      workersUnsupported = true;
      this.onFatal?.();
      try {
        this.worker.terminate();
      } catch {}

      const tasks = Array.from(this.pending.values());
      this.pending.clear();
      for (const task of tasks) {
        runDirectWasm(task.type, task.payload).then(task.resolve, task.reject);
      }
    };
  }

  call<T>(type: string, payload: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
    if (this.broken || workersUnsupported) {
      return runDirectWasm<T>(type, payload);
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { type, payload, resolve, reject });
      try {
        this.worker.postMessage({ id, type, payload }, transfer);
      } catch (err) {
        this.pending.delete(id);
        workersUnsupported = true;
        this.broken = true;
        this.onFatal?.();
        runDirectWasm<T>(type, payload).then(resolve, reject);
      }
    });
  }

  terminate() {
    try {
      this.worker.terminate();
    } catch {}
    for (const [, p] of this.pending) {
      p.reject(new Error('Ejecución cancelada por el usuario'));
    }
    this.pending.clear();
  }
}

let sharedWorker: WasmWorkerClient | null = null;
function callWasm<T>(type: string, payload: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  if (workersUnsupported || typeof Worker === 'undefined') {
    return runDirectWasm<T>(type, payload);
  }
  try {
    if (!sharedWorker) {
      sharedWorker = new WasmWorkerClient(() => {
        sharedWorker = null;
      });
    }
    return sharedWorker.call<T>(type, payload, transfer);
  } catch {
    workersUnsupported = true;
    sharedWorker = null;
    return runDirectWasm<T>(type, payload);
  }
}

export function computeGeneticDiversityWasm(input: GenotypeInput): Promise<GeneticDiversitySummary> {
  return callWasm('GENETIC_DIVERSITY', { input });
}

export function runFastEmWasm(input: GenotypeInput, k: number, maxIters = 120, seed = 42): Promise<McmcRunResult> {
  return callWasm('RUN_FAST_EM', { input, k, maxIters, seed });
}

export function computeEvannoConsensusWasm(
  runs: McmcRunResult[],
  popNames: string[],
  popIndices: number[],
  popLats: number[],
  selectedK = 0
): Promise<ConsensusResult> {
  return callWasm('EVANNO_CONSENSUS', {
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
  return callWasm('COMPUTE_EOO_AOO', {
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
  return callWasm('COMPUTE_BIODIVERSITY', {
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
  return callWasm('ANALYZE_BUFFER_RASTER', payload);
}

export function analyzeBufferRasterLutWasm(payload: {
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
  classLut: Uint8Array;
}): Promise<any> {
  return callWasm('ANALYZE_BUFFER_RASTER_LUT', payload);
}

export function analyzeBufferHansenGfcWasm(payload: {
  treecover2000: Uint8Array;
  lossyear: Uint8Array;
  width: number;
  height: number;
  winXmin: number;
  winYmin: number;
  winXmax: number;
  winYmax: number;
  centerLon: number;
  centerLat: number;
  radiusM: number;
  canopyThresholdPct?: number;
  endYearOffset?: number;
}): Promise<any> {
  return callWasm('ANALYZE_BUFFER_HANSEN_GFC', payload);
}

export function renderMapBiomasRgbaWasm(
  lulcIni: Uint8Array,
  lulcFin: Uint8Array,
  fuegoFreq: Uint8Array | undefined,
  mode: 0 | 1
): Promise<Uint8Array> {
  return callWasm('RENDER_MAPBIOMAS_RGBA', {
    lulcIni,
    lulcFin,
    fuegoFreq,
    mode,
  });
}

export function renderMapBiomasRgbaLutWasm(
  lulcIni: Uint8Array,
  lulcFin: Uint8Array,
  fuegoFreq: Uint8Array | undefined,
  classLut: Uint8Array,
  mode: 0 | 1 | 2 | 3 | 4 | 5
): Promise<Uint8Array> {
  return callWasm('RENDER_MAPBIOMAS_RGBA_LUT', {
    lulcIni,
    lulcFin,
    fuegoFreq,
    classLut,
    mode,
  });
}

export function projectUtmWasm(coords: Float64Array, zone: number, isSouth = true): Promise<Float64Array> {
  return callWasm('PROJECT_UTM', { coords, zone, isSouth });
}

export function projectUtmSouthWasm(coords: Float64Array, zone: 18 | 19): Promise<Float64Array> {
  return projectUtmWasm(coords, zone, true);
}

export interface ParallelMcmcProgress {
  completed: number;
  total: number;
  lastRun?: McmcRunResult;
  workersUsed: number;
}

/**
 * Ejecuta una grilla completa K = kMin..kMax × nReps en paralelo sobre un pool de Web Workers Rust/WASM
 * (con respaldo automático en hilo principal si el navegador bloquea Module Workers).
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
    locprior?: boolean;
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
        locprior: Boolean(params.locprior),
        alpha_init: params.alphaInit,
        lambda: params.lambda,
        seed: seedBase,
        replicate_id: rep,
      });
      seedBase += 7919;
    }
  }

  const results: McmcRunResult[] = [];
  let completed = 0;

  if (workersUnsupported || typeof Worker === 'undefined') {
    onProgress?.({ completed: 0, total: jobs.length, workersUsed: 1 });
    for (const cfg of jobs) {
      if (abortSignal?.aborted) throw new Error('Corrida bayesiana cancelada.');
      const res = await runDirectWasm<McmcRunResult>('RUN_MCMC', { input, config: cfg });
      results.push(res);
      completed++;
      onProgress?.({ completed, total: jobs.length, lastRun: res, workersUsed: 1 });
      await new Promise((r) => setTimeout(r, 0));
    }
    return results;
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

  let nextJobIdx = 0;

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
            workersUsed: workersUnsupported ? 1 : poolSize,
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
