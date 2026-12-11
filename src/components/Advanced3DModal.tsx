import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bone,
  Box,
  Download,
  Maximize2,
  Minimize2,
  Navigation,
  Plus,
  RotateCcw,
  Ruler,
  Trash2,
  Undo2,
  X
} from 'lucide-react';
import type {
  CenterlineCrossSection,
  Measurement3D,
  Plane2D,
  SegmentItem,
  VolumeData
} from '../types/dicom';
import {
  analyzeCrossSectionAt,
  buildResampledCenterline,
  computeAngle3DDeg,
  computeAngioBoneRemoval,
  computeDistance3DMm,
  exportCenterlineCsv,
  exportSegmentToOBJ,
  generateStraightenedCpr,
  restoreHiddenVoxelsInMask
} from '../utils/advanced3dEngine';
import { extractMprSliceHU, getPlaneDims, uvToVoxel } from '../utils/mprEngine';

interface Advanced3DModalProps {
  open: boolean;
  volume: VolumeData;
  currentPos: { x: number; y: number; z: number };
  ww: number;
  wl: number;
  maskData: Uint8Array | null;
  segments: SegmentItem[];
  measurements3D: Measurement3D[];
  onChangeMeasurements3D: (next: Measurement3D[]) => void;
  onJumpToVoxel: (pt: { x: number; y: number; z: number }) => void;
  onEnsureMask?: () => Uint8Array;
  onEnable3D?: () => void;
  onMaskMutated: () => void;
  onAudit?: (action: string, detail: string) => void;
  onClose: () => void;
}

type AdvTab = 'cpr' | 'measure3d' | 'bone' | 'mesh';

function voxelToPlaneUv(
  vol: VolumeData,
  plane: Plane2D,
  pt: { x: number; y: number; z: number }
): { u: number; v: number } {
  if (plane === 'axial') return { u: pt.x, v: pt.y };
  if (plane === 'coronal') return { u: pt.x, v: vol.nz - 1 - pt.z };
  return { u: pt.y, v: vol.nz - 1 - pt.z };
}

export const Advanced3DModal: React.FC<Advanced3DModalProps> = ({
  open,
  volume,
  currentPos,
  ww,
  wl,
  maskData,
  segments,
  measurements3D,
  onChangeMeasurements3D,
  onJumpToVoxel,
  onEnsureMask,
  onEnable3D,
  onMaskMutated,
  onAudit,
  onClose
}) => {
  const [tab, setTab] = useState<AdvTab>('cpr');
  const [docked, setDocked] = useState(false);

  // Embedded interactive mini-MPR picker
  const [pickerPlane, setPickerPlane] = useState<Plane2D>('axial');
  const [pickerPos, setPickerPos] = useState(currentPos);
  const pickerCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // CPR / Centerline state
  const [seeds, setSeeds] = useState<Array<{ x: number; y: number; z: number }>>([]);
  const [cprAngleDeg, setCprAngleDeg] = useState(0);
  const [cprHalfW, setCprHalfW] = useState(24);
  const [lumenThresh, setLumenThresh] = useState(140);
  const [activeIdx, setActiveIdx] = useState(0);
  const [refIdx, setRefIdx] = useState(0);
  const [flyPlaying, setFlyPlaying] = useState(false);
  const cprCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const crossCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // 3D measurements staging
  const [pendingPts, setPendingPts] = useState<Array<{ x: number; y: number; z: number }>>([]);
  const [m3dLabel, setM3dLabel] = useState('');

  // Bone removal state
  const [boneThresh, setBoneThresh] = useState(320);
  const [boneDilate, setBoneDilate] = useState(1);
  const [protectIds, setProtectIds] = useState<number[]>([]);
  const [bonePreview, setBonePreview] = useState<{
    hiddenVoxels: number;
    percentVolume: number;
    elapsedMs: number;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPickerPos(currentPos);
    } else {
      setDocked(false);
      setFlyPlaying(false);
    }
    // Sync picker on open only so user can scroll independently inside mini-MPR
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const centerline = useMemo(
    () => (seeds.length >= 2 ? buildResampledCenterline(volume, seeds, 1.2) : []),
    [volume, seeds]
  );

  const cprData = useMemo(() => {
    if (centerline.length < 2) return null;
    return generateStraightenedCpr(volume, centerline, {
      widthPx: 140,
      halfWidthMm: cprHalfW,
      angleDeg: cprAngleDeg
    });
  }, [volume, centerline, cprHalfW, cprAngleDeg]);

  const refSection = useMemo(() => {
    if (!cprData || cprData.frames.length === 0) return null;
    const ri = Math.max(0, Math.min(cprData.frames.length - 1, refIdx));
    return analyzeCrossSectionAt(
      volume,
      cprData.frames[ri],
      ri,
      centerline[ri]?.arcLengthMm ?? 0,
      lumenThresh,
      { sizePx: 72, halfWidthMm: Math.min(20, cprHalfW) }
    );
  }, [cprData, refIdx, volume, centerline, lumenThresh, cprHalfW]);

  const activeSection = useMemo(() => {
    if (!cprData || cprData.frames.length === 0) return null;
    const ai = Math.max(0, Math.min(cprData.frames.length - 1, activeIdx));
    return analyzeCrossSectionAt(
      volume,
      cprData.frames[ai],
      ai,
      centerline[ai]?.arcLengthMm ?? 0,
      lumenThresh,
      {
        sizePx: 72,
        halfWidthMm: Math.min(20, cprHalfW),
        referenceAreaMm2: refSection?.metrics.areaMm2
      }
    );
  }, [cprData, activeIdx, volume, centerline, lumenThresh, cprHalfW, refSection]);

  // Virtual fly-through timer
  useEffect(() => {
    if (!flyPlaying || centerline.length < 2) return;
    const id = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % centerline.length);
    }, 120);
    return () => window.clearInterval(id);
  }, [flyPlaying, centerline.length]);

  // Synchronize viewer voxel cleanly outside state updater during fly-through
  useEffect(() => {
    if (!flyPlaying || centerline.length < 2) return;
    const pt = centerline[activeIdx];
    if (pt) {
      onJumpToVoxel({ x: Math.round(pt.x), y: Math.round(pt.y), z: Math.round(pt.z) });
    }
  }, [flyPlaying, activeIdx, centerline, onJumpToVoxel]);

  // Draw interactive mini-MPR picker canvas (for CPR seeds & 3D measurements)
  useEffect(() => {
    if (!open || docked || (tab !== 'cpr' && tab !== 'measure3d')) return;
    const canvas = pickerCanvasRef.current;
    if (!canvas) return;
    const dims = getPlaneDims(volume, pickerPlane);
    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const huBuf = extractMprSliceHU(volume, pickerPlane, pickerPos, 'thin', 10, 0, undefined, 0, 'linear');
    const img = ctx.createImageData(dims.w, dims.h);
    const low = wl - ww / 2;
    const inv = 255 / Math.max(1, ww);
    for (let i = 0; i < huBuf.length; i++) {
      let v = Math.round((huBuf[i] - low) * inv);
      if (v < 0) v = 0;
      else if (v > 255) v = 255;
      const o = i * 4;
      img.data[o] = v;
      img.data[o + 1] = v;
      img.data[o + 2] = v;
      img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);

    // Draw existing points (yellow for CPR centerline, cyan for 3D measure)
    const activePts = tab === 'cpr' ? seeds : pendingPts;
    const color = tab === 'cpr' ? '#facc15' : '#38bdf8';
    const scaleFactor = Math.max(1, dims.w / 240);

    if (activePts.length > 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6 * scaleFactor;
      ctx.beginPath();
      activePts.forEach((pt, idx) => {
        const uv = voxelToPlaneUv(volume, pickerPlane, pt);
        if (idx === 0) ctx.moveTo(uv.u, uv.v);
        else ctx.lineTo(uv.u, uv.v);
      });
      ctx.stroke();
    }

    activePts.forEach((pt, idx) => {
      const uv = voxelToPlaneUv(volume, pickerPlane, pt);
      const onSlice =
        (pickerPlane === 'axial' && Math.abs(pt.z - pickerPos.z) <= 1) ||
        (pickerPlane === 'coronal' && Math.abs(pt.y - pickerPos.y) <= 1) ||
        (pickerPlane === 'sagital' && Math.abs(pt.x - pickerPos.x) <= 1);
      ctx.fillStyle = onSlice ? color : 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.arc(uv.u, uv.v, 3.5 * scaleFactor, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.font = `bold ${Math.round(9 * scaleFactor)}px ui-monospace, monospace`;
      ctx.fillText(String(idx + 1), uv.u + 4.5 * scaleFactor, uv.v - 3 * scaleFactor);
      ctx.fillStyle = color;
      ctx.fillText(String(idx + 1), uv.u + 4 * scaleFactor, uv.v - 3.5 * scaleFactor);
    });
  }, [open, docked, tab, volume, pickerPlane, pickerPos, ww, wl, seeds, pendingPts]);

  // Draw CPR & cross-section canvases
  useEffect(() => {
    if (!open || docked || tab !== 'cpr') return;
    const low = wl - ww / 2;
    const inv = 255 / Math.max(1, ww);

    if (cprCanvasRef.current && cprData) {
      const c = cprCanvasRef.current;
      c.width = cprData.w;
      c.height = cprData.h;
      const ctx = c.getContext('2d', { alpha: false });
      if (ctx) {
        const img = ctx.createImageData(cprData.w, cprData.h);
        for (let i = 0; i < cprData.data.length; i++) {
          let v = Math.round((cprData.data[i] - low) * inv);
          if (v < 0) v = 0;
          else if (v > 255) v = 255;
          const o = i * 4;
          img.data[o] = v;
          img.data[o + 1] = v;
          img.data[o + 2] = v;
          img.data[o + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        const ry = Math.min(c.height - 1, Math.max(0, refIdx));
        ctx.strokeStyle = '#10b981';
        ctx.beginPath();
        ctx.moveTo(0, ry + 0.5);
        ctx.lineTo(c.width, ry + 0.5);
        ctx.stroke();

        const ay = Math.min(c.height - 1, Math.max(0, activeIdx));
        ctx.strokeStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(0, ay + 0.5);
        ctx.lineTo(c.width, ay + 0.5);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(250,204,21,0.5)';
        ctx.beginPath();
        ctx.moveTo(c.width / 2, 0);
        ctx.lineTo(c.width / 2, c.height);
        ctx.stroke();
      }
    }

    if (crossCanvasRef.current && activeSection) {
      const c = crossCanvasRef.current;
      const s = activeSection.size;
      c.width = s;
      c.height = s;
      const ctx = c.getContext('2d', { alpha: false });
      if (ctx) {
        const img = ctx.createImageData(s, s);
        for (let i = 0; i < activeSection.slice.length; i++) {
          const hu = activeSection.slice[i];
          let v = Math.round((hu - low) * inv);
          if (v < 0) v = 0;
          else if (v > 255) v = 255;
          const o = i * 4;
          const above = hu >= lumenThresh;
          img.data[o] = above ? Math.min(255, Math.round(v * 0.7 + 75)) : v;
          img.data[o + 1] = above ? Math.round(v * 0.75) : v;
          img.data[o + 2] = above ? Math.round(v * 0.75) : v;
          img.data[o + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      }
    }
  }, [open, docked, tab, cprData, activeSection, ww, wl, activeIdx, refIdx, lumenThresh]);

  if (!open) return null;

  const downloadText = (content: string, fileName: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handlePickerClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = pickerCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const u = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const v = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    const vox = uvToVoxel(volume, pickerPlane, u, v, pickerPos);
    setPickerPos(vox);
    onJumpToVoxel(vox);
    if (tab === 'cpr') {
      setSeeds((prev) => [...prev, vox]);
    } else if (tab === 'measure3d') {
      setPendingPts((prev) => [...prev, vox]);
    }
  };

  const handlePickerWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const dims = getPlaneDims(volume, pickerPlane);
    const delta = e.deltaY > 0 ? 1 : -1;
    setPickerPos((prev) => ({
      ...prev,
      [dims.axis]: Math.max(0, Math.min(dims.maxSlice, prev[dims.axis] + delta))
    }));
  };

  const handleExportCprCsv = () => {
    if (!cprData || centerline.length < 2) return;
    const refArea = refSection?.metrics.areaMm2;
    const all: CenterlineCrossSection[] = cprData.frames.map((fr, idx) =>
      analyzeCrossSectionAt(volume, fr, idx, centerline[idx].arcLengthMm, lumenThresh, {
        sizePx: 48,
        halfWidthMm: Math.min(20, cprHalfW),
        referenceAreaMm2: refArea
      }).metrics
    );
    downloadText(exportCenterlineCsv(all), `cpr_centerline_${Date.now()}.csv`, 'text/csv;charset=utf-8');
    onAudit?.('EXPORT_CPR_CSV', `Tabla CPR exportada (${all.length} secciones)`);
    setStatusMsg(`CSV exportado (${all.length} secciones transversales).`);
  };

  const handleAddDistance3D = () => {
    if (pendingPts.length < 2) return;
    const [a, b] = pendingPts;
    const mm = computeDistance3DMm(volume, a, b);
    const item: Measurement3D = {
      id: `d3-${Date.now()}`,
      kind: 'distance3d',
      label: m3dLabel.trim() || `Dist 3D #${measurements3D.length + 1}`,
      points: [a, b],
      value: mm,
      unit: 'mm',
      createdAt: new Date().toISOString()
    };
    onChangeMeasurements3D([...measurements3D, item]);
    setPendingPts([]);
    setM3dLabel('');
  };

  const handleAddAngle3D = () => {
    if (pendingPts.length < 3) return;
    const [p1, v, p3] = pendingPts;
    const deg = computeAngle3DDeg(volume, p1, v, p3);
    const item: Measurement3D = {
      id: `a3-${Date.now()}`,
      kind: 'angle3d',
      label: m3dLabel.trim() || `Ángulo 3D #${measurements3D.length + 1}`,
      points: [p1, v, p3],
      value: deg,
      unit: 'deg',
      createdAt: new Date().toISOString()
    };
    onChangeMeasurements3D([...measurements3D, item]);
    setPendingPts([]);
    setM3dLabel('');
  };

  const handleBoneAction = (previewOnly: boolean) => {
    const activeMask = maskData ?? onEnsureMask?.() ?? null;
    if (!activeMask) {
      setStatusMsg('No se pudo inicializar la máscara 3D para este volumen.');
      return;
    }
    const res = computeAngioBoneRemoval({
      volume,
      maskData: activeMask,
      boneThresholdHU: boneThresh,
      dilateVoxels: boneDilate,
      protectSegmentIds: protectIds,
      previewOnly
    });
    setBonePreview(res);
    if (!previewOnly) {
      onMaskMutated();
      onAudit?.(
        'ANGIO_BONE_REMOVAL',
        `Eliminación de hueso aplicada (≥${boneThresh} HU, ${res.hiddenVoxels} vóxeles ocultos)`
      );
      setStatusMsg(
        `Hueso ocultado en 3D: ${res.hiddenVoxels.toLocaleString()} vóxeles (${res.percentVolume}%). Activa la vista 3D si aún estás en 1×3 MPR.`
      );
    } else {
      setStatusMsg(
        `Vista previa: se ocultarían ${res.hiddenVoxels.toLocaleString()} vóxeles (${res.percentVolume}%) en ${res.elapsedMs} ms.`
      );
    }
  };

  const handleRestoreBone = () => {
    if (!maskData) {
      setStatusMsg('No hay vóxeles ocultos actualmente.');
      return;
    }
    const n = restoreHiddenVoxelsInMask(maskData);
    onMaskMutated();
    setStatusMsg(`Restaurados ${n.toLocaleString()} vóxeles ocultos en la vista 3D.`);
  };

  const handleExportObj = (seg: SegmentItem) => {
    if (!maskData) return;
    const res = exportSegmentToOBJ(volume, maskData, seg.id, seg.name);
    const slug = seg.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28) || `seg_${seg.id}`;
    downloadText(res.objText, `${slug}.obj`, 'text/plain;charset=utf-8');
    onAudit?.('EXPORT_OBJ', `Malla OBJ exportada (${res.vertexCount} vértices, ${res.faceCount} triángulos)`);
    setStatusMsg(`OBJ exportado: ${res.vertexCount.toLocaleString()} vértices, ${res.faceCount.toLocaleString()} triángulos.`);
  };

  // Compact docked bar so users can navigate the big main MPR viewports & capture points directly
  if (docked) {
    const ptCount = tab === 'cpr' ? seeds.length : pendingPts.length;
    return (
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 pointer-events-auto flex flex-wrap items-center gap-2 px-3.5 py-2 rounded-xl border border-[#24406F]/60 bg-[#FBFAF6] shadow-2xl text-xs">
        <span className="font-semibold text-[#24406F]">
          {tab === 'cpr' ? 'CPR / Centerline' : 'Medición 3D'}
        </span>
        <span className="font-mono text-[#6A6E78]">
          Cursor ({currentPos.x}, {currentPos.y}, {currentPos.z}) · {ptCount} pt(s)
        </span>
        <button
          type="button"
          onClick={() => {
            if (tab === 'cpr') setSeeds((p) => [...p, { ...currentPos }]);
            else setPendingPts((p) => [...p, { ...currentPos }]);
          }}
          className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1 font-medium text-white hover:bg-[#2E4F80]"
        >
          <Plus className="h-3.5 w-3.5" /> Capturar cursor
        </button>
        {tab === 'measure3d' && pendingPts.length >= 2 && (
          <button
            type="button"
            onClick={() => {
              handleAddDistance3D();
              setDocked(false);
            }}
            className="rounded bg-emerald-700 px-2.5 py-1 font-medium text-white hover:bg-emerald-800"
          >
            Guardar distancia
          </button>
        )}
        {tab === 'measure3d' && pendingPts.length >= 3 && (
          <button
            type="button"
            onClick={() => {
              handleAddAngle3D();
              setDocked(false);
            }}
            className="rounded bg-emerald-700 px-2.5 py-1 font-medium text-white hover:bg-emerald-800"
          >
            Guardar ángulo
          </button>
        )}
        <button
          type="button"
          onClick={() => setDocked(false)}
          className="inline-flex items-center gap-1 rounded border border-[#24406F] bg-[#EEF2F7] px-2.5 py-1 font-semibold text-[#24406F]"
        >
          <Maximize2 className="h-3 w-3" /> Restaurar ventana
        </button>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-[#6A6E78] hover:text-[#191C24]"
          aria-label="Cerrar"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const pickerDims = getPlaneDims(volume, pickerPlane);
  const pickerSliceVal = pickerPos[pickerDims.axis];

  const renderInteractiveMiniMpr = (helpText: string, pointCount: number, onUndo: () => void, onClear: () => void) => (
    <div className="rounded-lg border border-[#DEDAD0] bg-[#F6F3EC] p-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex rounded border border-[#D2CCBE] bg-[#FBFAF6] p-0.5 text-[11px]">
          {(['axial', 'coronal', 'sagital'] as Plane2D[]).map((pl) => (
            <button
              key={pl}
              type="button"
              onClick={() => setPickerPlane(pl)}
              className={`px-2 py-0.5 rounded capitalize font-medium ${
                pickerPlane === pl ? 'bg-[#24406F] text-white' : 'text-[#3A3D45] hover:bg-[#EFECE3]'
              }`}
            >
              {pl}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setDocked(true)}
          title="Minimizar para hacer clic en los visores grandes"
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#24406F] hover:underline"
        >
          <Minimize2 className="h-3 w-3" /> Usar visor grande
        </button>
      </div>

      <p className="text-[11px] text-[#3A3D45] leading-snug">{helpText}</p>

      <div className="relative bg-black rounded border border-[#D2CCBE] overflow-hidden flex items-center justify-center">
        <canvas
          ref={pickerCanvasRef}
          onClick={handlePickerClick}
          onWheel={handlePickerWheel}
          className="w-full max-h-56 object-contain cursor-crosshair"
        />
        <span className="absolute top-1 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-white pointer-events-none">
          {pickerPlane.toUpperCase()} #{pickerSliceVal + 1}/{pickerDims.maxSlice + 1}
        </span>
      </div>

      <input
        type="range"
        min={0}
        max={pickerDims.maxSlice}
        value={pickerSliceVal}
        onChange={(e) => {
          const val = Number(e.target.value);
          setPickerPos((prev) => ({ ...prev, [pickerDims.axis]: val }));
        }}
        className="w-full"
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (tab === 'cpr') setSeeds((p) => [...p, { ...currentPos }]);
            else setPendingPts((p) => [...p, { ...currentPos }]);
          }}
          className="inline-flex items-center gap-1 rounded border border-[#24406F]/50 bg-[#FBFAF6] px-2 py-1 text-[11px] font-medium text-[#24406F] hover:bg-[#EEF2F7]"
        >
          <Plus className="h-3 w-3" /> + Cursor MPR
        </button>
        {pointCount > 0 && (
          <>
            <button
              type="button"
              onClick={onUndo}
              className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1 text-[11px]"
            >
              <Undo2 className="h-3 w-3" /> Deshacer
            </button>
            <button
              type="button"
              onClick={onClear}
              className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1 text-[11px] text-rose-700"
            >
              Limpiar
            </button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Herramientas 3D avanzadas"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Herramientas 3D avanzadas</h2>
            <p className="text-[11px] text-[#6A6E78]">
              Cursor visor: ({currentPos.x}, {currentPos.y}, {currentPos.z}) · Espaciado {volume.spx.toFixed(2)}×{volume.spy.toFixed(2)}×{volume.spz.toFixed(2)} mm
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#DEDAD0] bg-[#F6F3EC] px-4 text-xs overflow-x-auto">
          {(
            [
              ['cpr', 'CPR / Centerline', Activity],
              ['measure3d', `Mediciones 3D (${measurements3D.length})`, Ruler],
              ['bone', 'Quitar hueso (Angio-TC)', Bone],
              ['mesh', 'Exportar malla OBJ', Download]
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setStatusMsg(null);
              }}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2 font-medium whitespace-nowrap ${
                tab === id
                  ? 'border-[#24406F] text-[#24406F]'
                  : 'border-transparent text-[#6A6E78] hover:text-[#191C24]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="border-b border-[#DEDAD0] bg-[#EEF2F7] px-4 py-1.5 text-xs text-[#24406F] flex items-center justify-between gap-2">
            <span>{statusMsg}</span>
            {tab === 'bone' && onEnable3D && (
              <button
                type="button"
                onClick={() => {
                  onEnable3D();
                  onClose();
                }}
                className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-[#2E4F80]"
              >
                <Box className="h-3 w-3" /> Ver resultado en 3D
              </button>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {tab === 'cpr' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[290px_1fr_220px]">
              <div className="space-y-3">
                {renderInteractiveMiniMpr(
                  'Haz clic directamente en los cortes (rueda para avanzar) para trazar el vaso o estructura.',
                  seeds.length,
                  () => setSeeds((prev) => prev.slice(0, -1)),
                  () => {
                    setSeeds([]);
                    setFlyPlaying(false);
                  }
                )}

                <div className="max-h-24 overflow-y-auto rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2 space-y-1">
                  {seeds.length === 0 ? (
                    <span className="text-[11px] text-[#8A8C92]">Mínimo 2 clics para generar plano curvo.</span>
                  ) : (
                    seeds.map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between font-mono text-[10.5px]">
                        <span>
                          P{idx + 1}: ({p.x}, {p.y}, {p.z})
                        </span>
                        <button
                          type="button"
                          onClick={() => setSeeds((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-red-700 hover:underline"
                        >
                          ×
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <label className="block text-[11px]">
                  <span className="flex justify-between">
                    <span>Ángulo rotación CPR</span>
                    <span className="font-mono">{cprAngleDeg}°</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={180}
                    value={cprAngleDeg}
                    onChange={(e) => setCprAngleDeg(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
                <label className="block text-[11px]">
                  <span className="flex justify-between">
                    <span>Semi-ancho (mm)</span>
                    <span className="font-mono">{cprHalfW} mm</span>
                  </span>
                  <input
                    type="range"
                    min={8}
                    max={60}
                    value={cprHalfW}
                    onChange={(e) => setCprHalfW(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
                <label className="block text-[11px]">
                  <span className="flex justify-between">
                    <span>Umbral lumen (HU)</span>
                    <span className="font-mono">{lumenThresh} HU</span>
                  </span>
                  <input
                    type="range"
                    min={-800}
                    max={600}
                    step={10}
                    value={lumenThresh}
                    onChange={(e) => setLumenThresh(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
              </div>

              {/* Straightened CPR canvas */}
              <div className="flex flex-col rounded border border-[#DEDAD0] bg-black p-2">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-[10px] text-neutral-300">
                    CPR RECTIFICADO {centerline.length >= 2 ? `(${centerline[centerline.length - 1].arcLengthMm.toFixed(1)} mm)` : ''}
                  </span>
                  {centerline.length >= 2 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRefIdx(activeIdx)}
                        className="rounded bg-emerald-900/70 px-1.5 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-800"
                      >
                        Ref aquí
                      </button>
                      <button
                        type="button"
                        onClick={() => setFlyPlaying((v) => !v)}
                        className="inline-flex items-center gap-1 rounded bg-sky-900/70 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-800"
                      >
                        <Navigation className="h-2.5 w-2.5" /> {flyPlaying ? 'Pausar' : 'Fly'}
                      </button>
                      <button
                        type="button"
                        onClick={handleExportCprCsv}
                        className="inline-flex items-center gap-1 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-200 hover:bg-neutral-700"
                      >
                        <Download className="h-2.5 w-2.5" /> CSV
                      </button>
                    </div>
                  )}
                </div>
                {cprData ? (
                  <>
                    <canvas ref={cprCanvasRef} className="max-h-80 w-auto mx-auto flex-1 object-contain" />
                    <div className="mt-2 px-1">
                      <input
                        type="range"
                        min={0}
                        max={centerline.length - 1}
                        value={Math.min(centerline.length - 1, activeIdx)}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setActiveIdx(idx);
                          const pt = centerline[idx];
                          if (pt) onJumpToVoxel({ x: Math.round(pt.x), y: Math.round(pt.y), z: Math.round(pt.z) });
                        }}
                        className="w-full"
                      />
                    </div>
                  </>
                ) : (
                  <div className="flex h-72 items-center justify-center text-center px-4 text-[11px] text-neutral-400">
                    Haz clic en ≥2 puntos del corte izquierdo para enderezar el vaso o uréter y calcular su lumen.
                  </div>
                )}
              </div>

              {/* Cross-section */}
              <div className="space-y-2">
                <div className="flex flex-col items-center rounded border border-[#DEDAD0] bg-black p-2">
                  <span className="mb-1 self-start font-mono text-[10px] text-sky-300">
                    SECCIÓN PERPENDICULAR
                  </span>
                  {activeSection ? (
                    <canvas ref={crossCanvasRef} className="h-44 w-44 object-contain" />
                  ) : (
                    <div className="flex h-44 w-44 items-center justify-center text-[11px] text-neutral-400">
                      Sin sección
                    </div>
                  )}
                </div>
                {activeSection && (
                  <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5 font-mono text-[11px] space-y-1">
                    <div>Área lumen: <strong>{activeSection.metrics.areaMm2.toFixed(1)} mm²</strong></div>
                    <div>Ø medio eq.: <strong>{activeSection.metrics.meanDiameterMm.toFixed(1)} mm</strong></div>
                    <div>Ø mín / máx: {activeSection.metrics.minDiameterMm.toFixed(1)} / {activeSection.metrics.maxDiameterMm.toFixed(1)} mm</div>
                    <div>HU media / máx: {activeSection.metrics.meanHU} / {activeSection.metrics.maxHU}</div>
                    <div className="text-[#24406F]">
                      Estenosis vs ref (#{refIdx + 1}): <strong>{activeSection.metrics.stenosisPct.toFixed(1)}%</strong>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'measure3d' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[310px_1fr]">
              <div className="space-y-2.5">
                {renderInteractiveMiniMpr(
                  'Haz clic en 2 puntos (en cualquier corte) para distancia 3D real, o 3 puntos para ángulo espacial.',
                  pendingPts.length,
                  () => setPendingPts((prev) => prev.slice(0, -1)),
                  () => setPendingPts([])
                )}
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3">
                  <input
                    type="text"
                    value={m3dLabel}
                    onChange={(e) => setM3dLabel(e.target.value)}
                    placeholder="Etiqueta opcional (ej. Cuello aórtico)"
                    className="flex-1 min-w-[160px] rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    disabled={pendingPts.length < 2}
                    onClick={handleAddDistance3D}
                    className="rounded bg-[#24406F] px-2.5 py-1 text-xs font-medium text-white disabled:opacity-40"
                  >
                    Guardar distancia 3D ({pendingPts.length}/2)
                  </button>
                  <button
                    type="button"
                    disabled={pendingPts.length < 3}
                    onClick={handleAddAngle3D}
                    className="rounded border border-[#24406F] bg-[#FBFAF6] px-2.5 py-1 text-xs font-medium text-[#24406F] disabled:opacity-40"
                  >
                    Guardar ángulo 3D ({pendingPts.length}/3)
                  </button>
                </div>

                {measurements3D.length === 0 ? (
                  <p className="py-10 text-center text-[#6A6E78]">
                    Marca 2 o 3 puntos en el visor izquierdo para registrar mediciones 3D reales en milímetros o grados (también se exportan al informe PDF).
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {measurements3D.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between rounded border border-[#DEDAD0] bg-[#F6F3EC] px-3 py-2"
                      >
                        <div>
                          <span className="font-semibold">{m.label}</span>
                          <span className="ml-2 font-mono text-[#24406F] font-semibold">
                            {m.value.toFixed(m.unit === 'mm' ? 2 : 1)} {m.unit}
                          </span>
                          <span className="ml-2 font-mono text-[10.5px] text-[#6A6E78]">
                            ({m.kind === 'distance3d' ? 'Euclidiana 3D' : 'Ángulo espacial'})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onChangeMeasurements3D(measurements3D.filter((x) => x.id !== m.id))}
                          className="rounded p-1 text-[#6A6E78] hover:text-red-700"
                          aria-label="Eliminar medición 3D"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'bone' && (
            <div className="space-y-3">
              <p className="text-[#3A3D45]">
                Oculta tejido óseo de alta densidad en la vista 3D de forma instantánea y reversible (no modifica las unidades HU originales del estudio).
              </p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3">
                  <span className="flex justify-between font-medium">
                    <span>Umbral óseo (HU)</span>
                    <span className="font-mono">≥ {boneThresh} HU</span>
                  </span>
                  <input
                    type="range"
                    min={150}
                    max={1200}
                    step={10}
                    value={boneThresh}
                    onChange={(e) => setBoneThresh(Number(e.target.value))}
                    className="mt-2 w-full"
                  />
                </label>
                <label className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3">
                  <span className="flex justify-between font-medium">
                    <span>Dilatación morfológica</span>
                    <span className="font-mono">{boneDilate} vóxel(es)</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={boneDilate}
                    onChange={(e) => setBoneDilate(Number(e.target.value))}
                    className="mt-2 w-full"
                  />
                </label>
              </div>

              {segments.length > 0 && (
                <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3">
                  <p className="mb-1.5 font-medium">Proteger segmentos (ej. vasos con contraste):</p>
                  <div className="flex flex-wrap gap-2">
                    {segments.map((s) => {
                      const checked = protectIds.includes(s.id);
                      return (
                        <label key={s.id} className="inline-flex items-center gap-1.5 text-[11px]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setProtectIds((prev) =>
                                e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                              )
                            }
                          />
                          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
                          {s.name}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleBoneAction(true)}
                  className="rounded border border-[#24406F] bg-[#FBFAF6] px-3 py-1.5 font-medium text-[#24406F] hover:bg-[#EEF2F7]"
                >
                  Vista previa
                </button>
                <button
                  type="button"
                  onClick={() => handleBoneAction(false)}
                  className="rounded bg-[#24406F] px-3 py-1.5 font-medium text-white hover:bg-[#2E4F80]"
                >
                  Aplicar eliminación de hueso
                </button>
                <button
                  type="button"
                  onClick={handleRestoreBone}
                  className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-[#F6F3EC] px-3 py-1.5 hover:bg-[#EAE5DA]"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restaurar todo
                </button>
              </div>

              {bonePreview && (
                <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5 font-mono text-[11px]">
                  Vóxeles afectados: {bonePreview.hiddenVoxels.toLocaleString()} ({bonePreview.percentVolume}% del volumen) · {bonePreview.elapsedMs} ms
                </div>
              )}
            </div>
          )}

          {tab === 'mesh' && (
            <div className="space-y-2.5">
              <p className="text-[#3A3D45]">
                Exporta cada segmento 3D en formato estándar <strong>Wavefront OBJ</strong> en milímetros físicos (además de STL disponible en el panel de segmentación).
              </p>
              {segments.filter((s) => s.voxelCount > 0).length === 0 ? (
                <p className="py-8 text-center text-[#6A6E78]">
                  Segmenta primero una estructura con «Aislar» o «Pincel» en el panel derecho para exportar su malla OBJ.
                </p>
              ) : (
                segments
                  .filter((s) => s.voxelCount > 0)
                  .map((seg) => (
                    <div
                      key={seg.id}
                      className="flex items-center justify-between rounded border border-[#DEDAD0] bg-[#F6F3EC] px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: seg.color }} />
                        <span className="font-medium">{seg.name}</span>
                        <span className="font-mono text-[11px] text-[#6A6E78]">
                          {seg.volumeMl.toFixed(2)} mL · {seg.voxelCount.toLocaleString()} vox
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleExportObj(seg)}
                        className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white hover:bg-[#2E4F80]"
                      >
                        <Download className="h-3 w-3" /> Descargar .OBJ
                      </button>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
