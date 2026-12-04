import type {
  Camera3DState,
  ClipBox,
  Plane2D,
  SegmentItem,
  SegmentPresetId,
  VolumeData
} from '../types/dicom';

export const MASK_ERASED_BIT = 0x80;
export const MASK_SEG_BITS = 0x7f;
export const MAX_SEGMENTS = 16;

export interface SculptUndoEntry {
  flippedIndices: Uint32Array;
  label: string;
}

export interface SegmentationMask {
  volumeId: string;
  nx: number;
  ny: number;
  nz: number;
  data: Uint8Array;
  version: number;
  erasedCount: number;
  undoStack: SculptUndoEntry[];
}

export interface SegmentPresetConfig {
  id: SegmentPresetId;
  label: string;
  defaultName: string;
  toleranceHU: number;
  minHU: number;
  maxHU: number;
  defaultRadiusMm: number; // 250 = sin límite
  defaultColor: string;
}

export const SEGMENT_PRESETS: SegmentPresetConfig[] = [
  {
    id: 'calculus',
    label: 'Litiasis',
    defaultName: 'Cálculo / Litiasis',
    toleranceHU: 180,
    minHU: 180,
    maxHU: 3500,
    defaultRadiusMm: 45,
    defaultColor: '#FACC15'
  },
  {
    id: 'organ',
    label: 'Víscera',
    defaultName: 'Órgano / Riñón',
    toleranceHU: 28,
    minHU: -15,
    maxHU: 220,
    defaultRadiusMm: 70,
    defaultColor: '#F59E0B'
  },
  {
    id: 'bladder',
    label: 'Vejiga',
    defaultName: 'Vejiga / Líquido',
    toleranceHU: 24,
    minHU: -20,
    maxHU: 80,
    defaultRadiusMm: 95,
    defaultColor: '#38BDF8'
  },
  {
    id: 'vascular',
    label: 'Vascular',
    defaultName: 'Vaso / Contraste',
    toleranceHU: 75,
    minHU: 100,
    maxHU: 800,
    defaultRadiusMm: 250,
    defaultColor: '#EF4444'
  },
  {
    id: 'bone',
    label: 'Hueso',
    defaultName: 'Estructura ósea',
    toleranceHU: 160,
    minHU: 200,
    maxHU: 3200,
    defaultRadiusMm: 250,
    defaultColor: '#E7DCC6'
  },
  {
    id: 'digestive',
    label: 'Digestivo',
    defaultName: 'Asa / Estómago',
    toleranceHU: 95,
    minHU: -1024,
    maxHU: -180,
    defaultRadiusMm: 140,
    defaultColor: '#22C55E'
  },
  {
    id: 'lung',
    label: 'Pulmón',
    defaultName: 'Pulmón / Vía aérea',
    toleranceHU: 130,
    minHU: -990,
    maxHU: -320,
    defaultRadiusMm: 250,
    defaultColor: '#60A5FA'
  },
  {
    id: 'custom',
    label: 'Libre',
    defaultName: 'Región',
    toleranceHU: 45,
    minHU: -1024,
    maxHU: 4000,
    defaultRadiusMm: 120,
    defaultColor: '#A855F7'
  }
];

export const SEGMENT_PALETTE = [
  '#EF4444',
  '#F59E0B',
  '#FACC15',
  '#22C55E',
  '#38BDF8',
  '#A855F7',
  '#EC4899',
  '#14B8A6',
  '#60A5FA',
  '#FB7185'
];

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [240, 180, 60];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Lazily allocates a compact 3D mask (capped at ~4.5M voxels, ~4.5 MB)
 * so region growing, thresholding, brushing, and 3D lasso sculpting run quickly
 * even on full 512x512x500 hospital CT series.
 */
export function createSegmentationMask(volume: VolumeData): SegmentationMask {
  const maxVoxels = 4_500_000;
  const total = volume.nx * volume.ny * volume.nz;
  let scale = 1;
  if (total > maxVoxels) {
    scale = Math.cbrt(maxVoxels / total);
  }
  const nx = Math.max(2, Math.round(volume.nx * scale));
  const ny = Math.max(2, Math.round(volume.ny * scale));
  const nz = Math.max(2, Math.round(volume.nz * scale));
  return {
    volumeId: volume.id,
    nx,
    ny,
    nz,
    data: new Uint8Array(nx * ny * nz),
    version: 1,
    erasedCount: 0,
    undoStack: []
  };
}

function buildCoordMap(maskDim: number, volDim: number): Int32Array {
  const map = new Int32Array(maskDim);
  const ratio = volDim / maskDim;
  const maxIdx = volDim - 1;
  for (let i = 0; i < maskDim; i++) {
    const v = Math.floor((i + 0.5) * ratio);
    map[i] = v < 0 ? 0 : v > maxIdx ? maxIdx : v;
  }
  return map;
}

export interface RegionGrowParams {
  seedX: number;
  seedY: number;
  seedZ: number;
  segmentId: number;
  toleranceHU: number;
  minHU: number;
  maxHU: number;
  maxRadiusMm: number; // >= 250 means unlimited
}

export interface SegmentStatsResult {
  voxelCount: number;
  volumeMl: number;
  meanHU: number;
  maxHU: number;
}

export interface RegionGrowResult extends SegmentStatsResult {
  seedHU: number;
  capped: boolean;
}

/**
 * Fast 6-connected 3D BFS region growing operating on the compact mask grid
 * using typed-array flat queue and bitset visited array.
 */
export function runRegionGrowing3D(
  volume: VolumeData,
  mask: SegmentationMask,
  params: RegionGrowParams
): RegionGrowResult {
  const { nx, ny, nz, data: maskData } = mask;
  const nxy = nx * ny;
  const total = nxy * nz;

  const mapX = buildCoordMap(nx, volume.nx);
  const mapY = buildCoordMap(ny, volume.ny);
  const mapZ = buildCoordMap(nz, volume.nz);

  const sx = Math.max(0, Math.min(nx - 1, Math.floor((params.seedX + 0.5) * (nx / volume.nx))));
  const sy = Math.max(0, Math.min(ny - 1, Math.floor((params.seedY + 0.5) * (ny / volume.ny))));
  const sz = Math.max(0, Math.min(nz - 1, Math.floor((params.seedZ + 0.5) * (nz / volume.nz))));

  const volData = volume.data;
  const vNx = volume.nx;
  const vNxy = volume.nx * volume.ny;

  const seedVolIdx = mapZ[sz] * vNxy + mapY[sy] * vNx + mapX[sx];
  const seedHU = volData[seedVolIdx];

  const lo = Math.max(params.minHU, seedHU - params.toleranceHU);
  const hi = Math.min(params.maxHU, seedHU + params.toleranceHU);
  const segId = params.segmentId & MASK_SEG_BITS;

  const spxMask = (volume.nx * volume.spx) / nx;
  const spyMask = (volume.ny * volume.spy) / ny;
  const spzMask = (volume.nz * volume.spz) / nz;
  const voxelVolMl = (spxMask * spyMask * spzMask) / 1000;

  const useLo = seedHU < params.minHU || seedHU > params.maxHU ? seedHU - params.toleranceHU : lo;
  const useHi = seedHU < params.minHU || seedHU > params.maxHU ? seedHU + params.toleranceHU : hi;

  const hasRadiusLimit = params.maxRadiusMm > 0 && params.maxRadiusMm < 245;
  const maxR2 = params.maxRadiusMm * params.maxRadiusMm;

  const startIdx = sz * nxy + sy * nx + sx;
  if ((maskData[startIdx] & MASK_ERASED_BIT) !== 0) {
    return { voxelCount: 0, volumeMl: 0, meanHU: seedHU, maxHU: seedHU, seedHU, capped: false };
  }

  const maxGrowVoxels = Math.min(total, 1_400_000);
  const visited = new Uint8Array((total + 7) >> 3);
  const queue = new Int32Array(Math.min(total, maxGrowVoxels + 8));

  let head = 0;
  let tail = 0;
  visited[startIdx >> 3] |= 1 << (startIdx & 7);
  queue[tail++] = startIdx;

  let count = 0;
  let huSum = 0;
  let huMax = -Infinity;
  let capped = false;

  while (head < tail) {
    const idx = queue[head++];
    const z = (idx / nxy) | 0;
    const rem = idx - z * nxy;
    const y = (rem / nx) | 0;
    const x = rem - y * nx;

    const hu = volData[mapZ[z] * vNxy + mapY[y] * vNx + mapX[x]];
    maskData[idx] = (maskData[idx] & MASK_ERASED_BIT) | segId;
    count++;
    huSum += hu;
    if (hu > huMax) huMax = hu;

    if (count >= maxGrowVoxels) {
      capped = true;
      break;
    }

    const tryPush = (nxIdx: number, nxx: number, nyy: number, nzz: number) => {
      const byte = nxIdx >> 3;
      const bit = 1 << (nxIdx & 7);
      if ((visited[byte] & bit) !== 0) return;
      visited[byte] |= bit;

      if ((maskData[nxIdx] & MASK_ERASED_BIT) !== 0) return;

      if (hasRadiusLimit) {
        const dx = (nxx - sx) * spxMask;
        const dy = (nyy - sy) * spyMask;
        const dz = (nzz - sz) * spzMask;
        if (dx * dx + dy * dy + dz * dz > maxR2) return;
      }

      const nhu = volData[mapZ[nzz] * vNxy + mapY[nyy] * vNx + mapX[nxx]];
      if (nhu < useLo || nhu > useHi) return;

      if (tail < queue.length) {
        queue[tail++] = nxIdx;
      }
    };

    if (x > 0) tryPush(idx - 1, x - 1, y, z);
    if (x + 1 < nx) tryPush(idx + 1, x + 1, y, z);
    if (y > 0) tryPush(idx - nx, x, y - 1, z);
    if (y + 1 < ny) tryPush(idx + nx, x, y + 1, z);
    if (z > 0) tryPush(idx - nxy, x, y, z - 1);
    if (z + 1 < nz) tryPush(idx + nxy, x, y, z + 1);
  }

  mask.version++;
  return {
    voxelCount: count,
    volumeMl: count * voxelVolMl,
    meanHU: count > 0 ? huSum / count : seedHU,
    maxHU: Number.isFinite(huMax) ? huMax : seedHU,
    seedHU,
    capped
  };
}

/**
 * 3D HU threshold segmentation constrained to the active ClipBox and non-erased voxels.
 */
export function runThresholdSegmentation3D(
  volume: VolumeData,
  mask: SegmentationMask,
  segmentId: number,
  minHU: number,
  maxHU: number,
  clipBox: ClipBox
): SegmentStatsResult {
  const { nx, ny, nz, data: maskData } = mask;
  const nxy = nx * ny;
  const segId = segmentId & MASK_SEG_BITS;
  const lo = Math.min(minHU, maxHU);
  const hi = Math.max(minHU, maxHU);

  const mapX = buildCoordMap(nx, volume.nx);
  const mapY = buildCoordMap(ny, volume.ny);
  const mapZ = buildCoordMap(nz, volume.nz);
  const volData = volume.data;
  const vNx = volume.nx;
  const vNxy = volume.nx * volume.ny;

  const x0 = Math.max(0, Math.floor(clipBox.xMin * nx));
  const x1 = Math.min(nx, Math.ceil(clipBox.xMax * nx));
  const y0 = Math.max(0, Math.floor(clipBox.yMin * ny));
  const y1 = Math.min(ny, Math.ceil(clipBox.yMax * ny));
  const z0 = Math.max(0, Math.floor(clipBox.zMin * nz));
  const z1 = Math.min(nz, Math.ceil(clipBox.zMax * nz));

  let count = 0;
  let huSum = 0;
  let huMax = -Infinity;

  for (let z = z0; z < z1; z++) {
    const vzBase = mapZ[z] * vNxy;
    const mzBase = z * nxy;
    for (let y = y0; y < y1; y++) {
      const vyBase = vzBase + mapY[y] * vNx;
      const myBase = mzBase + y * nx;
      for (let x = x0; x < x1; x++) {
        const mIdx = myBase + x;
        if ((maskData[mIdx] & MASK_ERASED_BIT) !== 0) continue;
        const hu = volData[vyBase + mapX[x]];
        if (hu >= lo && hu <= hi) {
          maskData[mIdx] = (maskData[mIdx] & MASK_ERASED_BIT) | segId;
          count++;
          huSum += hu;
          if (hu > huMax) huMax = hu;
        }
      }
    }
  }

  const spxMask = (volume.nx * volume.spx) / nx;
  const spyMask = (volume.ny * volume.spy) / ny;
  const spzMask = (volume.nz * volume.spz) / nz;
  const voxelVolMl = (spxMask * spyMask * spzMask) / 1000;

  if (count > 0) mask.version++;
  return {
    voxelCount: count,
    volumeMl: count * voxelVolMl,
    meanHU: count > 0 ? huSum / count : 0,
    maxHU: Number.isFinite(huMax) ? huMax : 0
  };
}

/**
 * 2D manual circular brush / eraser painting directly into the 3D segmentation mask.
 */
export function paintMaskBrush2D(
  volume: VolumeData,
  mask: SegmentationMask,
  plane: Plane2D,
  sliceIdx: number,
  u: number,
  v: number,
  radiusMm: number,
  segmentId: number,
  erase: boolean
): number {
  const { nx, ny, nz, data: maskData } = mask;
  const nxy = nx * ny;
  const segId = segmentId & MASK_SEG_BITS;
  const spxMask = (volume.nx * volume.spx) / nx;
  const spyMask = (volume.ny * volume.spy) / ny;
  const spzMask = (volume.nz * volume.spz) / nz;
  const r2 = Math.max(0.5, radiusMm) * Math.max(0.5, radiusMm);
  let changed = 0;

  const paintCell = (idx: number) => {
    const cur = maskData[idx];
    const erasedBit = cur & MASK_ERASED_BIT;
    if (erase) {
      if ((cur & MASK_SEG_BITS) === segId || segId === 0) {
        if ((cur & MASK_SEG_BITS) !== 0) {
          maskData[idx] = erasedBit;
          changed++;
        }
      }
    } else if ((cur & MASK_SEG_BITS) !== segId) {
      maskData[idx] = erasedBit | segId;
      changed++;
    }
  };

  if (plane === 'axial') {
    const mz = Math.max(0, Math.min(nz - 1, Math.floor((sliceIdx + 0.5) * (nz / volume.nz))));
    const cx = (u + 0.5) * (nx / volume.nx);
    const cy = (v + 0.5) * (ny / volume.ny);
    const rx = Math.ceil(radiusMm / spxMask);
    const ry = Math.ceil(radiusMm / spyMask);
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(nx - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(ny - 1, Math.ceil(cy + ry));
    const zBase = mz * nxy;
    for (let y = y0; y <= y1; y++) {
      const dy = (y + 0.5 - cy) * spyMask;
      const dy2 = dy * dy;
      const row = zBase + y * nx;
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - cx) * spxMask;
        if (dx * dx + dy2 <= r2) paintCell(row + x);
      }
    }
  } else if (plane === 'coronal') {
    const my = Math.max(0, Math.min(ny - 1, Math.floor((sliceIdx + 0.5) * (ny / volume.ny))));
    const cx = (u + 0.5) * (nx / volume.nx);
    const volZ = volume.nz - 1 - v;
    const cz = (volZ + 0.5) * (nz / volume.nz);
    const rx = Math.ceil(radiusMm / spxMask);
    const rz = Math.ceil(radiusMm / spzMask);
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(nx - 1, Math.ceil(cx + rx));
    const z0 = Math.max(0, Math.floor(cz - rz));
    const z1 = Math.min(nz - 1, Math.ceil(cz + rz));
    for (let z = z0; z <= z1; z++) {
      const dz = (z + 0.5 - cz) * spzMask;
      const dz2 = dz * dz;
      const row = z * nxy + my * nx;
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - cx) * spxMask;
        if (dx * dx + dz2 <= r2) paintCell(row + x);
      }
    }
  } else {
    const mx = Math.max(0, Math.min(nx - 1, Math.floor((sliceIdx + 0.5) * (nx / volume.nx))));
    const cy = (u + 0.5) * (ny / volume.ny);
    const volZ = volume.nz - 1 - v;
    const cz = (volZ + 0.5) * (nz / volume.nz);
    const ry = Math.ceil(radiusMm / spyMask);
    const rz = Math.ceil(radiusMm / spzMask);
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(ny - 1, Math.ceil(cy + ry));
    const z0 = Math.max(0, Math.floor(cz - rz));
    const z1 = Math.min(nz - 1, Math.ceil(cz + rz));
    for (let z = z0; z <= z1; z++) {
      const dz = (z + 0.5 - cz) * spzMask;
      const dz2 = dz * dz;
      const zBase = z * nxy + mx;
      for (let y = y0; y <= y1; y++) {
        const dy = (y + 0.5 - cy) * spyMask;
        if (dy * dy + dz2 <= r2) paintCell(zBase + y * nx);
      }
    }
  }

  if (changed > 0) mask.version++;
  return changed;
}

/**
 * Recomputes exact segmented voxel count, physical volume (mL), mean HU, and max HU.
 */
export function recomputeSegmentStats(
  volume: VolumeData,
  mask: SegmentationMask,
  segmentId: number
): SegmentStatsResult {
  const { nx, ny, nz, data: maskData } = mask;
  const nxy = nx * ny;
  const target = segmentId & MASK_SEG_BITS;
  const mapX = buildCoordMap(nx, volume.nx);
  const mapY = buildCoordMap(ny, volume.ny);
  const mapZ = buildCoordMap(nz, volume.nz);
  const volData = volume.data;
  const vNx = volume.nx;
  const vNxy = volume.nx * volume.ny;

  let count = 0;
  let huSum = 0;
  let huMax = -Infinity;

  for (let z = 0; z < nz; z++) {
    const vzBase = mapZ[z] * vNxy;
    const mzBase = z * nxy;
    for (let y = 0; y < ny; y++) {
      const vyBase = vzBase + mapY[y] * vNx;
      const myBase = mzBase + y * nx;
      for (let x = 0; x < nx; x++) {
        const m = maskData[myBase + x];
        if ((m & MASK_ERASED_BIT) === 0 && (m & MASK_SEG_BITS) === target) {
          const hu = volData[vyBase + mapX[x]];
          count++;
          huSum += hu;
          if (hu > huMax) huMax = hu;
        }
      }
    }
  }

  const spxMask = (volume.nx * volume.spx) / nx;
  const spyMask = (volume.ny * volume.spy) / ny;
  const spzMask = (volume.nz * volume.spz) / nz;
  const voxelVolMl = (spxMask * spyMask * spzMask) / 1000;

  return {
    voxelCount: count,
    volumeMl: count * voxelVolMl,
    meanHU: count > 0 ? huSum / count : 0,
    maxHU: Number.isFinite(huMax) ? huMax : 0
  };
}

/**
 * Generates a valid, smoothed, physical-millimeter Binary STL mesh for the selected segment.
 * - Uses exposed voxel boundary surface extraction with shared indexed vertices.
 * - Automatically adapts stride if the bounding box is huge to stay fast & memory-safe.
 * - Applies Laplacian vertex smoothing (default 2 light iterations) for organic contours.
 * - Output byteLength is strictly `84 + triangleCount * 50`.
 */
export function exportSegmentToBinarySTL(
  volume: VolumeData,
  mask: SegmentationMask,
  segmentId: number,
  options?: { smoothIterations?: number; maxTriangles?: number }
): { buffer: ArrayBuffer; triangleCount: number; vertexCount: number; stride: number } {
  const { nx, ny, nz, data: maskData } = mask;
  const nxy = nx * ny;
  const target = segmentId & MASK_SEG_BITS;
  const smoothIter = options?.smoothIterations ?? 2;
  const maxTriangles = options?.maxTriangles ?? 450_000;

  // Tight bounding box first
  let minX = nx, maxX = -1;
  let minY = ny, maxY = -1;
  let minZ = nz, maxZ = -1;
  let hitCount = 0;

  for (let z = 0; z < nz; z++) {
    const zBase = z * nxy;
    for (let y = 0; y < ny; y++) {
      const yBase = zBase + y * nx;
      for (let x = 0; x < nx; x++) {
        const v = maskData[yBase + x];
        if ((v & MASK_ERASED_BIT) === 0 && (v & MASK_SEG_BITS) === target) {
          hitCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }
    }
  }

  if (hitCount === 0) {
    const empty = new ArrayBuffer(84);
    writeStlHeader(empty, 0, 'empty');
    return { buffer: empty, triangleCount: 0, vertexCount: 0, stride: 1 };
  }

  // Adaptive stride when segment surface would exceed maxTriangles
  let stride = 1;
  if (hitCount > 350_000) stride = 2;
  if (hitCount > 1_200_000) stride = 3;

  const gx = Math.ceil((maxX - minX + 1) / stride);
  const gy = Math.ceil((maxY - minY + 1) / stride);
  const gz = Math.ceil((maxZ - minZ + 1) / stride);
  const gxy = gx * gy;
  const occ = new Uint8Array(gxy * gz);

  for (let z = 0; z < gz; z++) {
    const mz = Math.min(nz - 1, minZ + z * stride);
    const zBase = mz * nxy;
    const ozBase = z * gxy;
    for (let y = 0; y < gy; y++) {
      const my = Math.min(ny - 1, minY + y * stride);
      const yBase = zBase + my * nx;
      const oyBase = ozBase + y * gx;
      for (let x = 0; x < gx; x++) {
        const mx = Math.min(nx - 1, minX + x * stride);
        const v = maskData[yBase + mx];
        if ((v & MASK_ERASED_BIT) === 0 && (v & MASK_SEG_BITS) === target) {
          occ[oyBase + x] = 1;
        }
      }
    }
  }

  const spx = ((volume.nx * volume.spx) / nx) * stride;
  const spy = ((volume.ny * volume.spy) / ny) * stride;
  const spz = ((volume.nz * volume.spz) / nz) * stride;
  const ox = minX * ((volume.nx * volume.spx) / nx);
  const oy = minY * ((volume.ny * volume.spy) / ny);
  const oz = minZ * ((volume.nz * volume.spz) / nz);

  const vDimX = gx + 1;
  const vDimY = gy + 1;
  const vMap = new Map<number, number>();
  const vertCoords: number[] = [];
  const triIndices: number[] = [];

  const getVertex = (vx: number, vy: number, vz: number): number => {
    const key = (vz * vDimY + vy) * vDimX + vx;
    const existing = vMap.get(key);
    if (existing !== undefined) return existing;
    const id = vertCoords.length / 3;
    vertCoords.push(ox + vx * spx, oy + vy * spy, oz + vz * spz);
    vMap.set(key, id);
    return id;
  };

  const pushQuad = (a: number, b: number, c: number, d: number) => {
    triIndices.push(a, b, c, a, c, d);
  };

  const isOcc = (x: number, y: number, z: number): boolean => {
    if (x < 0 || x >= gx || y < 0 || y >= gy || z < 0 || z >= gz) return false;
    return occ[z * gxy + y * gx + x] === 1;
  };

  // Emit 2 CCW outward triangles per exposed voxel face
  for (let z = 0; z < gz; z++) {
    for (let y = 0; y < gy; y++) {
      for (let x = 0; x < gx; x++) {
        if (!occ[z * gxy + y * gx + x]) continue;
        if (triIndices.length / 3 >= maxTriangles - 12) break;

        // +X face
        if (!isOcc(x + 1, y, z)) {
          pushQuad(
            getVertex(x + 1, y, z),
            getVertex(x + 1, y + 1, z),
            getVertex(x + 1, y + 1, z + 1),
            getVertex(x + 1, y, z + 1)
          );
        }
        // -X face
        if (!isOcc(x - 1, y, z)) {
          pushQuad(
            getVertex(x, y, z),
            getVertex(x, y, z + 1),
            getVertex(x, y + 1, z + 1),
            getVertex(x, y + 1, z)
          );
        }
        // +Y face
        if (!isOcc(x, y + 1, z)) {
          pushQuad(
            getVertex(x, y + 1, z),
            getVertex(x, y + 1, z + 1),
            getVertex(x + 1, y + 1, z + 1),
            getVertex(x + 1, y + 1, z)
          );
        }
        // -Y face
        if (!isOcc(x, y - 1, z)) {
          pushQuad(
            getVertex(x, y, z),
            getVertex(x + 1, y, z),
            getVertex(x + 1, y, z + 1),
            getVertex(x, y, z + 1)
          );
        }
        // +Z face
        if (!isOcc(x, y, z + 1)) {
          pushQuad(
            getVertex(x, y, z + 1),
            getVertex(x + 1, y, z + 1),
            getVertex(x + 1, y + 1, z + 1),
            getVertex(x, y + 1, z + 1)
          );
        }
        // -Z face
        if (!isOcc(x, y, z - 1)) {
          pushQuad(
            getVertex(x, y, z),
            getVertex(x, y + 1, z),
            getVertex(x + 1, y + 1, z),
            getVertex(x + 1, y, z)
          );
        }
      }
    }
  }

  const vertexCount = vertCoords.length / 3;
  const triangleCount = triIndices.length / 3;
  let verts = new Float32Array(vertCoords);

  // Light Laplacian smoothing over shared triangle edges (keeps volume close while removing stair-stepping)
  if (smoothIter > 0 && vertexCount > 0 && triangleCount > 0) {
    const sum = new Float32Array(vertexCount * 3);
    const deg = new Uint32Array(vertexCount);
    const lambda = 0.35;
    for (let it = 0; it < smoothIter; it++) {
      sum.fill(0);
      deg.fill(0);
      for (let t = 0; t < triIndices.length; t += 3) {
        const a = triIndices[t];
        const b = triIndices[t + 1];
        const c = triIndices[t + 2];
        const ax = verts[a * 3], ay = verts[a * 3 + 1], az = verts[a * 3 + 2];
        const bx = verts[b * 3], by = verts[b * 3 + 1], bz = verts[b * 3 + 2];
        const cx = verts[c * 3], cy = verts[c * 3 + 1], cz = verts[c * 3 + 2];
        sum[a * 3] += bx + cx; sum[a * 3 + 1] += by + cy; sum[a * 3 + 2] += bz + cz; deg[a] += 2;
        sum[b * 3] += ax + cx; sum[b * 3 + 1] += ay + cy; sum[b * 3 + 2] += az + cz; deg[b] += 2;
        sum[c * 3] += ax + bx; sum[c * 3 + 1] += ay + by; sum[c * 3 + 2] += az + bz; deg[c] += 2;
      }
      const next = new Float32Array(verts.length);
      for (let i = 0; i < vertexCount; i++) {
        const d = deg[i];
        const o = i * 3;
        if (d > 0) {
          next[o] = verts[o] + lambda * (sum[o] / d - verts[o]);
          next[o + 1] = verts[o + 1] + lambda * (sum[o + 1] / d - verts[o + 1]);
          next[o + 2] = verts[o + 2] + lambda * (sum[o + 2] / d - verts[o + 2]);
        } else {
          next[o] = verts[o];
          next[o + 1] = verts[o + 1];
          next[o + 2] = verts[o + 2];
        }
      }
      verts = next;
    }
  }

  const buffer = new ArrayBuffer(84 + triangleCount * 50);
  writeStlHeader(buffer, triangleCount, `units=mm stride=${stride}`);
  const dv = new DataView(buffer);

  let offset = 84;
  for (let t = 0; t < triIndices.length; t += 3) {
    const a = triIndices[t] * 3;
    const b = triIndices[t + 1] * 3;
    const c = triIndices[t + 2] * 3;

    const ax = verts[a], ay = verts[a + 1], az = verts[a + 2];
    const bx = verts[b], by = verts[b + 1], bz = verts[b + 2];
    const cx = verts[c], cy = verts[c + 1], cz = verts[c + 2];

    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let fnx = uy * vz - uz * vy;
    let fny = uz * vx - ux * vz;
    let fnz = ux * vy - uy * vx;
    const len = Math.hypot(fnx, fny, fnz);
    if (len > 1e-8) {
      fnx /= len;
      fny /= len;
      fnz /= len;
    }

    dv.setFloat32(offset, fnx, true);
    dv.setFloat32(offset + 4, fny, true);
    dv.setFloat32(offset + 8, fnz, true);
    dv.setFloat32(offset + 12, ax, true);
    dv.setFloat32(offset + 16, ay, true);
    dv.setFloat32(offset + 20, az, true);
    dv.setFloat32(offset + 24, bx, true);
    dv.setFloat32(offset + 28, by, true);
    dv.setFloat32(offset + 32, bz, true);
    dv.setFloat32(offset + 36, cx, true);
    dv.setFloat32(offset + 40, cy, true);
    dv.setFloat32(offset + 44, cz, true);
    dv.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return { buffer, triangleCount, vertexCount, stride };
}

function writeStlHeader(buffer: ArrayBuffer, triangleCount: number, note: string): void {
  const bytes = new Uint8Array(buffer, 0, 80);
  const text = `Visor MPR 3D Binary STL (${note}) non-diagnostic`;
  for (let i = 0; i < Math.min(80, text.length); i++) {
    bytes[i] = text.charCodeAt(i) & 0x7f;
  }
  const dv = new DataView(buffer);
  dv.setUint32(80, triangleCount >>> 0, true);
}

export function clearSegmentFromMask(mask: SegmentationMask, segmentId: number): void {
  const data = mask.data;
  const target = segmentId & MASK_SEG_BITS;
  for (let i = 0; i < data.length; i++) {
    if ((data[i] & MASK_SEG_BITS) === target) {
      data[i] &= MASK_ERASED_BIT;
    }
  }
  mask.version++;
}

export function clearAllSegmentsFromMask(mask: SegmentationMask): void {
  const data = mask.data;
  for (let i = 0; i < data.length; i++) {
    data[i] &= MASK_ERASED_BIT;
  }
  mask.version++;
}

export function restoreAllSculptCuts(mask: SegmentationMask): void {
  const data = mask.data;
  for (let i = 0; i < data.length; i++) {
    data[i] &= MASK_SEG_BITS;
  }
  mask.erasedCount = 0;
  mask.undoStack.length = 0;
  mask.version++;
}

export function undoLastSculptCut(mask: SegmentationMask): boolean {
  const entry = mask.undoStack.pop();
  if (!entry) return false;
  const data = mask.data;
  const indices = entry.flippedIndices;
  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i];
    const wasErased = (data[idx] & MASK_ERASED_BIT) !== 0;
    data[idx] ^= MASK_ERASED_BIT;
    mask.erasedCount += wasErased ? -1 : 1;
  }
  if (mask.erasedCount < 0) mask.erasedCount = 0;
  mask.version++;
  return true;
}

function pushUndo(mask: SegmentationMask, flipped: number[], label: string): void {
  if (flipped.length === 0) return;
  mask.undoStack.push({
    flippedIndices: new Uint32Array(flipped),
    label
  });
  if (mask.undoStack.length > 8) {
    mask.undoStack.shift();
  }
}

/**
 * Automatically isolates the largest connected patient body component (HU > -320)
 * and marks disconnected scanner table / headrest / blankets as scissor-erased.
 * Fully reversible via undoLastSculptCut().
 */
export function removeScannerTable3D(volume: VolumeData, mask: SegmentationMask): number {
  const { nx, ny, nz, data: maskData } = mask;
  const nxy = nx * ny;
  const total = nxy * nz;

  const mapX = buildCoordMap(nx, volume.nx);
  const mapY = buildCoordMap(ny, volume.ny);
  const mapZ = buildCoordMap(nz, volume.nz);
  const volData = volume.data;
  const vNx = volume.nx;
  const vNxy = volume.nx * volume.ny;

  const solidThreshold = -320;
  const solid = new Uint8Array(total);
  for (let z = 0; z < nz; z++) {
    const vzBase = mapZ[z] * vNxy;
    const mzBase = z * nxy;
    for (let y = 0; y < ny; y++) {
      const vyBase = vzBase + mapY[y] * vNx;
      const myBase = mzBase + y * nx;
      for (let x = 0; x < nx; x++) {
        const idx = myBase + x;
        if ((maskData[idx] & MASK_ERASED_BIT) === 0 && volData[vyBase + mapX[x]] > solidThreshold) {
          solid[idx] = 1;
        }
      }
    }
  }

  const labelMap = new Int32Array(total);
  const queue = new Int32Array(total);
  let nextLabel = 1;
  let bestLabel = 0;
  let bestCount = 0;

  for (let i = 0; i < total; i++) {
    if (solid[i] === 0 || labelMap[i] !== 0) continue;
    const curLabel = nextLabel++;
    let head = 0;
    let tail = 0;
    labelMap[i] = curLabel;
    queue[tail++] = i;

    while (head < tail) {
      const idx = queue[head++];
      const z = (idx / nxy) | 0;
      const rem = idx - z * nxy;
      const y = (rem / nx) | 0;
      const x = rem - y * nx;

      if (x > 0 && solid[idx - 1] && !labelMap[idx - 1]) {
        labelMap[idx - 1] = curLabel;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < nx && solid[idx + 1] && !labelMap[idx + 1]) {
        labelMap[idx + 1] = curLabel;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && solid[idx - nx] && !labelMap[idx - nx]) {
        labelMap[idx - nx] = curLabel;
        queue[tail++] = idx - nx;
      }
      if (y + 1 < ny && solid[idx + nx] && !labelMap[idx + nx]) {
        labelMap[idx + nx] = curLabel;
        queue[tail++] = idx + nx;
      }
      if (z > 0 && solid[idx - nxy] && !labelMap[idx - nxy]) {
        labelMap[idx - nxy] = curLabel;
        queue[tail++] = idx - nxy;
      }
      if (z + 1 < nz && solid[idx + nxy] && !labelMap[idx + nxy]) {
        labelMap[idx + nxy] = curLabel;
        queue[tail++] = idx + nxy;
      }
    }

    if (tail > bestCount) {
      bestCount = tail;
      bestLabel = curLabel;
    }
  }

  if (bestLabel === 0) return 0;

  const flipped: number[] = [];
  for (let i = 0; i < total; i++) {
    if (solid[i] === 1 && labelMap[i] !== bestLabel) {
      maskData[i] |= MASK_ERASED_BIT;
      mask.erasedCount++;
      flipped.push(i);
    }
  }

  if (flipped.length > 0) {
    pushUndo(mask, flipped, 'Quitar mesa / islas');
    mask.version++;
  }
  return flipped.length;
}

/**
 * Projects every active voxel through the exact Viewport3D MVP matrix (supports pan & ortho)
 * and masks voxels inside or outside the rasterized freehand lasso polygon.
 */
export function applyLassoSculpt3D(
  volume: VolumeData,
  mask: SegmentationMask,
  camera: Camera3DState,
  aspect: number,
  lassoNormPoints: Array<{ x: number; y: number }>,
  mode: 'eraseInside' | 'keepInside',
  clipBox: ClipBox
): number {
  if (lassoNormPoints.length < 3) return 0;

  const mapSize = 256;
  const off = document.createElement('canvas');
  off.width = mapSize;
  off.height = mapSize;
  const ctx = off.getContext('2d');
  if (!ctx) return 0;

  ctx.clearRect(0, 0, mapSize, mapSize);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(lassoNormPoints[0].x * mapSize, lassoNormPoints[0].y * mapSize);
  for (let i = 1; i < lassoNormPoints.length; i++) {
    ctx.lineTo(lassoNormPoints[i].x * mapSize, lassoNormPoints[i].y * mapSize);
  }
  ctx.closePath();
  ctx.fill();

  const rgba = ctx.getImageData(0, 0, mapSize, mapSize).data;
  const polyBits = new Uint8Array(mapSize * mapSize);
  for (let i = 0; i < polyBits.length; i++) {
    polyBits[i] = rgba[i * 4 + 3] > 127 ? 1 : 0;
  }

  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const panX = camera.panX ?? 0;
  const panY = camera.panY ?? 0;
  const isOrtho = Boolean(camera.ortho);

  const m0 = cy, m1 = 0, m2 = -sy;
  const m4 = sy * sp, m5 = cp, m6 = cy * sp;
  const m8 = sy * cp, m9 = -sp, m10 = cy * cp;

  const fovy = 0.68;
  const safeAspect = Math.max(0.05, aspect);
  const f = 1 / Math.tan(fovy / 2);
  const orthoHalfH = camera.dist * Math.tan(fovy / 2);
  const p0 = isOrtho ? 1 / (orthoHalfH * safeAspect) : f / safeAspect;
  const p5 = isOrtho ? 1 / orthoHalfH : f;

  const cX0 = p0 * m0, cX1 = p0 * m4, cX2 = p0 * m8;
  const cY0 = p5 * m1, cY1 = p5 * m5, cY2 = p5 * m9;
  const cW0 = isOrtho ? 0 : -m2;
  const cW1 = isOrtho ? 0 : -m6;
  const cW2 = isOrtho ? 0 : -m10;
  const cWBase = isOrtho ? 1 : camera.dist;

  const physX = volume.nx * volume.spx;
  const physY = volume.nz * volume.spz;
  const physZ = volume.ny * volume.spy;
  const maxPhys = Math.max(physX, physY, physZ, 1);
  const hx = 0.5 * (physX / maxPhys);
  const hy = 0.5 * (physY / maxPhys);
  const hz = 0.5 * (physZ / maxPhys);

  const { nx, ny, nz, data: maskData } = mask;
  const nxy = nx * ny;
  const dwx = (2 * hx) / nx;
  const dClipX = cX0 * dwx;
  const dClipY = cY0 * dwx;
  const dClipW = cW0 * dwx;

  const xStart = Math.max(0, Math.floor(clipBox.xMin * nx));
  const xEnd = Math.min(nx, Math.ceil(clipBox.xMax * nx));
  const yStart = Math.max(0, Math.floor(clipBox.yMin * ny));
  const yEnd = Math.min(ny, Math.ceil(clipBox.yMax * ny));
  const zStart = Math.max(0, Math.floor(clipBox.zMin * nz));
  const zEnd = Math.min(nz, Math.ceil(clipBox.zMax * nz));

  const halfMap = mapSize * 0.5;
  const flipped: number[] = [];
  const eraseInside = mode === 'eraseInside';

  for (let z = zStart; z < zEnd; z++) {
    const wy = -hy + ((z + 0.5) / nz) * (2 * hy);
    const zBase = z * nxy;
    const zCX = cX1 * wy + p0 * panX;
    const zCY = cY1 * wy + p5 * panY;
    const zCW = cWBase + cW1 * wy;

    for (let y = yStart; y < yEnd; y++) {
      const wz = hz - ((y + 0.5) / ny) * (2 * hz);
      const yBase = zBase + y * nx;
      const wx0 = -hx + ((xStart + 0.5) / nx) * (2 * hx);
      let clipX = cX0 * wx0 + zCX + cX2 * wz;
      let clipY = cY0 * wx0 + zCY + cY2 * wz;
      let clipW = cW0 * wx0 + zCW + cW2 * wz;

      for (let x = xStart; x < xEnd; x++) {
        const idx = yBase + x;
        if ((maskData[idx] & MASK_ERASED_BIT) === 0 && clipW > 0.05) {
          const invW = 1 / clipW;
          const sx = (clipX * invW * halfMap + halfMap) | 0;
          const sy = (halfMap - clipY * invW * halfMap) | 0;
          const inside =
            sx >= 0 && sx < mapSize && sy >= 0 && sy < mapSize && polyBits[sy * mapSize + sx] === 1;
          if (eraseInside ? inside : !inside) {
            maskData[idx] |= MASK_ERASED_BIT;
            mask.erasedCount++;
            flipped.push(idx);
          }
        }
        clipX += dClipX;
        clipY += dClipY;
        clipW += dClipW;
      }
    }
  }

  if (flipped.length > 0) {
    pushUndo(mask, flipped, eraseInside ? 'Cortar dentro' : 'Mantener dentro');
    mask.version++;
  }
  return flipped.length;
}

/**
 * Builds a 256x1 RGBA8 texture LUT consumed by the WebGL2 3D raymarcher.
 */
export function buildSegmentLutData(
  segments: SegmentItem[],
  showBaseVolume: boolean,
  isolatedSegId: number | null
): Uint8Array {
  const lut = new Uint8Array(256 * 4);
  const baseVis = isolatedSegId === null && showBaseVolume;
  lut[3] = baseVis ? 255 : 0;

  for (const seg of segments) {
    const id = seg.id & MASK_SEG_BITS;
    if (id < 1 || id > MAX_SEGMENTS) continue;
    const isVis = isolatedSegId !== null ? seg.id === isolatedSegId : seg.visible;
    const [r, g, b] = hexToRgb(seg.color);
    const o = id * 4;
    lut[o] = r;
    lut[o + 1] = g;
    lut[o + 2] = b;
    lut[o + 3] = isVis ? Math.max(28, Math.round(seg.opacity * 255)) : 0;
  }
  return lut;
}
