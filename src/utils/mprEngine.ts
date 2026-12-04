import type {
  InterpolationMode,
  MprProjectionMode,
  Plane2D,
  RoiHistogram,
  RoiMeasurement,
  RoiShape,
  VolumeData
} from '../types/dicom';

export interface PlaneDims {
  w: number;
  h: number;
  axis: 'x' | 'y' | 'z';
  maxSlice: number;
  su: number;
  sv: number;
  sliceSpacing: number;
}

export function getPlaneDims(vol: VolumeData, plane: Plane2D): PlaneDims {
  if (plane === 'axial') {
    return {
      w: vol.nx,
      h: vol.ny,
      axis: 'z',
      maxSlice: Math.max(0, vol.nz - 1),
      su: vol.spx,
      sv: vol.spy,
      sliceSpacing: vol.spz
    };
  }
  if (plane === 'coronal') {
    return {
      w: vol.nx,
      h: vol.nz,
      axis: 'y',
      maxSlice: Math.max(0, vol.ny - 1),
      su: vol.spx,
      sv: vol.spz,
      sliceSpacing: vol.spy
    };
  }
  return {
    w: vol.ny,
    h: vol.nz,
    axis: 'x',
    maxSlice: Math.max(0, vol.nx - 1),
    su: vol.spy,
    sv: vol.spz,
    sliceSpacing: vol.spx
  };
}

/**
 * Converts a slice index (0..nz-1) to physical offset (mm) from slice 0 along the normal,
 * honoring irregular slicePositions[] when present.
 */
export function sliceIndexToMm(vol: VolumeData, zIdx: number): number {
  const sp = vol.geometry?.slicePositions;
  if (sp && sp.length === vol.nz && vol.nz > 1) {
    const base = sp[0];
    const clamped = Math.max(0, Math.min(vol.nz - 1, zIdx));
    const lo = Math.floor(clamped);
    const hi = Math.min(vol.nz - 1, lo + 1);
    const f = clamped - lo;
    return sp[lo] + (sp[hi] - sp[lo]) * f - base;
  }
  return zIdx * vol.spz;
}

/**
 * Converts a physical offset (mm) from slice 0 along the normal back to a fractional
 * slice index (0..nz-1), using binary search on irregular slicePositions[].
 */
export function sliceMmToIndex(vol: VolumeData, zMm: number): number {
  const sp = vol.geometry?.slicePositions;
  if (sp && sp.length === vol.nz && vol.nz > 1 && vol.geometry?.irregularSpacing) {
    const base = sp[0];
    const target = base + zMm;
    const asc = sp[vol.nz - 1] >= sp[0];
    if (asc) {
      if (target <= sp[0]) return 0;
      if (target >= sp[vol.nz - 1]) return vol.nz - 1;
      let lo = 0;
      let hi = vol.nz - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (sp[mid] <= target) lo = mid;
        else hi = mid;
      }
      const gap = sp[hi] - sp[lo];
      return gap > 1e-6 ? lo + (target - sp[lo]) / gap : lo;
    } else {
      if (target >= sp[0]) return 0;
      if (target <= sp[vol.nz - 1]) return vol.nz - 1;
      let lo = 0;
      let hi = vol.nz - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (sp[mid] >= target) lo = mid;
        else hi = mid;
      }
      const gap = sp[lo] - sp[hi];
      return gap > 1e-6 ? lo + (sp[lo] - target) / gap : lo;
    }
  }
  return zMm / Math.max(1e-6, vol.spz);
}

export function sampleVoxel(vol: VolumeData, x: number, y: number, z: number): number {
  const cx = x < 0 ? 0 : x >= vol.nx ? vol.nx - 1 : x | 0;
  const cy = y < 0 ? 0 : y >= vol.ny ? vol.ny - 1 : y | 0;
  const cz = z < 0 ? 0 : z >= vol.nz ? vol.nz - 1 : z | 0;
  return vol.data[(cz * vol.ny + cy) * vol.nx + cx];
}

export function sampleNearest(vol: VolumeData, x: number, y: number, z: number): number {
  if (x < -0.5 || x > vol.nx - 0.5 || y < -0.5 || y > vol.ny - 0.5 || z < -0.5 || z > vol.nz - 0.5) {
    return vol.meta.modality === 'CT' ? -1000 : vol.huMin;
  }
  return sampleVoxel(vol, Math.round(x), Math.round(y), Math.round(z));
}

export function sampleTrilinear(vol: VolumeData, x: number, y: number, z: number): number {
  if (x < 0 || x > vol.nx - 1 || y < 0 || y > vol.ny - 1 || z < 0 || z > vol.nz - 1) {
    return vol.meta.modality === 'CT' ? -1000 : vol.huMin;
  }
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const x1 = Math.min(vol.nx - 1, x0 + 1);
  const y1 = Math.min(vol.ny - 1, y0 + 1);
  const z1 = Math.min(vol.nz - 1, z0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const nx = vol.nx;
  const nxy = nx * vol.ny;
  const d = vol.data;

  const c000 = d[z0 * nxy + y0 * nx + x0];
  const c100 = d[z0 * nxy + y0 * nx + x1];
  const c010 = d[z0 * nxy + y1 * nx + x0];
  const c110 = d[z0 * nxy + y1 * nx + x1];
  const c001 = d[z1 * nxy + y0 * nx + x0];
  const c101 = d[z1 * nxy + y0 * nx + x1];
  const c011 = d[z1 * nxy + y1 * nx + x0];
  const c111 = d[z1 * nxy + y1 * nx + x1];

  const c00 = c000 + (c100 - c000) * fx;
  const c10 = c010 + (c110 - c010) * fx;
  const c01 = c001 + (c101 - c001) * fx;
  const c11 = c011 + (c111 - c011) * fx;
  const c0 = c00 + (c10 - c00) * fy;
  const c1 = c01 + (c11 - c01) * fy;
  return c0 + (c1 - c0) * fz;
}

export function getPlaneCrossUV(
  vol: VolumeData,
  plane: Plane2D,
  pos: { x: number; y: number; z: number }
): { u: number; v: number } {
  if (plane === 'axial') return { u: pos.x, v: pos.y };
  if (plane === 'coronal') return { u: pos.x, v: vol.nz - 1 - pos.z };
  return { u: pos.y, v: vol.nz - 1 - pos.z };
}

export function uvToVoxel(
  vol: VolumeData,
  plane: Plane2D,
  u: number,
  v: number,
  pos: { x: number; y: number; z: number }
): { x: number; y: number; z: number } {
  if (plane === 'axial') {
    return {
      x: Math.max(0, Math.min(vol.nx - 1, Math.round(u))),
      y: Math.max(0, Math.min(vol.ny - 1, Math.round(v))),
      z: pos.z
    };
  }
  if (plane === 'coronal') {
    return {
      x: Math.max(0, Math.min(vol.nx - 1, Math.round(u))),
      y: pos.y,
      z: Math.max(0, Math.min(vol.nz - 1, Math.round(vol.nz - 1 - v)))
    };
  }
  return {
    x: pos.x,
    y: Math.max(0, Math.min(vol.ny - 1, Math.round(u))),
    z: Math.max(0, Math.min(vol.nz - 1, Math.round(vol.nz - 1 - v)))
  };
}

/**
 * Computes orthonormal (basisU, basisV, basisN) in volume physical mm space for a plane
 * rotated by two independent oblique angles (primary yaw/roll `obliqueDeg` and secondary
 * pitch/tilt `obliqueTiltDeg`).
 */
function buildPlaneBasis(
  plane: Plane2D,
  obliqueDeg: number,
  obliqueTiltDeg: number
): {
  u: [number, number, number];
  v: [number, number, number];
  n: [number, number, number];
} {
  let ux: number, uy: number, uz: number;
  let vx: number, vy: number, vz: number;
  let nx: number, ny: number, nz: number;

  if (plane === 'axial') {
    ux = 1; uy = 0; uz = 0;
    vx = 0; vy = 1; vz = 0;
    nx = 0; ny = 0; nz = 1;
  } else if (plane === 'coronal') {
    ux = 1; uy = 0; uz = 0;
    vx = 0; vy = 0; vz = -1;
    nx = 0; ny = 1; nz = 0;
  } else {
    ux = 0; uy = 1; uz = 0;
    vx = 0; vy = 0; vz = -1;
    nx = 1; ny = 0; nz = 0;
  }

  // Primary rotation in the (u, n) plane (around v axis)
  const a1 = (obliqueDeg * Math.PI) / 180;
  if (Math.abs(a1) > 1e-4) {
    const c = Math.cos(a1);
    const s = Math.sin(a1);
    const ux1 = ux * c + nx * s;
    const uy1 = uy * c + ny * s;
    const uz1 = uz * c + nz * s;
    const nx1 = -ux * s + nx * c;
    const ny1 = -uy * s + ny * c;
    const nz1 = -uz * s + nz * c;
    ux = ux1; uy = uy1; uz = uz1;
    nx = nx1; ny = ny1; nz = nz1;
  }

  // Secondary tilt in the (v, n) plane (around u axis)
  const a2 = (obliqueTiltDeg * Math.PI) / 180;
  if (Math.abs(a2) > 1e-4) {
    const c = Math.cos(a2);
    const s = Math.sin(a2);
    const vx1 = vx * c + nx * s;
    const vy1 = vy * c + ny * s;
    const vz1 = vz * c + nz * s;
    const nx1 = -vx * s + nx * c;
    const ny1 = -vy * s + ny * c;
    const nz1 = -vz * s + nz * c;
    vx = vx1; vy = vy1; vz = vz1;
    nx = nx1; ny = ny1; nz = nz1;
  }

  return {
    u: [ux, uy, uz],
    v: [vx, vy, vz],
    n: [nx, ny, nz]
  };
}

/**
 * Maps a 2D (u, v) image pixel coordinate back to volume voxel indices,
 * honoring 2-axis oblique rotation and irregular slice spacing.
 */
export function obliqueUVToVoxel(
  vol: VolumeData,
  plane: Plane2D,
  u: number,
  v: number,
  pos: { x: number; y: number; z: number },
  obliqueDeg = 0,
  obliqueTiltDeg = 0
): { x: number; y: number; z: number } {
  const hasOblique = Math.abs(obliqueDeg) > 0.05 || Math.abs(obliqueTiltDeg) > 0.05;
  if (!hasOblique && !vol.geometry?.irregularSpacing) {
    return uvToVoxel(vol, plane, u, v, pos);
  }
  const dims = getPlaneDims(vol, plane);
  const cross = getPlaneCrossUV(vol, plane, pos);
  const duMm = (u - cross.u) * dims.su;
  const dvMm = (v - cross.v) * dims.sv;
  const basis = buildPlaneBasis(plane, obliqueDeg, obliqueTiltDeg);
  const cXmm = pos.x * vol.spx;
  const cYmm = pos.y * vol.spy;
  const cZmm = sliceIndexToMm(vol, pos.z);

  const xMm = cXmm + duMm * basis.u[0] + dvMm * basis.v[0];
  const yMm = cYmm + duMm * basis.u[1] + dvMm * basis.v[1];
  const zMm = cZmm + duMm * basis.u[2] + dvMm * basis.v[2];

  return {
    x: Math.max(0, Math.min(vol.nx - 1, Math.round(xMm / vol.spx))),
    y: Math.max(0, Math.min(vol.ny - 1, Math.round(yMm / vol.spy))),
    z: Math.max(0, Math.min(vol.nz - 1, Math.round(sliceMmToIndex(vol, zMm))))
  };
}

/**
 * Extracts a 2D HU buffer for the given plane, supporting:
 * - Thin slice (with optional 2-axis oblique tilt around active cursor)
 * - Thick-slab MIP, MinIP, AvgIP across slabThicknessMm
 * - Irregular slicePositions[] physical interpolation on coronal/sagittal/oblique
 * - Linear (trilinear) or nearest-neighbor sampling
 */
export function extractMprSliceHU(
  vol: VolumeData,
  plane: Plane2D,
  pos: { x: number; y: number; z: number },
  projMode: MprProjectionMode,
  slabMm: number,
  obliqueDeg: number,
  outBuffer?: Float32Array,
  obliqueTiltDeg = 0,
  interpolation: InterpolationMode = 'linear'
): Float32Array {
  const dims = getPlaneDims(vol, plane);
  const total = dims.w * dims.h;
  const out = outBuffer && outBuffer.length === total ? outBuffer : new Float32Array(total);
  const { nx, ny, nz, data } = vol;
  const nxy = nx * ny;

  const halfSlices =
    projMode === 'thin'
      ? 0
      : Math.max(0, Math.round(slabMm / Math.max(1e-4, dims.sliceSpacing) / 2));

  const hasOblique = Math.abs(obliqueDeg) > 0.05 || Math.abs(obliqueTiltDeg) > 0.05;
  const hasIrregularZ = Boolean(vol.geometry?.irregularSpacing) && nz > 1;

  if (!hasOblique && (!hasIrregularZ || plane === 'axial')) {
    if (plane === 'axial') {
      const zCenter = Math.max(0, Math.min(nz - 1, pos.z));
      const z0 = Math.max(0, zCenter - halfSlices);
      const z1 = Math.min(nz - 1, zCenter + halfSlices);
      if (z0 === z1 || projMode === 'thin') {
        const off = zCenter * nxy;
        out.set(data.subarray(off, off + nxy));
        return out;
      }
      const count = z1 - z0 + 1;
      for (let i = 0; i < nxy; i++) {
        let acc = projMode === 'mip' ? -Infinity : projMode === 'minip' ? Infinity : 0;
        for (let z = z0; z <= z1; z++) {
          const val = data[z * nxy + i];
          if (projMode === 'mip') {
            if (val > acc) acc = val;
          } else if (projMode === 'minip') {
            if (val < acc) acc = val;
          } else {
            acc += val;
          }
        }
        out[i] = projMode === 'avg' ? acc / count : acc;
      }
      return out;
    }

    if (plane === 'coronal') {
      const yCenter = Math.max(0, Math.min(ny - 1, pos.y));
      const y0 = Math.max(0, yCenter - halfSlices);
      const y1 = Math.min(ny - 1, yCenter + halfSlices);
      const count = y1 - y0 + 1;
      for (let v = 0; v < nz; v++) {
        const z = nz - 1 - v;
        const zBase = z * nxy;
        const rowOff = v * nx;
        for (let u = 0; u < nx; u++) {
          if (count === 1 || projMode === 'thin') {
            out[rowOff + u] = data[zBase + yCenter * nx + u];
          } else {
            let acc = projMode === 'mip' ? -Infinity : projMode === 'minip' ? Infinity : 0;
            for (let y = y0; y <= y1; y++) {
              const val = data[zBase + y * nx + u];
              if (projMode === 'mip') {
                if (val > acc) acc = val;
              } else if (projMode === 'minip') {
                if (val < acc) acc = val;
              } else {
                acc += val;
              }
            }
            out[rowOff + u] = projMode === 'avg' ? acc / count : acc;
          }
        }
      }
      return out;
    }

    // Sagittal
    const xCenter = Math.max(0, Math.min(nx - 1, pos.x));
    const x0 = Math.max(0, xCenter - halfSlices);
    const x1 = Math.min(nx - 1, xCenter + halfSlices);
    const count = x1 - x0 + 1;
    for (let v = 0; v < nz; v++) {
      const z = nz - 1 - v;
      const zBase = z * nxy;
      const rowOff = v * ny;
      for (let u = 0; u < ny; u++) {
        const yBase = zBase + u * nx;
        if (count === 1 || projMode === 'thin') {
          out[rowOff + u] = data[yBase + xCenter];
        } else {
          let acc = projMode === 'mip' ? -Infinity : projMode === 'minip' ? Infinity : 0;
          for (let x = x0; x <= x1; x++) {
            const val = data[yBase + x];
            if (projMode === 'mip') {
              if (val > acc) acc = val;
            } else if (projMode === 'minip') {
              if (val < acc) acc = val;
            } else {
              acc += val;
            }
          }
          out[rowOff + u] = projMode === 'avg' ? acc / count : acc;
        }
      }
    }
    return out;
  }

  // Fast irregular-spacing orthogonal coronal/sagittal path
  if (!hasOblique && hasIrregularZ) {
    const sp = vol.geometry!.slicePositions;
    const totalSpanMm = Math.abs(sp[nz - 1] - sp[0]);
    const useNearest = interpolation === 'nearest';
    const zMap = new Float32Array(nz);
    for (let v = 0; v < nz; v++) {
      const frac = nz > 1 ? (nz - 1 - v) / (nz - 1) : 0;
      const zMm = (sp[nz - 1] >= sp[0] ? 1 : -1) * frac * totalSpanMm;
      zMap[v] = sliceMmToIndex(vol, zMm);
    }

    if (plane === 'coronal') {
      const yCenter = Math.max(0, Math.min(ny - 1, pos.y));
      const y0 = Math.max(0, yCenter - halfSlices);
      const y1 = Math.min(ny - 1, yCenter + halfSlices);
      const count = y1 - y0 + 1;
      for (let v = 0; v < nz; v++) {
        const zf = zMap[v];
        const zLo = Math.floor(zf);
        const zHi = Math.min(nz - 1, zLo + 1);
        const fz = useNearest ? (zf - zLo >= 0.5 ? 1 : 0) : zf - zLo;
        const base0 = zLo * nxy;
        const base1 = zHi * nxy;
        const rowOff = v * nx;
        for (let u = 0; u < nx; u++) {
          if (count === 1 || projMode === 'thin') {
            const idx = yCenter * nx + u;
            out[rowOff + u] = data[base0 + idx] * (1 - fz) + data[base1 + idx] * fz;
          } else {
            let acc = projMode === 'mip' ? -Infinity : projMode === 'minip' ? Infinity : 0;
            for (let y = y0; y <= y1; y++) {
              const idx = y * nx + u;
              const val = data[base0 + idx] * (1 - fz) + data[base1 + idx] * fz;
              if (projMode === 'mip') { if (val > acc) acc = val; }
              else if (projMode === 'minip') { if (val < acc) acc = val; }
              else acc += val;
            }
            out[rowOff + u] = projMode === 'avg' ? acc / count : acc;
          }
        }
      }
      return out;
    }

    const xCenter = Math.max(0, Math.min(nx - 1, pos.x));
    const x0 = Math.max(0, xCenter - halfSlices);
    const x1 = Math.min(nx - 1, xCenter + halfSlices);
    const count = x1 - x0 + 1;
    for (let v = 0; v < nz; v++) {
      const zf = zMap[v];
      const zLo = Math.floor(zf);
      const zHi = Math.min(nz - 1, zLo + 1);
      const fz = useNearest ? (zf - zLo >= 0.5 ? 1 : 0) : zf - zLo;
      const base0 = zLo * nxy;
      const base1 = zHi * nxy;
      const rowOff = v * ny;
      for (let u = 0; u < ny; u++) {
        const yOff = u * nx;
        if (count === 1 || projMode === 'thin') {
          const idx = yOff + xCenter;
          out[rowOff + u] = data[base0 + idx] * (1 - fz) + data[base1 + idx] * fz;
        } else {
          let acc = projMode === 'mip' ? -Infinity : projMode === 'minip' ? Infinity : 0;
          for (let x = x0; x <= x1; x++) {
            const idx = yOff + x;
            const val = data[base0 + idx] * (1 - fz) + data[base1 + idx] * fz;
            if (projMode === 'mip') { if (val > acc) acc = val; }
            else if (projMode === 'minip') { if (val < acc) acc = val; }
            else acc += val;
          }
          out[rowOff + u] = projMode === 'avg' ? acc / count : acc;
        }
      }
    }
    return out;
  }

  // General 2-axis oblique MPR resampling in physical mm space around the active cursor
  const basis = buildPlaneBasis(plane, obliqueDeg, obliqueTiltDeg);
  const cXmm = pos.x * vol.spx;
  const cYmm = pos.y * vol.spy;
  const cZmm = sliceIndexToMm(vol, pos.z);
  const cross = getPlaneCrossUV(vol, plane, pos);
  const slabSteps = projMode === 'thin' ? 0 : halfSlices;
  const stepCount = slabSteps * 2 + 1;
  const invSpx = 1 / Math.max(1e-6, vol.spx);
  const invSpy = 1 / Math.max(1e-6, vol.spy);
  const invSpz = 1 / Math.max(1e-6, vol.spz);
  const sampler = interpolation === 'nearest' ? sampleNearest : sampleTrilinear;

  const [ux, uy, uz] = basis.u;
  const [vx, vy, vz] = basis.v;
  const [nnx, nny, nnz] = basis.n;

  for (let v = 0; v < dims.h; v++) {
    const dvMm = (v - cross.v) * dims.sv;
    const rowBaseX = cXmm + dvMm * vx;
    const rowBaseY = cYmm + dvMm * vy;
    const rowBaseZ = cZmm + dvMm * vz;
    const rowOff = v * dims.w;

    for (let u = 0; u < dims.w; u++) {
      const duMm = (u - cross.u) * dims.su;
      const pX = rowBaseX + duMm * ux;
      const pY = rowBaseY + duMm * uy;
      const pZ = rowBaseZ + duMm * uz;

      if (slabSteps === 0) {
        const zIdx = hasIrregularZ ? sliceMmToIndex(vol, pZ) : pZ * invSpz;
        out[rowOff + u] = sampler(vol, pX * invSpx, pY * invSpy, zIdx);
        continue;
      }

      let acc = projMode === 'mip' ? -Infinity : projMode === 'minip' ? Infinity : 0;
      for (let s = -slabSteps; s <= slabSteps; s++) {
        const dnMm = s * dims.sliceSpacing;
        const zMm = pZ + dnMm * nnz;
        const zIdx = hasIrregularZ ? sliceMmToIndex(vol, zMm) : zMm * invSpz;
        const val = sampler(vol, (pX + dnMm * nnx) * invSpx, (pY + dnMm * nny) * invSpy, zIdx);
        if (projMode === 'mip') {
          if (val > acc) acc = val;
        } else if (projMode === 'minip') {
          if (val < acc) acc = val;
        } else {
          acc += val;
        }
      }
      out[rowOff + u] = projMode === 'avg' ? acc / stepCount : acc;
    }
  }

  return out;
}

const HISTOGRAM_BINS = 24;

function buildHistogram(values: number[], min: number, max: number): RoiHistogram {
  const bins = new Array<number>(HISTOGRAM_BINS).fill(0);
  if (values.length === 0 || !Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 0, bins };
  }
  const span = max - min;
  if (span <= 1e-6) {
    bins[0] = values.length;
    return { min, max, bins };
  }
  const scale = HISTOGRAM_BINS / span;
  for (let i = 0; i < values.length; i++) {
    let b = Math.floor((values[i] - min) * scale);
    if (b < 0) b = 0;
    else if (b >= HISTOGRAM_BINS) b = HISTOGRAM_BINS - 1;
    bins[b]++;
  }
  return { min, max, bins };
}

function pointInPolygon(u: number, v: number, pts: Array<{ u: number; v: number }>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].u;
    const yi = pts[i].v;
    const xj = pts[j].u;
    const yj = pts[j].v;
    const intersect =
      yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Ramanujan's second approximation for ellipse perimeter (accurate to < 0.0004% across eccentricities).
 */
function ellipsePerimeterMm(a: number, b: number): number {
  if (a <= 0 || b <= 0) return 0;
  const h = Math.pow((a - b) / (a + b), 2);
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(Math.max(0, 4 - 3 * h))));
}

/**
 * Computes polygon ROI stats (Welford mean/SD, physical area, exact edge perimeter, 24-bin histogram).
 */
export function computePolygonRoiStats(
  sliceHU: Float32Array,
  vol: VolumeData,
  plane: Plane2D,
  sliceIdx: number,
  id: number,
  points: Array<{ u: number; v: number }>,
  obliqueDeg?: number,
  obliqueTiltDeg?: number
): RoiMeasurement {
  const dims = getPlaneDims(vol, plane);
  if (points.length < 3) {
    return {
      id,
      view: plane,
      slice: sliceIdx,
      obliqueDeg,
      obliqueTiltDeg,
      shape: 'polygon',
      u1: 0,
      v1: 0,
      u2: 0,
      v2: 0,
      points: points.slice(),
      mean: 0,
      stdDev: 0,
      min: 0,
      max: 0,
      count: 0,
      areaMm: 0,
      perimeterMm: 0,
      histogram: { min: 0, max: 0, bins: new Array<number>(HISTOGRAM_BINS).fill(0) }
    };
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let perimeterMm = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    if (p.u < minU) minU = p.u;
    if (p.u > maxU) maxU = p.u;
    if (p.v < minV) minV = p.v;
    if (p.v > maxV) maxV = p.v;
    perimeterMm += Math.hypot((q.u - p.u) * dims.su, (q.v - p.v) * dims.sv);
  }

  const u1 = Math.max(0, Math.floor(minU));
  const u2 = Math.min(dims.w - 1, Math.ceil(maxU));
  const v1 = Math.max(0, Math.floor(minV));
  const v2 = Math.min(dims.h - 1, Math.ceil(maxV));

  // Welford's numerically stable online algorithm
  let count = 0;
  let mean = 0;
  let m2 = 0;
  let min = Infinity;
  let max = -Infinity;
  const sampled: number[] = [];

  for (let v = v1; v <= v2; v++) {
    for (let u = u1; u <= u2; u++) {
      if (!pointInPolygon(u + 0.5, v + 0.5, points) && !pointInPolygon(u, v, points)) {
        continue;
      }
      const hu = sliceHU[v * dims.w + u];
      count++;
      const delta = hu - mean;
      mean += delta / count;
      const delta2 = hu - mean;
      m2 += delta * delta2;
      if (hu < min) min = hu;
      if (hu > max) max = hu;
      sampled.push(hu);
    }
  }

  const stdDev = count > 0 ? Math.sqrt(Math.max(0, m2 / count)) : 0;
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 0;

  return {
    id,
    view: plane,
    slice: sliceIdx,
    obliqueDeg,
    obliqueTiltDeg,
    shape: 'polygon',
    u1,
    v1,
    u2,
    v2,
    points: points.map((p) => ({ u: p.u, v: p.v })),
    mean,
    stdDev,
    min: safeMin,
    max: safeMax,
    count,
    areaMm: count * dims.su * dims.sv,
    perimeterMm,
    histogram: buildHistogram(sampled, safeMin, safeMax)
  };
}

export function computeRoiStats(
  sliceHU: Float32Array,
  vol: VolumeData,
  plane: Plane2D,
  sliceIdx: number,
  id: number,
  shape: RoiShape,
  u1Raw: number,
  v1Raw: number,
  u2Raw: number,
  v2Raw: number,
  points?: Array<{ u: number; v: number }>,
  obliqueDeg?: number,
  obliqueTiltDeg?: number
): RoiMeasurement {
  if (shape === 'polygon' && points && points.length >= 3) {
    return computePolygonRoiStats(
      sliceHU,
      vol,
      plane,
      sliceIdx,
      id,
      points,
      obliqueDeg,
      obliqueTiltDeg
    );
  }

  const dims = getPlaneDims(vol, plane);
  const u1 = Math.max(0, Math.floor(Math.min(u1Raw, u2Raw)));
  const u2 = Math.min(dims.w - 1, Math.ceil(Math.max(u1Raw, u2Raw)));
  const v1 = Math.max(0, Math.floor(Math.min(v1Raw, v2Raw)));
  const v2 = Math.min(dims.h - 1, Math.ceil(Math.max(v1Raw, v2Raw)));

  const cu = (u1 + u2) / 2;
  const cv = (v1 + v2) / 2;
  const ru = Math.max(0.5, (u2 - u1) / 2);
  const rv = Math.max(0.5, (v2 - v1) / 2);

  const aMm = ru * dims.su;
  const bMm = rv * dims.sv;
  const circleRadiusMm = Math.min(aMm, bMm);

  // Welford's online algorithm for variance stability
  let count = 0;
  let mean = 0;
  let m2 = 0;
  let min = Infinity;
  let max = -Infinity;
  const sampled: number[] = [];

  for (let v = v1; v <= v2; v++) {
    for (let u = u1; u <= u2; u++) {
      if (shape === 'ellipse') {
        const nx = (u - cu) / ru;
        const ny = (v - cv) / rv;
        if (nx * nx + ny * ny > 1) continue;
      } else if (shape === 'circle') {
        const dxMm = (u - cu) * dims.su;
        const dyMm = (v - cv) * dims.sv;
        if (dxMm * dxMm + dyMm * dyMm > circleRadiusMm * circleRadiusMm) continue;
      }
      const hu = sliceHU[v * dims.w + u];
      count++;
      const delta = hu - mean;
      mean += delta / count;
      const delta2 = hu - mean;
      m2 += delta * delta2;
      if (hu < min) min = hu;
      if (hu > max) max = hu;
      sampled.push(hu);
    }
  }

  const stdDev = count > 0 ? Math.sqrt(Math.max(0, m2 / count)) : 0;
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 0;

  let perimeterMm = 0;
  if (shape === 'rect') {
    const wMm = (u2 - u1 + 1) * dims.su;
    const hMm = (v2 - v1 + 1) * dims.sv;
    perimeterMm = 2 * (wMm + hMm);
  } else if (shape === 'circle') {
    perimeterMm = 2 * Math.PI * circleRadiusMm;
  } else {
    perimeterMm = ellipsePerimeterMm(aMm, bMm);
  }

  return {
    id,
    view: plane,
    slice: sliceIdx,
    obliqueDeg,
    obliqueTiltDeg,
    shape,
    u1,
    v1,
    u2,
    v2,
    mean,
    stdDev,
    min: safeMin,
    max: safeMax,
    count,
    areaMm: count * dims.su * dims.sv,
    perimeterMm,
    histogram: buildHistogram(sampled, safeMin, safeMax)
  };
}
