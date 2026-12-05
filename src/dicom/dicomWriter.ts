import dicomParser from 'dicom-parser';
import type {
  AngleMeasurement,
  AnonymizationProfile,
  HuProbe,
  LengthMeasurement,
  Measurement3D,
  RoiMeasurement,
  SegmentItem,
  StructuredReportDraft,
  StudyMeta,
  TextAnnotation,
  UrologyCaseData,
  VolumeData
} from '../types/dicom';
import { applyAnonymizationProfile, deterministicAnonUid } from '../utils/securityCrypto';

export const SOP_CLASS_SEG = '1.2.840.10008.5.1.4.1.1.66.4';
export const SOP_CLASS_ENHANCED_SR = '1.2.840.10008.5.1.4.1.1.88.22';
export const SOP_CLASS_RTSTRUCT = '1.2.840.10008.5.1.4.1.1.481.3';
export const SOP_CLASS_GSPS = '1.2.840.10008.5.1.4.1.1.11.1';
export const SOP_CLASS_CT = '1.2.840.10008.5.1.4.1.1.2';
export const SOP_CLASS_MR = '1.2.840.10008.5.1.4.1.1.4';
export const SOP_CLASS_PT = '1.2.840.10008.5.1.4.1.1.128';
export const TS_EXPLICIT_VR_LE = '1.2.840.10008.1.2.1';
const IMPL_CLASS_UID = '2.25.783662026';

/* ======================== Low-level Explicit VR LE Primitives ======================== */

function encodeAscii(str: string, padByte: number): Uint8Array {
  const clean = str.replace(/[^\x20-\x7e]/g, ' ');
  const len = clean.length + (clean.length % 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < clean.length; i++) out[i] = clean.charCodeAt(i);
  if (clean.length % 2 === 1) out[clean.length] = padByte;
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function tag(group: number, elem: number, vr: string, payload: Uint8Array): Uint8Array {
  const isLong =
    vr === 'OB' ||
    vr === 'OW' ||
    vr === 'OF' ||
    vr === 'OD' ||
    vr === 'SQ' ||
    vr === 'UT' ||
    vr === 'UC' ||
    vr === 'UR' ||
    vr === 'UN';
  const paddedLen = payload.length + (payload.length % 2);
  const headerLen = isLong ? 12 : 8;
  const out = new Uint8Array(headerLen + paddedLen);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, group, true);
  dv.setUint16(2, elem, true);
  out[4] = vr.charCodeAt(0);
  out[5] = vr.charCodeAt(1);
  if (isLong) {
    dv.setUint16(6, 0, true);
    dv.setUint32(8, paddedLen, true);
    out.set(payload, 12);
  } else {
    dv.setUint16(6, paddedLen, true);
    out.set(payload, 8);
  }
  return out;
}

function strTag(group: number, elem: number, vr: string, value: string, maxLen?: number): Uint8Array {
  const v = maxLen ? value.slice(0, maxLen) : value;
  const pad = vr === 'UI' ? 0x00 : 0x20;
  return tag(group, elem, vr, encodeAscii(v, pad));
}

function usTag(group: number, elem: number, values: number | number[]): Uint8Array {
  const arr = Array.isArray(values) ? values : [values];
  const p = new Uint8Array(arr.length * 2);
  const dv = new DataView(p.buffer);
  arr.forEach((v, i) => dv.setUint16(i * 2, v & 0xffff, true));
  return tag(group, elem, 'US', p);
}

function ulTag(group: number, elem: number, val: number): Uint8Array {
  const p = new Uint8Array(4);
  new DataView(p.buffer).setUint32(0, val >>> 0, true);
  return tag(group, elem, 'UL', p);
}

function flTag(group: number, elem: number, values: number[]): Uint8Array {
  const p = new Uint8Array(values.length * 4);
  const dv = new DataView(p.buffer);
  values.forEach((v, i) => dv.setFloat32(i * 4, v, true));
  return tag(group, elem, 'FL', p);
}

/** Explicit-length Sequence Item (FFFE,E000) */
function sqItem(elements: Uint8Array[]): Uint8Array {
  const body = concatBytes(elements);
  const header = new Uint8Array(8);
  const dv = new DataView(header.buffer);
  dv.setUint16(0, 0xfffe, true);
  dv.setUint16(2, 0xe000, true);
  dv.setUint32(4, body.length, true);
  return concatBytes([header, body]);
}

function sqTag(group: number, elem: number, items: Uint8Array[]): Uint8Array {
  return tag(group, elem, 'SQ', concatBytes(items));
}

function codeSeqItem(codeValue: string, scheme: string, meaning: string): Uint8Array {
  return sqItem([
    strTag(0x0008, 0x0100, 'SH', codeValue, 16),
    strTag(0x0008, 0x0102, 'SH', scheme, 16),
    strTag(0x0008, 0x0104, 'LO', meaning, 64)
  ]);
}

let uidSeqCounter = 1;
export function genDicomUid(suffixSeed?: number): string {
  const ts = Date.now();
  const rnd = suffixSeed ?? Math.floor(Math.random() * 899999 + 100000);
  uidSeqCounter = (uidSeqCounter + 1) % 99999;
  return `2.25.${ts}${rnd}${uidSeqCounter}`;
}

function safeNumericUid(raw: string | undefined, anonymize: boolean, profile: AnonymizationProfile, fallbackPrefix: string): string {
  if (anonymize && (profile === 'strict' || profile === 'research')) {
    return deterministicAnonUid(raw, fallbackPrefix);
  }
  if (raw && /^[0-9]+(\.[0-9]+)*$/.test(raw) && raw.length <= 64) return raw;
  return genDicomUid();
}

function refSopClassForModality(modality: string): string {
  const m = (modality || '').toUpperCase();
  if (m === 'MR') return SOP_CLASS_MR;
  if (m === 'PT') return SOP_CLASS_PT;
  return SOP_CLASS_CT;
}

function formatDicomDateNow(raw?: string): string {
  const digits = (raw || '').replace(/[^0-9]/g, '').slice(0, 8);
  if (digits.length === 8) return digits;
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

function formatDicomTimeNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function wrapPart10(sopClassUid: string, sopInstanceUid: string, dataset: Uint8Array): Uint8Array {
  const metaBody = concatBytes([
    tag(0x0002, 0x0001, 'OB', new Uint8Array([0x00, 0x01])),
    strTag(0x0002, 0x0002, 'UI', sopClassUid, 64),
    strTag(0x0002, 0x0003, 'UI', sopInstanceUid, 64),
    strTag(0x0002, 0x0010, 'UI', TS_EXPLICIT_VR_LE, 64),
    strTag(0x0002, 0x0012, 'UI', IMPL_CLASS_UID, 64),
    strTag(0x0002, 0x0013, 'SH', 'VISOR_MPR_3D', 16)
  ]);
  const metaLen = ulTag(0x0002, 0x0000, metaBody.length);
  const preamble = new Uint8Array(132);
  preamble[128] = 0x44; // D
  preamble[129] = 0x49; // I
  preamble[130] = 0x43; // C
  preamble[131] = 0x4d; // M
  return concatBytes([preamble, metaLen, metaBody, dataset]);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [46, 79, 128];
  const n = parseInt(clean, 16);
  if (!Number.isFinite(n)) return [46, 79, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Rough sRGB -> DICOM CIELab unsigned 16-bit triplet (PS3.3 C.10.7.1.1) */
function hexToDicomCieLab(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((c) => c / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const L = Math.round(lum * 65535);
  const a = Math.round(((r - g) * 0.5 + 0.5) * 65535);
  const bb = Math.round(((g - b) * 0.5 + 0.5) * 65535);
  return [
    Math.max(0, Math.min(65535, L)),
    Math.max(0, Math.min(65535, a)),
    Math.max(0, Math.min(65535, bb))
  ];
}

function voxelToPatientLps(volume: VolumeData, x: number, y: number, z: number): [number, number, number] {
  const g = volume.geometry;
  if (!g) {
    return [x * volume.spx, y * volume.spy, z * volume.spz];
  }
  const [rx, ry, rz, cx, cy, cz] = g.iop;
  const [nx, ny, nz] = g.normal;
  const zOff =
    g.slicePositions && g.slicePositions.length > z && z >= 0
      ? g.slicePositions[z] - (g.slicePositions[0] ?? 0)
      : z * volume.spz;
  return [
    g.ipp0[0] + rx * x * volume.spx + cx * y * volume.spy + nx * zOff,
    g.ipp0[1] + ry * x * volume.spx + cy * y * volume.spy + ny * zOff,
    g.ipp0[2] + rz * x * volume.spx + cz * y * volume.spy + nz * zOff
  ];
}

function getSafeMeta(raw: StudyMeta, anonymize: boolean, profile: AnonymizationProfile): StudyMeta {
  return applyAnonymizationProfile(raw, anonymize, profile);
}

/* ======================== 1. DICOM SEG Writer (BINARY bit-packed) ======================== */

export interface DicomSegBuildResult {
  bytes: Uint8Array;
  sopInstanceUid: string;
  frameCount: number;
  segmentCount: number;
  warnings: string[];
}

export function buildDicomSeg(params: {
  volume: VolumeData;
  maskData: Uint8Array;
  segments: SegmentItem[];
  anonymize: boolean;
  anonymizationProfile?: AnonymizationProfile;
  seriesDescription?: string;
}): DicomSegBuildResult {
  const {
    volume,
    maskData,
    segments,
    anonymize,
    anonymizationProfile = 'standard',
    seriesDescription = 'DICOM SEG - Visor MPR 3D'
  } = params;

  const warnings: string[] = [];
  if (!volume.geometry) {
    warnings.push('Volumen sin geometría IOP/IPP explícita; se usaron coordenadas axiales por defecto.');
  }
  const activeSegments = segments.filter((s) => s.voxelCount > 0);
  if (activeSegments.length === 0) {
    throw new Error('No hay segmentos con vóxeles activos para exportar a DICOM SEG.');
  }

  const meta = getSafeMeta(volume.meta, anonymize, anonymizationProfile);
  const sopUid = genDicomUid();
  const studyUid = safeNumericUid(volume.meta.studyInstanceUid, anonymize, anonymizationProfile, '2.25.9101');
  const refSeriesUid = safeNumericUid(volume.meta.seriesInstanceUid, anonymize, anonymizationProfile, '2.25.9102');
  const forUid = safeNumericUid(volume.meta.frameOfReferenceUid, anonymize, anonymizationProfile, '2.25.9103');
  const segSeriesUid = genDicomUid();
  const dateStr = formatDicomDateNow(meta.studyDate);
  const timeStr = formatDicomTimeNow();
  const { nx, ny, nz } = volume;
  const slicePixels = nx * ny;
  const iop = volume.geometry?.iop ?? [1, 0, 0, 0, 1, 0];
  const refClass = refSopClassForModality(volume.meta.modality);

  // Collect non-empty (segment, z) frames for compact, clinically standard SEG
  const frames: Array<{ segNumber: number; z: number; segItem: SegmentItem }> = [];
  for (let si = 0; si < activeSegments.length; si++) {
    const seg = activeSegments[si];
    for (let z = 0; z < nz; z++) {
      const off = z * slicePixels;
      let any = false;
      for (let i = 0; i < slicePixels; i++) {
        if ((maskData[off + i] & 0x7f) === seg.id) {
          any = true;
          break;
        }
      }
      if (any) frames.push({ segNumber: si + 1, z, segItem: seg });
    }
  }
  if (frames.length === 0) {
    throw new Error('La máscara de segmentación está vacía en todos los cortes.');
  }

  // Pack BINARY frames (1 bit per pixel, LSB-first per DICOM PS3.5 Section 8.1.1)
  const totalBits = frames.length * slicePixels;
  const packedBytes = new Uint8Array(Math.ceil(totalBits / 8));
  let bitCursor = 0;
  for (const fr of frames) {
    const off = fr.z * slicePixels;
    const id = fr.segItem.id;
    for (let i = 0; i < slicePixels; i++) {
      if ((maskData[off + i] & 0x7f) === id) {
        packedBytes[bitCursor >> 3] |= 1 << (bitCursor & 7);
      }
      bitCursor++;
    }
  }

  // SegmentSequence (0062,0002)
  const segSeqItems = activeSegments.map((seg, idx) =>
    sqItem([
      sqTag(0x0062, 0x0003, [codeSeqItem('123037004', 'SCT', 'Anatomical Structure')]),
      usTag(0x0062, 0x0004, idx + 1),
      strTag(0x0062, 0x0005, 'LO', seg.name || `Segmento ${idx + 1}`, 64),
      strTag(0x0062, 0x0008, 'CS', seg.method === 'manual' ? 'MANUAL' : 'SEMIAUTOMATIC', 16),
      strTag(0x0062, 0x0009, 'LO', `VisorMPR-${seg.method || 'region-grow'}`, 64),
      usTag(0x0062, 0x000d, hexToDicomCieLab(seg.color)),
      sqTag(0x0062, 0x000f, [codeSeqItem('123037004', 'SCT', seg.preset || 'Structure')])
    ])
  );

  // ReferencedSeriesSequence (0008,1115)
  const refInstItems: Uint8Array[] = [];
  const usedZ = Array.from(new Set(frames.map((f) => f.z))).sort((a, b) => a - b);
  for (const z of usedZ) {
    const rawSop = volume.sopInstanceUids?.[z];
    const refSop = safeNumericUid(rawSop, anonymize, anonymizationProfile, `2.25.914${z}`);
    refInstItems.push(
      sqItem([
        strTag(0x0008, 0x1150, 'UI', refClass, 64),
        strTag(0x0008, 0x1155, 'UI', refSop, 64)
      ])
    );
  }
  const refSeriesSeq = sqTag(0x0008, 0x1115, [
    sqItem([
      sqTag(0x0008, 0x114a, refInstItems),
      strTag(0x0020, 0x000e, 'UI', refSeriesUid, 64)
    ])
  ]);

  // SharedFunctionalGroupsSequence (5200,9229)
  const sharedFg = sqTag(0x5200, 0x9229, [
    sqItem([
      sqTag(0x0020, 0x9116, [
        sqItem([strTag(0x0020, 0x0037, 'DS', iop.map((n) => n.toFixed(6)).join('\\'))])
      ]),
      sqTag(0x0028, 0x9110, [
        sqItem([
          strTag(0x0018, 0x0050, 'DS', volume.spz.toFixed(4)),
          strTag(0x0018, 0x0088, 'DS', volume.spz.toFixed(4)),
          strTag(0x0028, 0x0030, 'DS', `${volume.spy.toFixed(4)}\\${volume.spx.toFixed(4)}`)
        ])
      ])
    ])
  ]);

  // PerFrameFunctionalGroupsSequence (5200,9230)
  const perFrameItems = frames.map((fr) => {
    const ipp = voxelToPatientLps(volume, 0, 0, fr.z);
    return sqItem([
      sqTag(0x0020, 0x9111, [
        sqItem([
          ulTag(0x0020, 0x9157, fr.z + 1)
        ])
      ]),
      sqTag(0x0020, 0x9113, [
        sqItem([strTag(0x0020, 0x0032, 'DS', ipp.map((n) => n.toFixed(4)).join('\\'))])
      ]),
      sqTag(0x0062, 0x000a, [sqItem([usTag(0x0062, 0x000b, fr.segNumber)])])
    ]);
  });

  const dataset = concatBytes([
    strTag(0x0008, 0x0008, 'CS', 'DERIVED\\PRIMARY', 32),
    strTag(0x0008, 0x0016, 'UI', SOP_CLASS_SEG, 64),
    strTag(0x0008, 0x0018, 'UI', sopUid, 64),
    strTag(0x0008, 0x0020, 'DA', dateStr, 8),
    strTag(0x0008, 0x0021, 'DA', dateStr, 8),
    strTag(0x0008, 0x0023, 'DA', dateStr, 8),
    strTag(0x0008, 0x0030, 'TM', timeStr, 16),
    strTag(0x0008, 0x0060, 'CS', 'SEG', 16),
    strTag(0x0008, 0x0070, 'LO', 'Visor MPR 3D', 64),
    strTag(0x0008, 0x1030, 'LO', meta.study || 'DICOM Study', 64),
    strTag(0x0008, 0x103e, 'LO', seriesDescription, 64),
    refSeriesSeq,
    strTag(0x0010, 0x0010, 'PN', meta.patient || 'ANON', 64),
    strTag(0x0010, 0x0020, 'LO', meta.patientId || 'ANON', 64),
    strTag(0x0020, 0x000d, 'UI', studyUid, 64),
    strTag(0x0020, 0x000e, 'UI', segSeriesUid, 64),
    strTag(0x0020, 0x0011, 'IS', '950', 12),
    strTag(0x0020, 0x0013, 'IS', '1', 12),
    strTag(0x0020, 0x0052, 'UI', forUid, 64),
    usTag(0x0028, 0x0002, 1),
    strTag(0x0028, 0x0004, 'CS', 'MONOCHROME2', 16),
    strTag(0x0028, 0x0008, 'IS', String(frames.length), 12),
    usTag(0x0028, 0x0010, ny),
    usTag(0x0028, 0x0011, nx),
    usTag(0x0028, 0x0100, 1),
    usTag(0x0028, 0x0101, 1),
    usTag(0x0028, 0x0102, 0),
    usTag(0x0028, 0x0103, 0),
    strTag(0x0062, 0x0001, 'CS', 'BINARY', 16),
    sqTag(0x0062, 0x0002, segSeqItems),
    strTag(0x0070, 0x0080, 'CS', 'SEGMENTATION', 16),
    strTag(0x0070, 0x0081, 'LO', seriesDescription, 64),
    strTag(0x0070, 0x0082, 'DA', dateStr, 8),
    strTag(0x0070, 0x0083, 'TM', timeStr, 16),
    sharedFg,
    sqTag(0x5200, 0x9230, perFrameItems),
    tag(0x7fe0, 0x0010, 'OB', packedBytes)
  ]);

  return {
    bytes: wrapPart10(SOP_CLASS_SEG, sopUid, dataset),
    sopInstanceUid: sopUid,
    frameCount: frames.length,
    segmentCount: activeSegments.length,
    warnings
  };
}

/* ======================== 2. DICOM Enhanced SR Writer ======================== */

function srTextItem(conceptCode: string, conceptMeaning: string, textValue: string): Uint8Array {
  return sqItem([
    strTag(0x0040, 0xa010, 'CS', 'CONTAINS', 16),
    strTag(0x0040, 0xa040, 'CS', 'TEXT', 16),
    sqTag(0x0040, 0xa043, [codeSeqItem(conceptCode, 'DCM', conceptMeaning)]),
    strTag(0x0040, 0xa160, 'UT', textValue)
  ]);
}

function srNumItem(
  conceptCode: string,
  conceptMeaning: string,
  numericValue: number,
  ucumCode: string,
  ucumMeaning: string
): Uint8Array {
  return sqItem([
    strTag(0x0040, 0xa010, 'CS', 'CONTAINS', 16),
    strTag(0x0040, 0xa040, 'CS', 'NUM', 16),
    sqTag(0x0040, 0xa043, [codeSeqItem(conceptCode, 'DCM', conceptMeaning)]),
    sqTag(0x0040, 0xa300, [
      sqItem([
        sqTag(0x0040, 0x08ea, [codeSeqItem(ucumCode, 'UCUM', ucumMeaning)]),
        strTag(0x0040, 0xa30a, 'DS', Number.isFinite(numericValue) ? numericValue.toFixed(3) : '0')
      ])
    ])
  ]);
}

export function buildDicomSr(params: {
  volume: VolumeData;
  draft: StructuredReportDraft;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  segments: SegmentItem[];
  measurements3D?: Measurement3D[];
  urology?: UrologyCaseData;
  anonymize: boolean;
  anonymizationProfile?: AnonymizationProfile;
}): { bytes: Uint8Array; sopInstanceUid: string; itemCount: number } {
  const {
    volume,
    draft,
    lengths,
    angles,
    rois,
    probes,
    segments,
    measurements3D = [],
    urology,
    anonymize,
    anonymizationProfile = 'standard'
  } = params;

  const meta = getSafeMeta(volume.meta, anonymize, anonymizationProfile);
  const sopUid = genDicomUid();
  const studyUid = safeNumericUid(volume.meta.studyInstanceUid, anonymize, anonymizationProfile, '2.25.9101');
  const srSeriesUid = genDicomUid();
  const dateStr = formatDicomDateNow(meta.studyDate);
  const timeStr = formatDicomTimeNow();

  const contentItems: Uint8Array[] = [];
  if (draft.technique.trim()) contentItems.push(srTextItem('121065', 'Procedure Description', draft.technique));
  if (draft.comparison.trim()) contentItems.push(srTextItem('18834-2', 'Comparison Study', draft.comparison));
  if (draft.findings.trim()) contentItems.push(srTextItem('121071', 'Finding', draft.findings));
  if (draft.impression.trim()) contentItems.push(srTextItem('121073', 'Impression', draft.impression));
  if (draft.recommendations.trim()) {
    contentItems.push(srTextItem('121075', 'Recommendation', draft.recommendations));
  }
  if (draft.signerName.trim() && !anonymize) {
    contentItems.push(
      srTextItem(
        '121008',
        'Person Observer Name',
        `${draft.signerName}${draft.signerRole ? ` (${draft.signerRole})` : ''}${draft.signedAt ? ` - ${draft.signedAt}` : ''}`
      )
    );
  }

  lengths.forEach((l, i) => {
    contentItems.push(srNumItem('410668003', `Length L${i + 1} (${l.view} #${l.slice + 1})`, l.mm, 'mm', 'millimeter'));
  });
  angles.forEach((a, i) => {
    contentItems.push(srNumItem('112017', `Angle A${i + 1} (${a.view} #${a.slice + 1})`, a.deg, 'deg', 'degree'));
  });
  rois.forEach((r, i) => {
    contentItems.push(srNumItem('112031', `ROI R${i + 1} Mean HU`, r.mean, "[hnsf'U]", 'Hounsfield unit'));
    contentItems.push(srNumItem('42798000', `ROI R${i + 1} Area`, r.areaMm, 'mm2', 'square millimeter'));
  });
  probes.forEach((p, i) => {
    contentItems.push(srNumItem('112031', `Probe P${i + 1} HU`, p.hu, "[hnsf'U]", 'Hounsfield unit'));
  });
  measurements3D.forEach((m, i) => {
    contentItems.push(
      srNumItem(
        m.kind === 'distance3d' ? '410668003' : '112017',
        m.label || `3D M${i + 1}`,
        m.value,
        m.unit,
        m.unit === 'mm' ? 'millimeter' : 'degree'
      )
    );
  });
  segments.forEach((s) => {
    contentItems.push(srNumItem('118565006', `Segment ${s.name} Volume`, s.volumeMl, 'mL', 'milliliter'));
    contentItems.push(srNumItem('112031', `Segment ${s.name} Mean HU`, s.meanHU, "[hnsf'U]", 'Hounsfield unit'));
  });
  urology?.stones.forEach((st, i) => {
    contentItems.push(
      srNumItem('131190', `Stone #${i + 1} ${st.laterality} Max Diameter`, st.maxDiameterMm, 'mm', 'millimeter')
    );
    contentItems.push(
      srNumItem('112031', `Stone #${i + 1} Mean HU`, st.meanHU, "[hnsf'U]", 'Hounsfield unit')
    );
  });

  if (contentItems.length === 0) {
    contentItems.push(srTextItem('121071', 'Finding', 'Sin hallazgos registrados.'));
  }

  const dataset = concatBytes([
    strTag(0x0008, 0x0016, 'UI', SOP_CLASS_ENHANCED_SR, 64),
    strTag(0x0008, 0x0018, 'UI', sopUid, 64),
    strTag(0x0008, 0x0020, 'DA', dateStr, 8),
    strTag(0x0008, 0x0023, 'DA', dateStr, 8),
    strTag(0x0008, 0x0030, 'TM', timeStr, 16),
    strTag(0x0008, 0x0033, 'TM', timeStr, 16),
    strTag(0x0008, 0x0060, 'CS', 'SR', 16),
    strTag(0x0008, 0x0070, 'LO', 'Visor MPR 3D', 64),
    strTag(0x0008, 0x1030, 'LO', meta.study || 'DICOM Study', 64),
    strTag(0x0008, 0x103e, 'LO', draft.title || 'Structured Report', 64),
    strTag(0x0010, 0x0010, 'PN', meta.patient || 'ANON', 64),
    strTag(0x0010, 0x0020, 'LO', meta.patientId || 'ANON', 64),
    strTag(0x0020, 0x000d, 'UI', studyUid, 64),
    strTag(0x0020, 0x000e, 'UI', srSeriesUid, 64),
    strTag(0x0020, 0x0011, 'IS', '960', 12),
    strTag(0x0020, 0x0013, 'IS', '1', 12),
    strTag(0x0040, 0xa040, 'CS', 'CONTAINER', 16),
    sqTag(0x0040, 0xa043, [codeSeqItem('126000', 'DCM', draft.title || 'Imaging Measurement Report')]),
    strTag(0x0040, 0xa050, 'CS', 'SEPARATE', 16),
    strTag(0x0040, 0xa491, 'CS', draft.signedAt ? 'COMPLETE' : 'PARTIAL', 16),
    strTag(0x0040, 0xa493, 'CS', draft.signedAt ? 'VERIFIED' : 'UNVERIFIED', 16),
    sqTag(0x0040, 0xa730, contentItems)
  ]);

  return {
    bytes: wrapPart10(SOP_CLASS_ENHANCED_SR, sopUid, dataset),
    sopInstanceUid: sopUid,
    itemCount: contentItems.length
  };
}

/* ======================== 3. DICOM RTSTRUCT Writer ======================== */

/** Extracts ordered 2D boundary contour points (Moore neighborhood / perimeter scan) on one axial slice. */
function extractSliceBoundaryPoints(
  maskData: Uint8Array,
  nx: number,
  ny: number,
  z: number,
  segId: number
): Array<[number, number]> {
  const off = z * nx * ny;
  const pts: Array<[number, number]> = [];
  for (let y = 0; y < ny; y++) {
    const r = off + y * nx;
    for (let x = 0; x < nx; x++) {
      if ((maskData[r + x] & 0x7f) !== segId) continue;
      const isEdge =
        x === 0 ||
        x === nx - 1 ||
        y === 0 ||
        y === ny - 1 ||
        (maskData[r + x - 1] & 0x7f) !== segId ||
        (maskData[r + x + 1] & 0x7f) !== segId ||
        (maskData[r + x - nx] & 0x7f) !== segId ||
        (maskData[r + x + nx] & 0x7f) !== segId;
      if (isEdge) pts.push([x, y]);
    }
  }
  if (pts.length < 3) return [];
  // Order radially around centroid to form a clean closed polygon; decimate if dense
  let cx = 0;
  let cy = 0;
  for (const [x, y] of pts) {
    cx += x;
    cy += y;
  }
  cx /= pts.length;
  cy /= pts.length;
  pts.sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  const step = Math.max(1, Math.ceil(pts.length / 180));
  return pts.filter((_, i) => i % step === 0);
}

export function buildDicomRtStruct(params: {
  volume: VolumeData;
  maskData: Uint8Array;
  segments: SegmentItem[];
  anonymize: boolean;
  anonymizationProfile?: AnonymizationProfile;
  structureSetLabel?: string;
}): { bytes: Uint8Array; sopInstanceUid: string; roiCount: number; contourCount: number } {
  const {
    volume,
    maskData,
    segments,
    anonymize,
    anonymizationProfile = 'standard',
    structureSetLabel = 'VISOR_RTSTRUCT'
  } = params;

  const active = segments.filter((s) => s.voxelCount > 0);
  if (active.length === 0) {
    throw new Error('No hay segmentos activos para exportar RTSTRUCT.');
  }

  const meta = getSafeMeta(volume.meta, anonymize, anonymizationProfile);
  const sopUid = genDicomUid();
  const studyUid = safeNumericUid(volume.meta.studyInstanceUid, anonymize, anonymizationProfile, '2.25.9101');
  const forUid = safeNumericUid(volume.meta.frameOfReferenceUid, anonymize, anonymizationProfile, '2.25.9103');
  const rtSeriesUid = genDicomUid();
  const dateStr = formatDicomDateNow(meta.studyDate);
  const timeStr = formatDicomTimeNow();
  const refClass = refSopClassForModality(volume.meta.modality);

  const ssRoiItems: Uint8Array[] = [];
  const roiContourItems: Uint8Array[] = [];
  const obsItems: Uint8Array[] = [];
  let totalContours = 0;

  active.forEach((seg, idx) => {
    const roiNum = idx + 1;
    ssRoiItems.push(
      sqItem([
        strTag(0x3006, 0x0022, 'IS', String(roiNum), 12),
        strTag(0x3006, 0x0024, 'UI', forUid, 64),
        strTag(0x3006, 0x0026, 'LO', seg.name || `ROI_${roiNum}`, 64),
        strTag(0x3006, 0x0036, 'CS', seg.method === 'manual' ? 'MANUAL' : 'SEMIAUTOMATIC', 16)
      ])
    );

    const sliceContours: Uint8Array[] = [];
    for (let z = 0; z < volume.nz; z++) {
      const poly = extractSliceBoundaryPoints(maskData, volume.nx, volume.ny, z, seg.id);
      if (poly.length < 3) continue;
      const coords: string[] = [];
      for (const [px, py] of poly) {
        const [lx, ly, lz] = voxelToPatientLps(volume, px, py, z);
        coords.push(lx.toFixed(2), ly.toFixed(2), lz.toFixed(2));
      }
      const refSop = safeNumericUid(volume.sopInstanceUids?.[z], anonymize, anonymizationProfile, `2.25.914${z}`);
      sliceContours.push(
        sqItem([
          sqTag(0x3006, 0x0016, [
            sqItem([
              strTag(0x0008, 0x1150, 'UI', refClass, 64),
              strTag(0x0008, 0x1155, 'UI', refSop, 64)
            ])
          ]),
          strTag(0x3006, 0x0042, 'CS', 'CLOSED_PLANAR', 16),
          strTag(0x3006, 0x0046, 'IS', String(poly.length), 12),
          strTag(0x3006, 0x0050, 'DS', coords.join('\\'))
        ])
      );
      totalContours++;
    }

    const [r, g, b] = hexToRgb(seg.color);
    roiContourItems.push(
      sqItem([
        strTag(0x3006, 0x002a, 'IS', `${r}\\${g}\\${b}`, 16),
        sqTag(0x3006, 0x0040, sliceContours),
        strTag(0x3006, 0x0084, 'IS', String(roiNum), 12)
      ])
    );

    obsItems.push(
      sqItem([
        strTag(0x3006, 0x0082, 'IS', String(roiNum), 12),
        strTag(0x3006, 0x0084, 'IS', String(roiNum), 12),
        strTag(0x3006, 0x00a4, 'CS', 'ORGAN', 16),
        strTag(0x3006, 0x00a6, 'PN', 'VisorMPR', 64)
      ])
    );
  });

  const dataset = concatBytes([
    strTag(0x0008, 0x0016, 'UI', SOP_CLASS_RTSTRUCT, 64),
    strTag(0x0008, 0x0018, 'UI', sopUid, 64),
    strTag(0x0008, 0x0020, 'DA', dateStr, 8),
    strTag(0x0008, 0x0030, 'TM', timeStr, 16),
    strTag(0x0008, 0x0060, 'CS', 'RTSTRUCT', 16),
    strTag(0x0008, 0x0070, 'LO', 'Visor MPR 3D', 64),
    strTag(0x0008, 0x1030, 'LO', meta.study || 'DICOM Study', 64),
    strTag(0x0008, 0x103e, 'LO', 'RT Structure Set - Visor MPR 3D', 64),
    strTag(0x0010, 0x0010, 'PN', meta.patient || 'ANON', 64),
    strTag(0x0010, 0x0020, 'LO', meta.patientId || 'ANON', 64),
    strTag(0x0020, 0x000d, 'UI', studyUid, 64),
    strTag(0x0020, 0x000e, 'UI', rtSeriesUid, 64),
    strTag(0x0020, 0x0011, 'IS', '970', 12),
    strTag(0x0020, 0x0013, 'IS', '1', 12),
    strTag(0x3006, 0x0002, 'SH', structureSetLabel, 16),
    strTag(0x3006, 0x0004, 'LO', 'Contours exported from 3D segmentation mask', 64),
    strTag(0x3006, 0x0008, 'DA', dateStr, 8),
    strTag(0x3006, 0x0009, 'TM', timeStr, 16),
    sqTag(0x3006, 0x0020, ssRoiItems),
    sqTag(0x3006, 0x0039, roiContourItems),
    sqTag(0x3006, 0x0080, obsItems)
  ]);

  return {
    bytes: wrapPart10(SOP_CLASS_RTSTRUCT, sopUid, dataset),
    sopInstanceUid: sopUid,
    roiCount: active.length,
    contourCount: totalContours
  };
}

/* ======================== 4. DICOM GSPS Writer (Grayscale Softcopy Presentation State) ======================== */

export function buildDicomGsps(params: {
  volume: VolumeData;
  ww: number;
  wl: number;
  invert: boolean;
  lengths: LengthMeasurement[];
  rois: RoiMeasurement[];
  textAnnotations: TextAnnotation[];
  anonymize: boolean;
  anonymizationProfile?: AnonymizationProfile;
  contentLabel?: string;
}): { bytes: Uint8Array; sopInstanceUid: string; graphicCount: number } {
  const {
    volume,
    ww,
    wl,
    invert,
    lengths,
    rois,
    textAnnotations,
    anonymize,
    anonymizationProfile = 'standard',
    contentLabel = 'VISOR_GSPS'
  } = params;

  const meta = getSafeMeta(volume.meta, anonymize, anonymizationProfile);
  const sopUid = genDicomUid();
  const studyUid = safeNumericUid(volume.meta.studyInstanceUid, anonymize, anonymizationProfile, '2.25.9101');
  const refSeriesUid = safeNumericUid(volume.meta.seriesInstanceUid, anonymize, anonymizationProfile, '2.25.9102');
  const gspsSeriesUid = genDicomUid();
  const dateStr = formatDicomDateNow(meta.studyDate);
  const timeStr = formatDicomTimeNow();
  const refClass = refSopClassForModality(volume.meta.modality);
  const firstSop = safeNumericUid(volume.sopInstanceUids?.[0], anonymize, anonymizationProfile, '2.25.9140');

  // GraphicAnnotationSequence (0070,0001) for axial annotations
  const graphicObjects: Uint8Array[] = [];
  const textObjects: Uint8Array[] = [];

  for (const l of lengths) {
    graphicObjects.push(
      sqItem([
        strTag(0x0070, 0x0005, 'CS', 'PIXEL', 16),
        usTag(0x0070, 0x0020, 2),
        ulTag(0x0070, 0x0021, 2),
        flTag(0x0070, 0x0022, [l.u1, l.v1, l.u2, l.v2]),
        strTag(0x0070, 0x0023, 'CS', 'POLYLINE', 16),
        strTag(0x0070, 0x0024, 'CS', 'N', 16)
      ])
    );
    textObjects.push(
      sqItem([
        strTag(0x0070, 0x0004, 'CS', 'PIXEL', 16),
        strTag(0x0070, 0x0006, 'ST', `${l.mm.toFixed(1)} mm${l.label ? ` (${l.label})` : ''}`),
        flTag(0x0070, 0x0014, [(l.u1 + l.u2) / 2, (l.v1 + l.v2) / 2]),
        strTag(0x0070, 0x0015, 'CS', 'Y', 16)
      ])
    );
  }

  for (const r of rois) {
    graphicObjects.push(
      sqItem([
        strTag(0x0070, 0x0005, 'CS', 'PIXEL', 16),
        usTag(0x0070, 0x0020, 2),
        ulTag(0x0070, 0x0021, 5),
        flTag(0x0070, 0x0022, [r.u1, r.v1, r.u2, r.v1, r.u2, r.v2, r.u1, r.v2, r.u1, r.v1]),
        strTag(0x0070, 0x0023, 'CS', 'POLYLINE', 16),
        strTag(0x0070, 0x0024, 'CS', 'N', 16)
      ])
    );
  }

  for (const an of textAnnotations) {
    textObjects.push(
      sqItem([
        strTag(0x0070, 0x0004, 'CS', 'PIXEL', 16),
        strTag(0x0070, 0x0006, 'ST', an.label || 'Nota'),
        flTag(0x0070, 0x0014, [an.u1, an.v1]),
        strTag(0x0070, 0x0015, 'CS', an.kind === 'arrow' ? 'Y' : 'N', 16)
      ])
    );
  }

  const refSeriesSeq = sqTag(0x0008, 0x1115, [
    sqItem([
      sqTag(0x0008, 0x1140, [
        sqItem([
          strTag(0x0008, 0x1150, 'UI', refClass, 64),
          strTag(0x0008, 0x1155, 'UI', firstSop, 64)
        ])
      ]),
      strTag(0x0020, 0x000e, 'UI', refSeriesUid, 64)
    ])
  ]);

  const softcopyVoi = sqTag(0x0028, 0x3110, [
    sqItem([
      strTag(0x0028, 0x1050, 'DS', wl.toFixed(1)),
      strTag(0x0028, 0x1051, 'DS', Math.max(1, ww).toFixed(1)),
      strTag(0x0028, 0x1055, 'LO', 'Visor MPR Active VOI', 64)
    ])
  ]);

  const graphicLayerSeq = sqTag(0x0070, 0x0060, [
    sqItem([
      strTag(0x0070, 0x0002, 'CS', 'ANNOTATIONS', 16),
      strTag(0x0070, 0x0062, 'IS', '1', 12),
      strTag(0x0070, 0x0068, 'LO', 'Visor MPR 3D Annotations', 64)
    ])
  ]);

  const graphicAnnSeq = sqTag(0x0070, 0x0001, [
    sqItem([
      strTag(0x0070, 0x0002, 'CS', 'ANNOTATIONS', 16),
      ...(textObjects.length > 0 ? [sqTag(0x0070, 0x0008, textObjects)] : []),
      ...(graphicObjects.length > 0 ? [sqTag(0x0070, 0x0009, graphicObjects)] : [])
    ])
  ]);

  const dataset = concatBytes([
    strTag(0x0008, 0x0016, 'UI', SOP_CLASS_GSPS, 64),
    strTag(0x0008, 0x0018, 'UI', sopUid, 64),
    strTag(0x0008, 0x0020, 'DA', dateStr, 8),
    strTag(0x0008, 0x0030, 'TM', timeStr, 16),
    strTag(0x0008, 0x0060, 'CS', 'PR', 16),
    strTag(0x0008, 0x0070, 'LO', 'Visor MPR 3D', 64),
    strTag(0x0008, 0x1030, 'LO', meta.study || 'DICOM Study', 64),
    strTag(0x0008, 0x103e, 'LO', 'Presentation State (GSPS) - Visor MPR 3D', 64),
    refSeriesSeq,
    strTag(0x0010, 0x0010, 'PN', meta.patient || 'ANON', 64),
    strTag(0x0010, 0x0020, 'LO', meta.patientId || 'ANON', 64),
    strTag(0x0020, 0x000d, 'UI', studyUid, 64),
    strTag(0x0020, 0x000e, 'UI', gspsSeriesUid, 64),
    strTag(0x0020, 0x0011, 'IS', '980', 12),
    strTag(0x0020, 0x0013, 'IS', '1', 12),
    softcopyVoi,
    graphicAnnSeq,
    graphicLayerSeq,
    strTag(0x0070, 0x0080, 'CS', contentLabel, 16),
    strTag(0x0070, 0x0081, 'LO', 'Saved WW/WL and 2D annotations', 64),
    strTag(0x0070, 0x0082, 'DA', dateStr, 8),
    strTag(0x0070, 0x0083, 'TM', timeStr, 16),
    strTag(0x2050, 0x0020, 'CS', invert ? 'INVERSE' : 'IDENTITY', 16)
  ]);

  return {
    bytes: wrapPart10(SOP_CLASS_GSPS, sopUid, dataset),
    sopInstanceUid: sopUid,
    graphicCount: graphicObjects.length + textObjects.length
  };
}

/* ======================== Self Round-Trip Validator ======================== */

export function validateDicomRoundTrip(
  bytes: Uint8Array,
  expectedSopClassUid?: string
): { valid: boolean; sopClassUid: string; sopInstanceUid: string; modality: string; error?: string } {
  try {
    const ds = dicomParser.parseDicom(bytes);
    const sopClassUid = (ds.string('x00080016') || '').trim();
    const sopInstanceUid = (ds.string('x00080018') || '').trim();
    const modality = (ds.string('x00080060') || '').trim();
    const studyUid = (ds.string('x0020000d') || '').trim();
    const seriesUid = (ds.string('x0020000e') || '').trim();
    if (!sopClassUid || !sopInstanceUid || !studyUid || !seriesUid) {
      return { valid: false, sopClassUid, sopInstanceUid, modality, error: 'Faltan UIDs obligatorios.' };
    }
    if (expectedSopClassUid && sopClassUid !== expectedSopClassUid) {
      return {
        valid: false,
        sopClassUid,
        sopInstanceUid,
        modality,
        error: `SOPClassUID inesperado: ${sopClassUid} (esperado ${expectedSopClassUid}).`
      };
    }
    return { valid: true, sopClassUid, sopInstanceUid, modality };
  } catch (err) {
    return {
      valid: false,
      sopClassUid: '',
      sopInstanceUid: '',
      modality: '',
      error: err instanceof Error ? err.message : 'Error de parseo DICOM.'
    };
  }
}
