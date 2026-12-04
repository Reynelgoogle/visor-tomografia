import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  Box,
  ChevronLeft,
  ChevronRight,
  Compass,
  Contrast,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  Minimize2,
  Move,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Pipette,
  Play,
  Ruler,
  Search,
  SquareDashed,
  Sun,
  Trash2,
  Triangle,
  Upload
} from 'lucide-react';
import { ingestDicomFiles, type DicomLoadProgress } from './dicom/dicomLoader';
import { generatePhantomVolume, type PhantomId } from './dicom/phantoms';
import { DesktopMenuBar, type TopMenuGroup } from './components/DesktopMenuBar';
import { DicomTagsModal } from './components/DicomTagsModal';
import { ExportReportModal } from './components/ExportReportModal';
import { OptionsModal, type OptionsModalTab } from './components/OptionsModal';
import { SegmentationPanel } from './components/SegmentationPanel';
import { Viewport2D } from './components/Viewport2D';
import { Viewport3D } from './components/Viewport3D';
import type {
  AngleMeasurement,
  Camera3DState,
  ClipBox,
  ColorMapId,
  HuProbe,
  LayoutMode,
  LengthMeasurement,
  LoadedSeries,
  MprProjectionMode,
  Plane2D,
  RenderMode3D,
  RoiMeasurement,
  SegmentItem,
  SegmentPresetId,
  Settings3D,
  Tool3DMode,
  ToolMode,
  TransferPreset3DId,
  ViewName,
  Viewport2DTransformState,
  VolumeData
} from './types/dicom';
import {
  COLORMAP_OPTIONS,
  TRANSFER_PRESETS_3D,
  WINDOW_PRESETS,
  tissueNameFromHU
} from './utils/colormaps';
import { getPlaneDims, sampleVoxel } from './utils/mprEngine';
import { getHoverVoxelInfo, subscribeHoverVoxel } from './utils/cursorProbeStore';
import {
  applyLassoSculpt3D,
  clearAllSegmentsFromMask,
  clearSegmentFromMask,
  createSegmentationMask,
  MAX_SEGMENTS,
  removeScannerTable3D,
  restoreAllSculptCuts,
  runRegionGrowing3D,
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

    return (
      <section className="space-y-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Densidad bajo el cursor
        </h2>
        <div className="p-3 rounded-md bg-[#07090D] border border-slate-800/90 space-y-1">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-bold text-slate-100">
              {Math.round(readoutVoxel.hu)}
            </span>
            <span className="font-mono text-xs text-slate-400">HU</span>
            <span className="ml-auto text-xs text-cyan-400 font-medium truncate">
              {tissueNameFromHU(readoutVoxel.hu)}
            </span>
          </div>
          <div className="font-mono text-[11px] text-slate-400">
            x {(readoutVoxel.x * volume.spx).toFixed(1)} · y {(readoutVoxel.y * volume.spy).toFixed(1)} · z{' '}
            {(readoutVoxel.z * volume.spz).toFixed(1)} mm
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
        className="hidden md:inline-flex items-baseline gap-1 px-2 font-mono text-[11px] text-slate-300 whitespace-nowrap shrink-0"
        title="Densidad HU bajo el cursor"
      >
        <strong className="font-semibold text-slate-100">{Math.round(hu)}</strong>
        <span className="text-[10px] text-slate-500">HU</span>
      </span>
    );
  }
);

export function App() {
  const [prefs, setPrefs] = useState<AppPreferences>(() => loadPreferences());
  const [phantomId, setPhantomId] = useState<PhantomId>(() => prefs.defaultPhantom);
  const [volume, setVolume] = useState<VolumeData>(() =>
    generatePhantomVolume(prefs.defaultPhantom)
  );
  const [loadedSeries, setLoadedSeries] = useState<LoadedSeries[]>([]);
  const [activeSeriesUid, setActiveSeriesUid] = useState<string | null>(null);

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
  const [showCrosshairs, setShowCrosshairs] = useState<boolean>(() => prefs.showCrosshairsDefault);

  const [tool, setTool] = useState<ToolMode>('explore');
  const [roiShape, setRoiShape] = useState<'rect' | 'ellipse'>(() => prefs.defaultRoiShape);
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
    preset: prefs.defaultPhantom === 'abdomen' ? 'viscera' : 'bone',
    thresholdHU: prefs.defaultPhantom === 'abdomen' ? 35 : 180,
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
  const [showBaseVolume, setShowBaseVolume] = useState<boolean>(true);
  const [showSegOverlay2D, setShowSegOverlay2D] = useState<boolean>(
    () => prefs.showSegOverlay2DDefault
  );
  const [isolatedSegId, setIsolatedSegId] = useState<number | null>(null);
  const [segNotice, setSegNotice] = useState<string | null>(null);

  const [lengths, setLengths] = useState<LengthMeasurement[]>([]);
  const [angles, setAngles] = useState<AngleMeasurement[]>([]);
  const [rois, setRois] = useState<RoiMeasurement[]>([]);
  const [probes, setProbes] = useState<HuProbe[]>([]);
  const seqRef = useRef<number>(1);
  const annotationOrderRef = useRef<Array<{ kind: 'l' | 'a' | 'r' | 'p'; id: number }>>([]);

  const [loadProgress, setLoadProgress] = useState<DicomLoadProgress | null>(null);
  const [loadMessage, setLoadMessage] = useState<string>(
    'Arrastra archivos DICOM, carpetas o paquetes .zip aquí. Procesamiento 100% local.'
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState<boolean>(false);

  const [tagsModalOpen, setTagsModalOpen] = useState<boolean>(false);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [optionsModalOpen, setOptionsModalOpen] = useState<boolean>(false);
  const [optionsTab, setOptionsTab] = useState<OptionsModalTab>('preferences');
  const [clipExpanded, setClipExpanded] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number>(0);
  const prevPanelsRef = useRef<{ left: boolean; right: boolean }>({ left: true, right: true });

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

  // Stable callbacks so React.memo on Viewport2D & Viewport3D skips cross-viewport re-renders
  const handleActivate2D = useCallback((plane: Plane2D) => setActiveView(plane), []);
  const handleToggleExpand2D = useCallback(
    (plane: Plane2D) =>
      setLayout((cur) => (cur === plane ? (enabled3DRef.current ? 'quad' : 'mprStrip') : plane)),
    []
  );
  const handleWindowChange = useCallback((nextWW: number, nextWL: number) => {
    setWW(Math.max(1, Math.min(3000, nextWW)));
    setWL(Math.max(-1024, Math.min(1400, nextWL)));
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
  const handleActivate3D = useCallback(() => setActiveView('volume'), []);
  const handleToggleExpand3D = useCallback(
    () => setLayout((cur) => (cur === 'volume' ? 'quad' : 'volume')),
    []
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

  // Refs for latest segmentation params so handleSegmentSeed keeps a stable reference for React.memo
  const segParamsRef = useRef({
    volume,
    segments,
    segPreset,
    segToleranceHU,
    segMaxRadiusMm,
    clipBox
  });
  segParamsRef.current = {
    volume,
    segments,
    segPreset,
    segToleranceHU,
    segMaxRadiusMm,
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
        seedHU: res.seedHU
      };

      setSegments((prev) => [...prev, item]);
      setSegMaskVersion(mask.version);
      const volText = res.volumeMl < 10 ? res.volumeMl.toFixed(2) : res.volumeMl.toFixed(1);
      setSegNotice(
        res.capped
          ? `${name}: ${volText} mL (límite alcanzado; reduce tolerancia o radio).`
          : `${name}: ${volText} mL · semilla ${Math.round(res.seedHU)} HU`
      );
    },
    [ensureSegMask]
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
  }, []);

  const handleClearAllSegs = useCallback(() => {
    const mask = segMaskRef.current;
    if (mask) {
      clearAllSegmentsFromMask(mask);
      setSegMaskVersion(mask.version);
    }
    setSegments([]);
    setIsolatedSegId(null);
    setShowBaseVolume(true);
    setSegNotice(null);
  }, []);

  const applyVolume = useCallback((nextVol: VolumeData) => {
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
    setShowBaseVolume(true);
    setSegNotice(null);
    annotationOrderRef.current = [];
    setLengths([]);
    setAngles([]);
    setRois([]);
    setProbes([]);
    setObliqueDeg(0);

    // Pick smart 3D preset based on phantom or study description.
    // The canonical "3D CT" look is a shaded bone surface, so bone is the
    // default; lung/angio/viscera remain one click away in the 3D panel.
    const desc = `${nextVol.meta.study} ${nextVol.meta.series}`.toLowerCase();
    if (nextVol.meta.phantomId === 'abdomen' || desc.includes('abdo') || desc.includes('renal') || desc.includes('pelv')) {
      setSettings3D((prev) => ({ ...prev, preset: 'viscera', thresholdHU: 35, contrastScale: 1 }));
    } else if (nextVol.meta.isSynthetic) {
      // Demo phantoms default to the canonical bone surface view.
      setSettings3D((prev) => ({ ...prev, preset: 'bone', thresholdHU: 180, contrastScale: 1 }));
    } else if (desc.includes('angio') || desc.includes('cta')) {
      setSettings3D((prev) => ({ ...prev, preset: 'angio', thresholdHU: 115, contrastScale: 1 }));
    } else {
      setSettings3D((prev) => ({ ...prev, preset: 'bone', thresholdHU: 180, contrastScale: 1 }));
    }
  }, []);

  const handleSelectPhantom = useCallback(
    (id: PhantomId) => {
      setPhantomId(id);
      setLoadedSeries([]);
      setActiveSeriesUid(null);
      setLoadError(null);
      setLoadMessage('Volumen sintético anatómico activo para demostración y pruebas.');
      applyVolume(generatePhantomVolume(id));
    },
    [applyVolume]
  );

  const handleFilesSelected = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setLoadError(null);
    setCinePlaying(false);
    try {
      const result = await ingestDicomFiles(files, (p) => setLoadProgress(p));
      setLoadProgress(null);

      if (result.series.length === 0) {
        setLoadError(
          result.warnings[0] ||
            'No se encontraron cortes DICOM compatibles en los archivos seleccionados.'
        );
        return;
      }

      setLoadedSeries(result.series);
      const primary = result.series[0];
      setActiveSeriesUid(primary.seriesUid);
      applyVolume(primary.volume);

      const warnText =
        result.warnings.length > 0
          ? ` (${result.warnings.length} aviso(s): ${result.warnings[0]})`
          : '';
      setLoadMessage(
        `${result.series.length} serie(s) cargadas · Activa: ${primary.sliceCount} cortes (${primary.cols}×${primary.rows})${warnText}`
      );
    } catch (err) {
      setLoadProgress(null);
      setLoadError(err instanceof Error ? err.message : 'Error al procesar los archivos DICOM.');
    }
  };

  const handleSelectSeries = (s: LoadedSeries) => {
    setActiveSeriesUid(s.seriesUid);
    applyVolume(s.volume);
    setLoadMessage(`Serie activa: ${s.seriesDesc} · ${s.sliceCount} cortes (${s.cols}×${s.rows})`);
  };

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
    setWW(Math.min(3000, Math.round(range)));
    setWL(Math.round((volume.huMax + volume.huMin) / 2));
  }, [volume.huMax, volume.huMin]);

  const handleClearAllAnnotations = useCallback(() => {
    annotationOrderRef.current = [];
    setLengths([]);
    setAngles([]);
    setRois([]);
    setProbes([]);
  }, []);

  const handleDeleteLastAnnotation = useCallback(() => {
    const last = annotationOrderRef.current.pop();
    if (!last) return;
    if (last.kind === 'l') setLengths((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 'a') setAngles((prev) => prev.filter((x) => x.id !== last.id));
    else if (last.kind === 'r') setRois((prev) => prev.filter((x) => x.id !== last.id));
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
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      showToast('Pantalla completa no disponible en este entorno');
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
    setTransforms({
      axial: { ...DEFAULT_TRANSFORM },
      coronal: { ...DEFAULT_TRANSFORM },
      sagital: { ...DEFAULT_TRANSFORM }
    });
    setClipBox(DEFAULT_CLIP_BOX);
    setCamera3D(DEFAULT_CAMERA);
    showToast('Vistas y parámetros restablecidos');
  }, [volume, showToast]);

  const handleDownloadActivePng = useCallback(() => {
    const dataUrl =
      activeView === 'volume'
        ? capture3DRef.current?.()
        : capture2DRefs.current[activeView]?.();
    if (!dataUrl) {
      showToast('No se pudo capturar la vista activa');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `tomografia-${activeView}-${Date.now()}.png`;
    a.click();
    showToast(`Captura PNG (${activeView}) guardada`);
  }, [activeView, showToast]);

  const handleCopyReportSummary = useCallback(async () => {
    const lines = [
      `RESUMEN DE ESTUDIO · ${volume.meta.patient}`,
      `Estudio: ${volume.meta.study} · Serie: ${volume.meta.series}`,
      `Modalidad: ${volume.meta.modality} · Matriz: ${volume.nx}×${volume.ny}×${volume.nz}`,
      `Vóxel: ${volume.spx.toFixed(2)}×${volume.spy.toFixed(2)}×${volume.spz.toFixed(2)} mm`,
      `Ventana: WW ${Math.round(ww)} / WL ${Math.round(wl)} HU`,
      `Mediciones: ${lengths.length} longitudes, ${angles.length} ángulos, ${rois.length} ROI, ${probes.length} sondas`,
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
  }, [volume, ww, wl, lengths.length, angles.length, rois.length, probes.length, segments, showToast]);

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
        openOptions('shortcuts');
        return;
      }
      if (ev.key === 'F11') {
        ev.preventDefault();
        void handleToggleFullscreen();
        return;
      }

      if (ev.key === 'Escape') {
        if (optionsModalOpen) setOptionsModalOpen(false);
        else if (tagsModalOpen) setTagsModalOpen(false);
        else if (exportModalOpen) setExportModalOpen(false);
        else if (tool3D !== 'orbit') setTool3D('orbit');
        else setLayout(enabled3DRef.current ? 'quad' : 'mprStrip');
        return;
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

      if (isEditing || ev.altKey || optionsModalOpen || tagsModalOpen || exportModalOpen) return;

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
    tagsModalOpen,
    exportModalOpen,
    optionsModalOpen,
    tool3D,
    openOptions,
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

  const totalAnnotations = lengths.length + angles.length + rois.length + probes.length;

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
    if (v === 'volume' && !enabled3D) return false;
    if (layout === 'quad' || layout === 'threePlusOne') return true;
    if (layout === 'mprStrip') return v !== 'volume';
    return layout === v;
  };

  const toolButtons: Array<{ id: ToolMode; label: string; icon: React.ReactNode; hint: string }> = [
    { id: 'explore', label: 'Explorar', icon: <Crosshair className="w-4 h-4" />, hint: 'Mover cursor MPR sincronizado' },
    { id: 'window', label: 'Ventana', icon: <Contrast className="w-4 h-4" />, hint: 'Arrastra ↔ WW / ↕ WL' },
    { id: 'measure', label: 'Regla', icon: <Ruler className="w-4 h-4" />, hint: 'Distancia en mm (2 clics)' },
    { id: 'angle', label: 'Ángulo', icon: <Triangle className="w-4 h-4" />, hint: 'Ángulo de 3 puntos (°)' },
    { id: 'roi', label: 'ROI', icon: <SquareDashed className="w-4 h-4" />, hint: 'Media ± DE HU y área mm²' },
    { id: 'probe', label: 'Sonda HU', icon: <Activity className="w-4 h-4" />, hint: 'Fijar marcador HU puntual' },
    { id: 'segment', label: 'Aislar', icon: <Pipette className="w-4 h-4" />, hint: 'Aislar órgano o vaso por clic (Region Growing 3D)' },
    { id: 'pan', label: 'Desplazar', icon: <Move className="w-4 h-4" />, hint: 'Mover imagen' },
    { id: 'zoom', label: 'Zoom', icon: <Search className="w-4 h-4" />, hint: 'Arrastra ↕ o Ctrl+rueda' }
  ];

  const handle3DPreset = useCallback((presetId: TransferPreset3DId) => {
    const meta = TRANSFER_PRESETS_3D.find((p) => p.id === presetId);
    setSettings3D((prev) => ({
      ...prev,
      renderMode:
        prev.renderMode === 'mip' || prev.renderMode === 'minip' || prev.renderMode === 'drr'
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
            label: 'Abrir carpeta DICOM…',
            shortcut: 'Ctrl+Shift+O',
            onSelect: () => folderInputRef.current?.click()
          },
          {
            type: 'submenu',
            id: 'samples',
            label: 'Estudios de prueba',
            items: (
              [
                { id: 'craneo', label: 'Cráneo CT' },
                { id: 'torax', label: 'Tórax CT' },
                { id: 'abdomen', label: 'Abdomen CT' }
              ] as Array<{ id: PhantomId; label: string }>
            ).map((ph) => ({
              type: 'item',
              id: `phantom-${ph.id}`,
              label: ph.label,
              radio: true,
              checked: volume.meta.isSynthetic && phantomId === ph.id,
              onSelect: () => handleSelectPhantom(ph.id)
            }))
          },
          { type: 'separator' },
          {
            type: 'item',
            id: 'dicom-tags',
            label: 'Metadatos DICOM…',
            shortcut: 'Ctrl+I',
            onSelect: () => setTagsModalOpen(true)
          },
          {
            type: 'item',
            id: 'save-png',
            label: 'Guardar PNG de vista activa',
            shortcut: 'Ctrl+S',
            onSelect: handleDownloadActivePng
          },
          {
            type: 'item',
            id: 'export-report',
            label: 'Exportar informe y capturas…',
            shortcut: 'Ctrl+E',
            onSelect: () => setExportModalOpen(true)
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
              }
            ]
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
            items: WINDOW_PRESETS.map((p) => ({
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
            label: 'Restablecer inclinación oblicua (0°)',
            disabled: obliqueDeg === 0,
            onSelect: () => setObliqueDeg(0)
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
            id: 'tool-probe',
            label: 'Sonda HU puntual',
            shortcut: 'P',
            radio: true,
            checked: tool === 'probe',
            onSelect: () => setTool('probe')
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
        id: 'options',
        label: 'Opciones',
        items: [
          {
            type: 'item',
            id: 'opt-prefs',
            label: 'Preferencias del visor…',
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
            id: 'opt-support',
            label: 'Autor, redes sociales y donaciones…',
            onSelect: () => openOptions('credits')
          }
        ]
      },
      {
        id: 'help',
        label: 'Ayuda',
        items: [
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
      volume.meta.isSynthetic,
      phantomId,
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
      tool,
      roiShape,
      enabled3D,
      settings3D.renderMode,
      settings3D.preset,
      settings3D.autoSpin,
      settings3D.showCrosshairs,
      settings3D.showClipBox,
      settings3D.highQuality,
      tool3D,
      handleDownloadActivePng,
      openOptions,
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
      handleSelectPhantom
    ]
  );

  const sidebarSizes = SIDEBAR_WIDTH_PX[prefs.sidebarWidth];
  const studyTitleBarLabel = `${volume.meta.patient} · ${volume.meta.study} (${volume.nx}×${volume.ny}×${volume.nz})`;

  return (
    <div
      className="flex flex-col h-dvh min-h-0 bg-[#07090D] text-slate-100 select-none"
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

      {/* ======= Native Windows-Style Top Menu Bar ======= */}
      <DesktopMenuBar
        menus={desktopMenus}
        studyLabel={studyTitleBarLabel}
        onQuickOpenCredits={() => openOptions('credits')}
      />

      {/* ======= Compact Quick-Access Toolbar (Deduplicated) ======= */}
      {showToolbar && (
        <header className="flex items-center gap-1.5 px-2.5 py-1 bg-[#0E1118] border-b border-slate-800/90 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={handleToggleLeftPanel}
            title={showLeftPanel ? 'Ocultar panel izquierdo (Ctrl+B)' : 'Mostrar panel izquierdo (Ctrl+B)'}
            className={`p-1.5 rounded-md border transition-colors shrink-0 ${
              showLeftPanel
                ? 'border-slate-800 bg-slate-900/50 text-slate-300 hover:text-slate-100'
                : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
            }`}
            aria-label={showLeftPanel ? 'Ocultar panel izquierdo' : 'Mostrar panel izquierdo'}
          >
            {showLeftPanel ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </button>

          <div className="h-5 w-px bg-slate-800 mx-0.5 shrink-0" />

          <nav className="flex items-center gap-1 shrink-0" aria-label="Herramientas de medición y navegación">
            {toolButtons.map((tb) => {
              const active = tool === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  title={tb.hint}
                  onClick={() => setTool(tb.id)}
                  className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/60'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {tb.icon}
                  <span className="hidden xl:inline">{tb.label}</span>
                </button>
              );
            })}
            {tool === 'roi' && (
              <button
                type="button"
                onClick={() => setRoiShape((s) => (s === 'ellipse' ? 'rect' : 'ellipse'))}
                title="Alternar ROI Elíptica / Rectangular"
                className="px-2 py-1.5 rounded-md text-[11px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 whitespace-nowrap shrink-0"
              >
                {roiShape === 'ellipse' ? 'Elipse' : 'Rect'}
              </button>
            )}
          </nav>

          <div className="h-5 w-px bg-slate-800 mx-0.5 shrink-0" />

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setCinePlaying((p) => !p)}
              title="Reproducir / Pausar Cine (Espacio)"
              className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                cinePlaying
                  ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
              }`}
            >
              {cinePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden 2xl:inline">Cine</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCrosshairs((v) => !v)}
              title="Mostrar / ocultar líneas de referencia MPR (L)"
              className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                showCrosshairs
                  ? 'bg-slate-800 border-slate-700 text-slate-200'
                  : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              {showCrosshairs ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden 2xl:inline">Líneas</span>
            </button>

            <button
              type="button"
              onClick={() => setInvert((v) => !v)}
              title="Invertir escala de grises (I)"
              className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                invert
                  ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Invertir</span>
            </button>
          </div>

          <div className="flex-1" />

          {!showRightPanel && <CursorTelemetryCompact volume={volume} pos={pos} />}

          {/* Layout Selector */}
          <div className="flex items-center gap-1 p-0.5 bg-[#07090D] border border-slate-800 rounded-md shrink-0">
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
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  layout === item.id
                    ? item.needs3D
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Primary Open CTA (single visible place in main UI; folder & ZIP also in Archivo menu) */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Abrir archivos DICOM o paquete .zip (Ctrl+O)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Abrir DICOM</span>
          </button>

          <div className="h-5 w-px bg-slate-800 mx-0.5 shrink-0" />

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
                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:text-slate-100'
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
                ? 'border-slate-800 bg-slate-900/50 text-slate-300 hover:text-slate-100'
                : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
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

      {/* ======= Main Workstation Split Console ======= */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 relative">
        {/* Left Panel: Study, Series, Window & MPR */}
        {showLeftPanel && (
          <aside
            className={`w-full ${sidebarSizes.left} shrink-0 bg-[#0E1118] border-b lg:border-b-0 lg:border-r border-slate-800/90 overflow-y-auto thin-scroll p-3.5 space-y-5 order-2 lg:order-1`}
          >
            {/* Study Metadata */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Estudio activo
                </h2>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10.5px] text-cyan-400">
                    {volume.meta.modality} · {volume.meta.isSynthetic ? 'Prueba' : 'Local'}
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleLeftPanel}
                    title="Ocultar panel izquierdo (Ctrl+B)"
                    className="hidden lg:inline-flex p-0.5 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800/80 transition-colors"
                    aria-label="Ocultar panel izquierdo"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1 text-xs border-t border-b border-slate-800/80 py-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Paciente</span>
                  <span className="font-medium text-slate-200 text-right truncate">{volume.meta.patient}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Estudio</span>
                  <span className="text-slate-300 text-right truncate">{volume.meta.study}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Matriz</span>
                  <span className="font-mono text-slate-300">
                    {volume.nx}×{volume.ny}×{volume.nz}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Vóxel</span>
                  <span className="font-mono text-slate-300">
                    {volume.spx.toFixed(2)}×{volume.spy.toFixed(2)}×{volume.spz.toFixed(2)} mm
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Adquisición</span>
                  <span className="font-mono text-slate-400">
                    {volume.meta.kvp} · {volume.meta.tubeCurrent}
                  </span>
                </div>
              </div>

              {loadProgress && (
                <div className="p-2.5 rounded-md bg-[#141923] border border-cyan-500/40 space-y-1.5">
                  <div className="text-[11px] text-cyan-300 font-medium">{loadProgress.message}</div>
                  <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 transition-all"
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
                <div className="p-2.5 rounded-md bg-rose-950/50 border border-rose-500/40 text-[11px] text-rose-200 leading-relaxed">
                  {loadError}
                </div>
              )}

              <p className="text-[11px] text-slate-400 leading-relaxed">{loadMessage}</p>

            {/* Loaded Multi-Series List */}
            {loadedSeries.length > 0 && (
              <div className="space-y-1 pt-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Series del estudio ({loadedSeries.length})
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto thin-scroll">
                  {loadedSeries.map((s) => (
                    <button
                      key={s.seriesUid}
                      type="button"
                      onClick={() => handleSelectSeries(s)}
                      className={`w-full text-left px-2.5 py-1.5 rounded border text-xs transition-colors ${
                        activeSeriesUid === s.seriesUid
                          ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-200'
                          : 'bg-[#141923] border-slate-800 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-medium truncate">
                        #{s.seriesNumber} · {s.seriesDesc}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        {s.modality} · {s.sliceCount} cortes · {s.cols}×{s.rows}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Window / Level & 2D LUT */}
          <section className="space-y-2.5 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ventana HU (WW / WL)
              </h2>
              <button
                type="button"
                onClick={handleAutoWindow}
                className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium"
              >
                Auto
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {WINDOW_PRESETS.map((p) => {
                const active = Math.round(ww) === p.ww && Math.round(wl) === p.wl;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setWW(p.ww);
                      setWL(p.wl);
                    }}
                    className={`px-1.5 py-1.5 rounded text-[11px] font-medium border truncate transition-colors ${
                      active
                        ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-300'
                        : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                    title={`${p.label}: WW ${p.ww} / WL ${p.wl}`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <label htmlFor="rngWW" className="text-slate-300">Ancho (WW)</label>
                  <span className="font-mono text-cyan-400">{Math.round(ww)} HU</span>
                </div>
                <input
                  id="rngWW"
                  type="range"
                  min={1}
                  max={3000}
                  value={ww}
                  onChange={(e) => setWW(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <label htmlFor="rngWL" className="text-slate-300">Nivel (WL)</label>
                  <span className="font-mono text-cyan-400">{Math.round(wl)} HU</span>
                </div>
                <input
                  id="rngWL"
                  type="range"
                  min={-1024}
                  max={1400}
                  value={wl}
                  onChange={(e) => setWL(Number(e.target.value))}
                  className="w-full clinical-range"
                />
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400 mb-1">Mapa de color 2D (LUT)</div>
              <div className="grid grid-cols-5 gap-1">
                {COLORMAP_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setColormap(c.id)}
                    className={`px-1 py-1 rounded text-[10px] font-medium border truncate transition-colors ${
                      colormap === c.id
                        ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-300'
                        : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* MPR Projection & Oblique & Slices */}
          <section className="space-y-2.5 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                MPR y Proyección Slab
              </h2>
            </div>

            <div className="grid grid-cols-4 gap-1 p-0.5 bg-[#07090D] border border-slate-800 rounded-md">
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
                  className={`py-1 rounded text-[11px] font-medium transition-colors ${
                    projMode === m.id
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {projMode !== 'thin' && (
              <div>
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-300">Espesor Slab</span>
                  <span className="font-mono text-cyan-400">{slabMm.toFixed(0)} mm</span>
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

            <div>
              <div className="flex justify-between text-xs mb-0.5">
                <span className="text-slate-300">Inclinación Oblicua</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-cyan-400">{obliqueDeg.toFixed(0)}°</span>
                  {obliqueDeg !== 0 && (
                    <button
                      type="button"
                      onClick={() => setObliqueDeg(0)}
                      className="text-[10px] text-slate-400 hover:text-cyan-300 underline"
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

            <div className="space-y-1.5 pt-1">
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-pink-400 font-medium">Axial · Z</span>
                  <span className="font-mono text-slate-300">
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
                <div className="flex justify-between text-[11px]">
                  <span className="text-cyan-400 font-medium">Coronal · Y</span>
                  <span className="font-mono text-slate-300">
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
                <div className="flex justify-between text-[11px]">
                  <span className="text-lime-400 font-medium">Sagital · X</span>
                  <span className="font-mono text-slate-300">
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
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">Velocidad Cine</span>
                  <span className="font-mono text-slate-300">{cineFps} fps</span>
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
            className="hidden lg:flex items-center justify-center w-3 shrink-0 bg-[#0B0E14] hover:bg-cyan-500/15 border-r border-slate-800/80 text-slate-600 hover:text-cyan-300 transition-colors order-1"
          >
            <ChevronRight className="w-3 h-3" />
          </button>
        )}

        {/* Central 2D/3D Viewport Stage */}
        <main className="flex-1 min-w-0 min-h-[460px] lg:min-h-0 p-1.5 bg-[#07090D] relative order-1 lg:order-2 flex flex-col">
          {/* Show floating load progress when left panel is collapsed */}
          {!showLeftPanel && loadProgress && (
            <div className="mb-1.5 px-3 py-1.5 rounded-md bg-[#0E1118] border border-cyan-500/40 flex items-center gap-3 shrink-0">
              <span className="text-[11px] text-cyan-300 font-medium truncate">
                {loadProgress.message}
              </span>
              <div className="h-1.5 w-32 bg-slate-800 rounded-full overflow-hidden ml-auto shrink-0">
                <div
                  className="h-full bg-cyan-400 transition-all"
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
          {!showLeftPanel && loadError && (
            <div className="mb-1.5 px-3 py-1.5 rounded-md bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-200 flex items-center justify-between gap-2 shrink-0">
              <span className="truncate">{loadError}</span>
              <button
                type="button"
                onClick={() => setLoadError(null)}
                className="text-rose-300 hover:text-white shrink-0"
              >
                ×
              </button>
            </div>
          )}
          <div className={`flex-1 min-h-0 ${gridClassName}`}>
            {shouldRenderView('axial') && (
              <div className={layout === 'threePlusOne' ? 'lg:col-start-1 lg:row-start-1 min-h-0 flex' : 'min-h-0 flex'}>
                <div className="flex-1 min-h-0 flex [&>*]:flex-1">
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
                    showCrosshairs={showCrosshairs}
                    tool={tool}
                    roiShape={roiShape}
                    isActive={activeView === 'axial'}
                    isExpanded={isSingleView && layout === 'axial'}
                    transform={transforms.axial}
                    lengths={lengths}
                    angles={angles}
                    rois={rois}
                    probes={probes}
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
                    onSegmentSeed={handleSegmentSeed}
                    registerCapture={registerCapture2D}
                  />
                </div>
              </div>
            )}

            {shouldRenderView('coronal') && (
              <div className={layout === 'threePlusOne' ? 'lg:col-start-1 lg:row-start-2 min-h-0 flex' : 'min-h-0 flex'}>
                <div className="flex-1 min-h-0 flex [&>*]:flex-1">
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
                    showCrosshairs={showCrosshairs}
                    tool={tool}
                    roiShape={roiShape}
                    isActive={activeView === 'coronal'}
                    isExpanded={isSingleView && layout === 'coronal'}
                    transform={transforms.coronal}
                    lengths={lengths}
                    angles={angles}
                    rois={rois}
                    probes={probes}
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
                    onSegmentSeed={handleSegmentSeed}
                    registerCapture={registerCapture2D}
                  />
                </div>
              </div>
            )}

            {shouldRenderView('sagital') && (
              <div className={layout === 'threePlusOne' ? 'lg:col-start-1 lg:row-start-3 min-h-0 flex' : 'min-h-0 flex'}>
                <div className="flex-1 min-h-0 flex [&>*]:flex-1">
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
                    showCrosshairs={showCrosshairs}
                    tool={tool}
                    roiShape={roiShape}
                    isActive={activeView === 'sagital'}
                    isExpanded={isSingleView && layout === 'sagital'}
                    transform={transforms.sagital}
                    lengths={lengths}
                    angles={angles}
                    rois={rois}
                    probes={probes}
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
                    onSegmentSeed={handleSegmentSeed}
                    registerCapture={registerCapture2D}
                  />
                </div>
              </div>
            )}

            {shouldRenderView('volume') && (
              <div
                className={
                  layout === 'threePlusOne'
                    ? 'lg:col-start-2 lg:row-start-1 lg:row-span-3 min-h-0 flex'
                    : 'min-h-0 flex'
                }
              >
                <div className="flex-1 min-h-0 flex [&>*]:flex-1">
                  <Viewport3D
                    volume={volume}
                    pos={pos}
                    ww={ww}
                    wl={wl}
                    clipBox={clipBox}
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
                  />
                </div>
              </div>
            )}
          </div>

          {isDraggingFiles && (
            <div className="absolute inset-2 z-30 rounded-lg border-2 border-dashed border-cyan-400 bg-slate-950/85 grid place-items-center pointer-events-none">
              <div className="text-center space-y-1.5">
                <Upload className="w-8 h-8 text-cyan-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-100">
                  Suelta archivos DICOM, carpeta o archivo .zip aquí
                </p>
                <p className="text-xs text-slate-400">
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
            className="hidden lg:flex items-center justify-center w-3 shrink-0 bg-[#0B0E14] hover:bg-cyan-500/15 border-l border-slate-800/80 text-slate-600 hover:text-cyan-300 transition-colors order-3"
          >
            <ChevronLeft className="w-3 h-3" />
          </button>
        )}

        {/* Right Panel: Live HU Probe, 3D Reconstruction Studio & Measurements */}
        {showRightPanel && (
          <aside
            className={`w-full ${sidebarSizes.right} shrink-0 bg-[#0E1118] border-t lg:border-t-0 lg:border-l border-slate-800/90 overflow-y-auto thin-scroll p-3.5 space-y-5 order-3`}
          >
            <div className="relative">
              <button
                type="button"
                onClick={handleToggleRightPanel}
                title="Ocultar panel derecho (Ctrl+J)"
                aria-label="Ocultar panel derecho"
                className="hidden lg:inline-flex absolute right-0 -top-0.5 p-0.5 rounded text-slate-500 hover:text-slate-200 hover:bg-slate-800/80 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              {/* Live Voxel HU Readout (subscribed independently so hover never re-renders viewports) */}
              <CursorTelemetry volume={volume} pos={pos} />
            </div>

            {/* 3D Reconstruction Studio (On-Demand to keep startup fast) */}
            <section className="space-y-3 pt-2 border-t border-slate-800/80">
              <div className="flex items-center justify-between gap-1.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <Box className="w-3.5 h-3.5" />
                  Estudio 3D (WebGL2)
                </h2>
                {enabled3D && (
                  <span className="font-mono text-[10.5px] text-slate-500">
                    {settings3D.autoSpin ? 'Girando' : 'Activo'}
                  </span>
                )}
              </div>

              {!enabled3D ? (
                <div className="p-3 rounded-md bg-[#07090D] border border-slate-800/90 space-y-2.5">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Motor 3D en reposo para acelerar la carga. Actívalo cuando necesites volumen WebGL2 o tijera 3D.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleEnable3D('quad')}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors"
                  >
                    <Box className="w-3.5 h-3.5" />
                    Activar motor 3D
                  </button>
                </div>
              ) : (
                <>

            {/* 3D Rendering Mode */}
            <div>
              <div className="text-[11px] text-slate-400 mb-1">Modo de reconstrucción</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'vr', label: 'Volumen VR' },
                    { id: 'mip', label: 'MIP 3D' },
                    { id: 'minip', label: 'MinIP 3D' },
                    { id: 'drr', label: 'Rayos X' },
                    { id: 'surface', label: 'Superficie' }
                  ] as Array<{ id: RenderMode3D; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSettings3D((s) => ({ ...s, renderMode: m.id }))}
                    className={`px-1.5 py-1.5 rounded text-[11px] font-medium border transition-colors ${
                      settings3D.renderMode === m.id
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                        : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3D Transfer Function LUT Presets */}
            <div>
              <div className="text-[11px] text-slate-400 mb-1">Función de transferencia (Tejidos)</div>
              <div className="grid grid-cols-3 gap-1">
                {TRANSFER_PRESETS_3D.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handle3DPreset(p.id)}
                    className={`px-1.5 py-1.5 rounded text-[11px] font-medium border truncate transition-colors ${
                      settings3D.preset === p.id
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                        : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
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
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-300">Umbral / Centro 3D</span>
                  <span className="font-mono text-amber-400">{settings3D.thresholdHU} HU</span>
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
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-300">Contraste 3D (Ventana)</span>
                  <span className="font-mono text-amber-400">{settings3D.contrastScale.toFixed(2)}×</span>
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
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-300">Realce de bordes / órganos</span>
                  <span className="font-mono text-amber-400">{Math.round(settings3D.edgeBoost * 100)}%</span>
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
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-300">Opacidad volumétrica</span>
                  <span className="font-mono text-amber-400">{Math.round(settings3D.opacity * 100)}%</span>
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
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-300">Sombreado Phong 3D</span>
                  <span className="font-mono text-amber-400">{Math.round(settings3D.shading * 100)}%</span>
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
                <div className="flex justify-between text-xs mb-0.5">
                  <span className="text-slate-300">Iluminación / Ganancia</span>
                  <span className="font-mono text-amber-400">{Math.round(settings3D.brightness * 100)}%</span>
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
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSettings3D((s) => ({ ...s, showCrosshairs: !s.showCrosshairs }))}
                className={`px-2 py-1.5 rounded border font-medium transition-colors ${
                  settings3D.showCrosshairs
                    ? 'bg-slate-800 border-slate-600 text-slate-100'
                    : 'bg-[#141923] border-slate-800 text-slate-400'
                }`}
              >
                Planos MPR 3D
              </button>
              <button
                type="button"
                onClick={() => setSettings3D((s) => ({ ...s, highQuality: !s.highQuality }))}
                className={`px-2 py-1.5 rounded border font-medium transition-colors ${
                  settings3D.highQuality
                    ? 'bg-slate-800 border-slate-600 text-slate-100'
                    : 'bg-[#141923] border-slate-800 text-slate-400'
                }`}
              >
                Raycasting HD
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400">Fondo 3D</span>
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
                        ? 'border-amber-500/60 text-amber-300 bg-amber-500/10'
                        : 'border-slate-800 text-slate-400'
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3D Clipping Box (Sculp / Cut Planes) */}
            <div className="border-t border-slate-800/80 pt-2">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setClipExpanded((v) => !v)}
                  className="text-[11px] font-semibold text-slate-300 hover:text-amber-300 flex items-center gap-1.5"
                >
                  <Compass className="w-3.5 h-3.5 text-amber-400" />
                  Recorte 3D (Clip Box) {clipExpanded ? '▾' : '▸'}
                </button>
                <button
                  type="button"
                  onClick={() => setSettings3D((s) => ({ ...s, showClipBox: !s.showClipBox }))}
                  className={`text-[10px] px-1.5 py-0.5 rounded border ${
                    settings3D.showClipBox
                      ? 'border-amber-500/60 text-amber-300'
                      : 'border-slate-800 text-slate-500'
                  }`}
                >
                  Guía
                </button>
              </div>

              {clipExpanded && (
                <div className="mt-2 space-y-2.5 text-[11px]">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setClipBox({ xMin: 0, xMax: 1, yMin: 0.28, yMax: 0.92, zMin: 0, zMax: 1 })}
                      title="Recorta la pared abdominal anterior para ver estómago, asas y vísceras"
                      className="px-1.5 py-1 rounded border border-slate-800 bg-[#141923] hover:border-amber-500/50 text-slate-300 text-[10px]"
                    >
                      Sin pared ant.
                    </button>
                    <button
                      type="button"
                      onClick={() => setClipBox({ xMin: 0.08, xMax: 0.92, yMin: 0.48, yMax: 0.88, zMin: 0, zMax: 1 })}
                      title="Expone riñones, aorta y vena cava retroperitoneales"
                      className="px-1.5 py-1 rounded border border-slate-800 bg-[#141923] hover:border-amber-500/50 text-slate-300 text-[10px]"
                    >
                      Retroperitoneo
                    </button>
                    <button
                      type="button"
                      onClick={() => setClipBox({ xMin: 0.45, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 })}
                      className="px-1.5 py-1 rounded border border-slate-800 bg-[#141923] hover:border-amber-500/50 text-slate-300 text-[10px]"
                    >
                      Corte sagital
                    </button>
                    <button
                      type="button"
                      onClick={() => setClipBox(DEFAULT_CLIP_BOX)}
                      className="px-1.5 py-1 rounded border border-slate-800 bg-[#141923] hover:border-amber-500/50 text-slate-300 text-[10px]"
                    >
                      Volumen completo
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-slate-400">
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
                    <div className="flex justify-between text-slate-400">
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
                    <div className="flex justify-between text-slate-400">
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

          {/* Lightweight Organ / Vessel Isolation (3D Region Growing) */}
          <SegmentationPanel
            isSegmentToolActive={tool === 'segment'}
            preset={segPreset}
            toleranceHU={segToleranceHU}
            maxRadiusMm={segMaxRadiusMm}
            segments={segments}
            showBaseVolume={showBaseVolume}
            showOverlay2D={showSegOverlay2D}
            isolatedSegId={isolatedSegId}
            enabled3D={enabled3D}
            lastNotice={segNotice}
            onSelectPreset={handleSelectSegPreset}
            onToleranceChange={setSegToleranceHU}
            onMaxRadiusChange={setSegMaxRadiusMm}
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
          <section className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Mediciones y ROI ({totalAnnotations})
              </h2>
              {totalAnnotations > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllAnnotations}
                  className="text-[11px] text-rose-400 hover:text-rose-300 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Limpiar
                </button>
              )}
            </div>

            {totalAnnotations === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                Selecciona Regla, Ángulo, ROI o Sonda HU en la barra superior para medir sobre cualquier vista 2D.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto thin-scroll">
                {lengths.map((m) => (
                  <div
                    key={`l-${m.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#141923] border border-slate-800 text-xs"
                  >
                    <span className="text-slate-300 truncate">
                      L{m.id} · {m.view} #{m.slice + 1}
                    </span>
                    <span className="font-mono text-amber-300 font-semibold">{m.mm.toFixed(1)} mm</span>
                    <button
                      type="button"
                      onClick={() => setLengths((prev) => prev.filter((x) => x.id !== m.id))}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {angles.map((a) => (
                  <div
                    key={`a-${a.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#141923] border border-slate-800 text-xs"
                  >
                    <span className="text-slate-300 truncate">
                      A{a.id} · {a.view} #{a.slice + 1}
                    </span>
                    <span className="font-mono text-sky-300 font-semibold">{a.deg.toFixed(1)}°</span>
                    <button
                      type="button"
                      onClick={() => setAngles((prev) => prev.filter((x) => x.id !== a.id))}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      ×
                    </button>
                  </div>
                ))}

                {rois.map((r) => (
                  <div
                    key={`r-${r.id}`}
                    className="px-2.5 py-1.5 rounded bg-[#141923] border border-slate-800 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-emerald-300 font-medium">
                        ROI{r.id} · {r.view} #{r.slice + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRois((prev) => prev.filter((x) => x.id !== r.id))}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        ×
                      </button>
                    </div>
                    <div className="font-mono text-[11px] text-slate-300">
                      μ {r.mean.toFixed(1)} ± {r.stdDev.toFixed(1)} HU · {r.areaMm.toFixed(0)} mm²
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      Mín {r.min.toFixed(0)} / Máx {r.max.toFixed(0)} HU · {r.count} px
                    </div>
                  </div>
                ))}

                {probes.map((p) => (
                  <div
                    key={`p-${p.id}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#141923] border border-slate-800 text-xs"
                  >
                    <span className="text-slate-300 truncate">
                      Sonda{p.id} · {p.view} #{p.slice + 1}
                    </span>
                    <span className="font-mono text-violet-300 font-semibold">{Math.round(p.hu)} HU</span>
                    <button
                      type="button"
                      onClick={() => setProbes((prev) => prev.filter((x) => x.id !== p.id))}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      ×
                    </button>
                  </div>
                ))}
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
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-md bg-[#141923] border border-slate-700 text-xs text-slate-100 shadow-xl pointer-events-none"
        >
          {toast}
        </div>
      )}

      {/* Modals */}
      <DicomTagsModal
        open={tagsModalOpen}
        meta={volume.meta}
        tags={volume.tags}
        onClose={() => setTagsModalOpen(false)}
      />

      <ExportReportModal
        open={exportModalOpen}
        volume={volume}
        ww={ww}
        wl={wl}
        lengths={lengths}
        angles={angles}
        rois={rois}
        probes={probes}
        onClose={() => setExportModalOpen(false)}
        onDownloadPng={handleDownloadActivePng}
      />

      <OptionsModal
        open={optionsModalOpen}
        activeTab={optionsTab}
        prefs={prefs}
        onTabChange={setOptionsTab}
        onUpdatePrefs={updatePrefs}
        onResetPrefs={handleResetPrefs}
        onToggleFocusMode={handleToggleFocusMode}
        isFocusMode={isFocusMode}
        onClose={() => setOptionsModalOpen(false)}
      />
    </div>
  );
}

export default App;
