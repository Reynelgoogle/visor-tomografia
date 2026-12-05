import type {
  CenterlineCrossSection,
  CenterlinePoint3D,
  VolumeData
} from '../types/dicom';
import { sampleVolumeTrilinear } from './registrationEngine';

type Vec3 = [number, number, number];

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function len(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
function normalize(a: Vec3): Vec3 {
  const l = len(a);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
}

/* ======================== 3D Quantitative Measurements ======================== */

export function computeDistance3DMm(
  volume: VolumeData,
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number }
): number {
  const dx = (b.x - a.x) * volume.spx;
  const dy = (b.y - a.y) * volume.spy;
  const dz = (b.z - a.z) * volume.spz;
  return Math.round(Math.hypot(dx, dy, dz) * 100) / 100;
}

export function computeAngle3DDeg(
  volume: VolumeData,
  p1: { x: number; y: number; z: number },
  vertex: { x: number; y: number; z: number },
  p3: { x: number; y: number; z: number }
): number {
  const v1: Vec3 = [
    (p1.x - vertex.x) * volume.spx,
    (p1.y - vertex.y) * volume.spy,
    (p1.z - vertex.z) * volume.spz
  ];
  const v2: Vec3 = [
    (p3.x - vertex.x) * volume.spx,
    (p3.y - vertex.y) * volume.spy,
    (p3.z - vertex.z) * volume.spz
  ];
  const d = len(v1) * len(v2);
  if (d < 1e-8) return 0;
  const cos = Math.max(-1, Math.min(1, dot(v1, v2) / d));
  return Math.round(((Math.acos(cos) * 180) / Math.PI) * 10) / 10;
}

/* ======================== CPR & Centerline Spline ======================== */

function catmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  return [0, 1, 2].map((i) => {
    return (
      0.5 *
      (2 * p1[i] +
        (-p0[i] + p2[i]) * t +
        (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 +
        (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3)
    );
  }) as Vec3;
}

/**
 * Generates an arc-length uniformly resampled Catmull-Rom 3D centerline spline
 * from user-placed voxel seed points (physical spacing respected).
 */
export function buildResampledCenterline(
  volume: VolumeData,
  seedPoints: Array<{ x: number; y: number; z: number }>,
  stepMm = 1.0
): CenterlinePoint3D[] {
  if (seedPoints.length < 2) {
    return seedPoints.map((p) => ({ x: p.x, y: p.y, z: p.z, arcLengthMm: 0 }));
  }

  const mmPts: Vec3[] = seedPoints.map((p) => [p.x * volume.spx, p.y * volume.spy, p.z * volume.spz]);
  const dense: Vec3[] = [];
  const subSteps = 16;

  for (let i = 0; i < mmPts.length - 1; i++) {
    const p0 = mmPts[Math.max(0, i - 1)];
    const p1 = mmPts[i];
    const p2 = mmPts[i + 1];
    const p3 = mmPts[Math.min(mmPts.length - 1, i + 2)];
    for (let s = 0; s < subSteps; s++) {
      dense.push(catmullRom(p0, p1, p2, p3, s / subSteps));
    }
  }
  dense.push(mmPts[mmPts.length - 1]);

  // Cumulative arc length in mm
  const cum: number[] = [0];
  for (let i = 1; i < dense.length; i++) {
    cum.push(cum[i - 1] + len(sub(dense[i], dense[i - 1])));
  }
  const totalLen = cum[cum.length - 1];
  const safeStep = Math.max(0.25, stepMm);
  const sampleCount = Math.max(2, Math.min(600, Math.floor(totalLen / safeStep) + 1));

  const out: CenterlinePoint3D[] = [];
  let cursor = 0;
  for (let k = 0; k < sampleCount; k++) {
    const target = (k / (sampleCount - 1)) * totalLen;
    while (cursor < cum.length - 2 && cum[cursor + 1] < target) cursor++;
    const segLen = Math.max(1e-6, cum[cursor + 1] - cum[cursor]);
    const frac = Math.max(0, Math.min(1, (target - cum[cursor]) / segLen));
    const a = dense[cursor];
    const b = dense[cursor + 1];
    const p: Vec3 = [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac, a[2] + (b[2] - a[2]) * frac];
    out.push({
      x: p[0] / volume.spx,
      y: p[1] / volume.spy,
      z: p[2] / volume.spz,
      arcLengthMm: Math.round(target * 100) / 100
    });
  }
  return out;
}

export interface ParallelFrame {
  originMm: Vec3;
  T: Vec3;
  N: Vec3;
  B: Vec3;
}

/** Parallel-transport (Bishop) twist-free orthonormal frames along a 3D centerline. */
export function computeParallelFrames(
  volume: VolumeData,
  points: CenterlinePoint3D[]
): ParallelFrame[] {
  if (points.length === 0) return [];
  const mm: Vec3[] = points.map((p) => [p.x * volume.spx, p.y * volume.spy, p.z * volume.spz]);
  const frames: ParallelFrame[] = [];

  for (let i = 0; i < mm.length; i++) {
    const prev = mm[Math.max(0, i - 1)];
    const next = mm[Math.min(mm.length - 1, i + 1)];
    const T = normalize(sub(next, prev));
    let N: Vec3;
    if (i === 0) {
      const ref: Vec3 = Math.abs(T[0]) < 0.85 ? [1, 0, 0] : [0, 1, 0];
      N = normalize(cross(T, ref));
    } else {
      const prevN = frames[i - 1].N;
      // Gram-Schmidt projection onto plane perpendicular to new T
      const proj = sub(prevN, scale(T, dot(prevN, T)));
      N = len(proj) > 1e-6 ? normalize(proj) : frames[i - 1].N;
    }
    const B = normalize(cross(T, N));
    frames.push({ originMm: mm[i], T, N, B });
  }
  return frames;
}

/**
 * Generates a Straightened Curved Planar Reformation (CPR) 2D HU image along a centerline.
 * Columns = radial offset across vessel (-halfWidthMm..+halfWidthMm), Rows = arc-length steps.
 */
export function generateStraightenedCpr(
  volume: VolumeData,
  points: CenterlinePoint3D[],
  options?: { widthPx?: number; halfWidthMm?: number; angleDeg?: number }
): { data: Float32Array; w: number; h: number; frames: ParallelFrame[] } {
  const frames = computeParallelFrames(volume, points);
  const w = options?.widthPx ?? 128;
  const h = Math.max(2, frames.length);
  const halfW = options?.halfWidthMm ?? 25;
  const rad = ((options?.angleDeg ?? 0) * Math.PI) / 180;
  const ca = Math.cos(rad);
  const sa = Math.sin(rad);

  const data = new Float32Array(w * h);
  for (let r = 0; r < h; r++) {
    const f = frames[Math.min(frames.length - 1, r)];
    const dir: Vec3 = [f.N[0] * ca + f.B[0] * sa, f.N[1] * ca + f.B[1] * sa, f.N[2] * ca + f.B[2] * sa];
    const rowOff = r * w;
    for (let c = 0; c < w; c++) {
      const offsetMm = ((c / (w - 1)) * 2 - 1) * halfW;
      const p = add(f.originMm, scale(dir, offsetMm));
      const v = sampleVolumeTrilinear(volume, p[0] / volume.spx, p[1] / volume.spy, p[2] / volume.spz);
      data[rowOff + c] = Number.isFinite(v) ? v : volume.huMin;
    }
  }
  return { data, w, h, frames };
}

/**
 * Extracts a perpendicular cross-sectional 2D HU slice at a centerline index
 * and measures connected lumen area, min/max/mean diameter (mm) above `lumenThresholdHU`.
 */
export function analyzeCrossSectionAt(
  volume: VolumeData,
  frame: ParallelFrame,
  index: number,
  arcLengthMm: number,
  lumenThresholdHU: number,
  options?: { sizePx?: number; halfWidthMm?: number; referenceAreaMm2?: number }
): { slice: Float32Array; size: number; metrics: CenterlineCrossSection } {
  const size = options?.sizePx ?? 64;
  const halfW = options?.halfWidthMm ?? 18;
  const pixelMm = (halfW * 2) / (size - 1);
  const slice = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const dy = ((y / (size - 1)) * 2 - 1) * halfW;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const dx = ((x / (size - 1)) * 2 - 1) * halfW;
      const p: Vec3 = [
        frame.originMm[0] + frame.N[0] * dx + frame.B[0] * dy,
        frame.originMm[1] + frame.N[1] * dx + frame.B[1] * dy,
        frame.originMm[2] + frame.N[2] * dx + frame.B[2] * dy
      ];
      const val = sampleVolumeTrilinear(volume, p[0] / volume.spx, p[1] / volume.spy, p[2] / volume.spz);
      slice[row + x] = Number.isFinite(val) ? val : volume.huMin;
    }
  }

  // BFS connected component starting from center (lumen)
  const cx = Math.floor(size / 2);
  const cy = Math.floor(size / 2);
  const visited = new Uint8Array(size * size);
  const qx = new Int16Array(size * size);
  const qy = new Int16Array(size * size);
  let head = 0;
  let tail = 0;

  if (slice[cy * size + cx] >= lumenThresholdHU) {
    visited[cy * size + cx] = 1;
    qx[tail] = cx;
    qy[tail] = cy;
    tail++;
  }

  let count = 0;
  let sumHU = 0;
  let maxHU = slice[cy * size + cx];
  const boundary: Array<[number, number]> = [];

  while (head < tail) {
    const x = qx[head];
    const y = qy[head];
    head++;
    const v = slice[y * size + x];
    count++;
    sumHU += v;
    if (v > maxHU) maxHU = v;

    let isEdge = false;
    const nb: Array<[number, number]> = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1]
    ];
    for (const [nxp, nyp] of nb) {
      if (nxp < 0 || nxp >= size || nyp < 0 || nyp >= size) {
        isEdge = true;
        continue;
      }
      const ni = nyp * size + nxp;
      if (slice[ni] < lumenThresholdHU) {
        isEdge = true;
        continue;
      }
      if (!visited[ni]) {
        visited[ni] = 1;
        qx[tail] = nxp;
        qy[tail] = nyp;
        tail++;
      }
    }
    if (isEdge) boundary.push([x, y]);
  }

  const areaMm2 = count * pixelMm * pixelMm;
  let minR = Infinity;
  let maxR = 0;
  for (const [bx, by] of boundary) {
    const r = Math.hypot(bx - cx, by - cy) * pixelMm;
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
  }
  const eqDiam = areaMm2 > 0 ? 2 * Math.sqrt(areaMm2 / Math.PI) : 0;
  const minDiam = Number.isFinite(minR) ? Math.min(eqDiam, minR * 2) : 0;
  const maxDiam = maxR > 0 ? Math.max(eqDiam, maxR * 2) : 0;
  const refArea = options?.referenceAreaMm2;
  const stenosisPct =
    refArea && refArea > 0 ? Math.max(0, Math.min(100, (1 - areaMm2 / refArea) * 100)) : 0;

  return {
    slice,
    size,
    metrics: {
      index,
      arcLengthMm,
      minDiameterMm: Math.round(minDiam * 100) / 100,
      maxDiameterMm: Math.round(maxDiam * 100) / 100,
      meanDiameterMm: Math.round(eqDiam * 100) / 100,
      areaMm2: Math.round(areaMm2 * 100) / 100,
      meanHU: count > 0 ? Math.round((sumHU / count) * 10) / 10 : Math.round(slice[cy * size + cx]),
      maxHU: Math.round(maxHU * 10) / 10,
      stenosisPct: Math.round(stenosisPct * 10) / 10
    }
  };
}

export function exportCenterlineCsv(sections: CenterlineCrossSection[]): string {
  const header = 'index,arcLengthMm,minDiameterMm,maxDiameterMm,meanDiameterMm,areaMm2,meanHU,maxHU,stenosisPct';
  const rows = sections.map((s) =>
    [
      s.index,
      s.arcLengthMm,
      s.minDiameterMm,
      s.maxDiameterMm,
      s.meanDiameterMm,
      s.areaMm2,
      s.meanHU,
      s.maxHU,
      s.stenosisPct
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

/* ======================== Angio-CT Bone Removal (Reversible Mask Bit 0x80) ======================== */

/**
 * Preview or apply reversible bone removal for Angio-CT using the upper hide bit (`0x80`)
 * of the segmentation mask `Uint8Array`. Protects voxels inside user vessel seeds/radius
 * or active vessel segment IDs so contrast-enhanced arteries are preserved.
 */
export function computeAngioBoneRemoval(params: {
  volume: VolumeData;
  maskData: Uint8Array;
  boneThresholdHU: number;
  dilateVoxels: number;
  protectSegmentIds?: number[];
  previewOnly?: boolean;
}): { hiddenVoxels: number; totalVoxels: number; percentVolume: number; elapsedMs: number } {
  const t0 = performance.now();
  const { volume, maskData, boneThresholdHU, dilateVoxels, protectSegmentIds = [], previewOnly = false } = params;
  const { nx, ny, nz, data } = volume;
  const total = nx * ny * nz;
  const protectSet = new Set(protectSegmentIds);

  const candidate = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const segId = maskData[i] & 0x7f;
    if (segId > 0 && protectSet.has(segId)) continue;
    if (data[i] >= boneThresholdHU) candidate[i] = 1;
  }

  let working = candidate;
  const dil = Math.max(0, Math.min(2, Math.round(dilateVoxels)));
  const slice = nx * ny;

  for (let pass = 0; pass < dil; pass++) {
    const next = new Uint8Array(working);
    for (let z = 1; z < nz - 1; z++) {
      const zOff = z * slice;
      for (let y = 1; y < ny - 1; y++) {
        const yOff = zOff + y * nx;
        for (let x = 1; x < nx - 1; x++) {
          const idx = yOff + x;
          if (!working[idx]) continue;
          const nbs = [idx - 1, idx + 1, idx - nx, idx + nx, idx - slice, idx + slice];
          for (const ni of nbs) {
            const segId = maskData[ni] & 0x7f;
            if (segId > 0 && protectSet.has(segId)) continue;
            // Don't dilate into air
            if (data[ni] > -200) next[ni] = 1;
          }
        }
      }
    }
    working = next;
  }

  let hiddenVoxels = 0;
  for (let i = 0; i < total; i++) {
    if (working[i]) {
      hiddenVoxels++;
      if (!previewOnly) maskData[i] |= 0x80;
    }
  }

  return {
    hiddenVoxels,
    totalVoxels: total,
    percentVolume: total > 0 ? Math.round((hiddenVoxels / total) * 10000) / 100 : 0,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10
  };
}

export function restoreHiddenVoxelsInMask(maskData: Uint8Array): number {
  let restored = 0;
  for (let i = 0; i < maskData.length; i++) {
    if ((maskData[i] & 0x80) !== 0) {
      maskData[i] &= 0x7f;
      restored++;
    }
  }
  return restored;
}

/* ======================== Wavefront OBJ 3D Mesh Exporter ======================== */

/**
 * Exports a segmented 3D structure to a standard Wavefront `.obj` ASCII mesh in physical mm
 * (surface boundary faces with normals and deduplicated vertices).
 */
export function exportSegmentToOBJ(
  volume: VolumeData,
  maskData: Uint8Array,
  segmentId: number,
  objectName = 'segment'
): { objText: string; vertexCount: number; faceCount: number } {
  const { nx, ny, nz, spx, spy, spz } = volume;
  const slice = nx * ny;
  const vertMap = new Map<string, number>();
  const vertices: string[] = [];
  const faces: string[] = [];

  const getVert = (x: number, y: number, z: number): number => {
    const key = `${x},${y},${z}`;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;
    const idx = vertices.length + 1;
    vertMap.set(key, idx);
    vertices.push(`v ${(x * spx).toFixed(3)} ${(y * spy).toFixed(3)} ${(z * spz).toFixed(3)}`);
    return idx;
  };

  const isInside = (x: number, y: number, z: number): boolean => {
    if (x < 0 || x >= nx || y < 0 || y >= ny || z < 0 || z >= nz) return false;
    return (maskData[z * slice + y * nx + x] & 0x7f) === segmentId;
  };

  const normals = [
    'vn -1 0 0',
    'vn 1 0 0',
    'vn 0 -1 0',
    'vn 0 1 0',
    'vn 0 0 -1',
    'vn 0 0 1'
  ];

  // Auto-stride only for extremely dense masks to avoid multi-hundred-MB text files
  let count = 0;
  for (let i = 0; i < maskData.length; i++) {
    if ((maskData[i] & 0x7f) === segmentId) count++;
  }
  const stride = count > 250_000 ? 2 : 1;

  for (let z = 0; z < nz; z += stride) {
    for (let y = 0; y < ny; y += stride) {
      for (let x = 0; x < nx; x += stride) {
        if (!isInside(x, y, z)) continue;
        const x1 = x + stride;
        const y1 = y + stride;
        const z1 = z + stride;

        // -X
        if (!isInside(x - stride, y, z)) {
          const a = getVert(x, y, z), b = getVert(x, y, z1), c = getVert(x, y1, z1), d = getVert(x, y1, z);
          faces.push(`f ${a}//1 ${b}//1 ${c}//1`, `f ${a}//1 ${c}//1 ${d}//1`);
        }
        // +X
        if (!isInside(x1, y, z)) {
          const a = getVert(x1, y, z), b = getVert(x1, y1, z), c = getVert(x1, y1, z1), d = getVert(x1, y, z1);
          faces.push(`f ${a}//2 ${b}//2 ${c}//2`, `f ${a}//2 ${c}//2 ${d}//2`);
        }
        // -Y
        if (!isInside(x, y - stride, z)) {
          const a = getVert(x, y, z), b = getVert(x1, y, z), c = getVert(x1, y, z1), d = getVert(x, y, z1);
          faces.push(`f ${a}//3 ${b}//3 ${c}//3`, `f ${a}//3 ${c}//3 ${d}//3`);
        }
        // +Y
        if (!isInside(x, y1, z)) {
          const a = getVert(x, y1, z), b = getVert(x, y1, z1), c = getVert(x1, y1, z1), d = getVert(x1, y1, z);
          faces.push(`f ${a}//4 ${b}//4 ${c}//4`, `f ${a}//4 ${c}//4 ${d}//4`);
        }
        // -Z
        if (!isInside(x, y, z - stride)) {
          const a = getVert(x, y, z), b = getVert(x, y1, z), c = getVert(x1, y1, z), d = getVert(x1, y, z);
          faces.push(`f ${a}//5 ${b}//5 ${c}//5`, `f ${a}//5 ${c}//5 ${d}//5`);
        }
        // +Z
        if (!isInside(x, y, z1)) {
          const a = getVert(x, y, z1), b = getVert(x1, y, z1), c = getVert(x1, y1, z1), d = getVert(x, y1, z1);
          faces.push(`f ${a}//6 ${b}//6 ${c}//6`, `f ${a}//6 ${c}//6 ${d}//6`);
        }
      }
    }
  }

  const safeName = objectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'segment';
  const header = [
    '# Wavefront OBJ exported by Visor MPR 3D (units: millimeters)',
    `o ${safeName}`,
    ...normals
  ];

  return {
    objText: [...header, ...vertices, ...faces].join('\n'),
    vertexCount: vertices.length,
    faceCount: faces.length
  };
}
