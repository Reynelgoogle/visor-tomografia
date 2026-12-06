export type Plane2D = 'axial' | 'coronal' | 'sagital';
export type ViewName = Plane2D | 'volume';

export type ToolMode =
  | 'explore'
  | 'window'
  | 'measure'
  | 'angle'
  | 'cobb'
  | 'recist'
  | 'roi'
  | 'probe'
  | 'annotate'
  | 'magnifier'
  | 'shutter'
  | 'calibrate'
  | 'segment'
  | 'brush'
  | 'eraser'
  | 'pan'
  | 'zoom';

export type VoiLutShape = 'linear' | 'sigmoid' | 'logarithmic' | 'exponential';
export type MprCut3DMode = 'none' | 'axial' | 'coronal' | 'sagital' | 'octant';
export type WindowArrangementMode = 'tabs' | 'tile-1x2' | 'tile-2x2' | 'floating';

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
export type ColorMapId = 'gray' | 'hot' | 'viridis' | 'cardiac' | 'pet' | 'cividis' | 'inferno';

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
  | 'fusion'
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

/* ======= Roadmap A–K Extended Workstation Types ======= */

export type AppLanguage = 'es' | 'en';

export type LocalRole = 'viewer' | 'reporter' | 'admin';

export type AnonymizationProfile = 'standard' | 'strict' | 'research';

export interface SecuritySettings {
  encryptionEnabled: boolean;
  autoLockMinutes: number; // 0 = disabled
  role: LocalRole;
  anonymizationProfile: AnonymizationProfile;
  optInErrorLog: boolean;
  /** PBKDF2 salt (base64) — never stores plaintext password */
  vaultSaltB64?: string;
  /** Encrypted known verifier phrase (base64 iv + ciphertext) */
  vaultVerifierB64?: string;
  vaultIterations?: number;
  lastLockedAt?: string;
  loggedOut?: boolean;
}

export interface LibraryStudyRecord {
  studyUid: string;
  patientName: string;
  patientId: string;
  studyDesc: string;
  studyDate: string;
  studyTime: string;
  modalities: string[];
  seriesCount: number;
  totalSlices: number;
  sizeBytes: number;
  encrypted: boolean;
  favorite: boolean;
  tags: string[];
  thumbnailDataUrl: string;
  importedAt: string;
  lastOpenedAt: string;
  schemaVersion: number;
}

export interface LibrarySeriesRecord {
  seriesUid: string;
  studyUid: string;
  seriesNumber: number;
  seriesDesc: string;
  modality: string;
  sliceCount: number;
  rows: number;
  cols: number;
  spx: number;
  spy: number;
  spz: number;
  huMin: number;
  huMax: number;
  pixelType: 'int16' | 'float32';
  storageMode: 'idb' | 'opfs';
  opfsFileName?: string;
  sizeBytes: number;
  encrypted: boolean;
  patientKey: string;
  patientName: string;
  patientId: string;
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
  meta: StudyMeta;
  geometry?: VolumeGeometry;
  sopInstanceUids?: string[];
  tags: DicomTagEntry[];
  /** Present only when storageMode === 'idb' and not encrypted */
  ivB64?: string;
}

export interface SessionSnapshot {
  version: number;
  savedAt: string;
  studyUid: string;
  studyLabel: string;
  openSeriesUids: string[];
  activeSeriesUid: string;
  compareSeriesUid: string;
  fusionSeriesUid: string;
  layout: LayoutMode;
  ww: number;
  wl: number;
  invert: boolean;
  colormap: ColorMapId;
  projMode: MprProjectionMode;
  slabMm: number;
  pos: { x: number; y: number; z: number };
  obliqueDeg: number;
  obliqueTiltDeg: number;
  transforms2D?: Partial<Record<Plane2D, Viewport2DTransformState>>;
  camera3D?: Camera3DState;
  clipBox?: ClipBox;
  settings3D?: Partial<Settings3D>;
  fusionTransform?: RegistrationTransform3D;
  fusionOpacity?: number;
  fusionMode?: FusionMode;
  fusionColormap?: ColorMapId;
  measurements3D?: Measurement3D[];
  centerlines?: CenterlinePath[];
}

export interface HangingProtocolRule {
  id: string;
  name: string;
  enabled: boolean;
  builtIn?: boolean;
  priority: number;
  modality: string; // '' = any, e.g. 'CT', 'MR', 'PT'
  studyDescPattern: string; // substring or regex (case-insensitive)
  minSeriesCount: number;
  layout: LayoutMode;
  windowPresetId?: string;
  ww?: number;
  wl?: number;
  colormap: ColorMapId;
  preset3D?: TransferPreset3DId;
  showLeftPanel: boolean;
  showRightPanel: boolean;
}

export type FusionMode = 'overlay' | 'difference' | 'side-by-side' | 'flicker';

export interface RegistrationTransform3D {
  txMm: number;
  tyMm: number;
  tzMm: number;
  rxDeg: number;
  ryDeg: number;
  rzDeg: number;
  /** Manual uniform scale factor (1.0 for strict rigid transform) */
  scale: number;
  mode: 'identity' | 'auto-lps' | 'auto-intensity' | 'auto-landmarks' | 'manual';
  updatedAt: string;
  metrics?: {
    ncc: number;
    mae: number;
    overlapPct: number;
    iterations: number;
    elapsedMs: number;
  };
}

export interface LandmarkPair3D {
  id: string;
  label: string;
  fixedVoxel: { x: number; y: number; z: number };
  movingVoxel: { x: number; y: number; z: number };
}

export interface CenterlinePoint3D {
  x: number; // voxel space
  y: number;
  z: number;
  arcLengthMm: number;
}

export interface CenterlineCrossSection {
  index: number;
  arcLengthMm: number;
  minDiameterMm: number;
  maxDiameterMm: number;
  meanDiameterMm: number;
  areaMm2: number;
  meanHU: number;
  maxHU: number;
  stenosisPct: number;
}

export interface CenterlinePath {
  id: string;
  name: string;
  seedPoints: Array<{ x: number; y: number; z: number }>;
  lumenThresholdHU: number;
  referenceIndex: number;
  createdAt: string;
}

export interface Measurement3D {
  id: string;
  kind: 'distance3d' | 'angle3d';
  label: string;
  points: Array<{ x: number; y: number; z: number }>;
  value: number; // mm or deg
  unit: 'mm' | 'deg';
  createdAt: string;
}

export type StructuredReportTemplateId =
  | 'general'
  | 'thorax'
  | 'abdomen'
  | 'uro_stone'
  | 'renal_mass'
  | 'trauma'
  | 'oncology'
  | 'angio_ct'
  | 'followup'
  | string;

export interface StructuredReportTemplate {
  id: StructuredReportTemplateId;
  label: string;
  defaultTitle: string;
  technique: string;
  comparison: string;
  findings: string;
  impression: string;
  recommendations: string;
  isCustom?: boolean;
}

export interface StructuredReportDraft {
  seriesUid: string;
  templateId: StructuredReportTemplateId;
  title: string;
  technique: string;
  comparison: string;
  findings: string;
  impression: string;
  recommendations: string;
  signerName: string;
  signerRole: string;
  signedAt: string;
  updatedAt: string;
  insertedMeasureKeys: string[];
}

export type DicomExportKind = 'seg' | 'sr' | 'rtstruct' | 'gsps' | 'sc';

export interface DicomDirEntry {
  recordType: 'PATIENT' | 'STUDY' | 'SERIES' | 'IMAGE' | 'OTHER';
  patientName?: string;
  patientId?: string;
  studyUid?: string;
  studyDesc?: string;
  studyDate?: string;
  seriesUid?: string;
  seriesDesc?: string;
  modality?: string;
  sopInstanceUid?: string;
  referencedFileId?: string; // normalized forward-slash path
  instanceNumber?: number;
}

export interface PacsDimseServerConfig {
  id: string;
  name: string;
  host: string;
  port: number;
  calledAeTitle: string;
  callingAeTitle: string;
  localMovePort: number;
  tlsEnabled: boolean;
  timeoutSec: number;
}

export interface WorklistItem {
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
}

export interface ImportQueueItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  status: 'queued' | 'parsing' | 'done' | 'duplicate' | 'skipped' | 'error' | 'cancelled';
  message?: string;
}

export interface PerfMetricEntry {
  kind:
    | 'parseMs'
    | 'reconstructMs'
    | 'firstImageMs'
    | 'sliceChangeMs'
    | 'rotate3DMs'
    | 'segmentMs'
    | 'registerMs'
    | 'exportMs'
    | 'aiQuantMs';
  ms: number;
  timestamp: string;
  note?: string;
}

export type ShortcutActionId =
  | 'openFiles'
  | 'openLibrary'
  | 'commandPalette'
  | 'toggleLeftPanel'
  | 'toggleRightPanel'
  | 'togglePanelsBoth'
  | 'toolExplore'
  | 'toolWindow'
  | 'toolMeasure'
  | 'toolAngle'
  | 'toolRoi'
  | 'toolProbe'
  | 'toolPan'
  | 'toolZoom'
  | 'copyAnnotation'
  | 'pasteAnnotation'
  | 'lockSession'
  | 'exportReport'
  | 'openFusion'
  | 'openAdvanced3D';

export type ShortcutMap = Record<ShortcutActionId, string>;

export interface AgatstonLesion {
  id: string;
  voxelCount: number;
  areaMm2: number;
  volumeMm3: number;
  maxHU: number;
  meanHU: number;
  weight: 1 | 2 | 3 | 4;
  agatstonScore: number;
  centroidVoxel: { x: number; y: number; z: number };
}

export interface AgatstonSummary {
  thresholdHU: number;
  minAreaMm2: number;
  totalAgatston: number;
  totalVolumeMm3: number;
  lesionCount: number;
  lesions: AgatstonLesion[];
  elapsedMs: number;
  disclaimer: string;
}

export interface AiRadiomicsResult {
  targetName: string;
  voxelCount: number;
  volumeMl: number;
  meanHU: number;
  stdDevHU: number;
  minHU: number;
  maxHU: number;
  medianHU: number;
  p10HU: number;
  p25HU: number;
  p75HU: number;
  p90HU: number;
  iqrHU: number;
  skewness: number;
  kurtosis: number;
  entropyBits: number;
  energy: number;
  histogramBins: number[];
  elapsedMs: number;
  disclaimer: string;
}

export interface AiQuantPluginV1 {
  apiVersion: '1.0';
  id: string;
  name: string;
  version: string;
  kind: 'deterministic-local' | 'external-http';
  regulatoryStatus: 'research-only' | 'non-diagnostic-aid';
  description: string;
  defaultEnabled: false;
  requiresConsent?: boolean;
  run: (ctx: {
    volume: VolumeData;
    maskData?: Uint8Array;
    segmentId?: number;
    segmentName?: string;
    thresholdHU?: number;
    signal?: AbortSignal;
    onProgress?: (pct: number, msg: string) => void;
  }) => Promise<{
    findings: AiInferenceFinding[];
    summaryText: string;
    metrics?: Record<string, number | string>;
  }>;
}

/* ======= Weasis-Inspired Extensions & Multi-Study Windowing ======= */

export interface CobbAngleMeasurement {
  id: number;
  view: Plane2D;
  slice: number;
  obliqueDeg?: number;
  obliqueTiltDeg?: number;
  /** First reference segment (upper endplate) */
  a1: { u: number; v: number };
  a2: { u: number; v: number };
  /** Second reference segment (lower endplate) */
  b1: { u: number; v: number };
  b2: { u: number; v: number };
  deg: number;
  label?: string;
}

export interface RecistMeasurement {
  id: number;
  view: Plane2D;
  slice: number;
  obliqueDeg?: number;
  obliqueTiltDeg?: number;
  /** Primary long axis */
  l1: { u: number; v: number };
  l2: { u: number; v: number };
  longMm: number;
  /** Orthogonal short axis */
  s1: { u: number; v: number };
  s2: { u: number; v: number };
  shortMm: number;
  label?: string;
}

export interface ShutterBox {
  id: number;
  view: Plane2D;
  /** If true, masks across ALL slices of this plane (ideal for burned-in headers/watermarks) */
  applyAllSlices: boolean;
  slice: number;
  u1: number;
  v1: number;
  u2: number;
  v2: number;
  label?: string;
}

export interface KeyImageItem {
  id: string;
  seriesUid: string;
  view: Plane2D;
  slice: number;
  sopInstanceUid?: string;
  ww: number;
  wl: number;
  note: string;
  createdAt: string;
}

export interface ImportedSrNode {
  relationshipType: string;
  valueType: string;
  conceptName: string;
  value: string;
  unit?: string;
  children: ImportedSrNode[];
}

export interface ImportedSrDocument {
  id: string;
  sopInstanceUid: string;
  title: string;
  patientName: string;
  studyDate: string;
  modality: string;
  completionFlag?: string;
  verificationFlag?: string;
  nodes: ImportedSrNode[];
}

export interface ImportedRtContourSlice {
  sliceZ: number;
  /** Voxel coordinates (u = x, v = y) in axial plane */
  points: Array<{ u: number; v: number }>;
}

export interface ImportedRtRoi {
  id: string;
  roiNumber: number;
  name: string;
  color: string;
  visible: boolean;
  contours: ImportedRtContourSlice[];
}

export interface PetSuvParams {
  patientWeightKg: number | null;
  injectedDoseBq: number | null;
  halfLifeSec: number | null;
  injectionTimeSec: number | null;
  scanTimeSec: number | null;
  units: string;
  isEstimated: boolean;
}

export interface SpatialCalibration {
  originalSpx: number;
  originalSpy: number;
  factor: number;
  referenceMm: number;
}

export interface FloatingWindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
  zIndex: number;
}

export interface StudyWindowSnapshot {
  id: string;
  title: string;
  subtitle: string;
  modality: string;
  loadedSeries: LoadedSeries[];
  activeSeriesUid: string | null;
  compareSeriesUid: string | null;
  fusionSeriesUid: string;
  volume: VolumeData;
  pos: { x: number; y: number; z: number };
  ww: number;
  wl: number;
  lutShape: VoiLutShape;
  invert: boolean;
  colormap: ColorMapId;
  projMode: MprProjectionMode;
  slabMm: number;
  obliqueDeg: number;
  obliqueTiltDeg: number;
  layout: LayoutMode;
  enabled3D: boolean;
  activeView: ViewName;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  cobbAngles: CobbAngleMeasurement[];
  recistMeasures: RecistMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  shutterBoxes: ShutterBox[];
  keyImages: KeyImageItem[];
  segments: SegmentItem[];
  maskData: Uint8Array | null;
  importedSrDocs: ImportedSrDocument[];
  importedRtRois: ImportedRtRoi[];
  calibration: SpatialCalibration | null;
  measurements3D: Measurement3D[];
  aiFindings: AiInferenceFinding[];
  /** Individual floating MDI geometry */
  floatingRect?: FloatingWindowRect;
  /** Quick plane selection when rendered inside multi-window tile/floating view */
  tilePlane?: Plane2D;
}


