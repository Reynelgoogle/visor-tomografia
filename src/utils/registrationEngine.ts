import type {
  LandmarkPair3D,
  Plane2D,
  RegistrationTransform3D,
  VolumeData
} from '../types/dicom';

const REG_STORAGE_PREFIX = 'visor_tomo_reg3d_v1_';

export function createIdentityTransform(): RegistrationTransform3D {
  return {
    txMm: 0,
    tyMm: 0,
    tzMm: 0,
    rxDeg: 0,
    ryDeg: 0,
    rzDeg: 0,
    scale: 1,
    mode: 'identity',
    updatedAt: new Date().toISOString()
  };
}

function pairStorageKey(fixedUid: string, movingUid: string): string {
  const clean = `${fixedUid}__${movingUid}`.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return REG_STORAGE_PREFIX + clean;
}

export function loadSavedRegistration(
  fixedUid: string,
  movingUid: string
): RegistrationTransform3D | null {
  try {
    if (!fixedUid || !movingUid) return null;
    const raw = globalThis.localStorage?.getItem(pairStorageKey(fixedUid, movingUid));
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<RegistrationTransform3D>;
    if (typeof p.txMm !== 'number' || typeof p.tyMm !== 'number' || typeof p.tzMm !== 'number') {
      return null;
    }
    return {
      txMm: p.txMm,
      tyMm: p.tyMm,
      tzMm: p.tzMm,
      rxDeg: typeof p.rxDeg === 'number' ? p.rxDeg : 0,
      ryDeg: typeof p.ryDeg === 'number' ? p.ryDeg : 0,
      rzDeg: typeof p.rzDeg === 'number' ? p.rzDeg : 0,
      scale: typeof p.scale === 'number' && p.scale > 0.2 && p.scale < 5 ? p.scale : 1,
      mode: p.mode ?? 'manual',
      updatedAt: p.updatedAt ?? new Date().toISOString(),
      metrics: p.metrics
    };
  } catch {
    return null;
  }
}

export function saveRegistrationTransform(
  fixedUid: string,
  movingUid: string,
  transform: RegistrationTransform3D
): void {
  try {
    if (!fixedUid || !movingUid) return;
    globalThis.localStorage?.setItem(pairStorageKey(fixedUid, movingUid), JSON.stringify(transform));
  } catch {
    // ignore
  }
}

/* ======================== Rotation Matrix (ZYX Euler, degrees) ======================== */

export function buildRotationMatrix3(
  rxDeg: number,
  ryDeg: number,
  rzDeg: number
): [number, number, number, number, number, number, number, number, number] {
  const rad = Math.PI / 180;
  const cx = Math.cos(rxDeg * rad);
  const sx = Math.sin(rxDeg * rad);
  const cy = Math.cos(ryDeg * rad);
  const sy = Math.sin(ryDeg * rad);
  const cz = Math.cos(rzDeg * rad);
  const sz = Math.sin(rzDeg * rad);
  return [
    cz * cy,
    cz * sy * sx - sz * cx,
    cz * sy * cx + sz * sx,
    sz * cy,
    sz * sy * sx + cz * cx,
    sz * sy * cx - cz * sx,
    -sy,
    cy * sx,
    cy * cx
  ];
}

function volumeCenterMm(v: VolumeData): [number, number, number] {
  return [((v.nx - 1) * v.spx) / 2, ((v.ny - 1) * v.spy) / 2, ((v.nz - 1) * v.spz) / 2];
}

/** Trilinear HU sample from a volume in fractional voxel coordinates; returns NaN if outside. */
export function sampleVolumeTrilinear(v: VolumeData, x: number, y: number, z: number): number {
  if (x < 0 || y < 0 || z < 0 || x > v.nx - 1 || y > v.ny - 1 || z > v.nz - 1) return Number.NaN;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const x1 = Math.min(v.nx - 1, x0 + 1);
  const y1 = Math.min(v.ny - 1, y0 + 1);
  const z1 = Math.min(v.nz - 1, z0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const slice = v.nx * v.ny;
  const d = v.data;

  const c000 = d[z0 * slice + y0 * v.nx + x0];
  const c100 = d[z0 * slice + y0 * v.nx + x1];
  const c010 = d[z0 * slice + y1 * v.nx + x0];
  const c110 = d[z0 * slice + y1 * v.nx + x1];
  const c001 = d[z1 * slice + y0 * v.nx + x0];
  const c101 = d[z1 * slice + y0 * v.nx + x1];
  const c011 = d[z1 * slice + y1 * v.nx + x0];
  const c111 = d[z1 * slice + y1 * v.nx + x1];

  const c00 = c000 + (c100 - c000) * fx;
  const c10 = c010 + (c110 - c010) * fx;
  const c01 = c001 + (c101 - c001) * fx;
  const c11 = c011 + (c111 - c011) * fx;
  const c0 = c00 + (c10 - c00) * fy;
  const c1 = c01 + (c11 - c01) * fy;
  return c0 + (c1 - c0) * fz;
}

/** Maps a physical point centered in `fixed` into moving voxel coords using `t`. */
function mapFixedVoxelToMovingVoxel(
  fixed: VolumeData,
  moving: VolumeData,
  fx: number,
  fy: number,
  fz: number,
  t: RegistrationTransform3D,
  R: [number, number, number, number, number, number, number, number, number],
  fc: [number, number, number],
  mc: [number, number, number]
): [number, number, number] {
  const px = fx * fixed.spx - fc[0];
  const py = fy * fixed.spy - fc[1];
  const pz = fz * fixed.spz - fc[2];
  const invScale = 1 / Math.max(0.2, t.scale || 1);
  const mxMm = (R[0] * px + R[1] * py + R[2] * pz) * invScale + t.txMm + mc[0];
  const myMm = (R[3] * px + R[4] * py + R[5] * pz) * invScale + t.tyMm + mc[1];
  const mzMm = (R[6] * px + R[7] * py + R[8] * pz) * invScale + t.tzMm + mc[2];
  return [mxMm / moving.spx, myMm / moving.spy, mzMm / moving.spz];
}

/**
 * Evaluates registration quality (Normalized Cross-Correlation, MAE, overlap %)
 * over a uniform subsampled 3D grid.
 */
export function evaluateRegistrationMetrics(
  fixed: VolumeData,
  moving: VolumeData,
  t: RegistrationTransform3D,
  gridTarget = 18
): { ncc: number; mae: number; overlapPct: number; samples: number } {
  const R = buildRotationMatrix3(t.rxDeg, t.ryDeg, t.rzDeg);
  const fc = volumeCenterMm(fixed);
  const mc = volumeCenterMm(moving);
  const sx = Math.max(1, Math.floor(fixed.nx / gridTarget));
  const sy = Math.max(1, Math.floor(fixed.ny / gridTarget));
  const sz = Math.max(1, Math.floor(fixed.nz / Math.min(gridTarget, fixed.nz)));

  let totalGrid = 0;
  let count = 0;
  let sumF = 0;
  let sumM = 0;
  let sumFF = 0;
  let sumMM = 0;
  let sumFM = 0;
  let sumAbs = 0;
  const fSlice = fixed.nx * fixed.ny;

  for (let z = 0; z < fixed.nz; z += sz) {
    for (let y = 0; y < fixed.ny; y += sy) {
      for (let x = 0; x < fixed.nx; x += sx) {
        totalGrid++;
        const [mx, my, mz] = mapFixedVoxelToMovingVoxel(fixed, moving, x, y, z, t, R, fc, mc);
        const mv = sampleVolumeTrilinear(moving, mx, my, mz);
        if (!Number.isFinite(mv)) continue;
        const fv = fixed.data[z * fSlice + y * fixed.nx + x];
        count++;
        sumF += fv;
        sumM += mv;
        sumFF += fv * fv;
        sumMM += mv * mv;
        sumFM += fv * mv;
        sumAbs += Math.abs(fv - mv);
      }
    }
  }

  if (count < 8) {
    return { ncc: 0, mae: Number.POSITIVE_INFINITY, overlapPct: 0, samples: count };
  }
  const meanF = sumF / count;
  const meanM = sumM / count;
  const varF = Math.max(0, sumFF / count - meanF * meanF);
  const varM = Math.max(0, sumMM / count - meanM * meanM);
  const denom = Math.sqrt(varF * varM);
  const cov = sumFM / count - meanF * meanM;
  const ncc = denom > 1e-6 ? Math.max(-1, Math.min(1, cov / denom)) : 0;
  const mae = sumAbs / count;
  const overlapPct = totalGrid > 0 ? Math.round((count / totalGrid) * 1000) / 10 : 0;
  return {
    ncc: Math.round(ncc * 1000) / 1000,
    mae: Math.round(mae * 10) / 10,
    overlapPct,
    samples: count
  };
}

/**
 * Computes initial translation from DICOM IPP physical origin delta if both volumes share geometry.
 */
export function initializeTransformFromLps(
  fixed: VolumeData,
  moving: VolumeData
): RegistrationTransform3D {
  const base = createIdentityTransform();
  if (!fixed.geometry || !moving.geometry) return base;
  const fc = volumeCenterMm(fixed);
  const mc = volumeCenterMm(moving);
  const fOrigin = [
    fixed.geometry.ipp0[0] + fc[0],
    fixed.geometry.ipp0[1] + fc[1],
    fixed.geometry.ipp0[2] + fc[2]
  ];
  const mOrigin = [
    moving.geometry.ipp0[0] + mc[0],
    moving.geometry.ipp0[1] + mc[1],
    moving.geometry.ipp0[2] + mc[2]
  ];
  const next: RegistrationTransform3D = {
    ...base,
    txMm: Math.round((fOrigin[0] - mOrigin[0]) * 10) / 10,
    tyMm: Math.round((fOrigin[1] - mOrigin[1]) * 10) / 10,
    tzMm: Math.round((fOrigin[2] - mOrigin[2]) * 10) / 10,
    mode: 'auto-lps',
    updatedAt: new Date().toISOString()
  };
  const m = evaluateRegistrationMetrics(fixed, moving, next, 16);
  next.metrics = { ncc: m.ncc, mae: m.mae, overlapPct: m.overlapPct, iterations: 1, elapsedMs: 0 };
  return next;
}

/**
 * Multi-resolution rigid 3D intensity registration maximizing Normalized Cross-Correlation (NCC)
 * via coarse-to-fine coordinate search over (tx, ty, tz, rx, ry, rz). Cancellable via AbortSignal.
 */
export async function runAutoRigidRegistration(
  fixed: VolumeData,
  moving: VolumeData,
  options?: {
    initial?: RegistrationTransform3D;
    optimizeRotation?: boolean;
    onProgress?: (pct: number, ncc: number) => void;
    signal?: AbortSignal;
  }
): Promise<RegistrationTransform3D> {
  const t0 = performance.now();
  const optimizeRotation = options?.optimizeRotation ?? true;
  let best: RegistrationTransform3D = options?.initial
    ? { ...options.initial, scale: 1 }
    : createIdentityTransform();

  // Compare identity vs LPS init and pick stronger overlap/NCC
  if (!options?.initial && fixed.geometry && moving.geometry) {
    const lps = initializeTransformFromLps(fixed, moving);
    const idM = evaluateRegistrationMetrics(fixed, moving, best, 14);
    const lpsM = evaluateRegistrationMetrics(fixed, moving, lps, 14);
    if (lpsM.overlapPct >= 30 && lpsM.ncc > idM.ncc) {
      best = lps;
    }
  }

  let bestScore = evaluateRegistrationMetrics(fixed, moving, best, 12).ncc;
  let iterations = 0;

  const stages: Array<{ grid: number; tStep: number; rStep: number }> = [
    { grid: 10, tStep: 12, rStep: 6 },
    { grid: 12, tStep: 4, rStep: 2 },
    { grid: 16, tStep: 1.5, rStep: 0.75 },
    { grid: 18, tStep: 0.5, rStep: 0.25 }
  ];

  const paramKeys: Array<keyof Pick<RegistrationTransform3D, 'txMm' | 'tyMm' | 'tzMm' | 'rxDeg' | 'ryDeg' | 'rzDeg'>> =
    optimizeRotation
      ? ['txMm', 'tyMm', 'tzMm', 'rzDeg', 'rxDeg', 'ryDeg']
      : ['txMm', 'tyMm', 'tzMm'];

  for (let sIdx = 0; sIdx < stages.length; sIdx++) {
    const stage = stages[sIdx];
    bestScore = evaluateRegistrationMetrics(fixed, moving, best, stage.grid).ncc;
    let improved = true;
    let pass = 0;
    while (improved && pass < 4) {
      if (options?.signal?.aborted) {
        throw new Error('Registro rígido cancelado por el usuario.');
      }
      improved = false;
      pass++;
      for (const k of paramKeys) {
        const step = k.endsWith('Mm') ? stage.tStep : stage.rStep;
        for (const dir of [-1, 1]) {
          const cand: RegistrationTransform3D = { ...best, [k]: best[k] + dir * step };
          iterations++;
          const m = evaluateRegistrationMetrics(fixed, moving, cand, stage.grid);
          if (m.overlapPct >= 20 && m.ncc > bestScore + 1e-4) {
            best = cand;
            bestScore = m.ncc;
            improved = true;
          }
        }
      }
    }
    options?.onProgress?.(Math.round(((sIdx + 1) / stages.length) * 100), bestScore);
    await new Promise((r) => setTimeout(r, 0));
  }

  const finalMetrics = evaluateRegistrationMetrics(fixed, moving, best, 20);
  const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
  const r2 = (n: number) => Math.round(n * 100) / 100;

  return {
    txMm: r2(best.txMm),
    tyMm: r2(best.tyMm),
    tzMm: r2(best.tzMm),
    rxDeg: r2(best.rxDeg),
    ryDeg: r2(best.ryDeg),
    rzDeg: r2(best.rzDeg),
    scale: 1,
    mode: 'auto-intensity',
    updatedAt: new Date().toISOString(),
    metrics: {
      ncc: finalMetrics.ncc,
      mae: finalMetrics.mae,
      overlapPct: finalMetrics.overlapPct,
      iterations,
      elapsedMs
    }
  };
}

/**
 * Computes rigid translation (+ optional in-plane yaw angle) from >= 1 paired anatomical landmarks
 * in physical mm space. With >= 3 points, minimizes RMS landmark residual.
 */
export function computeRigidFromLandmarks(
  fixed: VolumeData,
  moving: VolumeData,
  pairs: LandmarkPair3D[]
): RegistrationTransform3D {
  if (pairs.length === 0) return createIdentityTransform();
  const fc = volumeCenterMm(fixed);
  const mc = volumeCenterMm(moving);

  const fp = pairs.map((p) => [
    p.fixedVoxel.x * fixed.spx - fc[0],
    p.fixedVoxel.y * fixed.spy - fc[1],
    p.fixedVoxel.z * fixed.spz - fc[2]
  ]);
  const mp = pairs.map((p) => [
    p.movingVoxel.x * moving.spx - mc[0],
    p.movingVoxel.y * moving.spy - mc[1],
    p.movingVoxel.z * moving.spz - mc[2]
  ]);

  let fmx = 0,
    fmy = 0,
    fmz = 0,
    mmx = 0,
    mmy = 0,
    mmz = 0;
  for (let i = 0; i < pairs.length; i++) {
    fmx += fp[i][0];
    fmy += fp[i][1];
    fmz += fp[i][2];
    mmx += mp[i][0];
    mmy += mp[i][1];
    mmz += mp[i][2];
  }
  const n = pairs.length;
  fmx /= n;
  fmy /= n;
  fmz /= n;
  mmx /= n;
  mmy /= n;
  mmz /= n;

  // Estimate dominant axial rotation (rz) when >= 2 non-coincident points exist
  let rzDeg = 0;
  if (n >= 2) {
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const fx = fp[i][0] - fmx;
      const fy = fp[i][1] - fmy;
      const mx = mp[i][0] - mmx;
      const my = mp[i][1] - mmy;
      num += fx * my - fy * mx;
      den += fx * mx + fy * my;
    }
    if (Math.hypot(num, den) > 1e-4) {
      rzDeg = (Math.atan2(num, den) * 180) / Math.PI;
    }
  }

  const R = buildRotationMatrix3(0, 0, rzDeg);
  const rfx = R[0] * fmx + R[1] * fmy + R[2] * fmz;
  const rfy = R[3] * fmx + R[4] * fmy + R[5] * fmz;
  const rfz = R[6] * fmx + R[7] * fmy + R[8] * fmz;

  const t: RegistrationTransform3D = {
    txMm: Math.round((mmx - rfx) * 100) / 100,
    tyMm: Math.round((mmy - rfy) * 100) / 100,
    tzMm: Math.round((mmz - rfz) * 100) / 100,
    rxDeg: 0,
    ryDeg: 0,
    rzDeg: Math.round(rzDeg * 100) / 100,
    scale: 1,
    mode: 'auto-landmarks',
    updatedAt: new Date().toISOString()
  };
  const metrics = evaluateRegistrationMetrics(fixed, moving, t, 16);
  t.metrics = { ...metrics, iterations: n, elapsedMs: 0 };
  return t;
}

/**
 * Resamples the `moving` volume directly onto the requested orthogonal slice of `fixed`
 * using the active 3D rigid transform. Out-of-bounds pixels receive `NaN`.
 */
export function sampleRegisteredSliceHU(
  fixed: VolumeData,
  moving: VolumeData,
  plane: Plane2D,
  sliceIndex: number,
  t: RegistrationTransform3D,
  outBuf?: Float32Array
): { data: Float32Array; w: number; h: number } {
  const w = plane === 'sagital' ? fixed.ny : fixed.nx;
  const h = plane === 'axial' ? fixed.ny : fixed.nz;
  const out = outBuf && outBuf.length === w * h ? outBuf : new Float32Array(w * h);
  const R = buildRotationMatrix3(t.rxDeg, t.ryDeg, t.rzDeg);
  const fc = volumeCenterMm(fixed);
  const mc = volumeCenterMm(moving);

  for (let v = 0; v < h; v++) {
    const row = v * w;
    for (let u = 0; u < w; u++) {
      let fx = 0;
      let fy = 0;
      let fz = 0;
      if (plane === 'axial') {
        fx = u;
        fy = v;
        fz = sliceIndex;
      } else if (plane === 'coronal') {
        fx = u;
        fy = sliceIndex;
        fz = fixed.nz - 1 - v;
      } else {
        fx = sliceIndex;
        fy = u;
        fz = fixed.nz - 1 - v;
      }
      const [mx, my, mz] = mapFixedVoxelToMovingVoxel(fixed, moving, fx, fy, fz, t, R, fc, mc);
      out[row + u] = sampleVolumeTrilinear(moving, mx, my, mz);
    }
  }
  return { data: out, w, h };
}
