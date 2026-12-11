import { describe, expect, it } from 'vitest';
import dicomParser from 'dicom-parser';
import JSZip from 'jszip';
import type {
  KeyImageItem,
  LengthMeasurement,
  LoadedSeries,
  RoiMeasurement,
  SegmentItem,
  ShutterBox,
  VolumeData
} from '../types/dicom';
import {
  decodeJpeg2000Frame,
  decodeJpegLsFrame,
  getWasmCodecStatus,
  registerBuiltinWasmCodecs
} from '../dicom/wasmCodecs';
import {
  buildDicomGsps,
  buildDicomRtStruct,
  buildDicomSeg,
  buildDicomSr
} from '../dicom/dicomWriter';
import {
  buildDicomKos,
  importDicomCompanionBuffer,
  rasterizeRtRoiToMask,
  SOP_CLASS_ENCAPSULATED_PDF,
  SOP_CLASS_KOS
} from '../dicom/dicomCompanionReader';
import {
  buildEncapsulatedPdfDicom,
  buildImageDicomized,
  exportAnnotationsToXml,
  exportStudyDicomDirZip,
  importAnnotationsFromXml
} from '../dicom/dicomPackageExporter';
import { ingestDicomFiles } from '../dicom/dicomLoader';
import { parseDicomDir } from '../dicom/dicomDirParser';
import {
  BUILTIN_REPORT_TEMPLATES,
  createDraftFromTemplate,
  insertMeasurementsDeduplicated
} from '../utils/reportTemplates';
import { loadSeriesAnnotations, saveSeriesAnnotations } from '../utils/storagePersistence';
import {
  applySpatialCalibrationToVolume,
  applyVoiLutNormalized,
  computeCobbAngleDeg,
  computeMprCrosshairClipBox,
  computeOrthogonalRecistAxes,
  computePetSuvBw,
  detectMultiphaseSeries,
  extractPetSuvParams
} from '../utils/weasisClinical';

function makeSyntheticVolume(opts?: {
  nx?: number;
  ny?: number;
  nz?: number;
  spx?: number;
  spy?: number;
  spz?: number;
  modality?: string;
  patient?: string;
  patientId?: string;
}): VolumeData {
  const nx = opts?.nx ?? 16;
  const ny = opts?.ny ?? 16;
  const nz = opts?.nz ?? 8;
  const spx = opts?.spx ?? 0.8;
  const spy = opts?.spy ?? 0.8;
  const spz = opts?.spz ?? 1.5;
  const data = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        data[z * nx * ny + y * nx + x] = -1000 + x * 50 + y * 20 + z * 10;
      }
    }
  }
  const sopInstanceUids = Array.from(
    { length: nz },
    (_, i) => `1.2.826.0.1.3680043.8.498.999.${i + 1}`
  );
  return {
    id: 'syn-vol-weasis',
    nx,
    ny,
    nz,
    spx,
    spy,
    spz,
    data,
    huMin: -1000,
    huMax: 1500,
    sopInstanceUids,
    meta: {
      patient: opts?.patient ?? 'PEREZ^JUAN_SECRETO',
      patientId: opts?.patientId ?? 'PHI-998877',
      study: 'TC Abdomen Contraste',
      studyDate: '20261115',
      studyTime: '101500',
      acquisitionTime: '101530',
      series: 'Venosa Portal 1.5mm',
      modality: opts?.modality ?? 'CT',
      institution: 'Hospital Privado XYZ',
      manufacturer: 'TestCT',
      kvp: '120',
      tubeCurrent: '250',
      defaultWW: 400,
      defaultWL: 40,
      studyInstanceUid: '1.2.826.0.1.3680043.8.498.100',
      seriesInstanceUid: '1.2.826.0.1.3680043.8.498.200',
      frameOfReferenceUid: '1.2.826.0.1.3680043.8.498.300'
    },
    geometry: {
      iop: [1, 0, 0, 0, 1, 0],
      ipp0: [0, 0, 0],
      normal: [0, 0, 1],
      slicePositions: Array.from({ length: nz }, (_, i) => i * spz),
      irregularSpacing: false,
      minGapMm: spz,
      maxGapMm: spz,
      gantryTiltDeg: 0,
      patientPosition: 'HFS',
      hasPhysicalSpacing: true,
      isMonochrome1: false,
      rescaleSlope: 1,
      rescaleIntercept: 0
    },
    tags: [
      { tag: '0010,1030', name: 'PatientWeight', vr: 'DS', value: '70' },
      { tag: '0018,1074', name: 'RadionuclideTotalDose', vr: 'DS', value: '370000000' },
      { tag: '0018,1075', name: 'RadionuclideHalfLife', vr: 'DS', value: '6586.2' },
      { tag: '0018,1072', name: 'RadiopharmaceuticalStartTime', vr: 'TM', value: '090000' },
      { tag: '0008,0032', name: 'AcquisitionTime', vr: 'TM', value: '100000' },
      { tag: '0054,1001', name: 'Units', vr: 'CS', value: 'BQML' }
    ]
  };
}

function toAb(u: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(u.byteLength);
  copy.set(u);
  return copy.buffer;
}

describe('Weasis-inspired DICOM codecs, clinical math, companion I/O & ZIP+DICOMDIR', () => {
  it('registers OpenJPEG & CharLS decoders and roundtrips real 16-bit lossless JPEG 2000 & JPEG-LS frames', async () => {
    registerBuiltinWasmCodecs();
    expect(getWasmCodecStatus().openjpegRegistered).toBe(true);
    expect(getWasmCodecStatus().charlsRegistered).toBe(true);

    const w = 64;
    const h = 64;
    const orig = new Uint16Array(w * h);
    for (let i = 0; i < orig.length; i++) {
      orig[i] = (i * 17) % 4096;
    }
    const origBytes = new Uint8Array(orig.buffer, orig.byteOffset, orig.byteLength);

    // JPEG 2000 lossless encode -> decode via decodeJpeg2000Frame
    const openJpegFull = await import('@cornerstonejs/codec-openjpeg');
    const ojFactory = (openJpegFull.default ?? openJpegFull) as unknown as () => Promise<{
      J2KEncoder: new () => {
        getDecodedBuffer(info: {
          width: number;
          height: number;
          bitsPerSample: number;
          componentCount: number;
          isSigned: boolean;
        }): Uint8Array;
        encode(): void;
        getEncodedBuffer(): Uint8Array;
        delete(): void;
      };
    }>;
    const ojMod = await ojFactory();
    const j2kEnc = new ojMod.J2KEncoder();
    try {
      const decIn = j2kEnc.getDecodedBuffer({
        width: w,
        height: h,
        bitsPerSample: 12,
        componentCount: 1,
        isSigned: false
      });
      decIn.set(origBytes);
      j2kEnc.encode();
      const j2kStream = new Uint8Array(j2kEnc.getEncodedBuffer());
      expect(j2kStream.byteLength).toBeGreaterThan(10);

      const decodedJ2k = await decodeJpeg2000Frame(j2kStream, 16);
      expect(decodedJ2k.bitsAllocated).toBe(16);
      const outPixels = new Uint16Array(
        decodedJ2k.bytes.buffer,
        decodedJ2k.bytes.byteOffset,
        orig.length
      );
      expect(Array.from(outPixels)).toEqual(Array.from(orig));
    } finally {
      j2kEnc.delete();
    }

    // JPEG-LS lossless encode -> decode via decodeJpegLsFrame
    const charLsFull = await import('@cornerstonejs/codec-charls');
    const clFactory = (charLsFull.default ?? charLsFull) as unknown as () => Promise<{
      JpegLSEncoder: new () => {
        getDecodedBuffer(info: {
          width: number;
          height: number;
          bitsPerSample: number;
          componentCount: number;
          isSigned: boolean;
        }): Uint8Array;
        setNearLossless(v: number): void;
        encode(): void;
        getEncodedBuffer(): Uint8Array;
        delete(): void;
      };
    }>;
    const clMod = await clFactory();
    const jlsEnc = new clMod.JpegLSEncoder();
    try {
      const decIn = jlsEnc.getDecodedBuffer({
        width: w,
        height: h,
        bitsPerSample: 12,
        componentCount: 1,
        isSigned: false
      });
      decIn.set(origBytes);
      jlsEnc.setNearLossless(0);
      jlsEnc.encode();
      const jlsStream = new Uint8Array(jlsEnc.getEncodedBuffer());
      expect(jlsStream.byteLength).toBeGreaterThan(10);

      const decodedJls = await decodeJpegLsFrame(jlsStream, 16);
      expect(decodedJls.bitsAllocated).toBe(16);
      const outPixels = new Uint16Array(
        decodedJls.bytes.buffer,
        decodedJls.bytes.byteOffset,
        orig.length
      );
      expect(Array.from(outPixels)).toEqual(Array.from(orig));
    } finally {
      jlsEnc.delete();
    }
  });

  it('computes monotonic DICOM non-linear VOI LUT curves (linear, sigmoid, log, exp)', () => {
    const shapes = ['linear', 'sigmoid', 'logarithmic', 'exponential'] as const;
    for (const shape of shapes) {
      let prev = -1;
      for (let hu = -400; hu <= 500; hu += 50) {
        const v = applyVoiLutNormalized(hu, 400, 40, shape);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = v;
      }
    }
    expect(applyVoiLutNormalized(40, 400, 40, 'linear')).toBeCloseTo(0.5, 5);
    expect(applyVoiLutNormalized(40, 400, 40, 'sigmoid')).toBeCloseTo(0.5, 5);
    expect(applyVoiLutNormalized(40, 400, 40, 'logarithmic')).toBeGreaterThan(0.5);
    expect(applyVoiLutNormalized(40, 400, 40, 'exponential')).toBeLessThan(0.5);
  });

  it('computes accurate Cobb angles (including anisotropic spacing) and orthogonal RECIST axes', () => {
    expect(
      computeCobbAngleDeg({ u: 0, v: 0 }, { u: 10, v: 0 }, { u: 0, v: 5 }, { u: 10, v: 5 }, 1, 1)
    ).toBeCloseTo(0, 5);
    expect(
      computeCobbAngleDeg({ u: 0, v: 0 }, { u: 10, v: 0 }, { u: 5, v: 0 }, { u: 5, v: 10 }, 1, 1)
    ).toBeCloseTo(90, 5);
    // Anisotropic: du=10 * spU=0.5 = 5mm, dv=5 * spV=1.0 = 5mm -> 45 deg
    expect(
      computeCobbAngleDeg({ u: 0, v: 0 }, { u: 10, v: 0 }, { u: 0, v: 0 }, { u: 10, v: 5 }, 0.5, 1)
    ).toBeCloseTo(45, 3);

    const rec = computeOrthogonalRecistAxes(
      { u: 0, v: 0 },
      { u: 20, v: 0 },
      { u: 10, v: 6 },
      1,
      1
    );
    expect(rec.longMm).toBeCloseTo(20, 4);
    expect(rec.shortMm).toBeCloseTo(12, 4);
    // Dot product of long and short axis must be ~0 (orthogonal)
    const dot = (20 - 0) * (rec.s2.u - rec.s1.u) + 0 * (rec.s2.v - rec.s1.v);
    expect(Math.abs(dot)).toBeLessThan(1e-6);
  });

  it('extracts PET SUVbw parameters from DICOM tags and applies exact decay correction & midnight rollover', () => {
    const vol = makeSyntheticVolume({ modality: 'PT' });
    const params = extractPetSuvParams(vol);
    expect(params.patientWeightKg).toBe(70);
    expect(params.injectedDoseBq).toBe(370_000_000);
    expect(params.halfLifeSec).toBeCloseTo(6586.2, 1);
    expect(params.isEstimated).toBe(false);

    // 1 hour (3600s) decay for 18F (t1/2 = 6586.2s)
    const res = computePetSuvBw(10000, params);
    expect(res).not.toBeNull();
    const expectedDecayed = 370_000_000 * Math.pow(2, -3600 / 6586.2);
    const expectedSuv = (10000 * 70_000) / expectedDecayed;
    expect(res!.suvBw).toBeCloseTo(expectedSuv, 2);
    expect(res!.elapsedMin).toBeCloseTo(60, 1);

    // Midnight rollover: injected 23:30:00, scanned 00:30:00 -> 60 min elapsed
    const rollover = computePetSuvBw(10000, {
      ...params,
      injectionTimeSec: 23 * 3600 + 1800,
      scanTimeSec: 1800
    });
    expect(rollover!.elapsedMin).toBeCloseTo(60, 1);
    expect(rollover!.suvBw).toBeCloseTo(expectedSuv, 2);
  });

  it('roundtrips companion DICOM SEG, SR, RTSTRUCT (+ 3D rasterize), GSPS, and KOS via importDicomCompanionBuffer', async () => {
    const vol = makeSyntheticVolume();
    const mask = new Uint8Array(vol.nx * vol.ny * vol.nz);
    // Solid 4x4 square on slices z=2..4
    for (let z = 2; z <= 4; z++) {
      for (let y = 5; y <= 8; y++) {
        for (let x = 5; x <= 8; x++) {
          mask[z * vol.nx * vol.ny + y * vol.nx + x] = 1;
        }
      }
    }
    const segs: SegmentItem[] = [
      {
        id: 1,
        name: 'LesionPrueba',
        preset: 'organ',
        color: '#22C55E',
        visible: true,
        opacity: 0.7,
        voxelCount: 48,
        volumeMl: 0.046,
        meanHU: 45,
        maxHU: 120,
        seedHU: 45,
        method: 'manual'
      }
    ];
    const lengths: LengthMeasurement[] = [
      { id: 1, view: 'axial', slice: 3, u1: 2, v1: 2, u2: 10, v2: 2, mm: 6.4, label: 'Eje' }
    ];
    const rois: RoiMeasurement[] = [
      {
        id: 2,
        view: 'axial',
        slice: 3,
        shape: 'ellipse',
        u1: 3,
        v1: 3,
        u2: 9,
        v2: 9,
        mean: 35,
        stdDev: 5,
        min: 10,
        max: 60,
        count: 28,
        areaMm: 18,
        perimeterMm: 15
      }
    ];

    // 1) SEG roundtrip
    const segBytes = buildDicomSeg({
      volume: vol,
      maskData: mask,
      segments: segs,
      anonymize: false,
      anonymizationProfile: 'standard'
    }).bytes;
    const segImp = await importDicomCompanionBuffer(toAb(segBytes), vol);
    expect(segImp.kind).toBe('SEG');
    if (segImp.kind === 'SEG') {
      expect(segImp.data.segments.length).toBe(1);
      expect(segImp.data.segments[0].voxelCount).toBeGreaterThan(0);
    }

    // 2) SR roundtrip
    const draft = createDraftFromTemplate(
      vol.meta.seriesInstanceUid!,
      BUILTIN_REPORT_TEMPLATES[0]
    );
    const srBytes = buildDicomSr({
      volume: vol,
      draft,
      lengths,
      angles: [],
      rois,
      probes: [],
      segments: segs,
      anonymize: false,
      anonymizationProfile: 'standard'
    }).bytes;
    const srImp = await importDicomCompanionBuffer(toAb(srBytes), vol);
    expect(srImp.kind).toBe('SR');
    if (srImp.kind === 'SR') {
      expect(srImp.data.nodes.length).toBeGreaterThan(0);
    }

    // 3) RTSTRUCT roundtrip + rasterizeRtRoiToMask
    const rtBytes = buildDicomRtStruct({
      volume: vol,
      maskData: mask,
      segments: segs,
      anonymize: false,
      anonymizationProfile: 'standard'
    }).bytes;
    const rtImp = await importDicomCompanionBuffer(toAb(rtBytes), vol);
    expect(rtImp.kind).toBe('RTSTRUCT');
    if (rtImp.kind === 'RTSTRUCT') {
      expect(rtImp.data.length).toBe(1);
      const rastMask = new Uint8Array(vol.nx * vol.ny * vol.nz);
      const rastSeg = rasterizeRtRoiToMask(rtImp.data[0], vol, rastMask, 2);
      expect(rastSeg.id).toBe(2);
      expect(rastSeg.voxelCount).toBeGreaterThan(0);
    }

    // 4) GSPS roundtrip
    const gspsBytes = buildDicomGsps({
      volume: vol,
      ww: 350,
      wl: 50,
      invert: true,
      lengths,
      rois,
      textAnnotations: [],
      anonymize: false,
      anonymizationProfile: 'standard'
    }).bytes;
    const gspsImp = await importDicomCompanionBuffer(toAb(gspsBytes), vol);
    expect(gspsImp.kind).toBe('GSPS');
    if (gspsImp.kind === 'GSPS') {
      expect(gspsImp.data.ww).toBe(350);
      expect(gspsImp.data.wl).toBe(50);
      expect(gspsImp.data.invert).toBe(true);
    }

    // 5) KOS roundtrip
    const keyImages: KeyImageItem[] = [
      {
        id: 'ki-1',
        seriesUid: vol.meta.seriesInstanceUid!,
        view: 'axial',
        slice: 2,
        sopInstanceUid: vol.sopInstanceUids![2],
        ww: 400,
        wl: 40,
        note: 'Hallazgo clave',
        createdAt: '2026-12-06T00:00:00Z'
      }
    ];
    const kosOut = buildDicomKos({
      volume: vol,
      keyImages,
      title: 'Clave test',
      anonymize: false
    });
    const kosDs = dicomParser.parseDicom(kosOut.bytes);
    expect(kosDs.string('x00080016')).toBe(SOP_CLASS_KOS);
    const kosImp = await importDicomCompanionBuffer(toAb(kosOut.bytes), vol);
    expect(kosImp.kind).toBe('KOS');
    if (kosImp.kind === 'KOS') {
      expect(kosImp.data.length).toBe(1);
      expect(kosImp.data[0].slice).toBe(2);
    }
  });

  it('exports full anonymized ZIP + real DICOMDIR with burned-in shutter blackout baked into pixels', async () => {
    const vol = makeSyntheticVolume({
      nx: 12,
      ny: 12,
      nz: 3,
      patient: 'CONFIDENCIAL^MARIA',
      patientId: 'DNI-77665544'
    });
    // Set bright burned-in text pixel at (1, 1) on every slice
    for (let z = 0; z < 3; z++) {
      vol.data[z * 144 + 1 * 12 + 1] = 1200;
    }
    const seriesList: LoadedSeries[] = [
      {
        seriesUid: vol.meta.seriesInstanceUid!,
        studyUid: vol.meta.studyInstanceUid!,
        seriesNumber: 1,
        seriesDesc: 'Axial Test',
        studyDesc: 'Estudio Secreto',
        studyDate: '20261115',
        studyTime: '100000',
        acquisitionTime: '100000',
        patientKey: `${vol.meta.patientId}|${vol.meta.patient}`,
        patientName: vol.meta.patient,
        patientId: vol.meta.patientId,
        modality: 'CT',
        manufacturer: 'TestCT',
        manufacturerModel: 'TestModel',
        phaseLabel: 'Portal',
        transferSyntax: '1.2.840.10008.1.2.1',
        irregularSpacing: false,
        duplicateCount: 0,
        sliceCount: vol.nz,
        rows: vol.ny,
        cols: vol.nx,
        volume: vol
      }
    ];
    const shutters: ShutterBox[] = [
      { id: 1, view: 'axial', applyAllSlices: true, slice: 0, u1: 0, v1: 0, u2: 3, v2: 3 }
    ];

    const out = await exportStudyDicomDirZip({
      seriesList,
      anonymize: true,
      anonymizationProfile: 'strict',
      applyShutters: true,
      shutters,
      includeXmlAnnotations: '<presentation />'
    });

    expect(out.seriesCount).toBe(1);
    expect(out.sliceCount).toBe(3);

    // Inspect ZIP contents
    const zip = await JSZip.loadAsync(await out.blob.arrayBuffer());
    const dicomDirFile = zip.file('DICOMDIR');
    expect(dicomDirFile).not.toBeNull();
    const dirBuf = await dicomDirFile!.async('arraybuffer');
    const parsedDir = parseDicomDir(dirBuf);
    expect(parsedDir.referencedPaths.length).toBe(3);

    // Check slice 1: zero PHI leaked + pixel (1,1) masked to -1024 HU
    const sliceBytes = await zip.file('DICOM/S001/IM0001.DCM')!.async('uint8array');
    const sliceText = new TextDecoder('latin1').decode(sliceBytes);
    expect(sliceText).not.toContain('CONFIDENCIAL');
    expect(sliceText).not.toContain('77665544');

    const ds = dicomParser.parseDicom(sliceBytes);
    const pixEl = ds.elements.x7fe00010;
    expect(pixEl).toBeDefined();
    const dv = new DataView(sliceBytes.buffer, sliceBytes.byteOffset + pixEl.dataOffset, pixEl.length);
    const maskedVal = dv.getInt16((1 * 12 + 1) * 2, true);
    expect(maskedVal).toBe(-1024);
    // Unmasked pixel outside shutter retains its original HU
    const cleanVal = dv.getInt16((8 * 12 + 8) * 2, true);
    expect(cleanVal).toBe(Math.round(vol.data[8 * 12 + 8]));
  });

  it('builds valid Encapsulated PDF DICOM, safely roundtrips XML annotations & rejects XXE/DOCTYPE', () => {
    const fakePdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF');
    const pdfDcm = buildEncapsulatedPdfDicom({
      pdfBytes: fakePdf,
      patientName: 'ANONIMO',
      patientId: 'ANON-1',
      studyDesc: 'Doc',
      documentTitle: 'Informe PDF'
    });
    const ds = dicomParser.parseDicom(pdfDcm.bytes);
    expect(ds.string('x00080016')).toBe(SOP_CLASS_ENCAPSULATED_PDF);
    expect(ds.string('x00420012')).toBe('application/pdf');
    expect(ds.elements.x00420011.length).toBeGreaterThanOrEqual(fakePdf.byteLength);

    const xml = exportAnnotationsToXml({
      seriesUid: '1.2.3',
      lengths: [{ id: 1, view: 'axial', slice: 2, u1: 1, v1: 2, u2: 9, v2: 2, mm: 8 }],
      angles: [{ id: 2, view: 'coronal', slice: 3, u1: 0, v1: 0, u2: 5, v2: 5, u3: 10, v3: 0, deg: 90 }],
      cobbAngles: [
        {
          id: 3,
          view: 'coronal',
          slice: 3,
          a1: { u: 0, v: 0 },
          a2: { u: 10, v: 0 },
          b1: { u: 0, v: 10 },
          b2: { u: 10, v: 15 },
          deg: 26.57
        }
      ],
      recistMeasures: [
        {
          id: 4,
          view: 'axial',
          slice: 2,
          l1: { u: 0, v: 0 },
          l2: { u: 10, v: 0 },
          longMm: 10,
          s1: { u: 5, v: -3 },
          s2: { u: 5, v: 3 },
          shortMm: 6
        }
      ],
      rois: [],
      probes: [{ id: 5, view: 'axial', slice: 2, u: 4, v: 4, x: 4, y: 4, z: 2, hu: 42 }],
      textAnnotations: [
        { id: 6, view: 'axial', slice: 2, kind: 'text', u1: 3, v1: 3, label: 'Quiste <5mm>', color: '#F472B6' }
      ],
      shutterBoxes: [{ id: 7, view: 'axial', applyAllSlices: true, slice: 0, u1: 0, v1: 0, u2: 4, v2: 4 }]
    });

    const parsed = importAnnotationsFromXml(xml);
    expect(parsed.totalImported).toBe(7);
    expect(parsed.angles[0].u3).toBe(10);
    expect(parsed.cobbAngles[0].deg).toBeCloseTo(26.57, 2);
    expect(parsed.recistMeasures[0].shortMm).toBe(6);
    expect(parsed.textAnnotations[0].label).toBe('Quiste <5mm>');
    expect(parsed.shutterBoxes[0].applyAllSlices).toBe(true);

    // Must reject DOCTYPE / ENTITY payloads
    expect(() =>
      importAnnotationsFromXml('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><presentation/>')
    ).toThrow(/DOCTYPE|ENTITY/i);
  });

  it('computes 3D MPR Crosshair Cut clip boxes, multiphase sorting & spatial calibration', () => {
    const vol = makeSyntheticVolume({ nx: 11, ny: 11, nz: 11, spx: 1, spy: 1, spz: 1 });
    const base = { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 };
    const pos = { x: 5, y: 2, z: 8 };

    expect(computeMprCrosshairClipBox(base, 'none', false, pos, vol)).toEqual(base);
    expect(computeMprCrosshairClipBox(base, 'axial', false, pos, vol).zMax).toBeCloseTo(0.8, 5);
    expect(computeMprCrosshairClipBox(base, 'axial', true, pos, vol).zMin).toBeCloseTo(0.8, 5);
    expect(computeMprCrosshairClipBox(base, 'coronal', false, pos, vol).yMax).toBeCloseTo(0.2, 5);
    expect(computeMprCrosshairClipBox(base, 'sagital', true, pos, vol).xMin).toBeCloseTo(0.5, 5);
    const oct = computeMprCrosshairClipBox(base, 'octant', false, pos, vol);
    expect(oct).toEqual({ xMin: 0, xMax: 0.5, yMin: 0, yMax: 0.2, zMin: 0, zMax: 0.8 });

    const calVol = applySpatialCalibrationToVolume(vol, 1.25);
    expect(calVol.spx).toBeCloseTo(1.25, 5);
    expect(calVol.spy).toBeCloseTo(1.25, 5);

    const sLate = { seriesUid: 'b', seriesNumber: 2, acquisitionTime: '101200' } as LoadedSeries;
    const sEarly = { seriesUid: 'a', seriesNumber: 3, acquisitionTime: '100100' } as LoadedSeries;
    expect(detectMultiphaseSeries([sLate, sEarly]).map((s) => s.seriesUid)).toEqual(['a', 'b']);
  });

  it('re-ingests Dicomizer RGB Secondary Capture, companions (SEG/SR), and Encapsulated PDF via ingestDicomFiles', async () => {
    const w = 12;
    const h = 10;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4] = 200;
      rgba[i * 4 + 1] = 100;
      rgba[i * 4 + 2] = 50;
      rgba[i * 4 + 3] = 255;
    }
    const scBytes = buildImageDicomized({
      rgba,
      width: w,
      height: h,
      patientName: 'TEST^SC',
      patientId: 'SC-01',
      studyDesc: 'Dicomizer Test',
      seriesDesc: 'Foto Externa'
    });
    const scCopy = new Uint8Array(scBytes.byteLength);
    scCopy.set(scBytes);
    const scFile = new File([scCopy.buffer], 'capture_SC.dcm', { type: 'application/dicom' });

    const vol = makeSyntheticVolume();
    const srRes = buildDicomSr({
      volume: vol,
      draft: createDraftFromTemplate(vol.meta.seriesInstanceUid!, BUILTIN_REPORT_TEMPLATES[0]),
      lengths: [],
      angles: [],
      rois: [],
      probes: [],
      segments: [],
      anonymize: false
    });
    const srCopy = new Uint8Array(srRes.bytes.byteLength);
    srCopy.set(srRes.bytes);
    const srFile = new File([srCopy.buffer], 'report_SR.dcm', { type: 'application/dicom' });

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const encPdf = buildEncapsulatedPdfDicom({
      pdfBytes,
      patientName: 'TEST^PDF',
      patientId: 'PDF-01',
      studyDesc: 'Doc',
      documentTitle: 'Informe PDF'
    });
    const encCopy = new Uint8Array(encPdf.bytes.byteLength);
    encCopy.set(encPdf.bytes);
    const pdfDcmFile = new File([encCopy.buffer], 'doc_encapsulated.dcm', { type: 'application/dicom' });

    const mask = new Uint8Array(vol.nx * vol.ny * vol.nz);
    mask[0] = 1;
    const segRes = buildDicomSeg({
      volume: vol,
      maskData: mask,
      segments: [
        {
          id: 1,
          name: 'Lesion',
          preset: 'custom',
          color: '#38BDF8',
          visible: true,
          opacity: 0.8,
          voxelCount: 1,
          volumeMl: 0.1,
          meanHU: 40,
          maxHU: 60,
          seedHU: 40,
          method: 'manual'
        }
      ],
      anonymize: false
    });
    const segCopy = new Uint8Array(segRes.bytes.byteLength);
    segCopy.set(segRes.bytes);
    const segFile = new File([segCopy.buffer], 'mask_SEG.dcm', { type: 'application/dicom' });

    const loaded = await ingestDicomFiles([scFile, srFile, pdfDcmFile, segFile]);
    expect(loaded.aborted).toBe(false);
    expect(loaded.series.length).toBe(1);
    expect(loaded.series[0].cols).toBe(w);
    expect(loaded.series[0].rows).toBe(h);
    expect(loaded.series[0].volume.meta.defaultWW).toBe(255);
    expect(loaded.series[0].volume.meta.defaultWL).toBe(128);
    // Luminance of RGB(200, 100, 50) = round(0.299*200 + 0.587*100 + 0.114*50) = 124
    expect(loaded.series[0].volume.data[0]).toBe(124);

    expect(loaded.companions?.map((c) => c.kind).sort()).toEqual(['SEG', 'SR']);
    expect(loaded.encapsulatedPdfs?.length).toBe(1);
    expect(loaded.encapsulatedPdfs?.[0].pdfBytes.slice(0, 4)).toEqual(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  });

  it('persists Cobb, RECIST, PHI shutters & Key Images per series and deduplicates them in structured reports', () => {
    const store = new Map<string, string>();
    const storageMock = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      }
    };
    const prevWin = (globalThis as { window?: unknown }).window;
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storageMock },
      configurable: true,
      writable: true
    });
    try {
      const seriesUid = '1.2.826.test.cobb.recist';
      const heavyThumb = `data:image/jpeg;base64,${'A'.repeat(26000)}`;
      saveSeriesAnnotations({
        seriesUid,
        updatedAt: '2026-12-10T00:00:00Z',
        lengths: [],
        angles: [],
        cobbAngles: [
          {
            id: 1,
            view: 'coronal',
            slice: 4,
            a1: { u: 1, v: 1 },
            a2: { u: 10, v: 2 },
            b1: { u: 1, v: 20 },
            b2: { u: 10, v: 15 },
            deg: 21.4
          }
        ],
        recistMeasures: [
          {
            id: 2,
            view: 'axial',
            slice: 6,
            l1: { u: 2, v: 2 },
            l2: { u: 12, v: 2 },
            longMm: 18.5,
            s1: { u: 7, v: -2 },
            s2: { u: 7, v: 6 },
            shortMm: 11.2
          }
        ],
        rois: [],
        probes: [],
        textAnnotations: [],
        shutterBoxes: [
          { id: 3, view: 'axial', applyAllSlices: true, slice: 0, u1: 0, v1: 0, u2: 20, v2: 20 }
        ],
        keyImages: [
          {
            id: 'ki-persist',
            seriesUid,
            view: 'axial',
            slice: 6,
            ww: 400,
            wl: 40,
            note: 'Lesión hepática',
            thumbnailDataUrl: heavyThumb,
            createdAt: '2026-12-10T00:00:00Z'
          }
        ]
      });

      const restored = loadSeriesAnnotations(seriesUid);
      expect(restored).not.toBeNull();
      expect(restored!.cobbAngles?.length).toBe(1);
      expect(restored!.cobbAngles![0].deg).toBeCloseTo(21.4, 2);
      expect(restored!.recistMeasures?.length).toBe(1);
      expect(restored!.recistMeasures![0].longMm).toBeCloseTo(18.5, 2);
      expect(restored!.shutterBoxes?.length).toBe(1);
      expect(restored!.keyImages?.length).toBe(1);
      // Oversized thumbnail must be stripped to protect localStorage quota
      expect(restored!.keyImages![0].thumbnailDataUrl).toBeUndefined();

      const draft = createDraftFromTemplate(seriesUid, BUILTIN_REPORT_TEMPLATES[0]);
      const first = insertMeasurementsDeduplicated(draft, {
        lengths: [],
        angles: [],
        cobbAngles: restored!.cobbAngles,
        recistMeasures: restored!.recistMeasures,
        rois: [],
        probes: [],
        segments: []
      });
      expect(first.addedCount).toBe(2);
      expect(first.draft.findings).toContain('Ángulo de Cobb C1');
      expect(first.draft.findings).toContain('RECIST R1');

      const second = insertMeasurementsDeduplicated(first.draft, {
        lengths: [],
        angles: [],
        cobbAngles: restored!.cobbAngles,
        recistMeasures: restored!.recistMeasures,
        rois: [],
        probes: [],
        segments: []
      });
      expect(second.addedCount).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: prevWin,
        configurable: true,
        writable: true
      });
    }
  });
});
