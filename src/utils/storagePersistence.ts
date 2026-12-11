import type {
  AiAssistPlugin,
  AngleMeasurement,
  AuditLogEntry,
  CobbAngleMeasurement,
  ComparisonDeltaEntry,
  FeatureModuleDef,
  HuProbe,
  KeyImageItem,
  LengthMeasurement,
  RecistMeasurement,
  RoiMeasurement,
  ShutterBox,
  TextAnnotation
} from '../types/dicom';

/* ======================== Series Annotations Persistence ======================== */

const ANN_PREFIX = 'visor_tomo_ann_v1_';

export interface PersistedSeriesAnnotations {
  seriesUid: string;
  updatedAt: string;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  cobbAngles?: CobbAngleMeasurement[];
  recistMeasures?: RecistMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  shutterBoxes?: ShutterBox[];
  keyImages?: KeyImageItem[];
}

function safeKey(prefix: string, uid: string): string {
  return prefix + uid.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96);
}

export function loadSeriesAnnotations(seriesUid: string): PersistedSeriesAnnotations | null {
  try {
    if (!seriesUid) return null;
    const raw = window.localStorage.getItem(safeKey(ANN_PREFIX, seriesUid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSeriesAnnotations>;
    return {
      seriesUid,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      lengths: Array.isArray(parsed.lengths) ? parsed.lengths : [],
      angles: Array.isArray(parsed.angles) ? parsed.angles : [],
      cobbAngles: Array.isArray(parsed.cobbAngles) ? parsed.cobbAngles : [],
      recistMeasures: Array.isArray(parsed.recistMeasures) ? parsed.recistMeasures : [],
      rois: Array.isArray(parsed.rois) ? parsed.rois : [],
      probes: Array.isArray(parsed.probes) ? parsed.probes : [],
      textAnnotations: Array.isArray(parsed.textAnnotations) ? parsed.textAnnotations : [],
      shutterBoxes: Array.isArray(parsed.shutterBoxes) ? parsed.shutterBoxes : [],
      keyImages: Array.isArray(parsed.keyImages) ? parsed.keyImages : []
    };
  } catch {
    return null;
  }
}

export function saveSeriesAnnotations(payload: PersistedSeriesAnnotations): void {
  try {
    if (!payload.seriesUid) return;
    const isEmpty =
      payload.lengths.length === 0 &&
      payload.angles.length === 0 &&
      (payload.cobbAngles?.length ?? 0) === 0 &&
      (payload.recistMeasures?.length ?? 0) === 0 &&
      payload.rois.length === 0 &&
      payload.probes.length === 0 &&
      payload.textAnnotations.length === 0 &&
      (payload.shutterBoxes?.length ?? 0) === 0 &&
      (payload.keyImages?.length ?? 0) === 0;
    const key = safeKey(ANN_PREFIX, payload.seriesUid);
    if (isEmpty) {
      window.localStorage.removeItem(key);
    } else {
      // Strip heavy thumbnail data URLs if present so localStorage quota stays lean
      const compactKeyImages = payload.keyImages?.map((ki) =>
        ki.thumbnailDataUrl && ki.thumbnailDataUrl.length > 24000
          ? { ...ki, thumbnailDataUrl: undefined }
          : ki
      );
      window.localStorage.setItem(
        key,
        JSON.stringify({ ...payload, keyImages: compactKeyImages })
      );
    }
  } catch {
    // Ignore quota errors
  }
}

/* ======================== Comparison Deltas Storage ======================== */

const COMP_KEY = 'visor_tomo_compare_deltas_v1';

export function loadComparisonDeltas(pairKey: string): ComparisonDeltaEntry[] {
  try {
    const raw = window.localStorage.getItem(safeKey(COMP_KEY + '_', pairKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveComparisonDeltas(pairKey: string, entries: ComparisonDeltaEntry[]): void {
  try {
    window.localStorage.setItem(safeKey(COMP_KEY + '_', pairKey), JSON.stringify(entries));
  } catch {
    // Ignore quota errors
  }
}

/* ======================== Local Audit Log ======================== */

const AUDIT_KEY = 'visor_tomo_audit_v1';
const MAX_AUDIT_ENTRIES = 200;

export function loadAuditLog(): AuditLogEntry[] {
  try {
    const raw = window.localStorage.getItem(AUDIT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendAuditLog(action: string, detail: string): AuditLogEntry[] {
  const entry: AuditLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    action,
    detail: detail.slice(0, 220)
  };
  const current = loadAuditLog();
  const next = [entry, ...current].slice(0, MAX_AUDIT_ENTRIES);
  try {
    window.localStorage.setItem(AUDIT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearAuditLog(): void {
  try {
    window.localStorage.removeItem(AUDIT_KEY);
  } catch {
    // Ignore
  }
}

/* ======================== Phase 7: Modular Licensing Registry ======================== */

export const FEATURE_MODULES: FeatureModuleDef[] = [
  {
    id: 'core-dicom',
    name: 'Motor DICOM y Geometría 3D',
    tier: 'BASIC',
    description: 'Importación individual/carpeta/ZIP, deduplicación SOP, IOP/IPP, HU exactas y anonimización.',
    status: 'active'
  },
  {
    id: 'viewer-2d',
    name: 'Visor 2D y Mediciones Clínicas',
    tier: 'BASIC',
    description: 'Zoom, pan, rotación, presets W/L editables, cine, escala física, regla, ángulo, ROI + histograma y anotaciones.',
    status: 'active'
  },
  {
    id: 'mpr-3d',
    name: 'MPR Oblicuo Dual y Volumen 3D WebGL2',
    tier: 'PROFESSIONAL',
    description: 'Reconstrucción multiplanar 2 ejes, MIP/MinIP/AvgIP, DRR, isosuperficie, cámara ortográfica/perspectiva y Clip Box.',
    status: 'active'
  },
  {
    id: 'compare-pdf',
    name: 'Comparación Evolutiva y Reportes PDF / DICOM SC',
    tier: 'PROFESSIONAL',
    description: 'Estudio previo vs actual con sincronización explícita, PDF trazable, vídeo WebM y Secondary Capture (.dcm).',
    status: 'active'
  },
  {
    id: 'segmentation-stl',
    name: 'Segmentación 3D y Exportación STL',
    tier: 'SPECIALTY',
    description: 'Region Growing, umbral HU, pincel/borrador 2D, bisturí 3D, quita-mesa y malla binaria STL suavizada en mm.',
    status: 'active'
  },
  {
    id: 'dicomweb-pacs',
    name: 'Conectividad DICOMweb (QIDO / WADO / STOW)',
    tier: 'ENTERPRISE',
    description: 'Cliente HTTP real con autenticación Bearer en memoria y registro de auditoría local.',
    status: 'active'
  },
  {
    id: 'ai-plugin-api',
    name: 'API Extensible de Asistencia IA',
    tier: 'ENTERPRISE',
    description: 'Interfaz contractual para registrar modelos validados externos sin simulación local.',
    status: 'architecture'
  }
];

/**
 * All modules remain unlocked during development/evaluation.
 * Production builds can plug a signed license validator into this gate.
 */
export function isModuleEnabled(_moduleId: string): boolean {
  return true;
}

/* ======================== Phase 7: AI Assist Plugin Registry ======================== */

const registeredAiPlugins = new Map<string, AiAssistPlugin>();

export function registerAiPlugin(plugin: AiAssistPlugin): void {
  registeredAiPlugins.set(plugin.id, plugin);
}

export function unregisterAiPlugin(id: string): void {
  registeredAiPlugins.delete(id);
}

export function getAiPlugins(): AiAssistPlugin[] {
  return Array.from(registeredAiPlugins.values());
}
