import type { PacsDimseServerConfig, WorklistItem } from '../types/dicom';

const DIMSE_SERVERS_KEY = 'visor_tomo_pacs_dimse_v1';

export interface PacsEchoResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  calledAe: string;
}

export interface PacsFindStudyResult {
  studyInstanceUid: string;
  patientName: string;
  patientId: string;
  studyDate: string;
  studyDescription: string;
  modality: string;
  accessionNumber: string;
  numberOfSeries: number;
  numberOfInstances: number;
}

export interface PacsMoveResult {
  ok: boolean;
  receivedCount: number;
  outputDir?: string;
  message: string;
}

export interface PacsStoreResult {
  ok: boolean;
  sentCount: number;
  statusCode: number;
  message: string;
}

export interface PacsDimseTransport {
  cEcho(config: PacsDimseServerConfig): Promise<PacsEchoResult>;
  cFind(
    config: PacsDimseServerConfig,
    filters: { patientName?: string; patientId?: string; modality?: string; studyDate?: string; accessionNumber?: string }
  ): Promise<PacsFindStudyResult[]>;
  cMove(config: PacsDimseServerConfig, studyInstanceUid: string, seriesInstanceUid?: string): Promise<PacsMoveResult>;
  cStore(config: PacsDimseServerConfig, dicomBytesBase64: string[]): Promise<PacsStoreResult>;
  mwlFind(
    config: PacsDimseServerConfig,
    filters: { patientName?: string; modality?: string; scheduledDate?: string }
  ): Promise<WorklistItem[]>;
  cancel(): Promise<void>;
}

export function isTauriDesktopRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  );
}

export function validateDimseConfig(cfg: PacsDimseServerConfig): { ok: true } | { ok: false; error: string } {
  const host = cfg.host.trim();
  if (!host || /[\s/\\]/.test(host)) return { ok: false, error: 'Host/IP inválido.' };
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) {
    return { ok: false, error: 'Puerto debe estar entre 1 y 65535.' };
  }
  const aeRe = /^[A-Za-z0-9._-]{1,16}$/;
  if (!aeRe.test(cfg.calledAeTitle.trim())) {
    return { ok: false, error: 'Called AE Title debe tener 1–16 caracteres ASCII sin espacios.' };
  }
  if (!aeRe.test(cfg.callingAeTitle.trim())) {
    return { ok: false, error: 'Calling AE Title debe tener 1–16 caracteres ASCII sin espacios.' };
  }
  return { ok: true };
}

export function loadDimseServers(): PacsDimseServerConfig[] {
  try {
    const raw = globalThis.localStorage?.getItem(DIMSE_SERVERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is PacsDimseServerConfig => s && typeof s.host === 'string' && typeof s.port === 'number');
  } catch {
    return [];
  }
}

export function saveDimseServers(servers: PacsDimseServerConfig[]): void {
  try {
    globalThis.localStorage?.setItem(DIMSE_SERVERS_KEY, JSON.stringify(servers));
  } catch {
    // ignore
  }
}

async function invokeTauri<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  if (!isTauriDesktopRuntime()) {
    throw new Error(
      'DIMSE clásico (C-ECHO/C-FIND/C-MOVE/C-STORE) requiere la aplicación de escritorio Tauri (los navegadores bloquean sockets TCP directos).'
    );
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export const tauriPacsTransport: PacsDimseTransport = {
  async cEcho(config) {
    const v = validateDimseConfig(config);
    if (!v.ok) throw new Error(v.error);
    return invokeTauri<PacsEchoResult>('pacs_c_echo', { config });
  },
  async cFind(config, filters) {
    const v = validateDimseConfig(config);
    if (!v.ok) throw new Error(v.error);
    return invokeTauri<PacsFindStudyResult[]>('pacs_c_find', { config, filters });
  },
  async cMove(config, studyInstanceUid, seriesInstanceUid) {
    const v = validateDimseConfig(config);
    if (!v.ok) throw new Error(v.error);
    return invokeTauri<PacsMoveResult>('pacs_c_move', {
      config,
      studyInstanceUid,
      seriesInstanceUid: seriesInstanceUid ?? null
    });
  },
  async cStore(config, dicomBytesBase64) {
    const v = validateDimseConfig(config);
    if (!v.ok) throw new Error(v.error);
    return invokeTauri<PacsStoreResult>('pacs_c_store', { config, dicomBytesBase64 });
  },
  async mwlFind(config, filters) {
    const v = validateDimseConfig(config);
    if (!v.ok) throw new Error(v.error);
    return invokeTauri<WorklistItem[]>('pacs_mwl_find', { config, filters });
  },
  async cancel() {
    if (!isTauriDesktopRuntime()) return;
    await invokeTauri<void>('pacs_cancel', {});
  }
};

/** Optional injectable transport (used in automated unit tests without requiring a live PACS). */
let activeTransport: PacsDimseTransport = tauriPacsTransport;

export function setPacsTransport(transport: PacsDimseTransport): void {
  activeTransport = transport;
}

export function getPacsTransport(): PacsDimseTransport {
  return activeTransport;
}
