import { describe, expect, it } from 'vitest';
import dicomParser from 'dicom-parser';
import { decodeRLEFrame, samplesToFloat32 } from '../dicom/dicomLoader';
import {
  computeSliceNormal,
  DEFAULT_IOP,
  getDisplayMeta,
  getDisplayTags,
  getPlaneOrientationLabels,
  groupSeriesHierarchy,
  patientLPSToVoxel,
  voxelToPatientLPS
} from '../dicom/dicomGeometry';
import {
  computePolygonRoiStats,
  computeRoiStats,
  extractMprSliceHU
} from '../utils/mprEngine';
import {
  createSegmentationMask,
  exportSegmentToBinarySTL,
  paintMaskBrush2D,
  recomputeSegmentStats,
  runRegionGrowing3D,
  runThresholdSegmentation3D
} from '../utils/segmentationEngine';
import { computeEllipsoidVolumeMl, computeUreterPathLengthMm } from '../utils/storagePersistence';
import { splitMultipartRelated, validateDicomWebUrl } from '../utils/dicomWebClient';
import { buildDicomSecondaryCapture } from '../utils/reportGenerator';
import type { LoadedSeries, StudyMeta, VolumeData } from '../types/dicom';

function makeTestVolume(
  nx: number,
  ny: number,
  nz: number,
  fill: (x: number, y: number, z: number) => number,
  opts?: {
    spx?: number;
    spy?: number;
    spz?: number;
    slicePositions?: number[];
    iop?: [number, number, number, number, number, number];
    ipp0?: [number, number, number];
    patientPosition?: string;
  }
): VolumeData {
  const data = new Float32Array(nx * ny * nz);
  let huMin = Infinity;
  let huMax = -Infinity;
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const v = fill(x, y, z);
        data[z * nx * ny + y * nx + x] = v;
        if (v < huMin) huMin = v;
        if (v > huMax) huMax = v;
      }
    }
  }
  const spx = opts?.spx ?? 1;
  const spy = opts?.spy ?? 1;
  const spz = opts?.spz ?? 1;
  const iop = opts?.iop ?? DEFAULT_IOP;
  const normal = computeSliceNormal(iop);
  const slicePositions =
    opts?.slicePositions ?? Array.from({ length: nz }, (_, i) => i * spz);

  return {
    id: 'test-vol',
    nx,
    ny,
    nz,
    spx,
    spy,
    spz,
    data,
    huMin,
    huMax,
    meta: {
      patient: 'DOE^JOHN',
      patientId: 'PAT-12345',
      study: 'TC Abdomen',
      studyDate: '2026-01-15',
      series: 'Venosa 2mm',
      modality: 'CT',
      institution: 'Hospital Prueba',
      manufacturer: 'SIEMENS',
      kvp: '120 kVp',
      tubeCurrent: '200 mA',
      sliceThicknessMm: spz,
      studyInstanceUid: '1.2.826.0.1.3680043.8.498.100',
      seriesInstanceUid: '1.2.826.0.1.3680043.8.498.200',
      defaultWW: 400,
      defaultWL: 40,
      isSynthetic: false
    },
    tags: [
      { tag: '(0010,0010)', vr: 'PN', name: 'PatientName', value: 'DOE^JOHN' },
      { tag: '(0010,0020)', vr: 'LO', name: 'PatientID', value: 'PAT-12345' },
      { tag: '(0008,0060)', vr: 'CS', name: 'Modality', value: 'CT' }
    ],
    geometry: {
      iop,
      ipp0: opts?.ipp0 ?? [0, 0, 0],
      normal,
      slicePositions,
      irregularSpacing: Boolean(opts?.slicePositions),
      minGapMm: spz,
      maxGapMm: spz,
      gantryTiltDeg: 0,
      patientPosition: opts?.patientPosition ?? 'HFS',
      hasPhysicalSpacing: true,
      isMonochrome1: false,
      rescaleSlope: 1,
      rescaleIntercept: 0
    }
  };
}

/** Encodes literal bytes using PackBits RLE (DICOM PS3.5 Annex G) */
function encodePackBitsLiteral(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length + 1);
  out[0] = bytes.length - 1; // 0..127 -> copy n+1 literal bytes
  out.set(bytes, 1);
  return out;
}

describe('Phase 1: DICOM pixel decoding & geometry', () => {
  it('decodes 16-bit DICOM RLE Lossless (high-byte / low-byte segments) into exact HU', () => {
    // 4 pixels (2x2): raw uint16 stored values [0, 1024, 1524, 3024] -> HU with intercept -1024: [-1024, 0, 500, 2000]
    const samples = [0, 1024, 1524, 3024];
    const highBytes = new Uint8Array(samples.map((s) => (s >> 8) & 0xff));
    const lowBytes = new Uint8Array(samples.map((s) => s & 0xff));
    const seg0 = encodePackBitsLiteral(highBytes);
    const seg1 = encodePackBitsLiteral(lowBytes);

    const frame = new Uint8Array(64 + seg0.length + seg1.length);
    const dv = new DataView(frame.buffer);
    dv.setUint32(0, 2, true); // 2 RLE segments for 16-bit
    dv.setUint32(4, 64, true);
    dv.setUint32(8, 64 + seg0.length, true);
    frame.set(seg0, 64);
    frame.set(seg1, 64 + seg0.length);

    const decoded = decodeRLEFrame(frame, 2, 2, 16);
    expect(decoded.byteLength).toBe(8);

    const hu = samplesToFloat32(decoded, 4, 16, 16, 15, 0, 1, -1024, false);
    expect(Array.from(hu)).toEqual([-1024, 0, 500, 2000]);
  });

  it('masks BitsStored=12, HighBit=11 unsigned & signed values and handles PixelPaddingValue', () => {
    // Unsigned 12-bit with upper overlay garbage bits (0xF000)
    const rawU = new Uint8Array(6);
    const dvU = new DataView(rawU.buffer);
    dvU.setUint16(0, 0xf000 | 1024, true);
    dvU.setUint16(2, 0xa000 | 2024, true);
    dvU.setUint16(4, 0x0000 | 4095, true); // padding value
    const outU = samplesToFloat32(rawU, 3, 16, 12, 11, 0, 1, -1024, false, 4095);
    expect(outU[0]).toBe(0);
    expect(outU[1]).toBe(1000);
    expect(outU[2]).toBeLessThanOrEqual(-1024);

    // Signed 12-bit two's complement: -100 in 12 bits is 4096 - 100 = 3996 (0x0F9C), with overlay 0x5000
    const rawS = new Uint8Array(4);
    const dvS = new DataView(rawS.buffer);
    dvS.setUint16(0, 0x5000 | 0x0f9c, true); // -100
    dvS.setUint16(2, 0x7000 | 0x00fa, true); // +250
    const outS = samplesToFloat32(rawS, 2, 16, 12, 11, 1, 2, 10, false);
    expect(outS[0]).toBe(-190); // -100 * 2 + 10
    expect(outS[1]).toBe(510);  // 250 * 2 + 10
  });

  it('computes plane orientation labels dynamically across IOP & flips/rot90', () => {
    const hfsVol = makeTestVolume(8, 8, 8, () => 0);
    const ax = getPlaneOrientationLabels(hfsVol, 'axial', false, false, 0);
    expect(ax).toEqual({ oriT: 'A', oriB: 'P', oriL: 'R', oriR: 'L' });

    const axFlipped = getPlaneOrientationLabels(hfsVol, 'axial', true, false, 0);
    expect(axFlipped.oriL).toBe('L');
    expect(axFlipped.oriR).toBe('R');

    const axRot90 = getPlaneOrientationLabels(hfsVol, 'axial', false, false, 1);
    expect(axRot90).toEqual({ oriT: 'R', oriR: 'A', oriB: 'L', oriL: 'P' });

    const cor = getPlaneOrientationLabels(hfsVol, 'coronal', false, false, 0);
    expect(cor.oriT).toBe('H');
    expect(cor.oriB).toBe('F');
  });

  it('roundtrips voxelToPatientLPS and patientLPSToVoxel with irregular slicePositions', () => {
    const slicePositions = [0, 1.5, 4.0, 9.0, 12.0];
    const vol = makeTestVolume(16, 16, 5, () => 0, {
      spx: 0.75,
      spy: 0.5,
      spz: 3.0,
      ipp0: [-100, -50, 20],
      slicePositions
    });

    const lps = voxelToPatientLPS(vol, 10, 8, 3);
    expect(lps[0]).toBeCloseTo(-100 + 7.5, 4);
    expect(lps[1]).toBeCloseTo(-50 + 4.0, 4);
    expect(lps[2]).toBeCloseTo(20 + 9.0, 4);

    const vox = patientLPSToVoxel(vol, lps);
    expect(vox.inBounds).toBe(true);
    expect(vox.x).toBeCloseTo(10, 3);
    expect(vox.y).toBeCloseTo(8, 3);
    expect(vox.z).toBeCloseTo(3, 3);
  });

  it('groups series hierarchically, detects multiphase CT, and anonymizes PHI', () => {
    const v1 = makeTestVolume(4, 4, 4, () => 0);
    const makeSeries = (uid: string, desc: string, phase: string): LoadedSeries => ({
      seriesUid: uid,
      seriesNumber: 1,
      seriesDesc: desc,
      modality: 'CT',
      sliceCount: 4,
      rows: 4,
      cols: 4,
      patientKey: 'PAT-12345',
      patientName: 'DOE^JOHN',
      patientId: 'PAT-12345',
      studyUid: '1.2.3.4',
      studyDesc: 'Uro-TC',
      studyDate: '2026-01-15',
      studyTime: '10:00:00',
      acquisitionTime: '10:01:00',
      manufacturer: 'SIEMENS',
      manufacturerModel: 'SOMATOM',
      phaseLabel: phase,
      transferSyntax: '1.2.840.10008.1.2.1',
      irregularSpacing: false,
      duplicateCount: 0,
      volume: v1
    });

    const tree = groupSeriesHierarchy([
      makeSeries('s1', 'Sin contraste', 'Simple / Sin contraste'),
      makeSeries('s2', 'Fase excretora 7min', 'Excretora / Tardía')
    ]);
    expect(tree).toHaveLength(1);
    expect(tree[0].studies).toHaveLength(1);
    expect(tree[0].studies[0].isMultiphase).toBe(true);

    const anonMeta = getDisplayMeta(v1.meta, true);
    expect(anonMeta.patient).not.toContain('DOE');
    expect(anonMeta.patientId).not.toContain('12345');

    const anonTags = getDisplayTags(v1.tags, true);
    const pnTag = anonTags.find((t) => t.tag === '(0010,0010)');
    expect(pnTag?.value).not.toContain('DOE');
  });
});

describe('Phase 2 & 3: MPR engine, Welford ROI, perimeter & histogram', () => {
  it('computes numerically stable Welford stdDev on large constant offset', () => {
    // Values alternating 1_000_000 and 1_000_002 -> exact mean = 1_000_001, stdDev = 1.0
    const vol = makeTestVolume(10, 10, 2, (x) => (x % 2 === 0 ? 1_000_000 : 1_000_002));
    const slice = extractMprSliceHU(vol, 'axial', { x: 5, y: 5, z: 0 }, 'thin', 1, 0);
    const roi = computeRoiStats(slice, vol, 'axial', 0, 1, 'rect', 0, 0, 9, 9);
    expect(roi.count).toBe(100);
    expect(roi.mean).toBeCloseTo(1_000_001, 4);
    expect(roi.stdDev).toBeCloseTo(1.0, 4);
    expect(roi.perimeterMm).toBeCloseTo(40, 4);
    expect(roi.areaMm).toBeCloseTo(100, 4);
    const histSum = roi.histogram!.bins.reduce((a, b) => a + b, 0);
    expect(histSum).toBe(roi.count);
  });

  it('computes polygon ROI area, perimeter, and exact histogram bin sum', () => {
    const vol = makeTestVolume(20, 20, 2, (x, y) => x * 10 + y, { spx: 0.5, spy: 0.5 });
    const slice = extractMprSliceHU(vol, 'axial', { x: 10, y: 10, z: 0 }, 'thin', 1, 0);
    const pts = [
      { u: 4, v: 4 },
      { u: 12, v: 4 },
      { u: 12, v: 12 },
      { u: 4, v: 12 }
    ];
    const poly = computePolygonRoiStats(slice, vol, 'axial', 0, 2, pts);
    expect(poly.perimeterMm).toBeCloseTo(4 * 8 * 0.5, 3);
    expect(poly.count).toBeGreaterThan(40);
    expect(poly.histogram!.bins.reduce((a, b) => a + b, 0)).toBe(poly.count);
  });

  it('supports 2-axis oblique MPR and irregular Z coronal resampling without NaN', () => {
    const vol = makeTestVolume(
      12,
      12,
      6,
      (x, y, z) => z * 100 + y * 5 + x,
      { slicePositions: [0, 1, 2, 6, 10, 15] }
    );
    const cor = extractMprSliceHU(vol, 'coronal', { x: 6, y: 6, z: 3 }, 'thin', 1, 0, undefined, 0, 'linear');
    expect(cor.length).toBe(12 * 6);
    expect(cor.every((v) => Number.isFinite(v))).toBe(true);

    const obl = extractMprSliceHU(vol, 'axial', { x: 6, y: 6, z: 3 }, 'thin', 1, 20, undefined, -15, 'linear');
    expect(obl.length).toBe(12 * 12);
    expect(obl.every((v) => Number.isFinite(v))).toBe(true);
  });
});

describe('Phase 5 & 6: Urology math, segmentation & binary STL export', () => {
  it('computes ellipsoid volume (L×W×H×π/6 / 1000) and ureteral polyline length', () => {
    // Sphere diameter 20mm -> V = 4/3 * pi * 10^3 mm^3 = 4.18879 mL
    expect(computeEllipsoidVolumeMl(20, 20, 20)).toBeCloseTo(4.1888, 3);
    const isoVol = makeTestVolume(16, 16, 16, () => 0, { spx: 1, spy: 1, spz: 1 });
    const len = computeUreterPathLengthMm(
      [
        { id: '1', side: 'Derecho', x: 0, y: 0, z: 0, label: 'UPU' },
        { id: '2', side: 'Derecho', x: 3, y: 4, z: 0, label: 'Medio' },
        { id: '3', side: 'Derecho', x: 3, y: 4, z: 12, label: 'UUV' }
      ],
      isoVol,
      'Derecho'
    );
    expect(len).toBeCloseTo(17, 4);
  });

  it('runs region growing, threshold segmentation, manual brush and exports valid binary STL', () => {
    // 16x16x16 volume (1mm isotropic) with a 4x4x4 dense calculus block (64 voxels = 0.064 mL) at 900..1100 HU
    const vol = makeTestVolume(16, 16, 16, (x, y, z) =>
      x >= 6 && x < 10 && y >= 6 && y < 10 && z >= 6 && z < 10 ? 900 + (x - 6) * 50 : -100
    );
    const mask = createSegmentationMask(vol);

    const grow = runRegionGrowing3D(vol, mask, {
      seedX: 7,
      seedY: 7,
      seedZ: 7,
      segmentId: 1,
      toleranceHU: 300,
      minHU: 250,
      maxHU: 3000,
      maxRadiusMm: 20
    });
    expect(grow.voxelCount).toBe(64);
    expect(grow.volumeMl).toBeCloseTo(0.064, 5);
    expect(grow.maxHU).toBe(1050);

    const stl = exportSegmentToBinarySTL(vol, mask, 1, { smoothIterations: 1 });
    expect(stl.triangleCount).toBeGreaterThan(0);
    expect(stl.buffer.byteLength).toBe(84 + stl.triangleCount * 50);
    const dv = new DataView(stl.buffer);
    expect(dv.getUint32(80, true)).toBe(stl.triangleCount);

    // Threshold segmentation into segment 2
    const thr = runThresholdSegmentation3D(vol, mask, 2, 850, 1200, {
      xMin: 0,
      xMax: 1,
      yMin: 0,
      yMax: 1,
      zMin: 0,
      zMax: 1
    });
    expect(thr.voxelCount).toBe(64);

    // Manual 2D brush into segment 3
    const painted = paintMaskBrush2D(vol, mask, 'axial', 2, 3, 3, 1.5, 3, false);
    expect(painted).toBeGreaterThan(0);
    const stats3 = recomputeSegmentStats(vol, mask, 3);
    expect(stats3.voxelCount).toBe(painted);
  });
});

describe('Phase 4 & 7: DICOM Secondary Capture export & DICOMweb client utilities', () => {
  it('builds a valid DICOM Part 10 Secondary Capture parsed cleanly by dicomParser', () => {
    const w = 8;
    const h = 6;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = i * 3;
      rgba[i * 4 + 1] = 128;
      rgba[i * 4 + 2] = 255 - i;
      rgba[i * 4 + 3] = 255;
    }
    const meta: StudyMeta = {
      patient: 'PEREZ^MARIA',
      patientId: '998877',
      study: 'Uro-TC',
      studyDate: '2026-03-01',
      series: 'Axial',
      modality: 'CT',
      institution: 'Clinica Central',
      manufacturer: 'GE',
      kvp: '120 kVp',
      tubeCurrent: '180 mA',
      sliceThicknessMm: 1.25,
      studyInstanceUid: '1.2.840.113619.2.55.1',
      defaultWW: 400,
      defaultWL: 40,
      isSynthetic: false
    };

    const dcmBytes = buildDicomSecondaryCapture(rgba, w, h, meta, false);
    const ds = dicomParser.parseDicom(dcmBytes);
    expect(ds.string('x00080016')).toBe('1.2.840.10008.5.1.4.1.1.7');
    expect(ds.uint16('x00280010')).toBe(h);
    expect(ds.uint16('x00280011')).toBe(w);
    expect(ds.string('x00100010')).toContain('PEREZ');
    const pixEl = ds.elements.x7fe00010;
    expect(pixEl).toBeDefined();
    expect(pixEl.length).toBe(w * h * 3);

    const anonDcm = buildDicomSecondaryCapture(rgba, w, h, meta, true);
    const dsAnon = dicomParser.parseDicom(anonDcm);
    expect(dsAnon.string('x00100010')).not.toContain('PEREZ');
  });

  it('validates DICOMweb URLs strictly and splits multipart/related binary payloads', () => {
    expect(validateDicomWebUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateDicomWebUrl('file:///etc/passwd').ok).toBe(false);
    const valid = validateDicomWebUrl('https://pacs.example.org/dicom-web/');
    expect(valid.ok).toBe(true);

    const enc = new TextEncoder();
    const boundary = 'DICOMBOUNDARY';
    const raw =
      `--${boundary}\r\nContent-Type: application/dicom\r\n\r\nPART_ONE` +
      `\r\n--${boundary}\r\nContent-Type: application/dicom\r\n\r\nPART_TWO` +
      `\r\n--${boundary}--\r\n`;
    const parts = splitMultipartRelated(enc.encode(raw), boundary);
    expect(parts).toHaveLength(2);
    expect(new TextDecoder().decode(parts[0])).toBe('PART_ONE');
    expect(new TextDecoder().decode(parts[1])).toBe('PART_TWO');
  });
});
