import React, { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  BookOpen,
  Box,
  Brush,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Compass,
  Contrast,
  Crosshair,
  Database,
  Eye,
  EyeOff,
  History,
  Layers,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Move,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pipette,
  Play,
  Plus,
  Ruler,
  Scale,
  Search,
  Server,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  SquareDashed,
  Star,
  Sun,
  Trash2,
  Triangle,
  Upload,
  X,
  ZoomIn
} from 'lucide-react';
import { ingestDicomFiles, type DicomLoadProgress } from './dicom/dicomLoader';
import { getDisplayMeta, voxelToPatientLPS } from './dicom/dicomGeometry';
import { createEmptyVolume } from './dicom/emptyVolume';
import type { CompanionImportResult } from './dicom/dicomCompanionReader';
import type { importAnnotationsFromXml } from './dicom/dicomPackageExporter';
import type { PaletteCommand } from './components/CommandPaletteModal';
import { DesktopMenuBar, type TopMenuGroup } from './components/DesktopMenuBar';
import { LockScreenOverlay } from './components/LockScreenOverlay';
import type { OptionsModalTab } from './components/OptionsModal';
import { RoiHistogramSpark } from './components/RoiHistogramSpark';
import type { SecurityHubTab } from './components/SecurityHubModal';
import { SegmentationPanel } from './components/SegmentationPanel';
import { StudyBrowserTree } from './components/StudyBrowserTree';
import { StudyWorkspaceBar } from './components/StudyWorkspaceBar';
import { Viewport2D } from './components/Viewport2D';
import type { WeasisModalTab } from './components/WeasisToolsModal';

import type { FeatureActionEntry } from './components/HelpCatalogModal';

const Advanced3DModal = lazy(() =>
  import('./components/Advanced3DModal').then((m) => ({ default: m.Advanced3DModal }))
);
const AiQuantModal = lazy(() =>
  import('./components/AiQuantModal').then((m) => ({ default: m.AiQuantModal }))
);
const CommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);
const CompareView = lazy(() =>
  import('./components/CompareView').then((m) => ({ default: m.CompareView }))
);
const DicomTagsModal = lazy(() =>
  import('./components/DicomTagsModal').then((m) => ({ default: m.DicomTagsModal }))
);
const DicomWebModal = lazy(() =>
  import('./components/DicomWebModal').then((m) => ({ default: m.DicomWebModal }))
);
const ExportReportModal = lazy(() =>
  import('./components/ExportReportModal').then((m) => ({ default: m.ExportReportModal }))
);
const FusionView = lazy(() =>
  import('./components/FusionView').then((m) => ({ default: m.FusionView }))
);
const HelpCatalogModal = lazy(() =>
  import('./components/HelpCatalogModal').then((m) => ({ default: m.HelpCatalogModal }))
);
const MultiWindowGrid = lazy(() =>
  import('./components/MultiWindowGrid').then((m) => ({ default: m.MultiWindowGrid }))
);
const OnboardingModal = lazy(() =>
  import('./components/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const OptionsModal = lazy(() =>
  import('./components/OptionsModal').then((m) => ({ default: m.OptionsModal }))
);
const SecurityHubModal = lazy(() =>
  import('./components/SecurityHubModal').then((m) => ({ default: m.SecurityHubModal }))
);
const StudyLibraryModal = lazy(() =>
  import('./components/StudyLibraryModal').then((m) => ({ default: m.StudyLibraryModal }))
);
const Viewport3D = lazy(() =>
  import('./components/Viewport3D').then((m) => ({ default: m.Viewport3D }))
);
const WeasisToolsModal = lazy(() =>
  import('./components/WeasisToolsModal').then((m) => ({ default: m.WeasisToolsModal }))
);
import type {
  AiInferenceFinding,
  AngleMeasurement,
  AnnotationKind,
  AppLanguage,
  AuditLogEntry,
  Camera3DState,
  CapturedSnapshot,
  ClipBox,
  CobbAngleMeasurement,
  ColorMapId,
  ComparisonDeltaEntry,
  FusionMode,
  HangingProtocolRule,
  HuProbe,
  ImportedRtRoi,
  ImportedSrDocument,
  InterpolationMode,
  KeyImageItem,
  LayoutMode,
  LengthMeasurement,
  LoadedSeries,
  Measurement3D,
  MprCut3DMode,
  MprProjectionMode,
  PetSuvParams,
  Plane2D,
  RecistMeasurement,
  RegistrationTransform3D,
  RenderMode3D,
  RoiMeasurement,
  RoiShape,
  SecuritySettings,
  SegmentItem,
  SegmentPresetId,
  SessionSnapshot,
  Settings3D,
  ShortcutMap,
  ShutterBox,
  SpatialCalibration,
  StudyWindowSnapshot,
  TextAnnotation,
  Tool3DMode,
  ToolMode,
  TransferPreset3DId,
  ViewName,
  Viewport2DTransformState,
  VoiLutShape,
  VolumeData,
  WindowArrangementMode,
  WindowPresetItem
} from './types/dicom';
import {
  applySpatialCalibrationToVolume,
  computeMprCrosshairClipBox,
  detectMultiphaseSeries,
  extractPetSuvParams,
  VOI_LUT_SHAPE_OPTIONS
} from './utils/weasisClinical';
import {
  COLORMAP_OPTIONS,
  get2DColorLut,
  loadCustomWindowPresets,
  mergeWindowPresets,
  saveCustomWindowPresets,
  TRANSFER_PRESETS_3D,
  tissueNameFromHU
} from './utils/colormaps';
import { extractMprSliceHU, getPlaneDims, sampleVoxel, sliceIndexToMm } from './utils/mprEngine';
import { getHoverVoxelInfo, subscribeHoverVoxel } from './utils/cursorProbeStore';
import {
  applyLassoSculpt3D,
  clearAllSegmentsFromMask,
  clearSegmentFromMask,
  createSegmentationMask,
  exportSegmentToBinarySTL,
  MAX_SEGMENTS,
  paintMaskBrush2D,
  recomputeSegmentStats,
  removeScannerTable3D,
  restoreAllSculptCuts,
  runRegionGrowing3D,
  runThresholdSegmentation3D,
  SEGMENT_PALETTE,
  SEGMENT_PRESETS,
  undoLastSculptCut,
  type SegmentationMask
} from './utils/segmentationEngine';
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
  SIDEBAR_WIDTH_PX,
  type AppPreferences
} from './utils/preferences';
import {
  appendAuditLog,
  clearAuditLog,
  loadAuditLog,
  loadComparisonDeltas,
  loadSeriesAnnotations,
  saveComparisonDeltas,
  saveSeriesAnnotations
} from './utils/storagePersistence';
import {
  clearActiveVaultKey,
  isVaultUnlocked,
  loadSecuritySettings,
  saveSecuritySettings
} from './utils/securityCrypto';
import {
  loadStudyFromLibrary,
  migrateLegacyLocalStorageAnnotations,
  saveSeriesToLibrary
} from './utils/studyLibraryDb';
import {
  clearSavedSessionSnapshot,
  createDebouncedSessionSaver,
  loadLastSessionSnapshot
} from './utils/sessionManager';
import {
  loadHangingProtocols,
  loadHangingProtocolsAutoApply,
  matchHangingProtocol
} from './utils/hangingProtocols';
import { createIdentityTransform } from './utils/registrationEngine';
import { loadAppLanguage, saveAppLanguage, t } from './i18n/translations';
import { loadShortcuts, matchesShortcut } from './utils/shortcuts';
import { getVolumeByteSize, volumeMemoryCache } from './utils/volumeLruCache';
import {
  closeDetachedWindowByTarget,
  createDetachedChannel,
  createDetachedIds,
  focusDetachedWindow,
  listTauriDetachedLabels,
  openDetachedOsOrPopupWindow,
  toggleTargetFullscreen,
  WINDOW_INSTANCE_ID,
  type DetachedBridgeMessage,
  type DetachedSessionPayload,
  type DetachedSyncPatch,
  type DetachedWindowSummary
} from './utils/detachedWindowBridge';

const DEFAULT_CLIP_BOX: ClipBox = {
  xMin: 0,
  xMax: 1,
  yMin: 0,
  yMax: 1,
  zMin: 0,
  zMax: 1
};

const DEFAULT_CAMERA: Camera3DState = {
  yaw: 0.48,
  pitch: -0.2,
  dist: 2.15
};

const DEFAULT_TRANSFORM: Viewport2DTransformState = {
  zoom: 1,
  panX: 0,
  panY: 0,
  flipH: false,
  flipV: false,
  rot90: 0
};

const CursorTelemetry = memo(
  ({ volume, pos }: { volume: VolumeData; pos: { x: number; y: number; z: number } }) => {
    const hoverVoxel = useSyncExternalStore(subscribeHoverVoxel, getHoverVoxelInfo);
    const readoutVoxel = hoverVoxel ?? {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      hu: sampleVoxel(volume, pos.x, pos.y, pos.z)
    };
    const lps = voxelToPatientLPS(volume, readoutVoxel.x, readoutVoxel.y, readoutVoxel.z);
    const isCT = volume.meta.modality === 'CT';

    return (
      <section className="space-y-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78]">
          {isCT ? 'Densidad bajo el cursor' : 'Intensidad bajo el cursor'}
        </h2>
        <div className="p-3 rounded-md bg-[#F1F0EA] border border-[#DEDAD0]/90 space-y-1">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-[26px] font-bold text-[#191C24]">
              {Math.round(readoutVoxel.hu)}
            </span>
            <span className="font-mono text-sm text-[#6A6E78]">{isCT ? 'HU' : 'u'}</span>
            {isCT && (
              <span className="ml-auto text-sm text-[#2E4F80] font-medium truncate">
                {tissueNameFromHU(readoutVoxel.hu)}
              </span>
            )}
          </div>
          <div className="font-mono text-[12.5px] text-[#6A6E78]">
            Vóxel ({readoutVoxel.x}, {readoutVoxel.y}, {readoutVoxel.z}) · z{' '}
            {sliceIndexToMm(volume, readoutVoxel.z).toFixed(1)} mm
          </div>
          <div className="font-mono text-[12px] text-[#8A8C92]">
            LPS {lps[0].toFixed(1)}, {lps[1].toFixed(1)}, {lps[2].toFixed(1)} mm
          </div>
        </div>
      </section>
    );
  }
);

const CursorTelemetryCompact = memo(
  ({ volume, pos }: { volume: VolumeData; pos: { x: number; y: number; z: number } }) => {
    const hoverVoxel = useSyncExternalStore(subscribeHoverVoxel, getHoverVoxelInfo);
    const hu = hoverVoxel ? hoverVoxel.hu : sampleVoxel(volume, pos.x, pos.y, pos.z);
    return (
      <span
        className="hidden md:inline-flex items-baseline gap-1 px-2 font-mono text-[13px] text-[#3A3D45] whitespace-nowrap shrink-0"
        title="Densidad HU bajo el cursor"
      >
        <strong className="font-semibold text-[#191C24]">{Math.round(hu)}</strong>
        <span className="text-[12px] text-[#8A8C92]">HU</span>
      </span>
    );
  }
);

export function App() {
  const [prefs, setPrefs] = useState<AppPreferences>(() => loadPreferences());
  const [volume, setVolume] = useState<VolumeData>(() => createEmptyVolume());
  const [loadedSeries, setLoadedSeries] = useState<LoadedSeries[]>([]);
  const [activeSeriesUid, setActiveSeriesUid] = useState<string | null>(null);
  const [compareSeriesUid, setCompareSeriesUid] = useState<string | null>(null);
  const hasStudy = loadedSeries.length > 0;
  const [anonymize, setAnonymize] = useState<boolean>(() => prefs.anonymizeByDefault);
  const [customPresets, setCustomPresets] = useState<WindowPresetItem[]>(() =>
    loadCustomWindowPresets()
  );
  const [savingPresetInline, setSavingPresetInline] = useState<boolean>(false);
  const [inlinePresetName, setInlinePresetName] = useState<string>('');
  const allWindowPresets = useMemo(() => mergeWindowPresets(customPresets), [customPresets]);

  const [pos, setPos] = useState<{ x: number; y: number; z: number }>(() => ({
    x: Math.floor(volume.nx / 2),
    y: Math.floor(volume.ny / 2),
    z: Math.floor(volume.nz / 2)
  }));
  const [ww, setWW] = useState<number>(() => volume.meta.defaultWW ?? 80);
  const [wl, setWL] = useState<number>(() => volume.meta.defaultWL ?? 40);
  const [invert, setInvert] = useState<boolean>(false);
  const [colormap, setColormap] = useState<ColorMapId>('gray');

  const [projMode, setProjMode] = useState<MprProjectionMode>('thin');
  const [slabMm, setSlabMm] = useState<number>(12);
  const [obliqueDeg, setObliqueDeg] = useState<number>(0);
  const [obliqueTiltDeg, setObliqueTiltDeg] = useState<number>(0);
  const [interpolation, setInterpolation] = useState<InterpolationMode>(
    () => prefs.defaultInterpolation
  );
  const [showCrosshairs, setShowCrosshairs] = useState<boolean>(() => prefs.showCrosshairsDefault);

  const [tool, setTool] = useState<ToolMode>('explore');
  const [roiShape, setRoiShape] = useState<RoiShape>(() => prefs.defaultRoiShape);
  const [annotationKind, setAnnotationKind] = useState<AnnotationKind>('arrow');
  const [activeView, setActiveView] = useState<ViewName>('axial');
  // Start in 1x3 MPR with 3D disabled by default for fast startup and low GPU memory in PC/Tauri
  const [enabled3D, setEnabled3D] = useState<boolean>(() => !prefs.start3DDisabled);
  const [layout, setLayout] = useState<LayoutMode>(() =>
    prefs.start3DDisabled ? 'mprStrip' : 'quad'
  );

  const [cinePlaying, setCinePlaying] = useState<boolean>(false);
  const [cineFps, setCineFps] = useState<number>(() => prefs.defaultCineFps);

  const [transforms, setTransforms] = useState<Record<Plane2D, Viewport2DTransformState>>({
    axial: { ...DEFAULT_TRANSFORM },
    coronal: { ...DEFAULT_TRANSFORM },
    sagital: { ...DEFAULT_TRANSFORM }
  });

  const [camera3D, setCamera3D] = useState<Camera3DState>(DEFAULT_CAMERA);
  const [clipBox, setClipBox] = useState<ClipBox>(DEFAULT_CLIP_BOX);
  const [tool3D, setTool3D] = useState<Tool3DMode>('orbit');
  const [settings3D, setSettings3D] = useState<Settings3D>(() => ({
    renderMode: 'vr',
    preset: 'bone',
    thresholdHU: 180,
    opacity: 0.9,
    shading: 0.85,
    brightness: 1.08,
    edgeBoost: 0.72,
    contrastScale: 1.0,
    showCrosshairs: prefs.default3DCrosshairs,
    showClipBox: false,
    autoSpin: false,
    highQuality: prefs.default3DHighQuality,
    bgMode: prefs.default3DBgMode
  }));

  // Lightweight 3D segmentation & lasso sculpt state (mask is lazily allocated on first use)
  const segMaskRef = useRef<SegmentationMask | null>(null);
  const [segMaskVersion, setSegMaskVersion] = useState<number>(0);
  const [segments, setSegments] = useState<SegmentItem[]>([]);
  const [segPreset, setSegPreset] = useState<SegmentPresetId>('organ');
  const [segToleranceHU, setSegToleranceHU] = useState<number>(() => prefs.defaultSegToleranceHU);
  const [segMaxRadiusMm, setSegMaxRadiusMm] = useState<number>(70);
  const [brushRadiusMm, setBrushRadiusMm] = useState<number>(6);
  const [activeBrushSegId, setActiveBrushSegId] = useState<number | null>(null);
  const [showBaseVolume, setShowBaseVolume] = useState<boolean>(true);
  const [showSegOverlay2D, setShowSegOverlay2D] = useState<boolean>(
    () => prefs.showSegOverlay2DDefault
  );
  const [isolatedSegId, setIsolatedSegId] = useState<number | null>(null);
  const [segNotice, setSegNotice] = useState<string | null>(null);

  const [lengths, setLengths] = useState<LengthMeasurement[]>([]);
  const [angles, setAngles] = useState<AngleMeasurement[]>([]);
  const [cobbAngles, setCobbAngles] = useState<CobbAngleMeasurement[]>([]);
  const [recistMeasures, setRecistMeasures] = useState<RecistMeasurement[]>([]);
  const [rois, setRois] = useState<RoiMeasurement[]>([]);
  const [probes, setProbes] = useState<HuProbe[]>([]);
  const [textAnnotations, setTextAnnotations] = useState<TextAnnotation[]>([]);
  const [shutterBoxes, setShutterBoxes] = useState<ShutterBox[]>([]);
  const [shutterAllSlices, setShutterAllSlices] = useState<boolean>(true);
  const [keyImages, setKeyImages] = useState<KeyImageItem[]>([]);
  const [lutShape, setLutShape] = useState<VoiLutShape>('linear');
  const [magnifierZoom, setMagnifierZoom] = useState<number>(2.5);
  const [mprCutMode, setMprCutMode] = useState<MprCut3DMode>('none');
  const [mprCutFlip, setMprCutFlip] = useState<boolean>(false);
  const [importedSrDocs, setImportedSrDocs] = useState<ImportedSrDocument[]>([]);
  const [importedRtRois, setImportedRtRois] = useState<ImportedRtRoi[]>([]);
  const [calibration, setCalibration] = useState<SpatialCalibration | null>(null);
  const [petSuvParams, setPetSuvParams] = useState<PetSuvParams>(() =>
    extractPetSuvParams(createEmptyVolume())
  );
  const [weasisModalOpen, setWeasisModalOpen] = useState<boolean>(false);
  const [weasisModalTab, setWeasisModalTab] = useState<WeasisModalTab>('kos');
  const [specialToolsOpen, setSpecialToolsOpen] = useState<boolean>(false);
  const [cine4DPlaying, setCine4DPlaying] = useState<boolean>(false);
  const [cine4DFps, setCine4DFps] = useState<number>(2);
  const [cine4DPhaseUids, setCine4DPhaseUids] = useState<string[]>([]);
  const [cine4DPhaseIdx, setCine4DPhaseIdx] = useState<number>(0);

  // Weasis-style Multi-Study Window & Tab Manager state
  const [studyWindows, setStudyWindows] = useState<StudyWindowSnapshot[]>([]);
  const [activeWindowId, setActiveWindowId] = useState<string | null>(null);
  const [windowMode, setWindowMode] = useState<WindowArrangementMode>('tabs');
  const [syncMultiScroll, setSyncMultiScroll] = useState<boolean>(true);
  const nextZIndexRef = useRef<number>(10);

  const [expandedRoiIds, setExpandedRoiIds] = useState<Record<number, boolean>>({});
  const seqRef = useRef<number>(1);
  const annotationOrderRef = useRef<
    Array<{ kind: 'l' | 'a' | 'r' | 'p' | 't' | 'cobb' | 'recist' | 'shutter'; id: number }>
  >([]);
  const hydratingAnnRef = useRef<boolean>(false);

  // Clinical modules state (snapshots, comparison deltas, audit log)
  const effectiveSeriesKey = activeSeriesUid ?? volume.id;
  const [snapshots, setSnapshots] = useState<CapturedSnapshot[]>([]);
  const comparePairKey = useMemo(
    () => `${effectiveSeriesKey}__${compareSeriesUid ?? 'none'}`,
    [effectiveSeriesKey, compareSeriesUid]
  );
  const [comparisonDeltas, setComparisonDeltas] = useState<ComparisonDeltaEntry[]>(() =>
    loadComparisonDeltas(`${volume.id}__none`)
  );
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>(() => loadAuditLog());

  const [loadProgress, setLoadProgress] = useState<DicomLoadProgress | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const [loadMessage, setLoadMessage] = useState<string>(
    'Arrastra archivos DICOM, carpetas o paquetes .zip aquí. Procesamiento 100% local.'
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState<boolean>(false);

  const [tagsModalOpen, setTagsModalOpen] = useState<boolean>(false);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [dicomWebModalOpen, setDicomWebModalOpen] = useState<boolean>(false);
  const [optionsModalOpen, setOptionsModalOpen] = useState<boolean>(false);
  const [optionsTab, setOptionsTab] = useState<OptionsModalTab>('preferences');
  const [lang, setLang] = useState<AppLanguage>(() => loadAppLanguage());
  const [highContrast, setHighContrast] = useState<boolean>(false);
  const [security, setSecurity] = useState<SecuritySettings>(() => loadSecuritySettings());
  const [locked, setLocked] = useState<boolean>(false);
  const [lockReason, setLockReason] = useState<'idle' | 'manual' | 'vault'>('manual');
  const [libraryModalOpen, setLibraryModalOpen] = useState<boolean>(false);
  const [advanced3DModalOpen, setAdvanced3DModalOpen] = useState<boolean>(false);
  const [aiQuantModalOpen, setAiQuantModalOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [helpCatalogOpen, setHelpCatalogOpen] = useState<boolean>(false);
  const [helpCatalogInitialQuery, setHelpCatalogInitialQuery] = useState<string>('');
  const [helpCatalogFeatureId, setHelpCatalogFeatureId] = useState<string | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const openHelpCatalog = useCallback((featureId: string | null = null, query = '') => {
    setHelpCatalogFeatureId(featureId);
    setHelpCatalogInitialQuery(query);
    setHelpCatalogOpen(true);
  }, []);
  const [securityHubOpen, setSecurityHubOpen] = useState<boolean>(false);
  const [securityHubTab, setSecurityHubTab] = useState<SecurityHubTab>('security');
  const [hangingRules, setHangingRules] = useState<HangingProtocolRule[]>(() =>
    loadHangingProtocols()
  );
  const [hpAutoApply, setHpAutoApply] = useState<boolean>(() => loadHangingProtocolsAutoApply());
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(() => loadShortcuts());
  const [lastSession, setLastSession] = useState<SessionSnapshot | null>(() =>
    loadLastSessionSnapshot(loadSecuritySettings())
  );
  const [fusionSeriesUid, setFusionSeriesUid] = useState<string>('');
  const [fusionTransform, setFusionTransform] = useState<RegistrationTransform3D>(() =>
    createIdentityTransform()
  );
  const [fusionOpacity, setFusionOpacity] = useState<number>(0.45);
  const [fusionMode, setFusionMode] = useState<FusionMode>('overlay');
  const [fusionColormap, setFusionColormap] = useState<ColorMapId>('hot');
  const [measurements3D, setMeasurements3D] = useState<Measurement3D[]>([]);
  const [aiFindings, setAiFindings] = useState<AiInferenceFinding[]>([]);
  const copiedMeasureRef = useRef<
    | { kind: 'length'; data: Omit<LengthMeasurement, 'id' | 'slice'> }
    | { kind: 'roi'; data: Omit<RoiMeasurement, 'id' | 'slice'> }
    | null
  >(null);
  const sessionSaverRef = useRef<ReturnType<typeof createDebouncedSessionSaver> | null>(null);
  const [clipExpanded, setClipExpanded] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number>(0);
  const prevPanelsRef = useRef<{ left: boolean; right: boolean }>({ left: true, right: true });

  const recordAudit = useCallback((action: string, detail: string) => {
    setAuditLog(appendAuditLog(action, detail));
  }, []);

  const openSecurityHub = useCallback((tab: SecurityHubTab) => {
    setSecurityHubTab(tab);
    setSecurityHubOpen(true);
  }, []);

  const handleChangeLang = useCallback((nextLang: AppLanguage) => {
    setLang(nextLang);
    saveAppLanguage(nextLang);
  }, []);

  const handleChangeSecurity = useCallback((next: SecuritySettings) => {
    setSecurity(next);
    saveSecuritySettings(next);
    if (next.loggedOut) {
      setLastSession(null);
    }
  }, []);

  const handleLockSession = useCallback(
    (reason: 'idle' | 'manual' | 'vault' = 'manual') => {
      if (security.encryptionEnabled) {
        clearActiveVaultKey();
      }
      setLockReason(reason);
      setLocked(true);
      setCinePlaying(false);
      setCine4DPlaying(false);
      recordAudit('SESSION_LOCK', `Bloqueo (${reason})`);
    },
    [security.encryptionEnabled, recordAudit]
  );

  // One-time silent migration of legacy localStorage annotations into IndexedDB library
  useEffect(() => {
    void migrateLegacyLocalStorageAnnotations().catch(() => {
      // Non-fatal in private browsing contexts without IndexedDB
    });
  }, []);

  // Inactivity auto-lock protecting PHI when enabled
  useEffect(() => {
    if (!hasStudy || locked || security.autoLockMinutes <= 0) return;
    const ms = Math.max(1, security.autoLockMinutes) * 60_000;
    let timer = window.setTimeout(() => handleLockSession('idle'), ms);
    const bump = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => handleLockSession('idle'), ms);
    };
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'wheel',
      'touchstart'
    ];
    for (const ev of events) window.addEventListener(ev, bump, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, bump);
    };
  }, [hasStudy, locked, security.autoLockMinutes, handleLockSession]);

  // Debounced workspace session snapshot (skipped if loggedOut or locked)
  useEffect(() => {
    if (!sessionSaverRef.current) {
      sessionSaverRef.current = createDebouncedSessionSaver(1200);
    }
    const saver = sessionSaverRef.current;
    if (!hasStudy || locked || security.loggedOut || !activeSeriesUid) {
      saver.cancel();
      return;
    }
    const activeSeries = loadedSeries.find((s) => s.seriesUid === activeSeriesUid);
    if (!activeSeries) return;
    saver.schedule({
      studyUid: activeSeries.studyUid,
      studyLabel: anonymize
        ? `Estudio ${activeSeries.modality || 'CT'} (${loadedSeries.length} series)`
        : `${activeSeries.studyDesc || 'Estudio DICOM'} · ${activeSeries.modality}`,
      openSeriesUids: loadedSeries.map((s) => s.seriesUid),
      activeSeriesUid,
      compareSeriesUid: compareSeriesUid ?? '',
      fusionSeriesUid,
      layout,
      ww,
      wl,
      invert,
      colormap,
      projMode,
      slabMm,
      pos,
      obliqueDeg,
      obliqueTiltDeg,
      transforms2D: transforms,
      camera3D,
      clipBox,
      settings3D,
      fusionTransform,
      fusionOpacity,
      fusionMode,
      fusionColormap,
      measurements3D,
      centerlines: []
    });
    return () => saver.cancel();
  }, [
    hasStudy,
    locked,
    security.loggedOut,
    activeSeriesUid,
    loadedSeries,
    anonymize,
    compareSeriesUid,
    fusionSeriesUid,
    layout,
    ww,
    wl,
    invert,
    colormap,
    projMode,
    slabMm,
    pos,
    obliqueDeg,
    obliqueTiltDeg,
    transforms,
    camera3D,
    clipBox,
    settings3D,
    fusionTransform,
    fusionOpacity,
    fusionMode,
    fusionColormap,
    measurements3D
  ]);

  const handleSaveCustomPresets = useCallback(
    (next: WindowPresetItem[]) => {
      setCustomPresets(next);
      saveCustomWindowPresets(next);
    },
    []
  );

  const handleClearAuditLog = useCallback(() => {
    clearAuditLog();
    setAuditLog([]);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = 0;
      setToast(null);
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const updatePrefs = useCallback((patch: Partial<AppPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
    if (patch.defaultCineFps !== undefined) setCineFps(patch.defaultCineFps);
    if (patch.defaultRoiShape !== undefined) setRoiShape(patch.defaultRoiShape);
    if (patch.defaultInterpolation !== undefined) setInterpolation(patch.defaultInterpolation);
    if (patch.anonymizeByDefault !== undefined) setAnonymize(patch.anonymizeByDefault);
    if (patch.showCrosshairsDefault !== undefined) setShowCrosshairs(patch.showCrosshairsDefault);
    if (patch.showSegOverlay2DDefault !== undefined) {
      setShowSegOverlay2D(patch.showSegOverlay2DDefault);
    }
    if (patch.default3DHighQuality !== undefined) {
      setSettings3D((s) => ({ ...s, highQuality: patch.default3DHighQuality! }));
    }
    if (patch.default3DBgMode !== undefined) {
      setSettings3D((s) => ({ ...s, bgMode: patch.default3DBgMode! }));
    }
    if (patch.default3DCrosshairs !== undefined) {
      setSettings3D((s) => ({ ...s, showCrosshairs: patch.default3DCrosshairs! }));
    }
    if (patch.defaultSegToleranceHU !== undefined) {
      setSegToleranceHU(patch.defaultSegToleranceHU);
    }
  }, []);

  const handleResetPrefs = useCallback(() => {
    savePreferences(DEFAULT_PREFERENCES);
    setPrefs({ ...DEFAULT_PREFERENCES });
    setCineFps(DEFAULT_PREFERENCES.defaultCineFps);
    setRoiShape(DEFAULT_PREFERENCES.defaultRoiShape);
    setInterpolation(DEFAULT_PREFERENCES.defaultInterpolation);
    setAnonymize(DEFAULT_PREFERENCES.anonymizeByDefault);
    setShowCrosshairs(DEFAULT_PREFERENCES.showCrosshairsDefault);
    setShowSegOverlay2D(DEFAULT_PREFERENCES.showSegOverlay2DDefault);
    setSegToleranceHU(DEFAULT_PREFERENCES.defaultSegToleranceHU);
    setSettings3D((s) => ({
      ...s,
      highQuality: DEFAULT_PREFERENCES.default3DHighQuality,
      bgMode: DEFAULT_PREFERENCES.default3DBgMode,
      showCrosshairs: DEFAULT_PREFERENCES.default3DCrosshairs
    }));
    showToast('Preferencias restablecidas');
  }, [showToast]);

  const showLeftPanel = prefs.showLeftPanel;
  const showRightPanel = prefs.showRightPanel;
  const showToolbar = prefs.showToolbar;
  const isFocusMode = !showLeftPanel && !showRightPanel;

  const handleToggleLeftPanel = useCallback(() => {
    setPrefs((prev) => {
      const next = { ...prev, showLeftPanel: !prev.showLeftPanel };
      savePreferences(next);
      return next;
    });
  }, []);

  const handleToggleRightPanel = useCallback(() => {
    setPrefs((prev) => {
      const next = { ...prev, showRightPanel: !prev.showRightPanel };
      savePreferences(next);
      return next;
    });
  }, []);

  const handleToggleToolbar = useCallback(() => {
    setPrefs((prev) => {
      const next = { ...prev, showToolbar: !prev.showToolbar };
      savePreferences(next);
      return next;
    });
  }, []);

  const handleToggleFocusMode = useCallback(() => {
    setPrefs((prev) => {
      const currentlyHidden = !prev.showLeftPanel && !prev.showRightPanel;
      let next: AppPreferences;
      if (currentlyHidden) {
        const restore = prevPanelsRef.current;
        next = {
          ...prev,
          showLeftPanel: restore.left || !restore.right,
          showRightPanel: restore.right || !restore.left
        };
      } else {
        prevPanelsRef.current = { left: prev.showLeftPanel, right: prev.showRightPanel };
        next = { ...prev, showLeftPanel: false, showRightPanel: false };
      }
      savePreferences(next);
      return next;
    });
  }, []);

  const openOptions = useCallback((tab: OptionsModalTab) => {
    setOptionsTab(tab);
    setOptionsModalOpen(true);
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const compareFileInputRef = useRef<HTMLInputElement>(null);
  const newWindowFileInputRef = useRef<HTMLInputElement>(null);
  const newWindowFolderInputRef = useRef<HTMLInputElement>(null);
  const specialToolsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!specialToolsOpen) return;
    const onMouseDown = (ev: MouseEvent) => {
      if (specialToolsRef.current && !specialToolsRef.current.contains(ev.target as Node)) {
        setSpecialToolsOpen(false);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    return () => window.removeEventListener('mousedown', onMouseDown);
  }, [specialToolsOpen]);

  const openWeasisTools = useCallback((tab: WeasisModalTab = 'kos') => {
    setWeasisModalTab(tab);
    setWeasisModalOpen(true);
  }, []);

  const handleJumpToPlaneSlice = useCallback(
    (plane: Plane2D, slice: number) => {
      setWindowMode('tabs');
      if (layout === 'volume' || layout === 'compare' || layout === 'fusion') {
        setLayout(enabled3D ? 'quad' : 'mprStrip');
      }
      setActiveView(plane);
      const d = getPlaneDims(volume, plane);
      setPos((cur) => ({ ...cur, [d.axis]: Math.max(0, Math.min(d.maxSlice, slice)) }));
    },
    [layout, enabled3D, volume]
  );

  // Refresh PET SUV parameters automatically when switching volumes
  useEffect(() => {
    setPetSuvParams(extractPetSuvParams(volume));
  }, [volume.id, volume.tags]);

  // Ensure studies opened via Library / PACS / Session restore also appear in the multi-study tab bar
  useEffect(() => {
    if (hasStudy && studyWindows.length === 0 && loadedSeries.length > 0) {
      const id = `win-${Date.now()}`;
      setStudyWindows([
        {
          id,
          title: volume.meta.patient || volume.meta.study || 'Estudio DICOM',
          subtitle: volume.meta.study || volume.meta.series || '',
          modality: volume.meta.modality || 'CT',
          loadedSeries,
          activeSeriesUid,
          compareSeriesUid,
          fusionSeriesUid,
          volume,
          pos,
          ww,
          wl,
          lutShape,
          invert,
          colormap,
          projMode,
          slabMm,
          obliqueDeg,
          obliqueTiltDeg,
          layout,
          enabled3D,
          activeView,
          lengths,
          angles,
          cobbAngles,
          recistMeasures,
          rois,
          probes,
          textAnnotations,
          shutterBoxes,
          keyImages,
          segments,
          maskData: segMaskRef.current ? new Uint8Array(segMaskRef.current.data) : null,
          importedSrDocs,
          importedRtRois,
          calibration,
          measurements3D,
          aiFindings,
          floatingRect: { x: 24, y: 18, w: 510, h: 395, zIndex: ++nextZIndexRef.current },
          tilePlane: 'axial'
        }
      ]);
      setActiveWindowId(id);
    }
    // Only trigger when a study becomes loaded while no window exists
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasStudy, loadedSeries.length, studyWindows.length]);

  const capture2DRefs = useRef<Partial<Record<Plane2D, (() => string | null) | null>>>({});
  const capture3DRef = useRef<(() => string | null) | null>(null);

  const registerCapture2D = useCallback((plane: Plane2D, fn: (() => string | null) | null) => {
    capture2DRefs.current[plane] = fn;
  }, []);
  const registerCapture3D = useCallback((fn: (() => string | null) | null) => {
    capture3DRef.current = fn;
  }, []);

  const enabled3DRef = useRef(enabled3D);
  enabled3DRef.current = enabled3D;

  // Dynamic WW/WL bounds so dense calculi (up to 4096 HU) and MR/PET intensities are never clamped
  const windowBounds = useMemo(() => {
    const isCT = volume.meta.modality === 'CT';
    const maxRange = Math.max(10, Math.ceil(volume.huMax - volume.huMin));
    return {
      wwMax: isCT ? Math.max(4000, maxRange) : Math.max(4000, Math.min(65535, maxRange * 2)),
      wlMin: isCT ? Math.min(-1500, Math.floor(volume.huMin)) : Math.floor(volume.huMin - maxRange * 0.25),
      wlMax: isCT ? Math.max(3000, Math.ceil(volume.huMax)) : Math.ceil(volume.huMax + maxRange * 0.25)
    };
  }, [volume.meta.modality, volume.huMin, volume.huMax]);

  const windowBoundsRef = useRef(windowBounds);
  windowBoundsRef.current = windowBounds;

  // Persist per-series annotations cleanly
  useEffect(() => {
    if (hydratingAnnRef.current) return;
    if (!hasStudy || !effectiveSeriesKey) return;
    saveSeriesAnnotations({
      seriesUid: effectiveSeriesKey,
      updatedAt: new Date().toISOString(),
      lengths,
      angles,
      cobbAngles,
      recistMeasures,
      rois,
      probes,
      textAnnotations,
      shutterBoxes,
      keyImages: keyImages.filter((k) => k.seriesUid === effectiveSeriesKey)
    });
  }, [
    effectiveSeriesKey,
    hasStudy,
    lengths,
    angles,
    cobbAngles,
    recistMeasures,
    rois,
    probes,
    textAnnotations,
    shutterBoxes,
    keyImages
  ]);

  // Sync comparison deltas when active study pair changes
  useEffect(() => {
    setComparisonDeltas(loadComparisonDeltas(comparePairKey));
  }, [comparePairKey]);

  const handleChangeComparisonDeltas = useCallback(
    (next: ComparisonDeltaEntry[]) => {
      setComparisonDeltas(next);
      saveComparisonDeltas(comparePairKey, next);
    },
    [comparePairKey]
  );

  // Stable callbacks so React.memo on Viewport2D & Viewport3D skips cross-viewport re-renders
  const handleActivate2D = useCallback((plane: Plane2D) => setActiveView(plane), []);
  const handleToggleExpand2D = useCallback(
    (plane: Plane2D) =>
      setLayout((cur) => (cur === plane ? (enabled3DRef.current ? 'quad' : 'mprStrip') : plane)),
    []
  );
  const handleWindowChange = useCallback((nextWW: number, nextWL: number) => {
    const b = windowBoundsRef.current;
    setWW(Math.max(1, Math.min(b.wwMax, nextWW)));
    setWL(Math.max(b.wlMin, Math.min(b.wlMax, nextWL)));
  }, []);
  const handleTransformChange = useCallback((plane: Plane2D, next: Viewport2DTransformState) => {
    setTransforms((t) => ({ ...t, [plane]: next }));
  }, []);
  const handleAddLength = useCallback((m: Omit<LengthMeasurement, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 'l', id });
    setLengths((prev) => [...prev, { ...m, id }]);
  }, []);
  const handleAddAngle = useCallback((a: Omit<AngleMeasurement, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 'a', id });
    setAngles((prev) => [...prev, { ...a, id }]);
  }, []);
  const handleAddRoi = useCallback((r: Omit<RoiMeasurement, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 'r', id });
    setRois((prev) => [...prev, { ...r, id }]);
  }, []);
  const handleAddProbe = useCallback((p: Omit<HuProbe, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 'p', id });
    setProbes((prev) => [...prev, { ...p, id }]);
  }, []);
  const handleAddAnnotation = useCallback((a: Omit<TextAnnotation, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 't', id });
    setTextAnnotations((prev) => [...prev, { ...a, id }]);
  }, []);
  const handleAddCobb = useCallback((c: Omit<CobbAngleMeasurement, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 'cobb', id });
    setCobbAngles((prev) => [...prev, { ...c, id }]);
  }, []);
  const handleAddRecist = useCallback((r: Omit<RecistMeasurement, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 'recist', id });
    setRecistMeasures((prev) => [...prev, { ...r, id }]);
  }, []);
  const handleAddShutter = useCallback((s: Omit<ShutterBox, 'id'>) => {
    const id = seqRef.current++;
    annotationOrderRef.current.push({ kind: 'shutter', id });
    setShutterBoxes((prev) => [...prev, { ...s, id }]);
  }, []);
  const renderSliceThumbnail = useCallback(
    (plane: Plane2D, slice: number, winW: number, winL: number): string | undefined => {
      try {
        const d = getPlaneDims(volume, plane);
        if (d.w <= 0 || d.h <= 0) return undefined;
        const clampedSlice = Math.max(0, Math.min(d.maxSlice, slice));
        const samplePos = { ...pos, [d.axis]: clampedSlice };
        const buf = new Float32Array(d.w * d.h);
        extractMprSliceHU(
          volume,
          plane,
          samplePos,
          projMode,
          slabMm,
          obliqueDeg,
          buf,
          obliqueTiltDeg,
          interpolation
        );
        const canvas = document.createElement('canvas');
        const maxSide = 192;
        const scale = Math.min(1, maxSide / Math.max(d.w, d.h));
        const tw = Math.max(24, Math.round(d.w * scale));
        const th = Math.max(24, Math.round(d.h * scale));
        const off = document.createElement('canvas');
        off.width = d.w;
        off.height = d.h;
        const octx = off.getContext('2d', { alpha: false });
        if (!octx) return undefined;
        const img = octx.createImageData(d.w, d.h);
        const px32 = new Uint32Array(img.data.buffer);
        const lut = get2DColorLut(colormap, invert !== Boolean(volume.geometry?.isMonochrome1));
        const lut32 = new Uint32Array(lut.buffer, lut.byteOffset, 256);
        const safeW = Math.max(1, winW);
        const low = winL - safeW / 2;
        const invRange = 255 / safeW;
        for (let i = 0; i < buf.length; i++) {
          let idx = ((buf[i] - low) * invRange) | 0;
          if (idx < 0) idx = 0;
          else if (idx > 255) idx = 255;
          px32[i] = lut32[idx];
        }
        octx.putImageData(img, 0, 0);
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return undefined;
        ctx.drawImage(off, 0, 0, tw, th);
        return canvas.toDataURL('image/jpeg', 0.82);
      } catch {
        return undefined;
      }
    },
    [volume, pos, projMode, slabMm, obliqueDeg, obliqueTiltDeg, interpolation, colormap, invert]
  );

  const handleToggleKeyImage = useCallback(
    (plane: Plane2D, slice: number, note?: string) => {
      const sUid = activeSeriesUid ?? volume.id;
      const thumb = capture2DRefs.current[plane]?.() ?? renderSliceThumbnail(plane, slice, ww, wl);
      setKeyImages((prev) => {
        const exists = prev.find((k) => k.seriesUid === sUid && k.view === plane && k.slice === slice);
        if (exists && !note) {
          return prev.filter((k) => k.id !== exists.id);
        }
        if (exists && note) {
          return prev.map((k) =>
            k.id === exists.id
              ? { ...k, note, thumbnailDataUrl: k.thumbnailDataUrl || thumb }
              : k
          );
        }
        const item: KeyImageItem = {
          id: `ki-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          seriesUid: sUid,
          view: plane,
          slice,
          sopInstanceUid: plane === 'axial' ? volume.sopInstanceUids?.[slice] : undefined,
          ww,
          wl,
          note: note ?? '',
          thumbnailDataUrl: thumb,
          createdAt: new Date().toISOString()
        };
        return [...prev, item];
      });
    },
    [activeSeriesUid, volume.id, volume.sopInstanceUids, ww, wl, renderSliceThumbnail]
  );

  const handleAttachKeyImagesToSnapshots = useCallback((): number => {
    let added = 0;
    const nextSnaps: CapturedSnapshot[] = [];
    for (const ki of keyImages) {
      const caption = `[${ki.view.slice(0, 2).toUpperCase()} #${ki.slice + 1}]${ki.note ? ` ${ki.note}` : ''}`;
      if (snapshots.some((s) => s.caption === caption)) continue;
      const url = ki.thumbnailDataUrl || renderSliceThumbnail(ki.view, ki.slice, ki.ww, ki.wl);
      if (!url) continue;
      added++;
      nextSnaps.push({
        id: `snap_ki_${ki.id}`,
        view: ki.view,
        caption,
        dataUrl: url,
        createdAt: ki.createdAt
      });
    }
    if (nextSnaps.length > 0) {
      setSnapshots((prev) => [...prev, ...nextSnaps]);
    }
    return added;
  }, [keyImages, snapshots, renderSliceThumbnail]);
  const handleCalibrateLine = useCallback(
    (measuredMm: number, realMm: number) => {
      if (measuredMm <= 0.05 || realMm <= 0.05) return;
      const ratio = realMm / measuredMm;
      setCalibration((prev) => ({
        originalSpx: prev?.originalSpx ?? volume.spx,
        originalSpy: prev?.originalSpy ?? volume.spy,
        factor: (prev?.factor ?? 1) * ratio,
        referenceMm: realMm
      }));
      setVolume((cur) => applySpatialCalibrationToVolume(cur, ratio));
      showToast(`Calibración manual aplicada (${realMm.toFixed(1)} mm)`);
    },
    [volume.spx, volume.spy, showToast]
  );
  const handleResetCalibration = useCallback(() => {
    if (!calibration) return;
    setVolume((cur) => ({
      ...cur,
      spx: calibration.originalSpx,
      spy: calibration.originalSpy
    }));
    setCalibration(null);
    showToast('Calibración restaurada a PixelSpacing DICOM original');
  }, [calibration, showToast]);
  const handleCompanionImported = useCallback(
    (res: CompanionImportResult, fileName: string) => {
      if (res.kind === 'SEG') {
        const mask = segMaskRef.current ?? createSegmentationMask(volume);
        if (res.data.maskData.length === mask.data.length) {
          mask.data.set(res.data.maskData);
          mask.version += 1;
          segMaskRef.current = mask;
          setSegMaskVersion(mask.version);
          setSegments((prev) => [...prev, ...res.data.segments]);
          if (res.data.segments.length > 0) {
            setActiveBrushSegId(res.data.segments[0].id);
          }
          setShowSegOverlay2D(true);
        }
        recordAudit('IMPORT_DICOM_SEG', `${fileName} (${res.data.segments.length} seg.)`);
      } else if (res.kind === 'SR') {
        setImportedSrDocs((prev) => [...prev, res.data]);
        recordAudit('IMPORT_DICOM_SR', `${fileName}: ${res.data.title}`);
      } else if (res.kind === 'RTSTRUCT') {
        setImportedRtRois((prev) => [...prev, ...res.data]);
        recordAudit('IMPORT_DICOM_RTSTRUCT', `${fileName} (${res.data.length} ROIs)`);
      } else if (res.kind === 'GSPS') {
        if (typeof res.data.ww === 'number') setWW(res.data.ww);
        if (typeof res.data.wl === 'number') setWL(res.data.wl);
        if (typeof res.data.invert === 'boolean') setInvert(res.data.invert);
        for (const l of res.data.lengths) handleAddLength(l);
        for (const tAnn of res.data.texts) handleAddAnnotation(tAnn);
        recordAudit('IMPORT_DICOM_GSPS', `${fileName}: ${res.data.contentLabel}`);
      } else if (res.kind === 'KOS') {
        setKeyImages((prev) => [...prev, ...res.data]);
        recordAudit('IMPORT_DICOM_KOS', `${fileName} (${res.data.length} imágenes clave)`);
      }
    },
    [volume, handleAddLength, handleAddAnnotation, recordAudit]
  );
  const handleRasterizeRtRoi = useCallback(
    async (roi: ImportedRtRoi) => {
      const mask = segMaskRef.current ?? createSegmentationMask(volume);
      const used = new Set(segments.map((s) => s.id));
      let nextId = 1;
      while (used.has(nextId) && nextId <= MAX_SEGMENTS) nextId++;
      if (nextId > MAX_SEGMENTS) {
        showToast('Límite máximo de segmentos alcanzado');
        return;
      }
      const { rasterizeRtRoiToMask } = await import('./dicom/dicomCompanionReader');
      const seg = rasterizeRtRoiToMask(roi, volume, mask.data, nextId);
      mask.version += 1;
      segMaskRef.current = mask;
      setSegMaskVersion(mask.version);
      setSegments((prev) => [...prev, seg]);
      setActiveBrushSegId(seg.id);
      setShowSegOverlay2D(true);
      recordAudit('RTSTRUCT_RASTERIZE', `${roi.name} (${seg.volumeMl.toFixed(2)} mL)`);
    },
    [volume, segments, showToast, recordAudit]
  );
  const handleSelectSeriesSync = useCallback(
    (seriesUid: string, normZ: number) => {
      const target = loadedSeries.find((s) => s.seriesUid === seriesUid);
      if (!target) return;
      setActiveSeriesUid(target.seriesUid);
      setVolume(target.volume);
      const nextZ = Math.max(
        0,
        Math.min(target.volume.nz - 1, Math.round(normZ * Math.max(0, target.volume.nz - 1)))
      );
      setPos((cur) => ({
        x: Math.min(cur.x, Math.max(0, target.volume.nx - 1)),
        y: Math.min(cur.y, Math.max(0, target.volume.ny - 1)),
        z: nextZ
      }));
    },
    [loadedSeries]
  );
  const handleImportXmlBundle = useCallback(
    (bundle: ReturnType<typeof importAnnotationsFromXml>) => {
      if (bundle.lengths.length) setLengths((p) => [...p, ...bundle.lengths]);
      if (bundle.angles.length) setAngles((p) => [...p, ...bundle.angles]);
      if (bundle.cobbAngles.length) setCobbAngles((p) => [...p, ...bundle.cobbAngles]);
      if (bundle.recistMeasures.length) setRecistMeasures((p) => [...p, ...bundle.recistMeasures]);
      if (bundle.rois.length) setRois((p) => [...p, ...bundle.rois]);
      if (bundle.probes.length) setProbes((p) => [...p, ...bundle.probes]);
      if (bundle.textAnnotations.length) setTextAnnotations((p) => [...p, ...bundle.textAnnotations]);
      if (bundle.shutterBoxes.length) setShutterBoxes((p) => [...p, ...bundle.shutterBoxes]);
    },
    []
  );

  // Sync detected multiphase series and run lifted 4D timer cleanly outside modal
  const detected4DSeries = useMemo(() => detectMultiphaseSeries(loadedSeries), [loadedSeries]);
  useEffect(() => {
    if (detected4DSeries.length >= 2) {
      setCine4DPhaseUids(detected4DSeries.map((s) => s.seriesUid));
      setCine4DPhaseIdx(0);
    } else {
      setCine4DPhaseUids([]);
      setCine4DPhaseIdx(0);
      setCine4DPlaying(false);
    }
  }, [detected4DSeries]);

  const cine4DSyncRef = useRef({
    normZ: 0,
    phaseUids: cine4DPhaseUids,
    selectSeriesSync: handleSelectSeriesSync
  });
  cine4DSyncRef.current = {
    normZ: volume.nz > 1 ? pos.z / (volume.nz - 1) : 0,
    phaseUids: cine4DPhaseUids,
    selectSeriesSync: handleSelectSeriesSync
  };
  const cine4DIdxRef = useRef(0);
  cine4DIdxRef.current = cine4DPhaseIdx;

  useEffect(() => {
    if (!cine4DPlaying || cine4DPhaseUids.length < 2) return;
    const ms = Math.max(120, Math.round(1000 / Math.max(0.5, cine4DFps)));
    const id = window.setInterval(() => {
      const uids = cine4DSyncRef.current.phaseUids;
      if (uids.length < 2) return;
      const next = (cine4DIdxRef.current + 1) % uids.length;
      cine4DIdxRef.current = next;
      setCine4DPhaseIdx(next);
      cine4DSyncRef.current.selectSeriesSync(uids[next], cine4DSyncRef.current.normZ);
    }, ms);
    return () => window.clearInterval(id);
  }, [cine4DPlaying, cine4DFps, cine4DPhaseUids.length]);

  // Multi-study Window Manager helpers (Weasis-style MDI tabs / tile / floating)
  const buildCurrentWindowSnapshot = useCallback(
    (id: string, existing?: StudyWindowSnapshot): StudyWindowSnapshot => ({
      id,
      title: volume.meta.patient || volume.meta.study || 'Estudio DICOM',
      subtitle: volume.meta.study || volume.meta.series || '',
      modality: volume.meta.modality || 'CT',
      loadedSeries,
      activeSeriesUid,
      compareSeriesUid,
      fusionSeriesUid,
      volume,
      pos,
      ww,
      wl,
      lutShape,
      invert,
      colormap,
      projMode,
      slabMm,
      obliqueDeg,
      obliqueTiltDeg,
      layout,
      enabled3D,
      activeView,
      lengths,
      angles,
      cobbAngles,
      recistMeasures,
      rois,
      probes,
      textAnnotations,
      shutterBoxes,
      keyImages,
      segments,
      maskData: segMaskRef.current ? new Uint8Array(segMaskRef.current.data) : null,
      importedSrDocs,
      importedRtRois,
      calibration,
      measurements3D,
      aiFindings,
      floatingRect: existing?.floatingRect,
      tilePlane: existing?.tilePlane ?? 'axial'
    }),
    [
      volume,
      loadedSeries,
      activeSeriesUid,
      compareSeriesUid,
      fusionSeriesUid,
      pos,
      ww,
      wl,
      lutShape,
      invert,
      colormap,
      projMode,
      slabMm,
      obliqueDeg,
      obliqueTiltDeg,
      layout,
      enabled3D,
      activeView,
      lengths,
      angles,
      cobbAngles,
      recistMeasures,
      rois,
      probes,
      textAnnotations,
      shutterBoxes,
      keyImages,
      segments,
      importedSrDocs,
      importedRtRois,
      calibration,
      measurements3D,
      aiFindings
    ]
  );

  const hydrateWindowSnapshot = useCallback((snap: StudyWindowSnapshot) => {
    setCinePlaying(false);
    setLoadedSeries(snap.loadedSeries);
    setActiveSeriesUid(snap.activeSeriesUid);
    setCompareSeriesUid(snap.compareSeriesUid);
    setFusionSeriesUid(snap.fusionSeriesUid);
    setVolume(snap.volume);
    setPos(snap.pos);
    setWW(snap.ww);
    setWL(snap.wl);
    setLutShape(snap.lutShape);
    setInvert(snap.invert);
    setColormap(snap.colormap);
    setProjMode(snap.projMode);
    setSlabMm(snap.slabMm);
    setObliqueDeg(snap.obliqueDeg);
    setObliqueTiltDeg(snap.obliqueTiltDeg);
    setLayout(snap.layout);
    setEnabled3D(snap.enabled3D);
    setActiveView(snap.activeView);
    setLengths(snap.lengths);
    setAngles(snap.angles);
    setCobbAngles(snap.cobbAngles);
    setRecistMeasures(snap.recistMeasures);
    setRois(snap.rois);
    setProbes(snap.probes);
    setTextAnnotations(snap.textAnnotations);
    setShutterBoxes(snap.shutterBoxes);
    setKeyImages(snap.keyImages);
    setSegments(snap.segments);
    if (snap.maskData) {
      const m = createSegmentationMask(snap.volume);
      if (m.data.length === snap.maskData.length) m.data.set(snap.maskData);
      segMaskRef.current = m;
    } else {
      segMaskRef.current = null;
    }
    setSegMaskVersion((v) => v + 1);
    setImportedSrDocs(snap.importedSrDocs);
    setImportedRtRois(snap.importedRtRois);
    setCalibration(snap.calibration);
    setMeasurements3D(snap.measurements3D);
    setAiFindings(snap.aiFindings);
  }, []);

  const handleSelectStudyWindow = useCallback(
    (targetId: string) => {
      if (targetId === activeWindowId) return;
      const target = studyWindows.find((w) => w.id === targetId);
      if (!target) return;
      const nextZ = ++nextZIndexRef.current;
      setStudyWindows((prev) =>
        prev.map((w) => {
          if (w.id === activeWindowId && hasStudy) {
            return buildCurrentWindowSnapshot(w.id, w);
          }
          if (w.id === targetId && w.floatingRect) {
            return { ...w, floatingRect: { ...w.floatingRect, zIndex: nextZ } };
          }
          return w;
        })
      );
      setActiveWindowId(targetId);
      hydrateWindowSnapshot(target);
    },
    [activeWindowId, studyWindows, hasStudy, buildCurrentWindowSnapshot, hydrateWindowSnapshot]
  );

  const handleCloseStudyWindow = useCallback(
    (targetId: string) => {
      const remaining = studyWindows.filter((w) => w.id !== targetId);
      setStudyWindows(remaining);
      if (remaining.length === 0) {
        setActiveWindowId(null);
        setWindowMode('tabs');
        segMaskRef.current = null;
        setSegMaskVersion((v) => v + 1);
        setSegments([]);
        setLoadedSeries([]);
        setActiveSeriesUid(null);
        setCompareSeriesUid(null);
        setFusionSeriesUid('');
        setVolume(createEmptyVolume());
        setLengths([]);
        setAngles([]);
        setCobbAngles([]);
        setRecistMeasures([]);
        setRois([]);
        setProbes([]);
        setTextAnnotations([]);
        setShutterBoxes([]);
        setKeyImages([]);
        setImportedSrDocs([]);
        setImportedRtRois([]);
        setCalibration(null);
        return;
      }
      if (remaining.length === 1 && windowMode === 'tile-1x2') {
        setWindowMode('tabs');
      }
      if (targetId === activeWindowId) {
        const nextWin = remaining[remaining.length - 1];
        setActiveWindowId(nextWin.id);
        hydrateWindowSnapshot(nextWin);
      }
    },
    [studyWindows, activeWindowId, windowMode, hydrateWindowSnapshot]
  );

  const handleWindowModeChange = useCallback(
    (nextMode: WindowArrangementMode) => {
      if (activeWindowId && hasStudy) {
        setStudyWindows((prev) =>
          prev.map((w, idx) => {
            const base = w.id === activeWindowId ? buildCurrentWindowSnapshot(w.id, w) : w;
            if (nextMode === 'floating' && !base.floatingRect) {
              return {
                ...base,
                floatingRect: {
                  x: 24 + (idx % 5) * 38,
                  y: 18 + (idx % 5) * 32,
                  w: 500,
                  h: 390,
                  zIndex: idx + 1
                }
              };
            }
            return base;
          })
        );
      }
      setWindowMode(nextMode);
    },
    [activeWindowId, hasStudy, buildCurrentWindowSnapshot]
  );

  const handleCascadeFloating = useCallback(() => {
    setStudyWindows((prev) =>
      prev.map((w, idx) => ({
        ...w,
        floatingRect: {
          x: 22 + (idx % 6) * 36,
          y: 16 + (idx % 6) * 30,
          w: 510,
          h: 395,
          zIndex: ++nextZIndexRef.current
        }
      }))
    );
  }, []);

  const handleMultiWindowUpdate = useCallback(
    (id: string, patch: Partial<StudyWindowSnapshot>) => {
      setStudyWindows((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
      if (id === activeWindowId) {
        if (typeof patch.ww === 'number') setWW(patch.ww);
        if (typeof patch.wl === 'number') setWL(patch.wl);
        if (patch.pos) setPos(patch.pos);
        if (patch.lutShape) setLutShape(patch.lutShape);
      }
    },
    [activeWindowId]
  );

  const handleMultiWindowScroll = useCallback(
    (sourceId: string, plane: Plane2D, nextSlice: number, normPos: number) => {
      setStudyWindows((prev) =>
        prev.map((w) => {
          if (w.id === sourceId) {
            const d = getPlaneDims(w.volume, plane);
            const nextPos = { ...w.pos, [d.axis]: nextSlice };
            if (w.id === activeWindowId) setPos(nextPos);
            return { ...w, pos: nextPos };
          }
          if (syncMultiScroll) {
            const p: Plane2D = w.tilePlane ?? 'axial';
            const d = getPlaneDims(w.volume, p);
            const mapped = Math.max(0, Math.min(d.maxSlice, Math.round(normPos * d.maxSlice)));
            const nextPos = { ...w.pos, [d.axis]: mapped };
            if (w.id === activeWindowId) setPos(nextPos);
            return { ...w, pos: nextPos };
          }
          return w;
        })
      );
    },
    [activeWindowId, syncMultiScroll]
  );

  const handleMultiWindowSelectSeries = useCallback(
    (windowId: string, seriesUid: string) => {
      setStudyWindows((prev) =>
        prev.map((w) => {
          if (w.id !== windowId) return w;
          const ser = w.loadedSeries.find((s) => s.seriesUid === seriesUid);
          if (!ser) return w;
          const v = ser.volume;
          const nextPos = {
            x: Math.floor(v.nx / 2),
            y: Math.floor(v.ny / 2),
            z: Math.floor(v.nz / 2)
          };
          const nextWw = v.meta.defaultWW ?? w.ww;
          const nextWl = v.meta.defaultWL ?? w.wl;
          if (windowId === activeWindowId) {
            setActiveSeriesUid(ser.seriesUid);
            setVolume(v);
            setPos(nextPos);
            setWW(nextWw);
            setWL(nextWl);
          }
          return {
            ...w,
            activeSeriesUid: ser.seriesUid,
            volume: v,
            modality: v.meta.modality || w.modality,
            pos: nextPos,
            ww: nextWw,
            wl: nextWl
          };
        })
      );
    },
    [activeWindowId]
  );

  const handleActivate3D = useCallback(() => setActiveView('volume'), []);
  const handleToggleExpand3D = useCallback(
    () => setLayout((cur) => (cur === 'volume' ? 'quad' : 'volume')),
    []
  );

  // Detached multi-monitor windows (Tauri OS WebviewWindow + Browser popup) + live BroadcastChannel sync
  const detachedSessionsRef = useRef<Map<string, DetachedSessionPayload>>(new Map());
  const detachedPopupHandlesRef = useRef<Map<string, Window>>(new Map());
  const detachedChannelRef = useRef<BroadcastChannel | null>(null);
  const suppressDetachedEchoRef = useRef<boolean>(false);
  const activeWindowIdRef = useRef<string | null>(activeWindowId);
  activeWindowIdRef.current = activeWindowId;
  const [detachedWindows, setDetachedWindows] = useState<DetachedWindowSummary[]>([]);
  const detachedWindowsRef = useRef<DetachedWindowSummary[]>(detachedWindows);
  detachedWindowsRef.current = detachedWindows;
  const mainStageRef = useRef<HTMLElement | null>(null);
  const [isFullscreenActive, setIsFullscreenActive] = useState<boolean>(false);

  useEffect(() => {
    const onFsChange = () => setIsFullscreenActive(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const buildDetachedPayload = useCallback(
    (
      channelId: string,
      kind: 'viewport' | 'study',
      view: ViewName,
      snap?: StudyWindowSnapshot
    ): DetachedSessionPayload => {
      if (snap) {
        return {
          channelId,
          kind,
          view,
          studyWindowId: snap.id,
          title: snap.title,
          subtitle: snap.subtitle,
          volume: snap.volume,
          pos: snap.pos,
          ww: snap.ww,
          wl: snap.wl,
          lutShape: snap.lutShape,
          invert: snap.invert,
          colormap: snap.colormap,
          projMode: snap.projMode,
          slabMm: snap.slabMm,
          obliqueDeg: snap.obliqueDeg,
          obliqueTiltDeg: snap.obliqueTiltDeg,
          interpolation,
          showCrosshairs,
          showOverlays: prefs.showViewportOverlays,
          transforms,
          lengths: snap.lengths,
          angles: snap.angles,
          cobbAngles: snap.cobbAngles,
          recistMeasures: snap.recistMeasures,
          rois: snap.rois,
          probes: snap.probes,
          textAnnotations: snap.textAnnotations,
          shutterBoxes: snap.shutterBoxes,
          importedRtRois: snap.importedRtRois,
          segments: snap.segments,
          segMaskData: snap.maskData ? new Uint8Array(snap.maskData) : null,
          camera3D,
          settings3D,
          clipBox,
          mprCutMode,
          mprCutFlip,
          petSuvParams: snap.volume.meta.modality === 'PT' ? petSuvParams : null,
          anonymize
        };
      }
      return {
        channelId,
        kind,
        view,
        studyWindowId: activeWindowId ?? undefined,
        title: volume.meta.patient || volume.meta.study || 'Estudio DICOM',
        subtitle: volume.meta.study || volume.meta.series || '',
        volume,
        pos,
        ww,
        wl,
        lutShape,
        invert,
        colormap,
        projMode,
        slabMm,
        obliqueDeg,
        obliqueTiltDeg,
        interpolation,
        showCrosshairs,
        showOverlays: prefs.showViewportOverlays,
        transforms,
        lengths,
        angles,
        cobbAngles,
        recistMeasures,
        rois,
        probes,
        textAnnotations,
        shutterBoxes,
        importedRtRois,
        segments,
        segMaskData: segMaskRef.current ? new Uint8Array(segMaskRef.current.data) : null,
        camera3D,
        settings3D,
        clipBox,
        mprCutMode,
        mprCutFlip,
        petSuvParams: volume.meta.modality === 'PT' ? petSuvParams : null,
        anonymize
      };
    },
    [
      activeWindowId,
      volume,
      pos,
      ww,
      wl,
      lutShape,
      invert,
      colormap,
      projMode,
      slabMm,
      obliqueDeg,
      obliqueTiltDeg,
      interpolation,
      showCrosshairs,
      prefs.showViewportOverlays,
      transforms,
      lengths,
      angles,
      cobbAngles,
      recistMeasures,
      rois,
      probes,
      textAnnotations,
      shutterBoxes,
      importedRtRois,
      segments,
      camera3D,
      settings3D,
      clipBox,
      mprCutMode,
      mprCutFlip,
      petSuvParams,
      anonymize
    ]
  );

  const applyDetachedSyncPatch = useCallback(
    (channelId: string, patch: DetachedSyncPatch, senderId: string) => {
      if (senderId === WINDOW_INSTANCE_ID) return;
      const entry = detachedSessionsRef.current.get(channelId);
      if (!entry) return;
      if (entry.studyWindowId && entry.studyWindowId !== activeWindowId) return;

      suppressDetachedEchoRef.current = true;
      try {
        if (patch.pos) setPos(patch.pos);
        if (typeof patch.ww === 'number') setWW(patch.ww);
        if (typeof patch.wl === 'number') setWL(patch.wl);
        if (patch.lutShape) setLutShape(patch.lutShape);
        if (typeof patch.invert === 'boolean') setInvert(patch.invert);
        if (patch.colormap) setColormap(patch.colormap);
        if (patch.projMode) setProjMode(patch.projMode);
        if (typeof patch.slabMm === 'number') setSlabMm(patch.slabMm);
        if (typeof patch.obliqueDeg === 'number') setObliqueDeg(patch.obliqueDeg);
        if (typeof patch.obliqueTiltDeg === 'number') setObliqueTiltDeg(patch.obliqueTiltDeg);
        if (typeof patch.showCrosshairs === 'boolean') setShowCrosshairs(patch.showCrosshairs);
        if (patch.transforms) setTransforms(patch.transforms);
        if (patch.camera3D) setCamera3D(patch.camera3D);
        if (patch.settings3D) setSettings3D(patch.settings3D);
        if (patch.clipBox) setClipBox(patch.clipBox);
        if (patch.mprCutMode) setMprCutMode(patch.mprCutMode);
        if (typeof patch.mprCutFlip === 'boolean') setMprCutFlip(patch.mprCutFlip);
        if (patch.addLength) handleAddLength(patch.addLength);
        if (patch.addAngle) handleAddAngle(patch.addAngle);
        if (patch.addRoi) handleAddRoi(patch.addRoi);
        if (patch.addProbe) handleAddProbe(patch.addProbe);
        if (patch.addAnnotation) handleAddAnnotation(patch.addAnnotation);
        if (patch.addCobb) handleAddCobb(patch.addCobb);
        if (patch.addRecist) handleAddRecist(patch.addRecist);
      } finally {
        window.setTimeout(() => {
          suppressDetachedEchoRef.current = false;
        }, 0);
      }
    },
    [
      activeWindowId,
      handleAddLength,
      handleAddAngle,
      handleAddRoi,
      handleAddProbe,
      handleAddAnnotation,
      handleAddCobb,
      handleAddRecist
    ]
  );

  const applyDetachedSyncRef = useRef(applyDetachedSyncPatch);
  applyDetachedSyncRef.current = applyDetachedSyncPatch;
  const buildDetachedPayloadRef = useRef(buildDetachedPayload);
  buildDetachedPayloadRef.current = buildDetachedPayload;

  const removeDetachedChannel = useCallback((channelId: string) => {
    detachedSessionsRef.current.delete(channelId);
    detachedPopupHandlesRef.current.delete(channelId);
    setDetachedWindows((prev) => {
      const next = prev.filter((w) => w.channelId !== channelId);
      return next.length === prev.length ? prev : next;
    });
  }, []);

  useEffect(() => {
    window.__VISOR_DETACHED_GET__ = (id) => detachedSessionsRef.current.get(id);
    window.__VISOR_DETACHED_SYNC__ = (id, patch, senderId) =>
      applyDetachedSyncRef.current(id, patch, senderId);
    window.__VISOR_DETACHED_CLOSED__ = (id) => {
      removeDetachedChannel(id);
    };

    const ch = createDetachedChannel();
    detachedChannelRef.current = ch;

    const onMsg = (ev: MessageEvent<DetachedBridgeMessage>) => {
      const msg = ev.data;
      if (!msg || msg.senderId === WINDOW_INSTANCE_ID) return;
      if (msg.type === 'HELLO') {
        const stored = detachedSessionsRef.current.get(msg.channelId);
        if (!stored) return;
        const curActiveId = activeWindowIdRef.current;
        const fresh =
          !stored.studyWindowId || stored.studyWindowId === curActiveId
            ? buildDetachedPayloadRef.current(stored.channelId, stored.kind, stored.view)
            : stored;
        detachedSessionsRef.current.set(msg.channelId, fresh);
        ch?.postMessage({
          type: 'SNAPSHOT',
          channelId: msg.channelId,
          senderId: WINDOW_INSTANCE_ID,
          payload: fresh
        } satisfies DetachedBridgeMessage);
      } else if (msg.type === 'SYNC') {
        applyDetachedSyncRef.current(msg.channelId, msg.patch, msg.senderId);
      } else if (msg.type === 'CLOSED') {
        removeDetachedChannel(msg.channelId);
      }
    };

    ch?.addEventListener('message', onMsg);
    return () => {
      ch?.removeEventListener('message', onMsg);
      ch?.close();
      detachedChannelRef.current = null;
      delete window.__VISOR_DETACHED_GET__;
      delete window.__VISOR_DETACHED_SYNC__;
      delete window.__VISOR_DETACHED_CLOSED__;
    };
  }, [removeDetachedChannel]);

  // Periodically prune closed browser popups or Tauri detached windows if beforeunload didn't fire
  useEffect(() => {
    if (detachedWindows.length === 0) return;
    const timer = window.setInterval(async () => {
      const closedIds: string[] = [];
      for (const dw of detachedWindowsRef.current) {
        if (dw.mode === 'popup') {
          const handle = detachedPopupHandlesRef.current.get(dw.channelId);
          if (handle && handle.closed) closedIds.push(dw.channelId);
        }
      }
      const tauriLabels = await listTauriDetachedLabels();
      if (tauriLabels) {
        const alive = new Set(tauriLabels);
        for (const dw of detachedWindowsRef.current) {
          if (dw.mode === 'tauri' && !alive.has(dw.label)) {
            closedIds.push(dw.channelId);
          }
        }
      }
      if (closedIds.length > 0) {
        for (const id of closedIds) removeDetachedChannel(id);
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [detachedWindows.length, removeDetachedChannel]);

  // Outbound live sync from main workstation to any open detached windows of the active study
  useEffect(() => {
    if (detachedSessionsRef.current.size === 0 || suppressDetachedEchoRef.current) return;
    const ch = detachedChannelRef.current;
    if (!ch) return;
    const patch: DetachedSyncPatch = {
      pos,
      ww,
      wl,
      lutShape,
      invert,
      colormap,
      projMode,
      slabMm,
      obliqueDeg,
      obliqueTiltDeg,
      showCrosshairs,
      showOverlays: prefs.showViewportOverlays,
      transforms,
      camera3D,
      settings3D,
      clipBox,
      mprCutMode,
      mprCutFlip
    };
    for (const [channelId, entry] of detachedSessionsRef.current.entries()) {
      if (entry.studyWindowId && entry.studyWindowId !== activeWindowId) continue;
      detachedSessionsRef.current.set(channelId, { ...entry, ...patch });
      ch.postMessage({
        type: 'SYNC',
        channelId,
        senderId: WINDOW_INSTANCE_ID,
        patch
      } satisfies DetachedBridgeMessage);
    }
  }, [
    activeWindowId,
    pos,
    ww,
    wl,
    lutShape,
    invert,
    colormap,
    projMode,
    slabMm,
    obliqueDeg,
    obliqueTiltDeg,
    showCrosshairs,
    prefs.showViewportOverlays,
    transforms,
    camera3D,
    settings3D,
    clipBox,
    mprCutMode,
    mprCutFlip
  ]);

  const handleDetachView = useCallback(
    async (view: ViewName, fullscreen = false) => {
      if (!hasStudy) {
        showToast('Abre primero un estudio DICOM para sacarlo a otra ventana');
        return;
      }
      const { channelId, label } = createDetachedIds(view);
      const payload = buildDetachedPayload(channelId, 'viewport', view);
      detachedSessionsRef.current.set(channelId, payload);
      const viewLabel =
        view === 'volume' ? '3D' : view === 'axial' ? 'Axial' : view === 'coronal' ? 'Coronal' : 'Sagital';
      const titlePatient = anonymize ? 'Estudio (Anónimo)' : payload.title;
      const cascadeIndex = detachedWindowsRef.current.length;
      const res = await openDetachedOsOrPopupWindow({
        channelId,
        label,
        title: `${viewLabel} · ${titlePatient} — Visor de Tomografía`,
        width: 1040,
        height: 780,
        fullscreen,
        cascadeIndex
      });
      if (!res.ok) {
        detachedSessionsRef.current.delete(channelId);
        showToast(
          'El navegador bloqueó esta ventana emergente; habilita pop-ups para este sitio o usa Pantalla completa.'
        );
        return;
      }
      if (res.popup) {
        detachedPopupHandlesRef.current.set(channelId, res.popup);
      }
      setDetachedWindows((prev) => [
        ...prev,
        {
          channelId,
          label,
          title: `${viewLabel} · ${titlePatient}`,
          view,
          kind: 'viewport',
          mode: res.mode === 'tauri' ? 'tauri' : 'popup'
        }
      ]);
      showToast(
        res.mode === 'tauri'
          ? `Vista ${viewLabel} desacoplada (#${cascadeIndex + 1})`
          : `Vista ${viewLabel} abierta en ventana externa (#${cascadeIndex + 1})`
      );
      recordAudit('DETACH_VIEWPORT', `${viewLabel} (${res.mode})`);
    },
    [hasStudy, buildDetachedPayload, anonymize, showToast, recordAudit]
  );

  const handleDetachStudyWindow = useCallback(
    async (windowId: string, fullscreen = false) => {
      const targetSnap =
        windowId === activeWindowId && hasStudy
          ? buildCurrentWindowSnapshot(windowId, studyWindows.find((w) => w.id === windowId))
          : studyWindows.find((w) => w.id === windowId);
      if (!targetSnap) return;
      const { channelId, label } = createDetachedIds('study');
      const view: ViewName = targetSnap.tilePlane ?? 'axial';
      const payload = buildDetachedPayload(channelId, 'study', view, targetSnap);
      detachedSessionsRef.current.set(channelId, payload);
      const titlePatient = anonymize ? 'Estudio (Anónimo)' : targetSnap.title;
      const cascadeIndex = detachedWindowsRef.current.length;
      const res = await openDetachedOsOrPopupWindow({
        channelId,
        label,
        title: `${titlePatient} — Visor de Tomografía`,
        width: 1120,
        height: 820,
        fullscreen,
        cascadeIndex
      });
      if (!res.ok) {
        detachedSessionsRef.current.delete(channelId);
        showToast(
          'El navegador bloqueó esta ventana emergente; habilita pop-ups para este sitio o usa Pantalla completa.'
        );
        return;
      }
      if (res.popup) {
        detachedPopupHandlesRef.current.set(channelId, res.popup);
      }
      setDetachedWindows((prev) => [
        ...prev,
        {
          channelId,
          label,
          title: titlePatient,
          view,
          kind: 'study',
          mode: res.mode === 'tauri' ? 'tauri' : 'popup'
        }
      ]);
      showToast(
        res.mode === 'tauri'
          ? `Estudio "${titlePatient}" sacado a ventana independiente (#${cascadeIndex + 1})`
          : `Estudio "${titlePatient}" abierto en ventana externa (#${cascadeIndex + 1})`
      );
      recordAudit('DETACH_STUDY_WINDOW', `${titlePatient} (${res.mode})`);
    },
    [
      activeWindowId,
      hasStudy,
      buildCurrentWindowSnapshot,
      studyWindows,
      buildDetachedPayload,
      anonymize,
      showToast,
      recordAudit
    ]
  );

  const handleFocusDetachedWindow = useCallback(
    async (channelId: string) => {
      const item = detachedWindowsRef.current.find((w) => w.channelId === channelId);
      if (!item) return;
      const ok = await focusDetachedWindow({
        label: item.label,
        mode: item.mode,
        popup: detachedPopupHandlesRef.current.get(channelId)
      });
      if (!ok) {
        removeDetachedChannel(channelId);
        showToast(`La ventana "${item.title}" ya estaba cerrada`);
      }
    },
    [removeDetachedChannel, showToast]
  );

  const handleCloseDetachedWindow = useCallback(
    async (channelId: string) => {
      const item = detachedWindowsRef.current.find((w) => w.channelId === channelId);
      if (!item) return;
      await closeDetachedWindowByTarget({
        label: item.label,
        mode: item.mode,
        popup: detachedPopupHandlesRef.current.get(channelId)
      });
      removeDetachedChannel(channelId);
    },
    [removeDetachedChannel]
  );

  const handleCloseAllDetachedWindows = useCallback(async () => {
    const items = [...detachedWindowsRef.current];
    for (const item of items) {
      await closeDetachedWindowByTarget({
        label: item.label,
        mode: item.mode,
        popup: detachedPopupHandlesRef.current.get(item.channelId)
      });
      removeDetachedChannel(item.channelId);
    }
  }, [removeDetachedChannel]);

  const handleToggleElementFullscreen = useCallback(
    async (el: HTMLElement | null) => {
      const res = await toggleTargetFullscreen(el ?? mainStageRef.current);
      if (res === 'failed') {
        showToast('Pantalla completa no disponible en este entorno');
      } else if (res === 'tauri') {
        setIsFullscreenActive((v) => !v);
      }
    },
    [showToast]
  );
  const handleResetCamera3D = useCallback(() => setCamera3D(DEFAULT_CAMERA), []);

  const handleEnable3D = useCallback((targetLayout: LayoutMode = 'quad') => {
    setEnabled3D(true);
    setLayout(targetLayout);
    if (targetLayout === 'volume') setActiveView('volume');
  }, []);

  const handleDisable3D = useCallback(() => {
    setSettings3D((prev) => (prev.autoSpin ? { ...prev, autoSpin: false } : prev));
    setTool3D('orbit');
    setEnabled3D(false);
    setLayout((cur) => (cur === 'quad' || cur === 'threePlusOne' || cur === 'volume' ? 'mprStrip' : cur));
    setActiveView((cur) => (cur === 'volume' ? 'axial' : cur));
  }, []);

  // Refs for latest segmentation params so handleSegmentSeed / brush keep stable references for React.memo
  const segParamsRef = useRef({
    volume,
    segments,
    segPreset,
    segToleranceHU,
    segMaxRadiusMm,
    brushRadiusMm,
    activeBrushSegId,
    clipBox
  });
  segParamsRef.current = {
    volume,
    segments,
    segPreset,
    segToleranceHU,
    segMaxRadiusMm,
    brushRadiusMm,
    activeBrushSegId,
    clipBox
  };

  const ensureSegMask = useCallback((vol: VolumeData): SegmentationMask => {
    if (!segMaskRef.current || segMaskRef.current.volumeId !== vol.id) {
      segMaskRef.current = createSegmentationMask(vol);
    }
    return segMaskRef.current;
  }, []);

  const handleSelectSegPreset = useCallback((presetId: SegmentPresetId) => {
    setSegPreset(presetId);
    const cfg = SEGMENT_PRESETS.find((p) => p.id === presetId);
    if (cfg) {
      setSegToleranceHU(cfg.toleranceHU);
      setSegMaxRadiusMm(cfg.defaultRadiusMm);
    }
  }, []);

  const handleSegmentSeed = useCallback(
    (voxel: { x: number; y: number; z: number }) => {
      const { volume: vol, segments: curSegs, segPreset: presetId, segToleranceHU: tol, segMaxRadiusMm: maxR } =
        segParamsRef.current;
      const usedIds = new Set(curSegs.map((s) => s.id));
      let nextId = 0;
      for (let id = 1; id <= MAX_SEGMENTS; id++) {
        if (!usedIds.has(id)) {
          nextId = id;
          break;
        }
      }
      if (nextId === 0) {
        setSegNotice(`Máximo de ${MAX_SEGMENTS} estructuras alcanzado. Elimina una para agregar otra.`);
        return;
      }

      const cfg = SEGMENT_PRESETS.find((p) => p.id === presetId) ?? SEGMENT_PRESETS[SEGMENT_PRESETS.length - 1];
      const mask = ensureSegMask(vol);
      const res = runRegionGrowing3D(vol, mask, {
        seedX: voxel.x,
        seedY: voxel.y,
        seedZ: voxel.z,
        segmentId: nextId,
        toleranceHU: tol,
        minHU: cfg.minHU,
        maxHU: cfg.maxHU,
        maxRadiusMm: maxR
      });

      if (res.voxelCount === 0) {
        setSegNotice('Esa zona fue recortada con la tijera 3D. Restaura el recorte o haz clic en otra área.');
        return;
      }

      const color =
        curSegs.some((s) => s.color === cfg.defaultColor)
          ? SEGMENT_PALETTE[(nextId - 1) % SEGMENT_PALETTE.length]
          : cfg.defaultColor;
      const sameCount = curSegs.filter((s) => s.preset === presetId).length;
      const name = sameCount === 0 ? cfg.defaultName : `${cfg.defaultName} ${sameCount + 1}`;

      const item: SegmentItem = {
        id: nextId,
        name,
        preset: presetId,
        color,
        visible: true,
        opacity: 0.92,
        voxelCount: res.voxelCount,
        volumeMl: res.volumeMl,
        meanHU: res.meanHU,
        maxHU: res.maxHU,
        seedHU: res.seedHU,
        method: 'region-grow'
      };

      setSegments((prev) => [...prev, item]);
      setActiveBrushSegId(nextId);
      setSegMaskVersion(mask.version);
      const volText = res.volumeMl < 10 ? res.volumeMl.toFixed(2) : res.volumeMl.toFixed(1);
      setSegNotice(
        res.capped
          ? `${name}: ${volText} mL (límite alcanzado; reduce tolerancia o radio).`
          : `${name}: ${volText} mL · μ ${Math.round(res.meanHU)} / máx ${Math.round(res.maxHU)} HU`
      );
      recordAudit('SEG_GROW', `${name} · ${volText} mL (${res.voxelCount} vóx.)`);
    },
    [ensureSegMask, recordAudit]
  );

  const handleCreateEmptySegment = useCallback(() => {
    const { segments: curSegs, segPreset: presetId } = segParamsRef.current;
    const usedIds = new Set(curSegs.map((s) => s.id));
    let nextId = 0;
    for (let id = 1; id <= MAX_SEGMENTS; id++) {
      if (!usedIds.has(id)) {
        nextId = id;
        break;
      }
    }
    if (nextId === 0) {
      setSegNotice(`Máximo de ${MAX_SEGMENTS} estructuras alcanzado.`);
      return;
    }
    const cfg = SEGMENT_PRESETS.find((p) => p.id === presetId) ?? SEGMENT_PRESETS[SEGMENT_PRESETS.length - 1];
    const color = curSegs.some((s) => s.color === cfg.defaultColor)
      ? SEGMENT_PALETTE[(nextId - 1) % SEGMENT_PALETTE.length]
      : cfg.defaultColor;
    const name = `Máscara ${nextId}`;
    const item: SegmentItem = {
      id: nextId,
      name,
      preset: presetId,
      color,
      visible: true,
      opacity: 0.9,
      voxelCount: 0,
      volumeMl: 0,
      meanHU: 0,
      maxHU: 0,
      seedHU: 0,
      method: 'manual'
    };
    setSegments((prev) => [...prev, item]);
    setActiveBrushSegId(nextId);
    setTool('brush');
    setSegNotice(`Capa «${name}» creada. Pinta directamente sobre cualquier corte 2D.`);
  }, []);

  const handleRunThresholdSeg = useCallback(
    (minHU: number, maxHU: number, rawName: string) => {
      const { volume: vol, segments: curSegs, clipBox: cb, segPreset: presetId } = segParamsRef.current;
      const usedIds = new Set(curSegs.map((s) => s.id));
      let nextId = 0;
      for (let id = 1; id <= MAX_SEGMENTS; id++) {
        if (!usedIds.has(id)) {
          nextId = id;
          break;
        }
      }
      if (nextId === 0) {
        setSegNotice(`Máximo de ${MAX_SEGMENTS} estructuras alcanzado.`);
        return;
      }
      const mask = ensureSegMask(vol);
      const res = runThresholdSegmentation3D(vol, mask, nextId, minHU, maxHU, cb);
      if (res.voxelCount === 0) {
        setSegNotice(`Sin vóxeles en el rango ${Math.round(minHU)} a ${Math.round(maxHU)} HU.`);
        return;
      }
      const color = SEGMENT_PALETTE[(nextId - 1) % SEGMENT_PALETTE.length];
      const name = rawName.trim() || `Umbral ${Math.round(minHU)}–${Math.round(maxHU)} HU`;
      const item: SegmentItem = {
        id: nextId,
        name,
        preset: presetId,
        color,
        visible: true,
        opacity: 0.88,
        voxelCount: res.voxelCount,
        volumeMl: res.volumeMl,
        meanHU: res.meanHU,
        maxHU: res.maxHU,
        seedHU: (minHU + maxHU) / 2,
        method: 'threshold'
      };
      setSegments((prev) => [...prev, item]);
      setActiveBrushSegId(nextId);
      setSegMaskVersion(mask.version);
      const volText = res.volumeMl < 10 ? res.volumeMl.toFixed(2) : res.volumeMl.toFixed(1);
      setSegNotice(`${name}: ${volText} mL (${res.voxelCount.toLocaleString()} vóx.)`);
      recordAudit('SEG_THRESHOLD', `${name} [${minHU}, ${maxHU}] · ${volText} mL`);
    },
    [ensureSegMask, recordAudit]
  );

  const brushTouchedSegRef = useRef<number | null>(null);

  const handleBrushStroke = useCallback(
    (plane: Plane2D, sliceIdx: number, u: number, v: number, erase: boolean) => {
      const { volume: vol, segments: curSegs, activeBrushSegId: curId, brushRadiusMm: rad } =
        segParamsRef.current;
      let targetId = curId;
      if (!erase && (targetId === null || !curSegs.some((s) => s.id === targetId))) {
        if (curSegs.length > 0) {
          targetId = curSegs[curSegs.length - 1].id;
          setActiveBrushSegId(targetId);
        } else {
          const usedIds = new Set(curSegs.map((s) => s.id));
          let nextId = 1;
          while (usedIds.has(nextId) && nextId <= MAX_SEGMENTS) nextId++;
          if (nextId > MAX_SEGMENTS) return;
          targetId = nextId;
          const item: SegmentItem = {
            id: nextId,
            name: `Máscara ${nextId}`,
            preset: 'custom',
            color: SEGMENT_PALETTE[(nextId - 1) % SEGMENT_PALETTE.length],
            visible: true,
            opacity: 0.9,
            voxelCount: 0,
            volumeMl: 0,
            meanHU: 0,
            maxHU: 0,
            seedHU: 0,
            method: 'manual'
          };
          setSegments((prev) => [...prev, item]);
          setActiveBrushSegId(nextId);
        }
      }
      if (targetId === null) {
        if (curSegs.length === 0) return;
        targetId = curSegs[curSegs.length - 1].id;
      }
      const mask = ensureSegMask(vol);
      const changed = paintMaskBrush2D(vol, mask, plane, sliceIdx, u, v, rad, targetId, erase);
      if (changed > 0) {
        brushTouchedSegRef.current = targetId;
        setSegMaskVersion(mask.version);
      }
    },
    [ensureSegMask]
  );

  const handleBrushStrokeEnd = useCallback(() => {
    const segId = brushTouchedSegRef.current;
    brushTouchedSegRef.current = null;
    const mask = segMaskRef.current;
    if (segId === null || !mask) return;
    const { volume: vol } = segParamsRef.current;
    const stats = recomputeSegmentStats(vol, mask, segId);
    setSegments((prev) =>
      prev.map((s) =>
        s.id === segId
          ? {
              ...s,
              voxelCount: stats.voxelCount,
              volumeMl: stats.volumeMl,
              meanHU: stats.meanHU,
              maxHU: stats.maxHU
            }
          : s
      )
    );
  }, []);

  const handleExportSegSTL = useCallback(
    (id: number) => {
      const mask = segMaskRef.current;
      const seg = segments.find((s) => s.id === id);
      if (!mask || !seg || seg.voxelCount === 0) {
        showToast('La máscara seleccionada está vacía');
        return;
      }
      const { buffer, triangleCount } = exportSegmentToBinarySTL(volume, mask, id);
      if (triangleCount === 0) {
        showToast('No se pudo extraer superficie 3D para este segmento');
        return;
      }
      const blob = new Blob([buffer], { type: 'model/stl' });
      const url = URL.createObjectURL(blob);
      const safeName = seg.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName || 'segmento'}.stl`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`STL exportado: ${seg.name} (${triangleCount.toLocaleString()} triángulos)`);
      recordAudit('EXPORT_STL', `${seg.name} · ${triangleCount} triángulos`);
    },
    [segments, volume, showToast, recordAudit]
  );

  const handleLassoSculpt = useCallback(
    (
      points: Array<{ x: number; y: number }>,
      mode: 'eraseInside' | 'keepInside',
      camera: Camera3DState,
      aspect: number
    ) => {
      const { volume: vol, clipBox: cb } = segParamsRef.current;
      const mask = ensureSegMask(vol);
      const count = applyLassoSculpt3D(vol, mask, camera, aspect, points, mode, cb);
      if (count > 0) {
        setSegMaskVersion(mask.version);
      }
    },
    [ensureSegMask]
  );

  const handleRemoveTable = useCallback(() => {
    const { volume: vol } = segParamsRef.current;
    const mask = ensureSegMask(vol);
    const removed = removeScannerTable3D(vol, mask);
    if (removed > 0) {
      setSegMaskVersion(mask.version);
      setSegNotice(`Mesa / islas eliminadas (${removed.toLocaleString()} vóxeles). Reversible con Deshacer.`);
    } else {
      setSegNotice('No se encontraron islas desconectadas del cuerpo para eliminar.');
    }
  }, [ensureSegMask]);

  const handleUndoSculpt = useCallback(() => {
    const mask = segMaskRef.current;
    if (!mask) return;
    if (undoLastSculptCut(mask)) {
      setSegMaskVersion(mask.version);
    }
  }, []);

  const handleRestoreSculpt = useCallback(() => {
    const mask = segMaskRef.current;
    if (!mask) return;
    restoreAllSculptCuts(mask);
    setSegMaskVersion(mask.version);
  }, []);

  const handleToggleSegVisible = useCallback((id: number) => {
    setSegments((prev) => prev.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s)));
  }, []);

  const handleToggleSegIsolate = useCallback((id: number) => {
    setIsolatedSegId((cur) => (cur === id ? null : id));
  }, []);

  const handleSegOpacityChange = useCallback((id: number, opacity: number) => {
    setSegments((prev) => prev.map((s) => (s.id === id ? { ...s, opacity } : s)));
  }, []);

  const handleSegRename = useCallback((id: number, name: string) => {
    setSegments((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)));
  }, []);

  const handleDeleteSeg = useCallback((id: number) => {
    const mask = segMaskRef.current;
    if (mask) {
      clearSegmentFromMask(mask, id);
      setSegMaskVersion(mask.version);
    }
    setSegments((prev) => prev.filter((s) => s.id !== id));
    setIsolatedSegId((cur) => (cur === id ? null : cur));
    setActiveBrushSegId((cur) => (cur === id ? null : cur));
  }, []);

  const handleClearAllSegs = useCallback(() => {
    const mask = segMaskRef.current;
    if (mask) {
      clearAllSegmentsFromMask(mask);
      setSegMaskVersion(mask.version);
    }
    setSegments([]);
    setIsolatedSegId(null);
    setActiveBrushSegId(null);
    setShowBaseVolume(true);
    setSegNotice(null);
  }, []);

  const applyVolume = useCallback((nextVol: VolumeData, seriesKey?: string) => {
    const key = seriesKey ?? nextVol.id;
    setVolume(nextVol);
    setPos({
      x: Math.floor(nextVol.nx / 2),
      y: Math.floor(nextVol.ny / 2),
      z: Math.floor(nextVol.nz / 2)
    });
    setWW(nextVol.meta.defaultWW ?? 350);
    setWL(nextVol.meta.defaultWL ?? 50);
    setTransforms({
      axial: { ...DEFAULT_TRANSFORM },
      coronal: { ...DEFAULT_TRANSFORM },
      sagital: { ...DEFAULT_TRANSFORM }
    });
    setClipBox(DEFAULT_CLIP_BOX);
    setTool3D('orbit');
    segMaskRef.current = null;
    setSegMaskVersion(0);
    setSegments([]);
    setIsolatedSegId(null);
    setActiveBrushSegId(null);
    setShowBaseVolume(true);
    setSegNotice(null);
    setObliqueDeg(0);
    setObliqueTiltDeg(0);

    // Hydrate persisted annotations for real DICOM series
    hydratingAnnRef.current = true;
    const saved = loadSeriesAnnotations(key);
    if (saved) {
      setLengths(saved.lengths);
      setAngles(saved.angles);
      setCobbAngles(saved.cobbAngles ?? []);
      setRecistMeasures(saved.recistMeasures ?? []);
      setRois(saved.rois);
      setProbes(saved.probes);
      setTextAnnotations(saved.textAnnotations);
      setShutterBoxes(saved.shutterBoxes ?? []);
      if (saved.keyImages && saved.keyImages.length > 0) {
        setKeyImages((prev) => {
          const others = prev.filter((k) => k.seriesUid !== key);
          return [...others, ...saved.keyImages!];
        });
      }
      const maxId = Math.max(
        0,
        ...saved.lengths.map((x) => x.id),
        ...saved.angles.map((x) => x.id),
        ...(saved.cobbAngles ?? []).map((x) => x.id),
        ...(saved.recistMeasures ?? []).map((x) => x.id),
        ...saved.rois.map((x) => x.id),
        ...saved.probes.map((x) => x.id),
        ...saved.textAnnotations.map((x) => x.id),
        ...(saved.shutterBoxes ?? []).map((x) => x.id)
      );
      seqRef.current = maxId + 1;
      annotationOrderRef.current = [];
    } else {
      annotationOrderRef.current = [];
      setLengths([]);
      setAngles([]);
      setCobbAngles([]);
      setRecistMeasures([]);
      setRois([]);
      setProbes([]);
      setTextAnnotations([]);
      setShutterBoxes([]);
    }
    window.setTimeout(() => {
      hydratingAnnRef.current = false;
    }, 0);

    // Pick smart 3D preset based on study description.
    const desc = `${nextVol.meta.study} ${nextVol.meta.series}`.toLowerCase();
    if (
      desc.includes('abdo') ||
      desc.includes('renal') ||
      desc.includes('pelv') ||
      desc.includes('uro')
    ) {
      setSettings3D((prev) => ({ ...prev, preset: 'viscera', thresholdHU: 35, contrastScale: 1 }));
    } else if (desc.includes('angio') || desc.includes('cta')) {
      setSettings3D((prev) => ({ ...prev, preset: 'angio', thresholdHU: 115, contrastScale: 1 }));
    } else {
      setSettings3D((prev) => ({ ...prev, preset: 'bone', thresholdHU: 180, contrastScale: 1 }));
    }
  }, []);

  const handleCancelLoad = useCallback(() => {
    loadAbortRef.current?.abort();
  }, []);

  const handleFilesSelected = async (
    files: FileList | File[],
    options?: { mergeForCompare?: boolean; openInNewWindow?: boolean; sourceLabel?: string }
  ) => {
    if (!files || files.length === 0) return;
    setLoadError(null);
    setCinePlaying(false);
    loadAbortRef.current?.abort();
    const ac = new AbortController();
    loadAbortRef.current = ac;
    try {
      const result = await ingestDicomFiles(files, (p) => setLoadProgress(p), ac.signal);
      setLoadProgress(null);
      if (loadAbortRef.current === ac) loadAbortRef.current = null;

      if (result.aborted) {
        setLoadMessage('Carga DICOM cancelada por el usuario.');
        showToast('Carga cancelada');
        return;
      }

      if (result.series.length === 0) {
        const compList = result.companions ?? [];
        const pdfList = result.encapsulatedPdfs ?? [];

        if (pdfList.length > 0) {
          for (const pdf of pdfList) {
            const copy = new Uint8Array(pdf.pdfBytes.byteLength);
            copy.set(pdf.pdfBytes);
            const blob = new Blob([copy.buffer], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${pdf.fileName.replace(/\.dcm$/i, '')}.pdf`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1500);
            recordAudit('EXTRACT_ENCAPSULATED_PDF', pdf.fileName);
          }
          showToast(`PDF extraído de DICOM Encapsulated PDF (${pdfList.length} archivo(s))`);
        }

        if (compList.length > 0) {
          const importedKinds: string[] = [];
          const skippedKinds: string[] = [];
          let segOffset = segments.reduce((m, s) => Math.max(m, s.id), 0) + 1;
          const { importDicomCompanionBuffer } = await import('./dicom/dicomCompanionReader');
          for (const comp of compList) {
            if (!hasStudy && comp.kind !== 'SR') {
              skippedKinds.push(`${comp.fileName} (${comp.kind})`);
              continue;
            }
            try {
              const res = await importDicomCompanionBuffer(comp.buffer, volume, {
                seriesUid: activeSeriesUid ?? volume.id,
                existingMask: segMaskRef.current?.data ?? null,
                startSegmentId: segOffset
              });
              if (res.kind !== 'UNKNOWN') {
                if (res.kind === 'SEG') segOffset += res.data.segments.length;
                handleCompanionImported(res, comp.fileName);
                importedKinds.push(`${comp.fileName} (${res.kind})`);
              }
            } catch {
              skippedKinds.push(`${comp.fileName} (error)`);
            }
          }
          if (importedKinds.length > 0) {
            setLoadMessage(`Objeto(s) DICOM importado(s): ${importedKinds.join(', ')}`);
            showToast(`Importado: ${importedKinds.join(', ')}`);
            if (importedKinds.some((k) => k.includes('(SR)') || k.includes('(RTSTRUCT)'))) {
              openWeasisTools('companions');
            }
            return;
          }
          if (skippedKinds.length > 0) {
            setLoadError(
              `Archivo acompañante detectado (${skippedKinds.join(', ')}): carga primero un estudio DICOM base (CT/MR/PET) para asociarlo.`
            );
            return;
          }
        }

        if (pdfList.length > 0) return;

        setLoadError(
          result.warnings[0] ||
            'No se encontraron cortes DICOM compatibles en los archivos seleccionados.'
        );
        return;
      }

      if (options?.mergeForCompare) {
        const added = result.series;
        setLoadedSeries((prev) => {
          const map = new Map<string, LoadedSeries>();
          for (const s of prev) map.set(s.seriesUid, s);
          for (const s of added) map.set(s.seriesUid, s);
          return Array.from(map.values());
        });
        setCompareSeriesUid(added[0].seriesUid);
        setLayout('compare');
        setLoadMessage(
          `Estudio previo añadido (${added.length} serie(s)) · Comparando con: ${added[0].seriesDesc}`
        );
        recordAudit(
          'COMPARE_LOAD',
          `${added.length} serie(s) añadidas para comparación (${options.sourceLabel ?? 'local'})`
        );
        return;
      }

      // Snapshot current active study before switching when opening into a new window/tab.
      // When a study is already open, opening additional files/folders opens a new study window instead of closing the existing one.
      const shouldOpenNewWin =
        options?.openInNewWindow ?? (hasStudy || studyWindows.length === 0);
      const newWinId = shouldOpenNewWin
        ? `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        : activeWindowId ?? `win-${Date.now()}`;

      const prevSavedSnap =
        shouldOpenNewWin && activeWindowId && hasStudy
          ? buildCurrentWindowSnapshot(
              activeWindowId,
              studyWindows.find((w) => w.id === activeWindowId)
            )
          : null;

      setLoadedSeries(result.series);
      for (const s of result.series) {
        volumeMemoryCache.set(s.seriesUid, s.volume, getVolumeByteSize(s.volume));
      }
      const primary = result.series[0];
      setActiveSeriesUid(primary.seriesUid);
      setCompareSeriesUid(result.series.length > 1 ? result.series[1].seriesUid : null);
      setFusionSeriesUid(result.series.length > 1 ? result.series[1].seriesUid : primary.seriesUid);
      setFusionTransform(createIdentityTransform());
      setMeasurements3D([]);
      setAiFindings([]);
      setCobbAngles([]);
      setRecistMeasures([]);
      setShutterBoxes([]);
      setKeyImages([]);
      setImportedSrDocs([]);
      setImportedRtRois([]);
      setCalibration(null);
      setLutShape('linear');
      applyVolume(primary.volume, primary.seriesUid);

      const newSnap: StudyWindowSnapshot = {
        id: newWinId,
        title: primary.volume.meta.patient || primary.volume.meta.study || 'Estudio DICOM',
        subtitle: primary.volume.meta.study || primary.seriesDesc || '',
        modality: primary.volume.meta.modality || primary.modality || 'CT',
        loadedSeries: result.series,
        activeSeriesUid: primary.seriesUid,
        compareSeriesUid: result.series.length > 1 ? result.series[1].seriesUid : null,
        fusionSeriesUid: result.series.length > 1 ? result.series[1].seriesUid : primary.seriesUid,
        volume: primary.volume,
        pos: {
          x: Math.floor(primary.volume.nx / 2),
          y: Math.floor(primary.volume.ny / 2),
          z: Math.floor(primary.volume.nz / 2)
        },
        ww: primary.volume.meta.defaultWW ?? 400,
        wl: primary.volume.meta.defaultWL ?? 40,
        lutShape: 'linear',
        invert: false,
        colormap: 'gray',
        projMode: 'thin',
        slabMm: 10,
        obliqueDeg: 0,
        obliqueTiltDeg: 0,
        layout: 'mprStrip',
        enabled3D: false,
        activeView: 'axial',
        lengths: [],
        angles: [],
        cobbAngles: [],
        recistMeasures: [],
        rois: [],
        probes: [],
        textAnnotations: [],
        shutterBoxes: [],
        keyImages: [],
        segments: [],
        maskData: null,
        importedSrDocs: [],
        importedRtRois: [],
        calibration: null,
        measurements3D: [],
        aiFindings: [],
        floatingRect: {
          x: 24 + (studyWindows.length % 5) * 38,
          y: 18 + (studyWindows.length % 5) * 32,
          w: 510,
          h: 395,
          zIndex: ++nextZIndexRef.current
        },
        tilePlane: 'axial'
      };

      setStudyWindows((prev) => {
        if (shouldOpenNewWin) {
          const updated = prevSavedSnap
            ? prev.map((w) => (w.id === prevSavedSnap.id ? prevSavedSnap : w))
            : prev;
          return [...updated, newSnap];
        }
        if (prev.length === 0) return [newSnap];
        return prev.map((w) => (w.id === newWinId ? newSnap : w));
      });
      setActiveWindowId(newWinId);
      if (shouldOpenNewWin && studyWindows.length > 0) {
        showToast(`Nuevo estudio abierto en ventana #${studyWindows.length + 1}`);
      }

      if (security.loggedOut) {
        handleChangeSecurity({ ...security, loggedOut: false });
      }

      // Apply highest-priority matching Hanging Protocol if enabled
      let matchedRuleName = '';
      if (hpAutoApply) {
        const rule = matchHangingProtocol(hangingRules, primary, result.series);
        if (rule) {
          matchedRuleName = ` · HP: ${rule.name}`;
          if (typeof rule.ww === 'number' && typeof rule.wl === 'number') {
            setWW(rule.ww);
            setWL(rule.wl);
          }
          setColormap(rule.colormap);
          if (rule.preset3D) {
            setSettings3D((prev) => ({ ...prev, preset: rule.preset3D! }));
          }
          if (rule.layout === 'quad' || rule.layout === 'threePlusOne' || rule.layout === 'volume') {
            setEnabled3D(true);
            setLayout(rule.layout);
          } else if (rule.layout === 'fusion' && result.series.length >= 2) {
            setLayout('fusion');
          } else if (rule.layout === 'compare' && result.series.length >= 2) {
            setLayout('compare');
          } else if (rule.layout !== 'fusion' && rule.layout !== 'compare') {
            setLayout(rule.layout);
          }
          updatePrefs({
            showLeftPanel: rule.showLeftPanel,
            showRightPanel: rule.showRightPanel
          });
        }
      }

      // Auto-import any DICOM companions (SEG/SR/RTSTRUCT/GSPS/KOS) included in the same folder/ZIP/drop
      if (result.companions && result.companions.length > 0) {
        let segOffset = 1;
        let runningMask: Uint8Array | null = null;
        const { importDicomCompanionBuffer } = await import('./dicom/dicomCompanionReader');
        for (const comp of result.companions) {
          try {
            const res = await importDicomCompanionBuffer(comp.buffer, primary.volume, {
              seriesUid: primary.seriesUid,
              existingMask: runningMask,
              startSegmentId: segOffset
            });
            if (res.kind === 'SEG') {
              segOffset += res.data.segments.length;
              const mask = segMaskRef.current ?? createSegmentationMask(primary.volume);
              if (res.data.maskData.length === mask.data.length) {
                mask.data.set(res.data.maskData);
                mask.version += 1;
                segMaskRef.current = mask;
                runningMask = mask.data;
                setSegMaskVersion(mask.version);
                setSegments((prev) => [...prev, ...res.data.segments]);
                setShowSegOverlay2D(true);
              }
            } else if (res.kind === 'SR') {
              setImportedSrDocs((prev) => [...prev, res.data]);
            } else if (res.kind === 'RTSTRUCT') {
              setImportedRtRois((prev) => [...prev, ...res.data]);
            } else if (res.kind === 'GSPS') {
              if (typeof res.data.ww === 'number') setWW(res.data.ww);
              if (typeof res.data.wl === 'number') setWL(res.data.wl);
              if (typeof res.data.invert === 'boolean') setInvert(res.data.invert);
              for (const l of res.data.lengths) handleAddLength(l);
              for (const tAnn of res.data.texts) handleAddAnnotation(tAnn);
            } else if (res.kind === 'KOS') {
              setKeyImages((prev) => [...prev, ...res.data]);
            }
          } catch {
            // Skip malformed companion silently while preserving primary series load
          }
        }
      }

      const dupText = result.duplicateCount > 0 ? ` · ${result.duplicateCount} dup. omitidos` : '';
      const dirText =
        typeof result.dicomDirMatched === 'number'
          ? ` · DICOMDIR (${result.dicomDirMatched} ok${result.dicomDirMissing ? `, ${result.dicomDirMissing} falt.` : ''})`
          : '';
      const compText =
        result.companions && result.companions.length > 0
          ? ` · +${result.companions.length} obj. acompañante(s)`
          : '';
      const warnText =
        result.warnings.length > 0
          ? ` (${result.warnings.length} aviso(s): ${result.warnings[0]})`
          : '';
      setLoadMessage(
        `${result.series.length} serie(s) cargadas · Activa: ${primary.sliceCount} cortes (${primary.cols}×${primary.rows})${dupText}${dirText}${compText}${matchedRuleName}${warnText}`
      );
      recordAudit(
        'IMPORT_DICOM',
        `${result.series.length} serie(s), ${result.fileCount} archivo(s)${dupText}${matchedRuleName} (${options?.sourceLabel ?? 'local'})`
      );
    } catch (err) {
      setLoadProgress(null);
      if (loadAbortRef.current === ac) loadAbortRef.current = null;
      setLoadError(err instanceof Error ? err.message : 'Error al procesar los archivos DICOM.');
    }
  };

  const handleSaveCurrentToLibrary = useCallback(async () => {
    if (loadedSeries.length === 0) return;
    if (security.encryptionEnabled && !isVaultUnlocked(security)) {
      handleLockSession('vault');
      return;
    }
    const res = await saveSeriesToLibrary(loadedSeries);
    showToast(`Guardado en biblioteca (${res.savedSeries} serie(s))`);
    recordAudit('LIBRARY_SAVE', `${res.savedStudies} estudio(s), ${res.savedSeries} serie(s)`);
  }, [loadedSeries, security, handleLockSession, showToast, recordAudit]);

  const handleOpenStudyFromLibrary = useCallback(
    async (studyUid: string, restoreSnapshot?: SessionSnapshot) => {
      if (security.encryptionEnabled && !isVaultUnlocked(security)) {
        handleLockSession('vault');
        return;
      }
      if (!restoreSnapshot && hasStudy && studyWindows.length > 0) {
        const existingWin = studyWindows.find(
          (w) => w.volume.meta.studyInstanceUid === studyUid
        );
        if (existingWin) {
          handleSelectStudyWindow(existingWin.id);
          showToast(`Ventana de "${existingWin.title}" enfocada`);
          return;
        }
      }
      const series = await loadStudyFromLibrary(studyUid);
      if (series.length === 0) {
        showToast('El estudio no contiene series en la biblioteca local');
        return;
      }
      const openingNewTab = hasStudy && studyWindows.length > 0 && !restoreSnapshot;
      const prevSavedSnap =
        openingNewTab && activeWindowId
          ? buildCurrentWindowSnapshot(
              activeWindowId,
              studyWindows.find((w) => w.id === activeWindowId)
            )
          : null;

      setLoadedSeries(series);
      for (const s of series) {
        volumeMemoryCache.set(s.seriesUid, s.volume, getVolumeByteSize(s.volume));
      }
      const target =
        (restoreSnapshot &&
          series.find((s) => s.seriesUid === restoreSnapshot.activeSeriesUid)) ||
        series[0];
      setActiveSeriesUid(target.seriesUid);
      setCompareSeriesUid(
        restoreSnapshot?.compareSeriesUid &&
          series.some((s) => s.seriesUid === restoreSnapshot.compareSeriesUid)
          ? restoreSnapshot.compareSeriesUid
          : series.length > 1
            ? series[1].seriesUid
            : null
      );
      setFusionSeriesUid(
        restoreSnapshot?.fusionSeriesUid &&
          series.some((s) => s.seriesUid === restoreSnapshot.fusionSeriesUid)
          ? restoreSnapshot.fusionSeriesUid
          : series.length > 1
            ? series[1].seriesUid
            : target.seriesUid
      );
      applyVolume(target.volume, target.seriesUid);

      if (openingNewTab) {
        const newWinId = `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const newSnap: StudyWindowSnapshot = {
          id: newWinId,
          title: target.volume.meta.patient || target.volume.meta.study || 'Estudio DICOM',
          subtitle: target.volume.meta.study || target.seriesDesc || '',
          modality: target.volume.meta.modality || target.modality || 'CT',
          loadedSeries: series,
          activeSeriesUid: target.seriesUid,
          compareSeriesUid: series.length > 1 ? series[1].seriesUid : null,
          fusionSeriesUid: series.length > 1 ? series[1].seriesUid : target.seriesUid,
          volume: target.volume,
          pos: {
            x: Math.floor(target.volume.nx / 2),
            y: Math.floor(target.volume.ny / 2),
            z: Math.floor(target.volume.nz / 2)
          },
          ww: target.volume.meta.defaultWW ?? 400,
          wl: target.volume.meta.defaultWL ?? 40,
          lutShape: 'linear',
          invert: false,
          colormap: 'gray',
          projMode: 'thin',
          slabMm: 10,
          obliqueDeg: 0,
          obliqueTiltDeg: 0,
          layout: 'mprStrip',
          enabled3D: false,
          activeView: 'axial',
          lengths: [],
          angles: [],
          cobbAngles: [],
          recistMeasures: [],
          rois: [],
          probes: [],
          textAnnotations: [],
          shutterBoxes: [],
          keyImages: [],
          segments: [],
          maskData: null,
          importedSrDocs: [],
          importedRtRois: [],
          calibration: null,
          measurements3D: [],
          aiFindings: [],
          floatingRect: {
            x: 24 + (studyWindows.length % 5) * 38,
            y: 18 + (studyWindows.length % 5) * 32,
            w: 510,
            h: 395,
            zIndex: ++nextZIndexRef.current
          },
          tilePlane: 'axial'
        };
        setStudyWindows((prev) => {
          const updated = prevSavedSnap
            ? prev.map((w) => (w.id === prevSavedSnap.id ? prevSavedSnap : w))
            : prev;
          return [...updated, newSnap];
        });
        setActiveWindowId(newWinId);
      }

      if (restoreSnapshot) {
        setWW(restoreSnapshot.ww);
        setWL(restoreSnapshot.wl);
        setInvert(restoreSnapshot.invert);
        setColormap(restoreSnapshot.colormap);
        setProjMode(restoreSnapshot.projMode);
        setSlabMm(restoreSnapshot.slabMm);
        setPos({
          x: Math.min(target.volume.nx - 1, Math.max(0, restoreSnapshot.pos.x)),
          y: Math.min(target.volume.ny - 1, Math.max(0, restoreSnapshot.pos.y)),
          z: Math.min(target.volume.nz - 1, Math.max(0, restoreSnapshot.pos.z))
        });
        setObliqueDeg(restoreSnapshot.obliqueDeg);
        setObliqueTiltDeg(restoreSnapshot.obliqueTiltDeg);
        if (restoreSnapshot.transforms2D) {
          setTransforms((prev) => ({
            axial: restoreSnapshot.transforms2D?.axial ?? prev.axial,
            coronal: restoreSnapshot.transforms2D?.coronal ?? prev.coronal,
            sagital: restoreSnapshot.transforms2D?.sagital ?? prev.sagital
          }));
        }
        if (restoreSnapshot.camera3D) setCamera3D(restoreSnapshot.camera3D);
        if (restoreSnapshot.clipBox) setClipBox(restoreSnapshot.clipBox);
        if (restoreSnapshot.settings3D) {
          setSettings3D((prev) => ({ ...prev, ...restoreSnapshot.settings3D }));
        }
        if (restoreSnapshot.fusionTransform) setFusionTransform(restoreSnapshot.fusionTransform);
        if (typeof restoreSnapshot.fusionOpacity === 'number') {
          setFusionOpacity(restoreSnapshot.fusionOpacity);
        }
        if (restoreSnapshot.fusionMode) setFusionMode(restoreSnapshot.fusionMode);
        if (restoreSnapshot.fusionColormap) setFusionColormap(restoreSnapshot.fusionColormap);
        setMeasurements3D(restoreSnapshot.measurements3D ?? []);
        if (
          restoreSnapshot.layout === 'quad' ||
          restoreSnapshot.layout === 'threePlusOne' ||
          restoreSnapshot.layout === 'volume'
        ) {
          setEnabled3D(true);
        }
        setLayout(restoreSnapshot.layout);
      } else {
        setFusionTransform(createIdentityTransform());
        setMeasurements3D([]);
      }
      setAiFindings([]);
      if (security.loggedOut) {
        handleChangeSecurity({ ...security, loggedOut: false });
      }
      setLoadMessage(
        `${series.length} serie(s) abiertas desde biblioteca · Activa: ${target.sliceCount} cortes`
      );
      recordAudit('LIBRARY_OPEN', `${series.length} serie(s) (${restoreSnapshot ? 'sesión' : 'manual'})`);
    },
    [
      security,
      hasStudy,
      studyWindows,
      activeWindowId,
      buildCurrentWindowSnapshot,
      handleSelectStudyWindow,
      handleLockSession,
      applyVolume,
      showToast,
      handleChangeSecurity,
      recordAudit
    ]
  );

  const handleCloseSessionAndClear = useCallback(() => {
    clearActiveVaultKey();
    clearSavedSessionSnapshot();
    volumeMemoryCache.clear();
    segMaskRef.current = null;
    setSegMaskVersion((v) => v + 1);
    setSegments([]);
    setLoadedSeries([]);
    setActiveSeriesUid(null);
    setCompareSeriesUid(null);
    setFusionSeriesUid('');
    setVolume(createEmptyVolume());
    setMeasurements3D([]);
    setAiFindings([]);
    setSnapshots([]);
    setCobbAngles([]);
    setRecistMeasures([]);
    setShutterBoxes([]);
    setKeyImages([]);
    setImportedSrDocs([]);
    setImportedRtRois([]);
    setCalibration(null);
    setStudyWindows([]);
    setActiveWindowId(null);
    setWindowMode('tabs');
    setMprCutMode('none');
    setCinePlaying(false);
    setCine4DPlaying(false);
    setLocked(false);
    setLastSession(null);
    handleChangeSecurity({ ...security, loggedOut: true });
    setLoadMessage('Sesión cerrada y memoria liberada.');
    recordAudit('SESSION_LOGOUT', 'Memoria liberada y sesión limpiada');
  }, [security, handleChangeSecurity, recordAudit]);

  const handleCopyLastMeasurement = useCallback(() => {
    const lastOrder = annotationOrderRef.current[annotationOrderRef.current.length - 1];
    if (lastOrder?.kind === 'l') {
      const m = lengths.find((x) => x.id === lastOrder.id);
      if (m) {
        const { id: _id, slice: _sl, ...rest } = m;
        copiedMeasureRef.current = { kind: 'length', data: rest };
        showToast('Regla copiada (Alt+V para pegar en otro corte)');
        return;
      }
    }
    if (lastOrder?.kind === 'r') {
      const m = rois.find((x) => x.id === lastOrder.id);
      if (m) {
        const { id: _id, slice: _sl, ...rest } = m;
        copiedMeasureRef.current = { kind: 'roi', data: rest };
        showToast('ROI copiado (Alt+V para pegar en otro corte)');
        return;
      }
    }
    if (lengths.length > 0) {
      const { id: _id, slice: _sl, ...rest } = lengths[lengths.length - 1];
      copiedMeasureRef.current = { kind: 'length', data: rest };
      showToast('Última regla copiada');
    } else if (rois.length > 0) {
      const { id: _id, slice: _sl, ...rest } = rois[rois.length - 1];
      copiedMeasureRef.current = { kind: 'roi', data: rest };
      showToast('Último ROI copiado');
    } else {
      showToast('No hay reglas ni ROIs para copiar');
    }
  }, [lengths, rois, showToast]);

  const handlePasteMeasurementOnActiveSlice = useCallback(() => {
    const item = copiedMeasureRef.current;
    if (!item || activeView === 'volume') return;
    const plane = activeView as Plane2D;
    const dims = getPlaneDims(volume, plane);
    const slice = pos[dims.axis];
    const id = seqRef.current++;
    if (item.kind === 'length') {
      setLengths((prev) => [...prev, { ...item.data, id, view: plane, slice }]);
      annotationOrderRef.current.push({ kind: 'l', id });
      showToast(`Regla pegada en ${plane} #${slice + 1}`);
    } else {
      setRois((prev) => [...prev, { ...item.data, id, view: plane, slice }]);
      annotationOrderRef.current.push({ kind: 'r', id });
      showToast(`ROI pegado en ${plane} #${slice + 1}`);
    }
  }, [activeView, volume, pos, showToast]);

  const handleSelectSeriesByUid = useCallback(
    (uid: string) => {
      const s = loadedSeries.find((item) => item.seriesUid === uid);
      if (!s) return;
      setActiveSeriesUid(s.seriesUid);
      applyVolume(s.volume, s.seriesUid);
      setLoadMessage(`Serie activa: ${s.seriesDesc} · ${s.sliceCount} cortes (${s.cols}×${s.rows})`);
    },
    [loadedSeries, applyVolume]
  );

  const handleSelectCompareUid = useCallback((uid: string) => {
    setCompareSeriesUid(uid);
    setLayout('compare');
  }, []);

  // Cine loop timer
  useEffect(() => {
    if (!cinePlaying) return;
    if (activeView === 'volume') {
      setSettings3D((prev) => ({ ...prev, autoSpin: true }));
      return () => setSettings3D((prev) => ({ ...prev, autoSpin: false }));
    }
    const plane = activeView as Plane2D;
    const dims = getPlaneDims(volume, plane);
    const intervalMs = Math.max(25, Math.round(1000 / cineFps));
    const timer = window.setInterval(() => {
      setPos((prev) => ({
        ...prev,
        [dims.axis]: (prev[dims.axis] + 1) % (dims.maxSlice + 1)
      }));
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [cinePlaying, cineFps, activeView, volume]);

  const handleAutoWindow = useCallback(() => {
    const range = Math.max(10, volume.huMax - volume.huMin);
    setWW(Math.min(windowBoundsRef.current.wwMax, Math.round(range)));
    setWL(Math.round((volume.huMax + volume.huMin) / 2));
  }, [volume.huMax, volume.huMin]);

  const handleClearAllAnnotations = useCallback(() => {
    annotationOrderRef.current = [];
    setLengths([]);
    setAngles([]);
    setCobbAngles([]);
    setRecistMeasures([]);
    setRois([]);
    setProbes([]);
    setTextAnnotations([]);
    setShutterBoxes([]);
  }, []);

  const handleDeleteLastAnnotation = useCallback(() => {
    const last = annotationOrderRef.current.pop();
    if (!last) return;
    if (last.kind === 'l') setLengths((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 'a') setAngles((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 'cobb') setCobbAngles((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 'recist') setRecistMeasures((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 'shutter') setShutterBoxes((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 'r') setRois((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 't') setTextAnnotations((prev) => prev.filter((x) => x.id !== last.id));
    else setProbes((prev) => prev.filter((x) => x.id !== last.id));
  }, []);

  const handleTransformActive2D = useCallback(
    (updater: (t: Viewport2DTransformState) => Viewport2DTransformState) => {
      const plane: Plane2D = activeView === 'volume' ? 'axial' : activeView;
      setTransforms((prev) => ({ ...prev, [plane]: updater(prev[plane]) }));
    },
    [activeView]
  );

  const handleToggleFullscreen = useCallback(async () => {
    const res = await toggleTargetFullscreen(null);
    if (res === 'failed') {
      showToast('Pantalla completa no disponible en este entorno');
    } else if (res === 'tauri') {
      setIsFullscreenActive((v) => !v);
    }
  }, [showToast]);

  const handleExitApp = useCallback(async () => {
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      try {
        const mod = await import('@tauri-apps/api/window');
        await mod.getCurrentWindow().close();
        return;
      } catch {
        showToast('Usa Alt+F4 o el botón cerrar de la ventana');
        return;
      }
    }
    showToast('Cierra esta pestaña para salir del visor web');
  }, [showToast]);

  const handleResetAll = useCallback(() => {
    setCinePlaying(false);
    setPos({
      x: Math.floor(volume.nx / 2),
      y: Math.floor(volume.ny / 2),
      z: Math.floor(volume.nz / 2)
    });
    setWW(volume.meta.defaultWW ?? 350);
    setWL(volume.meta.defaultWL ?? 50);
    setInvert(false);
    setColormap('gray');
    setProjMode('thin');
    setObliqueDeg(0);
    setObliqueTiltDeg(0);
    setTransforms({
      axial: { ...DEFAULT_TRANSFORM },
      coronal: { ...DEFAULT_TRANSFORM },
      sagital: { ...DEFAULT_TRANSFORM }
    });
    setClipBox(DEFAULT_CLIP_BOX);
    setCamera3D(DEFAULT_CAMERA);
    showToast('Vistas y parámetros restablecidos');
  }, [volume, showToast]);

  const captureActiveDataUrl = useCallback((): string | null => {
    return activeView === 'volume'
      ? (capture3DRef.current?.() ?? null)
      : (capture2DRefs.current[activeView]?.() ?? null);
  }, [activeView]);

  const handleCaptureActiveSnapshot = useCallback(
    (caption: string) => {
      const dataUrl = captureActiveDataUrl();
      if (!dataUrl) {
        showToast('No se pudo capturar la vista activa');
        return;
      }
      const snap: CapturedSnapshot = {
        id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        view: activeView,
        caption: caption.trim() || `Vista ${activeView}`,
        dataUrl,
        createdAt: new Date().toISOString()
      };
      setSnapshots((prev) => [...prev, snap]);
      showToast(`Captura añadida (${activeView})`);
    },
    [activeView, captureActiveDataUrl, showToast]
  );

  const handleRemoveSnapshot = useCallback((id: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleDownloadActivePng = useCallback(() => {
    const dataUrl = captureActiveDataUrl();
    if (!dataUrl) {
      showToast('No se pudo capturar la vista activa');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `tomografia-${activeView}-${Date.now()}.png`;
    a.click();
    showToast(`Captura PNG (${activeView}) guardada`);
    recordAudit('EXPORT_PNG', `Vista ${activeView}`);
  }, [activeView, captureActiveDataUrl, showToast, recordAudit]);

  const displayMeta = useMemo(
    () => getDisplayMeta(volume.meta, anonymize),
    [volume.meta, anonymize]
  );

  const handleCopyReportSummary = useCallback(async () => {
    const lines = [
      `RESUMEN DE ESTUDIO · ${displayMeta.patient}`,
      `Estudio: ${displayMeta.study} · Serie: ${displayMeta.series}`,
      `Modalidad: ${displayMeta.modality} · Matriz: ${volume.nx}×${volume.ny}×${volume.nz}`,
      `Vóxel: ${volume.spx.toFixed(2)}×${volume.spy.toFixed(2)}×${volume.spz.toFixed(2)} mm`,
      `Ventana: WW ${Math.round(ww)} / WL ${Math.round(wl)} HU`,
      `Mediciones: ${lengths.length} longitudes, ${angles.length} ángulos, ${rois.length} ROI, ${probes.length} sondas, ${textAnnotations.length} notas`,
      ...(segments.length
        ? [
            `Estructuras aisladas (${segments.length}): ` +
              segments.map((s) => `${s.name} (${s.volumeMl.toFixed(1)} mL)`).join(', ')
          ]
        : [])
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      showToast('Resumen copiado al portapapeles');
    } catch {
      showToast('No se pudo acceder al portapapeles');
    }
  }, [
    displayMeta,
    volume.nx,
    volume.ny,
    volume.nz,
    volume.spx,
    volume.spy,
    volume.spz,
    ww,
    wl,
    lengths.length,
    angles.length,
    rois.length,
    probes.length,
    textAnnotations.length,
    segments,
    showToast
  ]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const mod = ev.ctrlKey || ev.metaKey;
      const keyLower = ev.key.toLowerCase();

      if (ev.key === 'F1') {
        ev.preventDefault();
        if (ev.shiftKey) {
          openHelpCatalog();
        } else {
          openOptions('shortcuts');
        }
        return;
      }
      if (ev.key === 'F11') {
        ev.preventDefault();
        void handleToggleFullscreen();
        return;
      }

      if (locked) return;

      if (matchesShortcut(ev, shortcuts.commandPalette)) {
        ev.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (matchesShortcut(ev, shortcuts.lockSession) && hasStudy) {
        ev.preventDefault();
        handleLockSession('manual');
        return;
      }
      if (matchesShortcut(ev, shortcuts.openLibrary)) {
        ev.preventDefault();
        setLibraryModalOpen(true);
        return;
      }

      if (ev.key === 'Escape') {
        if (commandPaletteOpen) setCommandPaletteOpen(false);
        else if (helpCatalogOpen) setHelpCatalogOpen(false);
        else if (securityHubOpen) setSecurityHubOpen(false);
        else if (libraryModalOpen) setLibraryModalOpen(false);
        else if (weasisModalOpen) setWeasisModalOpen(false);
        else if (advanced3DModalOpen) setAdvanced3DModalOpen(false);
        else if (aiQuantModalOpen) setAiQuantModalOpen(false);
        else if (onboardingOpen) setOnboardingOpen(false);
        else if (optionsModalOpen) setOptionsModalOpen(false);
        else if (tagsModalOpen) setTagsModalOpen(false);
        else if (exportModalOpen) setExportModalOpen(false);
        else if (dicomWebModalOpen) setDicomWebModalOpen(false);
        else if (specialToolsOpen) setSpecialToolsOpen(false);
        else if (tool3D !== 'orbit') setTool3D('orbit');
        else setLayout(enabled3DRef.current ? 'quad' : 'mprStrip');
        return;
      }

      if (ev.altKey && !mod && !isEditing && hasStudy) {
        if (keyLower === 'c') {
          ev.preventDefault();
          handleCopyLastMeasurement();
          return;
        }
        if (keyLower === 'v') {
          ev.preventDefault();
          handlePasteMeasurementOnActiveSlice();
          return;
        }
      }

      if (mod) {
        if (keyLower === 'o') {
          ev.preventDefault();
          if (ev.shiftKey) folderInputRef.current?.click();
          else fileInputRef.current?.click();
          return;
        }
        if (keyLower === 'i' && !ev.shiftKey) {
          ev.preventDefault();
          setTagsModalOpen(true);
          return;
        }
        if (keyLower === 's' && !ev.shiftKey) {
          ev.preventDefault();
          handleDownloadActivePng();
          return;
        }
        if (keyLower === 'e' && !ev.shiftKey) {
          ev.preventDefault();
          setExportModalOpen(true);
          return;
        }
        if (ev.key === ',') {
          ev.preventDefault();
          openOptions('preferences');
          return;
        }
        if (keyLower === 'b' && !ev.shiftKey) {
          ev.preventDefault();
          handleToggleLeftPanel();
          return;
        }
        if (keyLower === 'j' && !ev.shiftKey) {
          ev.preventDefault();
          handleToggleRightPanel();
          return;
        }
        if (ev.key === '3') {
          ev.preventDefault();
          if (enabled3DRef.current) handleDisable3D();
          else handleEnable3D('quad');
          return;
        }
        if (keyLower === 'z' && !isEditing) {
          ev.preventDefault();
          if (ev.shiftKey) handleDeleteLastAnnotation();
          else handleUndoSculpt();
          return;
        }
        if (keyLower === 'c' && ev.shiftKey && !isEditing) {
          ev.preventDefault();
          void handleCopyReportSummary();
          return;
        }
        return;
      }

      if (
        isEditing ||
        ev.altKey ||
        commandPaletteOpen ||
        securityHubOpen ||
        libraryModalOpen ||
        weasisModalOpen ||
        advanced3DModalOpen ||
        aiQuantModalOpen ||
        onboardingOpen ||
        optionsModalOpen ||
        tagsModalOpen ||
        exportModalOpen ||
        dicomWebModalOpen
      )
        return;

      if (ev.key === ' ') {
        ev.preventDefault();
        setCinePlaying((p) => !p);
        return;
      }

      if (keyLower === 'f') {
        handleToggleFocusMode();
        return;
      }
      if (ev.key === '1') {
        setLayout('mprStrip');
        return;
      }
      if (ev.key === '2') {
        handleEnable3D('quad');
        return;
      }
      if (ev.key === '3') {
        handleEnable3D('threePlusOne');
        return;
      }
      if (ev.key === '4') {
        handleEnable3D('volume');
        return;
      }

      // Single-key tool & view accelerators
      if (keyLower === 'q') setTool('explore');
      else if (keyLower === 'w') setTool('window');
      else if (keyLower === 'm') setTool('measure');
      else if (keyLower === 'g') setTool('angle');
      else if (keyLower === 'o') {
        setRoiShape('ellipse');
        setTool('roi');
      } else if (keyLower === 'u') {
        setRoiShape('rect');
        setTool('roi');
      } else if (keyLower === 'p') setTool('probe');
      else if (keyLower === 's') setTool('segment');
      else if (keyLower === 'd') setTool('pan');
      else if (keyLower === 'z') setTool('zoom');
      else if (keyLower === 'a') handleAutoWindow();
      else if (keyLower === 'i') setInvert((v) => !v);
      else if (keyLower === 'l') setShowCrosshairs((v) => !v);
      else if (keyLower === 'h') handleTransformActive2D((t) => ({ ...t, flipH: !t.flipH }));
      else if (keyLower === 'v') handleTransformActive2D((t) => ({ ...t, flipV: !t.flipV }));
      else if (keyLower === 't') {
        handleTransformActive2D((t) => ({ ...t, rot90: (t.rot90 + 1) % 4 }));
      } else if (keyLower === 'r') handleResetAll();
      else if (activeView !== 'volume') {
        const dims = getPlaneDims(volume, activeView);
        const step = ev.shiftKey ? 5 : 1;
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') {
          ev.preventDefault();
          setPos((prev) => ({
            ...prev,
            [dims.axis]: Math.min(dims.maxSlice, prev[dims.axis] + step)
          }));
        } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') {
          ev.preventDefault();
          setPos((prev) => ({
            ...prev,
            [dims.axis]: Math.max(0, prev[dims.axis] - step)
          }));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    volume,
    hasStudy,
    locked,
    shortcuts,
    commandPaletteOpen,
    securityHubOpen,
    libraryModalOpen,
    advanced3DModalOpen,
    aiQuantModalOpen,
    onboardingOpen,
    weasisModalOpen,
    specialToolsOpen,
    tagsModalOpen,
    exportModalOpen,
    dicomWebModalOpen,
    optionsModalOpen,
    tool3D,
    openOptions,
    handleLockSession,
    handleCopyLastMeasurement,
    handlePasteMeasurementOnActiveSlice,
    handleToggleFullscreen,
    handleDownloadActivePng,
    handleToggleLeftPanel,
    handleToggleRightPanel,
    handleToggleFocusMode,
    handleEnable3D,
    handleDisable3D,
    handleUndoSculpt,
    handleDeleteLastAnnotation,
    handleCopyReportSummary,
    handleAutoWindow,
    handleTransformActive2D,
    handleResetAll
  ]);

  const totalAnnotations =
    lengths.length +
    angles.length +
    cobbAngles.length +
    recistMeasures.length +
    rois.length +
    probes.length +
    textAnnotations.length +
    shutterBoxes.length;

  const effectiveClipBox = useMemo(
    () => computeMprCrosshairClipBox(clipBox, mprCutMode, mprCutFlip, pos, volume),
    [clipBox, mprCutMode, mprCutFlip, pos, volume]
  );

  const isSingleView =
    layout === 'axial' || layout === 'coronal' || layout === 'sagital' || layout === 'volume';

  const gridClassName = useMemo(() => {
    if (layout === 'quad') return 'grid grid-cols-1 md:grid-cols-2 md:grid-rows-2 gap-1.5';
    if (layout === 'threePlusOne') {
      return 'grid grid-cols-1 lg:grid-cols-[360px_1fr] lg:grid-rows-3 gap-1.5';
    }
    if (layout === 'mprStrip') return 'grid grid-cols-1 md:grid-cols-3 md:grid-rows-1 gap-1.5';
    return 'grid grid-cols-1 grid-rows-1 gap-1.5';
  }, [layout]);

  const shouldRenderView = (v: ViewName) => {
    if (layout === 'compare' || layout === 'fusion') return false;
    if (v === 'volume' && !enabled3D) return false;
    if (layout === 'quad' || layout === 'threePlusOne') return true;
    if (layout === 'mprStrip') return v !== 'volume';
    return layout === v;
  };

  const toolButtons: Array<{ id: ToolMode; label: string; icon: React.ReactNode; hint: string }> = [
    { id: 'explore', label: 'Explorar', icon: <Crosshair className="w-4 h-4" />, hint: 'Mover cursor MPR sincronizado (Q)' },
    { id: 'window', label: 'Ventana', icon: <Contrast className="w-4 h-4" />, hint: 'Arrastra ↔ WW / ↕ WL (W)' },
    { id: 'measure', label: 'Regla', icon: <Ruler className="w-4 h-4" />, hint: 'Distancia en mm · 2 clics (M)' },
    { id: 'angle', label: 'Ángulo', icon: <Triangle className="w-4 h-4" />, hint: 'Ángulo de 3 puntos (°) (G)' },
    { id: 'roi', label: 'ROI', icon: <SquareDashed className="w-4 h-4" />, hint: 'Media ± DE HU, área, perímetro e histograma (O/U)' },
    { id: 'probe', label: 'Sonda HU', icon: <Activity className="w-4 h-4" />, hint: 'Fijar marcador HU puntual (P)' },
    { id: 'annotate', label: 'Anotar', icon: <MessageSquarePlus className="w-4 h-4" />, hint: 'Flecha, texto o marcador clínico' },
    { id: 'magnifier', label: 'Lupa', icon: <ZoomIn className="w-4 h-4" />, hint: 'Lupa circular interactiva (2×–4×, Shift+Rueda)' },
    { id: 'segment', label: 'Aislar', icon: <Pipette className="w-4 h-4" />, hint: 'Aislar órgano o vaso por clic (Region Growing 3D) (S)' },
    { id: 'brush', label: 'Pincel', icon: <Brush className="w-4 h-4" />, hint: 'Pintar máscara 2D manual' },
    { id: 'pan', label: 'Desplazar', icon: <Move className="w-4 h-4" />, hint: 'Mover imagen (D)' },
    { id: 'zoom', label: 'Zoom', icon: <Search className="w-4 h-4" />, hint: 'Arrastra ↕ o Ctrl+rueda (Z)' }
  ];

  const specialToolItems: Array<{
    id: ToolMode;
    label: string;
    short: string;
    icon: React.ReactNode;
    desc: string;
  }> = [
    {
      id: 'cobb',
      label: 'Ángulo de Cobb',
      short: 'Cobb',
      icon: <Compass className="w-4 h-4" />,
      desc: '4 clics: traza 2 rectas sobre platillos vertebrales para medir escoliosis/cifosis.'
    },
    {
      id: 'recist',
      label: 'RECIST 1.1',
      short: 'RECIST',
      icon: <Plus className="w-4 h-4" />,
      desc: '3 clics: eje largo de lesión + diámetro corto perpendicular automático.'
    },
    {
      id: 'calibrate',
      label: 'Calibrar escala',
      short: 'Calibrar',
      icon: <Scale className="w-4 h-4" />,
      desc: '2 clics sobre referencia conocida (mm) para recalibrar PixelSpacing.'
    },
    {
      id: 'shutter',
      label: 'Ocultar PHI',
      short: 'Ocultar PHI',
      icon: <ShieldOff className="w-4 h-4" />,
      desc: 'Arrastra rectángulo negro sobre texto quemado; se graba al exportar ZIP/DICOMDIR.'
    }
  ];
  const activeSpecialTool = specialToolItems.find((s) => s.id === tool) ?? null;

  const handle3DPreset = useCallback((presetId: TransferPreset3DId) => {
    const meta = TRANSFER_PRESETS_3D.find((p) => p.id === presetId);
    setSettings3D((prev) => ({
      ...prev,
      renderMode:
        prev.renderMode === 'mip' ||
        prev.renderMode === 'minip' ||
        prev.renderMode === 'avg' ||
        prev.renderMode === 'drr'
          ? 'vr'
          : prev.renderMode,
      preset: presetId,
      thresholdHU: meta ? meta.defaultThreshold : prev.thresholdHU
    }));
  }, []);

  const undoSculptCount = segMaskRef.current?.undoStack.length ?? 0;
  const hasSculptCuts = (segMaskRef.current?.erasedCount ?? 0) > 0;
  const activeTransform = activeView === 'volume' ? transforms.axial : transforms[activeView];

  const desktopMenus = useMemo<TopMenuGroup[]>(
    () => [
      {
        id: 'file',
        label: 'Archivo',
        items: [
          {
            type: 'item',
            id: 'open-files',
            label: 'Abrir archivos DICOM / ZIP…',
            shortcut: 'Ctrl+O',
            onSelect: () => fileInputRef.current?.click()
          },
          {
            type: 'item',
            id: 'open-folder',
            label: 'Abrir carpeta DICOM / DICOMDIR…',
            shortcut: 'Ctrl+Shift+O',
            onSelect: () => folderInputRef.current?.click()
          },
          {
            type: 'item',
            id: 'open-new-window-files',
            label: 'Abrir estudio en nueva ventana (archivos)…',
            onSelect: () => newWindowFileInputRef.current?.click()
          },
          {
            type: 'item',
            id: 'open-new-window-folder',
            label: 'Abrir estudio en nueva ventana (carpeta)…',
            onSelect: () => newWindowFolderInputRef.current?.click()
          },
          {
            type: 'item',
            id: 'import-companions',
            label: 'Importar DICOM SEG / SR / RTSTRUCT / GSPS / KOS…',
            onSelect: () => openWeasisTools('companions')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'open-library',
            label: 'Biblioteca local de estudios…',
            shortcut: shortcuts.openLibrary,
            onSelect: () => setLibraryModalOpen(true)
          },
          {
            type: 'item',
            id: 'save-library',
            label: 'Guardar estudio actual en biblioteca',
            disabled: !hasStudy,
            onSelect: () => void handleSaveCurrentToLibrary()
          },
          {
            type: 'item',
            id: 'open-pacs-file',
            label: 'Conectar PACS / DICOMweb / Worklist…',
            onSelect: () => setDicomWebModalOpen(true)
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'dicom-tags',
            label: 'Metadatos DICOM…',
            shortcut: 'Ctrl+I',
            disabled: !hasStudy,
            onSelect: () => setTagsModalOpen(true)
          },
          {
            type: 'item',
            id: 'save-png',
            label: 'Guardar PNG de vista activa',
            shortcut: 'Ctrl+S',
            disabled: !hasStudy,
            onSelect: handleDownloadActivePng
          },
          {
            type: 'item',
            id: 'export-report',
            label: 'Exportar informe, DICOM SEG/SR/RTSTRUCT y vídeo…',
            shortcut: 'Ctrl+E',
            disabled: !hasStudy,
            onSelect: () => setExportModalOpen(true)
          },
          {
            type: 'item',
            id: 'export-zip-dicomdir',
            label: 'Exportar estudio completo (.zip + DICOMDIR)…',
            disabled: !hasStudy,
            onSelect: () => openWeasisTools('zip')
          },
          {
            type: 'item',
            id: 'dicomizer-menu',
            label: 'Dicomizer (PNG/JPEG/PDF → DICOM) y XML…',
            onSelect: () => openWeasisTools('dicomizer')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'lock-session',
            label: 'Bloquear sesión (ocultar PHI)',
            shortcut: shortcuts.lockSession,
            disabled: !hasStudy,
            onSelect: () => handleLockSession('manual')
          },
          {
            type: 'item',
            id: 'logout-clear',
            label: 'Cerrar estudio y limpiar memoria',
            disabled: !hasStudy,
            onSelect: handleCloseSessionAndClear
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'file-options',
            label: 'Opciones y preferencias…',
            shortcut: 'Ctrl+,',
            onSelect: () => openOptions('preferences')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'exit',
            label: 'Salir',
            shortcut: 'Alt+F4',
            onSelect: () => void handleExitApp()
          }
        ]
      },
      {
        id: 'edit',
        label: 'Edición',
        items: [
          {
            type: 'item',
            id: 'undo-sculpt',
            label: 'Deshacer recorte 3D',
            shortcut: 'Ctrl+Z',
            disabled: undoSculptCount === 0,
            onSelect: handleUndoSculpt
          },
          {
            type: 'item',
            id: 'restore-sculpt',
            label: 'Restaurar todos los recortes 3D',
            disabled: !hasSculptCuts,
            onSelect: handleRestoreSculpt
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'del-last-ann',
            label: 'Eliminar última medición',
            shortcut: 'Ctrl+Shift+Z',
            disabled: totalAnnotations === 0,
            onSelect: handleDeleteLastAnnotation
          },
          {
            type: 'item',
            id: 'clear-ann',
            label: 'Limpiar todas las mediciones',
            disabled: totalAnnotations === 0,
            danger: totalAnnotations > 0,
            onSelect: handleClearAllAnnotations
          },
          {
            type: 'item',
            id: 'clear-segs',
            label: 'Limpiar estructuras aisladas',
            disabled: segments.length === 0,
            danger: segments.length > 0,
            onSelect: handleClearAllSegs
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'copy-last-measure',
            label: 'Copiar última regla / ROI',
            shortcut: 'Alt+C',
            disabled: !hasStudy || (lengths.length === 0 && rois.length === 0),
            onSelect: handleCopyLastMeasurement
          },
          {
            type: 'item',
            id: 'paste-last-measure',
            label: 'Pegar medición en corte activo',
            shortcut: 'Alt+V',
            disabled: !hasStudy || activeView === 'volume',
            onSelect: handlePasteMeasurementOnActiveSlice
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'copy-summary',
            label: 'Copiar resumen del estudio',
            shortcut: 'Ctrl+Shift+C',
            onSelect: () => void handleCopyReportSummary()
          }
        ]
      },
      {
        id: 'view',
        label: 'Ver',
        items: [
          {
            type: 'item',
            id: 'toggle-left',
            label: 'Panel izquierdo (Estudio y MPR)',
            shortcut: 'Ctrl+B',
            checked: showLeftPanel,
            onSelect: handleToggleLeftPanel
          },
          {
            type: 'item',
            id: 'toggle-right',
            label: 'Panel derecho (3D y Mediciones)',
            shortcut: 'Ctrl+J',
            checked: showRightPanel,
            onSelect: handleToggleRightPanel
          },
          {
            type: 'item',
            id: 'toggle-focus',
            label: 'Modo visor protagonista',
            shortcut: 'F',
            checked: isFocusMode,
            onSelect: handleToggleFocusMode
          },
          {
            type: 'item',
            id: 'toggle-toolbar',
            label: 'Barra de herramientas',
            checked: showToolbar,
            onSelect: handleToggleToolbar
          },
          { type: 'separator' },
          {
            type: 'submenu',
            id: 'layouts',
            label: 'Distribución de vistas',
            items: [
              {
                type: 'item',
                id: 'lay-mpr',
                label: '1×3 MPR (rápido)',
                shortcut: '1',
                radio: true,
                checked: layout === 'mprStrip',
                onSelect: () => setLayout('mprStrip')
              },
              {
                type: 'item',
                id: 'lay-quad',
                label: '2×2 + 3D',
                shortcut: '2',
                radio: true,
                checked: layout === 'quad',
                onSelect: () => handleEnable3D('quad')
              },
              {
                type: 'item',
                id: 'lay-31',
                label: '3+1 (3D grande)',
                shortcut: '3',
                radio: true,
                checked: layout === 'threePlusOne',
                onSelect: () => handleEnable3D('threePlusOne')
              },
              {
                type: 'item',
                id: 'lay-3d',
                label: 'Solo 3D',
                shortcut: '4',
                radio: true,
                checked: layout === 'volume',
                onSelect: () => handleEnable3D('volume')
              },
              { type: 'separator' },
              {
                type: 'item',
                id: 'lay-ax',
                label: 'Ampliar Axial',
                radio: true,
                checked: layout === 'axial',
                onSelect: () => {
                  setLayout('axial');
                  setActiveView('axial');
                }
              },
              {
                type: 'item',
                id: 'lay-co',
                label: 'Ampliar Coronal',
                radio: true,
                checked: layout === 'coronal',
                onSelect: () => {
                  setLayout('coronal');
                  setActiveView('coronal');
                }
              },
              {
                type: 'item',
                id: 'lay-sa',
                label: 'Ampliar Sagital',
                radio: true,
                checked: layout === 'sagital',
                onSelect: () => {
                  setLayout('sagital');
                  setActiveView('sagital');
                }
              },
              { type: 'separator' },
              {
                type: 'item',
                id: 'lay-fusion',
                label: 'Fusión / Registro rígido 3D',
                radio: true,
                disabled: !hasStudy,
                checked: layout === 'fusion',
                onSelect: () => setLayout('fusion')
              }
            ]
          },
          {
            type: 'item',
            id: 'cmd-palette',
            label: 'Paleta de comandos…',
            shortcut: shortcuts.commandPalette,
            onSelect: () => setCommandPaletteOpen(true)
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'toggle-cross',
            label: 'Líneas de referencia MPR',
            shortcut: 'L',
            checked: showCrosshairs,
            onSelect: () => setShowCrosshairs((v) => !v)
          },
          {
            type: 'item',
            id: 'toggle-overlays',
            label: 'Anotaciones de esquina 2D',
            checked: prefs.showViewportOverlays,
            onSelect: () => updatePrefs({ showViewportOverlays: !prefs.showViewportOverlays })
          },
          {
            type: 'item',
            id: 'toggle-seg2d',
            label: 'Contornos de segmentación 2D',
            checked: showSegOverlay2D,
            onSelect: () => setShowSegOverlay2D((v) => !v)
          },
          {
            type: 'item',
            id: 'toggle-cine',
            label: cinePlaying ? 'Pausar Cine' : 'Reproducir Cine',
            shortcut: 'Espacio',
            checked: cinePlaying,
            onSelect: () => setCinePlaying((p) => !p)
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'fullscreen',
            label: 'Pantalla completa',
            shortcut: 'F11',
            checked: isFullscreen,
            onSelect: () => void handleToggleFullscreen()
          },
          {
            type: 'item',
            id: 'reset-all',
            label: 'Restablecer todas las vistas',
            shortcut: 'R',
            onSelect: handleResetAll
          }
        ]
      },
      {
        id: 'image',
        label: 'Imagen',
        items: [
          {
            type: 'submenu',
            id: 'window-presets',
            label: 'Ventana HU preestablecida',
            items: allWindowPresets.map((p) => ({
              type: 'item',
              id: `win-${p.id}`,
              label: `${p.label} (${p.ww}/${p.wl})`,
              radio: true,
              checked: Math.round(ww) === p.ww && Math.round(wl) === p.wl,
              onSelect: () => {
                setWW(p.ww);
                setWL(p.wl);
              }
            }))
          },
          {
            type: 'item',
            id: 'auto-window',
            label: 'Ventana automática (Auto HU)',
            shortcut: 'A',
            onSelect: handleAutoWindow
          },
          {
            type: 'item',
            id: 'invert-gray',
            label: 'Invertir escala de grises',
            shortcut: 'I',
            checked: invert,
            onSelect: () => setInvert((v) => !v)
          },
          { type: 'separator' },
          {
            type: 'submenu',
            id: 'mpr-proj',
            label: 'Proyección MPR (Slab)',
            items: (
              [
                { id: 'thin', label: 'Corte fino' },
                { id: 'mip', label: 'MIP (Máxima intensidad)' },
                { id: 'minip', label: 'MinIP (Mínima intensidad)' },
                { id: 'avg', label: 'Promedio (Avg)' }
              ] as Array<{ id: MprProjectionMode; label: string }>
            ).map((m) => ({
              type: 'item',
              id: `proj-${m.id}`,
              label: m.label,
              radio: true,
              checked: projMode === m.id,
              onSelect: () => setProjMode(m.id)
            }))
          },
          {
            type: 'submenu',
            id: 'lut-2d',
            label: 'Mapa de color 2D (LUT)',
            items: COLORMAP_OPTIONS.map((c) => ({
              type: 'item',
              id: `lut-${c.id}`,
              label: c.label,
              radio: true,
              checked: colormap === c.id,
              onSelect: () => setColormap(c.id)
            }))
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'flip-h',
            label: 'Voltear vista activa horizontalmente',
            shortcut: 'H',
            checked: activeTransform.flipH,
            onSelect: () => handleTransformActive2D((t) => ({ ...t, flipH: !t.flipH }))
          },
          {
            type: 'item',
            id: 'flip-v',
            label: 'Voltear vista activa verticalmente',
            shortcut: 'V',
            checked: activeTransform.flipV,
            onSelect: () => handleTransformActive2D((t) => ({ ...t, flipV: !t.flipV }))
          },
          {
            type: 'item',
            id: 'rot-90',
            label: 'Rotar vista activa 90°',
            shortcut: 'T',
            onSelect: () => handleTransformActive2D((t) => ({ ...t, rot90: (t.rot90 + 1) % 4 }))
          },
          {
            type: 'item',
            id: 'reset-oblique',
            label: 'Restablecer inclinación oblicua (0° / 0°)',
            disabled: obliqueDeg === 0 && obliqueTiltDeg === 0,
            onSelect: () => {
              setObliqueDeg(0);
              setObliqueTiltDeg(0);
            }
          },
          {
            type: 'item',
            id: 'toggle-interp',
            label: 'Interpolación bilineal / trilineal',
            checked: interpolation === 'linear',
            onSelect: () => setInterpolation((m) => (m === 'linear' ? 'nearest' : 'linear'))
          }
        ]
      },
      {
        id: 'tools',
        label: 'Herramientas',
        items: [
          {
            type: 'item',
            id: 'tool-explore',
            label: 'Explorar / Cursor MPR',
            shortcut: 'Q',
            radio: true,
            checked: tool === 'explore',
            onSelect: () => setTool('explore')
          },
          {
            type: 'item',
            id: 'tool-window',
            label: 'Ventana (WW / WL)',
            shortcut: 'W',
            radio: true,
            checked: tool === 'window',
            onSelect: () => setTool('window')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'tool-measure',
            label: 'Regla (distancia mm)',
            shortcut: 'M',
            radio: true,
            checked: tool === 'measure',
            onSelect: () => setTool('measure')
          },
          {
            type: 'item',
            id: 'tool-angle',
            label: 'Ángulo (3 puntos)',
            shortcut: 'G',
            radio: true,
            checked: tool === 'angle',
            onSelect: () => setTool('angle')
          },
          {
            type: 'item',
            id: 'tool-cobb',
            label: 'Ángulo de Cobb (4 puntos / 2 líneas)',
            radio: true,
            checked: tool === 'cobb',
            onSelect: () => setTool('cobb')
          },
          {
            type: 'item',
            id: 'tool-recist',
            label: 'RECIST bidimensional perpendicular',
            radio: true,
            checked: tool === 'recist',
            onSelect: () => setTool('recist')
          },
          {
            type: 'item',
            id: 'tool-magnifier',
            label: 'Lupa circular interactiva',
            radio: true,
            checked: tool === 'magnifier',
            onSelect: () => setTool('magnifier')
          },
          {
            type: 'item',
            id: 'tool-shutter',
            label: 'Ocultar texto quemado (Shutter PHI)',
            radio: true,
            checked: tool === 'shutter',
            onSelect: () => setTool('shutter')
          },
          {
            type: 'item',
            id: 'tool-calibrate',
            label: 'Calibración espacial manual (mm)',
            radio: true,
            checked: tool === 'calibrate',
            onSelect: () => setTool('calibrate')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'weasis-kos',
            label: 'Imágenes clave (DICOM KOS)…',
            disabled: !hasStudy,
            onSelect: () => openWeasisTools('kos')
          },
          {
            type: 'item',
            id: 'weasis-4d',
            label: 'Cine 4D / Multifase sincronizado…',
            disabled: loadedSeries.length < 2,
            onSelect: () => openWeasisTools('cine4d')
          },
          {
            type: 'item',
            id: 'weasis-petsuv',
            label: 'Calculadora PET SUV (SUVbw)…',
            disabled: !hasStudy,
            onSelect: () => openWeasisTools('petsuv')
          },
          {
            type: 'item',
            id: 'tool-roi-e',
            label: 'ROI Elíptica',
            shortcut: 'O',
            radio: true,
            checked: tool === 'roi' && roiShape === 'ellipse',
            onSelect: () => {
              setRoiShape('ellipse');
              setTool('roi');
            }
          },
          {
            type: 'item',
            id: 'tool-roi-r',
            label: 'ROI Rectangular',
            shortcut: 'U',
            radio: true,
            checked: tool === 'roi' && roiShape === 'rect',
            onSelect: () => {
              setRoiShape('rect');
              setTool('roi');
            }
          },
          {
            type: 'item',
            id: 'tool-roi-c',
            label: 'ROI Circular (mm)',
            radio: true,
            checked: tool === 'roi' && roiShape === 'circle',
            onSelect: () => {
              setRoiShape('circle');
              setTool('roi');
            }
          },
          {
            type: 'item',
            id: 'tool-roi-p',
            label: 'ROI Poligonal libre',
            radio: true,
            checked: tool === 'roi' && roiShape === 'polygon',
            onSelect: () => {
              setRoiShape('polygon');
              setTool('roi');
            }
          },
          {
            type: 'item',
            id: 'tool-probe',
            label: 'Sonda HU puntual',
            shortcut: 'P',
            radio: true,
            checked: tool === 'probe',
            onSelect: () => setTool('probe')
          },
          {
            type: 'submenu',
            id: 'tool-annotate-sub',
            label: 'Anotaciones clínicas',
            items: (
              [
                { id: 'arrow', label: 'Flecha con etiqueta' },
                { id: 'text', label: 'Nota de texto' },
                { id: 'marker', label: 'Marcador puntual' }
              ] as Array<{ id: AnnotationKind; label: string }>
            ).map((ak) => ({
              type: 'item',
              id: `ann-${ak.id}`,
              label: ak.label,
              radio: true,
              checked: tool === 'annotate' && annotationKind === ak.id,
              onSelect: () => {
                setAnnotationKind(ak.id);
                setTool('annotate');
              }
            }))
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'tool-segment',
            label: 'Aislar órgano / vaso (clic 3D)',
            shortcut: 'S',
            radio: true,
            checked: tool === 'segment',
            onSelect: () => setTool('segment')
          },
          {
            type: 'item',
            id: 'tool-brush',
            label: 'Pincel de máscara 2D',
            radio: true,
            checked: tool === 'brush',
            onSelect: () => setTool('brush')
          },
          {
            type: 'item',
            id: 'tool-eraser',
            label: 'Borrador de máscara 2D',
            radio: true,
            checked: tool === 'eraser',
            onSelect: () => setTool('eraser')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'tool-pan',
            label: 'Desplazar (Pan)',
            shortcut: 'D',
            radio: true,
            checked: tool === 'pan',
            onSelect: () => setTool('pan')
          },
          {
            type: 'item',
            id: 'tool-zoom',
            label: 'Zoom',
            shortcut: 'Z',
            radio: true,
            checked: tool === 'zoom',
            onSelect: () => setTool('zoom')
          }
        ]
      },
      {
        id: 'view3d',
        label: 'Vista 3D',
        items: [
          {
            type: 'item',
            id: 'toggle-3d',
            label: enabled3D ? 'Apagar motor 3D (liberar GPU)' : 'Activar motor 3D (WebGL2)',
            shortcut: 'Ctrl+3',
            checked: enabled3D,
            onSelect: () => (enabled3D ? handleDisable3D() : handleEnable3D('quad'))
          },
          { type: 'separator' },
          {
            type: 'submenu',
            id: 'mode-3d',
            label: 'Modo de reconstrucción',
            disabled: !enabled3D,
            items: (
              [
                { id: 'vr', label: 'Volumen VR sombreado' },
                { id: 'mip', label: 'MIP 3D' },
                { id: 'minip', label: 'MinIP 3D' },
                { id: 'avg', label: 'AvgIP 3D (Promedio)' },
                { id: 'drr', label: 'Rayos X (DRR)' },
                { id: 'surface', label: 'Iso-Superficie' }
              ] as Array<{ id: RenderMode3D; label: string }>
            ).map((m) => ({
              type: 'item',
              id: `m3d-${m.id}`,
              label: m.label,
              radio: true,
              checked: settings3D.renderMode === m.id,
              onSelect: () => setSettings3D((s) => ({ ...s, renderMode: m.id }))
            }))
          },
          {
            type: 'submenu',
            id: 'preset-3d',
            label: 'Tejidos (Función de transferencia)',
            disabled: !enabled3D,
            items: TRANSFER_PRESETS_3D.map((p) => ({
              type: 'item',
              id: `p3d-${p.id}`,
              label: p.label,
              radio: true,
              checked: settings3D.preset === p.id,
              onSelect: () => handle3DPreset(p.id)
            }))
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 't3d-orbit',
            label: 'Modo cámara: Orbitar',
            disabled: !enabled3D,
            radio: true,
            checked: tool3D === 'orbit',
            onSelect: () => setTool3D('orbit')
          },
          {
            type: 'item',
            id: 't3d-erase',
            label: 'Tijera 3D: Cortar dentro',
            disabled: !enabled3D,
            radio: true,
            checked: tool3D === 'eraseInside',
            onSelect: () => setTool3D('eraseInside')
          },
          {
            type: 'item',
            id: 't3d-keep',
            label: 'Tijera 3D: Dejar dentro',
            disabled: !enabled3D,
            radio: true,
            checked: tool3D === 'keepInside',
            onSelect: () => setTool3D('keepInside')
          },
          {
            type: 'item',
            id: 't3d-table',
            label: 'Quitar mesa del tomógrafo',
            disabled: !enabled3D,
            onSelect: handleRemoveTable
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'spin-3d',
            label: 'Rotación automática 360°',
            disabled: !enabled3D,
            checked: settings3D.autoSpin,
            onSelect: () => setSettings3D((s) => ({ ...s, autoSpin: !s.autoSpin }))
          },
          {
            type: 'item',
            id: 'planes-3d',
            label: 'Planos MPR en 3D',
            disabled: !enabled3D,
            checked: settings3D.showCrosshairs,
            onSelect: () => setSettings3D((s) => ({ ...s, showCrosshairs: !s.showCrosshairs }))
          },
          {
            type: 'item',
            id: 'clip-guide-3d',
            label: 'Mostrar guía de recorte (Clip Box)',
            disabled: !enabled3D,
            checked: settings3D.showClipBox,
            onSelect: () => setSettings3D((s) => ({ ...s, showClipBox: !s.showClipBox }))
          },
          {
            type: 'item',
            id: 'hd-3d',
            label: 'Raycasting HD',
            disabled: !enabled3D,
            checked: settings3D.highQuality,
            onSelect: () => setSettings3D((s) => ({ ...s, highQuality: !s.highQuality }))
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'reset-cam-3d',
            label: 'Restablecer cámara 3D',
            disabled: !enabled3D,
            onSelect: handleResetCamera3D
          },
          {
            type: 'item',
            id: 'reset-clip-3d',
            label: 'Restablecer recorte (Clip Box)',
            disabled: !enabled3D,
            onSelect: () => setClipBox(DEFAULT_CLIP_BOX)
          }
        ]
      },
      {
        id: 'clinic',
        label: 'Clínica',
        items: [
          {
            type: 'item',
            id: 'clinic-compare',
            label: 'Comparación de estudios (previo vs actual)',
            checked: layout === 'compare',
            onSelect: () =>
              setLayout((cur) => (cur === 'compare' ? (enabled3D ? 'quad' : 'mprStrip') : 'compare'))
          },
          {
            type: 'item',
            id: 'clinic-fusion',
            label: 'Fusión y registro rígido 3D (CT/MR/PET)…',
            checked: layout === 'fusion',
            disabled: !hasStudy,
            onSelect: () =>
              setLayout((cur) => (cur === 'fusion' ? (enabled3D ? 'quad' : 'mprStrip') : 'fusion'))
          },
          {
            type: 'item',
            id: 'clinic-add-prior',
            label: 'Añadir estudio previo para comparar…',
            onSelect: () => compareFileInputRef.current?.click()
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'clinic-adv3d',
            label: 'Herramientas 3D avanzadas (CPR, hueso angio, OBJ)…',
            disabled: !hasStudy,
            onSelect: () => setAdvanced3DModalOpen(true)
          },
          {
            type: 'item',
            id: 'clinic-ai-quant',
            label: 'Cuantificación e IA determinista (Agatston / Radiómica)…',
            disabled: !hasStudy,
            onSelect: () => setAiQuantModalOpen(true)
          },
          {
            type: 'item',
            id: 'clinic-report',
            label: 'Informe estructurado PDF / DICOM SEG·SR·RTSTRUCT·GSPS…',
            shortcut: 'Ctrl+E',
            disabled: !hasStudy,
            onSelect: () => setExportModalOpen(true)
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'clinic-anon',
            label: 'Anonimizar datos del paciente (PHI)',
            checked: anonymize,
            onSelect: () => {
              setAnonymize((v) => {
                const next = !v;
                recordAudit('TOGGLE_PHI_ANON', next ? 'Activado' : 'Desactivado');
                return next;
              });
            }
          },
          {
            type: 'item',
            id: 'clinic-dicomweb',
            label: 'Conectar DICOMweb / PACS DIMSE / Worklist…',
            onSelect: () => setDicomWebModalOpen(true)
          },
          {
            type: 'item',
            id: 'clinic-modules',
            label: 'Módulos y auditoría local…',
            onSelect: () => openOptions('modules')
          }
        ]
      },
      {
        id: 'options',
        label: 'Opciones',
        items: [
          {
            type: 'item',
            id: 'opt-prefs',
            label: 'Preferencias y presets W/L…',
            shortcut: 'Ctrl+,',
            onSelect: () => openOptions('preferences')
          },
          {
            type: 'item',
            id: 'opt-ui',
            label: 'Interfaz y paneles…',
            onSelect: () => openOptions('interface')
          },
          {
            type: 'item',
            id: 'opt-perf',
            label: 'Rendimiento y motor 3D…',
            onSelect: () => openOptions('performance')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'opt-security',
            label: 'Seguridad, cifrado, roles e idioma (ES/EN)…',
            onSelect: () => openSecurityHub('security')
          },
          {
            type: 'item',
            id: 'opt-hanging',
            label: 'Hanging Protocols automáticos…',
            onSelect: () => openSecurityHub('hanging')
          },
          {
            type: 'item',
            id: 'opt-shortcuts-hub',
            label: 'Configurar atajos de teclado…',
            onSelect: () => openSecurityHub('shortcuts')
          },
          {
            type: 'item',
            id: 'opt-diag',
            label: 'Métricas de rendimiento y matriz de códecs…',
            onSelect: () => openSecurityHub('diagnostics')
          },
          {
            type: 'item',
            id: 'opt-modules',
            label: 'Módulos y auditoría local…',
            onSelect: () => openOptions('modules')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'opt-support',
            label: 'Autor, redes sociales y donaciones…',
            onSelect: () => openOptions('credits')
          }
        ]
      },
      {
        id: 'windows',
        label: 'Ventanas',
        items: [
          {
            type: 'item',
            id: 'win-new-files',
            label: 'Abrir estudio en nueva ventana (archivos)…',
            onSelect: () => newWindowFileInputRef.current?.click()
          },
          {
            type: 'item',
            id: 'win-new-folder',
            label: 'Abrir estudio en nueva ventana (carpeta)…',
            onSelect: () => newWindowFolderInputRef.current?.click()
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'win-mode-tabs',
            label: 'Pestaña activa completa (MPR + 3D)',
            radio: true,
            checked: windowMode === 'tabs',
            disabled: studyWindows.length === 0,
            onSelect: () => handleWindowModeChange('tabs')
          },
          {
            type: 'item',
            id: 'win-mode-1x2',
            label: 'Mosaico 1×2 (2 estudios lado a lado)',
            radio: true,
            checked: windowMode === 'tile-1x2',
            disabled: studyWindows.length === 0,
            onSelect: () => handleWindowModeChange('tile-1x2')
          },
          {
            type: 'item',
            id: 'win-mode-2x2',
            label: 'Cuadrícula 2×2 (hasta 4 estudios)',
            radio: true,
            checked: windowMode === 'tile-2x2',
            disabled: studyWindows.length === 0,
            onSelect: () => handleWindowModeChange('tile-2x2')
          },
          {
            type: 'item',
            id: 'win-mode-float',
            label: 'Subventanas flotantes arrastrables (MDI)',
            radio: true,
            checked: windowMode === 'floating',
            disabled: studyWindows.length === 0,
            onSelect: () => handleWindowModeChange('floating')
          },
          {
            type: 'item',
            id: 'win-cascade',
            label: 'Ordenar ventanas en cascada',
            disabled: windowMode !== 'floating' || studyWindows.length < 2,
            onSelect: handleCascadeFloating
          },
          {
            type: 'item',
            id: 'win-detach-view',
            label: `Sacar vista ${activeView === 'volume' ? '3D' : activeView} a ventana independiente`,
            disabled: !hasStudy,
            onSelect: () => {
              void handleDetachView(activeView);
            }
          },
          {
            type: 'item',
            id: 'win-detach-view-fs',
            label: `Sacar vista ${activeView === 'volume' ? '3D' : activeView} en pantalla completa`,
            disabled: !hasStudy,
            onSelect: () => {
              void handleDetachView(activeView, true);
            }
          },
          {
            type: 'item',
            id: 'win-detach-study',
            label: 'Sacar estudio actual a ventana independiente',
            disabled: !activeWindowId,
            onSelect: () => {
              if (activeWindowId) void handleDetachStudyWindow(activeWindowId);
            }
          },
          {
            type: 'item',
            id: 'win-stage-fullscreen',
            label: 'Área de trabajo en pantalla completa',
            disabled: !hasStudy,
            onSelect: () => {
              void handleToggleElementFullscreen(mainStageRef.current);
            }
          },
          ...(detachedWindows.length > 0
            ? [
                { type: 'separator' as const },
                ...detachedWindows.map((dw, idx) => ({
                  type: 'item' as const,
                  id: `win-focus-det-${dw.channelId}`,
                  label: `Enfocar externa #${idx + 1}: ${dw.title}`,
                  onSelect: () => {
                    void handleFocusDetachedWindow(dw.channelId);
                  }
                })),
                {
                  type: 'item' as const,
                  id: 'win-close-all-detached',
                  label: `Cerrar todas las ventanas externas (${detachedWindows.length})`,
                  onSelect: () => {
                    void handleCloseAllDetachedWindows();
                  }
                }
              ]
            : []),
          { type: 'separator' },
          {
            type: 'item',
            id: 'win-sync-scroll',
            label: 'Sincronizar scroll entre estudios abiertos',
            checked: syncMultiScroll,
            disabled: studyWindows.length < 2,
            onSelect: () => setSyncMultiScroll((v) => !v)
          },
          {
            type: 'item',
            id: 'win-close-active',
            label: 'Cerrar ventana de estudio actual',
            disabled: !activeWindowId,
            onSelect: () => {
              if (activeWindowId) handleCloseStudyWindow(activeWindowId);
            }
          }
        ]
      },
      {
        id: 'help',
        label: 'Ayuda',
        items: [
          {
            type: 'item',
            id: 'help-full-catalog',
            label: 'Guía completa de funciones (¿Para qué sirve cada una?)…',
            shortcut: 'Shift+F1',
            onSelect: () => openHelpCatalog()
          },
          {
            type: 'item',
            id: 'help-search-fn',
            label: 'Buscar una función específica…',
            shortcut: shortcuts.commandPalette,
            onSelect: () => setCommandPaletteOpen(true)
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'help-onboarding',
            label: 'Asistente de inicio rápido…',
            onSelect: () => setOnboardingOpen(true)
          },
          {
            type: 'item',
            id: 'help-keys',
            label: 'Atajos de teclado…',
            shortcut: 'F1',
            onSelect: () => openOptions('shortcuts')
          },
          {
            type: 'item',
            id: 'help-guide',
            label: 'Guía rápida de uso…',
            onSelect: () => openOptions('guide')
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'help-donate',
            label: 'Apoyar / Donar al autor…',
            onSelect: () => openOptions('credits')
          },
          {
            type: 'item',
            id: 'help-about',
            label: 'Acerca de y créditos (Reynel Busto)…',
            onSelect: () => openOptions('credits')
          }
        ]
      }
    ],
    [
      hasStudy,
      undoSculptCount,
      hasSculptCuts,
      totalAnnotations,
      segments.length,
      showLeftPanel,
      showRightPanel,
      isFocusMode,
      showToolbar,
      layout,
      showCrosshairs,
      prefs.showViewportOverlays,
      showSegOverlay2D,
      cinePlaying,
      isFullscreen,
      ww,
      wl,
      invert,
      projMode,
      colormap,
      activeTransform.flipH,
      activeTransform.flipV,
      obliqueDeg,
      obliqueTiltDeg,
      interpolation,
      allWindowPresets,
      anonymize,
      tool,
      roiShape,
      annotationKind,
      enabled3D,
      settings3D.renderMode,
      settings3D.preset,
      settings3D.autoSpin,
      settings3D.showCrosshairs,
      settings3D.showClipBox,
      settings3D.highQuality,
      tool3D,
      recordAudit,
      handleDownloadActivePng,
      openOptions,
      openHelpCatalog,
      handleExitApp,
      handleUndoSculpt,
      handleRestoreSculpt,
      handleDeleteLastAnnotation,
      handleClearAllAnnotations,
      handleClearAllSegs,
      handleCopyReportSummary,
      handleToggleLeftPanel,
      handleToggleRightPanel,
      handleToggleFocusMode,
      handleToggleToolbar,
      handleEnable3D,
      handleDisable3D,
      updatePrefs,
      handleToggleFullscreen,
      handleResetAll,
      handleAutoWindow,
      handleTransformActive2D,
      handle3DPreset,
      handleRemoveTable,
      handleResetCamera3D,
      shortcuts,
      lengths.length,
      rois.length,
      activeView,
      handleSaveCurrentToLibrary,
      handleLockSession,
      handleCloseSessionAndClear,
      handleCopyLastMeasurement,
      handlePasteMeasurementOnActiveSlice,
      openSecurityHub,
      openWeasisTools,
      windowMode,
      studyWindows.length,
      syncMultiScroll,
      activeWindowId,
      handleWindowModeChange,
      handleCascadeFloating,
      handleCloseStudyWindow,
      handleDetachView,
      handleDetachStudyWindow,
      handleToggleElementFullscreen,
      detachedWindows,
      handleFocusDetachedWindow,
      handleCloseAllDetachedWindows
    ]
  );

  const sidebarSizes = SIDEBAR_WIDTH_PX[prefs.sidebarWidth];
  const studyTitleBarLabel = hasStudy
    ? `${displayMeta.patient} · ${displayMeta.study} (${volume.nx}×${volume.ny}×${volume.nz})${anonymize ? ' · [PHI]' : ''}`
    : t(lang, 'app.noStudy');
  const secondarySeries = useMemo(
    () => loadedSeries.find((s) => s.seriesUid === compareSeriesUid) ?? null,
    [loadedSeries, compareSeriesUid]
  );
  const activeSeriesObj = useMemo(
    () => loadedSeries.find((s) => s.seriesUid === activeSeriesUid) ?? loadedSeries[0] ?? null,
    [loadedSeries, activeSeriesUid]
  );

  const featureActions = useMemo<Record<string, FeatureActionEntry>>(
    () => ({
      'open-files': { onRun: () => fileInputRef.current?.click() },
      'open-folder': { onRun: () => folderInputRef.current?.click() },
      'open-library': { onRun: () => setLibraryModalOpen(true) },
      'save-library': {
        disabled: !hasStudy,
        onRun: () => void handleSaveCurrentToLibrary()
      },
      'open-pacs': { onRun: () => setDicomWebModalOpen(true) },
      'import-companions-cmd': {
        disabled: !hasStudy,
        onRun: () => openWeasisTools('companions')
      },
      'dicomizer-cmd': { onRun: () => openWeasisTools('dicomizer') },
      'tool-explore': { disabled: !hasStudy, onRun: () => setTool('explore') },
      'tool-window': { disabled: !hasStudy, onRun: () => setTool('window') },
      'window-presets': {
        disabled: !hasStudy,
        onRun: () => {
          updatePrefs({ showLeftPanel: true });
          showToast('Elige un preset HU (Pulmón, Hueso, Abdomen, Cerebro…) en el panel izquierdo');
        }
      },
      'auto-window': { disabled: !hasStudy, onRun: () => handleAutoWindow() },
      'invert-gray': { disabled: !hasStudy, onRun: () => setInvert((v) => !v) },
      'mpr-proj': {
        disabled: !hasStudy,
        onRun: () => {
          updatePrefs({ showLeftPanel: true });
          setProjMode((prev) => (prev === 'thin' ? 'mip' : 'thin'));
        }
      },
      'oblique-mpr': {
        disabled: !hasStudy,
        onRun: () => {
          updatePrefs({ showLeftPanel: true });
          showToast('Ajusta la inclinación oblicua en el panel izquierdo');
        }
      },
      'lut-2d': {
        disabled: !hasStudy,
        onRun: () => {
          updatePrefs({ showLeftPanel: true });
          showToast('Selecciona un mapa de color 2D (LUT) en el panel izquierdo');
        }
      },
      'tool-pan': { disabled: !hasStudy, onRun: () => setTool('pan') },
      'tool-zoom': { disabled: !hasStudy, onRun: () => setTool('zoom') },
      'toggle-cine': { disabled: !hasStudy, onRun: () => setCinePlaying((v) => !v) },
      'tool-measure': { disabled: !hasStudy, onRun: () => setTool('measure') },
      'tool-angle': { disabled: !hasStudy, onRun: () => setTool('angle') },
      'tool-cobb': { disabled: !hasStudy, onRun: () => setTool('cobb') },
      'tool-recist': { disabled: !hasStudy, onRun: () => setTool('recist') },
      'tool-roi-e': {
        disabled: !hasStudy,
        onRun: () => {
          setRoiShape('ellipse');
          setTool('roi');
        }
      },
      'tool-probe': { disabled: !hasStudy, onRun: () => setTool('probe') },
      'tool-annotate': {
        disabled: !hasStudy,
        onRun: () => {
          setAnnotationKind('arrow');
          setTool('annotate');
        }
      },
      'tool-magnifier': { disabled: !hasStudy, onRun: () => setTool('magnifier') },
      'tool-shutter': { disabled: !hasStudy, onRun: () => setTool('shutter') },
      'tool-calibrate': { disabled: !hasStudy, onRun: () => setTool('calibrate') },
      'copy-last-measure': {
        disabled: !hasStudy || (lengths.length === 0 && rois.length === 0),
        onRun: () => handleCopyLastMeasurement()
      },
      'toggle-3d': {
        disabled: !hasStudy,
        onRun: () => {
          if (enabled3D) handleDisable3D();
          else handleEnable3D('quad');
        }
      },
      'mode-3d': {
        disabled: !hasStudy,
        onRun: () => {
          handleEnable3D('quad');
          updatePrefs({ showRightPanel: true });
        }
      },
      'preset-3d': {
        disabled: !hasStudy,
        onRun: () => {
          handleEnable3D('quad');
          updatePrefs({ showRightPanel: true });
        }
      },
      't3d-erase': {
        disabled: !hasStudy,
        onRun: () => {
          handleEnable3D('quad');
          setTool3D('eraseInside');
        }
      },
      't3d-table': {
        disabled: !hasStudy,
        onRun: () => {
          handleEnable3D('quad');
          handleRemoveTable();
        }
      },
      'tool-segment': {
        disabled: !hasStudy,
        onRun: () => {
          updatePrefs({ showRightPanel: true });
          setTool('segment');
        }
      },
      'clip-box-3d': {
        disabled: !hasStudy,
        onRun: () => {
          handleEnable3D('quad');
          updatePrefs({ showRightPanel: true });
          setSettings3D((prev) => ({ ...prev, showClipBox: true }));
        }
      },
      'layout-compare': { disabled: !hasStudy, onRun: () => setLayout('compare') },
      'layout-fusion': { disabled: !hasStudy, onRun: () => setLayout('fusion') },
      'adv-3d': { disabled: !hasStudy, onRun: () => setAdvanced3DModalOpen(true) },
      'ai-quant': { disabled: !hasStudy, onRun: () => setAiQuantModalOpen(true) },
      'petsuv-cmd': { disabled: !hasStudy, onRun: () => openWeasisTools('petsuv') },
      'kos-cmd': { disabled: !hasStudy, onRun: () => openWeasisTools('kos') },
      'cine4d-cmd': {
        disabled: loadedSeries.length < 2,
        onRun: () => openWeasisTools('cine4d')
      },
      'new-study-win-cmd': { onRun: () => newWindowFileInputRef.current?.click() },
      'win-detach-view': {
        disabled: !hasStudy,
        onRun: () => {
          void handleDetachView(activeView);
        }
      },
      fullscreen: { onRun: () => void handleToggleFullscreen() },
      'toggle-focus': { onRun: () => handleToggleFocusMode() },
      'export-report': { disabled: !hasStudy, onRun: () => setExportModalOpen(true) },
      'save-png': { disabled: !hasStudy, onRun: () => handleDownloadActivePng() },
      'export-zip-dicomdir': { disabled: !hasStudy, onRun: () => openWeasisTools('zip') },
      'dicom-tags': { disabled: !hasStudy, onRun: () => setTagsModalOpen(true) },
      'clinic-anon': {
        onRun: () => setAnonymize((v) => !v)
      },
      'lock-now': { disabled: !hasStudy, onRun: () => handleLockSession('manual') },
      'security-hub': { onRun: () => openSecurityHub('security') },
      'hanging-protocols': { onRun: () => openSecurityHub('hanging') },
      'shortcuts-cfg': { onRun: () => openSecurityHub('shortcuts') },
      'diag-perf': { onRun: () => openSecurityHub('diagnostics') }
    }),
    [
      hasStudy,
      loadedSeries.length,
      lengths.length,
      rois.length,
      enabled3D,
      activeView,
      handleSaveCurrentToLibrary,
      openWeasisTools,
      updatePrefs,
      showToast,
      handleAutoWindow,
      handleCopyLastMeasurement,
      handleDisable3D,
      handleEnable3D,
      handleRemoveTable,
      handleDetachView,
      handleToggleFullscreen,
      handleToggleFocusMode,
      handleDownloadActivePng,
      handleLockSession,
      openSecurityHub
    ]
  );

  const paletteCommands = useMemo<PaletteCommand[]>(
    () => [
      {
        id: 'open-files',
        category: 'Archivo',
        label: t(lang, 'welcome.openFiles'),
        shortcut: 'Ctrl+O',
        onRun: () => fileInputRef.current?.click()
      },
      {
        id: 'open-folder',
        category: 'Archivo',
        label: t(lang, 'welcome.openFolder'),
        shortcut: 'Ctrl+Shift+O',
        onRun: () => folderInputRef.current?.click()
      },
      {
        id: 'open-library',
        category: 'Archivo',
        label: t(lang, 'welcome.openLibrary'),
        shortcut: shortcuts.openLibrary,
        onRun: () => setLibraryModalOpen(true)
      },
      {
        id: 'save-library',
        category: 'Archivo',
        label: 'Guardar estudio actual en biblioteca local',
        disabled: !hasStudy,
        onRun: () => void handleSaveCurrentToLibrary()
      },
      {
        id: 'open-pacs',
        category: 'PACS',
        label: 'Conectar DICOMweb / PACS DIMSE / Worklist',
        onRun: () => setDicomWebModalOpen(true)
      },
      {
        id: 'tool-explore',
        category: 'MPR y Ventana',
        label: 'Explorar / Cursor MPR sincronizado',
        shortcut: 'Q',
        disabled: !hasStudy,
        onRun: () => setTool('explore')
      },
      {
        id: 'tool-window',
        category: 'MPR y Ventana',
        label: 'Ventana y Nivel (WW / WL)',
        shortcut: 'W',
        disabled: !hasStudy,
        onRun: () => setTool('window')
      },
      {
        id: 'auto-window',
        category: 'MPR y Ventana',
        label: 'Ventana automática (Auto HU)',
        shortcut: 'A',
        disabled: !hasStudy,
        onRun: () => handleAutoWindow()
      },
      {
        id: 'invert-gray',
        category: 'MPR y Ventana',
        label: 'Invertir escala de grises',
        shortcut: 'I',
        disabled: !hasStudy,
        onRun: () => setInvert((v) => !v)
      },
      {
        id: 'toggle-cine',
        category: 'MPR y Ventana',
        label: cinePlaying ? 'Pausar reproducción Cine' : 'Reproducir Cine automática de cortes',
        shortcut: 'Espacio',
        disabled: !hasStudy,
        onRun: () => setCinePlaying((v) => !v)
      },
      {
        id: 'tool-measure',
        category: 'Mediciones 2D',
        label: 'Regla (Distancia lineal en mm)',
        shortcut: 'M',
        disabled: !hasStudy,
        onRun: () => setTool('measure')
      },
      {
        id: 'tool-angle',
        category: 'Mediciones 2D',
        label: 'Ángulo clínico (3 puntos)',
        shortcut: 'G',
        disabled: !hasStudy,
        onRun: () => setTool('angle')
      },
      {
        id: 'tool-cobb',
        category: 'Mediciones 2D',
        label: 'Ángulo de Cobb (escoliosis / columna)',
        disabled: !hasStudy,
        onRun: () => setTool('cobb')
      },
      {
        id: 'tool-recist',
        category: 'Mediciones 2D',
        label: 'RECIST 1.1 bidimensional (oncología)',
        disabled: !hasStudy,
        onRun: () => setTool('recist')
      },
      {
        id: 'tool-roi-e',
        category: 'Mediciones 2D',
        label: 'ROI Elíptica + Densidad HU / Histograma',
        shortcut: 'O',
        disabled: !hasStudy,
        onRun: () => {
          setRoiShape('ellipse');
          setTool('roi');
        }
      },
      {
        id: 'tool-probe',
        category: 'Mediciones 2D',
        label: 'Sonda HU puntual',
        shortcut: 'P',
        disabled: !hasStudy,
        onRun: () => setTool('probe')
      },
      {
        id: 'tool-annotate',
        category: 'Mediciones 2D',
        label: 'Anotaciones clínicas (Flecha / Texto)',
        disabled: !hasStudy,
        onRun: () => {
          setAnnotationKind('arrow');
          setTool('annotate');
        }
      },
      {
        id: 'tool-magnifier',
        category: 'Mediciones 2D',
        label: 'Lupa circular interactiva (2×–4×)',
        disabled: !hasStudy,
        onRun: () => setTool('magnifier')
      },
      {
        id: 'tool-shutter',
        category: 'Mediciones 2D',
        label: 'Shutter PHI (ocultar texto quemado en píxeles)',
        disabled: !hasStudy,
        onRun: () => setTool('shutter')
      },
      {
        id: 'tool-calibrate',
        category: 'Mediciones 2D',
        label: 'Calibración espacial manual (mm)',
        disabled: !hasStudy,
        onRun: () => setTool('calibrate')
      },
      {
        id: 'tool-segment',
        category: '3D y Segmentación',
        label: 'Aislar órgano / vaso (Segmentación 3D por clic)',
        shortcut: 'S',
        disabled: !hasStudy,
        onRun: () => {
          updatePrefs({ showRightPanel: true });
          setTool('segment');
        }
      },
      {
        id: 't3d-erase',
        category: '3D y Segmentación',
        label: 'Tijera 3D (Cortar lazo dentro)',
        disabled: !hasStudy,
        onRun: () => {
          handleEnable3D('quad');
          setTool3D('eraseInside');
        }
      },
      {
        id: 't3d-table',
        category: '3D y Segmentación',
        label: 'Quitar mesa del tomógrafo en 3D',
        disabled: !hasStudy,
        onRun: () => {
          handleEnable3D('quad');
          handleRemoveTable();
        }
      },
      {
        id: 'layout-mpr',
        category: 'Vista',
        label: 'Distribución 1×3 MPR (rápido)',
        shortcut: '1',
        disabled: !hasStudy,
        onRun: () => setLayout('mprStrip')
      },
      {
        id: 'layout-quad',
        category: 'Vista',
        label: 'Distribución 2×2 + 3D',
        shortcut: '2',
        disabled: !hasStudy,
        onRun: () => handleEnable3D('quad')
      },
      {
        id: 'layout-compare',
        category: 'Vista',
        label: 'Comparación lado a lado',
        disabled: !hasStudy,
        onRun: () => setLayout('compare')
      },
      {
        id: 'layout-fusion',
        category: 'Vista',
        label: 'Fusión y registro rígido 3D',
        disabled: !hasStudy,
        onRun: () => setLayout('fusion')
      },
      {
        id: 'adv-3d',
        category: 'Clínica 3D',
        label: 'CPR / Centerline, quitar hueso angio y exportar OBJ',
        disabled: !hasStudy,
        onRun: () => setAdvanced3DModalOpen(true)
      },
      {
        id: 'ai-quant',
        category: 'Cuantificación',
        label: 'IA determinista (Score de calcio Agatston y Radiómica 3D)',
        disabled: !hasStudy,
        onRun: () => setAiQuantModalOpen(true)
      },
      {
        id: 'export-report',
        category: 'Exportación',
        label: 'Informe PDF y DICOM SEG / SR / RTSTRUCT / GSPS',
        shortcut: 'Ctrl+E',
        disabled: !hasStudy,
        onRun: () => setExportModalOpen(true)
      },
      {
        id: 'save-png',
        category: 'Exportación',
        label: 'Guardar PNG instantáneo de vista activa',
        shortcut: 'Ctrl+S',
        disabled: !hasStudy,
        onRun: () => handleDownloadActivePng()
      },
      {
        id: 'export-zip-dicomdir',
        category: 'Exportación',
        label: 'Exportar estudio completo (.zip + DICOMDIR anonimizado)',
        disabled: !hasStudy,
        onRun: () => openWeasisTools('zip')
      },
      {
        id: 'dicom-tags',
        category: 'Exportación',
        label: 'Inspector de metadatos DICOM',
        shortcut: 'Ctrl+I',
        disabled: !hasStudy,
        onRun: () => setTagsModalOpen(true)
      },
      {
        id: 'import-companions-cmd',
        category: 'DICOM',
        label: 'Importar SEG / SR / RTSTRUCT / GSPS / KOS',
        disabled: !hasStudy,
        onRun: () => openWeasisTools('companions')
      },
      {
        id: 'kos-cmd',
        category: 'Clínica',
        label: 'Imágenes clave (Key Object Selection / KOS)',
        disabled: !hasStudy,
        onRun: () => openWeasisTools('kos')
      },
      {
        id: 'cine4d-cmd',
        category: 'Clínica',
        label: 'Reproducción 4D / Multifase sincronizada',
        disabled: loadedSeries.length < 2,
        onRun: () => openWeasisTools('cine4d')
      },
      {
        id: 'petsuv-cmd',
        category: 'Cuantificación',
        label: 'Calculadora PET SUV (SUVbw con corrección de decaimiento)',
        disabled: !hasStudy,
        onRun: () => openWeasisTools('petsuv')
      },
      {
        id: 'dicomizer-cmd',
        category: 'DICOM',
        label: 'Dicomizer (PNG/JPEG/PDF → DICOM) y anotaciones XML',
        onRun: () => openWeasisTools('dicomizer')
      },
      {
        id: 'new-study-win-cmd',
        category: 'Ventanas',
        label: 'Abrir otro estudio en nueva ventana/pestaña',
        onRun: () => newWindowFileInputRef.current?.click()
      },
      {
        id: 'win-detach-view',
        category: 'Ventanas',
        label: 'Sacar vista o estudio fuera de la app (Multi-monitor)',
        disabled: !hasStudy,
        onRun: () => void handleDetachView(activeView)
      },
      {
        id: 'fullscreen',
        category: 'Ventanas',
        label: 'Alternar pantalla completa',
        shortcut: 'F11',
        onRun: () => void handleToggleFullscreen()
      },
      {
        id: 'toggle-focus',
        category: 'Ventanas',
        label: 'Modo visor protagonista (ocultar paneles laterales)',
        shortcut: 'F',
        onRun: () => handleToggleFocusMode()
      },
      {
        id: 'tile-1x2-cmd',
        category: 'Ventanas',
        label: 'Mosaico 1×2 (2 estudios simultáneos)',
        disabled: studyWindows.length === 0,
        onRun: () => handleWindowModeChange('tile-1x2')
      },
      {
        id: 'floating-mdi-cmd',
        category: 'Ventanas',
        label: 'Subventanas flotantes arrastrables (MDI)',
        disabled: studyWindows.length === 0,
        onRun: () => handleWindowModeChange('floating')
      },
      {
        id: 'clinic-anon',
        category: 'Seguridad',
        label: anonymize ? 'Desactivar anonimización PHI en pantalla' : 'Anonimizar datos del paciente (PHI)',
        onRun: () => setAnonymize((v) => !v)
      },
      {
        id: 'security-hub',
        category: 'Seguridad',
        label: 'Seguridad, cifrado AES-GCM, roles e idioma',
        onRun: () => openSecurityHub('security')
      },
      {
        id: 'hanging-protocols',
        category: 'Opciones',
        label: 'Hanging Protocols automáticos',
        onRun: () => openSecurityHub('hanging')
      },
      {
        id: 'shortcuts-cfg',
        category: 'Opciones',
        label: 'Configurar atajos de teclado',
        onRun: () => openSecurityHub('shortcuts')
      },
      {
        id: 'diag-perf',
        category: 'Diagnóstico',
        label: 'Métricas de rendimiento y matriz de códecs DICOM',
        onRun: () => openSecurityHub('diagnostics')
      },
      {
        id: 'lock-now',
        category: 'Seguridad',
        label: 'Bloquear sesión (ocultar PHI)',
        shortcut: shortcuts.lockSession,
        disabled: !hasStudy,
        onRun: () => handleLockSession('manual')
      },
      {
        id: 'toggle-lang',
        category: 'Idioma',
        label: lang === 'es' ? 'Switch interface language to English' : 'Cambiar idioma a Español',
        onRun: () => handleChangeLang(lang === 'es' ? 'en' : 'es')
      },
      {
        id: 'help-full-catalog',
        category: 'Ayuda',
        label: 'Guía completa de funciones (¿Para qué sirve cada una?)',
        shortcut: 'Shift+F1',
        onRun: () => openHelpCatalog()
      },
      {
        id: 'onboarding',
        category: 'Ayuda',
        label: 'Guía rápida de inicio',
        onRun: () => setOnboardingOpen(true)
      }
    ],
    [
      lang,
      shortcuts,
      hasStudy,
      cinePlaying,
      loadedSeries.length,
      activeView,
      studyWindows.length,
      anonymize,
      handleSaveCurrentToLibrary,
      handleAutoWindow,
      updatePrefs,
      handleEnable3D,
      handleRemoveTable,
      handleDownloadActivePng,
      openWeasisTools,
      handleDetachView,
      handleToggleFullscreen,
      handleToggleFocusMode,
      handleWindowModeChange,
      openSecurityHub,
      handleLockSession,
      handleChangeLang,
      openHelpCatalog
    ]
  );

  return (
    <div
      className={`flex flex-col h-dvh min-h-0 bg-[#F1F0EA] text-[#191C24] ${highContrast ? 'contrast-125' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFiles(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFiles(false);
        if (e.dataTransfer?.files?.length) {
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden global file inputs (kept outside sidebars so menus/shortcuts always work when collapsed) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={compareFileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void handleFilesSelected(e.target.files, { mergeForCompare: true });
          }
          e.target.value = '';
        }}
      />
      <input
        ref={newWindowFileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void handleFilesSelected(e.target.files, { openInNewWindow: true });
          }
          e.target.value = '';
        }}
      />
      <input
        ref={newWindowFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void handleFilesSelected(e.target.files, { openInNewWindow: true });
          }
          e.target.value = '';
        }}
      />

      {/* ======= Native Windows-Style Top Menu Bar ======= */}
      <DesktopMenuBar
        menus={desktopMenus}
        studyLabel={studyTitleBarLabel}
        onQuickOpenCredits={() => openOptions('credits')}
        onOpenSearch={() => setCommandPaletteOpen(true)}
        onOpenHelpCatalog={() => openHelpCatalog()}
      />

      {/* ======= Compact Quick-Access Toolbar (Deduplicated) ======= */}
      {showToolbar && (
        <header className="flex items-center gap-1.5 px-2.5 py-1 bg-[#FBFAF6] border-b border-[#DEDAD0]/90 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={handleToggleLeftPanel}
            title={showLeftPanel ? 'Ocultar panel izquierdo (Ctrl+B)' : 'Mostrar panel izquierdo (Ctrl+B)'}
            className={`p-1.5 rounded-md border transition-colors shrink-0 ${
              showLeftPanel
                ? 'border-[#DEDAD0] bg-[#F0EDE5]/50 text-[#3A3D45] hover:text-[#191C24]'
                : 'border-[#24406F]/40 bg-[#24406F]/10 text-[#3F5F8F] hover:bg-[#24406F]/20'
            }`}
            aria-label={showLeftPanel ? 'Ocultar panel izquierdo' : 'Mostrar panel izquierdo'}
          >
            {showLeftPanel ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="h-5 w-px bg-[#E4E0D5] mx-0.5 shrink-0" />

          <nav className="flex items-center gap-1 shrink-0" aria-label="Herramientas de medición y navegación">
            {toolButtons.map((tb) => {
              const active = tool === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  title={tb.hint}
                  onClick={() => {
                    setTool(tb.id);
                    setSpecialToolsOpen(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#24406F]/15 text-[#3F5F8F] border border-[#24406F]/60'
                      : 'text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/70 border border-transparent'
                  }`}
                >
                  {tb.icon}
                  <span className="hidden min-[2100px]:inline">{tb.label}</span>
                </button>
              );
            })}

            {/* Specialized 2D Clinical Tools Menu (Cobb, RECIST, Calibrate, PHI Shutter) */}
            <div ref={specialToolsRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setSpecialToolsOpen((v) => !v)}
                title="Herramientas clínicas especializadas: Cobb, RECIST 1.1, Calibrar escala, Ocultar PHI"
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[12.5px] font-medium border transition-colors whitespace-nowrap ${
                  activeSpecialTool
                    ? 'bg-[#24406F]/15 text-[#24406F] border-[#24406F]/60 font-semibold'
                    : 'text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/70 border-transparent'
                }`}
              >
                {activeSpecialTool ? activeSpecialTool.icon : <Compass className="w-4 h-4" />}
                <span>{activeSpecialTool ? activeSpecialTool.short : 'Especiales'}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-75" />
              </button>

              {specialToolsOpen && (
                <div className="fixed z-50 mt-1.5 w-72 rounded-lg border border-[#C8C2B4] bg-[#FBFAF6] shadow-2xl p-1.5 space-y-1">
                  <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6A6E78] border-b border-[#DEDAD0]">
                    Medición y privacidad avanzada
                  </div>
                  {specialToolItems.map((st) => {
                    const isCur = tool === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setTool(st.id);
                          setSpecialToolsOpen(false);
                        }}
                        className={`w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-md transition-colors ${
                          isCur
                            ? 'bg-[#24406F]/12 text-[#191C24] border border-[#24406F]/40'
                            : 'hover:bg-[#EFECE3] text-[#3A3D45] border border-transparent'
                        }`}
                      >
                        <span className="mt-0.5 text-[#24406F] shrink-0">{st.icon}</span>
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-semibold text-[#191C24]">
                            {st.label}
                          </span>
                          <span className="block text-[11px] text-[#6A6E78] leading-snug">
                            {st.desc}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {tool === 'roi' && (
              <div className="inline-flex items-center gap-0.5 bg-[#F1F0EA] border border-[#0E8A63]/35 rounded-md p-0.5 shrink-0">
                {(
                  [
                    { id: 'ellipse', label: 'Elip' },
                    { id: 'rect', label: 'Rect' },
                    { id: 'circle', label: 'Círc' },
                    { id: 'polygon', label: 'Políg' }
                  ] as Array<{ id: RoiShape; label: string }>
                ).map((sh) => (
                  <button
                    key={sh.id}
                    type="button"
                    onClick={() => setRoiShape(sh.id)}
                    className={`px-1.5 py-1 rounded text-[12.5px] font-mono transition-colors ${
                      roiShape === sh.id
                        ? 'bg-[#0E8A63]/25 text-[#0F7A5A]'
                        : 'text-[#6A6E78] hover:text-[#191C24]'
                    }`}
                  >
                    {sh.label}
                  </button>
                ))}
              </div>
            )}
            {tool === 'annotate' && (
              <div className="inline-flex items-center gap-0.5 bg-[#F1F0EA] border border-[#A9662A]/35 rounded-md p-0.5 shrink-0">
                {(
                  [
                    { id: 'arrow', label: 'Flecha' },
                    { id: 'text', label: 'Texto' },
                    { id: 'marker', label: 'Punto' }
                  ] as Array<{ id: AnnotationKind; label: string }>
                ).map((ak) => (
                  <button
                    key={ak.id}
                    type="button"
                    onClick={() => setAnnotationKind(ak.id)}
                    className={`px-1.5 py-1 rounded text-[12.5px] font-mono transition-colors ${
                      annotationKind === ak.id
                        ? 'bg-[#A9662A]/25 text-[#8A5A12]'
                        : 'text-[#6A6E78] hover:text-[#191C24]'
                    }`}
                  >
                    {ak.label}
                  </button>
                ))}
              </div>
            )}
            {tool === 'magnifier' && (
              <div className="inline-flex items-center gap-0.5 bg-[#F1F0EA] border border-[#24406F]/35 rounded-md p-0.5 shrink-0">
                {[2, 2.5, 3, 4].map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setMagnifierZoom(z)}
                    className={`px-1.5 py-1 rounded text-[12px] font-mono transition-colors ${
                      magnifierZoom === z
                        ? 'bg-[#24406F] text-[#FBFAF6]'
                        : 'text-[#6A6E78] hover:text-[#191C24]'
                    }`}
                  >
                    {z}×
                  </button>
                ))}
              </div>
            )}
            {tool === 'shutter' && (
              <div className="inline-flex items-center gap-0.5 bg-[#F1F0EA] border border-rose-400/50 rounded-md p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShutterAllSlices(true)}
                  className={`px-1.5 py-1 rounded text-[11.5px] font-medium transition-colors ${
                    shutterAllSlices ? 'bg-rose-700 text-white' : 'text-[#6A6E78] hover:text-[#191C24]'
                  }`}
                >
                  Todos
                </button>
                <button
                  type="button"
                  onClick={() => setShutterAllSlices(false)}
                  className={`px-1.5 py-1 rounded text-[11.5px] font-medium transition-colors ${
                    !shutterAllSlices ? 'bg-rose-700 text-white' : 'text-[#6A6E78] hover:text-[#191C24]'
                  }`}
                >
                  1 corte
                </button>
                {shutterBoxes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShutterBoxes([])}
                    title="Eliminar todos los rectángulos PHI"
                    className="px-1.5 py-1 rounded text-[11.5px] font-medium text-rose-700 hover:bg-rose-100"
                  >
                    Limpiar ({shutterBoxes.length})
                  </button>
                )}
              </div>
            )}
          </nav>

          <div className="h-5 w-px bg-[#E4E0D5] mx-0.5 shrink-0" />

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setCinePlaying((p) => !p)}
              title="Reproducir / Pausar Cine (Espacio)"
              className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm font-medium border transition-colors whitespace-nowrap shrink-0 ${
                cinePlaying
                  ? 'bg-[#A9662A]/15 border-[#A9662A]/60 text-[#8A5A12]'
                  : 'border-transparent text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/70'
              }`}
            >
              {cinePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden 2xl:inline">Cine</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCrosshairs((v) => !v)}
              title="Mostrar / ocultar líneas de referencia MPR (L)"
              className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm font-medium border transition-colors whitespace-nowrap shrink-0 ${
                showCrosshairs
                  ? 'bg-[#E4E0D5] border-[#D2CCBE] text-[#2A2D35]'
                  : 'border-transparent text-[#8A8C92] hover:text-[#2A2D35]'
              }`}
            >
              {showCrosshairs ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden 2xl:inline">Líneas</span>
            </button>

            <button
              type="button"
              onClick={() => setInvert((v) => !v)}
              title="Invertir escala de grises (I)"
              className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-sm font-medium border transition-colors whitespace-nowrap shrink-0 ${
                invert
                  ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
                  : 'border-transparent text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/70'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Invertir</span>
            </button>

            <select
              value={lutShape}
              onChange={(e) => setLutShape(e.target.value as VoiLutShape)}
              title="Curva VOI LUT (Lineal, Sigmoide, Logarítmica, Exponencial)"
              className={`px-1.5 py-1 rounded-md border font-mono text-[12px] font-semibold focus:outline-none shrink-0 ${
                lutShape !== 'linear'
                  ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#24406F]'
                  : 'bg-[#F1F0EA] border-[#DEDAD0] text-[#3A3D45]'
              }`}
            >
              {VOI_LUT_SHAPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  LUT: {opt.short}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => openWeasisTools('kos')}
              title="Herramientas DICOM avanzadas: KOS, SEG/SR/RTSTRUCT/GSPS, 4D Multifase, PET SUV, ZIP + DICOMDIR, Dicomizer y XML"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[12.5px] font-medium border border-[#DEDAD0] bg-[#F1F0EA] text-[#24406F] hover:border-[#24406F]/60 hover:bg-[#24406F]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>DICOM+</span>
              {keyImages.length > 0 && (
                <span className="inline-flex items-center gap-0.5 px-1 rounded bg-amber-100 text-amber-800 font-mono text-[10px] font-bold">
                  <Star className="w-2.5 h-2.5 fill-amber-500" />
                  {keyImages.length}
                </span>
              )}
            </button>
          </div>

          <div className="flex-1" />

          {!showRightPanel && hasStudy && <CursorTelemetryCompact volume={volume} pos={pos} />}

          {/* Layout Selector */}
          <div className="flex items-center gap-1 p-0.5 bg-[#F1F0EA] border border-[#DEDAD0] rounded-md shrink-0">
            {(
              [
                { id: 'mprStrip', label: '1×3 MPR', needs3D: false },
                { id: 'quad', label: '2×2 + 3D', needs3D: true },
                { id: 'threePlusOne', label: '3+1 3D', needs3D: true },
                { id: 'volume', label: 'Solo 3D', needs3D: true }
              ] as Array<{ id: LayoutMode; label: string; needs3D: boolean }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.needs3D && !enabled3D) setEnabled3D(true);
                  setLayout(item.id);
                  if (item.id === 'volume') setActiveView('volume');
                }}
                className={`px-2 py-1 rounded text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  layout === item.id
                    ? item.needs3D
                      ? 'bg-[#A9662A]/20 text-[#8A5A12]'
                      : 'bg-[#24406F]/20 text-[#3F5F8F]'
                    : 'text-[#6A6E78] hover:text-[#191C24]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                setLayout((cur) => (cur === 'compare' ? (enabled3D ? 'quad' : 'mprStrip') : 'compare'))
              }
              title="Comparación lado a lado (previo vs actual)"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                layout === 'compare'
                  ? 'bg-[#0E8A63]/20 text-[#0F7A5A]'
                  : 'text-[#6A6E78] hover:text-[#191C24]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden min-[2100px]:inline">Comparar</span>
            </button>
          </div>

          {/* Primary Open CTA (single visible place in main UI; folder & ZIP also in Archivo menu) */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Abrir archivos DICOM o paquete .zip (Ctrl+O)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#24406F] hover:bg-[#2E4F80] text-[#F7F4EC] text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Abrir DICOM</span>
          </button>

          <div className="h-5 w-px bg-[#E4E0D5] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={handleToggleFocusMode}
            title={
              isFocusMode
                ? 'Restaurar paneles laterales (F)'
                : 'Modo visor protagonista: ocultar ambos paneles (F)'
            }
            className={`p-1.5 rounded-md border transition-colors shrink-0 ${
              isFocusMode
                ? 'border-[#24406F]/60 bg-[#24406F]/15 text-[#3F5F8F]'
                : 'border-[#DEDAD0] bg-[#F0EDE5]/50 text-[#6A6E78] hover:text-[#191C24]'
            }`}
            aria-label="Alternar modo visor protagonista"
          >
            {isFocusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleToggleRightPanel}
            title={showRightPanel ? 'Ocultar panel derecho (Ctrl+J)' : 'Mostrar panel derecho (Ctrl+J)'}
            className={`p-1.5 rounded-md border transition-colors shrink-0 ${
              showRightPanel
                ? 'border-[#DEDAD0] bg-[#F0EDE5]/50 text-[#3A3D45] hover:text-[#191C24]'
                : 'border-[#24406F]/40 bg-[#24406F]/10 text-[#3F5F8F] hover:bg-[#24406F]/20'
            }`}
            aria-label={showRightPanel ? 'Ocultar panel derecho' : 'Mostrar panel derecho'}
          >
            {showRightPanel ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>
        </header>
      )}

      {/* ======= Multi-Study Tabs & Window Manager Strip (Weasis-style MDI) ======= */}
      <StudyWorkspaceBar
        windows={studyWindows}
        activeWindowId={activeWindowId}
        windowMode={windowMode}
        syncMultiScroll={syncMultiScroll}
        anonymize={anonymize}
        onSelectWindow={handleSelectStudyWindow}
        onCloseWindow={handleCloseStudyWindow}
        onNewWindowFiles={() => newWindowFileInputRef.current?.click()}
        onNewWindowFolder={() => newWindowFolderInputRef.current?.click()}
        onWindowModeChange={handleWindowModeChange}
        onToggleSyncScroll={() => setSyncMultiScroll((v) => !v)}
        onCascadeFloating={handleCascadeFloating}
        onDetachWindow={(id) => {
          void handleDetachStudyWindow(id);
        }}
        onDetachActiveView={
          hasStudy
            ? () => {
                void handleDetachView(activeView);
              }
            : undefined
        }
        onToggleActiveFullscreen={
          hasStudy
            ? () => {
                void handleToggleElementFullscreen(mainStageRef.current);
              }
            : undefined
        }
        activeViewLabel={
          activeView === 'volume'
            ? '3D'
            : activeView === 'axial'
              ? 'Axial'
              : activeView === 'coronal'
                ? 'Coronal'
                : 'Sagital'
        }
        detachedWindows={detachedWindows}
        onFocusDetachedWindow={(channelId) => {
          void handleFocusDetachedWindow(channelId);
        }}
        onCloseDetachedWindow={(channelId) => {
          void handleCloseDetachedWindow(channelId);
        }}
        cine4DInfo={
          cine4DPhaseUids.length >= 2
            ? {
                playing: cine4DPlaying,
                phaseIdx: cine4DPhaseIdx,
                totalPhases: cine4DPhaseUids.length,
                fps: cine4DFps,
                onTogglePlay: () => setCine4DPlaying((v) => !v),
                onOpen4D: () => openWeasisTools('cine4d')
              }
            : null
        }
      />

      {/* ======= Main Workstation Split Console ======= */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
        {/* Left Panel: Study, Series, Window & MPR */}
        {showLeftPanel && hasStudy && (
          <aside
            className={`w-full ${sidebarSizes.left} shrink-0 bg-[#FBFAF6] border-b lg:border-b-0 lg:border-r border-[#DEDAD0]/90 overflow-y-auto thin-scroll p-3.5 space-y-5 order-2 lg:order-1`}
          >
            {/* Study Metadata */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78]">
                  Estudio activo
                </h2>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[12.5px] text-[#2E4F80]">
                    {volume.meta.modality} · Local
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleLeftPanel}
                    title="Ocultar panel izquierdo (Ctrl+B)"
                    className="hidden lg:inline-flex p-0.5 rounded text-[#8A8C92] hover:text-[#2A2D35] hover:bg-[#E4E0D5]/80 transition-colors"
                    aria-label="Ocultar panel izquierdo"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1 text-sm border-t border-b border-[#DEDAD0]/80 py-2">
                <div className="flex justify-between gap-2">
                  <span className="text-[#8A8C92]">Paciente</span>
                  <span className="font-medium text-[#2A2D35] text-right truncate flex items-center gap-1">
                    {anonymize && <ShieldCheck className="w-3 h-3 text-[#0E8A63] shrink-0" />}
                    <span className="truncate">{displayMeta.patient}</span>
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8A8C92]">Estudio</span>
                  <span className="text-[#3A3D45] text-right truncate">{displayMeta.study}</span>
                </div>
                {displayMeta.phaseLabel && displayMeta.phaseLabel !== 'Estándar' && (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#8A8C92]">Fase</span>
                    <span className="text-[#3F5F8F] text-right truncate">{displayMeta.phaseLabel}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-[#8A8C92]">Matriz</span>
                  <span className="font-mono text-[#3A3D45]">
                    {volume.nx}×{volume.ny}×{volume.nz}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8A8C92]">Vóxel</span>
                  <span className="font-mono text-[#3A3D45]">
                    {volume.spx.toFixed(2)}×{volume.spy.toFixed(2)}×{volume.spz.toFixed(2)} mm
                    {volume.geometry?.irregularSpacing ? ' · ΔZ!' : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8A8C92]">Adquisición</span>
                  <span className="font-mono text-[#6A6E78] truncate">
                    {displayMeta.kvp} · {displayMeta.tubeCurrent}
                  </span>
                </div>
              </div>

              {loadProgress && (
                <div className="p-2.5 rounded-md bg-[#F6F3EC] border border-[#24406F]/40 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] text-[#3F5F8F] font-medium truncate">
                      {loadProgress.message}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelLoad}
                      title="Cancelar carga DICOM"
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#F7E6E4]/60 border border-[#C0504D]/40 text-[12px] text-[#A33A3A] hover:bg-[#F0D9D6]/60 shrink-0"
                    >
                      <X className="w-3 h-3" />
                      Cancelar
                    </button>
                  </div>
                  <div className="h-1.5 w-full bg-[#E4E0D5] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#2E4F80] transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((loadProgress.current / Math.max(1, loadProgress.total)) * 100)
                        )}%`
                      }}
                    />
                  </div>
                </div>
              )}

              {loadError && (
                <div className="p-2.5 rounded-md bg-[#F7E6E4]/50 border border-[#C0504D]/40 text-[13px] text-[#A33A3A] leading-relaxed">
                  {loadError}
                </div>
              )}

              <p className="text-[13px] text-[#6A6E78] leading-relaxed">{loadMessage}</p>

              {/* Hierarchical Patient → Study → Series Browser */}
              {loadedSeries.length > 0 && (
                <div className="pt-1">
                  <StudyBrowserTree
                    seriesList={loadedSeries}
                    activeSeriesUid={activeSeriesUid ?? ''}
                    compareSeriesUid={compareSeriesUid}
                    anonymize={anonymize}
                    onSelectSeries={handleSelectSeriesByUid}
                    onSelectCompare={handleSelectCompareUid}
                  />
                </div>
              )}
            </section>

          {/* Window / Level & 2D LUT */}
          <section className="space-y-2.5 pt-2 border-t border-[#DEDAD0]/80">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78]">
                Ventana HU (WW / WL)
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSavingPresetInline((v) => !v)}
                  title="Guardar la ventana WW/WL actual como preset"
                  className="inline-flex items-center gap-0.5 text-[12.5px] text-[#6A6E78] hover:text-[#3F5F8F] font-medium"
                >
                  <Plus className="w-3 h-3" />
                  Guardar
                </button>
                <button
                  type="button"
                  onClick={handleAutoWindow}
                  className="text-[13px] text-[#2E4F80] hover:text-[#3F5F8F] font-medium"
                >
                  Auto
                </button>
              </div>
            </div>

            {savingPresetInline && (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={inlinePresetName}
                  onChange={(e) => setInlinePresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && inlinePresetName.trim()) {
                      handleSaveCustomPresets([
                        ...customPresets,
                        {
                          id: `custom_${Date.now()}`,
                          label: inlinePresetName.trim().slice(0, 20),
                          ww: Math.round(ww),
                          wl: Math.round(wl),
                          isCustom: true
                        }
                      ]);
                      setInlinePresetName('');
                      setSavingPresetInline(false);
                      showToast('Preset W/L guardado');
                    }
                  }}
                  placeholder={`Nombre (${Math.round(ww)}/${Math.round(wl)})`}
                  className="flex-1 min-w-0 px-2 py-1 text-[13px] bg-[#F6F3EC] border border-[#24406F]/50 rounded text-[#191C24] placeholder:text-[#A19F97] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!inlinePresetName.trim()}
                  onClick={() => {
                    if (!inlinePresetName.trim()) return;
                    handleSaveCustomPresets([
                      ...customPresets,
                      {
                        id: `custom_${Date.now()}`,
                        label: inlinePresetName.trim().slice(0, 20),
                        ww: Math.round(ww),
                        wl: Math.round(wl),
                        isCustom: true
                      }
                    ]);
                    setInlinePresetName('');
                    setSavingPresetInline(false);
                    showToast('Preset W/L guardado');
                  }}
                  className="px-2 py-1 rounded bg-[#24406F] text-[#F7F4EC] text-[12.5px] font-semibold disabled:opacity-40"
                >
                  OK
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1">
              {allWindowPresets.map((p) => {
                const active = Math.round(ww) === p.ww && Math.round(wl) === p.wl;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setWW(p.ww);
                      setWL(p.wl);
                    }}
                    className={`px-1.5 py-1.5 rounded text-[13px] font-medium leading-tight text-center border whitespace-normal break-words transition-colors ${
                      active
                        ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
                        : p.isCustom
                          ? 'bg-[#F6F3EC] border-[#0E8A63]/35 text-[#0F7A5A] hover:border-[#0E8A63]'
                          : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                    }`}
                    title={`${p.label}: WW ${p.ww} / WL ${p.wl}${p.isCustom ? ' (personalizado)' : ''}`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <label htmlFor="rngWW" className="text-[#3A3D45]">Ancho (WW)</label>
                  <span className="font-mono text-[#2E4F80]">{Math.round(ww)} HU</span>
                </div>
                <input
                  id="rngWW"
                  type="range"
                  min={1}
                  max={windowBounds.wwMax}
                  value={Math.min(windowBounds.wwMax, ww)}
                  onChange={(e) => setWW(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <label htmlFor="rngWL" className="text-[#3A3D45]">Nivel (WL)</label>
                  <span className="font-mono text-[#2E4F80]">{Math.round(wl)} HU</span>
                </div>
                <input
                  id="rngWL"
                  type="range"
                  min={windowBounds.wlMin}
                  max={windowBounds.wlMax}
                  value={Math.max(windowBounds.wlMin, Math.min(windowBounds.wlMax, wl))}
                  onChange={(e) => setWL(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
            </div>

            <div>
              <div className="text-[13px] text-[#6A6E78] mb-1">Mapa de color 2D (LUT)</div>
              <div className="grid grid-cols-3 gap-1">
                {COLORMAP_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColormap(c.id)}
                    className={`px-1 py-1 rounded text-[12px] font-medium leading-tight text-center border whitespace-normal break-words transition-colors ${
                      colormap === c.id
                        ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
                        : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* MPR Projection & Oblique & Slices */}
          <section className="space-y-2.5 pt-2 border-t border-[#DEDAD0]/80">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#2E4F80]" />
                MPR y Proyección Slab
              </h2>
            </div>

            <div className="grid grid-cols-4 gap-1 p-0.5 bg-[#F1F0EA] border border-[#DEDAD0] rounded-md">
              {(
                [
                  { id: 'thin', label: 'Fino' },
                  { id: 'mip', label: 'MIP' },
                  { id: 'minip', label: 'MinIP' },
                  { id: 'avg', label: 'Avg' }
                ] as Array<{ id: MprProjectionMode; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setProjMode(m.id)}
                  className={`py-1 rounded text-[13px] font-medium transition-colors ${
                    projMode === m.id
                      ? 'bg-[#24406F]/20 text-[#3F5F8F]'
                      : 'text-[#6A6E78] hover:text-[#2A2D35]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {projMode !== 'thin' && (
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Espesor Slab</span>
                  <span className="font-mono text-[#2E4F80]">{slabMm.toFixed(0)} mm</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={40}
                  step={1}
                  value={slabMm}
                  onChange={(e) => setSlabMm(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
            )}

            <div className="space-y-2">
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Oblicuo Eje 1 (Giro)</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[#2E4F80]">{obliqueDeg.toFixed(0)}°</span>
                    {obliqueDeg !== 0 && (
                      <button
                        type="button"
                        onClick={() => setObliqueDeg(0)}
                        className="text-[12px] text-[#6A6E78] hover:text-[#3F5F8F] underline"
                      >
                        0°
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={obliqueDeg}
                  onChange={(e) => setObliqueDeg(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Oblicuo Eje 2 (Cabeceo)</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[#2E4F80]">{obliqueTiltDeg.toFixed(0)}°</span>
                    {obliqueTiltDeg !== 0 && (
                      <button
                        type="button"
                        onClick={() => setObliqueTiltDeg(0)}
                        className="text-[12px] text-[#6A6E78] hover:text-[#3F5F8F] underline"
                      >
                        0°
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={1}
                  value={obliqueTiltDeg}
                  onChange={(e) => setObliqueTiltDeg(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
              <div className="flex items-center justify-between text-[13px] pt-0.5">
                <span className="text-[#6A6E78]">Interpolación</span>
                <div className="inline-flex gap-0.5 p-0.5 bg-[#F1F0EA] border border-[#DEDAD0] rounded">
                  {(
                    [
                      { id: 'linear', label: 'Lineal' },
                      { id: 'nearest', label: 'Vecino' }
                    ] as Array<{ id: InterpolationMode; label: string }>
                  ).map((im) => (
                    <button
                      key={im.id}
                      type="button"
                      onClick={() => setInterpolation(im.id)}
                      className={`px-2 py-0.5 rounded text-[12.5px] font-medium transition-colors ${
                        interpolation === im.id
                          ? 'bg-[#24406F]/20 text-[#3F5F8F]'
                          : 'text-[#6A6E78] hover:text-[#2A2D35]'
                      }`}
                    >
                      {im.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div>
                <div className="flex justify-between text-[13px]">
                  <span className="text-[#B84A78] font-medium">Axial · Z</span>
                  <span className="font-mono text-[#3A3D45]">
                    {pos.z + 1}/{volume.nz} · {(pos.z * volume.spz).toFixed(0)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={volume.nz - 1}
                  value={pos.z}
                  onChange={(e) => setPos((p) => ({ ...p, z: Number(e.target.value) }))}
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-[13px]">
                  <span className="text-[#2E4F80] font-medium">Coronal · Y</span>
                  <span className="font-mono text-[#3A3D45]">
                    {pos.y + 1}/{volume.ny} · {(pos.y * volume.spy).toFixed(0)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={volume.ny - 1}
                  value={pos.y}
                  onChange={(e) => setPos((p) => ({ ...p, y: Number(e.target.value) }))}
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-[13px]">
                  <span className="text-[#5E7A1E] font-medium">Sagital · X</span>
                  <span className="font-mono text-[#3A3D45]">
                    {pos.x + 1}/{volume.nx} · {(pos.x * volume.spx).toFixed(0)} mm
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={volume.nx - 1}
                  value={pos.x}
                  onChange={(e) => setPos((p) => ({ ...p, x: Number(e.target.value) }))}
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-[13px]">
                  <span className="text-[#6A6E78]">Velocidad Cine</span>
                  <span className="font-mono text-[#3A3D45]">{cineFps} fps</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={30}
                  value={cineFps}
                  onChange={(e) => setCineFps(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
            </div>
          </section>
          </aside>
        )}

        {/* Slim Desktop Edge Re-open Handle (Left) */}
        {!showLeftPanel && (
          <button
            type="button"
            onClick={handleToggleLeftPanel}
            title="Mostrar panel izquierdo (Ctrl+B)"
            aria-label="Mostrar panel izquierdo"
            className="hidden lg:flex items-center justify-center w-3 shrink-0 bg-[#F7F4EE] hover:bg-[#24406F]/15 border-r border-[#DEDAD0]/80 text-[#A19F97] hover:text-[#3F5F8F] transition-colors order-1"
          >
            <ChevronRight className="w-3 h-3" />
          </button>
        )}

        {/* Central 2D/3D Viewport Stage */}
        <main
          ref={mainStageRef}
          className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 p-1.5 bg-[#F1F0EA] relative order-1 lg:order-2 flex flex-col"
        >
          {/* Show floating load progress when left panel is collapsed */}
          {!showLeftPanel && loadProgress && (
            <div className="mb-1.5 px-3 py-1.5 rounded-md bg-[#FBFAF6] border border-[#24406F]/40 flex items-center gap-3 shrink-0">
              <span className="text-[13px] text-[#3F5F8F] font-medium truncate">
                {loadProgress.message}
              </span>
              <div className="h-1.5 w-32 bg-[#E4E0D5] rounded-full overflow-hidden ml-auto shrink-0">
                <div
                  className="h-full bg-[#2E4F80] transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((loadProgress.current / Math.max(1, loadProgress.total)) * 100)
                    )}%`
                  }}
                />
              </div>
              <button
                type="button"
                onClick={handleCancelLoad}
                className="px-2 py-0.5 rounded bg-[#F7E6E4]/60 border border-[#C0504D]/40 text-[12.5px] text-[#A33A3A] hover:bg-[#F0D9D6]/60 shrink-0"
              >
                Cancelar
              </button>
            </div>
          )}
          {!showLeftPanel && loadError && (
            <div className="mb-1.5 px-3 py-1.5 rounded-md bg-[#F7E6E4]/60 border border-[#C0504D]/40 text-[13px] text-[#A33A3A] flex items-center justify-between gap-2 shrink-0">
              <span className="truncate">{loadError}</span>
              <button
                type="button"
                onClick={() => setLoadError(null)}
                className="text-[#A33A3A] hover:text-white shrink-0"
              >
                ×
              </button>
            </div>
          )}
          {!hasStudy ? (
            <div className="flex-1 min-h-0 grid place-items-center p-4">
              <div className="w-full max-w-xl text-center space-y-5 rounded-xl border border-[#DEDAD0] bg-[#FBFAF6] px-6 py-10 shadow-sm">
                <div className="mx-auto w-14 h-14 rounded-full bg-[#24406F]/10 border border-[#24406F]/25 grid place-items-center">
                  <Upload className="w-7 h-7 text-[#2E4F80]" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-xl font-semibold text-[#191C24]">
                    {t(lang, 'welcome.title')}
                  </h1>
                  <p className="text-sm text-[#6A6E78] leading-relaxed">
                    {t(lang, 'welcome.subtitle')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#24406F] hover:bg-[#2E4F80] text-[#F7F4EC] text-sm font-semibold transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    {t(lang, 'welcome.openFiles')}
                  </button>
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#F6F3EC] hover:bg-[#E4E0D5] border border-[#DEDAD0] text-[#3A3D45] text-sm font-semibold transition-colors"
                  >
                    <Layers className="w-4 h-4 text-[#2E4F80]" />
                    {t(lang, 'welcome.openFolder')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLibraryModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-[#F6F3EC] hover:bg-[#E4E0D5] border border-[#DEDAD0] text-[#3A3D45] text-sm font-medium transition-colors"
                  >
                    <Database className="w-4 h-4 text-[#2E4F80]" />
                    {t(lang, 'welcome.openLibrary')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDicomWebModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-[#F6F3EC] hover:bg-[#E4E0D5] border border-[#DEDAD0] text-[#3A3D45] text-sm font-medium transition-colors"
                  >
                    <Server className="w-4 h-4 text-[#2E4F80]" />
                    {t(lang, 'welcome.connectPacs')}
                  </button>
                </div>
                {lastSession && !security.loggedOut && (
                  <div className="mx-auto max-w-md rounded-lg border border-[#DEDAD0] bg-[#F6F3EC] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left">
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-[#191C24] flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-[#2E4F80] shrink-0" />
                        {t(lang, 'welcome.restoreSession')}
                      </div>
                      <div className="text-[11px] text-[#6A6E78] truncate">
                        {lastSession.studyLabel}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenStudyFromLibrary(lastSession.studyUid, lastSession).catch(
                            () => {
                              showToast(
                                'Guarda el estudio en la biblioteca local para restaurarlo.'
                              );
                            }
                          )
                        }
                        className="px-2.5 py-1 rounded bg-[#24406F] hover:bg-[#2E4F80] text-[#F7F4EC] text-xs font-medium"
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          clearSavedSessionSnapshot();
                          setLastSession(null);
                        }}
                        className="px-1.5 py-1 rounded text-xs text-[#6A6E78] hover:bg-[#E4E0D5]"
                        aria-label="Descartar sesión anterior"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                )}
                <div className="flex flex-col items-center gap-1.5">
                  <p className="inline-flex items-center justify-center gap-1.5 text-[13px] text-[#6A6E78]">
                    <ShieldCheck className="w-4 h-4 text-[#0E8A63] shrink-0" />
                    {t(lang, 'welcome.localNotice')}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => openHelpCatalog()}
                      className="inline-flex items-center gap-1 font-medium text-[#24406F] hover:underline"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      {lang === 'en'
                        ? 'All functions & uses guide'
                        : 'Diccionario de funciones (¿Para qué sirve cada una?)'}
                    </button>
                    <span className="text-[#B8B4AA]">·</span>
                    <button
                      type="button"
                      onClick={() => setCommandPaletteOpen(true)}
                      className="inline-flex items-center gap-1 text-[#3A3D45] hover:text-[#24406F] hover:underline"
                    >
                      Buscar función (Ctrl+K)
                    </button>
                    <span className="text-[#B8B4AA]">·</span>
                    <button
                      type="button"
                      onClick={() => setOnboardingOpen(true)}
                      className="inline-flex items-center gap-1 text-[#6A6E78] hover:text-[#24406F] hover:underline"
                    >
                      {lang === 'en' ? 'Quick start' : 'Inicio rápido'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : windowMode !== 'tabs' && studyWindows.length > 0 ? (
            <Suspense
              fallback={
                <div className="flex-1 min-h-0 grid place-items-center bg-[#F1F0EA] text-sm text-[#6A6E78]">
                  Cargando mosaico de ventanas…
                </div>
              }
            >
              <MultiWindowGrid
                windows={studyWindows}
                activeWindowId={activeWindowId}
                mode={windowMode}
                syncScroll={syncMultiScroll}
                anonymize={anonymize}
                onFocusWindow={handleSelectStudyWindow}
                onMaximizeWindow={(id) => {
                  handleSelectStudyWindow(id);
                  setWindowMode('tabs');
                }}
                onCloseWindow={handleCloseStudyWindow}
                onUpdateWindow={handleMultiWindowUpdate}
                onScrollSlice={handleMultiWindowScroll}
                onSelectSeriesInWindow={handleMultiWindowSelectSeries}
                onNewWindowFiles={() => newWindowFileInputRef.current?.click()}
                onNewWindowFolder={() => newWindowFolderInputRef.current?.click()}
                onDetachWindow={(id) => {
                  void handleDetachStudyWindow(id);
                }}
                onFullscreenWindow={(_id, el) => {
                  void handleToggleElementFullscreen(el);
                }}
              />
            </Suspense>
          ) : layout === 'fusion' && activeSeriesObj ? (
            <div className="flex-1 min-h-0 flex">
              <Suspense
                fallback={
                  <div className="flex-1 min-h-0 grid place-items-center bg-[#F1F0EA] text-sm text-[#6A6E78]">
                    Cargando módulo de fusión…
                  </div>
                }
              >
                <FusionView
                  primary={activeSeriesObj}
                  allSeries={loadedSeries}
                  secondaryUid={fusionSeriesUid || activeSeriesObj.seriesUid}
                  onChangeSecondaryUid={setFusionSeriesUid}
                  ww={ww}
                  wl={wl}
                  invert={invert}
                  transform={fusionTransform}
                  onChangeTransform={setFusionTransform}
                  opacity={fusionOpacity}
                  onChangeOpacity={setFusionOpacity}
                  mode={fusionMode}
                  onChangeMode={setFusionMode}
                  secondaryColormap={fusionColormap}
                  onChangeSecondaryColormap={setFusionColormap}
                  onAudit={recordAudit}
                />
              </Suspense>
            </div>
          ) : layout === 'compare' ? (
            <div className="flex-1 min-h-0 flex">
              <Suspense
                fallback={
                  <div className="flex-1 min-h-0 grid place-items-center bg-[#F1F0EA] text-sm text-[#6A6E78]">
                    Cargando comparación de estudios…
                  </div>
                }
              >
                <CompareView
                  primaryVolume={volume}
                  secondaryVolume={secondarySeries?.volume ?? null}
                  seriesList={loadedSeries}
                  primaryUid={activeSeriesUid ?? ''}
                  secondaryUid={compareSeriesUid}
                  ww={ww}
                  wl={wl}
                  invert={invert}
                  colormap={colormap}
                  anonymize={anonymize}
                  deltas={comparisonDeltas}
                  onSelectPrimary={handleSelectSeriesByUid}
                  onSelectSecondary={(uid) => setCompareSeriesUid(uid)}
                  onOpenFilesForCompare={() => compareFileInputRef.current?.click()}
                  onChangeDeltas={handleChangeComparisonDeltas}
                  onExitCompare={() => setLayout(enabled3D ? 'quad' : 'mprStrip')}
                />
              </Suspense>
            </div>
          ) : (
          <div className={`flex-1 min-h-0 min-w-0 ${gridClassName}`}>
            {shouldRenderView('axial') && (
              <div className={layout === 'threePlusOne' ? 'lg:col-start-1 lg:row-start-1 min-h-0 min-w-0 flex' : 'min-h-0 min-w-0 flex'}>
                <div className="flex-1 min-h-0 min-w-0 flex [&>*]:flex-1">
                  <Viewport2D
                    plane="axial"
                    volume={volume}
                    pos={pos}
                    ww={ww}
                    wl={wl}
                    invert={invert}
                    colormap={colormap}
                    projMode={projMode}
                    slabMm={slabMm}
                    obliqueDeg={obliqueDeg}
                    obliqueTiltDeg={obliqueTiltDeg}
                    interpolation={interpolation}
                    monitorDpi={prefs.monitorDpi}
                    showCrosshairs={showCrosshairs}
                    tool={tool}
                    roiShape={roiShape}
                    annotationKind={annotationKind}
                    brushRadiusMm={brushRadiusMm}
                    isActive={activeView === 'axial'}
                    isExpanded={isSingleView && layout === 'axial'}
                    transform={transforms.axial}
                    lengths={lengths}
                    angles={angles}
                    rois={rois}
                    probes={probes}
                    textAnnotations={textAnnotations}
                    segMask={segMaskRef.current}
                    segMaskVersion={segMaskVersion}
                    segments={segments}
                    showSegOverlay2D={showSegOverlay2D}
                    isolatedSegId={isolatedSegId}
                    showOverlays={prefs.showViewportOverlays}
                    onActivate={handleActivate2D}
                    onToggleExpand={handleToggleExpand2D}
                    onMoveCursor={setPos}
                    onWindowChange={handleWindowChange}
                    onTransformChange={handleTransformChange}
                    onAddLength={handleAddLength}
                    onAddAngle={handleAddAngle}
                    onAddRoi={handleAddRoi}
                    onAddProbe={handleAddProbe}
                    onAddAnnotation={handleAddAnnotation}
                    onSegmentSeed={handleSegmentSeed}
                    onBrushStroke={handleBrushStroke}
                    onBrushStrokeEnd={handleBrushStrokeEnd}
                    registerCapture={registerCapture2D}
                    lutShape={lutShape}
                    magnifierZoom={magnifierZoom}
                    cobbAngles={cobbAngles}
                    recistMeasures={recistMeasures}
                    shutterBoxes={shutterBoxes}
                    shutterAllSlices={shutterAllSlices}
                    importedRtRois={importedRtRois}
                    isKeyImage={keyImages.some(
                      (k) =>
                        k.seriesUid === (activeSeriesUid ?? volume.id) &&
                        k.view === 'axial' &&
                        k.slice === pos.z
                    )}
                    isCalibrated={calibration !== null}
                    petSuvParams={volume.meta.modality === 'PT' ? petSuvParams : null}
                    onAddCobb={handleAddCobb}
                    onAddRecist={handleAddRecist}
                    onAddShutter={handleAddShutter}
                    onDeleteShutter={(id) => setShutterBoxes((prev) => prev.filter((x) => x.id !== id))}
                    onCalibrateLine={handleCalibrateLine}
                    onResetCalibration={handleResetCalibration}
                    onMagnifierZoomChange={setMagnifierZoom}
                    onToggleKeyImage={handleToggleKeyImage}
                    onDetach={(plane) => {
                      void handleDetachView(plane);
                    }}
                    onToggleFullscreen={(el) => {
                      void handleToggleElementFullscreen(el);
                    }}
                    isFullscreen={isFullscreenActive}
                  />
                </div>
              </div>
            )}

            {shouldRenderView('coronal') && (
              <div className={layout === 'threePlusOne' ? 'lg:col-start-1 lg:row-start-2 min-h-0 min-w-0 flex' : 'min-h-0 min-w-0 flex'}>
                <div className="flex-1 min-h-0 min-w-0 flex [&>*]:flex-1">
                  <Viewport2D
                    plane="coronal"
                    volume={volume}
                    pos={pos}
                    ww={ww}
                    wl={wl}
                    invert={invert}
                    colormap={colormap}
                    projMode={projMode}
                    slabMm={slabMm}
                    obliqueDeg={obliqueDeg}
                    obliqueTiltDeg={obliqueTiltDeg}
                    interpolation={interpolation}
                    monitorDpi={prefs.monitorDpi}
                    showCrosshairs={showCrosshairs}
                    tool={tool}
                    roiShape={roiShape}
                    annotationKind={annotationKind}
                    brushRadiusMm={brushRadiusMm}
                    isActive={activeView === 'coronal'}
                    isExpanded={isSingleView && layout === 'coronal'}
                    transform={transforms.coronal}
                    lengths={lengths}
                    angles={angles}
                    rois={rois}
                    probes={probes}
                    textAnnotations={textAnnotations}
                    segMask={segMaskRef.current}
                    segMaskVersion={segMaskVersion}
                    segments={segments}
                    showSegOverlay2D={showSegOverlay2D}
                    isolatedSegId={isolatedSegId}
                    showOverlays={prefs.showViewportOverlays}
                    onActivate={handleActivate2D}
                    onToggleExpand={handleToggleExpand2D}
                    onMoveCursor={setPos}
                    onWindowChange={handleWindowChange}
                    onTransformChange={handleTransformChange}
                    onAddLength={handleAddLength}
                    onAddAngle={handleAddAngle}
                    onAddRoi={handleAddRoi}
                    onAddProbe={handleAddProbe}
                    onAddAnnotation={handleAddAnnotation}
                    onSegmentSeed={handleSegmentSeed}
                    onBrushStroke={handleBrushStroke}
                    onBrushStrokeEnd={handleBrushStrokeEnd}
                    registerCapture={registerCapture2D}
                    lutShape={lutShape}
                    magnifierZoom={magnifierZoom}
                    cobbAngles={cobbAngles}
                    recistMeasures={recistMeasures}
                    shutterBoxes={shutterBoxes}
                    shutterAllSlices={shutterAllSlices}
                    isKeyImage={keyImages.some(
                      (k) =>
                        k.seriesUid === (activeSeriesUid ?? volume.id) &&
                        k.view === 'coronal' &&
                        k.slice === pos.y
                    )}
                    isCalibrated={calibration !== null}
                    petSuvParams={volume.meta.modality === 'PT' ? petSuvParams : null}
                    onAddCobb={handleAddCobb}
                    onAddRecist={handleAddRecist}
                    onAddShutter={handleAddShutter}
                    onDeleteShutter={(id) => setShutterBoxes((prev) => prev.filter((x) => x.id !== id))}
                    onCalibrateLine={handleCalibrateLine}
                    onResetCalibration={handleResetCalibration}
                    onMagnifierZoomChange={setMagnifierZoom}
                    onToggleKeyImage={handleToggleKeyImage}
                    onDetach={(plane) => {
                      void handleDetachView(plane);
                    }}
                    onToggleFullscreen={(el) => {
                      void handleToggleElementFullscreen(el);
                    }}
                    isFullscreen={isFullscreenActive}
                  />
                </div>
              </div>
            )}

            {shouldRenderView('sagital') && (
              <div className={layout === 'threePlusOne' ? 'lg:col-start-1 lg:row-start-3 min-h-0 min-w-0 flex' : 'min-h-0 min-w-0 flex'}>
                <div className="flex-1 min-h-0 min-w-0 flex [&>*]:flex-1">
                  <Viewport2D
                    plane="sagital"
                    volume={volume}
                    pos={pos}
                    ww={ww}
                    wl={wl}
                    invert={invert}
                    colormap={colormap}
                    projMode={projMode}
                    slabMm={slabMm}
                    obliqueDeg={obliqueDeg}
                    obliqueTiltDeg={obliqueTiltDeg}
                    interpolation={interpolation}
                    monitorDpi={prefs.monitorDpi}
                    showCrosshairs={showCrosshairs}
                    tool={tool}
                    roiShape={roiShape}
                    annotationKind={annotationKind}
                    brushRadiusMm={brushRadiusMm}
                    isActive={activeView === 'sagital'}
                    isExpanded={isSingleView && layout === 'sagital'}
                    transform={transforms.sagital}
                    lengths={lengths}
                    angles={angles}
                    rois={rois}
                    probes={probes}
                    textAnnotations={textAnnotations}
                    segMask={segMaskRef.current}
                    segMaskVersion={segMaskVersion}
                    segments={segments}
                    showSegOverlay2D={showSegOverlay2D}
                    isolatedSegId={isolatedSegId}
                    showOverlays={prefs.showViewportOverlays}
                    onActivate={handleActivate2D}
                    onToggleExpand={handleToggleExpand2D}
                    onMoveCursor={setPos}
                    onWindowChange={handleWindowChange}
                    onTransformChange={handleTransformChange}
                    onAddLength={handleAddLength}
                    onAddAngle={handleAddAngle}
                    onAddRoi={handleAddRoi}
                    onAddProbe={handleAddProbe}
                    onAddAnnotation={handleAddAnnotation}
                    onSegmentSeed={handleSegmentSeed}
                    onBrushStroke={handleBrushStroke}
                    onBrushStrokeEnd={handleBrushStrokeEnd}
                    registerCapture={registerCapture2D}
                    lutShape={lutShape}
                    magnifierZoom={magnifierZoom}
                    cobbAngles={cobbAngles}
                    recistMeasures={recistMeasures}
                    shutterBoxes={shutterBoxes}
                    shutterAllSlices={shutterAllSlices}
                    isKeyImage={keyImages.some(
                      (k) =>
                        k.seriesUid === (activeSeriesUid ?? volume.id) &&
                        k.view === 'sagital' &&
                        k.slice === pos.x
                    )}
                    isCalibrated={calibration !== null}
                    petSuvParams={volume.meta.modality === 'PT' ? petSuvParams : null}
                    onAddCobb={handleAddCobb}
                    onAddRecist={handleAddRecist}
                    onAddShutter={handleAddShutter}
                    onDeleteShutter={(id) => setShutterBoxes((prev) => prev.filter((x) => x.id !== id))}
                    onCalibrateLine={handleCalibrateLine}
                    onResetCalibration={handleResetCalibration}
                    onMagnifierZoomChange={setMagnifierZoom}
                    onToggleKeyImage={handleToggleKeyImage}
                    onDetach={(plane) => {
                      void handleDetachView(plane);
                    }}
                    onToggleFullscreen={(el) => {
                      void handleToggleElementFullscreen(el);
                    }}
                    isFullscreen={isFullscreenActive}
                  />
                </div>
              </div>
            )}

            {shouldRenderView('volume') && (
              <div
                className={
                  layout === 'threePlusOne'
                    ? 'lg:col-start-2 lg:row-start-1 lg:row-span-3 min-h-0 min-w-0 flex'
                    : 'min-h-0 min-w-0 flex'
                }
              >
                <div className="flex-1 min-h-0 min-w-0 flex [&>*]:flex-1">
                  <Suspense
                    fallback={
                      <div className="flex-1 min-h-0 grid place-items-center rounded-md border border-[#DEDAD0] bg-[#FBFAF6] text-xs text-[#6A6E78]">
                        Inicializando motor 3D WebGL2…
                      </div>
                    }
                  >
                    <Viewport3D
                      volume={volume}
                      pos={pos}
                      ww={ww}
                      wl={wl}
                      clipBox={effectiveClipBox}
                      camera={camera3D}
                      settings={settings3D}
                      segMask={segMaskRef.current}
                      segMaskVersion={segMaskVersion}
                      segments={segments}
                      showBaseVolume={showBaseVolume}
                      isolatedSegId={isolatedSegId}
                      tool3D={tool3D}
                      undoSculptCount={segMaskRef.current?.undoStack.length ?? 0}
                      hasSculptCuts={(segMaskRef.current?.erasedCount ?? 0) > 0}
                      isActive={activeView === 'volume'}
                      isExpanded={isSingleView && layout === 'volume'}
                      onActivate={handleActivate3D}
                      onToggleExpand={handleToggleExpand3D}
                      onCameraChange={setCamera3D}
                      onResetCamera={handleResetCamera3D}
                      onTool3DChange={setTool3D}
                      onLassoSculpt={handleLassoSculpt}
                      onRemoveTable={handleRemoveTable}
                      onUndoSculpt={handleUndoSculpt}
                      onRestoreSculpt={handleRestoreSculpt}
                      onDisable3D={handleDisable3D}
                      registerCapture={registerCapture3D}
                      mprCutMode={mprCutMode}
                      mprCutFlip={mprCutFlip}
                      onMprCutModeChange={setMprCutMode}
                      onMprCutFlipToggle={() => setMprCutFlip((v) => !v)}
                      onDetach={() => {
                        void handleDetachView('volume');
                      }}
                      onToggleFullscreen={(el) => {
                        void handleToggleElementFullscreen(el);
                      }}
                      isFullscreen={isFullscreenActive}
                    />
                  </Suspense>
                </div>
              </div>
            )}
          </div>
          )}

          {isDraggingFiles && (
            <div className="absolute inset-2 z-30 rounded-lg border-2 border-dashed border-[#2E4F80] bg-[#F3F0E8]/85 grid place-items-center pointer-events-none">
              <div className="text-center space-y-1.5">
                <Upload className="w-8 h-8 text-[#2E4F80] mx-auto" />
                <p className="text-[15px] font-semibold text-[#191C24]">
                  Suelta archivos DICOM, carpeta o archivo .zip aquí
                </p>
                <p className="text-sm text-[#6A6E78]">
                  El estudio se reconstruirá localmente en tu navegador
                </p>
              </div>
            </div>
          )}
        </main>

        {/* Slim Desktop Edge Re-open Handle (Right) */}
        {!showRightPanel && (
          <button
            type="button"
            onClick={handleToggleRightPanel}
            title="Mostrar panel derecho (Ctrl+J)"
            aria-label="Mostrar panel derecho"
            className="hidden lg:flex items-center justify-center w-3 shrink-0 bg-[#F7F4EE] hover:bg-[#24406F]/15 border-l border-[#DEDAD0]/80 text-[#A19F97] hover:text-[#3F5F8F] transition-colors order-3"
          >
            <ChevronLeft className="w-3 h-3" />
          </button>
        )}

        {/* Right Panel: Live HU Probe, 3D Reconstruction Studio & Measurements */}
        {showRightPanel && hasStudy && (
          <aside
            className={`w-full ${sidebarSizes.right} shrink-0 bg-[#FBFAF6] border-t lg:border-t-0 lg:border-l border-[#DEDAD0]/90 overflow-y-auto thin-scroll p-3.5 space-y-5 order-3`}
          >
            <div className="relative">
              <button
                type="button"
                onClick={handleToggleRightPanel}
                title="Ocultar panel derecho (Ctrl+J)"
                aria-label="Ocultar panel derecho"
                className="hidden lg:inline-flex absolute right-0 -top-0.5 p-0.5 rounded text-[#8A8C92] hover:text-[#2A2D35] hover:bg-[#E4E0D5]/80 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {/* Live Voxel HU Readout (subscribed independently so hover never re-renders viewports) */}
              <CursorTelemetry volume={volume} pos={pos} />
            </div>

            {/* 3D Reconstruction Studio (On-Demand to keep startup fast) */}
            <section className="space-y-3 pt-2 border-t border-[#DEDAD0]/80">
              <div className="flex items-center justify-between gap-1.5">
                <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#9A6A1E] flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5" />
                  Estudio 3D (WebGL2)
                </h2>
                {enabled3D && (
                  <span className="font-mono text-[12.5px] text-[#8A8C92]">
                    {settings3D.autoSpin ? 'Girando' : 'Activo'}
                  </span>
                )}
              </div>

              {!enabled3D ? (
                <div className="p-3 rounded-md bg-[#F1F0EA] border border-[#DEDAD0]/90 space-y-2.5">
                  <p className="text-sm text-[#6A6E78] leading-relaxed">
                    Motor 3D en reposo para acelerar la carga. Actívalo cuando necesites volumen WebGL2 o tijera 3D.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleEnable3D('quad')}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#A9662A] hover:bg-[#B8763A] text-[#F7F4EC] text-sm font-semibold transition-colors"
                  >
                    <Box className="w-3.5 h-3.5" />
                    Activar motor 3D
                  </button>
                </div>
              ) : (
                <>

            {/* 3D Rendering Mode */}
            <div>
              <div className="text-[13px] text-[#6A6E78] mb-1">Modo de reconstrucción</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'vr', label: 'Volumen VR' },
                    { id: 'mip', label: 'MIP 3D' },
                    { id: 'minip', label: 'MinIP 3D' },
                    { id: 'avg', label: 'AvgIP 3D' },
                    { id: 'drr', label: 'Rayos X' },
                    { id: 'surface', label: 'Superficie' }
                  ] as Array<{ id: RenderMode3D; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSettings3D((s) => ({ ...s, renderMode: m.id }))}
                    className={`px-1.5 py-1.5 rounded text-[13px] font-medium border transition-colors ${
                      settings3D.renderMode === m.id
                        ? 'bg-[#A9662A]/15 border-[#A9662A]/60 text-[#8A5A12]'
                        : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3D Transfer Function LUT Presets */}
            <div>
              <div className="text-[13px] text-[#6A6E78] mb-1">Función de transferencia (Tejidos)</div>
              <div className="grid grid-cols-2 gap-1">
                {TRANSFER_PRESETS_3D.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handle3DPreset(p.id)}
                    className={`px-1.5 py-1.5 rounded text-[13px] font-medium leading-tight text-center border whitespace-normal break-words transition-colors ${
                      settings3D.preset === p.id
                        ? 'bg-[#A9662A]/15 border-[#A9662A]/60 text-[#8A5A12]'
                        : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3D Sliders */}
            <div className="space-y-2">
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Umbral / Centro 3D</span>
                  <span className="font-mono text-[#9A6A1E]">{settings3D.thresholdHU} HU</span>
                </div>
                <input
                  type="range"
                  min={-1000}
                  max={1000}
                  value={settings3D.thresholdHU}
                  onChange={(e) =>
                    setSettings3D((s) => ({ ...s, thresholdHU: Number(e.target.value) }))
                  }
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Contraste 3D (Ventana)</span>
                  <span className="font-mono text-[#9A6A1E]">{settings3D.contrastScale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={240}
                  value={Math.round(settings3D.contrastScale * 100)}
                  onChange={(e) =>
                    setSettings3D((s) => ({ ...s, contrastScale: Number(e.target.value) / 100 }))
                  }
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Realce de bordes / órganos</span>
                  <span className="font-mono text-[#9A6A1E]">{Math.round(settings3D.edgeBoost * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(settings3D.edgeBoost * 100)}
                  onChange={(e) =>
                    setSettings3D((s) => ({ ...s, edgeBoost: Number(e.target.value) / 100 }))
                  }
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Opacidad volumétrica</span>
                  <span className="font-mono text-[#9A6A1E]">{Math.round(settings3D.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={160}
                  value={Math.round(settings3D.opacity * 100)}
                  onChange={(e) =>
                    setSettings3D((s) => ({ ...s, opacity: Number(e.target.value) / 100 }))
                  }
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Sombreado Phong 3D</span>
                  <span className="font-mono text-[#9A6A1E]">{Math.round(settings3D.shading * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(settings3D.shading * 100)}
                  onChange={(e) =>
                    setSettings3D((s) => ({ ...s, shading: Number(e.target.value) / 100 }))
                  }
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-sm mb-0.5">
                  <span className="text-[#3A3D45]">Iluminación / Ganancia</span>
                  <span className="font-mono text-[#9A6A1E]">{Math.round(settings3D.brightness * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={200}
                  value={Math.round(settings3D.brightness * 100)}
                  onChange={(e) =>
                    setSettings3D((s) => ({ ...s, brightness: Number(e.target.value) / 100 }))
                  }
                  className="w-full clinical-range"
                />
              </div>
            </div>

            {/* 3D Options Row */}
            <div className="grid grid-cols-2 gap-1.5 text-[13px]">
              <button
                type="button"
                onClick={() => setSettings3D((s) => ({ ...s, showCrosshairs: !s.showCrosshairs }))}
                className={`px-2 py-1.5 rounded border font-medium transition-colors ${
                  settings3D.showCrosshairs
                    ? 'bg-[#E4E0D5] border-[#C4BDAF] text-[#191C24]'
                    : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78]'
                }`}
              >
                Planos MPR 3D
              </button>
              <button
                type="button"
                onClick={() => setSettings3D((s) => ({ ...s, highQuality: !s.highQuality }))}
                className={`px-2 py-1.5 rounded border font-medium transition-colors ${
                  settings3D.highQuality
                    ? 'bg-[#E4E0D5] border-[#C4BDAF] text-[#191C24]'
                    : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78]'
                }`}
              >
                Raycasting HD
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="text-[#6A6E78]">Fondo 3D</span>
              <div className="flex gap-1">
                {(
                  [
                    { id: 'black', label: 'Negro' },
                    { id: 'navy', label: 'Azul' },
                    { id: 'white', label: 'Blanco' }
                  ] as Array<{ id: 'black' | 'navy' | 'white'; label: string }>
                ).map((bg) => (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => setSettings3D((s) => ({ ...s, bgMode: bg.id }))}
                    className={`px-2 py-0.5 rounded border ${
                      settings3D.bgMode === bg.id
                        ? 'border-[#A9662A]/60 text-[#8A5A12] bg-[#A9662A]/10'
                        : 'border-[#DEDAD0] text-[#6A6E78]'
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3D Clipping Box (Sculp / Cut Planes) */}
            <div className="border-t border-[#DEDAD0]/80 pt-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setClipExpanded((v) => !v)}
                  className="text-[13px] font-semibold text-[#3A3D45] hover:text-[#8A5A12] flex items-center gap-1.5"
                >
                  <Compass className="w-3.5 h-3.5 text-[#9A6A1E]" />
                  Recorte 3D (Clip Box) {clipExpanded ? '▾' : '▸'}
                </button>
                <button
                  type="button"
                  onClick={() => setSettings3D((s) => ({ ...s, showClipBox: !s.showClipBox }))}
                  className={`text-[12px] px-1.5 py-0.5 rounded border ${
                    settings3D.showClipBox
                      ? 'border-[#A9662A]/60 text-[#8A5A12]'
                      : 'border-[#DEDAD0] text-[#8A8C92]'
                  }`}
                >
                  Guía
                </button>
              </div>

              {clipExpanded && (
                <div className="mt-2 space-y-2.5 text-[13px]">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setClipBox({ xMin: 0, xMax: 1, yMin: 0.28, yMax: 0.92, zMin: 0, zMax: 1 })}
                      title="Recorta la pared abdominal anterior para ver estómago, asas y vísceras"
                      className="px-1.5 py-1 rounded border border-[#DEDAD0] bg-[#F6F3EC] hover:border-[#A9662A]/50 text-[#3A3D45] text-[12px]"
                    >
                      Sin pared ant.
                    </button>
                    <button
                      type="button"
                      onClick={() => setClipBox({ xMin: 0.08, xMax: 0.92, yMin: 0.48, yMax: 0.88, zMin: 0, zMax: 1 })}
                      title="Expone riñones, aorta y vena cava retroperitoneales"
                      className="px-1.5 py-1 rounded border border-[#DEDAD0] bg-[#F6F3EC] hover:border-[#A9662A]/50 text-[#3A3D45] text-[12px]"
                    >
                      Retroperitoneo
                    </button>
                    <button
                      type="button"
                      onClick={() => setClipBox({ xMin: 0.45, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 })}
                      className="px-1.5 py-1 rounded border border-[#DEDAD0] bg-[#F6F3EC] hover:border-[#A9662A]/50 text-[#3A3D45] text-[12px]"
                    >
                      Corte sagital
                    </button>
                    <button
                      type="button"
                      onClick={() => setClipBox(DEFAULT_CLIP_BOX)}
                      className="px-1.5 py-1 rounded border border-[#DEDAD0] bg-[#F6F3EC] hover:border-[#A9662A]/50 text-[#3A3D45] text-[12px]"
                    >
                      Volumen completo
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[#6A6E78]">
                      <span>Eje X (R → L)</span>
                      <span className="font-mono">
                        {Math.round(clipBox.xMin * 100)}% – {Math.round(clipBox.xMax * 100)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="range"
                        min={0}
                        max={95}
                        value={Math.round(clipBox.xMin * 100)}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          setClipBox((c) => ({ ...c, xMin: Math.min(v, c.xMax - 0.05) }));
                        }}
                        className="clinical-range"
                      />
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={Math.round(clipBox.xMax * 100)}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          setClipBox((c) => ({ ...c, xMax: Math.max(v, c.xMin + 0.05) }));
                        }}
                        className="clinical-range"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[#6A6E78]">
                      <span>Eje Y (A → P)</span>
                      <span className="font-mono">
                        {Math.round(clipBox.yMin * 100)}% – {Math.round(clipBox.yMax * 100)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="range"
                        min={0}
                        max={95}
                        value={Math.round(clipBox.yMin * 100)}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          setClipBox((c) => ({ ...c, yMin: Math.min(v, c.yMax - 0.05) }));
                        }}
                        className="clinical-range"
                      />
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={Math.round(clipBox.yMax * 100)}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          setClipBox((c) => ({ ...c, yMax: Math.max(v, c.yMin + 0.05) }));
                        }}
                        className="clinical-range"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[#6A6E78]">
                      <span>Eje Z (F → H)</span>
                      <span className="font-mono">
                        {Math.round(clipBox.zMin * 100)}% – {Math.round(clipBox.zMax * 100)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="range"
                        min={0}
                        max={95}
                        value={Math.round(clipBox.zMin * 100)}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          setClipBox((c) => ({ ...c, zMin: Math.min(v, c.zMax - 0.05) }));
                        }}
                        className="clinical-range"
                      />
                      <input
                        type="range"
                        min={5}
                        max={100}
                        value={Math.round(clipBox.zMax * 100)}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          setClipBox((c) => ({ ...c, zMax: Math.max(v, c.zMin + 0.05) }));
                        }}
                        className="clinical-range"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
              </>
            )}
          </section>

          {/* Lightweight Organ / Vessel Isolation (3D Region Growing, Threshold, Brush & STL) */}
          <SegmentationPanel
            activeTool={tool}
            preset={segPreset}
            toleranceHU={segToleranceHU}
            maxRadiusMm={segMaxRadiusMm}
            brushRadiusMm={brushRadiusMm}
            activeBrushSegId={activeBrushSegId}
            segments={segments}
            showBaseVolume={showBaseVolume}
            showOverlay2D={showSegOverlay2D}
            isolatedSegId={isolatedSegId}
            enabled3D={enabled3D}
            lastNotice={segNotice}
            onSelectPreset={handleSelectSegPreset}
            onToleranceChange={setSegToleranceHU}
            onMaxRadiusChange={setSegMaxRadiusMm}
            onBrushRadiusChange={setBrushRadiusMm}
            onSelectBrushSeg={setActiveBrushSegId}
            onSelectTool={setTool}
            onCreateEmptySegment={handleCreateEmptySegment}
            onRunThresholdSeg={handleRunThresholdSeg}
            onExportSegSTL={handleExportSegSTL}
            onToggleBaseVolume={() => setShowBaseVolume((v) => !v)}
            onToggleOverlay2D={() => setShowSegOverlay2D((v) => !v)}
            onToggleSegVisible={handleToggleSegVisible}
            onToggleSegIsolate={handleToggleSegIsolate}
            onSegOpacityChange={handleSegOpacityChange}
            onSegRename={handleSegRename}
            onDeleteSeg={handleDeleteSeg}
            onClearAllSegs={handleClearAllSegs}
          />

          {/* Clinical Measurements & ROIs */}
          <section className="space-y-2 pt-2 border-t border-[#DEDAD0]/80">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78]">
                Mediciones y ROI ({totalAnnotations})
              </h2>
              {totalAnnotations > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllAnnotations}
                  className="text-[13px] text-[#B44343] hover:text-[#A33A3A] inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Limpiar
                </button>
              )}
            </div>

            {totalAnnotations === 0 ? (
              <p className="text-sm text-[#8A8C92] leading-relaxed">
                Selecciona Regla, Ángulo, ROI o Sonda HU en la barra superior para medir sobre cualquier vista 2D.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto thin-scroll">
                {lengths.map((m) => (
                  <div
                    key={`l-${m.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-[#DEDAD0] text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPlaneSlice(m.view, m.slice)}
                      className="text-[#3A3D45] hover:text-[#24406F] truncate text-left flex-1"
                      title="Ir al corte de esta medición"
                    >
                      L{m.id} · {m.view} #{m.slice + 1}
                    </button>
                    <span className="font-mono text-[#8A5A12] font-semibold">{m.mm.toFixed(1)} mm</span>
                    <button
                      type="button"
                      onClick={() => setLengths((prev) => prev.filter((x) => x.id !== m.id))}
                      className="text-[#8A8C92] hover:text-[#B44343]"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {angles.map((a) => (
                  <div
                    key={`a-${a.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-[#DEDAD0] text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPlaneSlice(a.view, a.slice)}
                      className="text-[#3A3D45] hover:text-[#24406F] truncate text-left flex-1"
                    >
                      A{a.id} · {a.view} #{a.slice + 1}
                    </button>
                    <span className="font-mono text-[#2A6A8A] font-semibold">{a.deg.toFixed(1)}°</span>
                    <button
                      type="button"
                      onClick={() => setAngles((prev) => prev.filter((x) => x.id !== a.id))}
                      className="text-[#8A8C92] hover:text-[#B44343]"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {cobbAngles.map((c) => (
                  <div
                    key={`cobb-${c.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-cyan-700/25 text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPlaneSlice(c.view, c.slice)}
                      className="text-[#0E7490] hover:underline truncate text-left flex-1 font-medium"
                      title="Ir al corte del ángulo de Cobb"
                    >
                      Cobb{c.id} · {c.view} #{c.slice + 1}
                    </button>
                    <span className="font-mono text-[#0E7490] font-semibold">{c.deg.toFixed(1)}°</span>
                    <button
                      type="button"
                      onClick={() => setCobbAngles((prev) => prev.filter((x) => x.id !== c.id))}
                      className="text-[#8A8C92] hover:text-[#B44343]"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {recistMeasures.map((rec) => (
                  <div
                    key={`rec-${rec.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-pink-700/25 text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPlaneSlice(rec.view, rec.slice)}
                      className="text-[#BE185D] hover:underline truncate text-left flex-1 font-medium"
                      title="Ir al corte de la medición RECIST"
                    >
                      RECIST{rec.id} · {rec.view} #{rec.slice + 1}
                    </button>
                    <span className="font-mono text-[#BE185D] font-semibold text-[12.5px]">
                      {rec.longMm.toFixed(1)}×{rec.shortMm.toFixed(1)} mm
                    </span>
                    <button
                      type="button"
                      onClick={() => setRecistMeasures((prev) => prev.filter((x) => x.id !== rec.id))}
                      className="text-[#8A8C92] hover:text-[#B44343]"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {rois.map((r) => {
                  const isHistOpen = Boolean(expandedRoiIds[r.id]);
                  return (
                    <div
                      key={`r-${r.id}`}
                      className="px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-[#DEDAD0] text-sm space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleJumpToPlaneSlice(r.view, r.slice)}
                          className="text-[#0F7A5A] hover:underline font-medium truncate text-left"
                        >
                          ROI{r.id} ({r.shape}) · {r.view} #{r.slice + 1}
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {r.histogram && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRoiIds((prev) => ({ ...prev, [r.id]: !prev[r.id] }))
                              }
                              className="text-[12px] font-mono text-[#6A6E78] hover:text-[#0F7A5A]"
                            >
                              {isHistOpen ? 'Ocultar' : 'Hist.'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setRois((prev) => prev.filter((x) => x.id !== r.id))}
                            className="text-[#8A8C92] hover:text-[#B44343]"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                      <div className="font-mono text-[13px] text-[#3A3D45]">
                        μ {r.mean.toFixed(1)} ± {r.stdDev.toFixed(1)} HU · {r.areaMm.toFixed(1)} mm²
                      </div>
                      <div className="font-mono text-[12px] text-[#8A8C92]">
                        Perím {r.perimeterMm.toFixed(1)} mm · {r.min.toFixed(0)}/{r.max.toFixed(0)} HU · {r.count} px
                      </div>
                      {isHistOpen && r.histogram && (
                        <RoiHistogramSpark histogram={r.histogram} mean={r.mean} />
                      )}
                    </div>
                  );
                })}

                {probes.map((p) => (
                  <div
                    key={`p-${p.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-[#DEDAD0] text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPlaneSlice(p.view, p.slice)}
                      className="text-[#3A3D45] hover:text-[#24406F] truncate text-left flex-1"
                    >
                      Sonda{p.id} · {p.view} #{p.slice + 1}
                    </button>
                    <span className="font-mono text-[#5B4A9A] font-semibold">{Math.round(p.hu)} HU</span>
                    <button
                      type="button"
                      onClick={() => setProbes((prev) => prev.filter((x) => x.id !== p.id))}
                      className="text-[#8A8C92] hover:text-[#B44343]"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {textAnnotations.map((t) => (
                  <div
                    key={`t-${t.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-[#DEDAD0] text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPlaneSlice(t.view, t.slice)}
                      className="text-[#8A5A12] hover:underline truncate text-left flex-1"
                    >
                      N{t.id} · {t.label} ({t.view} #{t.slice + 1})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTextAnnotations((prev) => prev.filter((x) => x.id !== t.id))
                      }
                      className="text-[#8A8C92] hover:text-[#B44343] shrink-0"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {shutterBoxes.map((sb) => (
                  <div
                    key={`sb-${sb.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-rose-50 border border-rose-200 text-sm"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToPlaneSlice(sb.view, sb.slice)}
                      className="text-rose-900 hover:underline truncate text-left flex-1 font-medium"
                      title="Ir al plano del rectángulo PHI"
                    >
                      PHI{sb.id} · {sb.view} {sb.applyAllSlices ? '(todos)' : `#${sb.slice + 1}`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShutterBoxes((prev) => prev.filter((x) => x.id !== sb.id))}
                      className="text-rose-600 hover:text-rose-900 shrink-0"
                      title="Eliminar shutter PHI"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {keyImages.length > 0 && (
              <div className="pt-2 border-t border-[#DEDAD0]/70 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#8A5A12] inline-flex items-center gap-1">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-600" />
                    Imágenes clave ({keyImages.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const added = handleAttachKeyImagesToSnapshots();
                        setExportModalOpen(true);
                        if (added > 0) showToast(`${added} imagen(es) clave añadidas al PDF`);
                      }}
                      className="text-[11.5px] font-medium text-[#24406F] hover:underline"
                    >
                      Al PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => openWeasisTools('kos')}
                      className="text-[11.5px] font-medium text-[#6A6E78] hover:text-[#191C24]"
                    >
                      DICOM+
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {keyImages.map((ki) => (
                    <span
                      key={ki.id}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-950 text-[11.5px] font-mono"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setWW(ki.ww);
                          setWL(ki.wl);
                          handleJumpToPlaneSlice(ki.view, ki.slice);
                        }}
                        title={ki.note ? `${ki.note} · Clic para ir` : 'Ir al corte marcado'}
                        className="hover:underline"
                      >
                        {ki.view.slice(0, 2).toUpperCase()}#{ki.slice + 1}
                      </button>
                      <button
                        type="button"
                        onClick={() => setKeyImages((prev) => prev.filter((x) => x.id !== ki.id))}
                        className="text-amber-700 hover:text-rose-700"
                        title="Quitar imagen clave"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          </aside>
        )}
      </div>

      {/* Subtle transient feedback toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-md bg-[#F6F3EC] border border-[#D2CCBE] text-sm text-[#191C24] shadow-xl pointer-events-none"
        >
          {toast}
        </div>
      )}

      {/* Modals (cargados bajo demanda con React.lazy + Suspense) */}
      {hasStudy && tagsModalOpen && (
        <Suspense fallback={null}>
          <DicomTagsModal
            open={tagsModalOpen}
            meta={volume.meta}
            tags={volume.tags}
            anonymize={anonymize}
            onToggleAnonymize={() => setAnonymize((v) => !v)}
            onClose={() => setTagsModalOpen(false)}
          />
        </Suspense>
      )}

      {hasStudy && exportModalOpen && (
        <Suspense fallback={null}>
          <ExportReportModal
            open={exportModalOpen}
            volume={volume}
            activeView={activeView}
            ww={ww}
            wl={wl}
            invert={invert}
            colormap={colormap}
            projMode={projMode}
            slabMm={slabMm}
            cineFps={cineFps}
            anonymize={anonymize}
            anonymizationProfile={security.anonymizationProfile}
            role={security.role}
            maskData={segMaskRef.current?.data ?? null}
            measurements3D={measurements3D}
            lengths={lengths}
            angles={angles}
            cobbAngles={cobbAngles}
            recistMeasures={recistMeasures}
            rois={rois}
            probes={probes}
            textAnnotations={textAnnotations}
            segments={segments}
            comparisonDeltas={comparisonDeltas}
            snapshots={snapshots}
            keyImages={keyImages}
            onToggleAnonymize={() => setAnonymize((v) => !v)}
            onCaptureActiveSnapshot={handleCaptureActiveSnapshot}
            onAttachKeyImagesToSnapshots={handleAttachKeyImagesToSnapshots}
            onRemoveSnapshot={handleRemoveSnapshot}
            onCaptureActiveDataUrl={captureActiveDataUrl}
            onAudit={recordAudit}
            onClose={() => setExportModalOpen(false)}
          />
        </Suspense>
      )}

      {hasStudy && advanced3DModalOpen && (
        <Suspense fallback={null}>
          <Advanced3DModal
            open={advanced3DModalOpen}
            volume={volume}
            currentPos={pos}
            ww={ww}
            wl={wl}
            maskData={segMaskRef.current?.data ?? null}
            segments={segments}
            measurements3D={measurements3D}
            onChangeMeasurements3D={setMeasurements3D}
            onJumpToVoxel={(pt) => setPos(pt)}
            onEnsureMask={() => ensureSegMask(volume).data}
            onEnable3D={() => {
              handleEnable3D(layout === 'mprStrip' ? 'quad' : layout);
            }}
            onMaskMutated={() => {
              if (!segMaskRef.current) {
                ensureSegMask(volume);
              }
              if (segMaskRef.current) {
                segMaskRef.current.version += 1;
              }
              setSegMaskVersion((v) => v + 1);
            }}
            onAudit={recordAudit}
            onClose={() => setAdvanced3DModalOpen(false)}
          />
        </Suspense>
      )}

      {hasStudy && aiQuantModalOpen && (
        <Suspense fallback={null}>
          <AiQuantModal
            open={aiQuantModalOpen}
            volume={volume}
            maskData={segMaskRef.current?.data ?? null}
            segments={segments}
            findings={aiFindings}
            onChangeFindings={setAiFindings}
            onJumpToVoxel={(pt) => {
              setPos(pt);
              setAiQuantModalOpen(false);
            }}
            onAudit={recordAudit}
            onClose={() => setAiQuantModalOpen(false)}
          />
        </Suspense>
      )}

      {libraryModalOpen && (
        <Suspense fallback={null}>
          <StudyLibraryModal
            open={libraryModalOpen}
            hasActiveStudy={hasStudy}
            anonymize={anonymize}
            anonymizationProfile={security.anonymizationProfile}
            role={security.role}
            vaultLocked={security.encryptionEnabled && !isVaultUnlocked(security)}
            onClose={() => setLibraryModalOpen(false)}
            onOpenStudy={async (studyUid) => {
              await handleOpenStudyFromLibrary(studyUid);
              setLibraryModalOpen(false);
            }}
            onSaveCurrentStudy={handleSaveCurrentToLibrary}
            onAudit={recordAudit}
            onRequestUnlock={() => handleLockSession('vault')}
          />
        </Suspense>
      )}

      {dicomWebModalOpen && (
        <Suspense fallback={null}>
          <DicomWebModal
            open={dicomWebModalOpen}
            role={security.role}
            onImportFiles={(files, sourceLabel) => {
              setDicomWebModalOpen(false);
              void handleFilesSelected(files, { sourceLabel });
            }}
            onAudit={recordAudit}
            onClose={() => setDicomWebModalOpen(false)}
          />
        </Suspense>
      )}

      {securityHubOpen && (
        <Suspense fallback={null}>
          <SecurityHubModal
            open={securityHubOpen}
            initialTab={securityHubTab}
            lang={lang}
            onChangeLang={handleChangeLang}
            highContrast={highContrast}
            onToggleHighContrast={() => setHighContrast((v) => !v)}
            security={security}
            onChangeSecurity={handleChangeSecurity}
            onLockNow={() => {
              setSecurityHubOpen(false);
              handleLockSession('manual');
            }}
            hangingRules={hangingRules}
            onChangeHangingRules={setHangingRules}
            hpAutoApply={hpAutoApply}
            onChangeHpAutoApply={setHpAutoApply}
            shortcuts={shortcuts}
            onChangeShortcuts={setShortcuts}
            auditLog={auditLog}
            onAudit={recordAudit}
            onClose={() => setSecurityHubOpen(false)}
          />
        </Suspense>
      )}

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            open={commandPaletteOpen}
            commands={paletteCommands}
            onClose={() => setCommandPaletteOpen(false)}
            onOpenHelpFeature={(fid, q) => {
              setCommandPaletteOpen(false);
              openHelpCatalog(fid, q ?? '');
            }}
          />
        </Suspense>
      )}

      {helpCatalogOpen && (
        <Suspense fallback={null}>
          <HelpCatalogModal
            open={helpCatalogOpen}
            hasStudy={hasStudy}
            initialQuery={helpCatalogInitialQuery}
            initialFeatureId={helpCatalogFeatureId}
            actions={featureActions}
            onClose={() => setHelpCatalogOpen(false)}
            onOpenCommandSearch={() => {
              setHelpCatalogOpen(false);
              setCommandPaletteOpen(true);
            }}
          />
        </Suspense>
      )}

      {onboardingOpen && (
        <Suspense fallback={null}>
          <OnboardingModal
            open={onboardingOpen}
            lang={lang}
            onClose={() => setOnboardingOpen(false)}
            onOpenFiles={() => fileInputRef.current?.click()}
            onOpenLibrary={() => setLibraryModalOpen(true)}
            onOpenFullCatalog={() => openHelpCatalog()}
          />
        </Suspense>
      )}

      {locked && (
        <LockScreenOverlay
          open={locked}
          lang={lang}
          security={security}
          reason={lockReason}
          onUnlock={() => {
            setLocked(false);
            recordAudit('SESSION_UNLOCK', 'Sesión desbloqueada');
          }}
          onCloseSessionAndClear={handleCloseSessionAndClear}
        />
      )}

      {optionsModalOpen && (
        <Suspense fallback={null}>
          <OptionsModal
            open={optionsModalOpen}
            activeTab={optionsTab}
            prefs={prefs}
            customPresets={customPresets}
            onSaveCustomPresets={handleSaveCustomPresets}
            auditLog={auditLog}
            onClearAuditLog={handleClearAuditLog}
            onTabChange={setOptionsTab}
            onUpdatePrefs={updatePrefs}
            onResetPrefs={handleResetPrefs}
            onToggleFocusMode={handleToggleFocusMode}
            isFocusMode={isFocusMode}
            onOpenFullCatalog={() => {
              setOptionsModalOpen(false);
              openHelpCatalog();
            }}
            onClose={() => setOptionsModalOpen(false)}
          />
        </Suspense>
      )}

      {weasisModalOpen && (
        <Suspense fallback={null}>
          <WeasisToolsModal
            open={weasisModalOpen}
            initialTab={weasisModalTab}
            onClose={() => setWeasisModalOpen(false)}
            hasStudy={hasStudy}
            volume={volume}
            pos={pos}
            ww={ww}
            wl={wl}
            activePlane={activeView === 'volume' ? 'axial' : activeView}
            loadedSeries={loadedSeries}
            activeSeriesUid={activeSeriesUid}
            anonymize={anonymize}
            anonymizationProfile={security.anonymizationProfile}
            keyImages={keyImages}
            onToggleKeyImage={handleToggleKeyImage}
            onDeleteKeyImage={(id) => setKeyImages((prev) => prev.filter((k) => k.id !== id))}
            onJumpKeyImage={(ki) => {
              setWindowMode('tabs');
              setActiveView(ki.view);
              setWW(ki.ww);
              setWL(ki.wl);
              const d = getPlaneDims(volume, ki.view);
              setPos((cur) => ({ ...cur, [d.axis]: Math.max(0, Math.min(d.maxSlice, ki.slice)) }));
              setWeasisModalOpen(false);
            }}
            onUpdateKeyImageNote={(id, note) =>
              setKeyImages((prev) => prev.map((k) => (k.id === id ? { ...k, note } : k)))
            }
            importedSrDocs={importedSrDocs}
            importedRtRois={importedRtRois}
            existingMask={segMaskRef.current?.data ?? null}
            nextSegmentId={segments.reduce((m, s) => Math.max(m, s.id), 0) + 1}
            onCompanionImported={handleCompanionImported}
            onToggleRtRoiVisible={(roiId) =>
              setImportedRtRois((prev) =>
                prev.map((r) => (r.id === roiId ? { ...r, visible: !r.visible } : r))
              )
            }
            onRasterizeRtRoi={(roi) => {
              void handleRasterizeRtRoi(roi);
            }}
            onClearSrDocs={() => setImportedSrDocs([])}
            cine4DPlaying={cine4DPlaying}
            cine4DFps={cine4DFps}
            cine4DPhaseUids={cine4DPhaseUids}
            cine4DPhaseIdx={cine4DPhaseIdx}
            onCine4DPlayingChange={setCine4DPlaying}
            onCine4DFpsChange={setCine4DFps}
            onCine4DPhaseUidsChange={setCine4DPhaseUids}
            onCine4DPhaseIdxChange={setCine4DPhaseIdx}
            onSelectSeriesSync={handleSelectSeriesSync}
            petSuvParams={petSuvParams}
            onPetSuvParamsChange={setPetSuvParams}
            rois={rois}
            lengths={lengths}
            angles={angles}
            cobbAngles={cobbAngles}
            recistMeasures={recistMeasures}
            probes={probes}
            textAnnotations={textAnnotations}
            shutterBoxes={shutterBoxes}
            onDeleteShutter={(id) => setShutterBoxes((prev) => prev.filter((s) => s.id !== id))}
            onImportXmlBundle={handleImportXmlBundle}
            onOpenDicomFiles={(files) => {
              void handleFilesSelected(files, { openInNewWindow: hasStudy, sourceLabel: 'Dicomizer' });
            }}
            onAttachKeyImagesToReport={() => {
              const added = handleAttachKeyImagesToSnapshots();
              setWeasisModalOpen(false);
              setExportModalOpen(true);
              if (added > 0) showToast(`${added} imagen(es) clave añadidas al informe PDF`);
            }}
            onOpenExportModal={() => setExportModalOpen(true)}
            onAudit={recordAudit}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
