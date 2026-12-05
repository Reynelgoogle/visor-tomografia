import type { DicomWebServerConfig } from '../types/dicom';

const SERVERS_KEY = 'visor_tomo_dicomweb_servers_v1';

export interface QidoStudyResult {
  studyInstanceUid: string;
  patientName: string;
  patientId: string;
  studyDate: string;
  studyDescription: string;
  modalities: string;
  numberOfSeries: number;
  numberOfInstances: number;
}

export interface QidoSeriesResult {
  seriesInstanceUid: string;
  seriesNumber: string;
  seriesDescription: string;
  modality: string;
  numberOfInstances: number;
}

/**
 * Validates that a user-entered DICOMweb URL uses http: or https: strictly.
 */
export function validateDicomWebUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return { ok: false, error: 'Introduce la URL base del servidor DICOMweb.' };
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { ok: false, error: 'Solo se permiten URLs con protocolo http:// o https://.' };
    }
    return { ok: true, url: trimmed };
  } catch {
    return { ok: false, error: 'La URL no tiene un formato válido (ej. https://pacs.ejemplo.org/dicom-web).' };
  }
}

export function loadDicomWebServers(): DicomWebServerConfig[] {
  try {
    const raw = window.localStorage.getItem(SERVERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && typeof s.baseUrl === 'string' && typeof s.name === 'string')
      .map((s) => ({
        id: String(s.id || Date.now()),
        name: String(s.name).slice(0, 60),
        baseUrl: String(s.baseUrl),
        qidoPath: typeof s.qidoPath === 'string' ? s.qidoPath : '',
        wadoPath: typeof s.wadoPath === 'string' ? s.wadoPath : '',
        stowPath: typeof s.stowPath === 'string' ? s.stowPath : '',
        authType: s.authType === 'bearer' ? 'bearer' : 'none'
        // bearerToken intentionally omitted from localStorage for security
      }));
  } catch {
    return [];
  }
}

export function saveDicomWebServers(servers: DicomWebServerConfig[]): void {
  try {
    const sanitized = servers.map(({ bearerToken: _secret, ...rest }) => rest);
    window.localStorage.setItem(SERVERS_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage errors
  }
}

function joinUrl(base: string, subPath: string, suffix: string): string {
  const b = base.replace(/\/+$/, '');
  const p = subPath.trim().replace(/^\/+|\/+$/g, '');
  const s = suffix.replace(/^\/+/, '');
  return p ? `${b}/${p}/${s}` : `${b}/${s}`;
}

function buildHeaders(server: DicomWebServerConfig, accept: string): HeadersInit {
  const headers: Record<string, string> = { Accept: accept };
  if (server.authType === 'bearer' && server.bearerToken?.trim()) {
    headers['Authorization'] = `Bearer ${server.bearerToken.trim()}`;
  }
  return headers;
}

type DicomJsonElement = {
  vr?: string;
  Value?: Array<string | number | { Alphabetic?: string }>;
};

function readTagText(obj: Record<string, DicomJsonElement>, tag: string): string {
  const el = obj[tag];
  if (!el || !Array.isArray(el.Value) || el.Value.length === 0) return '';
  return el.Value.map((v) => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    if (v && typeof v === 'object' && typeof v.Alphabetic === 'string') {
      return v.Alphabetic.replace(/\^+/g, ' ').trim();
    }
    return '';
  })
    .filter(Boolean)
    .join(', ');
}

function readTagInt(obj: Record<string, DicomJsonElement>, tag: string): number {
  const txt = readTagText(obj, tag);
  const n = parseInt(txt, 10);
  return Number.isFinite(n) ? n : 0;
}

export interface DicomWebRequestOptions {
  timeoutMs?: number;
  retries?: number;
  signal?: AbortSignal;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts?: DicomWebRequestOptions
): Promise<Response> {
  const timeoutMs = Math.max(2000, Math.min(120_000, opts?.timeoutMs ?? 20_000));
  const retries = Math.max(0, Math.min(3, opts?.retries ?? 1));
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const onExtAbort = () => ctrl.abort();
    opts?.signal?.addEventListener('abort', onExtAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      clearTimeout(timer);
      opts?.signal?.removeEventListener('abort', onExtAbort);
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      opts?.signal?.removeEventListener('abort', onExtAbort);
      lastError = err;
      if (opts?.signal?.aborted) throw new Error('Solicitud cancelada por el usuario.');
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt)));
        continue;
      }
    }
  }
  throw new Error(
    lastError instanceof Error && lastError.name === 'AbortError'
      ? `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)} s). Verifica red o CORS del servidor DICOMweb.`
      : lastError instanceof Error
        ? lastError.message
        : 'Error de red al conectar con el servidor DICOMweb.'
  );
}

export async function testDicomWebConnection(
  server: DicomWebServerConfig,
  opts?: DicomWebRequestOptions
): Promise<{ ok: boolean; latencyMs: number; status: number; message: string }> {
  const check = validateDicomWebUrl(server.baseUrl);
  if (!check.ok) return { ok: false, latencyMs: 0, status: 0, message: check.error };
  const t0 = performance.now();
  try {
    const url = `${joinUrl(check.url, server.qidoPath, 'studies')}?limit=1`;
    const res = await fetchWithRetry(
      url,
      { method: 'GET', headers: buildHeaders(server, 'application/dicom+json, application/json') },
      { timeoutMs: opts?.timeoutMs ?? 8000, retries: 0, signal: opts?.signal }
    );
    const latencyMs = Math.round(performance.now() - t0);
    if (res.ok || res.status === 204) {
      return { ok: true, latencyMs, status: res.status, message: `Conexión QIDO-RS OK (${latencyMs} ms)` };
    }
    return {
      ok: false,
      latencyMs,
      status: res.status,
      message: `El servidor respondió HTTP ${res.status} (${res.statusText || 'revisa credenciales o ruta QIDO'}).`
    };
  } catch (e) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      status: 0,
      message: e instanceof Error ? e.message : 'Error de conexión.'
    };
  }
}

export async function searchQidoStudies(
  server: DicomWebServerConfig,
  filters: {
    patientName?: string;
    patientId?: string;
    modality?: string;
    studyDate?: string;
    accessionNumber?: string;
    studyInstanceUid?: string;
    limit?: number;
  },
  signal?: AbortSignal,
  reqOpts?: Omit<DicomWebRequestOptions, 'signal'>
): Promise<QidoStudyResult[]> {
  const check = validateDicomWebUrl(server.baseUrl);
  if (!check.ok) throw new Error(check.error);

  const params = new URLSearchParams();
  if (filters.patientName?.trim()) params.set('PatientName', `*${filters.patientName.trim()}*`);
  if (filters.patientId?.trim()) params.set('PatientID', filters.patientId.trim());
  if (filters.modality?.trim()) params.set('ModalitiesInStudy', filters.modality.trim().toUpperCase());
  if (filters.studyDate?.trim()) params.set('StudyDate', filters.studyDate.trim().replace(/-/g, ''));
  if (filters.accessionNumber?.trim()) params.set('AccessionNumber', filters.accessionNumber.trim());
  if (filters.studyInstanceUid?.trim()) params.set('StudyInstanceUID', filters.studyInstanceUid.trim());
  params.set('limit', String(filters.limit ?? 25));
  params.append('includefield', '00081030');
  params.append('includefield', '00080061');
  params.append('includefield', '00201206');
  params.append('includefield', '00201208');

  const url = `${joinUrl(check.url, server.qidoPath, 'studies')}?${params.toString()}`;
  const res = await fetchWithRetry(
    url,
    {
      method: 'GET',
      headers: buildHeaders(server, 'application/dicom+json, application/json')
    },
    { ...reqOpts, signal }
  );

  if (res.status === 204) return [];
  if (!res.ok) {
    throw new Error(`QIDO-RS respondió HTTP ${res.status} (${res.statusText || 'error'}).`);
  }
  const json = (await res.json()) as Array<Record<string, DicomJsonElement>>;
  if (!Array.isArray(json)) return [];

  return json.map((item) => ({
    studyInstanceUid: readTagText(item, '0020000D'),
    patientName: readTagText(item, '00100010') || 'Sin nombre',
    patientId: readTagText(item, '00100020') || '—',
    studyDate: readTagText(item, '00080020') || '—',
    studyDescription: readTagText(item, '00081030') || 'Estudio DICOM',
    modalities: readTagText(item, '00080061') || '—',
    numberOfSeries: readTagInt(item, '00201206'),
    numberOfInstances: readTagInt(item, '00201208')
  }));
}

/**
 * Queries DICOMweb UPS-RS workitems (`/workitems`) as a web-compatible Worklist (MWL) channel.
 */
export async function searchDicomWebWorklist(
  server: DicomWebServerConfig,
  filters: { patientName?: string; modality?: string; scheduledDate?: string },
  signal?: AbortSignal
): Promise<
  Array<{
    id: string;
    patientName: string;
    patientId: string;
    accessionNumber: string;
    modality: string;
    scheduledDate: string;
    scheduledTime: string;
    procedureDescription: string;
    stationAeTitle: string;
    referringPhysician: string;
    studyInstanceUid?: string;
    status?: string;
  }>
> {
  const check = validateDicomWebUrl(server.baseUrl);
  if (!check.ok) throw new Error(check.error);
  const params = new URLSearchParams();
  if (filters.patientName?.trim()) params.set('PatientName', `*${filters.patientName.trim()}*`);
  if (filters.modality?.trim()) params.set('00080060', filters.modality.trim().toUpperCase());
  if (filters.scheduledDate?.trim()) params.set('00404005', filters.scheduledDate.trim().replace(/-/g, ''));
  const url = `${joinUrl(check.url, server.qidoPath, 'workitems')}?${params.toString()}`;
  const res = await fetchWithRetry(
    url,
    { method: 'GET', headers: buildHeaders(server, 'application/dicom+json, application/json') },
    { timeoutMs: 12_000, retries: 0, signal }
  );
  if (res.status === 204) return [];
  if (!res.ok) {
    throw new Error(`UPS-RS Worklist respondió HTTP ${res.status} (verifica que el PACS habilite /workitems).`);
  }
  const json = (await res.json()) as Array<Record<string, DicomJsonElement>>;
  if (!Array.isArray(json)) return [];
  return json.map((item, idx) => ({
    id: readTagText(item, '00080018') || `wl-${idx}`,
    patientName: readTagText(item, '00100010') || 'Sin nombre',
    patientId: readTagText(item, '00100020') || '—',
    accessionNumber: readTagText(item, '00080050') || '—',
    modality: readTagText(item, '00080060') || 'CT',
    scheduledDate: readTagText(item, '00400002') || readTagText(item, '00404005').slice(0, 8) || '—',
    scheduledTime: readTagText(item, '00400003') || '',
    procedureDescription: readTagText(item, '00741204') || readTagText(item, '00321060') || 'Procedimiento programado',
    stationAeTitle: readTagText(item, '00400001') || '—',
    referringPhysician: readTagText(item, '00080090') || '—',
    studyInstanceUid: readTagText(item, '0020000D') || undefined,
    status: readTagText(item, '00741000') || 'SCHEDULED'
  }));
}

export async function searchQidoSeries(
  server: DicomWebServerConfig,
  studyInstanceUid: string,
  signal?: AbortSignal
): Promise<QidoSeriesResult[]> {
  const check = validateDicomWebUrl(server.baseUrl);
  if (!check.ok) throw new Error(check.error);
  const url = joinUrl(
    check.url,
    server.qidoPath,
    `studies/${encodeURIComponent(studyInstanceUid)}/series?includefield=0008103E&includefield=00201209`
  );
  const res = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(server, 'application/dicom+json, application/json'),
    signal
  });
  if (res.status === 204) return [];
  if (!res.ok) {
    throw new Error(`QIDO-RS series respondió HTTP ${res.status}.`);
  }
  const json = (await res.json()) as Array<Record<string, DicomJsonElement>>;
  if (!Array.isArray(json)) return [];

  return json.map((item) => ({
    seriesInstanceUid: readTagText(item, '0020000E'),
    seriesNumber: readTagText(item, '00200011') || '0',
    seriesDescription: readTagText(item, '0008103E') || 'Serie DICOM',
    modality: readTagText(item, '00080060') || 'OT',
    numberOfInstances: readTagInt(item, '00201209')
  }));
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, fromIndex: number): number {
  const limit = haystack.length - needle.length;
  outer: for (let i = fromIndex; i <= limit; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/**
 * Splits a binary `multipart/related` payload into raw part byte slices without corrupting binary data.
 */
export function splitMultipartRelated(body: Uint8Array, boundary: string): Uint8Array[] {
  const enc = new TextEncoder();
  const delim = enc.encode(`--${boundary}`);
  const headerSep = enc.encode('\r\n\r\n');
  const headerSepLf = enc.encode('\n\n');
  const parts: Uint8Array[] = [];

  let pos = indexOfBytes(body, delim, 0);
  while (pos !== -1) {
    const afterDelim = pos + delim.length;
    // Closing boundary "--"
    if (body[afterDelim] === 0x2d && body[afterDelim + 1] === 0x2d) break;

    const next = indexOfBytes(body, delim, afterDelim);
    if (next === -1) break;

    let partStart = indexOfBytes(body, headerSep, afterDelim);
    if (partStart !== -1 && partStart < next) {
      partStart += 4;
    } else {
      partStart = indexOfBytes(body, headerSepLf, afterDelim);
      if (partStart !== -1 && partStart < next) partStart += 2;
      else partStart = afterDelim;
    }

    let partEnd = next;
    if (partEnd >= 2 && body[partEnd - 2] === 0x0d && body[partEnd - 1] === 0x0a) {
      partEnd -= 2;
    } else if (partEnd >= 1 && body[partEnd - 1] === 0x0a) {
      partEnd -= 1;
    }

    if (partEnd > partStart) {
      parts.push(body.slice(partStart, partEnd));
    }
    pos = next;
  }
  return parts;
}

/**
 * Retrieves real DICOM Part 10 files for a series via WADO-RS (`multipart/related; type="application/dicom"`).
 */
export async function retrieveWadoSeriesFiles(
  server: DicomWebServerConfig,
  studyInstanceUid: string,
  seriesInstanceUid: string,
  signal?: AbortSignal
): Promise<File[]> {
  const check = validateDicomWebUrl(server.baseUrl);
  if (!check.ok) throw new Error(check.error);

  const url = joinUrl(
    check.url,
    server.wadoPath,
    `studies/${encodeURIComponent(studyInstanceUid)}/series/${encodeURIComponent(seriesInstanceUid)}`
  );
  const res = await fetch(url, {
    method: 'GET',
    headers: buildHeaders(server, 'multipart/related; type="application/dicom"'),
    signal
  });
  if (!res.ok) {
    throw new Error(`WADO-RS respondió HTTP ${res.status} (${res.statusText || 'error'}).`);
  }

  const contentType = res.headers.get('content-type') || '';
  const bytes = new Uint8Array(await res.arrayBuffer());

  if (contentType.toLowerCase().includes('multipart/related')) {
    const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
    const boundary = match ? match[1] || match[2] : '';
    if (!boundary) {
      throw new Error('WADO-RS devolvió multipart/related sin parámetro boundary.');
    }
    const parts = splitMultipartRelated(bytes, boundary);
    return parts.map(
      (part, i) =>
        new File([part.buffer as ArrayBuffer], `wado_${seriesInstanceUid.slice(-8)}_${i + 1}.dcm`, {
          type: 'application/dicom'
        })
    );
  }

  // Fallback: single DICOM file response
  if (bytes.length > 132) {
    return [
      new File([bytes.buffer as ArrayBuffer], `wado_${seriesInstanceUid.slice(-8)}.dcm`, {
        type: 'application/dicom'
      })
    ];
  }
  return [];
}

/**
 * Uploads one or more DICOM Part 10 buffers to a STOW-RS endpoint (`POST /studies`).
 */
export async function storeStowInstances(
  server: DicomWebServerConfig,
  instances: Uint8Array[],
  signal?: AbortSignal
): Promise<{ ok: boolean; status: number }> {
  const check = validateDicomWebUrl(server.baseUrl);
  if (!check.ok) throw new Error(check.error);

  const boundary = `visorMprStow${Date.now()}`;
  const enc = new TextEncoder();
  const chunks: BlobPart[] = [];
  for (const inst of instances) {
    chunks.push(
      enc.encode(`--${boundary}\r\nContent-Type: application/dicom\r\n\r\n`).buffer as ArrayBuffer
    );
    chunks.push(inst.slice().buffer as ArrayBuffer);
    chunks.push(enc.encode('\r\n').buffer as ArrayBuffer);
  }
  chunks.push(enc.encode(`--${boundary}--\r\n`).buffer as ArrayBuffer);

  const body = new Blob(chunks, {
    type: `multipart/related; type="application/dicom"; boundary=${boundary}`
  });
  const headers: Record<string, string> = {
    'Content-Type': `multipart/related; type="application/dicom"; boundary=${boundary}`,
    Accept: 'application/dicom+json, application/json'
  };
  if (server.authType === 'bearer' && server.bearerToken?.trim()) {
    headers['Authorization'] = `Bearer ${server.bearerToken.trim()}`;
  }

  const res = await fetch(joinUrl(check.url, server.stowPath, 'studies'), {
    method: 'POST',
    headers,
    body,
    signal
  });
  return { ok: res.ok, status: res.status };
}
