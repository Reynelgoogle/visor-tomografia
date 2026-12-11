import dicomParser from 'dicom-parser';
import { Decoder as JpegLosslessDecoder } from 'jpeg-lossless-decoder-js';
import type { DicomTagEntry, LoadedSeries, VolumeData, VolumeGeometry } from '../types/dicom';
import {
  computeSliceNormal,
  DEFAULT_IOP,
  describeTransferSyntax,
  formatDicomTime,
  inferStudyPhase
} from './dicomGeometry';
import { DICOM_TAG_NAMES, formatDicomTag } from './dicomTags';
import { maybeInflateDeflatedDicom } from './dicomCodecs';
import { parseDicomDir, resolveDicomDirFiles } from './dicomDirParser';
import { recordPerfMetric } from '../utils/perfMonitor';
import type { ImportQueueItem } from '../types/dicom';

/** Optional pluggable frame decoder hook for external codecs (e.g. OpenJPEG / JPEG-LS WASM). */
export type ExternalDicomFrameDecoder = (
  encodedFrame: Uint8Array,
  info: { rows: number; cols: number; bitsAllocated: number; bitsStored: number; transferSyntax: string }
) => Promise<{ bytes: Uint8Array; bitsAllocated: number; isBigEndian?: boolean }> | { bytes: Uint8Array; bitsAllocated: number; isBigEndian?: boolean };

const EXTERNAL_DECODERS = new Map<string, ExternalDicomFrameDecoder>();

export function registerDicomFrameDecoder(
  transferSyntaxUid: string,
  decoder: ExternalDicomFrameDecoder
): void {
  EXTERNAL_DECODERS.set(transferSyntaxUid.trim(), decoder);
}

interface ParsedFrameSlice {
  data: Float32Array;
  sopUid: string;
  ipp: number[];
  iop: number[];
  instance: number | null;
  sliceLocation: number | null;
  pixelSpacing: number[];
  hasPhysicalSpacing: boolean;
  sliceThickness: number | null;
  spacingBetween: number | null;
  gantryTiltDeg: number;
  patientPosition: string;
  windowCenter: number | null;
  windowWidth: number | null;
  rescaleSlope: number;
  rescaleIntercept: number;
  isMonochrome1: boolean;
  transferSyntax: string;
  rows: number;
  cols: number;
  studyUid: string;
  seriesUid: string;
  frameOfReferenceUid: string;
  seriesNumber: number;
  seriesDesc: string;
  modality: string;
  patient: string;
  patientId: string;
  studyDesc: string;
  studyDate: string;
  studyTime: string;
  acquisitionTime: string;
  institution: string;
  manufacturer: string;
  manufacturerModel: string;
  kvp: string;
  tubeCurrent: string;
  tags: DicomTagEntry[];
}

export interface DicomLoadProgress {
  phase: 'reading' | 'extracting' | 'parsing' | 'reconstructing';
  current: number;
  total: number;
  message: string;
}

export interface DicomLoadOptions {
  /** Called once as soon as the very first valid slice is parsed (progressive preview). */
  onPreviewSeries?: (preview: LoadedSeries) => void;
  /** Per-file queue status notifications for import queue UI. */
  onFileStatus?: (item: ImportQueueItem) => void;
}

export type DetectedCompanionKind = 'SEG' | 'SR' | 'RTSTRUCT' | 'GSPS' | 'KOS';

export interface DetectedCompanionFile {
  fileName: string;
  buffer: ArrayBuffer;
  kind: DetectedCompanionKind;
}

export interface DetectedEncapsulatedPdf {
  fileName: string;
  pdfBytes: Uint8Array;
  title: string;
}

export interface DicomLoadResult {
  series: LoadedSeries[];
  warnings: string[];
  fileCount: number;
  duplicateCount: number;
  aborted: boolean;
  dicomDirMatched?: number;
  dicomDirMissing?: number;
  parseMs?: number;
  reconstructMs?: number;
  companions?: DetectedCompanionFile[];
  encapsulatedPdfs?: DetectedEncapsulatedPdf[];
}

function parseMultiFloat(str?: string): number[] {
  if (!str) return [];
  return str
    .split('\\')
    .map((s) => parseFloat(s.trim()))
    .filter((n) => Number.isFinite(n));
}

function parseFirstFloat(str?: string): number | null {
  const arr = parseMultiFloat(str);
  return arr.length > 0 ? arr[0] : null;
}

function formatDicomDate(raw?: string): string {
  if (!raw) return '—';
  const clean = raw.trim();
  if (/^\d{8}$/.test(clean)) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  return clean;
}

/**
 * Decode DICOM RLE Lossless (Transfer Syntax 1.2.840.10008.1.2.5)
 * Implements DICOM PS3.5 Annex G PackBits RLE decoding.
 */
export function decodeRLEFrame(
  compressed: Uint8Array,
  rows: number,
  cols: number,
  bitsAllocated: number
): Uint8Array {
  if (compressed.byteLength < 64) {
    throw new Error('Cabecera RLE incompleta');
  }
  const dv = new DataView(compressed.buffer, compressed.byteOffset, compressed.byteLength);
  const numSegments = dv.getUint32(0, true);
  const pixelCount = rows * cols;
  const bytesPerSample = bitsAllocated > 8 ? 2 : 1;
  if (numSegments < bytesPerSample || numSegments > 15) {
    throw new Error(`Número de segmentos RLE inválido (${numSegments})`);
  }

  const out = new Uint8Array(pixelCount * bytesPerSample);
  const offsets: number[] = [];
  for (let i = 0; i < numSegments; i++) {
    offsets.push(dv.getUint32(4 + i * 4, true));
  }

  for (let seg = 0; seg < bytesPerSample; seg++) {
    const start = offsets[seg];
    const end = seg + 1 < numSegments ? offsets[seg + 1] : compressed.byteLength;
    let src = start;
    let dst = 0;
    // In DICOM RLE for 16-bit pixels: Segment 0 is MSB, Segment 1 is LSB.
    // Little-endian target expects LSB at byte 0 and MSB at byte 1.
    const byteLane = bytesPerSample === 2 ? (seg === 0 ? 1 : 0) : 0;

    while (src < end && dst < pixelCount) {
      const header = dv.getInt8(src++);
      if (header >= 0) {
        const count = header + 1;
        for (let k = 0; k < count && src < end && dst < pixelCount; k++) {
          out[dst * bytesPerSample + byteLane] = compressed[src++];
          dst++;
        }
      } else if (header > -128) {
        const count = -header + 1;
        const val = src < end ? compressed[src++] : 0;
        for (let k = 0; k < count && dst < pixelCount; k++) {
          out[dst * bytesPerSample + byteLane] = val;
          dst++;
        }
      }
      // header === -128 is a PackBits no-op
    }
  }
  return out;
}

/**
 * Decode JPEG Baseline (1.2.840.10008.1.2.4.50) via browser image decoder (8-bit).
 */
async function decodeJpegBaselineFrame(
  compressed: Uint8Array,
  rows: number,
  cols: number
): Promise<Uint8Array> {
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const blob = new Blob([copy.buffer], { type: 'image/jpeg' });
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('No se pudo crear contexto 2D para decodificar JPEG');
  }
  ctx.drawImage(bitmap, 0, 0, cols, rows);
  bitmap.close();
  const img = ctx.getImageData(0, 0, cols, rows).data;
  const out = new Uint8Array(rows * cols);
  for (let i = 0; i < out.length; i++) {
    const o = i * 4;
    out[i] = Math.round(0.299 * img[o] + 0.587 * img[o + 1] + 0.114 * img[o + 2]);
  }
  return out;
}

/**
 * Decode JPEG Lossless (1.2.840.10008.1.2.4.57 / .70) via jpeg-lossless-decoder-js.
 */
function decodeJpegLosslessFrame(compressed: Uint8Array): Uint8Array {
  const decoder = new JpegLosslessDecoder();
  const sliceBuf = new ArrayBuffer(compressed.byteLength);
  new Uint8Array(sliceBuf).set(compressed);
  const decoded = decoder.decode(sliceBuf, 0, sliceBuf.byteLength);
  return new Uint8Array(decoded.buffer, decoded.byteOffset, decoded.byteLength);
}

function extractTagEntries(dataSet: dicomParser.DataSet): DicomTagEntry[] {
  const entries: DicomTagEntry[] = [];
  const keys = Object.keys(dataSet.elements).sort();
  for (const key of keys) {
    if (key === 'x7fe00010') continue; // skip pixel data payload
    const el = dataSet.elements[key];
    if (!el || el.length > 512) continue;
    let value = '';
    try {
      const vr = el.vr || '';
      if (vr === 'US' && el.length >= 2) {
        value = String(dataSet.uint16(key) ?? '');
      } else if (vr === 'SS' && el.length >= 2) {
        value = String(dataSet.int16(key) ?? '');
      } else if (vr === 'UL' && el.length >= 4) {
        value = String(dataSet.uint32(key) ?? '');
      } else if (vr === 'SL' && el.length >= 4) {
        value = String(dataSet.int32(key) ?? '');
      } else if (vr === 'FL' && el.length >= 4) {
        value = String(dataSet.float(key) ?? '');
      } else if (vr === 'FD' && el.length >= 8) {
        value = String(dataSet.double(key) ?? '');
      } else if (!['OB', 'OW', 'OF', 'SQ', 'UN'].includes(vr)) {
        value = (dataSet.string(key) ?? '').replace(/[\0\s]+$/g, '');
      } else {
        value = `[${el.length} bytes]`;
      }
    } catch {
      value = '';
    }
    if (!value) continue;
    entries.push({
      tag: formatDicomTag(key),
      vr: el.vr || '—',
      name: DICOM_TAG_NAMES[key.toLowerCase()] || 'Private / Other Tag',
      value
    });
  }
  return entries;
}

/**
 * Converts raw integer pixel samples (8 or 16 bit) into modality-rescaled Float32Array (HU for CT).
 * Properly applies HighBit shift, BitsStored masking, two's-complement sign extension when
 * PixelRepresentation=1 and BitsStored < BitsAllocated, and preserves physical values for MONOCHROME1
 * (MONOCHROME1 visual inversion is handled at presentation VOI stage).
 */
export function samplesToFloat32(
  rawBytes: Uint8Array,
  pixelCount: number,
  bitsAllocated: number,
  bitsStored: number,
  highBit: number,
  pixelRepresentation: number,
  slope: number,
  intercept: number,
  isBigEndian: boolean,
  paddingValue: number | null = null
): Float32Array {
  const out = new Float32Array(pixelCount);
  const bpp = bitsAllocated > 8 ? 2 : 1;
  const effBitsStored = Math.max(1, Math.min(bpp * 8, bitsStored || bpp * 8));
  const effHighBit = Math.max(effBitsStored - 1, Math.min(bpp * 8 - 1, highBit ?? effBitsStored - 1));
  const shiftRight = effHighBit - (effBitsStored - 1);
  const needsBitMask = effBitsStored < bpp * 8 || shiftRight > 0;
  const mask = (1 << effBitsStored) - 1;
  const signBit = 1 << (effBitsStored - 1);
  const signExtend = 1 << effBitsStored;

  const isSigned = pixelRepresentation === 1;

  if (bpp === 2) {
    const len = Math.min(pixelCount, rawBytes.byteLength >> 1);
    const alignedLE = !isBigEndian && (rawBytes.byteOffset & 1) === 0;

    if (alignedLE && !needsBitMask && paddingValue === null) {
      const typed = isSigned
        ? new Int16Array(rawBytes.buffer, rawBytes.byteOffset, len)
        : new Uint16Array(rawBytes.buffer, rawBytes.byteOffset, len);
      if (slope === 1 && intercept === 0) {
        out.set(typed);
      } else {
        for (let i = 0; i < len; i++) {
          out[i] = typed[i] * slope + intercept;
        }
      }
      return out;
    }

    const dv = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    for (let i = 0; i < len; i++) {
      let val: number;
      if (needsBitMask) {
        const rawU = dv.getUint16(i * 2, !isBigEndian);
        const masked = (rawU >>> shiftRight) & mask;
        val = isSigned && (masked & signBit) !== 0 ? masked - signExtend : masked;
      } else {
        val = isSigned
          ? dv.getInt16(i * 2, !isBigEndian)
          : dv.getUint16(i * 2, !isBigEndian);
      }
      if (paddingValue !== null && val === paddingValue) {
        out[i] = isSigned ? -1024 : intercept;
      } else {
        out[i] = val * slope + intercept;
      }
    }
  } else {
    const len = Math.min(pixelCount, rawBytes.byteLength);
    for (let i = 0; i < len; i++) {
      let val = rawBytes[i];
      if (needsBitMask) {
        val = (val >>> shiftRight) & mask;
      }
      if (isSigned && (val & signBit) !== 0) {
        val -= signExtend;
      }
      if (paddingValue !== null && val === paddingValue) {
        out[i] = intercept;
      } else {
        out[i] = val * slope + intercept;
      }
    }
  }

  return out;
}

/**
 * Extracts optional per-frame Enhanced DICOM (5200,9230 / 5200,9229) geometry and rescale overrides.
 */
function readEnhancedFrameOverrides(
  dataSet: dicomParser.DataSet,
  frameIdx: number
): {
  ipp?: number[];
  iop?: number[];
  pixelSpacing?: number[];
  sliceThickness?: number | null;
  slope?: number;
  intercept?: number;
} {
  const result: {
    ipp?: number[];
    iop?: number[];
    pixelSpacing?: number[];
    sliceThickness?: number | null;
    slope?: number;
    intercept?: number;
  } = {};

  const applyGroup = (groupDs?: dicomParser.DataSet) => {
    if (!groupDs) return;
    const planePosSeq = groupDs.elements.x00209113;
    if (planePosSeq?.items?.[0]?.dataSet) {
      const ipp = parseMultiFloat(planePosSeq.items[0].dataSet.string('x00200032'));
      if (ipp.length === 3) result.ipp = ipp;
    }
    const planeOriSeq = groupDs.elements.x00209116;
    if (planeOriSeq?.items?.[0]?.dataSet) {
      const iop = parseMultiFloat(planeOriSeq.items[0].dataSet.string('x00200037'));
      if (iop.length === 6) result.iop = iop;
    }
    const pixMeasSeq = groupDs.elements.x00289110;
    if (pixMeasSeq?.items?.[0]?.dataSet) {
      const pds = pixMeasSeq.items[0].dataSet;
      const ps = parseMultiFloat(pds.string('x00280030'));
      if (ps.length === 2) result.pixelSpacing = ps;
      const st = parseFirstFloat(pds.string('x00180050'));
      if (st !== null) result.sliceThickness = st;
    }
    const pixValSeq = groupDs.elements.x00289145;
    if (pixValSeq?.items?.[0]?.dataSet) {
      const vds = pixValSeq.items[0].dataSet;
      const sl = parseFirstFloat(vds.string('x00281053'));
      const ic = parseFirstFloat(vds.string('x00281052'));
      if (sl !== null) result.slope = sl;
      if (ic !== null) result.intercept = ic;
    }
  };

  try {
    const shared = dataSet.elements.x52009229;
    if (shared?.items?.[0]?.dataSet) applyGroup(shared.items[0].dataSet);
    const perFrame = dataSet.elements.x52009230;
    if (perFrame?.items?.[frameIdx]?.dataSet) applyGroup(perFrame.items[frameIdx].dataSet);
  } catch {
    // Gracefully fall back to root-level tags
  }

  return result;
}

function samples3ColorToFloat32(
  rawBytes: Uint8Array,
  pixelCount: number,
  planarConfig: number,
  photometric: string
): Float32Array {
  const out = new Float32Array(pixelCount);
  const isYbr = photometric.startsWith('YBR');
  if (planarConfig === 1) {
    const planeSize = Math.min(pixelCount, Math.floor(rawBytes.byteLength / 3));
    for (let i = 0; i < planeSize; i++) {
      if (isYbr) {
        out[i] = rawBytes[i];
      } else {
        const r = rawBytes[i];
        const g = rawBytes[i + planeSize];
        const b = rawBytes[i + planeSize * 2];
        out[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      }
    }
  } else {
    const len = Math.min(pixelCount, Math.floor(rawBytes.byteLength / 3));
    for (let i = 0; i < len; i++) {
      const o = i * 3;
      if (isYbr) {
        out[i] = rawBytes[o];
      } else {
        out[i] = Math.round(0.299 * rawBytes[o] + 0.587 * rawBytes[o + 1] + 0.114 * rawBytes[o + 2]);
      }
    }
  }
  return out;
}

interface ParsedBufferOutcome {
  slices: ParsedFrameSlice[];
  duplicates: number;
  companionKind?: DetectedCompanionKind;
  encapsulatedPdf?: DetectedEncapsulatedPdf;
}

async function parseSingleDicomBuffer(
  buffer: ArrayBuffer,
  collectedTagSeries: Set<string>,
  seenSopUids: Set<string>,
  warnings: string[],
  fileName: string
): Promise<ParsedBufferOutcome> {
  const rawByteArray = new Uint8Array(buffer);
  if (rawByteArray.byteLength < 132) {
    throw new Error('Archivo demasiado pequeño para ser DICOM');
  }

  let byteArray: Uint8Array;
  try {
    byteArray = await maybeInflateDeflatedDicom(rawByteArray);
  } catch (err) {
    throw new Error(
      `No se pudo descomprimir Transfer Syntax Deflated: ${err instanceof Error ? err.message : 'error'}`
    );
  }

  let dataSet: dicomParser.DataSet;
  try {
    dataSet = dicomParser.parseDicom(byteArray);
  } catch (err) {
    throw new Error(err instanceof Error ? err.message : 'No es un archivo DICOM válido');
  }

  const sopClassUid = (dataSet.string('x00080016') || '').trim();
  const rootModality = (dataSet.string('x00080060') || '').trim().toUpperCase();

  if (sopClassUid === '1.2.840.10008.5.1.4.1.1.66.4' || rootModality === 'SEG') {
    return { slices: [], duplicates: 0, companionKind: 'SEG' };
  }
  if (sopClassUid === '1.2.840.10008.5.1.4.1.1.88.59' || rootModality === 'KO') {
    return { slices: [], duplicates: 0, companionKind: 'KOS' };
  }
  if (sopClassUid === '1.2.840.10008.5.1.4.1.1.481.3' || rootModality === 'RTSTRUCT') {
    return { slices: [], duplicates: 0, companionKind: 'RTSTRUCT' };
  }
  if (sopClassUid === '1.2.840.10008.5.1.4.1.1.11.1' || rootModality === 'PR') {
    return { slices: [], duplicates: 0, companionKind: 'GSPS' };
  }
  if (sopClassUid.startsWith('1.2.840.10008.5.1.4.1.1.88.') || rootModality === 'SR') {
    return { slices: [], duplicates: 0, companionKind: 'SR' };
  }
  if (sopClassUid === '1.2.840.10008.5.1.4.1.1.104.1') {
    const docEl = dataSet.elements.x00420011;
    if (docEl && docEl.length > 0) {
      const end = Math.min(byteArray.byteLength, docEl.dataOffset + docEl.length);
      const pdfBytes = byteArray.slice(docEl.dataOffset, end);
      const title = (dataSet.string('x00420010') || dataSet.string('x0008103e') || fileName).trim();
      return {
        slices: [],
        duplicates: 0,
        encapsulatedPdf: { fileName, pdfBytes, title }
      };
    }
    throw new Error('DICOM Encapsulated PDF sin contenido (0042,0011)');
  }

  const pixelEl = dataSet.elements.x7fe00010;
  if (!pixelEl) {
    throw new Error('Sin Pixel Data (7FE0,0010)');
  }

  const rows = dataSet.uint16('x00280010') ?? 0;
  const cols = dataSet.uint16('x00280011') ?? 0;
  if (!rows || !cols) {
    throw new Error('Faltan dimensiones Rows/Columns');
  }

  const samplesPerPixel = dataSet.uint16('x00280002') ?? 1;
  const planarConfig = dataSet.uint16('x00280006') ?? 0;
  const transferSyntax = (dataSet.string('x00020010') || '1.2.840.10008.1.2.1').trim();
  const isBigEndian = transferSyntax === '1.2.840.10008.1.2.2';
  const bitsAllocated = dataSet.uint16('x00280100') ?? 16;
  const bitsStored = dataSet.uint16('x00280101') ?? bitsAllocated;
  const highBit = dataSet.uint16('x00280102') ?? bitsStored - 1;
  const pixelRepresentation = dataSet.uint16('x00280103') ?? 0;
  const photometric = (dataSet.string('x00280004') || 'MONOCHROME2').trim().toUpperCase();
  const isMonochrome1 = photometric === 'MONOCHROME1';

  if (samplesPerPixel !== 1 && !(samplesPerPixel === 3 && bitsAllocated === 8)) {
    throw new Error(
      `Formato de píxel color no soportado (SamplesPerPixel=${samplesPerPixel}, Bits=${bitsAllocated})`
    );
  }
  if (samplesPerPixel === 3) {
    const colorNote = 'Imágenes color RGB (Secondary Capture) convertidas a luminancia para visualización 2D/3D.';
    if (!warnings.includes(colorNote)) warnings.push(colorNote);
  }

  // Optional PixelPaddingValue (0028,0120)
  let paddingValue: number | null = null;
  const padEl = dataSet.elements.x00280120;
  if (padEl && padEl.length >= 2) {
    paddingValue =
      pixelRepresentation === 1
        ? (dataSet.int16('x00280120') ?? null)
        : (dataSet.uint16('x00280120') ?? null);
  }

  const baseSlope = samplesPerPixel === 3 ? 1 : (parseFirstFloat(dataSet.string('x00281053')) ?? 1);
  const baseIntercept = samplesPerPixel === 3 ? 0 : (parseFirstFloat(dataSet.string('x00281052')) ?? 0);
  const numFrames = Math.max(1, dataSet.intString('x00280008') ?? 1);

  const pixelCount = rows * cols;
  const bpp = samplesPerPixel === 3 ? 3 : bitsAllocated > 8 ? 2 : 1;
  const frameBytes = pixelCount * bpp;

  const baseSopUid = (dataSet.string('x00080018') || '').trim();
  const baseIpp = parseMultiFloat(dataSet.string('x00200032'));
  const baseIop = parseMultiFloat(dataSet.string('x00200037'));
  const instanceRaw = dataSet.intString('x00200013');
  const instance = instanceRaw !== undefined && Number.isFinite(instanceRaw) ? instanceRaw : null;
  const sliceLocation = parseFirstFloat(dataSet.string('x00201041'));
  const basePixelSpacing = parseMultiFloat(dataSet.string('x00280030'));
  const imagerPixelSpacing = parseMultiFloat(dataSet.string('x00181164'));
  const effectiveBasePS = basePixelSpacing.length === 2 ? basePixelSpacing : imagerPixelSpacing;
  const hasPhysicalSpacingBase = effectiveBasePS.length === 2 && effectiveBasePS[0] > 0 && effectiveBasePS[1] > 0;

  const baseSliceThickness = parseFirstFloat(dataSet.string('x00180050'));
  const spacingBetween = parseFirstFloat(dataSet.string('x00180088'));
  const gantryTiltDeg = parseFirstFloat(dataSet.string('x00181120')) ?? 0;
  const patientPosition = (dataSet.string('x00185100') || 'HFS').trim();
  const windowCenter = parseFirstFloat(dataSet.string('x00281050'));
  const windowWidth = parseFirstFloat(dataSet.string('x00281051'));

  const studyUid = (dataSet.string('x0020000d') || 'default-study').trim();
  const seriesUid = (dataSet.string('x0020000e') || `${studyUid}-default-series`).trim();
  const frameOfReferenceUid = (dataSet.string('x00200052') || '').trim();
  const seriesNumber = dataSet.intString('x00200011') ?? 1;
  const seriesDesc = (dataSet.string('x0008103e') || 'Serie DICOM').trim();
  const modality = (dataSet.string('x00080060') || 'CT').trim().toUpperCase();
  const patient = (dataSet.string('x00100010') || 'Paciente anónimo').replace(/\^/g, ' ').trim();
  const patientId = (dataSet.string('x00100020') || '—').trim();
  const studyDesc = (dataSet.string('x00081030') || `${modality} · Estudio DICOM`).trim();
  const studyDate = formatDicomDate(dataSet.string('x00080020'));
  const studyTime = formatDicomTime(dataSet.string('x00080030'));
  const acquisitionTime = formatDicomTime(
    dataSet.string('x00080032') || dataSet.string('x00080031') || dataSet.string('x00080033')
  );
  const institution = (dataSet.string('x00080080') || '—').trim();
  const manufacturer = (dataSet.string('x00080070') || '—').trim();
  const manufacturerModel = (dataSet.string('x00081090') || '—').trim();
  const kvp = (dataSet.string('x00180060') || '').trim();
  const tubeCurrent = (dataSet.string('x00181151') || '').trim();

  // Extract tags once per unique series (fixes empty DICOM tags on secondary series)
  let tags: DicomTagEntry[] = [];
  if (!collectedTagSeries.has(seriesUid)) {
    collectedTagSeries.add(seriesUid);
    tags = extractTagEntries(dataSet);
  }

  const slices: ParsedFrameSlice[] = [];
  let duplicates = 0;

  if (pixelEl.encapsulatedPixelData) {
    let basicOffsetTable = pixelEl.basicOffsetTable;
    if (!basicOffsetTable || basicOffsetTable.length === 0) {
      try {
        basicOffsetTable = dicomParser.createJPEGBasicOffsetTable(dataSet, pixelEl);
      } catch {
        basicOffsetTable = [];
      }
    }

    for (let f = 0; f < numFrames; f++) {
      const frameSopUid = baseSopUid ? (numFrames > 1 ? `${baseSopUid}#${f}` : baseSopUid) : '';
      if (frameSopUid && seenSopUids.has(frameSopUid)) {
        duplicates++;
        continue;
      }

      let encodedFrame: Uint8Array;
      try {
        encodedFrame = dicomParser.readEncapsulatedImageFrame(
          dataSet,
          pixelEl,
          f,
          basicOffsetTable
        );
      } catch {
        if (f === 0 && pixelEl.items && pixelEl.items.length > 0) {
          encodedFrame = dicomParser.readEncapsulatedPixelDataFromFragments(
            dataSet,
            pixelEl,
            0,
            pixelEl.items.length
          );
        } else {
          throw new Error(`No se pudo leer el frame encapsulado #${f + 1}`);
        }
      }

      let rawBytes: Uint8Array;
      let decodedIsBigEndian = false;
      // CRITICAL FIX: pass bitsAllocated (8 or 16), NOT bytes-per-pixel (1 or 2)
      let decodedBitsAllocated = bitsAllocated;

      const extDecoder = EXTERNAL_DECODERS.get(transferSyntax);
      if (extDecoder) {
        const res = await extDecoder(encodedFrame, {
          rows,
          cols,
          bitsAllocated,
          bitsStored,
          transferSyntax
        });
        rawBytes = res.bytes;
        decodedBitsAllocated = res.bitsAllocated;
        decodedIsBigEndian = Boolean(res.isBigEndian);
      } else if (transferSyntax === '1.2.840.10008.1.2.5') {
        rawBytes = decodeRLEFrame(encodedFrame, rows, cols, bitsAllocated);
        decodedBitsAllocated = bitsAllocated;
        decodedIsBigEndian = false;
      } else if (
        transferSyntax === '1.2.840.10008.1.2.4.70' ||
        transferSyntax === '1.2.840.10008.1.2.4.57'
      ) {
        rawBytes = decodeJpegLosslessFrame(encodedFrame);
        decodedBitsAllocated = rawBytes.byteLength >= pixelCount * 2 ? 16 : 8;
        decodedIsBigEndian = false;
      } else if (transferSyntax === '1.2.840.10008.1.2.4.50') {
        rawBytes = await decodeJpegBaselineFrame(encodedFrame, rows, cols);
        decodedBitsAllocated = 8;
        decodedIsBigEndian = false;
      } else if (transferSyntax === '1.2.840.10008.1.2.4.51') {
        if (bitsStored > 8) {
          warnings.push(
            `${fileName}: JPEG Extended 12-bit (.51) decodificado a 8-bit por el navegador (pérdida de precisión HU).`
          );
        }
        rawBytes = await decodeJpegBaselineFrame(encodedFrame, rows, cols);
        decodedBitsAllocated = 8;
        decodedIsBigEndian = false;
      } else {
        throw new Error(
          `Transfer Syntax comprimida no soportada: ${describeTransferSyntax(transferSyntax)} (${transferSyntax}). Exporta en Uncompressed, JPEG Lossless o RLE.`
        );
      }

      const ov = numFrames > 1 ? readEnhancedFrameOverrides(dataSet, f) : {};
      const slope = ov.slope ?? baseSlope;
      const intercept = ov.intercept ?? baseIntercept;
      const ps = ov.pixelSpacing ?? effectiveBasePS;
      const effBitsStored = decodedBitsAllocated === 8 ? Math.min(8, bitsStored) : bitsStored;
      const effHighBit = decodedBitsAllocated === 8 ? Math.min(7, highBit) : highBit;

      const windowWidthEffectiveEnc = windowWidth ?? (samplesPerPixel === 3 ? 255 : null);
      const windowCenterEffectiveEnc = windowCenter ?? (samplesPerPixel === 3 ? 128 : null);

      const data =
        samplesPerPixel === 3 && rawBytes.byteLength >= pixelCount * 3
          ? samples3ColorToFloat32(
              rawBytes,
              pixelCount,
              transferSyntax === '1.2.840.10008.1.2.5' ? 1 : planarConfig,
              photometric
            )
          : samplesToFloat32(
              rawBytes,
              pixelCount,
              decodedBitsAllocated,
              effBitsStored,
              effHighBit,
              pixelRepresentation,
              slope,
              intercept,
              decodedIsBigEndian,
              paddingValue
            );

      if (frameSopUid) seenSopUids.add(frameSopUid);

      slices.push({
        data,
        sopUid: frameSopUid,
        ipp: ov.ipp ?? baseIpp,
        iop: ov.iop ?? baseIop,
        instance: instance !== null ? instance + f : f + 1,
        sliceLocation,
        pixelSpacing: ps,
        hasPhysicalSpacing: Boolean(ov.pixelSpacing) || hasPhysicalSpacingBase,
        sliceThickness: ov.sliceThickness ?? baseSliceThickness,
        spacingBetween,
        gantryTiltDeg,
        patientPosition,
        windowCenter: windowCenterEffectiveEnc,
        windowWidth: windowWidthEffectiveEnc,
        rescaleSlope: slope,
        rescaleIntercept: intercept,
        isMonochrome1,
        transferSyntax,
        rows,
        cols,
        studyUid,
        seriesUid,
        frameOfReferenceUid,
        seriesNumber,
        seriesDesc,
        modality,
        patient,
        patientId,
        studyDesc,
        studyDate,
        studyTime,
        acquisitionTime,
        institution,
        manufacturer,
        manufacturerModel,
        kvp,
        tubeCurrent,
        tags: f === 0 ? tags : []
      });
    }
  } else {
    const totalAvailable = Math.min(numFrames, Math.floor(pixelEl.length / frameBytes));
    if (totalAvailable < 1) {
      throw new Error('Pixel Data incompleto para las dimensiones especificadas');
    }

    for (let f = 0; f < totalAvailable; f++) {
      const frameSopUid = baseSopUid ? (numFrames > 1 ? `${baseSopUid}#${f}` : baseSopUid) : '';
      if (frameSopUid && seenSopUids.has(frameSopUid)) {
        duplicates++;
        continue;
      }

      const ov = numFrames > 1 ? readEnhancedFrameOverrides(dataSet, f) : {};
      const slope = ov.slope ?? baseSlope;
      const intercept = ov.intercept ?? baseIntercept;
      const ps = ov.pixelSpacing ?? effectiveBasePS;

      const windowWidthEffective = windowWidth ?? (samplesPerPixel === 3 ? 255 : null);
      const windowCenterEffective = windowCenter ?? (samplesPerPixel === 3 ? 128 : null);

      const start = pixelEl.dataOffset + f * frameBytes;
      const frameView = byteArray.subarray(start, start + frameBytes);
      const data =
        samplesPerPixel === 3
          ? samples3ColorToFloat32(frameView, pixelCount, planarConfig, photometric)
          : samplesToFloat32(
              frameView,
              pixelCount,
              bitsAllocated,
              bitsStored,
              highBit,
              pixelRepresentation,
              slope,
              intercept,
              isBigEndian,
              paddingValue
            );

      if (frameSopUid) seenSopUids.add(frameSopUid);

      // Classic multi-frame fallback: synthesize per-frame IPP along normal when no Enhanced 5200,9230 IPP exists
      let frameIpp = ov.ipp ?? baseIpp;
      if (numFrames > 1 && !ov.ipp && baseIpp.length === 3) {
        const dz = spacingBetween || baseSliceThickness || 1;
        const iopForFrame =
          ov.iop && ov.iop.length === 6 ? ov.iop : baseIop.length === 6 ? baseIop : DEFAULT_IOP;
        const norm = computeSliceNormal(iopForFrame);
        frameIpp = [
          baseIpp[0] + norm[0] * dz * f,
          baseIpp[1] + norm[1] * dz * f,
          baseIpp[2] + norm[2] * dz * f
        ];
      }

      slices.push({
        data,
        sopUid: frameSopUid,
        ipp: frameIpp,
        iop: ov.iop ?? baseIop,
        instance: instance !== null ? instance + f : f + 1,
        sliceLocation:
          sliceLocation !== null && numFrames > 1 && !ov.ipp
            ? sliceLocation + f * (spacingBetween || baseSliceThickness || 1)
            : sliceLocation,
        pixelSpacing: ps,
        hasPhysicalSpacing: Boolean(ov.pixelSpacing) || hasPhysicalSpacingBase,
        sliceThickness: ov.sliceThickness ?? baseSliceThickness,
        spacingBetween,
        gantryTiltDeg,
        patientPosition,
        windowCenter: windowCenterEffective,
        windowWidth: windowWidthEffective,
        rescaleSlope: slope,
        rescaleIntercept: intercept,
        isMonochrome1,
        transferSyntax,
        rows,
        cols,
        studyUid,
        seriesUid,
        frameOfReferenceUid,
        seriesNumber,
        seriesDesc,
        modality,
        patient,
        patientId,
        studyDesc,
        studyDate,
        studyTime,
        acquisitionTime,
        institution,
        manufacturer,
        manufacturerModel,
        kvp,
        tubeCurrent,
        tags: f === 0 ? tags : []
      });
    }
  }

  return { slices, duplicates };
}

function buildSeriesVolume(
  seriesUid: string,
  rawSlices: ParsedFrameSlice[],
  duplicateCount: number,
  warnings: string[]
): LoadedSeries | null {
  if (!rawSlices.length) return null;

  // Determine dominant rows x cols in case a scout/localizer slipped into same UID
  const dimCounts = new Map<string, number>();
  for (const s of rawSlices) {
    const key = `${s.cols}x${s.rows}`;
    dimCounts.set(key, (dimCounts.get(key) || 0) + 1);
  }
  let bestDim = '';
  let bestCount = 0;
  for (const [k, c] of dimCounts.entries()) {
    if (c > bestCount) {
      bestDim = k;
      bestCount = c;
    }
  }

  const slices = rawSlices.filter((s) => `${s.cols}x${s.rows}` === bestDim);
  if (slices.length < rawSlices.length) {
    warnings.push(
      `Serie ${rawSlices[0].seriesDesc}: se omitieron ${rawSlices.length - slices.length} corte(s) con matriz diferente.`
    );
  }

  const representativeTags = slices.find((s) => s.tags.length > 0)?.tags ?? [];
  const first = slices[0];
  const nx = first.cols;
  const ny = first.rows;
  const nz = slices.length;

  if (nx * ny * nz > 220_000_000) {
    warnings.push(
      `Serie ${first.seriesDesc} excede el límite de memoria (>220M vóxeles).`
    );
    return null;
  }

  const iopArr = first.iop.length === 6 ? first.iop : DEFAULT_IOP;
  const iop: [number, number, number, number, number, number] = [
    iopArr[0],
    iopArr[1],
    iopArr[2],
    iopArr[3],
    iopArr[4],
    iopArr[5]
  ];
  const normal = computeSliceNormal(iop);

  const project = (s: ParsedFrameSlice): number | null => {
    if (s.ipp.length === 3) {
      return s.ipp[0] * normal[0] + s.ipp[1] * normal[1] + s.ipp[2] * normal[2];
    }
    return s.sliceLocation;
  };

  const allHaveProj = slices.length > 1 && slices.every((s) => project(s) !== null);
  if (allHaveProj) {
    slices.sort((a, b) => (project(a) as number) - (project(b) as number));
  } else if (slices.length > 1 && slices.every((s) => s.instance !== null)) {
    slices.sort((a, b) => (a.instance as number) - (b.instance as number));
  }

  const orderedFirst = slices[0];
  const ps = orderedFirst.pixelSpacing.length === 2 ? orderedFirst.pixelSpacing : [1, 1];
  const spx = ps[1] > 0 ? ps[1] : 1;
  const spy = ps[0] > 0 ? ps[0] : 1;

  // Analyze true per-slice spacing along normal & detect irregular gaps
  let spz = orderedFirst.spacingBetween || orderedFirst.sliceThickness || spy;
  const slicePositions: number[] = new Array(nz);
  let irregularSpacing = false;
  let minGapMm = spz;
  let maxGapMm = spz;

  if (allHaveProj && nz > 1) {
    const gaps: number[] = [];
    for (let z = 0; z < nz; z++) {
      slicePositions[z] = project(slices[z]) as number;
      if (z > 0) {
        const g = Math.abs(slicePositions[z] - slicePositions[z - 1]);
        if (g > 1e-4) gaps.push(g);
      }
    }
    if (gaps.length > 0) {
      const sortedGaps = [...gaps].sort((a, b) => a - b);
      const medianGap = sortedGaps[Math.floor(sortedGaps.length / 2)];
      minGapMm = sortedGaps[0];
      maxGapMm = sortedGaps[sortedGaps.length - 1];
      spz = medianGap > 0.01 ? medianGap : spz;
      if (maxGapMm - minGapMm > Math.max(0.25, medianGap * 0.15)) {
        irregularSpacing = true;
        warnings.push(
          `Serie ${orderedFirst.seriesDesc}: espaciado irregular entre cortes (${minGapMm.toFixed(2)}–${maxGapMm.toFixed(2)} mm; mediana ${medianGap.toFixed(2)} mm).`
        );
      }
    }
  } else {
    for (let z = 0; z < nz; z++) slicePositions[z] = z * spz;
  }

  if (!(spz > 0)) spz = spy;

  if (Math.abs(orderedFirst.gantryTiltDeg) > 1.0) {
    warnings.push(
      `Serie ${orderedFirst.seriesDesc}: inclinación de gantry detectada (${orderedFirst.gantryTiltDeg.toFixed(1)}°).`
    );
  }

  // Decide between compact Int16Array (50% RAM!) and Float32Array without losing precision
  const canUseInt16 = slices.every(
    (s) =>
      Math.abs(s.rescaleSlope - Math.round(s.rescaleSlope)) < 1e-6 &&
      Math.abs(s.rescaleIntercept - Math.round(s.rescaleIntercept)) < 1e-6
  );

  let huMin = Infinity;
  let huMax = -Infinity;
  for (let z = 0; z < nz; z++) {
    const src = slices[z].data;
    for (let i = 0; i < src.length; i += 2) {
      const v = src[i];
      if (v < huMin) huMin = v;
      if (v > huMax) huMax = v;
    }
  }
  if (!Number.isFinite(huMin)) huMin = -1024;
  if (!Number.isFinite(huMax)) huMax = 1400;

  const useInt16 = canUseInt16 && huMin >= -32768 && huMax <= 32767;
  const volumeData = useInt16
    ? new Int16Array(nx * ny * nz)
    : new Float32Array(nx * ny * nz);

  const sopInstanceUids: string[] = new Array(nz);
  for (let z = 0; z < nz; z++) {
    const src = slices[z].data;
    if (useInt16) {
      const base = z * nx * ny;
      for (let i = 0; i < src.length; i++) volumeData[base + i] = Math.round(src[i]);
    } else {
      volumeData.set(src, z * nx * ny);
    }
    sopInstanceUids[z] = slices[z].sopUid;
    // Release per-slice Float32Array reference promptly for GC
    slices[z].data = new Float32Array(0);
  }

  let defaultWW = orderedFirst.windowWidth ?? undefined;
  let defaultWL = orderedFirst.windowCenter ?? undefined;
  if (defaultWW === undefined || defaultWL === undefined) {
    if (orderedFirst.modality === 'CT') {
      defaultWW = 350;
      defaultWL = 50;
    } else {
      defaultWW = Math.max(1, huMax - huMin);
      defaultWL = (huMax + huMin) / 2;
    }
  }

  const ipp0: [number, number, number] =
    orderedFirst.ipp.length === 3
      ? [orderedFirst.ipp[0], orderedFirst.ipp[1], orderedFirst.ipp[2]]
      : [0, 0, slicePositions[0] ?? 0];

  const geometry: VolumeGeometry = {
    iop,
    ipp0,
    normal,
    slicePositions,
    irregularSpacing,
    minGapMm,
    maxGapMm,
    gantryTiltDeg: orderedFirst.gantryTiltDeg,
    patientPosition: orderedFirst.patientPosition,
    hasPhysicalSpacing: orderedFirst.hasPhysicalSpacing,
    isMonochrome1: orderedFirst.isMonochrome1,
    rescaleSlope: orderedFirst.rescaleSlope,
    rescaleIntercept: orderedFirst.rescaleIntercept
  };

  const phaseLabel = inferStudyPhase(orderedFirst.seriesDesc, orderedFirst.modality);

  const volume: VolumeData = {
    id: `dicom-${seriesUid}-${Date.now()}`,
    nx,
    ny,
    nz,
    spx,
    spy,
    spz,
    data: volumeData,
    huMin,
    huMax,
    geometry,
    sopInstanceUids,
    meta: {
      patient: orderedFirst.patient,
      patientId: orderedFirst.patientId,
      study: orderedFirst.studyDesc,
      studyDate: orderedFirst.studyDate,
      studyTime: orderedFirst.studyTime,
      acquisitionTime: orderedFirst.acquisitionTime,
      series: orderedFirst.seriesDesc,
      modality: orderedFirst.modality,
      institution: orderedFirst.institution,
      manufacturer: orderedFirst.manufacturer,
      manufacturerModel: orderedFirst.manufacturerModel,
      kvp: orderedFirst.kvp ? `${orderedFirst.kvp} kVp` : '—',
      tubeCurrent: orderedFirst.tubeCurrent ? `${orderedFirst.tubeCurrent} mA` : '—',
      sliceThicknessMm: orderedFirst.sliceThickness ?? spz,
      transferSyntax: describeTransferSyntax(orderedFirst.transferSyntax),
      studyInstanceUid: orderedFirst.studyUid,
      seriesInstanceUid: seriesUid,
      frameOfReferenceUid: orderedFirst.frameOfReferenceUid || undefined,
      sopInstanceUidFirst: sopInstanceUids[0] || undefined,
      phaseLabel,
      defaultWW,
      defaultWL
    },
    tags: representativeTags
  };

  const patientKey = `${orderedFirst.patientId !== '—' ? orderedFirst.patientId : orderedFirst.patient}`.toLowerCase();

  return {
    seriesUid,
    seriesNumber: orderedFirst.seriesNumber,
    seriesDesc: orderedFirst.seriesDesc,
    modality: orderedFirst.modality,
    sliceCount: nz,
    rows: ny,
    cols: nx,
    patientKey,
    patientName: orderedFirst.patient,
    patientId: orderedFirst.patientId,
    studyUid: orderedFirst.studyUid,
    studyDesc: orderedFirst.studyDesc,
    studyDate: orderedFirst.studyDate,
    studyTime: orderedFirst.studyTime,
    acquisitionTime: orderedFirst.acquisitionTime,
    manufacturer: orderedFirst.manufacturer,
    manufacturerModel: orderedFirst.manufacturerModel,
    phaseLabel,
    transferSyntax: describeTransferSyntax(orderedFirst.transferSyntax),
    irregularSpacing,
    duplicateCount,
    volume
  };
}

/**
 * Streaming DICOM ingestion: reads and parses files sequentially (never holds all raw ArrayBuffers
 * in RAM at once), deduplicates by SOPInstanceUID, supports .zip archives and AbortSignal cancellation.
 */
export async function ingestDicomFiles(
  fileList: FileList | File[],
  onProgress?: (p: DicomLoadProgress) => void,
  signal?: AbortSignal,
  options?: DicomLoadOptions
): Promise<DicomLoadResult> {
  const tStart = performance.now();
  const rawFiles = Array.from(fileList || []);
  const warnings: string[] = [];

  // Optional real DICOMDIR indexing when included in selected folder/files
  let dicomDirMatched: number | undefined;
  let dicomDirMissing: number | undefined;
  const dicomDirFile = rawFiles.find((f) => f.name.toLowerCase() === 'dicomdir');

  let inputFiles = rawFiles.filter((f) => {
    const lower = f.name.toLowerCase();
    return lower !== 'dicomdir' && !lower.startsWith('.') && !lower.endsWith('.ds_store');
  });

  if (dicomDirFile) {
    try {
      const ddBuf = await dicomDirFile.arrayBuffer();
      const parsedDd = parseDicomDir(ddBuf);
      warnings.push(...parsedDd.warnings);
      if (parsedDd.imageCount > 0) {
        const resolved = resolveDicomDirFiles(parsedDd, inputFiles);
        inputFiles = resolved.orderedFiles;
        dicomDirMatched = resolved.matchedCount;
        dicomDirMissing = resolved.missingCount;
        if (resolved.missingCount > 0) {
          warnings.push(
            `DICOMDIR: ${resolved.matchedCount} archivo(s) resuelto(s), ${resolved.missingCount} referenciado(s) no encontrado(s).`
          );
        }
      }
    } catch {
      warnings.push('No se pudo leer el índice DICOMDIR; se importarán los archivos directamente.');
    }
  }

  if (!inputFiles.length) {
    return {
      series: [],
      warnings: ['No se seleccionaron archivos DICOM válidos.'],
      fileCount: 0,
      duplicateCount: 0,
      aborted: false,
      dicomDirMatched,
      dicomDirMissing
    };
  }

  const seriesMap = new Map<string, ParsedFrameSlice[]>();
  const seriesDupCounts = new Map<string, number>();
  const collectedTagSeries = new Set<string>();
  const seenSopUids = new Set<string>();
  const companions: DetectedCompanionFile[] = [];
  const encapsulatedPdfs: DetectedEncapsulatedPdf[] = [];
  let totalFilesProcessed = 0;
  let totalDuplicates = 0;
  let previewEmitted = false;

  const emitPreviewIfReady = (frame: ParsedFrameSlice) => {
    if (previewEmitted || !options?.onPreviewSeries) return;
    previewEmitted = true;
    try {
      const clone: ParsedFrameSlice = { ...frame, data: new Float32Array(frame.data) };
      const preview = buildSeriesVolume(frame.seriesUid, [clone], 0, []);
      if (preview) {
        recordPerfMetric('firstImageMs', performance.now() - tStart, `${preview.cols}x${preview.rows}`);
        options.onPreviewSeries(preview);
      }
    } catch {
      // Best-effort progressive preview
    }
  };

  const ingestOneBuffer = async (name: string, sizeBytes: number, buffer: ArrayBuffer) => {
    const itemId = `${totalFilesProcessed}-${name}`;
    totalFilesProcessed++;
    options?.onFileStatus?.({ id: itemId, fileName: name, sizeBytes, status: 'parsing' });
    try {
      const outcome = await parseSingleDicomBuffer(
        buffer,
        collectedTagSeries,
        seenSopUids,
        warnings,
        name
      );
      if (outcome.companionKind) {
        companions.push({ fileName: name, buffer, kind: outcome.companionKind });
        options?.onFileStatus?.({
          id: itemId,
          fileName: name,
          sizeBytes,
          status: 'done',
          message: `Objeto ${outcome.companionKind}`
        });
        return;
      }
      if (outcome.encapsulatedPdf) {
        encapsulatedPdfs.push(outcome.encapsulatedPdf);
        options?.onFileStatus?.({
          id: itemId,
          fileName: name,
          sizeBytes,
          status: 'done',
          message: 'PDF Encapsulado'
        });
        return;
      }
      const { slices, duplicates } = outcome;
      totalDuplicates += duplicates;
      for (const frame of slices) {
        const list = seriesMap.get(frame.seriesUid);
        if (list) list.push(frame);
        else seriesMap.set(frame.seriesUid, [frame]);
        if (duplicates > 0) {
          seriesDupCounts.set(frame.seriesUid, (seriesDupCounts.get(frame.seriesUid) || 0) + duplicates);
        }
        emitPreviewIfReady(frame);
      }
      options?.onFileStatus?.({
        id: itemId,
        fileName: name,
        sizeBytes,
        status: slices.length === 0 && duplicates > 0 ? 'duplicate' : 'done',
        message: slices.length > 1 ? `${slices.length} frames` : undefined
      });
    } catch (err) {
      const lower = name.toLowerCase();
      const isHelper = /\.(txt|pdf|html?|xml|json|ini|exe|dll|bat|inf|jpg|jpeg|png|bmp)$/.test(lower);
      const errMsg = err instanceof Error ? err.message : 'error de parseo';
      if (!isHelper) {
        warnings.push(`${name}: ${errMsg}`);
      }
      options?.onFileStatus?.({
        id: itemId,
        fileName: name,
        sizeBytes,
        status: isHelper ? 'skipped' : 'error',
        message: isHelper ? 'Archivo auxiliar omitido' : errMsg
      });
    }
  };

  for (let i = 0; i < inputFiles.length; i++) {
    if (signal?.aborted) {
      return {
        series: [],
        warnings: ['Carga cancelada por el usuario.'],
        fileCount: totalFilesProcessed,
        duplicateCount: totalDuplicates,
        aborted: true
      };
    }

    const file = inputFiles[i];
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.zip')) {
      onProgress?.({
        phase: 'extracting',
        current: i + 1,
        total: inputFiles.length,
        message: `Abriendo paquete ${file.name}…`
      });
      try {
        const { default: JSZip } = await import('jszip');
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        const entries = Object.values(zip.files).filter((e) => {
          const base = e.name.split('/').pop()?.toLowerCase() || '';
          return !e.dir && !base.startsWith('.') && base !== 'dicomdir';
        });
        for (let j = 0; j < entries.length; j++) {
          if (signal?.aborted) {
            return {
              series: [],
              warnings: ['Carga cancelada por el usuario.'],
              fileCount: totalFilesProcessed,
              duplicateCount: totalDuplicates,
              aborted: true
            };
          }
          if (j % 8 === 0 || j === entries.length - 1) {
            onProgress?.({
              phase: 'parsing',
              current: j + 1,
              total: entries.length,
              message: `Decodificando ${file.name}: ${j + 1} / ${entries.length}…`
            });
            await new Promise((r) => setTimeout(r, 0));
          }
          const buf = await entries[j].async('arraybuffer');
          await ingestOneBuffer(entries[j].name, buf.byteLength, buf);
        }
      } catch (err) {
        warnings.push(
          `${file.name}: error al leer ZIP (${err instanceof Error ? err.message : 'desconocido'})`
        );
      }
    } else {
      if (i % 8 === 0 || i === inputFiles.length - 1) {
        onProgress?.({
          phase: 'parsing',
          current: i + 1,
          total: inputFiles.length,
          message: `Decodificando cortes DICOM (${i + 1} / ${inputFiles.length})…`
        });
        await new Promise((r) => setTimeout(r, 0));
      }
      try {
        const buf = await file.arrayBuffer();
        await ingestOneBuffer(file.name, file.size, buf);
      } catch {
        warnings.push(`${file.name}: no se pudo leer el archivo`);
      }
    }
  }

  const parseMs = Math.round((performance.now() - tStart) * 10) / 10;
  recordPerfMetric('parseMs', parseMs, `${totalFilesProcessed} archivos`);

  if (totalDuplicates > 0) {
    warnings.unshift(`Se omitieron ${totalDuplicates} instancia(s) DICOM duplicada(s) (SOPInstanceUID).`);
  }

  onProgress?.({
    phase: 'reconstructing',
    current: 1,
    total: 1,
    message: 'Ordenando volúmenes 3D y verificando geometría espacial…'
  });
  await new Promise((r) => setTimeout(r, 0));

  const tRecon = performance.now();
  const seriesList: LoadedSeries[] = [];
  for (const [uid, list] of seriesMap.entries()) {
    const built = buildSeriesVolume(uid, list, seriesDupCounts.get(uid) || 0, warnings);
    if (built) seriesList.push(built);
  }
  const reconstructMs = Math.round((performance.now() - tRecon) * 10) / 10;
  recordPerfMetric('reconstructMs', reconstructMs, `${seriesList.length} series`);

  seriesList.sort((a, b) => b.sliceCount - a.sliceCount || a.seriesNumber - b.seriesNumber);

  return {
    series: seriesList,
    warnings,
    fileCount: totalFilesProcessed,
    duplicateCount: totalDuplicates,
    aborted: false,
    dicomDirMatched,
    dicomDirMissing,
    parseMs,
    reconstructMs,
    companions,
    encapsulatedPdfs
  };
}
