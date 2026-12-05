/// <reference lib="webworker" />
import { maybeInflateDeflatedDicom } from '../dicom/dicomCodecs';
import { computeAgatstonCalciumScore, computeRadiomics3D } from '../utils/aiQuantification';
import type { VolumeData } from '../types/dicom';

export type WorkerRequest =
  | { id: number; kind: 'inflate-dicom'; buffer: ArrayBuffer }
  | {
      id: number;
      kind: 'agatston';
      volume: VolumeData;
      thresholdHU: number;
      minAreaMm2: number;
    }
  | {
      id: number;
      kind: 'radiomics';
      volume: VolumeData;
      targetName: string;
      maskData?: Uint8Array;
      segmentId?: number;
    };

export type WorkerResponse =
  | { id: number; ok: true; kind: 'inflate-dicom'; buffer: ArrayBuffer }
  | { id: number; ok: true; kind: 'agatston'; result: unknown }
  | { id: number; ok: true; kind: 'radiomics'; result: unknown }
  | { id: number; ok: false; error: string };

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    if (req.kind === 'inflate-dicom') {
      const inflated = await maybeInflateDeflatedDicom(new Uint8Array(req.buffer));
      const copy = new ArrayBuffer(inflated.byteLength);
      new Uint8Array(copy).set(inflated);
      const msg: WorkerResponse = { id: req.id, ok: true, kind: 'inflate-dicom', buffer: copy };
      self.postMessage(msg, [copy]);
      return;
    }
    if (req.kind === 'agatston') {
      const result = computeAgatstonCalciumScore(req.volume, {
        thresholdHU: req.thresholdHU,
        minAreaMm2: req.minAreaMm2
      });
      const msg: WorkerResponse = { id: req.id, ok: true, kind: 'agatston', result };
      self.postMessage(msg);
      return;
    }
    if (req.kind === 'radiomics') {
      const result = computeRadiomics3D(
        req.volume,
        req.targetName,
        req.maskData,
        req.segmentId
      );
      const msg: WorkerResponse = { id: req.id, ok: true, kind: 'radiomics', result };
      self.postMessage(msg);
    }
  } catch (err) {
    const msg: WorkerResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Error interno en Web Worker.'
    };
    self.postMessage(msg);
  }
};
