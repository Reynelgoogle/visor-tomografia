import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlipHorizontal2,
  Maximize2,
  Minimize2,
  RotateCw,
  Ruler,
  ScanSearch
} from 'lucide-react';
import type {
  AngleMeasurement,
  AnnotationKind,
  ColorMapId,
  HuProbe,
  InterpolationMode,
  LengthMeasurement,
  MprProjectionMode,
  Plane2D,
  RoiMeasurement,
  RoiShape,
  SegmentItem,
  TextAnnotation,
  ToolMode,
  UreterTrackPoint,
  Viewport2DTransformState,
  VolumeData
} from '../types/dicom';
import { getPlaneOrientationLabels } from '../dicom/dicomGeometry';
import { get2DColorLut } from '../utils/colormaps';
import { setHoverVoxelInfo } from '../utils/cursorProbeStore';
import {
  computePolygonRoiStats,
  computeRoiStats,
  extractMprSliceHU,
  getPlaneCrossUV,
  getPlaneDims,
  obliqueUVToVoxel,
  sliceIndexToMm
} from '../utils/mprEngine';
import {
  hexToRgb,
  MASK_ERASED_BIT,
  MASK_SEG_BITS,
  MAX_SEGMENTS,
  type SegmentationMask
} from '../utils/segmentationEngine';

interface Viewport2DProps {
  plane: Plane2D;
  volume: VolumeData;
  pos: { x: number; y: number; z: number };
  ww: number;
  wl: number;
  invert: boolean;
  colormap: ColorMapId;
  projMode: MprProjectionMode;
  slabMm: number;
  obliqueDeg: number;
  obliqueTiltDeg?: number;
  interpolation?: InterpolationMode;
  monitorDpi?: number;
  showCrosshairs: boolean;
  tool: ToolMode;
  roiShape: RoiShape;
  annotationKind?: AnnotationKind;
  brushRadiusMm?: number;
  isActive: boolean;
  isExpanded: boolean;
  transform: Viewport2DTransformState;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations?: TextAnnotation[];
  ureterTrack?: UreterTrackPoint[];
  segMask: SegmentationMask | null;
  segMaskVersion: number;
  segments: SegmentItem[];
  showSegOverlay2D: boolean;
  isolatedSegId: number | null;
  showOverlays?: boolean;
  onActivate: (plane: Plane2D) => void;
  onToggleExpand: (plane: Plane2D) => void;
  onMoveCursor: (nextPos: { x: number; y: number; z: number }) => void;
  onWindowChange: (ww: number, wl: number) => void;
  onTransformChange: (plane: Plane2D, next: Viewport2DTransformState) => void;
  onAddLength: (m: Omit<LengthMeasurement, 'id'>) => void;
  onAddAngle: (m: Omit<AngleMeasurement, 'id'>) => void;
  onAddRoi: (r: Omit<RoiMeasurement, 'id'>) => void;
  onAddProbe: (p: Omit<HuProbe, 'id'>) => void;
  onAddAnnotation?: (a: Omit<TextAnnotation, 'id'>) => void;
  onSegmentSeed: (voxel: { x: number; y: number; z: number }) => void;
  onBrushStroke?: (plane: Plane2D, sliceIdx: number, u: number, v: number, erase: boolean) => void;
  onBrushStrokeEnd?: () => void;
  registerCapture?: (plane: Plane2D, fn: (() => string | null) | null) => void;
}

const PLANE_META: Record<Plane2D, { title: string; color: string }> = {
  axial: { title: 'Axial', color: '#EC4899' },
  coronal: { title: 'Coronal', color: '#06B6D4' },
  sagital: { title: 'Sagital', color: '#84CC16' }
};

interface FitTransform {
  scaleX: number;
  scaleY: number;
  baseFit: number;
  ox: number;
  oy: number;
  cx: number;
  cy: number;
}

interface PendingAnnotationDraft {
  kind: AnnotationKind;
  u1: number;
  v1: number;
  u2?: number;
  v2?: number;
  screenX: number;
  screenY: number;
}

const NICE_SCALE_MM = [5, 10, 20, 25, 50, 100, 150, 200, 300];

const Viewport2DInner: React.FC<Viewport2DProps> = ({
  plane,
  volume,
  pos,
  ww,
  wl,
  invert,
  colormap,
  projMode,
  slabMm,
  obliqueDeg,
  obliqueTiltDeg = 0,
  interpolation = 'linear',
  monitorDpi = 96,
  showCrosshairs,
  tool,
  roiShape,
  annotationKind = 'arrow',
  brushRadiusMm = 8,
  isActive,
  isExpanded,
  transform,
  lengths,
  angles,
  rois,
  probes,
  textAnnotations = [],
  ureterTrack = [],
  segMask,
  segMaskVersion,
  segments,
  showSegOverlay2D,
  isolatedSegId,
  showOverlays = true,
  onActivate,
  onToggleExpand,
  onMoveCursor,
  onWindowChange,
  onTransformChange,
  onAddLength,
  onAddAngle,
  onAddRoi,
  onAddProbe,
  onAddAnnotation,
  onSegmentSeed,
  onBrushStroke,
  onBrushStrokeEnd,
  registerCapture
}) => {
  const bodyRef = useRef<HTMLDivElement>(null);
  const imgCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);

  const offCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offImageDataRef = useRef<ImageData | null>(null);
  const sliceHURef = useRef<Float32Array>(new Float32Array(0));
  const fitRef = useRef<FitTransform | null>(null);
  const sizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 300, h: 300, dpr: 1 });

  // Pending interactive tool gestures
  const pendingMeasureRef = useRef<{ u: number; v: number } | null>(null);
  const pendingAngleRef = useRef<Array<{ u: number; v: number }>>([]);
  const pendingRoiRef = useRef<{ u1: number; v1: number; u2: number; v2: number } | null>(null);
  const pendingPolyRef = useRef<Array<{ u: number; v: number }>>([]);
  const pendingArrowRef = useRef<{ u1: number; v1: number; u2: number; v2: number } | null>(null);
  const pointerMoveUVRef = useRef<{ u: number; v: number } | null>(null);
  const brushingRef = useRef(false);

  // Multi-touch pinch/pan tracking
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    zoom: number;
    panX: number;
    panY: number;
  } | null>(null);

  // Inline annotation label popover (replaces window.prompt)
  const [annotationDraft, setAnnotationDraft] = useState<PendingAnnotationDraft | null>(null);
  const [annotationText, setAnnotationText] = useState('');

  const gestureRef = useRef<{
    tool: ToolMode;
    startX: number;
    startY: number;
    startWW: number;
    startWL: number;
    startPanX: number;
    startPanY: number;
    startZoom: number;
  } | null>(null);
  const moveRafRef = useRef<number>(0);

  const meta = PLANE_META[plane];
  const dims = getPlaneDims(volume, plane);
  const currentSliceIdx = pos[dims.axis];
  const hasOblique = Math.abs(obliqueDeg) > 0.2 || Math.abs(obliqueTiltDeg) > 0.2;
  const hasPhysicalSpacing = volume.geometry?.hasPhysicalSpacing !== false;
  const isMonochrome1 = Boolean(volume.geometry?.isMonochrome1);
  const effectiveInvert = invert !== isMonochrome1;

  const orientation = useMemo(
    () =>
      getPlaneOrientationLabels(volume, plane, transform.flipH, transform.flipV, transform.rot90),
    [volume, plane, transform.flipH, transform.flipV, transform.rot90]
  );

  const posRef = useRef(pos);
  posRef.current = pos;

  useEffect(() => {
    pendingMeasureRef.current = null;
    pendingAngleRef.current = [];
    pendingRoiRef.current = null;
    pendingPolyRef.current = [];
    pendingArrowRef.current = null;
    setAnnotationDraft(null);
  }, [tool, roiShape, volume.id]);

  // Escape cancels in-progress measurement/polygon/annotation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pendingMeasureRef.current = null;
        pendingAngleRef.current = [];
        pendingRoiRef.current = null;
        pendingPolyRef.current = [];
        pendingArrowRef.current = null;
        setAnnotationDraft(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const computeFit = useCallback(
    (cw: number, ch: number): FitTransform => {
      const physW = dims.w * dims.su;
      const physH = dims.h * dims.sv;
      const rotated90 = transform.rot90 % 2 === 1;
      const targetW = rotated90 ? physH : physW;
      const targetH = rotated90 ? physW : physH;
      const baseFit = Math.min(cw / Math.max(1e-3, targetW), ch / Math.max(1e-3, targetH));
      const pxScaleU = baseFit * dims.su * transform.zoom;
      const pxScaleV = baseFit * dims.sv * transform.zoom;
      return {
        scaleX: pxScaleU,
        scaleY: pxScaleV,
        baseFit,
        ox: (cw - dims.w * pxScaleU) / 2,
        oy: (ch - dims.h * pxScaleV) / 2,
        cx: cw / 2 + transform.panX,
        cy: ch / 2 + transform.panY
      };
    },
    [dims.w, dims.h, dims.su, dims.sv, transform.zoom, transform.panX, transform.panY, transform.rot90]
  );

  const imgToScreen = useCallback(
    (t: FitTransform, u: number, v: number): { x: number; y: number } => {
      const cw = sizeRef.current.w;
      const ch = sizeRef.current.h;
      let lx = t.ox + (u + 0.5) * t.scaleX - cw / 2;
      let ly = t.oy + (v + 0.5) * t.scaleY - ch / 2;
      if (transform.flipH) lx = -lx;
      if (transform.flipV) ly = -ly;
      const rad = (transform.rot90 * Math.PI) / 2;
      const cos = Math.round(Math.cos(rad));
      const sin = Math.round(Math.sin(rad));
      return {
        x: t.cx + (lx * cos - ly * sin),
        y: t.cy + (lx * sin + ly * cos)
      };
    },
    [transform.flipH, transform.flipV, transform.rot90]
  );

  const screenToImg = useCallback(
    (t: FitTransform, px: number, py: number): { u: number; v: number } => {
      const cw = sizeRef.current.w;
      const ch = sizeRef.current.h;
      const rx = px - t.cx;
      const ry = py - t.cy;
      const rad = (-transform.rot90 * Math.PI) / 2;
      const cos = Math.round(Math.cos(rad));
      const sin = Math.round(Math.sin(rad));
      let lx = rx * cos - ry * sin;
      let ly = rx * sin + ry * cos;
      if (transform.flipH) lx = -lx;
      if (transform.flipV) ly = -ly;
      return {
        u: (lx + cw / 2 - t.ox) / t.scaleX - 0.5,
        v: (ly + ch / 2 - t.oy) / t.scaleY - 0.5
      };
    },
    [transform.flipH, transform.flipV, transform.rot90]
  );

  const applyCircleBox = useCallback(
    (u1: number, v1: number, u2: number, v2: number) => {
      const rMm = Math.hypot((u2 - u1) * dims.su, (v2 - v1) * dims.sv);
      const ru = rMm / Math.max(1e-4, dims.su);
      const rv = rMm / Math.max(1e-4, dims.sv);
      return { u1: u1 - ru, v1: v1 - rv, u2: u1 + ru, v2: v1 + rv };
    },
    [dims.su, dims.sv]
  );

  // Stage C2: Draw Vector Overlay
  const drawOverlay = useCallback(() => {
    const overlay = overlayCanvasRef.current;
    const t = fitRef.current;
    if (!overlay || !t) return;
    const { w, h, dpr } = sizeRef.current;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (showCrosshairs) {
      const cross = getPlaneCrossUV(volume, plane, posRef.current);
      const p = imgToScreen(t, cross.u, cross.v);
      const gap = 12;

      ctx.save();
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.85;

      const tiltRad = (obliqueDeg * Math.PI) / 180;
      const cosT = Math.cos(tiltRad);
      const sinT = Math.sin(tiltRad);
      const span = Math.max(w, h) * 1.5;

      ctx.beginPath();
      ctx.moveTo(p.x - cosT * span, p.y - sinT * span);
      ctx.lineTo(p.x - cosT * gap, p.y - sinT * gap);
      ctx.moveTo(p.x + cosT * gap, p.y + sinT * gap);
      ctx.lineTo(p.x + cosT * span, p.y + sinT * span);

      ctx.moveTo(p.x + sinT * span, p.y - cosT * span);
      ctx.lineTo(p.x + sinT * gap, p.y - cosT * gap);
      ctx.moveTo(p.x - sinT * gap, p.y + cosT * gap);
      ctx.lineTo(p.x - sinT * span, p.y + cosT * span);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.font = '600 11px "IBM Plex Mono", monospace';

    // Lengths
    for (const m of lengths) {
      if (m.view !== plane || m.slice !== currentSliceIdx) continue;
      const a = imgToScreen(t, m.u1, m.v1);
      const b = imgToScreen(t, m.u2, m.v2);
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      for (const pt of [a, b]) {
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      const label = `${m.mm.toFixed(1)} mm`;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2 - 10;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(7, 9, 13, 0.84)';
      ctx.fillRect(mx - tw / 2 - 5, my - 11, tw + 10, 17);
      ctx.fillStyle = '#FBBF24';
      ctx.textAlign = 'center';
      ctx.fillText(label, mx, my + 1.5);
    }

    if (pendingMeasureRef.current) {
      const a = imgToScreen(t, pendingMeasureRef.current.u, pendingMeasureRef.current.v);
      ctx.fillStyle = '#FBBF24';
      ctx.beginPath();
      ctx.arc(a.x, a.y, 3.6, 0, Math.PI * 2);
      ctx.fill();

      if (pointerMoveUVRef.current) {
        const b = imgToScreen(t, pointerMoveUVRef.current.u, pointerMoveUVRef.current.v);
        const liveMm = Math.hypot(
          (pointerMoveUVRef.current.u - pendingMeasureRef.current.u) * dims.su,
          (pointerMoveUVRef.current.v - pendingMeasureRef.current.v) * dims.sv
        );
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(7, 9, 13, 0.82)';
        const lbl = `${liveMm.toFixed(1)} mm`;
        const tw = ctx.measureText(lbl).width;
        ctx.fillRect(b.x + 8, b.y - 14, tw + 8, 15);
        ctx.fillStyle = '#FDE68A';
        ctx.textAlign = 'left';
        ctx.fillText(lbl, b.x + 12, b.y - 3);
      }
    }

    // Angles
    for (const ang of angles) {
      if (ang.view !== plane || ang.slice !== currentSliceIdx) continue;
      const p1 = imgToScreen(t, ang.u1, ang.v1);
      const p2 = imgToScreen(t, ang.u2, ang.v2);
      const p3 = imgToScreen(t, ang.u3, ang.v3);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.stroke();

      for (const pt of [p1, p2, p3]) {
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      const label = `${ang.deg.toFixed(1)}°`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(7, 9, 13, 0.84)';
      ctx.fillRect(p2.x + 8, p2.y - 12, tw + 10, 17);
      ctx.fillStyle = '#38BDF8';
      ctx.textAlign = 'left';
      ctx.fillText(label, p2.x + 13, p2.y + 0.5);
    }

    if (pendingAngleRef.current.length > 0) {
      const pts = pendingAngleRef.current.map((pt) => imgToScreen(t, pt.u, pt.v));
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (pointerMoveUVRef.current) {
        const cur = imgToScreen(t, pointerMoveUVRef.current.u, pointerMoveUVRef.current.v);
        ctx.lineTo(cur.x, cur.y);
      }
      ctx.stroke();
      for (const pt of pts) {
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ROIs (rect, ellipse, circle, polygon)
    const drawRoiBox = (
      u1: number,
      v1: number,
      u2: number,
      v2: number,
      shape: RoiShape,
      pts?: Array<{ u: number; v: number }>,
      statsLabel?: string
    ) => {
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);

      let labelX = 8;
      let labelY = 16;

      if (shape === 'polygon' && pts && pts.length >= 2) {
        const screenPts = pts.map((p) => imgToScreen(t, p.u, p.v));
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
        for (const sp of screenPts) {
          ctx.fillStyle = '#34D399';
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        labelX = Math.min(...screenPts.map((s) => s.x));
        labelY = Math.min(...screenPts.map((s) => s.y));
      } else {
        const p1 = imgToScreen(t, Math.min(u1, u2), Math.min(v1, v2));
        const p2 = imgToScreen(t, Math.max(u1, u2), Math.max(v1, v2));
        const left = Math.min(p1.x, p2.x);
        const top = Math.min(p1.y, p2.y);
        const rw = Math.abs(p2.x - p1.x);
        const rh = Math.abs(p2.y - p1.y);
        if (shape === 'ellipse' || shape === 'circle') {
          ctx.beginPath();
          const rx = shape === 'circle' ? Math.max(1, Math.min(rw, rh) / 2) : Math.max(1, rw / 2);
          const ry = shape === 'circle' ? rx : Math.max(1, rh / 2);
          ctx.ellipse(left + rw / 2, top + rh / 2, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.strokeRect(left, top, rw, rh);
        }
        ctx.setLineDash([]);
        labelX = left;
        labelY = top;
      }

      if (statsLabel) {
        const tw = ctx.measureText(statsLabel).width;
        const bx = Math.max(4, Math.min(w - tw - 14, labelX));
        const by = Math.max(4, labelY - 20);
        ctx.fillStyle = 'rgba(7, 9, 13, 0.86)';
        ctx.fillRect(bx, by, tw + 10, 17);
        ctx.fillStyle = '#34D399';
        ctx.textAlign = 'left';
        ctx.fillText(statsLabel, bx + 5, by + 12.5);
      }
    };

    for (const r of rois) {
      if (r.view !== plane || r.slice !== currentSliceIdx) continue;
      drawRoiBox(
        r.u1,
        r.v1,
        r.u2,
        r.v2,
        r.shape,
        r.points,
        `μ ${r.mean.toFixed(0)} ± ${r.stdDev.toFixed(0)} HU · ${r.areaMm.toFixed(0)} mm²`
      );
    }

    if (pendingRoiRef.current) {
      const pr = pendingRoiRef.current;
      if (roiShape === 'circle') {
        const box = applyCircleBox(pr.u1, pr.v1, pr.u2, pr.v2);
        drawRoiBox(box.u1, box.v1, box.u2, box.v2, 'circle');
      } else {
        drawRoiBox(pr.u1, pr.v1, pr.u2, pr.v2, roiShape);
      }
    }

    if (pendingPolyRef.current.length > 0) {
      const sPts = pendingPolyRef.current.map((p) => imgToScreen(t, p.u, p.v));
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(sPts[0].x, sPts[0].y);
      for (let i = 1; i < sPts.length; i++) ctx.lineTo(sPts[i].x, sPts[i].y);
      if (pointerMoveUVRef.current) {
        const cur = imgToScreen(t, pointerMoveUVRef.current.u, pointerMoveUVRef.current.v);
        ctx.lineTo(cur.x, cur.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      sPts.forEach((sp, idx) => {
        ctx.fillStyle = idx === 0 ? '#FBBF24' : '#34D399';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, idx === 0 ? 4.2 : 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // HU Probes
    for (const pr of probes) {
      if (pr.view !== plane || pr.slice !== currentSliceIdx) continue;
      const p = imgToScreen(t, pr.u, pr.v);
      ctx.strokeStyle = '#A78BFA';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - 5, p.y);
      ctx.lineTo(p.x + 5, p.y);
      ctx.moveTo(p.x, p.y - 5);
      ctx.lineTo(p.x, p.y + 5);
      ctx.stroke();

      const label = `${Math.round(pr.hu)} HU`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(7, 9, 13, 0.85)';
      ctx.fillRect(p.x + 7, p.y - 9, tw + 8, 16);
      ctx.fillStyle = '#C4B5FD';
      ctx.textAlign = 'left';
      ctx.fillText(label, p.x + 11, p.y + 3);
    }

    // Text / Arrow / Marker annotations
    const drawArrow = (hx: number, hy: number, tx: number, ty: number, color: string, label?: string) => {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      const ang = Math.atan2(hy - ty, hx - tx);
      const headLen = 9;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx - headLen * Math.cos(ang - 0.42), hy - headLen * Math.sin(ang - 0.42));
      ctx.lineTo(hx - headLen * Math.cos(ang + 0.42), hy - headLen * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fill();
      if (label) {
        const tw = ctx.measureText(label).width;
        const bx = tx + (tx >= hx ? 5 : -tw - 13);
        const by = ty - 9;
        ctx.fillStyle = 'rgba(7, 9, 13, 0.88)';
        ctx.fillRect(bx, by, tw + 8, 16);
        ctx.fillStyle = color;
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 4, by + 11.5);
      }
    };

    for (const an of textAnnotations) {
      if (an.view !== plane || an.slice !== currentSliceIdx) continue;
      const p1 = imgToScreen(t, an.u1, an.v1);
      const col = an.color || '#F472B6';
      if (an.kind === 'arrow' && an.u2 !== undefined && an.v2 !== undefined) {
        const p2 = imgToScreen(t, an.u2, an.v2);
        drawArrow(p1.x, p1.y, p2.x, p2.y, col, an.label);
      } else if (an.kind === 'marker') {
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p1.x, p1.y, 4.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p1.x, p1.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
        if (an.label) {
          const tw = ctx.measureText(an.label).width;
          ctx.fillStyle = 'rgba(7, 9, 13, 0.86)';
          ctx.fillRect(p1.x + 8, p1.y - 8, tw + 8, 16);
          ctx.fillStyle = col;
          ctx.textAlign = 'left';
          ctx.fillText(an.label, p1.x + 12, p1.y + 3.5);
        }
      } else {
        const tw = ctx.measureText(an.label).width;
        ctx.fillStyle = 'rgba(7, 9, 13, 0.86)';
        ctx.fillRect(p1.x - 4, p1.y - 12, tw + 8, 16);
        ctx.fillStyle = col;
        ctx.textAlign = 'left';
        ctx.fillText(an.label, p1.x, p1.y);
      }
    }

    if (pendingArrowRef.current) {
      const pa = pendingArrowRef.current;
      const p1 = imgToScreen(t, pa.u1, pa.v1);
      const p2 = imgToScreen(t, pa.u2, pa.v2);
      drawArrow(p1.x, p1.y, p2.x, p2.y, '#F472B6');
    }

    // Ureter tracking waypoints (from Urology module)
    if (ureterTrack.length > 0) {
      for (const side of ['Derecho', 'Izquierdo'] as const) {
        const pts = ureterTrack.filter((u) => u.side === side);
        if (pts.length === 0) continue;
        const color = side === 'Derecho' ? '#22D3EE' : '#F59E0B';
        const onPlane = pts.filter((pt) => {
          const dist =
            plane === 'axial'
              ? Math.abs(pt.z - currentSliceIdx)
              : plane === 'coronal'
                ? Math.abs(pt.y - currentSliceIdx)
                : Math.abs(pt.x - currentSliceIdx);
          return dist <= (plane === 'axial' ? 1 : 6);
        });
        for (const pt of onPlane) {
          const uv = getPlaneCrossUV(volume, plane, pt);
          const sp = imgToScreen(t, uv.u, uv.v);
          ctx.save();
          ctx.translate(sp.x, sp.y);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = color;
          ctx.fillRect(-3.5, -3.5, 7, 7);
          ctx.restore();
        }
      }
    }

    // Live manual brush / eraser cursor preview
    if ((tool === 'brush' || tool === 'eraser') && pointerMoveUVRef.current) {
      const cur = imgToScreen(t, pointerMoveUVRef.current.u, pointerMoveUVRef.current.v);
      const pxPerMm = t.scaleX / Math.max(1e-4, dims.su);
      const radPx = Math.max(2, brushRadiusMm * pxPerMm);
      ctx.save();
      ctx.strokeStyle = tool === 'eraser' ? '#FB7185' : '#FACC15';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, radPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Calibrated physical scale bar (bottom-left above text readout)
    if (showOverlays && hasPhysicalSpacing && w > 180 && h > 130) {
      const pxPerMm = t.scaleX / Math.max(1e-4, dims.su);
      if (pxPerMm > 0.05 && Number.isFinite(pxPerMm)) {
        let chosenMm = NICE_SCALE_MM[1];
        for (const cand of NICE_SCALE_MM) {
          const px = cand * pxPerMm;
          if (px >= 42 && px <= Math.min(120, w * 0.32)) {
            chosenMm = cand;
            break;
          }
          if (px < 42) chosenMm = cand;
        }
        const barPx = chosenMm * pxPerMm;
        if (barPx >= 20 && barPx <= w * 0.45) {
          const bx = 10;
          const by = h - 34;
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + barPx, by);
          ctx.moveTo(bx, by - 4);
          ctx.lineTo(bx, by + 2);
          ctx.moveTo(bx + barPx, by - 4);
          ctx.lineTo(bx + barPx, by + 2);
          ctx.moveTo(bx + barPx / 2, by - 2.5);
          ctx.lineTo(bx + barPx / 2, by);
          ctx.stroke();
          ctx.font = '500 9.5px "IBM Plex Mono", monospace';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.textAlign = 'left';
          ctx.fillText(`${chosenMm} mm`, bx, by - 5.5);
          ctx.restore();
        }
      }
    }
  }, [
    angles,
    applyCircleBox,
    brushRadiusMm,
    currentSliceIdx,
    dims.su,
    dims.sv,
    hasPhysicalSpacing,
    imgToScreen,
    lengths,
    meta.color,
    obliqueDeg,
    plane,
    probes,
    roiShape,
    rois,
    showCrosshairs,
    showOverlays,
    textAnnotations,
    tool,
    ureterTrack,
    volume
  ]);

  // Stage C1: Blit offscreen RGBA canvas onto display canvas
  const blitImageToScreen = useCallback(() => {
    const body = bodyRef.current;
    const canvas = imgCanvasRef.current;
    const overlay = overlayCanvasRef.current;
    const off = offCanvasRef.current;
    if (!body || !canvas || !overlay || !off) return;

    const rect = body.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(2, Math.round(rect.width * dpr));
    const ph = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    if (overlay.width !== pw || overlay.height !== ph) {
      overlay.width = pw;
      overlay.height = ph;
    }
    sizeRef.current = { w: rect.width, h: rect.height, dpr };

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.imageSmoothingEnabled = interpolation === 'linear';
    ctx.imageSmoothingQuality = interpolation === 'linear' ? 'high' : 'low';

    const t = computeFit(rect.width, rect.height);
    fitRef.current = t;

    ctx.save();
    ctx.translate(t.cx, t.cy);
    ctx.rotate((transform.rot90 * Math.PI) / 2);
    ctx.scale(transform.flipH ? -1 : 1, transform.flipV ? -1 : 1);
    ctx.translate(-rect.width / 2, -rect.height / 2);
    ctx.drawImage(off, t.ox, t.oy, dims.w * t.scaleX, dims.h * t.scaleY);
    ctx.restore();

    drawOverlay();
  }, [
    computeFit,
    dims.h,
    dims.w,
    drawOverlay,
    interpolation,
    transform.flipH,
    transform.flipV,
    transform.rot90
  ]);

  // Stage B: Map sliceHU -> RGBA offscreen canvas
  const applyWindowToOffscreen = useCallback(() => {
    const sliceHU = sliceHURef.current;
    if (!sliceHU.length) return;

    if (!offCanvasRef.current) {
      offCanvasRef.current = document.createElement('canvas');
    }
    const off = offCanvasRef.current;
    if (off.width !== dims.w || off.height !== dims.h) {
      off.width = dims.w;
      off.height = dims.h;
      offImageDataRef.current = null;
    }
    const offCtx = off.getContext('2d', { alpha: false });
    if (!offCtx) return;

    if (!offImageDataRef.current) {
      offImageDataRef.current = offCtx.createImageData(dims.w, dims.h);
    }
    const imgData = offImageDataRef.current;
    const pixels32 = new Uint32Array(imgData.data.buffer);
    const lut = get2DColorLut(colormap, effectiveInvert);
    const lut32 = new Uint32Array(lut.buffer, lut.byteOffset, 256);

    const low = wl - ww / 2;
    const invRange = 255 / Math.max(1, ww);
    const len = sliceHU.length;

    for (let i = 0; i < len; i++) {
      let idx = ((sliceHU[i] - low) * invRange) | 0;
      if (idx < 0) idx = 0;
      else if (idx > 255) idx = 255;
      pixels32[i] = lut32[idx];
    }

    if (
      showSegOverlay2D &&
      !hasOblique &&
      segMask &&
      segMask.volumeId === volume.id &&
      segments.length > 0
    ) {
      const segR = new Uint8Array(MAX_SEGMENTS + 1);
      const segG = new Uint8Array(MAX_SEGMENTS + 1);
      const segB = new Uint8Array(MAX_SEGMENTS + 1);
      const segOn = new Uint8Array(MAX_SEGMENTS + 1);
      let anyVisible = false;
      for (const s of segments) {
        if (s.id < 1 || s.id > MAX_SEGMENTS) continue;
        const vis = isolatedSegId !== null ? s.id === isolatedSegId : s.visible;
        if (!vis) continue;
        const [r, g, b] = hexToRgb(s.color);
        segR[s.id] = r;
        segG[s.id] = g;
        segB[s.id] = b;
        segOn[s.id] = 1;
        anyVisible = true;
      }

      if (anyVisible) {
        const bytes = imgData.data;
        const mData = segMask.data;
        const mNx = segMask.nx;
        const mNy = segMask.ny;
        const mNz = segMask.nz;
        const mNxy = mNx * mNy;
        const w = dims.w;
        const h = dims.h;

        const uMap = new Int32Array(w);
        const vMap = new Int32Array(h);
        if (plane === 'axial') {
          const sx = mNx / volume.nx;
          const sy = mNy / volume.ny;
          for (let u = 0; u < w; u++) uMap[u] = Math.min(mNx - 1, Math.floor((u + 0.5) * sx));
          for (let v = 0; v < h; v++) vMap[v] = Math.min(mNy - 1, Math.floor((v + 0.5) * sy));
          const mz = Math.min(mNz - 1, Math.floor((currentSliceIdx + 0.5) * (mNz / volume.nz)));
          const zBase = mz * mNxy;
          for (let v = 0; v < h; v++) {
            const my = vMap[v];
            const rowMask = zBase + my * mNx;
            const rowPix = v * w;
            for (let u = 0; u < w; u++) {
              const mx = uMap[u];
              const raw = mData[rowMask + mx];
              if ((raw & MASK_ERASED_BIT) !== 0) continue;
              const sid = raw & MASK_SEG_BITS;
              if (sid === 0 || sid > MAX_SEGMENTS || !segOn[sid]) continue;
              const isEdge =
                mx === 0 ||
                mx === mNx - 1 ||
                my === 0 ||
                my === mNy - 1 ||
                (mData[rowMask + mx - 1] & MASK_SEG_BITS) !== sid ||
                (mData[rowMask + mx + 1] & MASK_SEG_BITS) !== sid ||
                (mData[rowMask + mx - mNx] & MASK_SEG_BITS) !== sid ||
                (mData[rowMask + mx + mNx] & MASK_SEG_BITS) !== sid;
              const a = isEdge ? 0.78 : 0.28;
              const ia = 1 - a;
              const o = (rowPix + u) * 4;
              bytes[o] = (bytes[o] * ia + segR[sid] * a) | 0;
              bytes[o + 1] = (bytes[o + 1] * ia + segG[sid] * a) | 0;
              bytes[o + 2] = (bytes[o + 2] * ia + segB[sid] * a) | 0;
            }
          }
        } else if (plane === 'coronal') {
          const sx = mNx / volume.nx;
          const sz = mNz / volume.nz;
          for (let u = 0; u < w; u++) uMap[u] = Math.min(mNx - 1, Math.floor((u + 0.5) * sx));
          for (let v = 0; v < h; v++) {
            const vz = volume.nz - 1 - v;
            vMap[v] = Math.min(mNz - 1, Math.max(0, Math.floor((vz + 0.5) * sz)));
          }
          const my = Math.min(mNy - 1, Math.floor((currentSliceIdx + 0.5) * (mNy / volume.ny)));
          const yOff = my * mNx;
          for (let v = 0; v < h; v++) {
            const mz = vMap[v];
            const rowMask = mz * mNxy + yOff;
            const rowPix = v * w;
            for (let u = 0; u < w; u++) {
              const mx = uMap[u];
              const raw = mData[rowMask + mx];
              if ((raw & MASK_ERASED_BIT) !== 0) continue;
              const sid = raw & MASK_SEG_BITS;
              if (sid === 0 || sid > MAX_SEGMENTS || !segOn[sid]) continue;
              const isEdge =
                mx === 0 ||
                mx === mNx - 1 ||
                mz === 0 ||
                mz === mNz - 1 ||
                (mData[rowMask + mx - 1] & MASK_SEG_BITS) !== sid ||
                (mData[rowMask + mx + 1] & MASK_SEG_BITS) !== sid ||
                (mData[rowMask + mx - mNxy] & MASK_SEG_BITS) !== sid ||
                (mData[rowMask + mx + mNxy] & MASK_SEG_BITS) !== sid;
              const a = isEdge ? 0.78 : 0.28;
              const ia = 1 - a;
              const o = (rowPix + u) * 4;
              bytes[o] = (bytes[o] * ia + segR[sid] * a) | 0;
              bytes[o + 1] = (bytes[o + 1] * ia + segG[sid] * a) | 0;
              bytes[o + 2] = (bytes[o + 2] * ia + segB[sid] * a) | 0;
            }
          }
        } else {
          const sy = mNy / volume.ny;
          const sz = mNz / volume.nz;
          for (let u = 0; u < w; u++) uMap[u] = Math.min(mNy - 1, Math.floor((u + 0.5) * sy));
          for (let v = 0; v < h; v++) {
            const vz = volume.nz - 1 - v;
            vMap[v] = Math.min(mNz - 1, Math.max(0, Math.floor((vz + 0.5) * sz)));
          }
          const mx = Math.min(mNx - 1, Math.floor((currentSliceIdx + 0.5) * (mNx / volume.nx)));
          for (let v = 0; v < h; v++) {
            const mz = vMap[v];
            const zOff = mz * mNxy + mx;
            const rowPix = v * w;
            for (let u = 0; u < w; u++) {
              const my = uMap[u];
              const mIdx = zOff + my * mNx;
              const raw = mData[mIdx];
              if ((raw & MASK_ERASED_BIT) !== 0) continue;
              const sid = raw & MASK_SEG_BITS;
              if (sid === 0 || sid > MAX_SEGMENTS || !segOn[sid]) continue;
              const isEdge =
                my === 0 ||
                my === mNy - 1 ||
                mz === 0 ||
                mz === mNz - 1 ||
                (mData[mIdx - mNx] & MASK_SEG_BITS) !== sid ||
                (mData[mIdx + mNx] & MASK_SEG_BITS) !== sid ||
                (mData[mIdx - mNxy] & MASK_SEG_BITS) !== sid ||
                (mData[mIdx + mNxy] & MASK_SEG_BITS) !== sid;
              const a = isEdge ? 0.78 : 0.28;
              const ia = 1 - a;
              const o = (rowPix + u) * 4;
              bytes[o] = (bytes[o] * ia + segR[sid] * a) | 0;
              bytes[o + 1] = (bytes[o + 1] * ia + segG[sid] * a) | 0;
              bytes[o + 2] = (bytes[o + 2] * ia + segB[sid] * a) | 0;
            }
          }
        }
      }
    }

    offCtx.putImageData(imgData, 0, 0);
    blitImageToScreen();
  }, [
    blitImageToScreen,
    colormap,
    currentSliceIdx,
    dims.h,
    dims.w,
    effectiveInvert,
    hasOblique,
    isolatedSegId,
    plane,
    segMask,
    segMaskVersion,
    segments,
    showSegOverlay2D,
    volume.id,
    volume.nx,
    volume.ny,
    volume.nz,
    wl,
    ww
  ]);

  // Stage A: Extract slice HU
  const obliquePosKey = hasOblique ? `${pos.x},${pos.y},${pos.z}` : String(currentSliceIdx);

  useEffect(() => {
    const total = dims.w * dims.h;
    if (sliceHURef.current.length !== total) {
      sliceHURef.current = new Float32Array(total);
    }
    extractMprSliceHU(
      volume,
      plane,
      posRef.current,
      projMode,
      slabMm,
      obliqueDeg,
      sliceHURef.current,
      obliqueTiltDeg,
      interpolation
    );
    applyWindowToOffscreen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, plane, obliquePosKey, projMode, slabMm, obliqueDeg, obliqueTiltDeg, interpolation, dims.w, dims.h]);

  useEffect(() => {
    applyWindowToOffscreen();
  }, [applyWindowToOffscreen]);

  useEffect(() => {
    blitImageToScreen();
  }, [blitImageToScreen]);

  useEffect(() => {
    drawOverlay();
  }, [pos.x, pos.y, pos.z, drawOverlay]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const ro = new ResizeObserver(() => {
      blitImageToScreen();
    });
    ro.observe(body);
    return () => {
      ro.disconnect();
      if (moveRafRef.current) cancelAnimationFrame(moveRafRef.current);
    };
  }, [blitImageToScreen]);

  useEffect(() => {
    if (!registerCapture) return;
    registerCapture(plane, () => {
      const img = imgCanvasRef.current;
      const ov = overlayCanvasRef.current;
      if (!img) return null;
      const comp = document.createElement('canvas');
      comp.width = img.width;
      comp.height = img.height;
      const c = comp.getContext('2d');
      if (!c) return img.toDataURL('image/png');
      c.drawImage(img, 0, 0);
      if (ov) c.drawImage(ov, 0, 0);
      return comp.toDataURL('image/png');
    });
    return () => registerCapture(plane, null);
  }, [plane, registerCapture]);

  const finishPolygonRoi = useCallback(() => {
    const pts = pendingPolyRef.current;
    if (pts.length >= 3) {
      const computed = computePolygonRoiStats(
        sliceHURef.current,
        volume,
        plane,
        currentSliceIdx,
        0,
        pts,
        hasOblique ? obliqueDeg : undefined,
        hasOblique ? obliqueTiltDeg : undefined
      );
      const { id: _ignored, ...rest } = computed;
      void _ignored;
      if (rest.count > 0) onAddRoi(rest);
    }
    pendingPolyRef.current = [];
    drawOverlay();
  }, [currentSliceIdx, drawOverlay, hasOblique, obliqueDeg, obliqueTiltDeg, onAddRoi, plane, volume]);

  const commitAnnotationDraft = useCallback(() => {
    if (!annotationDraft) return;
    const label = annotationText.trim() || (annotationDraft.kind === 'marker' ? 'Hallazgo' : '');
    if (label || annotationDraft.kind === 'arrow') {
      onAddAnnotation?.({
        view: plane,
        slice: currentSliceIdx,
        kind: annotationDraft.kind,
        u1: annotationDraft.u1,
        v1: annotationDraft.v1,
        u2: annotationDraft.u2,
        v2: annotationDraft.v2,
        label: label || 'Flecha',
        color: '#F472B6'
      });
    }
    setAnnotationDraft(null);
    setAnnotationText('');
  }, [annotationDraft, annotationText, currentSliceIdx, onAddAnnotation, plane]);

  const handleSetPhysical1to1 = (e: React.MouseEvent) => {
    e.stopPropagation();
    const t = fitRef.current;
    if (!t || !hasPhysicalSpacing) return;
    // Target screen pixels per physical mm based on calibrated monitor DPI (CSS px / mm = dpi / 25.4)
    const targetPxPerMm = monitorDpi / 25.4;
    const neededZoom = Math.max(0.35, Math.min(8, targetPxPerMm / Math.max(1e-4, t.baseFit)));
    onTransformChange(plane, { ...transform, zoom: neededZoom, panX: 0, panY: 0 });
  };

  const handleFitScreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    onTransformChange(plane, { ...transform, zoom: 1, panX: 0, panY: 0 });
  };

  const handlePointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (annotationDraft) return;
    onActivate(plane);
    const body = bodyRef.current;
    const t = fitRef.current;
    if (!body || !t) return;
    body.setPointerCapture(ev.pointerId);
    const rect = body.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;

    // Multi-touch pinch-zoom / 2-finger pan
    activePointersRef.current.set(ev.pointerId, { x: px, y: py });
    if (activePointersRef.current.size === 2) {
      const [a, b] = Array.from(activePointersRef.current.values());
      pinchStartRef.current = {
        dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
        zoom: transform.zoom,
        panX: transform.panX,
        panY: transform.panY
      };
      gestureRef.current = null;
      brushingRef.current = false;
      return;
    }

    const img = screenToImg(t, px, py);
    const activeTool: ToolMode = ev.button === 1 ? 'pan' : ev.button === 2 ? 'window' : tool;

    gestureRef.current = {
      tool: activeTool,
      startX: px,
      startY: py,
      startWW: ww,
      startWL: wl,
      startPanX: transform.panX,
      startPanY: transform.panY,
      startZoom: transform.zoom
    };

    const mapVox = (u: number, v: number) =>
      obliqueUVToVoxel(volume, plane, u, v, posRef.current, obliqueDeg, obliqueTiltDeg);

    if (activeTool === 'explore') {
      onMoveCursor(mapVox(img.u, img.v));
    } else if (activeTool === 'probe') {
      const u = Math.max(0, Math.min(dims.w - 1, Math.round(img.u)));
      const v = Math.max(0, Math.min(dims.h - 1, Math.round(img.v)));
      const vox = mapVox(u, v);
      const hu = sliceHURef.current[v * dims.w + u] ?? 0;
      onAddProbe({ view: plane, slice: currentSliceIdx, u, v, x: vox.x, y: vox.y, z: vox.z, hu });
    } else if (activeTool === 'segment') {
      const u = Math.max(0, Math.min(dims.w - 1, Math.round(img.u)));
      const v = Math.max(0, Math.min(dims.h - 1, Math.round(img.v)));
      const vox = mapVox(u, v);
      onMoveCursor(vox);
      onSegmentSeed(vox);
    } else if (activeTool === 'brush' || activeTool === 'eraser') {
      brushingRef.current = true;
      onBrushStroke?.(plane, currentSliceIdx, img.u, img.v, activeTool === 'eraser');
      drawOverlay();
    } else if (activeTool === 'measure') {
      const u = Math.max(0, Math.min(dims.w - 1, Math.round(img.u)));
      const v = Math.max(0, Math.min(dims.h - 1, Math.round(img.v)));
      if (!pendingMeasureRef.current) {
        pendingMeasureRef.current = { u, v };
      } else {
        const p = pendingMeasureRef.current;
        const mm = Math.hypot((u - p.u) * dims.su, (v - p.v) * dims.sv);
        onAddLength({
          view: plane,
          slice: currentSliceIdx,
          obliqueDeg: hasOblique ? obliqueDeg : undefined,
          obliqueTiltDeg: hasOblique ? obliqueTiltDeg : undefined,
          u1: p.u,
          v1: p.v,
          u2: u,
          v2: v,
          mm
        });
        pendingMeasureRef.current = null;
      }
      drawOverlay();
    } else if (activeTool === 'angle') {
      const u = Math.max(0, Math.min(dims.w - 1, Math.round(img.u)));
      const v = Math.max(0, Math.min(dims.h - 1, Math.round(img.v)));
      const pts = pendingAngleRef.current;
      pts.push({ u, v });
      if (pts.length === 3) {
        const [p1, p2, p3] = pts;
        const ax = (p1.u - p2.u) * dims.su;
        const ay = (p1.v - p2.v) * dims.sv;
        const bx = (p3.u - p2.u) * dims.su;
        const by = (p3.v - p2.v) * dims.sv;
        const mag = Math.hypot(ax, ay) * Math.hypot(bx, by);
        const dot = Math.max(-1, Math.min(1, mag > 1e-6 ? (ax * bx + ay * by) / mag : 1));
        const deg = (Math.acos(dot) * 180) / Math.PI;
        onAddAngle({
          view: plane,
          slice: currentSliceIdx,
          obliqueDeg: hasOblique ? obliqueDeg : undefined,
          obliqueTiltDeg: hasOblique ? obliqueTiltDeg : undefined,
          u1: p1.u,
          v1: p1.v,
          u2: p2.u,
          v2: p2.v,
          u3: p3.u,
          v3: p3.v,
          deg
        });
        pendingAngleRef.current = [];
      }
      drawOverlay();
    } else if (activeTool === 'roi') {
      if (roiShape === 'polygon') {
        const pts = pendingPolyRef.current;
        if (pts.length >= 3) {
          const firstScreen = imgToScreen(t, pts[0].u, pts[0].v);
          if (Math.hypot(px - firstScreen.x, py - firstScreen.y) < 12) {
            finishPolygonRoi();
            return;
          }
        }
        pts.push({ u: img.u, v: img.v });
        drawOverlay();
      } else {
        pendingRoiRef.current = { u1: img.u, v1: img.v, u2: img.u, v2: img.v };
        drawOverlay();
      }
    } else if (activeTool === 'annotate') {
      if (annotationKind === 'arrow') {
        pendingArrowRef.current = { u1: img.u, v1: img.v, u2: img.u, v2: img.v };
        drawOverlay();
      } else {
        setAnnotationText('');
        setAnnotationDraft({
          kind: annotationKind,
          u1: img.u,
          v1: img.v,
          screenX: Math.max(12, Math.min(rect.width - 196, px)),
          screenY: Math.max(12, Math.min(rect.height - 76, py))
        });
      }
    }
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const body = bodyRef.current;
    const t = fitRef.current;
    if (!body || !t) return;
    const rect = body.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;

    if (activePointersRef.current.has(ev.pointerId)) {
      activePointersRef.current.set(ev.pointerId, { x: px, y: py });
    }
    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const [a, b] = Array.from(activePointersRef.current.values());
      const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const ps = pinchStartRef.current;
      const nextZoom = Math.max(0.35, Math.min(8, ps.zoom * (dist / ps.dist)));
      onTransformChange(plane, {
        ...transform,
        zoom: nextZoom,
        panX: ps.panX + (midX - ps.midX),
        panY: ps.panY + (midY - ps.midY)
      });
      return;
    }

    const img = screenToImg(t, px, py);
    pointerMoveUVRef.current = img;

    const u = Math.round(img.u);
    const v = Math.round(img.v);
    if (u >= 0 && u < dims.w && v >= 0 && v < dims.h) {
      const vox = obliqueUVToVoxel(volume, plane, u, v, posRef.current, obliqueDeg, obliqueTiltDeg);
      const hu = sliceHURef.current[v * dims.w + u] ?? 0;
      setHoverVoxelInfo({ x: vox.x, y: vox.y, z: vox.z, hu });
    } else {
      setHoverVoxelInfo(null);
    }

    if (
      (tool === 'measure' && pendingMeasureRef.current) ||
      (tool === 'angle' && pendingAngleRef.current.length > 0) ||
      (tool === 'roi' && roiShape === 'polygon' && pendingPolyRef.current.length > 0) ||
      tool === 'brush' ||
      tool === 'eraser'
    ) {
      drawOverlay();
    }

    if (brushingRef.current && (tool === 'brush' || tool === 'eraser')) {
      onBrushStroke?.(plane, currentSliceIdx, img.u, img.v, tool === 'eraser');
      return;
    }

    const g = gestureRef.current;
    if (!g) return;

    if (g.tool === 'roi' && pendingRoiRef.current) {
      pendingRoiRef.current.u2 = img.u;
      pendingRoiRef.current.v2 = img.v;
      drawOverlay();
      return;
    }

    if (g.tool === 'annotate' && pendingArrowRef.current) {
      pendingArrowRef.current.u2 = img.u;
      pendingArrowRef.current.v2 = img.v;
      drawOverlay();
      return;
    }

    if (moveRafRef.current) cancelAnimationFrame(moveRafRef.current);
    const dx = px - g.startX;
    const dy = py - g.startY;
    const imgCopy = { u: img.u, v: img.v };

    moveRafRef.current = requestAnimationFrame(() => {
      moveRafRef.current = 0;
      if (g.tool === 'explore') {
        onMoveCursor(
          obliqueUVToVoxel(
            volume,
            plane,
            imgCopy.u,
            imgCopy.v,
            posRef.current,
            obliqueDeg,
            obliqueTiltDeg
          )
        );
      } else if (g.tool === 'window') {
        onWindowChange(g.startWW + dx * 2.5, g.startWL - dy * 2.5);
      } else if (g.tool === 'pan') {
        onTransformChange(plane, { ...transform, panX: g.startPanX + dx, panY: g.startPanY + dy });
      } else if (g.tool === 'zoom') {
        const nextZoom = Math.max(0.35, Math.min(8, g.startZoom * (1 - dy / 220)));
        onTransformChange(plane, { ...transform, zoom: nextZoom });
      }
    });
  };

  const endGesture = (ev: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(ev.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }

    if (moveRafRef.current) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = 0;
    }

    if (brushingRef.current) {
      brushingRef.current = false;
      onBrushStrokeEnd?.();
    }

    const g = gestureRef.current;
    if (g && g.tool === 'roi' && pendingRoiRef.current) {
      const pr = pendingRoiRef.current;
      const box =
        roiShape === 'circle' ? applyCircleBox(pr.u1, pr.v1, pr.u2, pr.v2) : pr;
      if (Math.abs(box.u2 - box.u1) > 1.5 && Math.abs(box.v2 - box.v1) > 1.5) {
        const computed = computeRoiStats(
          sliceHURef.current,
          volume,
          plane,
          currentSliceIdx,
          0,
          roiShape,
          box.u1,
          box.v1,
          box.u2,
          box.v2,
          undefined,
          hasOblique ? obliqueDeg : undefined,
          hasOblique ? obliqueTiltDeg : undefined
        );
        const { id: _ignored, ...rest } = computed;
        void _ignored;
        if (rest.count > 0) onAddRoi(rest);
      }
      pendingRoiRef.current = null;
      drawOverlay();
    }

    if (g && g.tool === 'annotate' && pendingArrowRef.current) {
      const pa = pendingArrowRef.current;
      pendingArrowRef.current = null;
      const body = bodyRef.current;
      const rect = body?.getBoundingClientRect();
      const px = rect ? ev.clientX - rect.left : 40;
      const py = rect ? ev.clientY - rect.top : 40;
      const dist = Math.hypot(pa.u2 - pa.u1, pa.v2 - pa.v1);
      const u2 = dist < 2 ? pa.u1 + 14 : pa.u2;
      const v2 = dist < 2 ? pa.v1 - 14 : pa.v2;
      setAnnotationText('');
      setAnnotationDraft({
        kind: 'arrow',
        u1: pa.u1,
        v1: pa.v1,
        u2,
        v2,
        screenX: Math.max(12, Math.min((rect?.width ?? 300) - 196, px)),
        screenY: Math.max(12, Math.min((rect?.height ?? 300) - 76, py))
      });
      drawOverlay();
    }

    gestureRef.current = null;
  };

  const handleWheel = (ev: React.WheelEvent<HTMLDivElement>) => {
    ev.preventDefault();
    onActivate(plane);
    if (ev.ctrlKey || ev.metaKey) {
      const factor = ev.deltaY < 0 ? 1.12 : 0.89;
      onTransformChange(plane, {
        ...transform,
        zoom: Math.max(0.35, Math.min(8, transform.zoom * factor))
      });
    } else {
      const step = (ev.deltaY > 0 ? 1 : -1) * (ev.shiftKey ? 5 : 1);
      const nextSlice = Math.max(0, Math.min(dims.maxSlice, currentSliceIdx + step));
      onMoveCursor({ ...posRef.current, [dims.axis]: nextSlice });
    }
  };

  const slicePosMm =
    plane === 'axial'
      ? sliceIndexToMm(volume, currentSliceIdx)
      : currentSliceIdx * dims.sliceSpacing;
  const projTag = projMode === 'thin' ? '' : ` · ${projMode.toUpperCase()} ${slabMm.toFixed(0)}mm`;

  return (
    <section
      className={`flex flex-col bg-black rounded-lg overflow-hidden min-h-0 min-w-0 border transition-colors ${
        isActive ? 'border-opacity-100' : 'border-[#DEDAD0]'
      }`}
      style={{ borderColor: isActive ? meta.color : undefined }}
      onClick={() => onActivate(plane)}
    >
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FBFAF6] border-b border-[#DEDAD0]/80 shrink-0">
        <span
          className="text-[13px] font-bold tracking-wider uppercase whitespace-nowrap"
          style={{ color: meta.color }}
        >
          {meta.title}
        </span>
        <span className="font-mono text-[13px] text-[#6A6E78] ml-auto truncate">
          {currentSliceIdx + 1}/{dims.maxSlice + 1} · {slicePosMm.toFixed(1)} mm{projTag}
        </span>
        <button
          type="button"
          onClick={handleFitScreen}
          title="Ajustar a pantalla (100%)"
          className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#191C24] transition-colors"
        >
          <ScanSearch className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={handleSetPhysical1to1}
          disabled={!hasPhysicalSpacing}
          title={
            hasPhysicalSpacing
              ? `Tamaño físico real 1:1 (${monitorDpi} DPI)`
              : 'Sin calibración PixelSpacing física'
          }
          className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#191C24] disabled:opacity-35 transition-colors"
        >
          <Ruler className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTransformChange(plane, { ...transform, flipH: !transform.flipH });
          }}
          title="Voltear horizontalmente"
          className={`p-1 rounded border text-[#6A6E78] hover:text-[#191C24] transition-colors ${
            transform.flipH
              ? 'border-[#24406F]/60 text-[#2E4F80] bg-[#24406F]/10'
              : 'border-[#DEDAD0] bg-[#F0EDE5]/60'
          }`}
        >
          <FlipHorizontal2 className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTransformChange(plane, { ...transform, rot90: (transform.rot90 + 1) % 4 });
          }}
          title="Rotar 90°"
          className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#191C24] transition-colors"
        >
          <RotateCw className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand(plane);
          }}
          title={isExpanded ? 'Volver a rejilla' : `Ampliar vista ${meta.title}`}
          className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#2E4F80] hover:border-[#24406F]/50 transition-colors"
        >
          {isExpanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
        </button>
      </div>

      <div
        ref={bodyRef}
        className={`relative flex-1 min-h-0 overflow-hidden touch-none select-none bg-black ${
          tool === 'brush' || tool === 'eraser' ? 'cursor-none' : 'cursor-crosshair'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onPointerLeave={() => {
          pointerMoveUVRef.current = null;
          setHoverVoxelInfo(null);
          if (tool === 'brush' || tool === 'eraser') drawOverlay();
        }}
        onWheel={handleWheel}
        onDoubleClick={(e) => {
          if (tool === 'roi' && roiShape === 'polygon' && pendingPolyRef.current.length >= 3) {
            e.stopPropagation();
            finishPolygonRoi();
            return;
          }
          onToggleExpand(plane);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={imgCanvasRef} className="absolute inset-0 w-full h-full block" />
        <canvas ref={overlayCanvasRef} className="absolute inset-0 w-full h-full block pointer-events-none" />

        {annotationDraft && (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{ left: annotationDraft.screenX, top: annotationDraft.screenY }}
            className="absolute z-20 w-48 rounded border border-[#C4BDAF] bg-[#F6F3EC]/95 p-2 shadow-xl"
          >
            <div className="text-[12px] font-semibold text-[#A33A6A] mb-1">
              Etiqueta ({annotationDraft.kind === 'arrow' ? 'Flecha' : annotationDraft.kind === 'marker' ? 'Marcador' : 'Texto'})
            </div>
            <input
              type="text"
              autoFocus
              value={annotationText}
              onChange={(e) => setAnnotationText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitAnnotationDraft();
                } else if (e.key === 'Escape') {
                  setAnnotationDraft(null);
                }
              }}
              placeholder="Ej. Litiasis 6 mm"
              className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[13px] text-[#191C24] focus:outline-none focus:border-[#B84A78]"
            />
            <div className="flex justify-end gap-1 mt-1.5">
              <button
                type="button"
                onClick={() => setAnnotationDraft(null)}
                className="px-2 py-0.5 text-[12px] text-[#6A6E78] hover:text-[#191C24]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={commitAnnotationDraft}
                className="px-2 py-0.5 rounded bg-[#A33A6A]/20 border border-[#B84A78]/60 text-[12px] font-medium text-[#A33A6A] hover:bg-[#A33A6A]/30"
              >
                Guardar
              </button>
            </div>
          </div>
        )}

        {showOverlays && (
          <>
            <span className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 font-mono text-[13px] font-semibold text-white/75 drop-shadow">
              {orientation.oriT}
            </span>
            <span className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 font-mono text-[13px] font-semibold text-white/75 drop-shadow">
              {orientation.oriB}
            </span>
            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-mono text-[13px] font-semibold text-white/75 drop-shadow">
              {orientation.oriL}
            </span>
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[13px] font-semibold text-white/75 drop-shadow">
              {orientation.oriR}
            </span>

            <div className="pointer-events-none absolute left-2 bottom-1.5 font-mono text-[12px] leading-tight text-white/70 drop-shadow">
              <div>
                WW {Math.round(ww)} · WL {Math.round(wl)}
                {isMonochrome1 ? ' · M1' : ''}
              </div>
              <div>
                {dims.w}×{dims.h} · {dims.su.toFixed(2)}mm
                {!hasPhysicalSpacing ? ' (sin cal.)' : ''}
                {volume.geometry?.irregularSpacing ? ' · ΔZ irreg.' : ''}
              </div>
            </div>
            <div className="pointer-events-none absolute right-2 bottom-1.5 font-mono text-[12px] leading-tight text-right text-white/70 drop-shadow">
              <div>
                Zoom {Math.round(transform.zoom * 100)}%
                {interpolation === 'nearest' ? ' · NN' : ''}
              </div>
              {hasOblique && (
                <div>
                  Oblicuo {obliqueDeg.toFixed(0)}° / {obliqueTiltDeg.toFixed(0)}°
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export const Viewport2D = memo(Viewport2DInner);
