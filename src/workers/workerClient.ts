import type { AgatstonSummary, AiRadiomicsResult, VolumeData } from '../types/dicom';
import { maybeInflateDeflatedDicom } from '../dicom/dicomCodecs';
import { computeAgatstonCalciumScore, computeRadiomics3D } from '../utils/aiQuantification';
import type { WorkerRequest, WorkerResponse } from './dicomWorker';

let sharedWorker: Worker | null = null;
let workerFailed = false;
let nextReqId = 1;

const pending = new Map<
  number,
  { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL('./dicomWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const res = ev.data;
      const entry = pending.get(res.id);
      if (!entry) return;
      pending.delete(res.id);
      entry.resolve(res);
    };
    w.onerror = () => {
      workerFailed = true;
      for (const [, entry] of pending) {
        entry.reject(new Error('Web Worker no disponible; usando hilo principal.'));
      }
      pending.clear();
      w.terminate();
      sharedWorker = null;
    };
    sharedWorker = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

export function isDicomWorkerSupported(): boolean {
  return !workerFailed && typeof Worker !== 'undefined';
}

function callWorker(
  req: WorkerRequest,
  transfer: Transferable[] = [],
  signal?: AbortSignal
): Promise<WorkerResponse> {
  const w = getWorker();
  if (!w) return Promise.reject(new Error('WORKER_UNAVAILABLE'));
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Operación cancelada.'));
      return;
    }
    const onAbort = () => {
      pending.delete(req.id);
      // Terminate worker on explicit cancellation so heavy CPU stops immediately
      if (sharedWorker) {
        sharedWorker.terminate();
        sharedWorker = null;
      }
      reject(new Error('Operación cancelada por el usuario.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    pending.set(req.id, {
      resolve: (res) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(res);
      },
      reject: (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    });
    w.postMessage(req, transfer);
  });
}

export async function inflateDicomOffThread(
  bytes: Uint8Array,
  signal?: AbortSignal
): Promise<Uint8Array> {
  // Fast exit if not Part 10
  if (
    bytes.byteLength < 140 ||
    bytes[128] !== 0x44 ||
    bytes[129] !== 0x49 ||
    bytes[130] !== 0x43 ||
    bytes[131] !== 0x4d
  ) {
    return bytes;
  }
  const w = getWorker();
  if (!w) return maybeInflateDeflatedDicom(bytes);
  try {
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    const res = await callWorker({ id: nextReqId++, kind: 'inflate-dicom', buffer: copy }, [copy], signal);
    if (res.ok && res.kind === 'inflate-dicom') {
      return new Uint8Array(res.buffer);
    }
    throw new Error(!res.ok ? res.error : 'Respuesta inválida de worker.');
  } catch (err) {
    if (signal?.aborted) throw err;
    return maybeInflateDeflatedDicom(bytes);
  }
}

export async function runAgatstonOffThread(
  volume: VolumeData,
  thresholdHU = 130,
  minAreaMm2 = 1.0,
  signal?: AbortSignal
): Promise<AgatstonSummary> {
  try {
    const res = await callWorker(
      { id: nextReqId++, kind: 'agatston', volume, thresholdHU, minAreaMm2 },
      [],
      signal
    );
    if (res.ok && res.kind === 'agatston') {
      return res.result as AgatstonSummary;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  return computeAgatstonCalciumScore(volume, { thresholdHU, minAreaMm2 });
}

export async function runRadiomicsOffThread(
  volume: VolumeData,
  targetName: string,
  maskData?: Uint8Array,
  segmentId?: number,
  signal?: AbortSignal
): Promise<AiRadiomicsResult> {
  try {
    const res = await callWorker(
      { id: nextReqId++, kind: 'radiomics', volume, targetName, maskData, segmentId },
      [],
      signal
    );
    if (res.ok && res.kind === 'radiomics') {
      return res.result as AiRadiomicsResult;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  return computeRadiomics3D(volume, targetName, maskData, segmentId);
}
