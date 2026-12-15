/// <reference lib="webworker" />
import { executeWasmOperation } from '../lib/wasmOps';

self.onmessage = async (ev: MessageEvent) => {
  const { id, type, payload } = ev.data;
  try {
    const { result, transfer } = await executeWasmOperation(type, payload);
    (self as DedicatedWorkerGlobalScope).postMessage({ id, ok: true, result }, transfer);
  } catch (err: any) {
    (self as DedicatedWorkerGlobalScope).postMessage({
      id,
      ok: false,
      error: err?.message ?? String(err),
    });
  }
};
