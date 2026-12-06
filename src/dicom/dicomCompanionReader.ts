import dicomParser from 'dicom-parser';
import type {
  AnonymizationProfile,
  ImportedRtContourSlice,
  ImportedRtRoi,
  ImportedSrDocument,
  ImportedSrNode,
  KeyImageItem,
  LengthMeasurement,
  SegmentItem,
  TextAnnotation,
  VolumeData
} from '../types/dicom';
import {
  genDicomUid,
  SOP_CLASS_CT,
  SOP_CLASS_GSPS,
  SOP_CLASS_MR,
  SOP_CLASS_PT,
  SOP_CLASS_RTSTRUCT,
  SOP_CLASS_SEG,
  TS_EXPLICIT_VR_LE
} from './dicomWriter';
import { maybeInflateDeflatedDicom } from './dicomCodecs';
import { applyAnonymizationProfile } from '../utils/securityCrypto';
import { SEGMENT_PALETTE } from '../utils/segmentationEngine';

export const SOP_CLASS_KOS = '1.2.840.10008.5.1.4.1.1.88.59';
export const SOP_CLASS_ENCAPSULATED_PDF = '1.2.840.10008.5.1.4.1.1.104.1';

/* ==================== Color conversion (DICOM CIELab -> #RRGGBB) ==================== */

export function dicomCieLabToHex(l16: number, a16: number, b16: number): string {
  const L = (l16 / 65535) * 100;
  const a = (a16 / 65535) * 255 - 128;
  const b = (b16 / 65535) * 255 - 128;

  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const finv = (t: number) => (t > 0.20689655 ? t * t * t : (t - 16 / 116) / 7.787);
  const X = 0.95047 * finv(fx);
  const Y = 1.0 * finv(fy);
  const Z = 1.08883 * finv(fz);

  const lin = (c: number) =>
    c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(lin(v) * 255)));

  const r = toByte(3.2406 * X - 1.5372 * Y - 0.4986 * Z);
  const g = toByte(-0.9689 * X + 1.8758 * Y + 0.0415 * Z);
  const bl = toByte(0.0557 * X - 0.204 * Y + 1.057 * Z);

  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

function lpsToVoxel(vol: VolumeData, px: number, py: number, pz: number): [number, number, number] {
  const geom = vol.geometry;
  if (geom) {
    const dx = px - geom.ipp0[0];
    const dy = py - geom.ipp0[1];
    const dz = pz - geom.ipp0[2];
    const vx = (dx * geom.iop[0] + dy * geom.iop[1] + dz * geom.iop[2]) / vol.spx;
    const vy = (dx * geom.iop[3] + dy * geom.iop[4] + dz * geom.iop[5]) / vol.spy;
    const vz = (dx * geom.normal[0] + dy * geom.normal[1] + dz * geom.normal[2]) / vol.spz;
    return [vx, vy, vz];
  }
  return [px / vol.spx, py / vol.spy, pz / vol.spz];
}

function parseFloatList(raw: string | undefined): number[] {
  if (!raw) return [];
  return raw
    .split('\\')
    .map((s) => Number.parseFloat(s.trim()))
    .filter((n) => Number.isFinite(n));
}

function readConceptCodeMeaning(ds: dicomParser.DataSet, tag: string): string {
  const seq = ds.elements[tag];
  if (!seq?.items?.length) return '';
  const item = seq.items[0].dataSet;
  if (!item) return '';
  return (item.string('x00080104') || item.string('x00080100') || '').trim();
}

/* ==================== 1. DICOM SEG Reader ==================== */

export interface ImportedSegResult {
  segments: SegmentItem[];
  maskData: Uint8Array;
  totalVoxels: number;
  warnings: string[];
}

export function parseDicomSegDataset(
  ds: dicomParser.DataSet,
  volume: VolumeData,
  existingMask?: Uint8Array | null,
  startSegmentId = 1
): ImportedSegResult {
  const warnings: string[] = [];
  const { nx, ny, nz } = volume;
  const sliceSize = nx * ny;
  const maskData = existingMask && existingMask.length === nx * ny * nz
    ? new Uint8Array(existingMask)
    : new Uint8Array(nx * ny * nz);

  const rows = ds.uint16('x00280010') ?? ny;
  const cols = ds.uint16('x00280011') ?? nx;
  const numFrames = Number.parseInt((ds.string('x00280008') || '0').trim(), 10) || 0;
  const segType = (ds.string('x00620001') || 'BINARY').trim().toUpperCase();
  const bitsAllocated = ds.uint16('x00280100') ?? (segType === 'BINARY' ? 1 : 8);

  if (rows !== ny || cols !== nx) {
    warnings.push(`Dimensiones SEG (${cols}×${rows}) difieren del volumen (${nx}×${ny}); se remuestrea por vecino.`);
  }

  // Segment definitions (0062,0002)
  const segMetaMap = new Map<number, { name: string; color: string; mappedId: number }>();
  const segSeq = ds.elements.x00620002;
  let nextId = Math.max(1, startSegmentId);
  if (segSeq?.items?.length) {
    segSeq.items.forEach((it, idx) => {
      const sds = it.dataSet;
      if (!sds || nextId > 16) return;
      const segNum = sds.uint16('x00620004') ?? idx + 1;
      const label = (sds.string('x00620005') || `Segmento SEG ${segNum}`).trim();
      let color = SEGMENT_PALETTE[(nextId - 1) % SEGMENT_PALETTE.length];
      const labEl = sds.elements.x0062000d;
      if (labEl && labEl.length >= 6) {
        const l16 = sds.uint16('x0062000d', 0) ?? 32768;
        const a16 = sds.uint16('x0062000d', 1) ?? 32768;
        const b16 = sds.uint16('x0062000d', 2) ?? 32768;
        color = dicomCieLabToHex(l16, a16, b16);
      }
      segMetaMap.set(segNum, { name: label, color, mappedId: nextId });
      nextId++;
    });
  }
  if (segMetaMap.size === 0) {
    segMetaMap.set(1, { name: 'Segmento SEG 1', color: SEGMENT_PALETTE[0], mappedId: Math.min(16, nextId) });
  }

  const pixelEl = ds.elements.x7fe00010;
  if (!pixelEl) {
    warnings.push('El archivo DICOM SEG no contiene PixelData (7FE0,0010).');
    return { segments: [], maskData, totalVoxels: 0, warnings };
  }

  const sopIndex = new Map<string, number>();
  volume.sopInstanceUids?.forEach((u, i) => sopIndex.set(u.trim(), i));

  const perFrameItems = ds.elements.x52009230?.items ?? [];
  const totalFrames = numFrames > 0 ? numFrames : perFrameItems.length;
  const framePixels = rows * cols;
  const isBitPacked = segType === 'BINARY' && bitsAllocated === 1;
  const bytesPerFrame = isBitPacked ? Math.ceil(framePixels / 8) : framePixels;

  let bitCursor = 0;
  const stats = new Map<number, { count: number; sumHu: number; maxHu: number }>();

  for (let f = 0; f < totalFrames; f++) {
    const fds = perFrameItems[f]?.dataSet;
    let segNum = 1;
    let targetZ = f % Math.max(1, nz);

    if (fds) {
      // Segment Identification Sequence (0062,000a) -> ReferencedSegmentNumber (0062,000b)
      const segIdSeq = fds.elements.x0062000a?.items?.[0]?.dataSet;
      if (segIdSeq) {
        segNum = segIdSeq.uint16('x0062000b') ?? segNum;
      }
      // Prefer SOP Instance UID lookup from DerivationImageSequence (0008,9124)
      let matchedZ = false;
      const deriv = fds.elements.x00089124?.items?.[0]?.dataSet;
      const srcImg = deriv?.elements.x00082112?.items?.[0]?.dataSet;
      const refSop = srcImg?.string('x00081155')?.trim();
      if (refSop && sopIndex.has(refSop)) {
        targetZ = sopIndex.get(refSop)!;
        matchedZ = true;
      }
      // Fallback: PlanePositionSequence (0020,9113) -> ImagePositionPatient (0020,0032)
      if (!matchedZ) {
        const pp = fds.elements.x00209113?.items?.[0]?.dataSet;
        const ipp = parseFloatList(pp?.string('x00200032'));
        if (ipp.length === 3) {
          const [, , vz] = lpsToVoxel(volume, ipp[0], ipp[1], ipp[2]);
          const rz = Math.round(vz);
          if (rz >= 0 && rz < nz) {
            targetZ = rz;
            matchedZ = true;
          }
        }
      }
      // Fallback: DimensionIndexValues (0020,9157)
      if (!matchedZ) {
        const fc = fds.elements.x00209111?.items?.[0]?.dataSet;
        const dimEl = fc?.elements.x00209157;
        if (dimEl && dimEl.length >= 8) {
          const idxZ = (fc?.uint32('x00209157', 1) ?? 1) - 1;
          if (idxZ >= 0 && idxZ < nz) targetZ = idxZ;
        }
      }
    }

    const meta = segMetaMap.get(segNum);
    if (!meta || targetZ < 0 || targetZ >= nz) {
      bitCursor += framePixels;
      continue;
    }

    const mappedId = meta.mappedId;
    const zOff = targetZ * sliceSize;
    const frameByteStart = pixelEl.dataOffset + f * bytesPerFrame;

    for (let r = 0; r < rows; r++) {
      const vy = rows === ny ? r : Math.min(ny - 1, Math.floor((r / rows) * ny));
      const rowOff = zOff + vy * nx;
      for (let c = 0; c < cols; c++) {
        let on = false;
        const pIdx = r * cols + c;
        if (isBitPacked) {
          // DICOM PS3.3 C.8.20.4.1 packs BINARY bits continuously across frames (LSB first)
          const absBit = bitCursor + pIdx;
          const bOff = pixelEl.dataOffset + (absBit >> 3);
          if (bOff < ds.byteArray.byteLength) {
            on = ((ds.byteArray[bOff] >> (absBit & 7)) & 1) === 1;
          }
        } else {
          const bOff = frameByteStart + pIdx;
          if (bOff < ds.byteArray.byteLength) {
            on = ds.byteArray[bOff] >= 128;
          }
        }
        if (on) {
          const vx = cols === nx ? c : Math.min(nx - 1, Math.floor((c / cols) * nx));
          const vIdx = rowOff + vx;
          const hideBit = maskData[vIdx] & 0x80;
          maskData[vIdx] = hideBit | (mappedId & 0x7f);
          const hu = volume.data[vIdx];
          let st = stats.get(mappedId);
          if (!st) {
            st = { count: 0, sumHu: 0, maxHu: -32768 };
            stats.set(mappedId, st);
          }
          st.count++;
          st.sumHu += hu;
          if (hu > st.maxHu) st.maxHu = hu;
        }
      }
    }
    bitCursor += framePixels;
  }

  const voxelVolMl = (volume.spx * volume.spy * volume.spz) / 1000;
  const segments: SegmentItem[] = [];
  let totalVoxels = 0;
  for (const meta of segMetaMap.values()) {
    const st = stats.get(meta.mappedId);
    const count = st?.count ?? 0;
    totalVoxels += count;
    const meanHU = count > 0 ? Math.round((st!.sumHu / count) * 10) / 10 : 0;
    segments.push({
      id: meta.mappedId,
      name: meta.name,
      preset: 'organ',
      color: meta.color,
      visible: true,
      opacity: 0.72,
      voxelCount: count,
      volumeMl: Math.round(count * voxelVolMl * 1000) / 1000,
      meanHU,
      maxHU: count > 0 ? Math.round(st!.maxHu) : 0,
      seedHU: meanHU,
      method: 'manual'
    });
  }

  return { segments, maskData, totalVoxels, warnings };
}

/* ==================== 2. DICOM SR Reader ==================== */

function parseSrNode(ds: dicomParser.DataSet, depth = 0): ImportedSrNode {
  const relationshipType = (ds.string('x0040a010') || '').trim();
  const valueType = (ds.string('x0040a040') || 'CONTAINER').trim();
  const conceptName = readConceptCodeMeaning(ds, 'x0040a043') || valueType;

  let value = '';
  let unit: string | undefined;

  if (valueType === 'TEXT') {
    value = (ds.string('x0040a160') || '').trim();
  } else if (valueType === 'PNAME') {
    value = (ds.string('x0040a123') || '').trim();
  } else if (valueType === 'DATE') {
    value = (ds.string('x0040a121') || '').trim();
  } else if (valueType === 'TIME') {
    value = (ds.string('x0040a122') || '').trim();
  } else if (valueType === 'DATETIME') {
    value = (ds.string('x0040a120') || '').trim();
  } else if (valueType === 'UIDREF') {
    value = (ds.string('x0040a124') || '').trim();
  } else if (valueType === 'CODE') {
    value = readConceptCodeMeaning(ds, 'x0040a168');
  } else if (valueType === 'NUM') {
    const meas = ds.elements.x0040a300?.items?.[0]?.dataSet;
    if (meas) {
      value = (meas.string('x0040a30a') || '').trim();
      unit = readConceptCodeMeaning(meas, 'x004008ea') || undefined;
    }
  } else if (valueType === 'IMAGE' || valueType === 'COMPOSITE') {
    const ref = ds.elements.x00081199?.items?.[0]?.dataSet;
    value = (ref?.string('x00081155') || '').trim();
  }

  const children: ImportedSrNode[] = [];
  if (depth < 12) {
    const seq = ds.elements.x0040a730?.items ?? [];
    for (const it of seq) {
      if (it.dataSet) {
        children.push(parseSrNode(it.dataSet, depth + 1));
      }
    }
  }

  return { relationshipType, valueType, conceptName, value, unit, children };
}

export function parseDicomSrDataset(ds: dicomParser.DataSet): ImportedSrDocument {
  const sopInstanceUid = (ds.string('x00080018') || genDicomUid()).trim();
  const title =
    readConceptCodeMeaning(ds, 'x0040a043') ||
    (ds.string('x0008103e') || ds.string('x00081030') || 'Informe DICOM SR').trim();
  const rootSeq = ds.elements.x0040a730?.items ?? [];
  const nodes: ImportedSrNode[] = [];
  for (const it of rootSeq) {
    if (it.dataSet) nodes.push(parseSrNode(it.dataSet, 0));
  }
  return {
    id: `sr-${sopInstanceUid}`,
    sopInstanceUid,
    title,
    patientName: (ds.string('x00100010') || '—').trim(),
    studyDate: (ds.string('x00080020') || '—').trim(),
    modality: (ds.string('x00080060') || 'SR').trim(),
    completionFlag: (ds.string('x0040a491') || '').trim() || undefined,
    verificationFlag: (ds.string('x0040a493') || '').trim() || undefined,
    nodes
  };
}

/* ==================== 3. DICOM RTSTRUCT Reader ==================== */

export function parseDicomRtStructDataset(
  ds: dicomParser.DataSet,
  volume: VolumeData
): ImportedRtRoi[] {
  const names = new Map<number, string>();
  const ssSeq = ds.elements.x30060020?.items ?? [];
  for (const it of ssSeq) {
    const rds = it.dataSet;
    if (!rds) continue;
    const num = Number.parseInt((rds.string('x30060022') || '0').trim(), 10);
    const name = (rds.string('x30060026') || `ROI ${num}`).trim();
    if (num > 0) names.set(num, name);
  }

  const rois: ImportedRtRoi[] = [];
  const rcSeq = ds.elements.x30060039?.items ?? [];
  rcSeq.forEach((it, idx) => {
    const cds = it.dataSet;
    if (!cds) return;
    const refNum = Number.parseInt((cds.string('x30060084') || String(idx + 1)).trim(), 10);
    const rgb = parseFloatList(cds.string('x3006002a'));
    const color =
      rgb.length === 3
        ? `#${rgb
            .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
            .join('')}`
        : SEGMENT_PALETTE[idx % SEGMENT_PALETTE.length];

    const contours: ImportedRtContourSlice[] = [];
    const cSeq = cds.elements.x30060040?.items ?? [];
    for (const cit of cSeq) {
      const pds = cit.dataSet;
      if (!pds) continue;
      const coords = parseFloatList(pds.string('x30060050'));
      if (coords.length < 9) continue;
      const pts: Array<{ u: number; v: number }> = [];
      let sumZ = 0;
      for (let i = 0; i + 2 < coords.length; i += 3) {
        const [vx, vy, vz] = lpsToVoxel(volume, coords[i], coords[i + 1], coords[i + 2]);
        pts.push({ u: vx, v: vy });
        sumZ += vz;
      }
      const sliceZ = Math.round(sumZ / pts.length);
      if (sliceZ >= 0 && sliceZ < volume.nz) {
        contours.push({ sliceZ, points: pts });
      }
    }

    rois.push({
      id: `rt-${refNum}-${idx}`,
      roiNumber: refNum,
      name: names.get(refNum) || `ROI ${refNum}`,
      color,
      visible: true,
      contours
    });
  });

  return rois;
}

/** Rasterizes an imported RTSTRUCT ROI into a segmentation mask ID (scanline point-in-polygon). */
export function rasterizeRtRoiToMask(
  roi: ImportedRtRoi,
  volume: VolumeData,
  maskData: Uint8Array,
  segId: number
): SegmentItem {
  const { nx, ny, nz, spx, spy, spz } = volume;
  const sliceSize = nx * ny;
  let count = 0;
  let sumHu = 0;
  let maxHu = -32768;

  for (const c of roi.contours) {
    if (c.sliceZ < 0 || c.sliceZ >= nz || c.points.length < 3) continue;
    let minY = ny - 1;
    let maxY = 0;
    for (const p of c.points) {
      if (p.v < minY) minY = Math.max(0, Math.floor(p.v));
      if (p.v > maxY) maxY = Math.min(ny - 1, Math.ceil(p.v));
    }
    const zOff = c.sliceZ * sliceSize;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      const xs: number[] = [];
      const n = c.points.length;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const pi = c.points[i];
        const pj = c.points[j];
        if ((pi.v > py) !== (pj.v > py)) {
          const x = ((pj.u - pi.u) * (py - pi.v)) / (pj.v - pi.v) + pi.u;
          xs.push(x);
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.ceil(xs[k]));
        const x1 = Math.min(nx - 1, Math.floor(xs[k + 1]));
        for (let x = x0; x <= x1; x++) {
          const idx = zOff + y * nx + x;
          maskData[idx] = (maskData[idx] & 0x80) | (segId & 0x7f);
          const hu = volume.data[idx];
          count++;
          sumHu += hu;
          if (hu > maxHu) maxHu = hu;
        }
      }
    }
  }

  const meanHU = count > 0 ? Math.round((sumHu / count) * 10) / 10 : 0;
  return {
    id: segId,
    name: roi.name,
    preset: 'organ',
    color: roi.color,
    visible: true,
    opacity: 0.72,
    voxelCount: count,
    volumeMl: Math.round(count * ((spx * spy * spz) / 1000) * 1000) / 1000,
    meanHU,
    maxHU: count > 0 ? Math.round(maxHu) : 0,
    seedHU: meanHU,
    method: 'manual'
  };
}

/* ==================== 4. DICOM GSPS Reader ==================== */

export interface ImportedGspsResult {
  ww?: number;
  wl?: number;
  invert?: boolean;
  lengths: Array<Omit<LengthMeasurement, 'id'>>;
  texts: Array<Omit<TextAnnotation, 'id'>>;
  contentLabel: string;
}

export function parseDicomGspsDataset(
  ds: dicomParser.DataSet,
  volume: VolumeData
): ImportedGspsResult {
  const contentLabel = (ds.string('x00700080') || 'GSPS').trim();
  let ww: number | undefined;
  let wl: number | undefined;

  const lutShape = (ds.string('x20500020') || '').trim().toUpperCase();
  const invert = lutShape === 'INVERSE' ? true : lutShape === 'IDENTITY' ? false : undefined;

  const softSeq = ds.elements.x00283110?.items?.[0]?.dataSet;
  if (softSeq) {
    const wc = parseFloatList(softSeq.string('x00281050'))[0];
    const wVal = parseFloatList(softSeq.string('x00281051'))[0];
    if (Number.isFinite(wVal) && wVal > 0) ww = wVal;
    if (Number.isFinite(wc)) wl = wc;
  } else {
    const wc = parseFloatList(ds.string('x00281050'))[0];
    const wVal = parseFloatList(ds.string('x00281051'))[0];
    if (Number.isFinite(wVal) && wVal > 0) ww = wVal;
    if (Number.isFinite(wc)) wl = wc;
  }

  const sopIndex = new Map<string, number>();
  volume.sopInstanceUids?.forEach((u, i) => sopIndex.set(u.trim(), i));

  const lengths: Array<Omit<LengthMeasurement, 'id'>> = [];
  const texts: Array<Omit<TextAnnotation, 'id'>> = [];

  const gaSeq = ds.elements.x00700001?.items ?? [];
  for (const it of gaSeq) {
    const gds = it.dataSet;
    if (!gds) continue;
    const refSop = gds.elements.x00081140?.items?.[0]?.dataSet?.string('x00081155')?.trim();
    const slice = refSop && sopIndex.has(refSop) ? sopIndex.get(refSop)! : Math.floor(volume.nz / 2);

    // GraphicObjectSequence (0070,0009)
    const goSeq = gds.elements.x00700009?.items ?? [];
    for (const git of goSeq) {
      const ods = git.dataSet;
      if (!ods) continue;
      const gType = (ods.string('x00700023') || '').trim().toUpperCase();
      const dataEl = ods.elements.x00700022;
      if (gType === 'POLYLINE' && dataEl && dataEl.length >= 16) {
        const u1 = ods.float('x00700022', 0) ?? 0;
        const v1 = ods.float('x00700022', 1) ?? 0;
        const u2 = ods.float('x00700022', 2) ?? 0;
        const v2 = ods.float('x00700022', 3) ?? 0;
        const mm = Math.hypot((u2 - u1) * volume.spx, (v2 - v1) * volume.spy);
        lengths.push({ view: 'axial', slice, u1, v1, u2, v2, mm, label: 'GSPS' });
      }
    }

    // TextObjectSequence (0070,0008)
    const toSeq = gds.elements.x00700008?.items ?? [];
    for (const tit of toSeq) {
      const tds = tit.dataSet;
      if (!tds) continue;
      const text = (tds.string('x00700006') || '').trim();
      if (!text) continue;
      const apEl = tds.elements.x00700014;
      const tlEl = tds.elements.x00700010;
      const u = apEl ? tds.float('x00700014', 0) ?? 16 : tlEl ? tds.float('x00700010', 0) ?? 16 : 16;
      const v = apEl ? tds.float('x00700014', 1) ?? 16 : tlEl ? tds.float('x00700010', 1) ?? 16 : 16;
      texts.push({ view: 'axial', slice, kind: 'text', u1: u, v1: v, label: text, color: '#F472B6' });
    }
  }

  return { ww, wl, invert, lengths, texts, contentLabel };
}

/* ==================== 5. DICOM KOS (Key Object Selection) Reader & Writer ==================== */

function strBytes(s: string, pad = 0x20): Uint8Array {
  const raw = new TextEncoder().encode(s);
  if (raw.length % 2 === 0) return raw;
  const out = new Uint8Array(raw.length + 1);
  out.set(raw);
  out[raw.length] = pad;
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function tagShort(g: number, e: number, vr: string, val: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + val.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, g, true);
  dv.setUint16(2, e, true);
  out[4] = vr.charCodeAt(0);
  out[5] = vr.charCodeAt(1);
  dv.setUint16(6, val.length, true);
  out.set(val, 8);
  return out;
}

function tagLong(g: number, e: number, vr: string, val: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + val.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, g, true);
  dv.setUint16(2, e, true);
  out[4] = vr.charCodeAt(0);
  out[5] = vr.charCodeAt(1);
  dv.setUint16(6, 0, true);
  dv.setUint32(8, val.length, true);
  out.set(val, 12);
  return out;
}

function sqItem(children: Uint8Array[]): Uint8Array {
  const body = concatBytes(children);
  const hdr = new Uint8Array(8);
  const dv = new DataView(hdr.buffer);
  dv.setUint16(0, 0xfffe, true);
  dv.setUint16(2, 0xe000, true);
  dv.setUint32(4, body.length, true);
  return concatBytes([hdr, body]);
}

function sqTag(g: number, e: number, items: Uint8Array[]): Uint8Array {
  return tagLong(g, e, 'SQ', concatBytes(items));
}

function codeItem(code: string, scheme: string, meaning: string): Uint8Array {
  return sqItem([
    tagShort(0x0008, 0x0100, 'SH', strBytes(code)),
    tagShort(0x0008, 0x0102, 'SH', strBytes(scheme)),
    tagShort(0x0008, 0x0104, 'LO', strBytes(meaning.slice(0, 64)))
  ]);
}

export function buildDicomKos(params: {
  volume: VolumeData;
  keyImages: KeyImageItem[];
  title?: string;
  anonymize: boolean;
  anonymizationProfile?: AnonymizationProfile;
}): { bytes: Uint8Array; sopInstanceUid: string; count: number } {
  const { volume, keyImages, anonymize, anonymizationProfile = 'standard' } = params;
  const meta = applyAnonymizationProfile(volume.meta, anonymize, anonymizationProfile);
  const sopUid = genDicomUid(1);
  const serUid = genDicomUid(2);
  const studyUid = meta.studyInstanceUid || genDicomUid(3);
  const refSeriesUid = meta.seriesInstanceUid || genDicomUid(4);
  const refSopClass =
    meta.modality === 'MR' ? SOP_CLASS_MR : meta.modality === 'PT' ? SOP_CLASS_PT : SOP_CLASS_CT;

  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const hms = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

  const refInstItems: Uint8Array[] = [];
  const contentItems: Uint8Array[] = [];

  for (const ki of keyImages) {
    const instUid =
      ki.sopInstanceUid ||
      volume.sopInstanceUids?.[ki.slice] ||
      `${refSeriesUid}.${ki.slice + 1}`;
    refInstItems.push(
      sqItem([
        tagShort(0x0008, 0x1150, 'UI', strBytes(refSopClass, 0x00)),
        tagShort(0x0008, 0x1155, 'UI', strBytes(instUid, 0x00))
      ])
    );
    contentItems.push(
      sqItem([
        tagShort(0x0040, 0xa010, 'CS', strBytes('CONTAINS')),
        tagShort(0x0040, 0xa040, 'CS', strBytes('IMAGE')),
        sqTag(0x0008, 0x1199, [
          sqItem([
            tagShort(0x0008, 0x1150, 'UI', strBytes(refSopClass, 0x00)),
            tagShort(0x0008, 0x1155, 'UI', strBytes(instUid, 0x00))
          ])
        ])
      ])
    );
    if (ki.note.trim()) {
      contentItems.push(
        sqItem([
          tagShort(0x0040, 0xa010, 'CS', strBytes('CONTAINS')),
          tagShort(0x0040, 0xa040, 'CS', strBytes('TEXT')),
          sqTag(0x0040, 0xa043, [codeItem('113012', 'DCM', 'Key Object Description')]),
          tagLong(0x0040, 0xa160, 'UT', strBytes(`[${ki.view} #${ki.slice + 1}] ${ki.note.trim()}`))
        ])
      );
    }
  }

  const dataset = concatBytes([
    tagShort(0x0008, 0x0005, 'CS', strBytes('ISO_IR 192')),
    tagShort(0x0008, 0x0016, 'UI', strBytes(SOP_CLASS_KOS, 0x00)),
    tagShort(0x0008, 0x0018, 'UI', strBytes(sopUid, 0x00)),
    tagShort(0x0008, 0x0020, 'DA', strBytes(meta.studyDate || ymd)),
    tagShort(0x0008, 0x0023, 'DA', strBytes(ymd)),
    tagShort(0x0008, 0x0030, 'TM', strBytes(meta.studyTime || hms)),
    tagShort(0x0008, 0x0033, 'TM', strBytes(hms)),
    tagShort(0x0008, 0x0060, 'CS', strBytes('KO')),
    tagShort(0x0008, 0x0070, 'LO', strBytes('Visor de Tomografia')),
    tagShort(0x0008, 0x1030, 'LO', strBytes((meta.study || 'Estudio DICOM').slice(0, 64))),
    tagShort(0x0008, 0x103e, 'LO', strBytes((params.title || 'Imagenes Clave KOS').slice(0, 64))),
    tagShort(0x0010, 0x0010, 'PN', strBytes((meta.patient || 'ANONIMO').slice(0, 64))),
    tagShort(0x0010, 0x0020, 'LO', strBytes((meta.patientId || 'ANON').slice(0, 64))),
    tagShort(0x0020, 0x000d, 'UI', strBytes(studyUid, 0x00)),
    tagShort(0x0020, 0x000e, 'UI', strBytes(serUid, 0x00)),
    tagShort(0x0020, 0x0011, 'IS', strBytes('905')),
    tagShort(0x0020, 0x0013, 'IS', strBytes('1')),
    tagShort(0x0040, 0xa040, 'CS', strBytes('CONTAINER')),
    sqTag(0x0040, 0xa043, [codeItem('113000', 'DCM', 'Of Interest')]),
    tagShort(0x0040, 0xa050, 'CS', strBytes('SEPARATE')),
    sqTag(0x0040, 0xa375, [
      sqItem([
        tagShort(0x0020, 0x000d, 'UI', strBytes(studyUid, 0x00)),
        sqTag(0x0008, 0x1115, [
          sqItem([
            tagShort(0x0020, 0x000e, 'UI', strBytes(refSeriesUid, 0x00)),
            sqTag(0x0008, 0x1199, refInstItems)
          ])
        ])
      ])
    ]),
    sqTag(0x0040, 0xa730, contentItems)
  ]);

  const fmiBody = concatBytes([
    tagLong(0x0002, 0x0001, 'OB', new Uint8Array([0x00, 0x01])),
    tagShort(0x0002, 0x0002, 'UI', strBytes(SOP_CLASS_KOS, 0x00)),
    tagShort(0x0002, 0x0003, 'UI', strBytes(sopUid, 0x00)),
    tagShort(0x0002, 0x0010, 'UI', strBytes(TS_EXPLICIT_VR_LE, 0x00)),
    tagShort(0x0002, 0x0012, 'UI', strBytes('1.2.826.0.1.3680043.8.498.1', 0x00))
  ]);
  const fmiLen = new Uint8Array(4);
  new DataView(fmiLen.buffer).setUint32(0, fmiBody.length, true);
  const preamble = new Uint8Array(132);
  preamble.set([0x44, 0x49, 0x43, 0x4d], 128);

  return {
    bytes: concatBytes([preamble, tagShort(0x0002, 0x0000, 'UL', fmiLen), fmiBody, dataset]),
    sopInstanceUid: sopUid,
    count: keyImages.length
  };
}

export function parseDicomKosDataset(
  ds: dicomParser.DataSet,
  volume: VolumeData,
  seriesUid: string
): KeyImageItem[] {
  const sopIndex = new Map<string, number>();
  volume.sopInstanceUids?.forEach((u, i) => sopIndex.set(u.trim(), i));

  const out: KeyImageItem[] = [];
  const items = ds.elements.x0040a730?.items ?? [];
  let lastItem: KeyImageItem | null = null;
  for (let i = 0; i < items.length; i++) {
    const cds = items[i].dataSet;
    if (!cds) continue;
    const vt = (cds.string('x0040a040') || '').trim().toUpperCase();
    if (vt === 'IMAGE') {
      const refSop = cds.elements.x00081199?.items?.[0]?.dataSet?.string('x00081155')?.trim() || '';
      const slice = sopIndex.has(refSop) ? sopIndex.get(refSop)! : Math.min(volume.nz - 1, out.length);
      lastItem = {
        id: `kos-${Date.now()}-${i}`,
        seriesUid,
        view: 'axial',
        slice,
        sopInstanceUid: refSop || undefined,
        ww: volume.meta.defaultWW ?? 400,
        wl: volume.meta.defaultWL ?? 40,
        note: 'Imagen clave (KOS)',
        createdAt: new Date().toISOString()
      };
      out.push(lastItem);
    } else if (vt === 'TEXT' && lastItem) {
      const txt = (cds.string('x0040a160') || '').trim();
      if (txt) lastItem.note = txt;
    }
  }
  return out;
}

/* ==================== Unified Auto-Detecting Companion Importer ==================== */

export type CompanionImportResult =
  | { kind: 'SEG'; data: ImportedSegResult }
  | { kind: 'SR'; data: ImportedSrDocument }
  | { kind: 'RTSTRUCT'; data: ImportedRtRoi[] }
  | { kind: 'GSPS'; data: ImportedGspsResult }
  | { kind: 'KOS'; data: KeyImageItem[] }
  | { kind: 'UNKNOWN'; sopClassUid: string; modality: string };

export async function importDicomCompanionBuffer(
  buffer: ArrayBuffer,
  volume: VolumeData,
  options?: {
    seriesUid?: string;
    existingMask?: Uint8Array | null;
    startSegmentId?: number;
  }
): Promise<CompanionImportResult> {
  const raw = new Uint8Array(buffer);
  const inflated = await maybeInflateDeflatedDicom(raw);
  const ds = dicomParser.parseDicom(inflated);
  const sopClassUid = (ds.string('x00080016') || '').trim();
  const modality = (ds.string('x00080060') || '').trim().toUpperCase();

  if (sopClassUid === SOP_CLASS_SEG || modality === 'SEG') {
    return {
      kind: 'SEG',
      data: parseDicomSegDataset(
        ds,
        volume,
        options?.existingMask,
        options?.startSegmentId ?? 1
      )
    };
  }
  if (sopClassUid === SOP_CLASS_KOS || modality === 'KO') {
    return {
      kind: 'KOS',
      data: parseDicomKosDataset(ds, volume, options?.seriesUid ?? volume.id)
    };
  }
  if (sopClassUid === SOP_CLASS_RTSTRUCT || modality === 'RTSTRUCT') {
    return { kind: 'RTSTRUCT', data: parseDicomRtStructDataset(ds, volume) };
  }
  if (sopClassUid === SOP_CLASS_GSPS || modality === 'PR') {
    return { kind: 'GSPS', data: parseDicomGspsDataset(ds, volume) };
  }
  if (sopClassUid.startsWith('1.2.840.10008.5.1.4.1.1.88.') || modality === 'SR') {
    return { kind: 'SR', data: parseDicomSrDataset(ds) };
  }

  return { kind: 'UNKNOWN', sopClassUid, modality };
}
