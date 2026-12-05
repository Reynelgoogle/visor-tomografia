import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  FolderOpen,
  Link2,
  Plus,
  Trash2
} from 'lucide-react';
import type {
  ColorMapId,
  ComparisonDeltaEntry,
  LoadedSeries,
  Plane2D,
  VolumeData
} from '../types/dicom';
import {
  getDisplayMeta,
  patientLPSToVoxel,
  voxelToPatientLPS
} from '../dicom/dicomGeometry';
import { get2DColorLut } from '../utils/colormaps';
import { extractMprSliceHU, getPlaneDims } from '../utils/mprEngine';

type SyncMode = 'independent' | 'relative' | 'lps' | 'manual_offset';

interface CompareViewProps {
  primaryVolume: VolumeData;
  secondaryVolume: VolumeData | null;
  seriesList: LoadedSeries[];
  primaryUid: string;
  secondaryUid: string | null;
  ww: number;
  wl: number;
  invert: boolean;
  colormap: ColorMapId;
  anonymize: boolean;
  deltas: ComparisonDeltaEntry[];
  onSelectPrimary: (uid: string) => void;
  onSelectSecondary: (uid: string) => void;
  onOpenFilesForCompare: () => void;
  onChangeDeltas: (next: ComparisonDeltaEntry[]) => void;
  onExitCompare: () => void;
}

function parseDicomDateMs(raw?: string): number | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length < 8) return null;
  const y = Number(digits.slice(0, 4));
  const m = Number(digits.slice(4, 6)) - 1;
  const d = Number(digits.slice(6, 8));
  const dt = new Date(Date.UTC(y, m, d));
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

const SingleComparePane: React.FC<{
  title: string;
  accent: string;
  volume: VolumeData;
  plane: Plane2D;
  sliceIdx: number;
  ww: number;
  wl: number;
  invert: boolean;
  colormap: ColorMapId;
  anonymize: boolean;
  onSliceChange: (next: number) => void;
}> = ({
  title,
  accent,
  volume,
  plane,
  sliceIdx,
  ww,
  wl,
  invert,
  colormap,
  anonymize,
  onSliceChange
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const dims = getPlaneDims(volume, plane);
  const safeSlice = Math.max(0, Math.min(dims.maxSlice, sliceIdx));
  const meta = getDisplayMeta(volume.meta, anonymize);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pos = {
      x: Math.floor(volume.nx / 2),
      y: Math.floor(volume.ny / 2),
      z: Math.floor(volume.nz / 2),
      [dims.axis]: safeSlice
    };
    const hu = extractMprSliceHU(volume, plane, pos, 'thin', 1, 0);
    if (!offRef.current) offRef.current = document.createElement('canvas');
    const off = offRef.current;
    if (off.width !== dims.w || off.height !== dims.h) {
      off.width = dims.w;
      off.height = dims.h;
    }
    const octx = off.getContext('2d', { alpha: false });
    if (!octx) return;
    const imgData = octx.createImageData(dims.w, dims.h);
    const px32 = new Uint32Array(imgData.data.buffer);
    const effInv = invert !== Boolean(volume.geometry?.isMonochrome1);
    const lut = get2DColorLut(colormap, effInv);
    const lut32 = new Uint32Array(lut.buffer, lut.byteOffset, 256);
    const low = wl - ww / 2;
    const invR = 255 / Math.max(1, ww);
    for (let i = 0; i < hu.length; i++) {
      let idx = ((hu[i] - low) * invR) | 0;
      if (idx < 0) idx = 0;
      else if (idx > 255) idx = 255;
      px32[i] = lut32[idx];
    }
    octx.putImageData(imgData, 0, 0);

    const parent = canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(2, Math.round(rect.width * dpr));
    const ph = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, rect.width, rect.height);
    const physW = dims.w * dims.su;
    const physH = dims.h * dims.sv;
    const fit = Math.min(rect.width / Math.max(1, physW), rect.height / Math.max(1, physH));
    const dw = physW * fit;
    const dh = physH * fit;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, (rect.width - dw) / 2, (rect.height - dh) / 2, dw, dh);
  }, [volume, plane, safeSlice, ww, wl, invert, colormap, dims.axis, dims.h, dims.su, dims.sv, dims.w]);

  return (
    <div className="flex flex-col bg-black rounded-lg border border-[#DEDAD0] overflow-hidden min-h-0 min-w-0">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#FBFAF6] border-b border-[#DEDAD0] shrink-0">
        <span className="text-[13px] font-bold uppercase tracking-wider" style={{ color: accent }}>
          {title}
        </span>
        <span className="text-[13px] text-[#3A3D45] truncate">{meta.series}</span>
        <span className="font-mono text-[12.5px] text-[#6A6E78] shrink-0">
          {meta.studyDate} · {safeSlice + 1}/{dims.maxSlice + 1}
        </span>
      </div>
      <div
        className="relative flex-1 min-h-0 bg-black overflow-hidden"
        onWheel={(e) => {
          e.preventDefault();
          const step = (e.deltaY > 0 ? 1 : -1) * (e.shiftKey ? 5 : 1);
          onSliceChange(Math.max(0, Math.min(dims.maxSlice, safeSlice + step)));
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
        <div className="pointer-events-none absolute left-2 bottom-1.5 font-mono text-[12px] text-white/75 drop-shadow">
          {meta.patient} · {meta.modality} · {volume.nx}×{volume.ny}×{volume.nz}
        </div>
      </div>
      <div className="px-3 py-1 bg-[#F7F4EE] border-t border-[#DEDAD0]/80 flex items-center gap-2 shrink-0">
        <input
          type="range"
          min={0}
          max={dims.maxSlice}
          value={safeSlice}
          onChange={(e) => onSliceChange(Number(e.target.value))}
          className="flex-1 clinical-range"
        />
        <span className="font-mono text-[12px] text-[#6A6E78] w-16 text-right">
          {(safeSlice * dims.sliceSpacing).toFixed(1)} mm
        </span>
      </div>
    </div>
  );
};

export const CompareView: React.FC<CompareViewProps> = ({
  primaryVolume,
  secondaryVolume,
  seriesList,
  primaryUid,
  secondaryUid,
  ww,
  wl,
  invert,
  colormap,
  anonymize,
  deltas,
  onSelectPrimary,
  onSelectSecondary,
  onOpenFilesForCompare,
  onChangeDeltas,
  onExitCompare
}) => {
  const [plane, setPlane] = useState<Plane2D>('axial');
  const [sliceA, setSliceA] = useState(() => Math.floor(primaryVolume.nz / 2));
  const [sliceB, setSliceB] = useState(() => Math.floor((secondaryVolume?.nz ?? primaryVolume.nz) / 2));
  const [syncMode, setSyncMode] = useState<SyncMode>('independent');
  const [manualOffset, setManualOffset] = useState(0);
  const [syncWW, setSyncWW] = useState(true);
  const [wwB, setWwB] = useState(ww);
  const [wlB, setWlB] = useState(wl);

  // Evolution tracker draft row
  const [newLabel, setNewLabel] = useState('');
  const [newPrior, setNewPrior] = useState('');
  const [newCurr, setNewCurr] = useState('');
  const [newNotes, setNewNotes] = useState('');

  const dimsA = getPlaneDims(primaryVolume, plane);
  const dimsB = secondaryVolume ? getPlaneDims(secondaryVolume, plane) : dimsA;

  const sameFrameOfRef = Boolean(
    secondaryVolume &&
      primaryVolume.meta.frameOfReferenceUid &&
      secondaryVolume.meta.frameOfReferenceUid &&
      primaryVolume.meta.frameOfReferenceUid === secondaryVolume.meta.frameOfReferenceUid
  );

  // Never keep LPS sync if FrameOfReferenceUID doesn't match
  useEffect(() => {
    if (syncMode === 'lps' && !sameFrameOfRef) {
      setSyncMode('independent');
    }
  }, [sameFrameOfRef, syncMode]);

  useEffect(() => {
    setSliceA(Math.floor(dimsA.maxSlice / 2));
    setSliceB(Math.floor(dimsB.maxSlice / 2));
  }, [plane, primaryVolume.id, secondaryVolume?.id, dimsA.maxSlice, dimsB.maxSlice]);

  const dateDeltaText = useMemo(() => {
    if (!secondaryVolume) return null;
    const tA = parseDicomDateMs(primaryVolume.meta.studyDate);
    const tB = parseDicomDateMs(secondaryVolume.meta.studyDate);
    if (tA === null || tB === null) return 'Intervalo no determinable';
    const diffDays = Math.round(Math.abs(tA - tB) / 86_400_000);
    if (diffDays === 0) return 'Misma fecha (0 días)';
    if (diffDays < 60) return `Intervalo: ${diffDays} días`;
    return `Intervalo: ${diffDays} días (~${(diffDays / 30.44).toFixed(1)} meses)`;
  }, [primaryVolume.meta.studyDate, secondaryVolume]);

  const handleSliceAChange = (nextA: number) => {
    setSliceA(nextA);
    if (!secondaryVolume) return;
    if (syncMode === 'relative') {
      const frac = dimsA.maxSlice > 0 ? nextA / dimsA.maxSlice : 0;
      setSliceB(Math.round(frac * dimsB.maxSlice));
    } else if (syncMode === 'manual_offset') {
      setSliceB(Math.max(0, Math.min(dimsB.maxSlice, nextA + manualOffset)));
    } else if (syncMode === 'lps' && sameFrameOfRef) {
      const lps = voxelToPatientLPS(
        primaryVolume,
        plane === 'sagital' ? nextA : Math.floor(primaryVolume.nx / 2),
        plane === 'coronal' ? nextA : Math.floor(primaryVolume.ny / 2),
        plane === 'axial' ? nextA : Math.floor(primaryVolume.nz / 2)
      );
      const mapped = patientLPSToVoxel(secondaryVolume, lps);
      setSliceB(plane === 'axial' ? mapped.z : plane === 'coronal' ? mapped.y : mapped.x);
    }
  };

  const handleSliceBChange = (nextB: number) => {
    setSliceB(nextB);
    if (!secondaryVolume) return;
    if (syncMode === 'manual_offset') {
      setManualOffset(nextB - sliceA);
    } else if (syncMode === 'relative') {
      const frac = dimsB.maxSlice > 0 ? nextB / dimsB.maxSlice : 0;
      setSliceA(Math.round(frac * dimsA.maxSlice));
    }
  };

  const addDeltaRow = () => {
    const p = Number(newPrior);
    const c = Number(newCurr);
    if (!newLabel.trim() || !Number.isFinite(p) || !Number.isFinite(c)) return;
    onChangeDeltas([
      ...deltas,
      {
        id: `${Date.now()}`,
        label: newLabel.trim(),
        priorMm: p,
        currentMm: c,
        notes: newNotes.trim()
      }
    ]);
    setNewLabel('');
    setNewPrior('');
    setNewCurr('');
    setNewNotes('');
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-2">
      {/* Top comparison control bar */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-[#FBFAF6] border border-[#DEDAD0] text-[13px] shrink-0">
        <button
          type="button"
          onClick={onExitCompare}
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D2CCBE] bg-[#F0EDE5] text-[#2A2D35] hover:border-[#24406F]/60"
        >
          <ArrowLeft className="w-3 h-3" />
          Volver MPR
        </button>

        <div className="flex items-center gap-1">
          {(['axial', 'coronal', 'sagital'] as Plane2D[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPlane(p)}
              className={`px-2 py-1 rounded border capitalize ${
                plane === p
                  ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#5E77A0]'
                  : 'border-[#DEDAD0] bg-[#F3F0E8] text-[#6A6E78] hover:text-[#2A2D35]'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-1.5 text-[#6A6E78]">
          <Link2 className="w-3.5 h-3.5 text-[#9A6A1E]" />
          <select
            value={syncMode}
            onChange={(e) => setSyncMode(e.target.value as SyncMode)}
            className="px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#2A2D35] text-[13px]"
          >
            <option value="independent">Sin sincronizar (independiente)</option>
            <option value="relative">Índice relativo (%)</option>
            <option value="manual_offset">Desfase manual (Δz = {manualOffset})</option>
            <option value="lps" disabled={!sameFrameOfRef}>
              {sameFrameOfRef
                ? 'LPS verificado (mismo FrameOfReference)'
                : 'LPS no disponible (distinto FrameOfReference)'}
            </option>
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5 text-[#3A3D45] cursor-pointer">
          <input
            type="checkbox"
            checked={syncWW}
            onChange={(e) => {
              setSyncWW(e.target.checked);
              setWwB(ww);
              setWlB(wl);
            }}
            className="accent-cyan-500"
          />
          WW/WL enlazado
        </label>

        {dateDeltaText && (
          <span className="inline-flex items-center gap-1 font-mono text-[12.5px] text-[#8A5A12] ml-auto">
            <Calendar className="w-3 h-3" />
            {dateDeltaText}
          </span>
        )}
      </div>

      {/* Explicit spatial alignment disclaimer */}
      {secondaryVolume && !sameFrameOfRef && (
        <div className="flex items-center gap-2 px-3 py-1 rounded bg-[#F6EBD9]/30 border border-[#8A5A12]/40 text-[12.5px] text-[#8A5A12] shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#9A6A1E]" />
          <span>
            Las series no comparten <span className="font-mono">FrameOfReferenceUID</span>. No se
            asume registro espacial exacto; ajusta el corte de forma independiente o con desfase manual.
          </span>
        </div>
      )}

      {/* Dual selectors */}
      {seriesList.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 shrink-0 text-[13px]">
          <select
            value={primaryUid}
            onChange={(e) => onSelectPrimary(e.target.value)}
            className="px-2.5 py-1.5 rounded bg-[#FBFAF6] border border-[#24406F]/40 text-[#191C24]"
          >
            {seriesList.map((s) => (
              <option key={s.seriesUid} value={s.seriesUid}>
                Actual: #{s.seriesNumber} {s.seriesDesc} ({s.studyDate} · {s.sliceCount} img)
              </option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <select
              value={secondaryUid ?? ''}
              onChange={(e) => onSelectSecondary(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#FBFAF6] border border-[#A9662A]/40 text-[#191C24]"
            >
              <option value="">— Selecciona serie previa / comparativa —</option>
              {seriesList.map((s) => (
                <option key={s.seriesUid} value={s.seriesUid}>
                  Previo: #{s.seriesNumber} {s.seriesDesc} ({s.studyDate} · {s.sliceCount} img)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onOpenFilesForCompare}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#D2CCBE] bg-[#F0EDE5] text-[#2A2D35] hover:border-[#9A6A1E] shrink-0"
              title="Cargar otro estudio DICOM para comparar"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#9A6A1E]" />
              Cargar B
            </button>
          </div>
        </div>
      )}

      {/* Side-by-side viewports */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2 min-h-0">
        <SingleComparePane
          title="Actual (A)"
          accent="#06B6D4"
          volume={primaryVolume}
          plane={plane}
          sliceIdx={sliceA}
          ww={ww}
          wl={wl}
          invert={invert}
          colormap={colormap}
          anonymize={anonymize}
          onSliceChange={handleSliceAChange}
        />

        {secondaryVolume ? (
          <SingleComparePane
            title="Previo / Ref. (B)"
            accent="#F59E0B"
            volume={secondaryVolume}
            plane={plane}
            sliceIdx={sliceB}
            ww={syncWW ? ww : wwB}
            wl={syncWW ? wl : wlB}
            invert={invert}
            colormap={colormap}
            anonymize={anonymize}
            onSliceChange={handleSliceBChange}
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#D2CCBE] bg-[#F8F5EF] p-6 text-center">
            <p className="text-sm text-[#3A3D45] max-w-xs">
              Importa un segundo estudio DICOM (o elige otra serie del árbol izquierdo) para
              comparar lado a lado.
            </p>
            <button
              type="button"
              onClick={onOpenFilesForCompare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#A9662A]/20 border border-[#9A6A1E]/60 text-sm font-medium text-[#8A5A12] hover:bg-[#A9662A]/30"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Cargar estudio previo
            </button>
          </div>
        )}
      </div>

      {/* Compact evolutionary delta tracker */}
      <div className="rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] p-2.5 shrink-0 max-h-40 overflow-y-auto thin-scroll space-y-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
          <span className="font-semibold uppercase tracking-wider text-[#3A3D45] mr-2">
            Evolución de lesiones
          </span>
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Hallazgo (ej. Cálculo polo inf.)"
            className="w-40 px-2 py-0.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
          />
          <input
            type="number"
            step="0.1"
            value={newPrior}
            onChange={(e) => setNewPrior(e.target.value)}
            placeholder="Previo mm"
            className="w-20 px-2 py-0.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]"
          />
          <input
            type="number"
            step="0.1"
            value={newCurr}
            onChange={(e) => setNewCurr(e.target.value)}
            placeholder="Actual mm"
            className="w-20 px-2 py-0.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]"
          />
          <input
            type="text"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Nota evolutiva"
            className="flex-1 min-w-[120px] px-2 py-0.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
          />
          <button
            type="button"
            onClick={addDeltaRow}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#24406F]/20 border border-[#24406F]/60 text-[#5E77A0] hover:bg-[#24406F]/30"
          >
            <Plus className="w-3 h-3" /> Añadir
          </button>
        </div>

        {deltas.length > 0 && (
          <div className="divide-y divide-[#DEDAD0]/80 font-mono text-[12.5px]">
            {deltas.map((d) => {
              const diff = d.currentMm - d.priorMm;
              const pct = d.priorMm > 0 ? (diff / d.priorMm) * 100 : 0;
              const sign = diff > 0 ? '+' : '';
              const cls =
                Math.abs(diff) < 0.5
                  ? 'text-[#6A6E78]'
                  : diff > 0
                    ? 'text-[#B44343]'
                    : 'text-[#0E8A63]';
              return (
                <div key={d.id} className="flex items-center gap-3 py-1">
                  <span className="font-sans text-[#2A2D35] font-medium truncate w-44">
                    {d.label}
                  </span>
                  <span className="text-[#6A6E78]">
                    {d.priorMm.toFixed(1)} → {d.currentMm.toFixed(1)} mm
                  </span>
                  <span className={`font-semibold ${cls}`}>
                    {sign}
                    {diff.toFixed(1)} mm ({sign}
                    {pct.toFixed(1)}%)
                  </span>
                  <span className="font-sans text-[#6A6E78] truncate flex-1">{d.notes}</span>
                  <button
                    type="button"
                    onClick={() => onChangeDeltas(deltas.filter((x) => x.id !== d.id))}
                    className="text-[#8A8C92] hover:text-[#B44343]"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
