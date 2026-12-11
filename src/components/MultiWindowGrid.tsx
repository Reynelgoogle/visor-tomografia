import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, FolderPlus, Fullscreen, Maximize2, Plus, RotateCcw, X } from 'lucide-react';
import { toggleTargetFullscreen } from '../utils/detachedWindowBridge';
import type {
  FloatingWindowRect,
  Plane2D,
  StudyWindowSnapshot,
  WindowArrangementMode
} from '../types/dicom';
import { get2DColorLut } from '../utils/colormaps';
import { extractMprSliceHU, getPlaneDims } from '../utils/mprEngine';
import { applyVoiLutNormalized } from '../utils/weasisClinical';

interface MultiWindowGridProps {
  windows: StudyWindowSnapshot[];
  activeWindowId: string | null;
  mode: Exclude<WindowArrangementMode, 'tabs'>;
  syncScroll: boolean;
  anonymize: boolean;
  onFocusWindow: (id: string) => void;
  onMaximizeWindow: (id: string) => void;
  onCloseWindow: (id: string) => void;
  onUpdateWindow: (id: string, patch: Partial<StudyWindowSnapshot>) => void;
  onScrollSlice: (sourceId: string, plane: Plane2D, nextSlice: number, normPos: number) => void;
  onSelectSeriesInWindow: (windowId: string, seriesUid: string) => void;
  onNewWindowFiles: () => void;
  onNewWindowFolder: () => void;
  onDetachWindow?: (id: string) => void;
  onFullscreenWindow?: (id: string, el: HTMLElement | null) => void;
}

interface SubWindowCardProps {
  win: StudyWindowSnapshot;
  index: number;
  isActive: boolean;
  isFloating: boolean;
  anonymize: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onFocus: () => void;
  onMaximize: () => void;
  onClose: () => void;
  onUpdate: (patch: Partial<StudyWindowSnapshot>) => void;
  onScrollSlice: (plane: Plane2D, nextSlice: number, normPos: number) => void;
  onSelectSeries: (seriesUid: string) => void;
  onDetach?: () => void;
  onFullscreen?: (el: HTMLElement | null) => void;
}

const StudySubWindowCard: React.FC<SubWindowCardProps> = ({
  win,
  index,
  isActive,
  isFloating,
  anonymize,
  containerRef,
  onFocus,
  onMaximize,
  onClose,
  onUpdate,
  onScrollSlice,
  onSelectSeries,
  onDetach,
  onFullscreen
}) => {
  const plane: Plane2D = win.tilePlane ?? 'axial';
  const cardRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const sliceHuRef = useRef<Float32Array>(new Float32Array(0));
  const [zoom, setZoom] = useState(1);

  const dims = getPlaneDims(win.volume, plane);
  const curSlice = Math.max(0, Math.min(dims.maxSlice, win.pos[dims.axis]));
  const isMono1 = Boolean(win.volume.geometry?.isMonochrome1);
  const effectiveInvert = win.invert !== isMono1;

  const wlDragRef = useRef<{ startX: number; startY: number; ww: number; wl: number } | null>(null);
  const moveDragRef = useRef<{
    kind: 'move' | 'resize';
    startX: number;
    startY: number;
    orig: FloatingWindowRect;
  } | null>(null);

  const renderSlice = useCallback(() => {
    const body = bodyRef.current;
    const canvas = canvasRef.current;
    if (!body || !canvas || win.volume.nx <= 0 || win.volume.ny <= 0 || win.volume.nz <= 0) return;

    const rect = body.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(rect.width * dpr);
    const ph = Math.round(rect.height * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    const total = dims.w * dims.h;
    if (sliceHuRef.current.length !== total) {
      sliceHuRef.current = new Float32Array(total);
    }
    extractMprSliceHU(
      win.volume,
      plane,
      win.pos,
      win.projMode,
      win.slabMm,
      0,
      sliceHuRef.current,
      0,
      'linear'
    );

    if (!offRef.current) offRef.current = document.createElement('canvas');
    const off = offRef.current;
    if (off.width !== dims.w || off.height !== dims.h) {
      off.width = dims.w;
      off.height = dims.h;
    }
    const offCtx = off.getContext('2d', { alpha: false });
    if (!offCtx) return;

    const imgData = offCtx.createImageData(dims.w, dims.h);
    const px32 = new Uint32Array(imgData.data.buffer);
    const lut = get2DColorLut(win.colormap, effectiveInvert);
    const lut32 = new Uint32Array(lut.buffer, lut.byteOffset, 256);
    const safeW = Math.max(1, win.ww);
    const hu = sliceHuRef.current;

    if (win.lutShape === 'linear') {
      const low = win.wl - safeW * 0.5;
      const inv = 255 / safeW;
      for (let i = 0; i < total; i++) {
        let k = ((hu[i] - low) * inv) | 0;
        if (k < 0) k = 0;
        else if (k > 255) k = 255;
        px32[i] = lut32[k];
      }
    } else {
      const LUT_SIZE = 1024;
      const sMin = win.lutShape === 'sigmoid' ? win.wl - safeW * 2.5 : win.wl - safeW * 0.5;
      const sMax = win.lutShape === 'sigmoid' ? win.wl + safeW * 2.5 : win.wl + safeW * 0.5;
      const span = Math.max(1, sMax - sMin);
      const curve = new Uint32Array(LUT_SIZE);
      for (let k = 0; k < LUT_SIZE; k++) {
        const val = sMin + (k / (LUT_SIZE - 1)) * span;
        const n = applyVoiLutNormalized(val, safeW, win.wl, win.lutShape);
        curve[k] = lut32[Math.max(0, Math.min(255, (n * 255 + 0.5) | 0))];
      }
      const scale = (LUT_SIZE - 1) / span;
      for (let i = 0; i < total; i++) {
        let k = ((hu[i] - sMin) * scale) | 0;
        if (k < 0) k = 0;
        else if (k >= LUT_SIZE) k = LUT_SIZE - 1;
        px32[i] = curve[k];
      }
    }

    offCtx.putImageData(imgData, 0, 0);

    // Apply burned-in PHI shutter blackout inside multi-window tiles too
    if (win.shutterBoxes.length > 0) {
      offCtx.fillStyle = '#000000';
      for (const sb of win.shutterBoxes) {
        if (sb.view !== plane) continue;
        if (!sb.applyAllSlices && sb.slice !== curSlice) continue;
        const x1 = Math.max(0, Math.floor(Math.min(sb.u1, sb.u2)));
        const y1 = Math.max(0, Math.floor(Math.min(sb.v1, sb.v2)));
        const x2 = Math.min(dims.w, Math.ceil(Math.max(sb.u1, sb.u2)));
        const y2 = Math.min(dims.h, Math.ceil(Math.max(sb.v1, sb.v2)));
        if (x2 > x1 && y2 > y1) offCtx.fillRect(x1, y1, x2 - x1, y2 - y1);
      }
    }

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, rect.width, rect.height);

    const physW = dims.w * dims.su;
    const physH = dims.h * dims.sv;
    const baseFit = Math.min(rect.width / Math.max(1e-3, physW), rect.height / Math.max(1e-3, physH));
    const drawW = physW * baseFit * zoom;
    const drawH = physH * baseFit * zoom;
    const ox = (rect.width - drawW) / 2;
    const oy = (rect.height - drawH) / 2;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, ox, oy, drawW, drawH);

    // Imported RTSTRUCT contours (axial)
    if (plane === 'axial' && win.importedRtRois.length > 0) {
      const sx = drawW / dims.w;
      const sy = drawH / dims.h;
      for (const roi of win.importedRtRois) {
        if (!roi.visible) continue;
        for (const c of roi.contours) {
          if (Math.abs(c.sliceZ - curSlice) > 0.5 || c.points.length < 2) continue;
          ctx.save();
          ctx.strokeStyle = roi.color || '#38BDF8';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(ox + (c.points[0].u + 0.5) * sx, oy + (c.points[0].v + 0.5) * sy);
          for (let i = 1; i < c.points.length; i++) {
            ctx.lineTo(ox + (c.points[i].u + 0.5) * sx, oy + (c.points[i].v + 0.5) * sy);
          }
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }, [
    curSlice,
    dims.h,
    dims.su,
    dims.sv,
    dims.w,
    effectiveInvert,
    plane,
    win.colormap,
    win.importedRtRois,
    win.lutShape,
    win.pos,
    win.projMode,
    win.shutterBoxes,
    win.slabMm,
    win.volume,
    win.wl,
    win.ww,
    zoom
  ]);

  useEffect(() => {
    renderSlice();
  }, [renderSlice]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const ro = new ResizeObserver(() => renderSlice());
    ro.observe(body);
    return () => ro.disconnect();
  }, [renderSlice]);

  // Drag/resize global handlers for floating MDI mode
  const startFloatingDrag = (e: React.PointerEvent, kind: 'move' | 'resize') => {
    if (!isFloating) return;
    e.stopPropagation();
    onFocus();
    const fallback: FloatingWindowRect = {
      x: 24 + (index % 5) * 32,
      y: 20 + (index % 5) * 28,
      w: 520,
      h: 400,
      zIndex: index + 1
    };
    const orig = win.floatingRect ?? fallback;
    moveDragRef.current = { kind, startX: e.clientX, startY: e.clientY, orig };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onFloatingDragMove = (e: React.PointerEvent) => {
    const d = moveDragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const bounds = containerRef.current?.getBoundingClientRect();
    const maxW = bounds ? bounds.width : 1200;
    const maxH = bounds ? bounds.height : 800;

    if (d.kind === 'move') {
      const nextX = Math.max(0, Math.min(Math.max(0, maxW - 140), d.orig.x + dx));
      const nextY = Math.max(0, Math.min(Math.max(0, maxH - 64), d.orig.y + dy));
      onUpdate({ floatingRect: { ...d.orig, x: nextX, y: nextY } });
    } else {
      const nextW = Math.max(260, Math.min(maxW - d.orig.x, d.orig.w + dx));
      const nextH = Math.max(210, Math.min(maxH - d.orig.y, d.orig.h + dy));
      onUpdate({ floatingRect: { ...d.orig, w: nextW, h: nextH } });
    }
  };

  const endFloatingDrag = () => {
    moveDragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    onFocus();
    if (e.ctrlKey || e.metaKey) {
      setZoom((z) => Math.max(0.4, Math.min(6, z * (e.deltaY < 0 ? 1.12 : 0.89))));
      return;
    }
    const step = (e.deltaY > 0 ? 1 : -1) * (e.shiftKey ? 5 : 1);
    const nextSlice = Math.max(0, Math.min(dims.maxSlice, curSlice + step));
    const norm = dims.maxSlice > 0 ? nextSlice / dims.maxSlice : 0;
    onScrollSlice(plane, nextSlice, norm);
  };

  const titleText = anonymize ? `Estudio ${index + 1} (Anónimo)` : win.title || `Estudio ${index + 1}`;
  const floatRect: FloatingWindowRect | undefined = isFloating
    ? win.floatingRect ?? {
        x: 24 + (index % 5) * 34,
        y: 20 + (index % 5) * 28,
        w: 520,
        h: 400,
        zIndex: index + 1
      }
    : undefined;

  return (
    <section
      ref={cardRef}
      onPointerDown={onFocus}
      style={
        floatRect
          ? {
              position: 'absolute',
              left: floatRect.x,
              top: floatRect.y,
              width: floatRect.w,
              height: floatRect.h,
              zIndex: floatRect.zIndex
            }
          : undefined
      }
      className={`flex flex-col rounded-lg overflow-hidden bg-black border min-w-0 min-h-0 ${
        isActive
          ? 'border-[#24406F] shadow-xl ring-1 ring-[#24406F]/35'
          : 'border-[#C8C2B4] shadow-md'
      }`}
    >
      {/* Window Title Bar */}
      <div
        onPointerDown={(e) => startFloatingDrag(e, 'move')}
        onPointerMove={onFloatingDragMove}
        onPointerUp={endFloatingDrag}
        onPointerCancel={endFloatingDrag}
        onDoubleClick={onMaximize}
        className={`flex items-center gap-1.5 px-2 py-1 border-b border-[#D4CFC2] shrink-0 select-none ${
          isFloating ? 'cursor-move' : ''
        } ${isActive ? 'bg-[#E6EBF3] text-[#191C24]' : 'bg-[#F6F3EC] text-[#3A3D45]'}`}
      >
        <span className="px-1 rounded bg-[#24406F] text-[#FBFAF6] font-mono text-[10px] font-bold shrink-0">
          {win.modality || 'CT'}
        </span>
        <span className="text-[12px] font-semibold truncate">{titleText}</span>

        {win.loadedSeries.length > 1 && (
          <select
            value={win.activeSeriesUid ?? ''}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onSelectSeries(e.target.value)}
            className="ml-1 max-w-[140px] px-1 py-0.5 rounded border border-[#C8C2B4] bg-[#FBFAF6] text-[10.5px] text-[#191C24] truncate"
            title="Cambiar serie dentro de esta ventana"
          >
            {win.loadedSeries.map((s) => (
              <option key={s.seriesUid} value={s.seriesUid}>
                {s.seriesDesc} ({s.volume.nz})
              </option>
            ))}
          </select>
        )}

        <div className="ml-auto flex items-center gap-0.5 shrink-0" onPointerDown={(e) => e.stopPropagation()}>
          {(['axial', 'coronal', 'sagital'] as Plane2D[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onUpdate({ tilePlane: p })}
              className={`px-1 py-0.5 rounded text-[10px] font-mono font-bold transition-colors ${
                plane === p
                  ? 'bg-[#24406F] text-[#FBFAF6]'
                  : 'text-[#555963] hover:bg-[#DEDAD0]/80'
              }`}
              title={`Plano ${p}`}
            >
              {p === 'axial' ? 'Ax' : p === 'coronal' ? 'Co' : 'Sa'}
            </button>
          ))}
          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Restablecer zoom"
              className="p-0.5 ml-0.5 rounded text-[#555963] hover:text-[#191C24]"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onMaximize}
            title="Abrir estudio completo en pestaña principal (MPR + 3D + herramientas)"
            className="p-1 ml-0.5 rounded text-[#555963] hover:text-[#24406F] hover:bg-[#FBFAF6]"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (onFullscreen) onFullscreen(cardRef.current);
              else void toggleTargetFullscreen(cardRef.current);
            }}
            title="Abrir esta ventana en pantalla completa (Esc para salir)"
            className="p-1 rounded text-[#555963] hover:text-[#24406F] hover:bg-[#FBFAF6]"
          >
            <Fullscreen className="w-3 h-3" />
          </button>
          {onDetach && (
            <button
              type="button"
              onClick={onDetach}
              title="Sacar estudio a ventana externa independiente (multi-monitor)"
              className="p-1 rounded text-[#555963] hover:text-[#24406F] hover:bg-[#FBFAF6]"
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="Cerrar ventana"
            className="p-1 rounded text-[#555963] hover:text-rose-700 hover:bg-rose-100/70"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Interactive DICOM Canvas */}
      <div
        ref={bodyRef}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          onFocus();
          if (e.button === 0 || e.button === 2) {
            wlDragRef.current = { startX: e.clientX, startY: e.clientY, ww: win.ww, wl: win.wl };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          const d = wlDragRef.current;
          if (!d) return;
          const dx = e.clientX - d.startX;
          const dy = e.clientY - d.startY;
          onUpdate({
            ww: Math.max(10, Math.min(8000, d.ww + dx * 2.5)),
            wl: Math.max(-1500, Math.min(3500, d.wl - dy * 2.5))
          });
        }}
        onPointerUp={() => {
          wlDragRef.current = null;
        }}
        onPointerCancel={() => {
          wlDragRef.current = null;
        }}
        className="relative flex-1 min-h-0 overflow-hidden bg-black cursor-crosshair select-none touch-none"
      >
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
        <div className="pointer-events-none absolute top-1.5 left-2 font-mono text-[11px] text-white/80 drop-shadow">
          {plane.toUpperCase()} {curSlice + 1}/{dims.maxSlice + 1}
        </div>
        <div className="pointer-events-none absolute bottom-1.5 left-2 font-mono text-[10.5px] text-white/75 drop-shadow">
          WW {Math.round(win.ww)} · WL {Math.round(win.wl)}
          {win.lutShape !== 'linear' ? ` · ${win.lutShape.slice(0, 3).toUpperCase()}` : ''}
        </div>
        <div className="pointer-events-none absolute bottom-1.5 right-2 font-mono text-[10.5px] text-white/70 drop-shadow">
          Arrastra: W/L · Rueda: corte
        </div>

        {/* Bottom-right resize grip for floating MDI windows */}
        {isFloating && (
          <div
            onPointerDown={(e) => startFloatingDrag(e, 'resize')}
            onPointerMove={onFloatingDragMove}
            onPointerUp={endFloatingDrag}
            onPointerCancel={endFloatingDrag}
            title="Redimensionar ventana"
            className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize z-10"
            style={{
              background:
                'linear-gradient(135deg, transparent 45%, rgba(251,250,246,0.55) 45%, rgba(251,250,246,0.55) 58%, transparent 58%, transparent 72%, rgba(251,250,246,0.75) 72%)'
            }}
          />
        )}
      </div>

      {/* Compact slice slider footer */}
      <div className="flex items-center gap-2 px-2 py-1 bg-[#F6F3EC] border-t border-[#DEDAD0] shrink-0">
        <input
          type="range"
          min={0}
          max={Math.max(0, dims.maxSlice)}
          value={curSlice}
          onChange={(e) => {
            const next = Number(e.target.value);
            const norm = dims.maxSlice > 0 ? next / dims.maxSlice : 0;
            onScrollSlice(plane, next, norm);
          }}
          className="flex-1 h-1.5 accent-[#24406F]"
        />
        <span className="font-mono text-[10.5px] text-[#6A6E78] w-14 text-right">
          {curSlice + 1}/{dims.maxSlice + 1}
        </span>
      </div>
    </section>
  );
};

export const MultiWindowGrid: React.FC<MultiWindowGridProps> = ({
  windows,
  activeWindowId,
  mode,
  anonymize,
  onFocusWindow,
  onMaximizeWindow,
  onCloseWindow,
  onUpdateWindow,
  onScrollSlice,
  onSelectSeriesInWindow,
  onNewWindowFiles,
  onNewWindowFolder,
  onDetachWindow,
  onFullscreenWindow
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  if (mode === 'floating') {
    return (
      <div
        ref={containerRef}
        className="relative flex-1 min-h-0 overflow-hidden rounded-lg border border-[#D4CFC2] bg-[#E5E1D6]"
        style={{
          backgroundImage: 'radial-gradient(rgba(36,64,111,0.12) 1px, transparent 1px)',
          backgroundSize: '18px 18px'
        }}
      >
        {windows.map((win, idx) => (
          <StudySubWindowCard
            key={win.id}
            win={win}
            index={idx}
            isActive={win.id === activeWindowId}
            isFloating
            anonymize={anonymize}
            containerRef={containerRef}
            onFocus={() => onFocusWindow(win.id)}
            onMaximize={() => onMaximizeWindow(win.id)}
            onClose={() => onCloseWindow(win.id)}
            onUpdate={(patch) => onUpdateWindow(win.id, patch)}
            onScrollSlice={(plane, nextSlice, normPos) =>
              onScrollSlice(win.id, plane, nextSlice, normPos)
            }
            onSelectSeries={(uid) => onSelectSeriesInWindow(win.id, uid)}
            onDetach={onDetachWindow ? () => onDetachWindow(win.id) : undefined}
            onFullscreen={
              onFullscreenWindow ? (el) => onFullscreenWindow(win.id, el) : undefined
            }
          />
        ))}
      </div>
    );
  }

  const slots = mode === 'tile-1x2' ? 2 : 4;
  const visible = windows.slice(0, slots);
  const emptyCount = Math.max(0, slots - visible.length);

  return (
    <div
      ref={containerRef}
      className={`grid flex-1 min-h-0 gap-2 ${
        mode === 'tile-1x2' ? 'grid-cols-1 md:grid-cols-2 grid-rows-1' : 'grid-cols-1 md:grid-cols-2 grid-rows-2'
      }`}
    >
      {visible.map((win, idx) => (
        <StudySubWindowCard
          key={win.id}
          win={win}
          index={idx}
          isActive={win.id === activeWindowId}
          isFloating={false}
          anonymize={anonymize}
          containerRef={containerRef}
          onFocus={() => onFocusWindow(win.id)}
          onMaximize={() => onMaximizeWindow(win.id)}
          onClose={() => onCloseWindow(win.id)}
          onUpdate={(patch) => onUpdateWindow(win.id, patch)}
          onScrollSlice={(plane, nextSlice, normPos) =>
            onScrollSlice(win.id, plane, nextSlice, normPos)
          }
          onSelectSeries={(uid) => onSelectSeriesInWindow(win.id, uid)}
          onDetach={onDetachWindow ? () => onDetachWindow(win.id) : undefined}
          onFullscreen={
            onFullscreenWindow ? (el) => onFullscreenWindow(win.id, el) : undefined
          }
        />
      ))}

      {Array.from({ length: emptyCount }).map((_, idx) => (
        <div
          key={`empty-slot-${idx}`}
          className="flex flex-col items-center justify-center gap-2.5 rounded-lg border-2 border-dashed border-[#CBC5B7] bg-[#F6F3EC] text-[#555963] p-4"
        >
          <div className="text-[13px] font-semibold text-[#24406F]">
            Ventana disponible ({visible.length + idx + 1}/{slots})
          </div>
          <p className="text-[11.5px] text-center max-w-[240px] text-[#6A6E78]">
            Abre otro estudio DICOM para compararlo simultáneamente lado a lado.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onNewWindowFiles}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#24406F] text-[#FBFAF6] text-[12px] font-medium hover:bg-[#2E4F80]"
            >
              <Plus className="w-3.5 h-3.5" />
              Archivos
            </button>
            <button
              type="button"
              onClick={onNewWindowFolder}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#C8C2B4] bg-[#FBFAF6] text-[#191C24] text-[12px] font-medium hover:border-[#24406F]"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Carpeta
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
