import type { SecuritySettings, SessionSnapshot } from '../types/dicom';

const SESSION_KEY = 'visor_tomo_session_snapshot_v1';
const SESSION_SCHEMA_VERSION = 1;

export function saveSessionSnapshot(snapshot: Omit<SessionSnapshot, 'version' | 'savedAt'>): boolean {
  try {
    if (!snapshot.studyUid || !snapshot.activeSeriesUid) return false;
    const payload: SessionSnapshot = {
      ...snapshot,
      version: SESSION_SCHEMA_VERSION,
      savedAt: new Date().toISOString()
    };
    globalThis.localStorage?.setItem(SESSION_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadLastSessionSnapshot(security?: SecuritySettings): SessionSnapshot | null {
  try {
    // Never expose or auto-restore prior session when user explicitly logged out or locked encrypted vault
    if (security?.loggedOut) return null;
    const raw = globalThis.localStorage?.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionSnapshot>;
    if (
      !parsed ||
      typeof parsed.studyUid !== 'string' ||
      !parsed.studyUid ||
      typeof parsed.activeSeriesUid !== 'string' ||
      !parsed.activeSeriesUid ||
      !Array.isArray(parsed.openSeriesUids)
    ) {
      return null;
    }
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
      studyUid: parsed.studyUid,
      studyLabel: typeof parsed.studyLabel === 'string' ? parsed.studyLabel : 'Estudio DICOM',
      openSeriesUids: parsed.openSeriesUids.filter((u): u is string => typeof u === 'string'),
      activeSeriesUid: parsed.activeSeriesUid,
      compareSeriesUid: typeof parsed.compareSeriesUid === 'string' ? parsed.compareSeriesUid : '',
      fusionSeriesUid: typeof parsed.fusionSeriesUid === 'string' ? parsed.fusionSeriesUid : '',
      layout: parsed.layout ?? 'mprStrip',
      ww: typeof parsed.ww === 'number' && Number.isFinite(parsed.ww) ? parsed.ww : 400,
      wl: typeof parsed.wl === 'number' && Number.isFinite(parsed.wl) ? parsed.wl : 40,
      invert: Boolean(parsed.invert),
      colormap: parsed.colormap ?? 'gray',
      projMode: parsed.projMode ?? 'thin',
      slabMm: typeof parsed.slabMm === 'number' && Number.isFinite(parsed.slabMm) ? parsed.slabMm : 10,
      pos:
        parsed.pos &&
        typeof parsed.pos.x === 'number' &&
        typeof parsed.pos.y === 'number' &&
        typeof parsed.pos.z === 'number'
          ? parsed.pos
          : { x: 0, y: 0, z: 0 },
      obliqueDeg: typeof parsed.obliqueDeg === 'number' ? parsed.obliqueDeg : 0,
      obliqueTiltDeg: typeof parsed.obliqueTiltDeg === 'number' ? parsed.obliqueTiltDeg : 0,
      transforms2D: parsed.transforms2D,
      camera3D: parsed.camera3D,
      clipBox: parsed.clipBox,
      settings3D: parsed.settings3D,
      fusionTransform: parsed.fusionTransform,
      fusionOpacity: typeof parsed.fusionOpacity === 'number' ? parsed.fusionOpacity : 0.45,
      fusionMode: parsed.fusionMode ?? 'overlay',
      fusionColormap: parsed.fusionColormap ?? 'hot',
      measurements3D: Array.isArray(parsed.measurements3D) ? parsed.measurements3D : [],
      centerlines: Array.isArray(parsed.centerlines) ? parsed.centerlines : []
    };
  } catch {
    return null;
  }
}

export function clearSavedSessionSnapshot(): void {
  try {
    globalThis.localStorage?.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export function createDebouncedSessionSaver(delayMs = 1200) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    schedule(snapshot: Omit<SessionSnapshot, 'version' | 'savedAt'>) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        saveSessionSnapshot(snapshot);
      }, delayMs);
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }
  };
}
