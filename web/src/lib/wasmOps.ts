import init, {
  wasm_analyze_buffer_hansen_gfc,
  wasm_analyze_buffer_raster,
  wasm_analyze_buffer_raster_lut,
  wasm_compute_biodiversity,
  wasm_compute_eoo_aoo,
  wasm_evanno_consensus,
  wasm_genetic_diversity,
  wasm_project_utm,
  wasm_render_mapbiomas_rgba,
  wasm_render_mapbiomas_rgba_lut,
  wasm_run_fast_em,
  wasm_run_mcmc,
} from '../wasm/byc_core.js';
import wasmUrl from '../wasm/byc_core_bg.wasm?url';

let initialized = false;
let initPromise: Promise<void> | null = null;

export async function ensureWasmInit(): Promise<void> {
  if (initialized) return;
  if (!initPromise) {
    initPromise = init({ module_or_path: wasmUrl })
      .then(() => {
        initialized = true;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  await initPromise;
}

export async function executeWasmOperation(
  type: string,
  payload: Record<string, any>
): Promise<{ result: unknown; transfer: Transferable[] }> {
  await ensureWasmInit();
  let result: unknown;
  let transfer: Transferable[] = [];

  switch (type) {
    case 'GENETIC_DIVERSITY': {
      const resStr = wasm_genetic_diversity(JSON.stringify(payload.input));
      result = JSON.parse(resStr);
      break;
    }
    case 'RUN_MCMC': {
      const resStr = wasm_run_mcmc(
        JSON.stringify(payload.input),
        JSON.stringify(payload.config)
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'RUN_FAST_EM': {
      const resStr = wasm_run_fast_em(
        JSON.stringify(payload.input),
        payload.k,
        payload.maxIters ?? 120,
        BigInt(payload.seed ?? 42)
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'EVANNO_CONSENSUS': {
      const resStr = wasm_evanno_consensus(
        JSON.stringify(payload.runs),
        JSON.stringify(payload.popNames),
        JSON.stringify(payload.popIndices),
        JSON.stringify(payload.popLats),
        payload.selectedK ?? 0
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'COMPUTE_EOO_AOO': {
      const resStr = wasm_compute_eoo_aoo(
        JSON.stringify(payload.points),
        payload.landMaskGeojson ?? undefined,
        payload.aooSteps ?? 10,
        payload.litGridM ?? 0
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'COMPUTE_BIODIVERSITY': {
      const resStr = wasm_compute_biodiversity(
        JSON.stringify(payload.focalPoints),
        JSON.stringify(payload.flora),
        payload.hexRadiusM ?? 2500,
        payload.bufferM ?? 7500,
        payload.nMinReliable ?? 15
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'ANALYZE_BUFFER_RASTER': {
      const resStr = wasm_analyze_buffer_raster(
        payload.lulcBands,
        payload.nBands,
        payload.fuegoBands ?? undefined,
        payload.width,
        payload.height,
        payload.winXmin,
        payload.winYmin,
        payload.winXmax,
        payload.winYmax,
        payload.centerLon,
        payload.centerLat,
        payload.radiusM,
        payload.dtYears
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'ANALYZE_BUFFER_RASTER_LUT': {
      const resStr = wasm_analyze_buffer_raster_lut(
        payload.lulcBands,
        payload.nBands,
        payload.fuegoBands ?? undefined,
        payload.width,
        payload.height,
        payload.winXmin,
        payload.winYmin,
        payload.winXmax,
        payload.winYmax,
        payload.centerLon,
        payload.centerLat,
        payload.radiusM,
        payload.dtYears,
        payload.classLut
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'ANALYZE_BUFFER_HANSEN_GFC': {
      const resStr = wasm_analyze_buffer_hansen_gfc(
        payload.treecover2000,
        payload.lossyear,
        payload.width,
        payload.height,
        payload.winXmin,
        payload.winYmin,
        payload.winXmax,
        payload.winYmax,
        payload.centerLon,
        payload.centerLat,
        payload.radiusM,
        payload.canopyThresholdPct ?? 30,
        payload.endYearOffset ?? 24
      );
      result = JSON.parse(resStr);
      break;
    }
    case 'RENDER_MAPBIOMAS_RGBA': {
      const rgba: Uint8Array = wasm_render_mapbiomas_rgba(
        payload.lulcIni,
        payload.lulcFin,
        payload.fuegoFreq ?? undefined,
        payload.mode
      );
      result = rgba;
      transfer = [rgba.buffer];
      break;
    }
    case 'RENDER_MAPBIOMAS_RGBA_LUT': {
      const rgba: Uint8Array = wasm_render_mapbiomas_rgba_lut(
        payload.lulcIni,
        payload.lulcFin,
        payload.fuegoFreq ?? undefined,
        payload.classLut,
        payload.mode
      );
      result = rgba;
      transfer = [rgba.buffer];
      break;
    }
    case 'PROJECT_UTM': {
      const out: Float64Array = wasm_project_utm(
        payload.coords,
        payload.zone,
        payload.isSouth ?? true
      );
      result = out;
      transfer = [out.buffer];
      break;
    }
    default:
      throw new Error(`Operación WASM desconocida: ${type}`);
  }

  return { result, transfer };
}
