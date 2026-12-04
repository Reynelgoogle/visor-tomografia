export type Plane2D = 'axial' | 'coronal' | 'sagital';
export type ViewName = Plane2D | 'volume';

export type ToolMode =
  | 'explore'
  | 'window'
  | 'measure'
  | 'angle'
  | 'roi'
  | 'probe'
  | 'annotate'
  | 'segment'
  | 'brush'
  | 'eraser'
  | 'pan'
  | 'zoom';

export type RoiShape = 'ellipse' | 'rect' | 'circle' | 'polygon';
export type AnnotationKind = 'arrow' | 'text' | 'marker';
export type InterpolationMode = 'linear' | 'nearest';

export type Tool3DMode = 'orbit' | 'eraseInside' | 'keepInside';

export type SegmentPresetId =
  | 'vascular'
  | 'bone'
  | 'organ'
  | 'digestive'
  | 'lung'
  | 'calculus'
  | 'bladder'
  | 'custom';

export interface SegmentItem {
  id: number; // 1..16 (stored in lower 7 bits of mask Uint8Array)
  name: string;
  preset: SegmentPresetId;
  color: string; // #RRGGBB
  visible: boolean;
  opacity: number; // 0.1..1
  voxelCount: number;
  volumeMl: number;
  meanHU: number;
  maxHU?: number;
  seedHU: number;
  method?: 'region-grow' | 'threshold' | 'manual';
}

export type MprProjectionMode = 'thin' | 'mip' | 'minip' | 'avg';
export type ColorMapId = 'gray' | 'hot' | 'viridis' | 'cardiac' | 'pet';

export type RenderMode3D = 'vr' | 'mip' | 'minip' | 'avg' | 'drr' | 'surface';
export type TransferPreset3DId =
  | 'bone'
  | 'angio'
  | 'viscera'
  | 'kidney'
  | 'gi'
  | 'soft'
  | 'airways'
  | 'lung'
  | 'manual';

export type LayoutMode =
  | 'quad'
  | 'threePlusOne'
  | 'mprStrip'
  | 'compare'
  | 'axial'
  | 'coronal'
  | 'sagital'
  | 'volume';

export interface DicomTagEntry {
  tag: string;
  vr: string;
  name: string;
  value: string;
}

export interface VolumeGeometry {
  iop: [number, number, number, number, number, number];
  ipp0: [number, number, number];
  normal: [number, number, number];
  /** Projection (mm) along slice normal for each ordered slice index 0..nz-1 */
  slicePositions: number[];
  irregularSpacing: boolean;
  minGapMm: number;
  maxGapMm: number;
  gantryTiltDeg: number;
  patientPosition: string;
  hasPhysicalSpacing: boolean;
  isMonochrome1: boolean;
  rescaleSlope: number;
  rescaleIntercept: number;
}

export interface StudyMeta {
  patient: string;
  patientId: string;
  study: string;
  studyDate: string;
  studyTime?: string;
  acquisitionTime?: string;
  series: string;
  modality: string;
  institution: string;
  manufacturer: string;
  manufacturerModel?: string;
  kvp: string;
  tubeCurrent: string;
  sliceThicknessMm?: number;
  transferSyntax?: string;
  studyInstanceUid?: string;
  seriesInstanceUid?: string;
  frameOfReferenceUid?: string;
  sopInstanceUidFirst?: string;
  phaseLabel?: string;
  isSynthetic: boolean;
  phantomId?: 'craneo' | 'torax' | 'abdomen';
  defaultWW?: number;
  defaultWL?: number;
}

export type VolumePixelArray = Float32Array | Int16Array;

export interface VolumeData {
  id: string;
  nx: number;
  ny: number;
  nz: number;
  spx: number;
  spy: number;
  spz: number;
  data: VolumePixelArray;
  huMin: number;
  huMax: number;
  meta: StudyMeta;
  tags: DicomTagEntry[];
  geometry?: VolumeGeometry;
  sopInstanceUids?: string[];
}

export interface LoadedSeries {
  seriesUid: string;
  seriesNumber: number;
  seriesDesc: string;
  modality: string;
  sliceCount: number;
  rows: number;
  cols: number;
  patientKey: string;
  patientName: string;
  patientId: string;
  studyUid: string;
  studyDesc: string;
  studyDate: string;
  studyTime: string;
  acquisitionTime: string;
  manufacturer: string;
  manufacturerModel: string;
  phaseLabel: string;
  transferSyntax: string;
  irregularSpacing: boolean;
  duplicateCount: number;
  volume: VolumeData;
}

export interface StudyTreeStudy {
  studyUid: string;
  studyDesc: string;
  studyDate: string;
  studyTime: string;
  modalities: string[];
  isMultiphase: boolean;
  series: LoadedSeries[];
}

export interface StudyTreePatient {
  patientKey: string;
  patientName: string;
  patientId: string;
  studies: StudyTreeStudy[];
}

export interface Viewport2DTransformState {
  zoom: number;
  panX: number;
  panY: number;
  flipH: boolean;
  flipV: boolean;
  rot90: number; // 0, 1, 2, 3 (multiples of 90 deg)
}

export interface LengthMeasurement {
  id: number;
  view: Plane2D;
  slice: number;
  obliqueDeg?: number;
  obliqueTiltDeg?: number;
  u1: number;
  v1: number;
  u2: number;
  v2: number;
  mm: number;
  label?: string;
}

export interface AngleMeasurement {
  id: number;
  view: Plane2D;
  slice: number;
  obliqueDeg?: number;
  obliqueTiltDeg?: number;
  u1: number;
  v1: number;
  u2: number; // vertex
  v2: number;
  u3: number;
  v3: number;
  deg: number;
  label?: string;
}

export interface RoiHistogram {
  min: number;
  max: number;
  bins: number[];
}

export interface RoiMeasurement {
  id: number;
  view: Plane2D;
  slice: number;
  obliqueDeg?: number;
  obliqueTiltDeg?: number;
  shape: RoiShape;
  u1: number;
  v1: number;
  u2: number;
  v2: number;
  points?: Array<{ u: number; v: number }>;
  mean: number;
  stdDev: number;
  min: number;
  max: number;
  count: number;
  areaMm: number;
  perimeterMm: number;
  histogram?: RoiHistogram;
  label?: string;
}

export interface HuProbe {
  id: number;
  view: Plane2D;
  slice: number;
  u: number;
  v: number;
  x: number;
  y: number;
  z: number;
  hu: number;
  label?: string;
}

export interface TextAnnotation {
  id: number;
  view: Plane2D;
  slice: number;
  kind: AnnotationKind;
  u1: number;
  v1: number;
  u2?: number; // arrow tail
  v2?: number;
  label: string;
  color: string;
}

export interface WindowPresetItem {
  id: string;
  label: string;
  ww: number;
  wl: number;
  isCustom?: boolean;
}

export interface ClipBox {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
}

export interface Camera3DState {
  yaw: number;
  pitch: number;
  dist: number;
  panX?: number;
  panY?: number;
  ortho?: boolean;
}

export interface Settings3D {
  renderMode: RenderMode3D;
  preset: TransferPreset3DId;
  thresholdHU: number;
  opacity: number;
  shading: number;
  brightness: number;
  edgeBoost: number;
  contrastScale: number;
  showCrosshairs: boolean;
  showClipBox: boolean;
  autoSpin: boolean;
  highQuality: boolean;
  bgMode: 'black' | 'navy' | 'white';
}

/* ======= Phase 4: Comparison & Reports ======= */

export interface CapturedSnapshot {
  id: string;
  view: string;
  caption: string;
  dataUrl: string;
  createdAt: string;
}

export interface ComparisonDeltaEntry {
  id: string;
  label: string;
  priorMm: number;
  currentMm: number;
  priorVolMl?: number;
  currentVolMl?: number;
  notes: string;
}

/* ======= Phase 5: Urology Clinical Module ======= */

export type Laterality = 'Derecho' | 'Izquierdo' | 'Bilateral' | 'Línea media';

export type StoneLocation =
  | 'Cáliz superior'
  | 'Cáliz medio'
  | 'Cáliz inferior'
  | 'Pelvis renal'
  | 'Unión pieloureteral (UPU)'
  | 'Uréter proximal'
  | 'Uréter medio'
  | 'Uréter distal'
  | 'Unión ureterovesical (UUV)'
  | 'Vejiga';

export type HydronephrosisGrade = 'Ausente' | 'Grado I (leve)' | 'Grado II (moderada)' | 'Grado III' | 'Grado IV (severa)';

export interface LithiasisEntry {
  id: string;
  laterality: Laterality;
  location: StoneLocation;
  axisXmm: number;
  axisYmm: number;
  axisZmm: number;
  maxDiameterMm: number;
  meanHU: number;
  maxHU: number;
  /** Manual ellipsoid estimate (clearly separated from segmented volume) */
  manualEllipsoidMl: number;
  /** Segmented voxel volume linked from SegmentationPanel (optional) */
  segmentedVolumeMl?: number;
  linkedSegmentName?: string;
  /** Skin-to-stone distance in mm */
  ssdMm: number | null;
  hydronephrosis: HydronephrosisGrade;
  priorMaxMm?: number | null;
  coordsVoxel?: { x: number; y: number; z: number };
  notes: string;
}

export interface RenalMassEntry {
  id: string;
  laterality: Laterality;
  axisXmm: number;
  axisYmm: number;
  axisZmm: number;
  ellipsoidVolMl: number;
  segmentedVolMl?: number;
  linkedSegmentName?: string;
  /** Anatomical descriptors aligned with RENAL nephrometry (NO automated unvalidated score) */
  exophyticProp: '≥50% exofítica' | '<50% exofítica' | 'Totalmente endofítica';
  nearnessSinusMm: string; // '>7 mm', '4–7 mm', '≤4 mm'
  anteriorPosterior: 'Anterior' | 'Posterior' | 'No definible (x)';
  polarLocation: 'Polo superior' | 'Interpolar' | 'Polo inferior' | 'Cruza línea polar' | 'Hiliar';
  sinusRelation: string;
  collectingSystemRelation: string;
  priorMaxMm?: number | null;
  notes: string;
}

export interface ProstatePelvisEntry {
  prostateTransverseMm: number | null;
  prostateApMm: number | null;
  prostateCcMm: number | null;
  prostateEllipsoidMl: number | null;
  bladderTransverseMm: number | null;
  bladderApMm: number | null;
  bladderCcMm: number | null;
  bladderEllipsoidMl: number | null;
  pelvicLesionNotes: string;
  uroCtUreterNotes: string;
  uroCtHydronephrosis: HydronephrosisGrade;
}

export interface UreterTrackPoint {
  id: string;
  side: 'Derecho' | 'Izquierdo';
  x: number;
  y: number;
  z: number;
  label: string;
}

export interface UrologyCaseData {
  seriesUid: string;
  stones: LithiasisEntry[];
  masses: RenalMassEntry[];
  pelvis: ProstatePelvisEntry;
  ureterTrack: UreterTrackPoint[];
}

/* ======= Phase 7: Modular Licensing, Audit & AI Extensibility ======= */

export type LicenseTier = 'BASIC' | 'PROFESSIONAL' | 'SPECIALTY' | 'ENTERPRISE';

export interface FeatureModuleDef {
  id: string;
  name: string;
  tier: LicenseTier;
  description: string;
  status: 'active' | 'architecture';
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: string;
  detail: string;
}

export interface DicomWebServerConfig {
  id: string;
  name: string;
  baseUrl: string;
  qidoPath: string;
  wadoPath: string;
  stowPath: string;
  authType: 'none' | 'bearer';
  /** Token held in memory only; never persisted to localStorage in plain text by default */
  bearerToken?: string;
}

export interface AiInferenceFinding {
  id: string;
  category: string;
  label: string;
  confidence?: number;
  voxel?: { x: number; y: number; z: number };
  dimensionsMm?: [number, number, number];
  volumeMl?: number;
  disclaimer: string;
}

export interface AiAssistPlugin {
  id: string;
  name: string;
  version: string;
  regulatoryStatus: 'research-only' | 'validated';
  capabilities: Array<
    | 'lithiasis-detection'
    | 'renal-segmentation'
    | 'nodule-detection'
    | 'lesion-tracking'
    | 'report-draft'
  >;
  run: (volume: VolumeData, signal?: AbortSignal) => Promise<AiInferenceFinding[]>;
}
