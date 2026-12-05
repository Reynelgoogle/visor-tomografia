import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Play, RotateCcw, SlidersHorizontal, Sparkles, Square } from 'lucide-react';
import type {
  ColorMapId,
  FusionMode,
  LoadedSeries,
  Plane2D,
  RegistrationTransform3D
} from '../types/dicom';
import { COLORMAP_OPTIONS, get2DColorLut } from '../utils/colormaps';
import { extractMprSliceHU, getPlaneDims } from '../utils/mprEngine';
import {
  createIdentityTransform,
  evaluateRegistrationMetrics,
  initializeTransformFromLps,
  loadSavedRegistration,
  runAutoRigidRegistration,
  sampleRegisteredSliceHU,
  saveRegistrationTransform
} from '../utils/registrationEngine';
import { recordPerfMetric } from '../utils/perfMonitor';

interface FusionViewProps {
  primary: LoadedSeries;
  allSeries: LoadedSeries[];
  secondaryUid: string;
  onChangeSecondaryUid: (uid: string) => void;
  ww: number;
  wl: number;
  invert: boolean;
  transform: RegistrationTransform3D;
  onChangeTransform: (t: RegistrationTransform3D) => void;
  opacity: number;
  onChangeOpacity: (v: number) => void;
  mode: FusionMode;
  onChangeMode: (m: FusionMode) => void;
  secondaryColormap: ColorMapId;
  onChangeSecondaryColormap: (c: ColorMapId) => void;
  onAudit?: (action: string, detail: string) => void;
}

export const FusionView: React.FC<FusionViewProps> = ({
  primary,
  allSeries,
  secondaryUid,
  onChangeSecondaryUid,
  ww,
  wl,
  invert,
  transform,
  onChangeTransform,
  opacity,
  onChangeOpacity,
  mode,
  onChangeMode,
  secondaryColormap,
  onChangeSecondaryColormap,
  onAudit
}) => {
  const secondary = useMemo(
    () =>
      allSeries.find((s) => s.seriesUid === secondaryUid) ??
      allSeries.find((s) => s.seriesUid !== primary.seriesUid) ??
      primary,
    [allSeries, secondaryUid, primary]
  );

  const [plane, setPlane] = useState<Plane2D>('axial');
  const dims = useMemo(() => getPlaneDims(primary.volume, plane), [primary.volume, plane]);
  const [slice, setSlice] = useState<number>(() => Math.floor(dims.maxSlice / 2));
  const [secWW, setSecWW] = useState<number>(
    () => secondary.volume.meta.defaultWW ?? Math.max(1, secondary.volume.huMax - secondary.volume.huMin)
  );
  const [secWL, setSecWL] = useState<number>(
    () => secondary.volume.meta.defaultWL ?? (secondary.volume.huMax + secondary.volume.huMin) / 2
  );
  const [flickerShowSecondary, setFlickerShowSecondary] = useState(false);
  const [runningAuto, setRunningAuto] = useState(false);
  const [autoPct, setAutoPct] = useState(0);
  const [showManual, setShowManual] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSideRef = useRef<HTMLCanvasElement | null>(null);
  const [cursorUv, setCursorUv] = useState<{ u: number; v: number } | null>(null);

  useEffect(() => {
    setSlice(Math.floor(dims.maxSlice / 2));
  }, [dims.maxSlice, primary.seriesUid]);

  // Restore saved transform for this series pair
  useEffect(() => {
    setSecWW(secondary.volume.meta.defaultWW ?? Math.max(1, secondary.volume.huMax - secondary.volume.huMin));
    setSecWL(secondary.volume.meta.defaultWL ?? (secondary.volume.huMax + secondary.volume.huMin) / 2);
    const saved = loadSavedRegistration(primary.seriesUid, secondary.seriesUid);
    if (saved) {
      onChangeTransform(saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primary.seriesUid, secondary.seriesUid]);

  // Flicker timer
  useEffect(() => {
    if (mode !== 'flicker') return;
    const id = window.setInterval(() => setFlickerShowSecondary((v) => !v), 550);
    return () => window.clearInterval(id);
  }, [mode]);

  // Render fusion canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const clampedSlice = Math.max(0, Math.min(dims.maxSlice, slice));
    const fixedVol = primary.volume;
    const pos = {
      x: Math.floor(fixedVol.nx / 2),
      y: Math.floor(fixedVol.ny / 2),
      z: Math.floor(fixedVol.nz / 2),
      [dims.axis]: clampedSlice
    };
    const baseBuf = new Float32Array(dims.w * dims.h);
    extractMprSliceHU(fixedVol, plane, pos, 'thin', 1, 0, baseBuf);
    const reg = sampleRegisteredSliceHU(fixedVol, secondary.volume, plane, clampedSlice, transform);

    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    const img = ctx.createImageData(dims.w, dims.h);
    const out = img.data;

    const baseInvert = invert !== Boolean(fixedVol.geometry?.isMonochrome1);
    const baseLut = get2DColorLut('gray', baseInvert);
    const secLut = get2DColorLut(secondaryColormap, false);

    const low1 = wl - ww / 2;
    const inv1 = 255 / Math.max(1, ww);
    const low2 = secWL - secWW / 2;
    const inv2 = 255 / Math.max(1, secWW);
    const alpha = Math.max(0, Math.min(1, opacity));

    for (let i = 0; i < baseBuf.length; i++) {
      let i1 = ((baseBuf[i] - low1) * inv1) | 0;
      if (i1 < 0) i1 = 0;
      else if (i1 > 255) i1 = 255;
      const br = baseLut[i1 * 4];
      const bg = baseLut[i1 * 4 + 1];
      const bb = baseLut[i1 * 4 + 2];

      const mv = reg.data[i];
      const hasM = Number.isFinite(mv);
      let i2 = hasM ? ((mv - low2) * inv2) | 0 : 0;
      if (i2 < 0) i2 = 0;
      else if (i2 > 255) i2 = 255;
      const sr = secLut[i2 * 4];
      const sg = secLut[i2 * 4 + 1];
      const sb = secLut[i2 * 4 + 2];

      const o = i * 4;
      if (mode === 'side-by-side') {
        out[o] = br;
        out[o + 1] = bg;
        out[o + 2] = bb;
      } else if (mode === 'flicker') {
        if (flickerShowSecondary && hasM) {
          out[o] = sr;
          out[o + 1] = sg;
          out[o + 2] = sb;
        } else {
          out[o] = br;
          out[o + 1] = bg;
          out[o + 2] = bb;
        }
      } else if (mode === 'difference') {
        const diff = hasM ? Math.min(255, Math.abs(i1 - i2) * 1.4) : 0;
        const posDiff = hasM && i2 >= i1;
        out[o] = posDiff ? diff : Math.round(br * 0.3);
        out[o + 1] = Math.round(diff * 0.25);
        out[o + 2] = !posDiff ? diff : Math.round(bb * 0.3);
      } else {
        // overlay
        if (hasM) {
          out[o] = Math.round(br * (1 - alpha) + sr * alpha);
          out[o + 1] = Math.round(bg * (1 - alpha) + sg * alpha);
          out[o + 2] = Math.round(bb * (1 - alpha) + sb * alpha);
        } else {
          out[o] = br;
          out[o + 1] = bg;
          out[o + 2] = bb;
        }
      }
      out[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);

    // Optional synced right canvas for side-by-side mode
    if (mode === 'side-by-side' && canvasSideRef.current) {
      const sc = canvasSideRef.current;
      sc.width = dims.w;
      sc.height = dims.h;
      const sctx = sc.getContext('2d', { alpha: false });
      if (sctx) {
        const simg = sctx.createImageData(dims.w, dims.h);
        for (let i = 0; i < reg.data.length; i++) {
          const mv = reg.data[i];
          const o = i * 4;
          if (!Number.isFinite(mv)) {
            simg.data[o] = 0;
            simg.data[o + 1] = 0;
            simg.data[o + 2] = 0;
          } else {
            let i2 = ((mv - low2) * inv2) | 0;
            if (i2 < 0) i2 = 0;
            else if (i2 > 255) i2 = 255;
            simg.data[o] = secLut[i2 * 4];
            simg.data[o + 1] = secLut[i2 * 4 + 1];
            simg.data[o + 2] = secLut[i2 * 4 + 2];
          }
          simg.data[o + 3] = 255;
        }
        sctx.putImageData(simg, 0, 0);
      }
    }
  }, [
    primary,
    secondary,
    plane,
    slice,
    dims,
    ww,
    wl,
    invert,
    secWW,
    secWL,
    transform,
    opacity,
    mode,
    secondaryColormap,
    flickerShowSecondary
  ]);

  const updateManual = (patch: Partial<RegistrationTransform3D>) => {
    const next: RegistrationTransform3D = {
      ...transform,
      ...patch,
      mode: 'manual',
      updatedAt: new Date().toISOString()
    };
    const m = evaluateRegistrationMetrics(primary.volume, secondary.volume, next, 12);
    next.metrics = {
      ncc: m.ncc,
      mae: m.mae,
      overlapPct: m.overlapPct,
      iterations: 0,
      elapsedMs: 0
    };
    onChangeTransform(next);
    saveRegistrationTransform(primary.seriesUid, secondary.seriesUid, next);
  };

  const handleAutoRegister = async () => {
    if (runningAuto) {
      abortRef.current?.abort();
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunningAuto(true);
    setAutoPct(0);
    setStatusMsg('Ejecutando registro rígido 3D (NCC multi-resolución)…');
    try {
      const res = await runAutoRigidRegistration(primary.volume, secondary.volume, {
        onProgress: (pct, ncc) => {
          setAutoPct(pct);
          setStatusMsg(`Optimizando… ${pct}% (NCC ${ncc.toFixed(3)})`);
        },
        signal: ctrl.signal
      });
      onChangeTransform(res);
      saveRegistrationTransform(primary.seriesUid, secondary.seriesUid, res);
      if (res.metrics) {
        recordPerfMetric('registerMs', res.metrics.elapsedMs, `NCC=${res.metrics.ncc}`);
      }
      onAudit?.(
        'FUSION_AUTO_REGISTER',
        `Registro rígido 3D completado (NCC=${res.metrics?.ncc ?? 0}, solapamiento=${res.metrics?.overlapPct ?? 0}%)`
      );
      setStatusMsg(
        `Alineación automática lista · NCC ${res.metrics?.ncc.toFixed(3)} · Solapamiento ${res.metrics?.overlapPct}% (${res.metrics?.elapsedMs} ms)`
      );
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'Registro cancelado.');
    } finally {
      setRunningAuto(false);
    }
  };

  const handleInitLps = () => {
    const res = initializeTransformFromLps(primary.volume, secondary.volume);
    onChangeTransform(res);
    saveRegistrationTransform(primary.seriesUid, secondary.seriesUid, res);
    setStatusMsg(`Inicializado por origen DICOM LPS (NCC ${res.metrics?.ncc.toFixed(3) ?? '—'}).`);
  };

  const handleReset = () => {
    const id = createIdentityTransform();
    onChangeTransform(id);
    saveRegistrationTransform(primary.seriesUid, secondary.seriesUid, id);
    setStatusMsg('Transformación restablecida a identidad.');
  };

  const modeLabel =
    transform.mode === 'manual'
      ? 'Alineación MANUAL (verificar visualmente)'
      : transform.mode === 'auto-intensity'
        ? 'Registro automático 3D (NCC)'
        : transform.mode === 'auto-lps'
          ? 'Inicialización DICOM LPS'
          : transform.mode === 'auto-landmarks'
            ? 'Registro por puntos anatómicos'
            : 'Sin transformar (identidad)';

  const aspectRatio = `${Math.max(1, dims.w * dims.su)} / ${Math.max(1, dims.h * dims.sv)}`;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#F1F0EA] text-[#191C24]">
      {/* Control strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DEDAD0] bg-[#FBFAF6] px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#24406F]">
            <Layers className="h-3.5 w-3.5" /> Fusión 2D / Registro rígido 3D
          </span>
          <span className="text-[11px] text-[#6A6E78]">Base: {primary.seriesDesc.slice(0, 24)}</span>
          <label className="flex items-center gap-1 text-[11px]">
            <span className="text-[#6A6E78]">Secundaria:</span>
            <select
              value={secondary.seriesUid}
              onChange={(e) => onChangeSecondaryUid(e.target.value)}
              className="rounded border border-[#D2CCBE] bg-[#F6F3EC] px-1.5 py-0.5 text-[11px]"
            >
              {allSeries.map((s) => (
                <option key={s.seriesUid} value={s.seriesUid}>
                  #{s.seriesNumber} [{s.modality}] {s.seriesDesc} ({s.sliceCount})
                </option>
              ))}
            </select>
          </label>
          <select
            value={plane}
            onChange={(e) => setPlane(e.target.value as Plane2D)}
            className="rounded border border-[#D2CCBE] bg-[#F6F3EC] px-1.5 py-0.5 text-[11px]"
          >
            <option value="axial">Axial</option>
            <option value="coronal">Coronal</option>
            <option value="sagital">Sagital</option>
          </select>
          <select
            value={mode}
            onChange={(e) => onChangeMode(e.target.value as FusionMode)}
            className="rounded border border-[#D2CCBE] bg-[#F6F3EC] px-1.5 py-0.5 text-[11px]"
          >
            <option value="overlay">Superposición (α)</option>
            <option value="difference">Diferencia</option>
            <option value="side-by-side">Lado a lado sincronizado</option>
            <option value="flicker">Parpadeo (flicker)</option>
          </select>
          <select
            value={secondaryColormap}
            onChange={(e) => onChangeSecondaryColormap(e.target.value as ColorMapId)}
            className="rounded border border-[#D2CCBE] bg-[#F6F3EC] px-1.5 py-0.5 text-[11px]"
          >
            {COLORMAP_OPTIONS.map((c) => (
              <option key={c.id} value={c.id}>
                LUT: {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleInitLps}
            className="rounded border border-[#D2CCBE] bg-[#F6F3EC] px-2 py-1 text-[11px] hover:bg-[#EAE5DA]"
          >
            Alinear LPS
          </button>
          <button
            type="button"
            onClick={handleAutoRegister}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium text-white ${
              runningAuto ? 'bg-amber-700 hover:bg-amber-800' : 'bg-[#24406F] hover:bg-[#2E4F80]'
            }`}
          >
            {runningAuto ? <Square className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
            {runningAuto ? `Cancelar (${autoPct}%)` : 'Auto rígido 3D'}
          </button>
          <button
            type="button"
            onClick={handleReset}
            title="Restablecer transformación"
            className="rounded border border-[#D2CCBE] bg-[#F6F3EC] p-1 hover:bg-[#EAE5DA]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] ${
              showManual
                ? 'border-[#24406F] bg-[#24406F]/10 text-[#24406F]'
                : 'border-[#D2CCBE] bg-[#F6F3EC]'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" /> Ajuste
          </button>
        </div>
      </div>

      {/* Warning/Status banner distinguishing manual vs automatic */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1 text-[11px] ${
          transform.mode === 'manual'
            ? 'border-amber-300 bg-amber-50 text-amber-900'
            : 'border-[#DEDAD0] bg-[#F6F3EC] text-[#3A3D45]'
        }`}
      >
        <span className="font-medium">{modeLabel}</span>
        <span className="font-mono text-[10.5px]">
          T({transform.txMm.toFixed(1)}, {transform.tyMm.toFixed(1)}, {transform.tzMm.toFixed(1)}) mm ·
          R({transform.rxDeg.toFixed(1)}°, {transform.ryDeg.toFixed(1)}°, {transform.rzDeg.toFixed(1)}°)
          {transform.scale !== 1 ? ` · Esc ${transform.scale.toFixed(2)}×` : ''}
          {transform.metrics
            ? ` · NCC ${transform.metrics.ncc.toFixed(3)} · Solap. ${transform.metrics.overlapPct}%`
            : ''}
        </span>
      </div>
      {statusMsg && (
        <div className="border-b border-[#DEDAD0] bg-[#FBFAF6] px-3 py-1 text-[11px] text-[#24406F]">
          {statusMsg}
        </div>
      )}

      {/* Main area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Image stage */}
        <div
          className="relative flex flex-1 items-center justify-center gap-2 bg-black p-2"
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY > 0 ? 1 : -1;
            setSlice((prev) => Math.max(0, Math.min(dims.maxSlice, prev + delta)));
          }}
        >
          <div
            className="relative max-h-full max-w-full flex-1 flex items-center justify-center"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setCursorUv({
                u: (e.clientX - rect.left) / Math.max(1, rect.width),
                v: (e.clientY - rect.top) / Math.max(1, rect.height)
              });
            }}
            onMouseLeave={() => setCursorUv(null)}
          >
            <canvas
              ref={canvasRef}
              style={{ aspectRatio }}
              className="max-h-full max-w-full object-contain"
            />
            {cursorUv && mode === 'side-by-side' && (
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage: `linear-gradient(to right, transparent calc(${cursorUv.u * 100}% - 0.5px), rgba(56,189,248,0.7) ${cursorUv.u * 100}%, transparent calc(${cursorUv.u * 100}% + 0.5px)), linear-gradient(to bottom, transparent calc(${cursorUv.v * 100}% - 0.5px), rgba(56,189,248,0.7) ${cursorUv.v * 100}%, transparent calc(${cursorUv.v * 100}% + 0.5px))`
                }}
              />
            )}
            <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-2 py-0.5 font-mono text-[11px] text-white">
              {plane.toUpperCase()} {slice + 1}/{dims.maxSlice + 1}
              {mode === 'overlay' ? ` · α ${Math.round(opacity * 100)}%` : ''}
              {mode === 'flicker' ? (flickerShowSecondary ? ' · SECUNDARIA' : ' · BASE') : ''}
            </div>
          </div>

          {mode === 'side-by-side' && (
            <div className="relative max-h-full max-w-full flex-1 flex items-center justify-center">
              <canvas
                ref={canvasSideRef}
                style={{ aspectRatio }}
                className="max-h-full max-w-full object-contain"
              />
              {cursorUv && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    backgroundImage: `linear-gradient(to right, transparent calc(${cursorUv.u * 100}% - 0.5px), rgba(250,204,21,0.75) ${cursorUv.u * 100}%, transparent calc(${cursorUv.u * 100}% + 0.5px)), linear-gradient(to bottom, transparent calc(${cursorUv.v * 100}% - 0.5px), rgba(250,204,21,0.75) ${cursorUv.v * 100}%, transparent calc(${cursorUv.v * 100}% + 0.5px))`
                  }}
                />
              )}
              <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/65 px-2 py-0.5 font-mono text-[11px] text-amber-200">
                REGISTRADA · {secondary.modality}
              </div>
            </div>
          )}
        </div>

        {/* Side adjustment panel */}
        {showManual && (
          <aside className="w-64 shrink-0 overflow-y-auto border-l border-[#DEDAD0] bg-[#FBFAF6] p-3 text-xs space-y-3">
            <div>
              <label className="flex justify-between text-[11px] font-medium">
                <span>Corte ({plane})</span>
                <span className="font-mono">{slice + 1}/{dims.maxSlice + 1}</span>
              </label>
              <input
                type="range"
                min={0}
                max={dims.maxSlice}
                value={slice}
                onChange={(e) => setSlice(Number(e.target.value))}
                className="mt-1 w-full"
              />
            </div>

            {mode === 'overlay' && (
              <div>
                <label className="flex justify-between text-[11px] font-medium">
                  <span>Opacidad fusión</span>
                  <span className="font-mono">{Math.round(opacity * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={opacity}
                  onChange={(e) => onChangeOpacity(Number(e.target.value))}
                  className="mt-1 w-full"
                />
              </div>
            )}

            <div className="border-t border-[#DEDAD0] pt-2.5 space-y-2">
              <p className="text-[11px] font-semibold text-[#24406F]">Ventana serie secundaria</p>
              <label className="block text-[11px]">
                <span className="flex justify-between">
                  <span>WW</span>
                  <span className="font-mono">{Math.round(secWW)}</span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={4000}
                  value={secWW}
                  onChange={(e) => setSecWW(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="block text-[11px]">
                <span className="flex justify-between">
                  <span>WL</span>
                  <span className="font-mono">{Math.round(secWL)}</span>
                </span>
                <input
                  type="range"
                  min={-1024}
                  max={2000}
                  value={secWL}
                  onChange={(e) => setSecWL(Number(e.target.value))}
                  className="w-full"
                />
              </label>
            </div>

            <div className="border-t border-[#DEDAD0] pt-2.5 space-y-2">
              <p className="text-[11px] font-semibold text-[#24406F]">Ajuste manual 3D</p>
              {(
                [
                  ['txMm', 'Traslación X (mm)', -120, 120, 0.5],
                  ['tyMm', 'Traslación Y (mm)', -120, 120, 0.5],
                  ['tzMm', 'Traslación Z (mm)', -150, 150, 0.5],
                  ['rxDeg', 'Rotación X (°)', -45, 45, 0.5],
                  ['ryDeg', 'Rotación Y (°)', -45, 45, 0.5],
                  ['rzDeg', 'Rotación Z (°)', -45, 45, 0.5],
                  ['scale', 'Escala manual', 0.5, 1.8, 0.01]
                ] as const
              ).map(([key, label, min, max, step]) => (
                <label key={key} className="block text-[10.5px]">
                  <span className="flex justify-between text-[#3A3D45]">
                    <span>{label}</span>
                    <span className="font-mono">{transform[key].toFixed(key === 'scale' ? 2 : 1)}</span>
                  </span>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={transform[key]}
                    onChange={(e) => updateManual({ [key]: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
              ))}
            </div>

            {allSeries.length < 2 && (
              <div className="rounded border border-amber-300 bg-amber-50 p-2 text-[10.5px] text-amber-900">
                <Play className="mr-1 inline h-3 w-3" />
                Solo hay 1 serie cargada. Importa una segunda serie (PET-TC, RM-TC o multifase) para fusionar series distintas.
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
