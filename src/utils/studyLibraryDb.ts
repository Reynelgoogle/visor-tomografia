import type {
  LibrarySeriesRecord,
  LibraryStudyRecord,
  LoadedSeries,
  VolumeData
} from '../types/dicom';
import {
  base64ToBytes,
  bytesToBase64,
  decryptBytes,
  encryptBytes,
  getActiveVaultKey,
  loadSecuritySettings
} from './securityCrypto';
import { loadSeriesAnnotations, type PersistedSeriesAnnotations } from './storagePersistence';

export const LIBRARY_DB_NAME = 'visor_tomo_library_db';
export const LIBRARY_SCHEMA_VERSION = 2;
const LIBRARY_LIMIT_KEY = 'visor_tomo_library_max_mb_v1';
const MIGRATED_LS_KEY = 'visor_tomo_ls_migrated_v2';
const OPFS_THRESHOLD_BYTES = 32 * 1024 * 1024; // 32 MB offload to OPFS when available
const OPFS_DIR_NAME = 'visor_tomo_volumes';

interface StoredVolumeBlob {
  seriesUid: string;
  studyUid: string;
  buffer: ArrayBuffer;
  encrypted: boolean;
  ivB64?: string;
}

export interface LibraryStorageEstimate {
  libraryBytes: number;
  maxLimitBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  studyCount: number;
  seriesCount: number;
  opfsAvailable: boolean;
}

export interface LibraryQueryFilters {
  search?: string;
  modality?: string;
  favoritesOnly?: boolean;
  tag?: string;
}

/* ======================== Settings ======================== */

export function getLibraryMaxMb(): number {
  try {
    const raw = globalThis.localStorage?.getItem(LIBRARY_LIMIT_KEY);
    const n = raw ? parseInt(raw, 10) : 2048;
    return Number.isFinite(n) && n >= 128 && n <= 16384 ? n : 2048;
  } catch {
    return 2048;
  }
}

export function setLibraryMaxMb(mb: number): void {
  try {
    const clamped = Math.max(128, Math.min(16384, Math.round(mb)));
    globalThis.localStorage?.setItem(LIBRARY_LIMIT_KEY, String(clamped));
  } catch {
    // ignore
  }
}

export function isIndexedDbAvailable(): boolean {
  return typeof globalThis.indexedDB !== 'undefined';
}

export function isOpfsAvailable(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';
}

/* ======================== DB Connection & Migration ======================== */

let dbPromise: Promise<IDBDatabase> | null = null;

export function resetLibraryDbConnectionForTests(): void {
  dbPromise = null;
}

export function openLibraryDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('IndexedDB no está disponible en este entorno.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = globalThis.indexedDB.open(LIBRARY_DB_NAME, LIBRARY_SCHEMA_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      const oldVersion = ev.oldVersion;

      if (!db.objectStoreNames.contains('studies')) {
        const s = db.createObjectStore('studies', { keyPath: 'studyUid' });
        s.createIndex('lastOpenedAt', 'lastOpenedAt', { unique: false });
        s.createIndex('favorite', 'favorite', { unique: false });
      }
      if (!db.objectStoreNames.contains('series')) {
        const sr = db.createObjectStore('series', { keyPath: 'seriesUid' });
        sr.createIndex('studyUid', 'studyUid', { unique: false });
      }
      if (!db.objectStoreNames.contains('volumes')) {
        const v = db.createObjectStore('volumes', { keyPath: 'seriesUid' });
        v.createIndex('studyUid', 'studyUid', { unique: false });
      }
      if (!db.objectStoreNames.contains('annotations')) {
        db.createObjectStore('annotations', { keyPath: 'seriesUid' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      // Migration v1 -> v2: ensure existing studies gain tags/favorite/schemaVersion defaults
      if (oldVersion === 1 && req.transaction) {
        const studiesStore = req.transaction.objectStore('studies');
        const cursorReq = studiesStore.openCursor();
        cursorReq.onsuccess = () => {
          const cur = cursorReq.result;
          if (!cur) return;
          const val = cur.value as Partial<LibraryStudyRecord>;
          cur.update({
            ...val,
            favorite: Boolean(val.favorite),
            tags: Array.isArray(val.tags) ? val.tags : [],
            encrypted: Boolean(val.encrypted),
            schemaVersion: LIBRARY_SCHEMA_VERSION
          });
          cur.continue();
        };
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('No se pudo abrir la biblioteca local IndexedDB.'));
    };
  });

  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Error en operación IndexedDB.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Transacción IndexedDB fallida.'));
    tx.onabort = () => {
      const err = tx.error;
      if (err && err.name === 'QuotaExceededError') {
        reject(
          new Error(
            'Cuota de almacenamiento local excedida. Elimina estudios antiguos de la biblioteca o limpia la caché.'
          )
        );
      } else {
        reject(err ?? new Error('Transacción IndexedDB abortada.'));
      }
    };
  });
}

/* ======================== One-time localStorage Migration ======================== */

export async function migrateLegacyLocalStorageAnnotations(): Promise<number> {
  if (!isIndexedDbAvailable() || typeof globalThis.localStorage === 'undefined') return 0;
  try {
    if (globalThis.localStorage.getItem(MIGRATED_LS_KEY) === '1') return 0;
    const keys: string[] = [];
    for (let i = 0; i < globalThis.localStorage.length; i++) {
      const k = globalThis.localStorage.key(i);
      if (k && k.startsWith('visor_tomo_ann_v1_')) keys.push(k);
    }
    if (keys.length === 0) {
      globalThis.localStorage.setItem(MIGRATED_LS_KEY, '1');
      return 0;
    }
    const db = await openLibraryDb();
    const tx = db.transaction('annotations', 'readwrite');
    const store = tx.objectStore('annotations');
    let migrated = 0;
    for (const k of keys) {
      const raw = globalThis.localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as PersistedSeriesAnnotations;
        if (parsed && typeof parsed.seriesUid === 'string') {
          store.put(parsed);
          migrated++;
        }
      } catch {
        // Keep legacy data untouched if unparseable
      }
    }
    await txDone(tx);
    globalThis.localStorage.setItem(MIGRATED_LS_KEY, '1');
    return migrated;
  } catch {
    return 0;
  }
}

/* ======================== OPFS Helpers ======================== */

async function writeOpfsBytes(fileName: string, bytes: Uint8Array): Promise<void> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
  const fh = await dir.getFileHandle(fileName, { create: true });
  const writable = await fh.createWritable();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  await writable.write(copy);
  await writable.close();
}

async function readOpfsBytes(fileName: string): Promise<Uint8Array> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(OPFS_DIR_NAME);
  const fh = await dir.getFileHandle(fileName);
  const file = await fh.getFile();
  return new Uint8Array(await file.arrayBuffer());
}

/** Securely zeroes out an OPFS volume file before deleting it (best-effort on browser FS). */
async function secureDeleteOpfsFile(fileName: string): Promise<void> {
  if (!isOpfsAvailable()) return;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(OPFS_DIR_NAME);
    try {
      const fh = await dir.getFileHandle(fileName);
      const file = await fh.getFile();
      if (file.size > 0 && file.size <= 256 * 1024 * 1024) {
        const w = await fh.createWritable();
        const zeroChunk = new Uint8Array(Math.min(1024 * 1024, file.size));
        let rem = file.size;
        while (rem > 0) {
          const n = Math.min(rem, zeroChunk.byteLength);
          await w.write(n === zeroChunk.byteLength ? zeroChunk : zeroChunk.subarray(0, n));
          rem -= n;
        }
        await w.close();
      }
    } catch {
      // File may already be missing
    }
    await dir.removeEntry(fileName);
  } catch {
    // Ignore if directory absent
  }
}

/* ======================== Thumbnail Generator ======================== */

export function generateVolumeThumbnail(volume: VolumeData, maxSide = 96): string {
  if (typeof document === 'undefined' || volume.nx < 2 || volume.ny < 2 || volume.nz < 1) {
    return '';
  }
  try {
    const z = Math.floor(volume.nz / 2);
    const scale = Math.min(1, maxSide / Math.max(volume.nx, volume.ny));
    const w = Math.max(16, Math.round(volume.nx * scale));
    const h = Math.max(16, Math.round(volume.ny * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return '';
    const img = ctx.createImageData(w, h);
    const ww = volume.meta.defaultWW ?? (volume.meta.modality === 'CT' ? 400 : Math.max(1, volume.huMax - volume.huMin));
    const wl = volume.meta.defaultWL ?? (volume.meta.modality === 'CT' ? 40 : (volume.huMax + volume.huMin) / 2);
    const low = wl - ww / 2;
    const inv = 255 / Math.max(1, ww);
    const invert = Boolean(volume.geometry?.isMonochrome1);
    const sliceOffset = z * volume.nx * volume.ny;

    for (let y = 0; y < h; y++) {
      const sy = Math.min(volume.ny - 1, Math.floor((y / h) * volume.ny));
      const rowOff = sliceOffset + sy * volume.nx;
      for (let x = 0; x < w; x++) {
        const sx = Math.min(volume.nx - 1, Math.floor((x / w) * volume.nx));
        const hu = volume.data[rowOff + sx];
        let v = Math.round((hu - low) * inv);
        if (v < 0) v = 0;
        else if (v > 255) v = 255;
        if (invert) v = 255 - v;
        const o = (y * w + x) * 4;
        img.data[o] = v;
        img.data[o + 1] = v;
        img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/webp', 0.72);
  } catch {
    return '';
  }
}

/* ======================== CRUD Operations ======================== */

export async function saveSeriesToLibrary(
  seriesList: LoadedSeries[],
  options?: { encryptIfEnabled?: boolean }
): Promise<{ savedStudies: number; savedSeries: number; totalBytes: number }> {
  if (!seriesList.length) return { savedStudies: 0, savedSeries: 0, totalBytes: 0 };
  const db = await openLibraryDb();

  const sec = loadSecuritySettings();
  const shouldEncrypt = Boolean((options?.encryptIfEnabled ?? true) && sec.encryptionEnabled);
  const vaultKey = shouldEncrypt ? getActiveVaultKey() : null;
  if (shouldEncrypt && !vaultKey) {
    throw new Error('La bóveda cifrada está bloqueada. Desbloquéala antes de guardar estudios.');
  }

  // Group by studyUid
  const byStudy = new Map<string, LoadedSeries[]>();
  for (const s of seriesList) {
    const list = byStudy.get(s.studyUid);
    if (list) list.push(s);
    else byStudy.set(s.studyUid, [s]);
  }

  // Estimate incoming size against user limit
  const incomingBytes = seriesList.reduce((acc, s) => acc + s.volume.data.byteLength, 0);
  const est = await estimateLibraryStorage();
  const maxBytes = getLibraryMaxMb() * 1024 * 1024;
  if (est.libraryBytes + incomingBytes > maxBytes) {
    // Check if replacing existing study keeps us under limit
    const existingStudies = await listLibraryStudies();
    let replaceable = 0;
    for (const sUid of byStudy.keys()) {
      replaceable += existingStudies.find((x) => x.studyUid === sUid)?.sizeBytes ?? 0;
    }
    if (est.libraryBytes - replaceable + incomingBytes > maxBytes) {
      throw new Error(
        `Límite de biblioteca (${getLibraryMaxMb()} MB) superado. Libera espacio o aumenta el límite en Biblioteca local.`
      );
    }
  }

  const now = new Date().toISOString();
  let savedSeries = 0;
  let totalBytes = 0;

  for (const [studyUid, list] of byStudy.entries()) {
    // Prepare encrypted/OPFS payloads outside IndexedDB transaction (Safari/WebView2 auto-commits async TX)
    const prepared: Array<{ rec: LibrarySeriesRecord; idbBlob?: StoredVolumeBlob }> = [];
    let studyBytes = 0;
    let totalSlices = 0;
    const modalities = new Set<string>();

    for (const s of list) {
      const vol = s.volume;
      const pixelType: 'int16' | 'float32' = vol.data instanceof Int16Array ? 'int16' : 'float32';
      const rawBytes = new Uint8Array(vol.data.buffer, vol.data.byteOffset, vol.data.byteLength);
      let payloadBytes = rawBytes;
      let ivB64: string | undefined;

      if (shouldEncrypt && vaultKey) {
        const enc = await encryptBytes(rawBytes, vaultKey);
        payloadBytes = enc.ciphertext;
        ivB64 = bytesToBase64(enc.iv);
      }

      const useOpfs = isOpfsAvailable() && payloadBytes.byteLength >= OPFS_THRESHOLD_BYTES;
      const safeName = `vol_${s.seriesUid.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 72)}.bin`;
      let storageMode: 'idb' | 'opfs' = 'idb';
      let idbBlob: StoredVolumeBlob | undefined;

      if (useOpfs) {
        try {
          await writeOpfsBytes(safeName, payloadBytes);
          storageMode = 'opfs';
        } catch {
          storageMode = 'idb';
        }
      }
      if (storageMode === 'idb') {
        const copy = new ArrayBuffer(payloadBytes.byteLength);
        new Uint8Array(copy).set(payloadBytes);
        idbBlob = {
          seriesUid: s.seriesUid,
          studyUid,
          buffer: copy,
          encrypted: shouldEncrypt,
          ivB64
        };
      }

      const rec: LibrarySeriesRecord = {
        seriesUid: s.seriesUid,
        studyUid,
        seriesNumber: s.seriesNumber,
        seriesDesc: s.seriesDesc,
        modality: s.modality,
        sliceCount: s.sliceCount,
        rows: s.rows,
        cols: s.cols,
        spx: vol.spx,
        spy: vol.spy,
        spz: vol.spz,
        huMin: vol.huMin,
        huMax: vol.huMax,
        pixelType,
        storageMode,
        opfsFileName: storageMode === 'opfs' ? safeName : undefined,
        sizeBytes: payloadBytes.byteLength,
        encrypted: shouldEncrypt,
        patientKey: s.patientKey,
        patientName: s.patientName,
        patientId: s.patientId,
        studyDesc: s.studyDesc,
        studyDate: s.studyDate,
        studyTime: s.studyTime,
        acquisitionTime: s.acquisitionTime,
        manufacturer: s.manufacturer,
        manufacturerModel: s.manufacturerModel,
        phaseLabel: s.phaseLabel,
        transferSyntax: s.transferSyntax,
        irregularSpacing: s.irregularSpacing,
        duplicateCount: s.duplicateCount,
        meta: vol.meta,
        geometry: vol.geometry,
        sopInstanceUids: vol.sopInstanceUids,
        tags: vol.tags,
        ivB64
      };
      prepared.push({ rec, idbBlob });
      studyBytes += payloadBytes.byteLength;
      totalSlices += s.sliceCount;
      modalities.add(s.modality || 'OT');
      savedSeries++;
    }

    // Read existing study metadata to preserve favorite/tags
    const readTx = db.transaction('studies', 'readonly');
    const prevStudy = await idbReq<LibraryStudyRecord | undefined>(
      readTx.objectStore('studies').get(studyUid)
    );
    const rep = list[0];
    const thumb = generateVolumeThumbnail(rep.volume) || prevStudy?.thumbnailDataUrl || '';

    const studyRec: LibraryStudyRecord = {
      studyUid,
      patientName: rep.patientName,
      patientId: rep.patientId,
      studyDesc: rep.studyDesc,
      studyDate: rep.studyDate,
      studyTime: rep.studyTime,
      modalities: Array.from(modalities),
      seriesCount: list.length,
      totalSlices,
      sizeBytes: studyBytes,
      encrypted: shouldEncrypt,
      favorite: prevStudy?.favorite ?? false,
      tags: prevStudy?.tags ?? [],
      thumbnailDataUrl: thumb,
      importedAt: prevStudy?.importedAt ?? now,
      lastOpenedAt: now,
      schemaVersion: LIBRARY_SCHEMA_VERSION
    };

    const writeTx = db.transaction(['studies', 'series', 'volumes', 'annotations'], 'readwrite');
    writeTx.objectStore('studies').put(studyRec);
    const seriesStore = writeTx.objectStore('series');
    const volStore = writeTx.objectStore('volumes');
    const annStore = writeTx.objectStore('annotations');

    for (const item of prepared) {
      seriesStore.put(item.rec);
      if (item.idbBlob) {
        volStore.put(item.idbBlob);
      } else {
        volStore.delete(item.rec.seriesUid);
      }
      const lsAnn = loadSeriesAnnotations(item.rec.seriesUid);
      if (lsAnn) annStore.put(lsAnn);
    }
    await txDone(writeTx);
    totalBytes += studyBytes;
  }

  return { savedStudies: byStudy.size, savedSeries, totalBytes };
}

export async function listLibraryStudies(filters?: LibraryQueryFilters): Promise<LibraryStudyRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const db = await openLibraryDb();
  const tx = db.transaction('studies', 'readonly');
  const all = await idbReq<LibraryStudyRecord[]>(tx.objectStore('studies').getAll());

  let list = all.sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return (b.lastOpenedAt || '').localeCompare(a.lastOpenedAt || '');
  });

  if (filters?.favoritesOnly) {
    list = list.filter((s) => s.favorite);
  }
  if (filters?.modality && filters.modality !== 'ALL') {
    const m = filters.modality.toUpperCase();
    list = list.filter((s) => s.modalities.some((x) => x.toUpperCase() === m));
  }
  if (filters?.tag?.trim()) {
    const tg = filters.tag.trim().toLowerCase();
    list = list.filter((s) => s.tags.some((x) => x.toLowerCase() === tg));
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter(
      (s) =>
        s.patientName.toLowerCase().includes(q) ||
        s.patientId.toLowerCase().includes(q) ||
        s.studyDesc.toLowerCase().includes(q) ||
        s.studyDate.toLowerCase().includes(q) ||
        s.modalities.some((m) => m.toLowerCase().includes(q)) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
    );
  }
  return list;
}

export async function loadStudyFromLibrary(studyUid: string): Promise<LoadedSeries[]> {
  const db = await openLibraryDb();
  const tx = db.transaction(['studies', 'series', 'volumes'], 'readonly');
  const seriesIndex = tx.objectStore('series').index('studyUid');
  const seriesRecs = await idbReq<LibrarySeriesRecord[]>(seriesIndex.getAll(studyUid));
  if (!seriesRecs.length) {
    throw new Error('No se encontraron series guardadas para este estudio.');
  }

  const volStore = tx.objectStore('volumes');
  const blobs = new Map<string, StoredVolumeBlob | undefined>();
  for (const r of seriesRecs) {
    if (r.storageMode === 'idb') {
      blobs.set(r.seriesUid, await idbReq<StoredVolumeBlob | undefined>(volStore.get(r.seriesUid)));
    }
  }

  const vaultKey = getActiveVaultKey();
  const out: LoadedSeries[] = [];

  for (const r of seriesRecs) {
    let rawBytes: Uint8Array;
    if (r.storageMode === 'opfs' && r.opfsFileName) {
      rawBytes = await readOpfsBytes(r.opfsFileName);
    } else {
      const blob = blobs.get(r.seriesUid);
      if (!blob) throw new Error(`Falta volumen binario para la serie "${r.seriesDesc}".`);
      rawBytes = new Uint8Array(blob.buffer);
    }

    if (r.encrypted) {
      if (!vaultKey) {
        throw new Error('Estudio cifrado. Desbloquea la bóveda de seguridad para abrirlo.');
      }
      if (!r.ivB64) throw new Error('Falta vector IV de cifrado para la serie.');
      rawBytes = await decryptBytes(rawBytes, base64ToBytes(r.ivB64), vaultKey);
    }

    const alignedBuf = new ArrayBuffer(rawBytes.byteLength);
    new Uint8Array(alignedBuf).set(rawBytes);
    const data = r.pixelType === 'int16' ? new Int16Array(alignedBuf) : new Float32Array(alignedBuf);

    const volume: VolumeData = {
      id: `lib-${r.seriesUid}-${Date.now()}`,
      nx: r.cols,
      ny: r.rows,
      nz: r.sliceCount,
      spx: r.spx,
      spy: r.spy,
      spz: r.spz,
      data,
      huMin: r.huMin,
      huMax: r.huMax,
      meta: r.meta,
      tags: r.tags,
      geometry: r.geometry,
      sopInstanceUids: r.sopInstanceUids
    };

    out.push({
      seriesUid: r.seriesUid,
      seriesNumber: r.seriesNumber,
      seriesDesc: r.seriesDesc,
      modality: r.modality,
      sliceCount: r.sliceCount,
      rows: r.rows,
      cols: r.cols,
      patientKey: r.patientKey,
      patientName: r.patientName,
      patientId: r.patientId,
      studyUid: r.studyUid,
      studyDesc: r.studyDesc,
      studyDate: r.studyDate,
      studyTime: r.studyTime,
      acquisitionTime: r.acquisitionTime,
      manufacturer: r.manufacturer,
      manufacturerModel: r.manufacturerModel,
      phaseLabel: r.phaseLabel,
      transferSyntax: r.transferSyntax,
      irregularSpacing: r.irregularSpacing,
      duplicateCount: r.duplicateCount,
      volume
    });
  }

  // Touch lastOpenedAt
  try {
    const touchTx = db.transaction('studies', 'readwrite');
    const st = await idbReq<LibraryStudyRecord | undefined>(touchTx.objectStore('studies').get(studyUid));
    if (st) {
      st.lastOpenedAt = new Date().toISOString();
      touchTx.objectStore('studies').put(st);
    }
    await txDone(touchTx);
  } catch {
    // Non-fatal
  }

  out.sort((a, b) => b.sliceCount - a.sliceCount || a.seriesNumber - b.seriesNumber);
  return out;
}

export async function toggleStudyFavorite(studyUid: string): Promise<boolean> {
  const db = await openLibraryDb();
  const tx = db.transaction('studies', 'readwrite');
  const store = tx.objectStore('studies');
  const st = await idbReq<LibraryStudyRecord | undefined>(store.get(studyUid));
  if (!st) return false;
  st.favorite = !st.favorite;
  store.put(st);
  await txDone(tx);
  return st.favorite;
}

export async function updateStudyTags(studyUid: string, tags: string[]): Promise<string[]> {
  const clean = Array.from(
    new Set(
      tags
        .map((t) => t.trim().slice(0, 28))
        .filter((t) => t.length > 0)
    )
  ).slice(0, 12);
  const db = await openLibraryDb();
  const tx = db.transaction('studies', 'readwrite');
  const store = tx.objectStore('studies');
  const st = await idbReq<LibraryStudyRecord | undefined>(store.get(studyUid));
  if (!st) return [];
  st.tags = clean;
  store.put(st);
  await txDone(tx);
  return clean;
}

export async function secureDeleteStudy(studyUid: string): Promise<void> {
  const db = await openLibraryDb();
  const readTx = db.transaction('series', 'readonly');
  const seriesRecs = await idbReq<LibrarySeriesRecord[]>(
    readTx.objectStore('series').index('studyUid').getAll(studyUid)
  );

  for (const r of seriesRecs) {
    if (r.storageMode === 'opfs' && r.opfsFileName) {
      await secureDeleteOpfsFile(r.opfsFileName);
    }
  }

  const delTx = db.transaction(['studies', 'series', 'volumes', 'annotations'], 'readwrite');
  delTx.objectStore('studies').delete(studyUid);
  const sStore = delTx.objectStore('series');
  const vStore = delTx.objectStore('volumes');
  const aStore = delTx.objectStore('annotations');
  for (const r of seriesRecs) {
    sStore.delete(r.seriesUid);
    vStore.delete(r.seriesUid);
    aStore.delete(r.seriesUid);
  }
  await txDone(delTx);
}

export async function clearLibraryCache(): Promise<void> {
  const db = await openLibraryDb();
  const readTx = db.transaction('series', 'readonly');
  const allSeries = await idbReq<LibrarySeriesRecord[]>(readTx.objectStore('series').getAll());
  for (const r of allSeries) {
    if (r.storageMode === 'opfs' && r.opfsFileName) {
      await secureDeleteOpfsFile(r.opfsFileName);
    }
  }
  const tx = db.transaction(['studies', 'series', 'volumes', 'annotations'], 'readwrite');
  tx.objectStore('studies').clear();
  tx.objectStore('series').clear();
  tx.objectStore('volumes').clear();
  tx.objectStore('annotations').clear();
  await txDone(tx);
}

export async function estimateLibraryStorage(): Promise<LibraryStorageEstimate> {
  let libraryBytes = 0;
  let studyCount = 0;
  let seriesCount = 0;
  if (isIndexedDbAvailable()) {
    try {
      const db = await openLibraryDb();
      const tx = db.transaction(['studies', 'series'], 'readonly');
      const studies = await idbReq<LibraryStudyRecord[]>(tx.objectStore('studies').getAll());
      const series = await idbReq<LibrarySeriesRecord[]>(tx.objectStore('series').getAll());
      studyCount = studies.length;
      seriesCount = series.length;
      libraryBytes = series.reduce((sum, s) => sum + (s.sizeBytes || 0), 0);
    } catch {
      // ignore
    }
  }
  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      browserUsageBytes = typeof est.usage === 'number' ? est.usage : null;
      browserQuotaBytes = typeof est.quota === 'number' ? est.quota : null;
    }
  } catch {
    // ignore
  }
  return {
    libraryBytes,
    maxLimitBytes: getLibraryMaxMb() * 1024 * 1024,
    browserUsageBytes,
    browserQuotaBytes,
    studyCount,
    seriesCount,
    opfsAvailable: isOpfsAvailable()
  };
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
