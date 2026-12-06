import JSZip from 'jszip';
import type {
  AngleMeasurement,
  AnonymizationProfile,
  CobbAngleMeasurement,
  HuProbe,
  LengthMeasurement,
  LoadedSeries,
  Plane2D,
  RecistMeasurement,
  RoiMeasurement,
  ShutterBox,
  TextAnnotation,
  VolumeData
} from '../types/dicom';
import {
  genDicomUid,
  SOP_CLASS_CT,
  SOP_CLASS_MR,
  SOP_CLASS_PT,
  TS_EXPLICIT_VR_LE
} from './dicomWriter';
import { SOP_CLASS_ENCAPSULATED_PDF } from './dicomCompanionReader';
import { applyAnonymizationProfile } from '../utils/securityCrypto';
import { buildDicomSecondaryCapture } from '../utils/reportGenerator';

const SOP_CLASS_MEDIA_STORAGE_DIR = '1.2.840.10008.1.3.10';

/* ==================== Low-level Explicit VR Little Endian encoders ==================== */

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

function tagUS(g: number, e: number, v: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v & 0xffff, true);
  return tagShort(g, e, 'US', b);
}

function tagUL(g: number, e: number, v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0, true);
  return tagShort(g, e, 'UL', b);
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

function wrapPart10(sopClassUid: string, sopInstanceUid: string, dataset: Uint8Array): Uint8Array {
  const fmiBody = concatBytes([
    tagLong(0x0002, 0x0001, 'OB', new Uint8Array([0x00, 0x01])),
    tagShort(0x0002, 0x0002, 'UI', strBytes(sopClassUid, 0x00)),
    tagShort(0x0002, 0x0003, 'UI', strBytes(sopInstanceUid, 0x00)),
    tagShort(0x0002, 0x0010, 'UI', strBytes(TS_EXPLICIT_VR_LE, 0x00)),
    tagShort(0x0002, 0x0012, 'UI', strBytes('1.2.826.0.1.3680043.8.498.1', 0x00))
  ]);
  const preamble = new Uint8Array(132);
  preamble.set([0x44, 0x49, 0x43, 0x4d], 128);
  return concatBytes([preamble, tagUL(0x0002, 0x0000, fmiBody.length), fmiBody, dataset]);
}

/* ==================== 1. Axial Slice DICOM Part 10 Encoder ==================== */

function isPixelMaskedByShutter(
  x: number,
  y: number,
  z: number,
  shutters: ShutterBox[]
): boolean {
  for (const s of shutters) {
    if (s.view !== 'axial') continue;
    if (!s.applyAllSlices && s.slice !== z) continue;
    const minU = Math.min(s.u1, s.u2);
    const maxU = Math.max(s.u1, s.u2);
    const minV = Math.min(s.v1, s.v2);
    const maxV = Math.max(s.v1, s.v2);
    if (x >= minU && x <= maxU && y >= minV && y <= maxV) return true;
  }
  return false;
}

export function buildAxialSliceDicom(params: {
  volume: VolumeData;
  sliceIndex: number;
  studyUid: string;
  seriesUid: string;
  sopInstanceUid: string;
  seriesNumber: number;
  anonymize: boolean;
  anonymizationProfile: AnonymizationProfile;
  shutters?: ShutterBox[];
  maskFillHu?: number;
}): Uint8Array {
  const {
    volume,
    sliceIndex,
    studyUid,
    seriesUid,
    sopInstanceUid,
    seriesNumber,
    anonymize,
    anonymizationProfile,
    shutters = [],
    maskFillHu = -1024
  } = params;
  const { nx, ny, spx, spy, spz } = volume;
  const meta = applyAnonymizationProfile(volume.meta, anonymize, anonymizationProfile);
  const sopClass =
    meta.modality === 'MR' ? SOP_CLASS_MR : meta.modality === 'PT' ? SOP_CLASS_PT : SOP_CLASS_CT;

  // Compute physical IPP/IOP
  const geom = volume.geometry;
  const iop = geom?.iop;
  const rowCos = iop ? [iop[0], iop[1], iop[2]] : [1, 0, 0];
  const colCos = iop ? [iop[3], iop[4], iop[5]] : [0, 1, 0];
  const sliceNorm = geom?.normal ?? [0, 0, 1];
  const origin = geom?.ipp0 ?? [0, 0, 0];
  const ipp = [
    origin[0] + sliceIndex * spz * sliceNorm[0],
    origin[1] + sliceIndex * spz * sliceNorm[1],
    origin[2] + sliceIndex * spz * sliceNorm[2]
  ];

  // Signed 16-bit representation with RescaleSlope=1, RescaleIntercept=0 (lossless for integer HU)
  const sliceSize = nx * ny;
  const zOff = sliceIndex * sliceSize;
  const pixBytes = new Uint8Array(sliceSize * 2);
  const pixDv = new DataView(pixBytes.buffer);
  const activeShutters = shutters.filter(
    (s) => s.view === 'axial' && (s.applyAllSlices || s.slice === sliceIndex)
  );

  for (let y = 0; y < ny; y++) {
    const rOff = y * nx;
    for (let x = 0; x < nx; x++) {
      const rawHu =
        activeShutters.length > 0 && isPixelMaskedByShutter(x, y, sliceIndex, activeShutters)
          ? maskFillHu
          : volume.data[zOff + rOff + x];
      const clamped = Math.max(-32768, Math.min(32767, Math.round(rawHu)));
      pixDv.setInt16((rOff + x) * 2, clamped, true);
    }
  }

  const dataset = concatBytes([
    tagShort(0x0008, 0x0005, 'CS', strBytes('ISO_IR 192')),
    tagShort(0x0008, 0x0008, 'CS', strBytes('DERIVED\\SECONDARY\\AXIAL')),
    tagShort(0x0008, 0x0016, 'UI', strBytes(sopClass, 0x00)),
    tagShort(0x0008, 0x0018, 'UI', strBytes(sopInstanceUid, 0x00)),
    tagShort(0x0008, 0x0020, 'DA', strBytes((meta.studyDate || '20260101').slice(0, 8))),
    tagShort(0x0008, 0x0030, 'TM', strBytes((meta.studyTime || '000000').slice(0, 16))),
    tagShort(0x0008, 0x0060, 'CS', strBytes((meta.modality || 'CT').slice(0, 16))),
    tagShort(0x0008, 0x0070, 'LO', strBytes((meta.manufacturer || 'VisorTomografia').slice(0, 64))),
    tagShort(0x0008, 0x0080, 'LO', strBytes((meta.institution || '').slice(0, 64))),
    tagShort(0x0008, 0x1030, 'LO', strBytes((meta.study || 'Estudio DICOM').slice(0, 64))),
    tagShort(0x0008, 0x103e, 'LO', strBytes((meta.series || 'Serie').slice(0, 64))),
    tagShort(0x0010, 0x0010, 'PN', strBytes((meta.patient || 'ANONIMO').slice(0, 64))),
    tagShort(0x0010, 0x0020, 'LO', strBytes((meta.patientId || 'ANON').slice(0, 64))),
    tagShort(0x0018, 0x0050, 'DS', strBytes(spz.toFixed(4))),
    tagShort(0x0018, 0x0088, 'DS', strBytes(spz.toFixed(4))),
    tagShort(0x0020, 0x000d, 'UI', strBytes(studyUid, 0x00)),
    tagShort(0x0020, 0x000e, 'UI', strBytes(seriesUid, 0x00)),
    tagShort(0x0020, 0x0011, 'IS', strBytes(String(seriesNumber))),
    tagShort(0x0020, 0x0013, 'IS', strBytes(String(sliceIndex + 1))),
    tagShort(
      0x0020,
      0x0032,
      'DS',
      strBytes(`${ipp[0].toFixed(4)}\\${ipp[1].toFixed(4)}\\${ipp[2].toFixed(4)}`)
    ),
    tagShort(
      0x0020,
      0x0037,
      'DS',
      strBytes(
        `${rowCos[0].toFixed(6)}\\${rowCos[1].toFixed(6)}\\${rowCos[2].toFixed(6)}\\${colCos[0].toFixed(6)}\\${colCos[1].toFixed(6)}\\${colCos[2].toFixed(6)}`
      )
    ),
    tagShort(0x0020, 0x0052, 'UI', strBytes(meta.frameOfReferenceUid || genDicomUid(9), 0x00)),
    tagShort(0x0020, 0x1041, 'DS', strBytes((sliceIndex * spz).toFixed(4))),
    tagUS(0x0028, 0x0002, 1), // SamplesPerPixel
    tagShort(0x0028, 0x0004, 'CS', strBytes('MONOCHROME2')),
    tagUS(0x0028, 0x0010, ny), // Rows
    tagUS(0x0028, 0x0011, nx), // Columns
    tagShort(0x0028, 0x0030, 'DS', strBytes(`${spy.toFixed(5)}\\${spx.toFixed(5)}`)),
    tagUS(0x0028, 0x0100, 16), // BitsAllocated
    tagUS(0x0028, 0x0101, 16), // BitsStored
    tagUS(0x0028, 0x0102, 15), // HighBit
    tagUS(0x0028, 0x0103, 1),  // PixelRepresentation = signed
    tagShort(0x0028, 0x1050, 'DS', strBytes(String(Math.round(meta.defaultWL ?? 40)))),
    tagShort(0x0028, 0x1051, 'DS', strBytes(String(Math.round(meta.defaultWW ?? 400)))),
    tagShort(0x0028, 0x1052, 'DS', strBytes('0')),
    tagShort(0x0028, 0x1053, 'DS', strBytes('1')),
    tagShort(0x0028, 0x1054, 'LO', strBytes(meta.modality === 'CT' ? 'HU' : 'US')),
    tagLong(0x7fe0, 0x0010, 'OW', pixBytes)
  ]);

  return wrapPart10(sopClass, sopInstanceUid, dataset);
}

/* ==================== 2. DICOMDIR Binary Writer ==================== */

export interface DicomDirManifestItem {
  relPathBackslash: string; // e.g. 'DICOM\\S001\\IM0001.DCM'
  sopClassUid: string;
  sopInstanceUid: string;
  instanceNumber: number;
}

export interface DicomDirSeriesManifest {
  seriesUid: string;
  seriesNumber: number;
  modality: string;
  seriesDesc: string;
  images: DicomDirManifestItem[];
}

export function buildDicomDirBytes(params: {
  patientName: string;
  patientId: string;
  studyUid: string;
  studyDate: string;
  studyDesc: string;
  series: DicomDirSeriesManifest[];
  fileSetId?: string;
}): Uint8Array {
  const records: Uint8Array[] = [];

  // PATIENT record
  records.push(
    sqItem([
      tagUL(0x0004, 0x1400, 0),
      tagUS(0x0004, 0x1410, 0xffff),
      tagUL(0x0004, 0x1420, 0),
      tagShort(0x0004, 0x1430, 'CS', strBytes('PATIENT')),
      tagShort(0x0010, 0x0010, 'PN', strBytes((params.patientName || 'ANONIMO').slice(0, 64))),
      tagShort(0x0010, 0x0020, 'LO', strBytes((params.patientId || 'ANON').slice(0, 64)))
    ])
  );

  // STUDY record
  records.push(
    sqItem([
      tagUL(0x0004, 0x1400, 0),
      tagUS(0x0004, 0x1410, 0xffff),
      tagUL(0x0004, 0x1420, 0),
      tagShort(0x0004, 0x1430, 'CS', strBytes('STUDY')),
      tagShort(0x0008, 0x0020, 'DA', strBytes((params.studyDate || '20260101').slice(0, 8))),
      tagShort(0x0008, 0x1030, 'LO', strBytes((params.studyDesc || 'Estudio DICOM').slice(0, 64))),
      tagShort(0x0020, 0x000d, 'UI', strBytes(params.studyUid, 0x00))
    ])
  );

  for (const ser of params.series) {
    records.push(
      sqItem([
        tagUL(0x0004, 0x1400, 0),
        tagUS(0x0004, 0x1410, 0xffff),
        tagUL(0x0004, 0x1420, 0),
        tagShort(0x0004, 0x1430, 'CS', strBytes('SERIES')),
        tagShort(0x0008, 0x0060, 'CS', strBytes((ser.modality || 'CT').slice(0, 16))),
        tagShort(0x0008, 0x103e, 'LO', strBytes((ser.seriesDesc || 'Serie').slice(0, 64))),
        tagShort(0x0020, 0x000e, 'UI', strBytes(ser.seriesUid, 0x00)),
        tagShort(0x0020, 0x0011, 'IS', strBytes(String(ser.seriesNumber)))
      ])
    );
    for (const img of ser.images) {
      records.push(
        sqItem([
          tagUL(0x0004, 0x1400, 0),
          tagUS(0x0004, 0x1410, 0xffff),
          tagUL(0x0004, 0x1420, 0),
          tagShort(0x0004, 0x1430, 'CS', strBytes('IMAGE')),
          tagShort(0x0004, 0x1500, 'CS', strBytes(img.relPathBackslash)),
          tagShort(0x0004, 0x1510, 'UI', strBytes(img.sopClassUid, 0x00)),
          tagShort(0x0004, 0x1511, 'UI', strBytes(img.sopInstanceUid, 0x00)),
          tagShort(0x0004, 0x1512, 'UI', strBytes(TS_EXPLICIT_VR_LE, 0x00)),
          tagShort(0x0020, 0x0013, 'IS', strBytes(String(img.instanceNumber)))
        ])
      );
    }
  }

  const dataset = concatBytes([
    tagShort(0x0004, 0x1130, 'CS', strBytes((params.fileSetId || 'VISOR_TOMO').slice(0, 16))),
    tagUL(0x0004, 0x1200, 0),
    tagUL(0x0004, 0x1202, 0),
    tagUS(0x0004, 0x1212, 0),
    tagLong(0x0004, 0x1220, 'SQ', concatBytes(records))
  ]);

  return wrapPart10(SOP_CLASS_MEDIA_STORAGE_DIR, genDicomUid(77), dataset);
}

/* ==================== 3. Full Study ZIP + DICOMDIR Exporter ==================== */

export async function exportStudyDicomDirZip(params: {
  seriesList: LoadedSeries[];
  anonymize: boolean;
  anonymizationProfile: AnonymizationProfile;
  applyShutters?: boolean;
  shutters?: ShutterBox[];
  activeSeriesUid?: string;
  includeXmlAnnotations?: string;
  onProgress?: (pct: number, msg: string) => void;
  signal?: AbortSignal;
}): Promise<{ blob: Blob; sliceCount: number; seriesCount: number; dicomDirBytes: Uint8Array }> {
  const {
    seriesList,
    anonymize,
    anonymizationProfile,
    applyShutters = false,
    shutters = [],
    activeSeriesUid,
    includeXmlAnnotations,
    onProgress,
    signal
  } = params;

  if (seriesList.length === 0) {
    throw new Error('No hay series seleccionadas para exportar.');
  }

  const zip = new JSZip();
  const primaryMeta = applyAnonymizationProfile(
    seriesList[0].volume.meta,
    anonymize,
    anonymizationProfile
  );
  const outStudyUid = primaryMeta.studyInstanceUid || genDicomUid(100);
  const totalSlices = seriesList.reduce((acc, s) => acc + s.volume.nz, 0);
  let doneSlices = 0;

  const dirSeries: DicomDirSeriesManifest[] = [];

  for (let sIdx = 0; sIdx < seriesList.length; sIdx++) {
    if (signal?.aborted) throw new Error('Exportación cancelada.');
    const ser = seriesList[sIdx];
    const serFolder = `S${String(sIdx + 1).padStart(3, '0')}`;
    const serMeta = applyAnonymizationProfile(ser.volume.meta, anonymize, anonymizationProfile);
    const outSeriesUid = serMeta.seriesInstanceUid || genDicomUid(200 + sIdx);
    const sopClass =
      serMeta.modality === 'MR'
        ? SOP_CLASS_MR
        : serMeta.modality === 'PT'
          ? SOP_CLASS_PT
          : SOP_CLASS_CT;
    const useShutters =
      applyShutters && (!activeSeriesUid || ser.seriesUid === activeSeriesUid) ? shutters : [];

    const images: DicomDirManifestItem[] = [];
    for (let z = 0; z < ser.volume.nz; z++) {
      if (signal?.aborted) throw new Error('Exportación cancelada.');
      const fileName = `IM${String(z + 1).padStart(4, '0')}.DCM`;
      const sopUid = anonymize
        ? `${outSeriesUid}.${z + 1}`
        : ser.volume.sopInstanceUids?.[z] || `${outSeriesUid}.${z + 1}`;
      const dcmBytes = buildAxialSliceDicom({
        volume: ser.volume,
        sliceIndex: z,
        studyUid: outStudyUid,
        seriesUid: outSeriesUid,
        sopInstanceUid: sopUid,
        seriesNumber: ser.seriesNumber || sIdx + 1,
        anonymize,
        anonymizationProfile,
        shutters: useShutters
      });
      zip.file(`DICOM/${serFolder}/${fileName}`, dcmBytes);
      images.push({
        relPathBackslash: `DICOM\\${serFolder}\\${fileName}`,
        sopClassUid: sopClass,
        sopInstanceUid: sopUid,
        instanceNumber: z + 1
      });
      doneSlices++;
      if (z % 8 === 0 || z === ser.volume.nz - 1) {
        onProgress?.(
          Math.min(85, Math.round((doneSlices / Math.max(1, totalSlices)) * 85)),
          `Codificando serie ${sIdx + 1}/${seriesList.length} · corte ${z + 1}/${ser.volume.nz}`
        );
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    dirSeries.push({
      seriesUid: outSeriesUid,
      seriesNumber: ser.seriesNumber || sIdx + 1,
      modality: serMeta.modality || 'CT',
      seriesDesc: serMeta.series || ser.seriesDesc || `Serie ${sIdx + 1}`,
      images
    });
  }

  const dicomDirBytes = buildDicomDirBytes({
    patientName: primaryMeta.patient || 'ANONIMO',
    patientId: primaryMeta.patientId || 'ANON',
    studyUid: outStudyUid,
    studyDate: primaryMeta.studyDate || '20260101',
    studyDesc: primaryMeta.study || 'Estudio DICOM',
    series: dirSeries
  });
  zip.file('DICOMDIR', dicomDirBytes);

  if (includeXmlAnnotations) {
    zip.file('ANNOTATIONS.xml', includeXmlAnnotations);
  }

  zip.file(
    'LEEME.txt',
    [
      'Paquete DICOM exportado por Visor de Tomografia',
      `Fecha: ${new Date().toISOString()}`,
      `Anonimizado: ${anonymize ? `Si (perfil ${anonymizationProfile})` : 'No'}`,
      `Series: ${seriesList.length} · Cortes: ${doneSlices}`,
      'Incluye indice DICOMDIR compatible con visores DICOM estandar (Weasis, RadiAnt, Horos, OsiriX).'
    ].join('\n')
  );

  onProgress?.(90, 'Comprimiendo archivo ZIP…');
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 3 }
  });
  onProgress?.(100, 'Paquete ZIP listo.');

  return { blob, sliceCount: doneSlices, seriesCount: seriesList.length, dicomDirBytes };
}

/* ==================== 4. Dicomizer (PDF -> Encapsulated PDF DICOM & PNG/JPEG -> SC) ==================== */

export function buildEncapsulatedPdfDicom(params: {
  pdfBytes: Uint8Array;
  patientName: string;
  patientId: string;
  studyDesc: string;
  documentTitle: string;
  studyUid?: string;
}): { bytes: Uint8Array; sopInstanceUid: string } {
  const sopUid = genDicomUid(501);
  const serUid = genDicomUid(502);
  const studyUid = params.studyUid || genDicomUid(503);
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const hms = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

  // DICOM even-length padding for OB
  const paddedPdf =
    params.pdfBytes.byteLength % 2 === 0
      ? params.pdfBytes
      : concatBytes([params.pdfBytes, new Uint8Array([0x00])]);

  const dataset = concatBytes([
    tagShort(0x0008, 0x0005, 'CS', strBytes('ISO_IR 192')),
    tagShort(0x0008, 0x0016, 'UI', strBytes(SOP_CLASS_ENCAPSULATED_PDF, 0x00)),
    tagShort(0x0008, 0x0018, 'UI', strBytes(sopUid, 0x00)),
    tagShort(0x0008, 0x0020, 'DA', strBytes(ymd)),
    tagShort(0x0008, 0x0023, 'DA', strBytes(ymd)),
    tagShort(0x0008, 0x0030, 'TM', strBytes(hms)),
    tagShort(0x0008, 0x0033, 'TM', strBytes(hms)),
    tagShort(0x0008, 0x0060, 'CS', strBytes('DOC')),
    tagShort(0x0008, 0x0064, 'CS', strBytes('SD')),
    tagShort(0x0008, 0x0070, 'LO', strBytes('Visor de Tomografia Dicomizer')),
    tagShort(0x0008, 0x1030, 'LO', strBytes((params.studyDesc || 'Documento Clinico').slice(0, 64))),
    tagShort(0x0008, 0x103e, 'LO', strBytes((params.documentTitle || 'PDF Encapsulado').slice(0, 64))),
    tagShort(0x0010, 0x0010, 'PN', strBytes((params.patientName || 'ANONIMO').slice(0, 64))),
    tagShort(0x0010, 0x0020, 'LO', strBytes((params.patientId || 'ANON').slice(0, 64))),
    tagShort(0x0020, 0x000d, 'UI', strBytes(studyUid, 0x00)),
    tagShort(0x0020, 0x000e, 'UI', strBytes(serUid, 0x00)),
    tagShort(0x0020, 0x0011, 'IS', strBytes('990')),
    tagShort(0x0020, 0x0013, 'IS', strBytes('1')),
    tagShort(0x0028, 0x0301, 'CS', strBytes('YES')),
    tagShort(0x0042, 0x0010, 'ST', strBytes((params.documentTitle || 'Informe PDF').slice(0, 64))),
    tagLong(0x0042, 0x0011, 'OB', paddedPdf),
    tagShort(0x0042, 0x0012, 'LO', strBytes('application/pdf'))
  ]);

  return { bytes: wrapPart10(SOP_CLASS_ENCAPSULATED_PDF, sopUid, dataset), sopInstanceUid: sopUid };
}

export function buildImageDicomized(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  patientName: string;
  patientId: string;
  studyDesc: string;
  seriesDesc: string;
}): Uint8Array {
  const pseudoMeta = {
    patient: params.patientName || 'ANONIMO',
    patientId: params.patientId || 'ANON',
    study: params.studyDesc || 'Imagen Dicomizada',
    studyDate: new Date().toISOString().slice(0, 10).replace(/-/g, ''),
    series: params.seriesDesc || 'Captura Externa',
    modality: 'OT',
    institution: 'Visor de Tomografia',
    manufacturer: 'Dicomizer',
    kvp: '',
    tubeCurrent: ''
  };
  return buildDicomSecondaryCapture(
    params.rgba,
    params.width,
    params.height,
    pseudoMeta,
    false,
    params.seriesDesc || 'Imagen Dicomizada'
  );
}

/* ==================== 5. Weasis-Style XML Annotations Export & Safe Import ==================== */

function xmlEsc(v: string | number | boolean | undefined): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface XmlAnnotationsBundle {
  seriesUid: string;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  cobbAngles: CobbAngleMeasurement[];
  recistMeasures: RecistMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  shutterBoxes: ShutterBox[];
}

export function exportAnnotationsToXml(bundle: XmlAnnotationsBundle): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<presentation schema="visor-tomo-xml-1.0" seriesUid="${xmlEsc(bundle.seriesUid)}" exportedAt="${xmlEsc(new Date().toISOString())}">`
  ];

  for (const l of bundle.lengths) {
    lines.push(
      `  <length view="${xmlEsc(l.view)}" slice="${l.slice}" u1="${l.u1}" v1="${l.v1}" u2="${l.u2}" v2="${l.v2}" mm="${l.mm.toFixed(3)}" label="${xmlEsc(l.label)}" />`
    );
  }
  for (const a of bundle.angles) {
    lines.push(
      `  <angle view="${xmlEsc(a.view)}" slice="${a.slice}" u1="${a.u1}" v1="${a.v1}" u2="${a.u2}" v2="${a.v2}" u3="${a.u3}" v3="${a.v3}" deg="${a.deg.toFixed(2)}" label="${xmlEsc(a.label)}" />`
    );
  }
  for (const c of bundle.cobbAngles) {
    lines.push(
      `  <cobb view="${xmlEsc(c.view)}" slice="${c.slice}" a1u="${c.a1.u}" a1v="${c.a1.v}" a2u="${c.a2.u}" a2v="${c.a2.v}" b1u="${c.b1.u}" b1v="${c.b1.v}" b2u="${c.b2.u}" b2v="${c.b2.v}" deg="${c.deg.toFixed(2)}" label="${xmlEsc(c.label)}" />`
    );
  }
  for (const r of bundle.recistMeasures) {
    lines.push(
      `  <recist view="${xmlEsc(r.view)}" slice="${r.slice}" l1u="${r.l1.u}" l1v="${r.l1.v}" l2u="${r.l2.u}" l2v="${r.l2.v}" longMm="${r.longMm.toFixed(2)}" s1u="${r.s1.u}" s1v="${r.s1.v}" s2u="${r.s2.u}" s2v="${r.s2.v}" shortMm="${r.shortMm.toFixed(2)}" label="${xmlEsc(r.label)}" />`
    );
  }
  for (const roi of bundle.rois) {
    lines.push(
      `  <roi view="${xmlEsc(roi.view)}" slice="${roi.slice}" shape="${xmlEsc(roi.shape)}" u1="${roi.u1}" v1="${roi.v1}" u2="${roi.u2}" v2="${roi.v2}" mean="${roi.mean}" stdDev="${roi.stdDev}" min="${roi.min}" max="${roi.max}" count="${roi.count}" areaMm="${roi.areaMm}" perimeterMm="${roi.perimeterMm}" />`
    );
  }
  for (const p of bundle.probes) {
    lines.push(
      `  <probe view="${xmlEsc(p.view)}" slice="${p.slice}" u="${p.u}" v="${p.v}" x="${p.x}" y="${p.y}" z="${p.z}" hu="${p.hu}" label="${xmlEsc(p.label)}" />`
    );
  }
  for (const t of bundle.textAnnotations) {
    lines.push(
      `  <text view="${xmlEsc(t.view)}" slice="${t.slice}" kind="${xmlEsc(t.kind)}" u1="${t.u1}" v1="${t.v1}"${
        t.u2 !== undefined ? ` u2="${t.u2}"` : ''
      }${t.v2 !== undefined ? ` v2="${t.v2}"` : ''} label="${xmlEsc(t.label)}" color="${xmlEsc(t.color)}" />`
    );
  }
  for (const s of bundle.shutterBoxes) {
    lines.push(
      `  <shutter view="${xmlEsc(s.view)}" slice="${s.slice}" allSlices="${s.applyAllSlices ? '1' : '0'}" u1="${s.u1}" v1="${s.v1}" u2="${s.u2}" v2="${s.v2}" label="${xmlEsc(s.label)}" />`
    );
  }

  lines.push('</presentation>');
  return lines.join('\n');
}

function unescXml(raw: string): string {
  return raw
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function parseAttrs(tagText: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tagText)) !== null) {
    out[m[1]] = unescXml(m[2]);
  }
  return out;
}

function safePlane(v: string | undefined): Plane2D {
  return v === 'coronal' || v === 'sagital' ? v : 'axial';
}

function numAttr(a: Record<string, string>, k: string, fallback = 0): number {
  const n = Number.parseFloat(a[k] ?? '');
  return Number.isFinite(n) ? n : fallback;
}

/** Pure regex/whitelist XML parser (works identically in browser & Node, immune to XXE/DTD injection). */
export function importAnnotationsFromXml(
  xmlText: string,
  startId = 1000
): Omit<XmlAnnotationsBundle, 'seriesUid'> & { totalImported: number } {
  if (/<!DOCTYPE|<!ENTITY/i.test(xmlText)) {
    throw new Error('Documento XML rechazado por contener declaraciones DOCTYPE/ENTITY no permitidas.');
  }
  let seq = startId;
  const lengths: LengthMeasurement[] = [];
  const angles: AngleMeasurement[] = [];
  const cobbAngles: CobbAngleMeasurement[] = [];
  const recistMeasures: RecistMeasurement[] = [];
  const rois: RoiMeasurement[] = [];
  const probes: HuProbe[] = [];
  const textAnnotations: TextAnnotation[] = [];
  const shutterBoxes: ShutterBox[] = [];

  const elemRe = /<(length|angle|cobb|recist|roi|probe|text|shutter)\s+([^/>]+?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = elemRe.exec(xmlText)) !== null) {
    const tag = m[1];
    const a = parseAttrs(m[2]);
    const view = safePlane(a.view);
    const slice = Math.max(0, Math.round(numAttr(a, 'slice', 0)));
    if (tag === 'length') {
      lengths.push({
        id: seq++,
        view,
        slice,
        u1: numAttr(a, 'u1'),
        v1: numAttr(a, 'v1'),
        u2: numAttr(a, 'u2'),
        v2: numAttr(a, 'v2'),
        mm: numAttr(a, 'mm'),
        label: a.label || undefined
      });
    } else if (tag === 'angle') {
      angles.push({
        id: seq++,
        view,
        slice,
        u1: numAttr(a, 'u1'),
        v1: numAttr(a, 'v1'),
        u2: numAttr(a, 'u2', numAttr(a, 'uv')),
        v2: numAttr(a, 'v2', numAttr(a, 'vv')),
        u3: numAttr(a, 'u3', numAttr(a, 'u2')),
        v3: numAttr(a, 'v3', numAttr(a, 'v2')),
        deg: numAttr(a, 'deg'),
        label: a.label || undefined
      });
    } else if (tag === 'cobb') {
      cobbAngles.push({
        id: seq++,
        view,
        slice,
        a1: { u: numAttr(a, 'a1u'), v: numAttr(a, 'a1v') },
        a2: { u: numAttr(a, 'a2u'), v: numAttr(a, 'a2v') },
        b1: { u: numAttr(a, 'b1u'), v: numAttr(a, 'b1v') },
        b2: { u: numAttr(a, 'b2u'), v: numAttr(a, 'b2v') },
        deg: numAttr(a, 'deg'),
        label: a.label || undefined
      });
    } else if (tag === 'recist') {
      recistMeasures.push({
        id: seq++,
        view,
        slice,
        l1: { u: numAttr(a, 'l1u'), v: numAttr(a, 'l1v') },
        l2: { u: numAttr(a, 'l2u'), v: numAttr(a, 'l2v') },
        longMm: numAttr(a, 'longMm'),
        s1: { u: numAttr(a, 's1u'), v: numAttr(a, 's1v') },
        s2: { u: numAttr(a, 's2u'), v: numAttr(a, 's2v') },
        shortMm: numAttr(a, 'shortMm'),
        label: a.label || undefined
      });
    } else if (tag === 'roi') {
      const shape =
        a.shape === 'rect' || a.shape === 'circle' || a.shape === 'polygon' ? a.shape : 'ellipse';
      rois.push({
        id: seq++,
        view,
        slice,
        shape,
        u1: numAttr(a, 'u1'),
        v1: numAttr(a, 'v1'),
        u2: numAttr(a, 'u2'),
        v2: numAttr(a, 'v2'),
        mean: numAttr(a, 'mean'),
        stdDev: numAttr(a, 'stdDev'),
        min: numAttr(a, 'min'),
        max: numAttr(a, 'max'),
        count: Math.round(numAttr(a, 'count')),
        areaMm: numAttr(a, 'areaMm'),
        perimeterMm: numAttr(a, 'perimeterMm')
      });
    } else if (tag === 'probe') {
      const pu = numAttr(a, 'u');
      const pv = numAttr(a, 'v');
      probes.push({
        id: seq++,
        view,
        slice,
        u: pu,
        v: pv,
        x: Math.round(numAttr(a, 'x', pu)),
        y: Math.round(numAttr(a, 'y', pv)),
        z: Math.round(numAttr(a, 'z', slice)),
        hu: numAttr(a, 'hu'),
        label: a.label || undefined
      });
    } else if (tag === 'text') {
      const kind = a.kind === 'arrow' || a.kind === 'marker' ? a.kind : 'text';
      textAnnotations.push({
        id: seq++,
        view,
        slice,
        kind,
        u1: numAttr(a, 'u1', numAttr(a, 'u')),
        v1: numAttr(a, 'v1', numAttr(a, 'v')),
        u2: a.u2 !== undefined ? numAttr(a, 'u2') : undefined,
        v2: a.v2 !== undefined ? numAttr(a, 'v2') : undefined,
        label: a.label || a.text || '',
        color: a.color || '#F472B6'
      });
    } else if (tag === 'shutter') {
      shutterBoxes.push({
        id: seq++,
        view,
        slice,
        applyAllSlices: a.allSlices === '1',
        u1: numAttr(a, 'u1'),
        v1: numAttr(a, 'v1'),
        u2: numAttr(a, 'u2'),
        v2: numAttr(a, 'v2'),
        label: a.label || undefined
      });
    }
  }

  const totalImported =
    lengths.length +
    angles.length +
    cobbAngles.length +
    recistMeasures.length +
    rois.length +
    probes.length +
    textAnnotations.length +
    shutterBoxes.length;

  return {
    lengths,
    angles,
    cobbAngles,
    recistMeasures,
    rois,
    probes,
    textAnnotations,
    shutterBoxes,
    totalImported
  };
}
