import type {
  ClipBox,
  DicomTagEntry,
  LoadedSeries,
  MprCut3DMode,
  PetSuvParams,
  VoiLutShape,
  VolumeData
} from '../types/dicom';

/* ==================== 1. Non-Linear VOI LUT Mapping (PS3.3 C.11.2) ==================== */

export const VOI_LUT_SHAPE_OPTIONS: Array<{ id: VoiLutShape; label: string; short: string }> = [
  { id: 'linear', label: 'Lineal (estándar DICOM)', short: 'LIN' },
  { id: 'sigmoid', label: 'Sigmoide (contraste suave)', short: 'SIG' },
  { id: 'logarithmic', label: 'Logarítmica (bajas densidades)', short: 'LOG' },
  { id: 'exponential', label: 'Exponencial (altas densidades)', short: 'EXP' }
];

/**
 * Maps a raw voxel value (HU/intensity) through Window/Level using DICOM VOI LUT shapes.
 * Returns normalized intensity in [0, 1].
 */
export function applyVoiLutNormalized(
  val: number,
  ww: number,
  wl: number,
  shape: VoiLutShape = 'linear'
): number {
  const safeW = Math.max(1, ww);
  if (shape === 'sigmoid') {
    // DICOM PS3.3 C.11.2.1.3.1 exact Sigmoid VOI LUT formula
    const z = (-4 * (val - wl)) / safeW;
    if (z > 40) return 0;
    if (z < -40) return 1;
    return 1 / (1 + Math.exp(z));
  }
  const lin = Math.max(0, Math.min(1, (val - (wl - safeW * 0.5)) / safeW));
  if (shape === 'logarithmic') {
    // Boosts low-intensity contrast (soft tissue / lung parenchyma detail)
    return Math.log1p(lin * 9) / Math.log(10);
  }
  if (shape === 'exponential') {
    // Boosts high-intensity contrast (bone / contrast-enhanced vessels)
    return (Math.exp(lin * 2.302585) - 1) / 9;
  }
  return lin;
}

/* ==================== 2. Cobb Angle & RECIST Orthogonal Geometry ==================== */

/**
 * Computes acute Cobb angle (0..90 deg) between two arbitrary reference line segments
 * in physical mm (using plane pixel spacings `spU`, `spV`).
 */
export function computeCobbAngleDeg(
  a1: { u: number; v: number },
  a2: { u: number; v: number },
  b1: { u: number; v: number },
  b2: { u: number; v: number },
  spU: number,
  spV: number
): number {
  const ax = (a2.u - a1.u) * spU;
  const ay = (a2.v - a1.v) * spV;
  const bx = (b2.u - b1.u) * spU;
  const by = (b2.v - b1.v) * spV;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1e-6 || lb < 1e-6) return 0;
  const cos = Math.min(1, Math.abs(ax * bx + ay * by) / (la * lb));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Projects a clicked point `p` orthogonally onto the primary long axis `(l1, l2)`
 * in physical mm space, producing a symmetric perpendicular short axis centered on the projection.
 */
export function computeOrthogonalRecistAxes(
  l1: { u: number; v: number },
  l2: { u: number; v: number },
  p: { u: number; v: number },
  spU: number,
  spV: number
): {
  longMm: number;
  shortMm: number;
  s1: { u: number; v: number };
  s2: { u: number; v: number };
} {
  const dx = (l2.u - l1.u) * spU;
  const dy = (l2.v - l1.v) * spV;
  const longMm = Math.hypot(dx, dy);
  if (longMm < 1e-6) {
    return { longMm: 0, shortMm: 0, s1: { ...l1 }, s2: { ...l1 } };
  }
  const ux = dx / longMm;
  const uy = dy / longMm;
  // Normal vector in physical mm
  const nx = -uy;
  const ny = ux;

  const px = (p.u - l1.u) * spU;
  const py = (p.v - l1.v) * spV;
  const projAlong = Math.max(0, Math.min(longMm, px * ux + py * uy));
  const halfShort = Math.abs(px * nx + py * ny);

  const cx = l1.u * spU + projAlong * ux;
  const cy = l1.v * spV + projAlong * uy;

  return {
    longMm,
    shortMm: halfShort * 2,
    s1: { u: (cx - halfShort * nx) / spU, v: (cy - halfShort * ny) / spV },
    s2: { u: (cx + halfShort * nx) / spU, v: (cy + halfShort * ny) / spV }
  };
}

/* ==================== 3. PET SUVbw Calculator (Decay-Corrected) ==================== */

export function parseDicomTimeToSeconds(raw: string | undefined): number | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/[^0-9.]/g, '');
  if (clean.length < 2) return null;
  const hh = Number.parseInt(clean.slice(0, 2), 10);
  const mm = clean.length >= 4 ? Number.parseInt(clean.slice(2, 4), 10) : 0;
  const ss = clean.length >= 6 ? Number.parseFloat(clean.slice(4)) : 0;
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || !Number.isFinite(ss)) return null;
  return hh * 3600 + mm * 60 + ss;
}

function findTagValue(tags: DicomTagEntry[], groupElem: string): string | undefined {
  const norm = groupElem.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  for (const t of tags) {
    if (t.tag.replace(/[^0-9a-fA-F]/g, '').toUpperCase() === norm) {
      return t.value;
    }
  }
  return undefined;
}

export function extractPetSuvParams(volume: VolumeData): PetSuvParams {
  const tags = volume.tags || [];
  const weightRaw = findTagValue(tags, '00101030');
  const doseRaw = findTagValue(tags, '00181074');
  const halfLifeRaw = findTagValue(tags, '00181075');
  const injTimeRaw = findTagValue(tags, '00181072');
  const acqTimeRaw =
    findTagValue(tags, '00080032') ||
    findTagValue(tags, '00080031') ||
    volume.meta.acquisitionTime ||
    volume.meta.studyTime;
  const units = (findTagValue(tags, '00541001') || 'BQML').trim().toUpperCase();

  const w = weightRaw ? Number.parseFloat(weightRaw) : Number.NaN;
  const d = doseRaw ? Number.parseFloat(doseRaw) : Number.NaN;
  const hl = halfLifeRaw ? Number.parseFloat(halfLifeRaw) : Number.NaN;

  const patientWeightKg = Number.isFinite(w) && w > 0 ? w : null;
  const injectedDoseBq = Number.isFinite(d) && d > 0 ? d : null;
  const halfLifeSec = Number.isFinite(hl) && hl > 0 ? hl : null;
  const injectionTimeSec = parseDicomTimeToSeconds(injTimeRaw);
  const scanTimeSec = parseDicomTimeToSeconds(acqTimeRaw);

  return {
    patientWeightKg,
    injectedDoseBq,
    halfLifeSec,
    injectionTimeSec,
    scanTimeSec,
    units,
    isEstimated: patientWeightKg === null || injectedDoseBq === null || halfLifeSec === null
  };
}

/**
 * Calculates body-weight Standardized Uptake Value (SUVbw [g/mL]) for a PET voxel/ROI activity `activityBqMl`.
 * Uses standard exponential radiopharmaceutical decay correction when injection & scan times are available.
 */
export function computePetSuvBw(
  activityValue: number,
  params: PetSuvParams
): { suvBw: number; decayedDoseBq: number; elapsedMin: number } | null {
  const { patientWeightKg, injectedDoseBq, halfLifeSec, injectionTimeSec, scanTimeSec } = params;
  if (!patientWeightKg || !injectedDoseBq || patientWeightKg <= 0 || injectedDoseBq <= 0) {
    return null;
  }

  let elapsedSec = 0;
  if (injectionTimeSec !== null && scanTimeSec !== null) {
    elapsedSec = scanTimeSec - injectionTimeSec;
    if (elapsedSec < 0) elapsedSec += 86400; // midnight rollover guard
  }

  const decayedDoseBq =
    halfLifeSec && halfLifeSec > 0 && elapsedSec > 0
      ? injectedDoseBq * Math.pow(2, -elapsedSec / halfLifeSec)
      : injectedDoseBq;

  if (decayedDoseBq <= 0) return null;

  // Weight in grams (kg * 1000)
  const weightG = patientWeightKg * 1000;
  // Handle kBq/mL or Bq/mL units
  const unitFactor = params.units.includes('KBQ') ? 1000 : params.units.includes('MBQ') ? 1e6 : 1;
  const suvBw = (activityValue * unitFactor * weightG) / decayedDoseBq;

  return {
    suvBw: Math.round(suvBw * 1000) / 1000,
    decayedDoseBq,
    elapsedMin: Math.round((elapsedSec / 60) * 10) / 10
  };
}

/* ==================== 4. 3D MPR Crosshair Cut ClipBox Calculator ==================== */

export function computeMprCrosshairClipBox(
  baseClip: ClipBox,
  mode: MprCut3DMode,
  flipSide: boolean,
  pos: { x: number; y: number; z: number },
  volume: VolumeData
): ClipBox {
  if (mode === 'none') return baseClip;
  const nx = Math.max(1, volume.nx - 1);
  const ny = Math.max(1, volume.ny - 1);
  const nz = Math.max(1, volume.nz - 1);
  const fx = Math.max(0, Math.min(1, pos.x / nx));
  const fy = Math.max(0, Math.min(1, pos.y / ny));
  const fz = Math.max(0, Math.min(1, pos.z / nz));

  const out: ClipBox = { ...baseClip };
  if (mode === 'axial') {
    if (flipSide) out.zMin = Math.max(out.zMin, fz);
    else out.zMax = Math.min(out.zMax, fz);
  } else if (mode === 'coronal') {
    if (flipSide) out.yMin = Math.max(out.yMin, fy);
    else out.yMax = Math.min(out.yMax, fy);
  } else if (mode === 'sagital') {
    if (flipSide) out.xMin = Math.max(out.xMin, fx);
    else out.xMax = Math.min(out.xMax, fx);
  } else if (mode === 'octant') {
    if (flipSide) {
      out.xMin = Math.max(out.xMin, fx);
      out.yMin = Math.max(out.yMin, fy);
      out.zMin = Math.max(out.zMin, fz);
    } else {
      out.xMax = Math.min(out.xMax, fx);
      out.yMax = Math.min(out.yMax, fy);
      out.zMax = Math.min(out.zMax, fz);
    }
  }
  return out;
}

/* ==================== 5. 4D / Multiphase Series Grouping ==================== */

export function detectMultiphaseSeries(seriesList: LoadedSeries[]): LoadedSeries[] {
  if (seriesList.length < 2) return seriesList;
  const sorted = [...seriesList].sort((a, b) => {
    const ta = a.acquisitionTime || a.studyTime || '';
    const tb = b.acquisitionTime || b.studyTime || '';
    if (ta && tb && ta !== tb) return ta.localeCompare(tb);
    return (a.seriesNumber ?? 0) - (b.seriesNumber ?? 0);
  });
  return sorted;
}

/* ==================== 6. Spatial Calibration Helper ==================== */

export function applySpatialCalibrationToVolume(
  volume: VolumeData,
  factor: number
): VolumeData {
  const safe = Math.max(0.05, Math.min(20, factor));
  return {
    ...volume,
    spx: volume.spx * safe,
    spy: volume.spy * safe
  };
}
