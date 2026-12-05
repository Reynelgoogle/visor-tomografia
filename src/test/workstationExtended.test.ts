import { beforeEach, describe, expect, it } from 'vitest';
import dicomParser from 'dicom-parser';
import type {
  AiQuantPluginV1,
  LengthMeasurement,
  LoadedSeries,
  PacsDimseServerConfig,
  RoiMeasurement,
  SegmentItem,
  UrologyCaseData,
  VolumeData
} from '../types/dicom';
import {
  applyAnonymizationProfile,
  clearActiveVaultKey,
  DEFAULT_SECURITY_SETTINGS,
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  exportAuditLogCsv,
  exportAuditLogJson,
  filterDicomTagsForProfile,
  getActiveVaultKey,
  getRolePermissions,
  isVaultUnlocked,
  setupVaultPassword,
  unlockVaultWithPassword
} from '../utils/securityCrypto';
import {
  DEFAULT_HANGING_PROTOCOLS,
  matchHangingProtocol
} from '../utils/hangingProtocols';
import {
  clearSavedSessionSnapshot,
  loadLastSessionSnapshot,
  saveSessionSnapshot
} from '../utils/sessionManager';
import { ByteLruCache } from '../utils/volumeLruCache';
import {
  DEFLATED_EXPLICIT_VR_LE,
  deflateRawBytes,
  maybeInflateDeflatedDicom
} from '../dicom/dicomCodecs';
import { parseDicomDir, resolveDicomDirFiles } from '../dicom/dicomDirParser';
import {
  buildDicomGsps,
  buildDicomRtStruct,
  buildDicomSeg,
  buildDicomSr,
  SOP_CLASS_ENHANCED_SR,
  SOP_CLASS_GSPS,
  SOP_CLASS_RTSTRUCT,
  SOP_CLASS_SEG,
  validateDicomRoundTrip
} from '../dicom/dicomWriter';
import {
  BUILTIN_REPORT_TEMPLATES,
  createDraftFromTemplate,
  insertMeasurementsDeduplicated
} from '../utils/reportTemplates';
import { exportMeasurementsCsv, exportStudyQuantJson } from '../utils/reportGenerator';
import {
  computeRigidFromLandmarks,
  createIdentityTransform,
  evaluateRegistrationMetrics,
  runAutoRigidRegistration,
  sampleRegisteredSliceHU
} from '../utils/registrationEngine';
import {
  analyzeCrossSectionAt,
  buildResampledCenterline,
  computeAngle3DDeg,
  computeAngioBoneRemoval,
  computeDistance3DMm,
  exportCenterlineCsv,
  exportSegmentToOBJ,
  generateStraightenedCpr,
  restoreHiddenVoxelsInMask
} from '../utils/advanced3dEngine';
import {
  computeAgatstonCalciumScore,
  computeRadiomics3D,
  runAiPluginSafely
} from '../utils/aiQuantification';
import {
  getPacsTransport,
  setPacsTransport,
  validateDimseConfig,
  type PacsDimseTransport
} from '../utils/pacsNativeBridge';
import { TRANSLATIONS } from '../i18n/translations';
import { DEFAULT_SHORTCUTS, findShortcutConflicts } from '../utils/shortcuts';

/* ==================== Synthetic test volume helper (tests ONLY) ==================== */

function makeTestVolume(opts?: {
  nx?: number;
  ny?: number;
  nz?: number;
  spx?: number;
  spy?: number;
  spz?: number;
  fill?: number;
  modality?: string;
}): VolumeData {
  const nx = opts?.nx ?? 20;
  const ny = opts?.ny ?? 20;
  const nz = opts?.nz ?? 12;
  const spx = opts?.spx ?? 1.0;
  const spy = opts?.spy ?? 1.0;
  const spz = opts?.spz ?? 1.5;
  const data = new Float32Array(nx * ny * nz);
  data.fill(opts?.fill ?? -1000);
  return {
    id: 'test-vol-1',
    nx,
    ny,
    nz,
    spx,
    spy,
    spz,
    huMin: -1024,
    huMax: 3000,
    data,
    sopInstanceUids: Array.from(
      { length: nz },
      (_, i) => `1.2.826.0.1.3680043.8.498.10002.${i + 1}`
    ),
    meta: {
      patient: 'PEREZ^JUAN_CARLOS',
      patientId: 'HC-987654',
      study: 'TC TORAX CONTRASTE',
      studyDate: '20260510',
      studyTime: '101500',
      series: 'Torax Venoso 1.5mm',
      modality: opts?.modality ?? 'CT',
      institution: 'HOSPITAL CENTRAL PRUEBA',
      manufacturer: 'TESTMED',
      manufacturerModel: 'SCAN-64',
      kvp: '120',
      tubeCurrent: '220',
      studyInstanceUid: '1.2.826.0.1.3680043.8.498.10001',
      seriesInstanceUid: '1.2.826.0.1.3680043.8.498.10002',
      frameOfReferenceUid: '1.2.826.0.1.3680043.8.498.10003',
      sopInstanceUidFirst: '1.2.826.0.1.3680043.8.498.10002.1',
      transferSyntax: '1.2.840.10008.1.2.1',
      phaseLabel: 'Venosa',
      sliceThicknessMm: spz,
      defaultWW: 400,
      defaultWL: 40
    },
    tags: [
      { tag: '0010,0010', vr: 'PN', name: 'PatientName', value: 'PEREZ^JUAN_CARLOS' },
      { tag: '0010,0020', vr: 'LO', name: 'PatientID', value: 'HC-987654' },
      { tag: '0008,0060', vr: 'CS', name: 'Modality', value: 'CT' },
      { tag: '0008,0080', vr: 'LO', name: 'InstitutionName', value: 'HOSPITAL CENTRAL PRUEBA' },
      { tag: '0018,0050', vr: 'DS', name: 'SliceThickness', value: '1.5' }
    ]
  };
}

function makeLoadedSeries(vol: VolumeData, overrides?: Partial<LoadedSeries>): LoadedSeries {
  return {
    seriesUid: vol.meta.seriesInstanceUid || '1.2.3.2',
    seriesNumber: 3,
    seriesDesc: vol.meta.series,
    modality: vol.meta.modality,
    sliceCount: vol.nz,
    rows: vol.ny,
    cols: vol.nx,
    patientKey: `${vol.meta.patientId}::${vol.meta.patient}`,
    patientName: vol.meta.patient,
    patientId: vol.meta.patientId,
    studyUid: vol.meta.studyInstanceUid || '1.2.3.1',
    studyDesc: vol.meta.study,
    studyDate: vol.meta.studyDate,
    studyTime: vol.meta.studyTime ?? '',
    acquisitionTime: '',
    manufacturer: vol.meta.manufacturer,
    manufacturerModel: vol.meta.manufacturerModel ?? '',
    phaseLabel: vol.meta.phaseLabel ?? 'Estándar',
    transferSyntax: vol.meta.transferSyntax ?? '1.2.840.10008.1.2.1',
    irregularSpacing: false,
    duplicateCount: 0,
    volume: vol,
    ...overrides
  };
}

const EMPTY_UROLOGY: UrologyCaseData = {
  seriesUid: '1.2.3.2',
  stones: [],
  masses: [],
  pelvis: {
    prostateTransverseMm: null,
    prostateApMm: null,
    prostateCcMm: null,
    prostateEllipsoidMl: null,
    bladderTransverseMm: null,
    bladderApMm: null,
    bladderCcMm: null,
    bladderEllipsoidMl: null,
    pelvicLesionNotes: '',
    uroCtUreterNotes: '',
    uroCtHydronephrosis: 'Ausente'
  },
  ureterTrack: []
};

function makeStorageMock(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    }
  };
}

/* ==================== Minimal Part 10 encoder for codec & DICOMDIR tests ==================== */

function strBytes(s: string, pad = 0x20): Uint8Array {
  const raw = new TextEncoder().encode(s);
  if (raw.length % 2 === 0) return raw;
  const out = new Uint8Array(raw.length + 1);
  out.set(raw);
  out[raw.length] = pad;
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function elemExplicitShort(group: number, elem: number, vr: string, val: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + val.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, group, true);
  dv.setUint16(2, elem, true);
  out[4] = vr.charCodeAt(0);
  out[5] = vr.charCodeAt(1);
  dv.setUint16(6, val.length, true);
  out.set(val, 8);
  return out;
}

function elemExplicitLong(group: number, elem: number, vr: string, val: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + val.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, group, true);
  dv.setUint16(2, elem, true);
  out[4] = vr.charCodeAt(0);
  out[5] = vr.charCodeAt(1);
  dv.setUint16(6, 0, true);
  dv.setUint32(8, val.length, true);
  out.set(val, 12);
  return out;
}

function seqItem(children: Uint8Array[]): Uint8Array {
  const body = concatBytes(children);
  const hdr = new Uint8Array(8);
  const dv = new DataView(hdr.buffer);
  dv.setUint16(0, 0xfffe, true);
  dv.setUint16(2, 0xe000, true);
  dv.setUint32(4, body.length, true);
  return concatBytes([hdr, body]);
}

function buildPart10(tsUid: string, body: Uint8Array): Uint8Array {
  const preamble = new Uint8Array(132);
  preamble.set([0x44, 0x49, 0x43, 0x4d], 128);
  const fmiBody = concatBytes([
    elemExplicitLong(0x0002, 0x0001, 'OB', new Uint8Array([0x00, 0x01])),
    elemExplicitShort(0x0002, 0x0010, 'UI', strBytes(tsUid, 0x00))
  ]);
  const fmiLen = new Uint8Array(4);
  new DataView(fmiLen.buffer).setUint32(0, fmiBody.length, true);
  const fmiGroupLen = elemExplicitShort(0x0002, 0x0000, 'UL', fmiLen);
  return concatBytes([preamble, fmiGroupLen, fmiBody, body]);
}

/* ==================== Tests ==================== */

describe('Workstation Extended Suite (Phases 1–7)', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: makeStorageMock(),
      configurable: true,
      writable: true
    });
    clearActiveVaultKey();
  });

  it('1. WebCrypto AES-GCM + PBKDF2 vault setup, unlock, wrong-password rejection & roundtrip', async () => {
    const secured = await setupVaultPassword(DEFAULT_SECURITY_SETTINGS, 'ClaveClinica2026!');
    expect(secured.encryptionEnabled).toBe(true);
    expect(secured.vaultSaltB64).toBeTruthy();
    expect(secured.vaultVerifierB64).toBeTruthy();
    expect(isVaultUnlocked(secured)).toBe(true);

    const key = getActiveVaultKey();
    expect(key).not.toBeNull();

    const payload = new Uint8Array([10, 20, 30, 40, 255, 0, 127]);
    const enc = await encryptBytes(payload, key!);
    expect(enc.ciphertext.byteLength).toBeGreaterThan(payload.byteLength);
    const dec = await decryptBytes(enc.ciphertext, enc.iv, key!);
    expect(Array.from(dec)).toEqual(Array.from(payload));

    const packed = await encryptJson({ study: 'TC', count: 14 }, key!);
    const unpacked = await decryptJson<{ study: string; count: number }>(packed, key!);
    expect(unpacked).toEqual({ study: 'TC', count: 14 });

    clearActiveVaultKey();
    expect(isVaultUnlocked(secured)).toBe(false);
    expect(await unlockVaultWithPassword(secured, 'WrongPassword!')).toBe(false);
    expect(isVaultUnlocked(secured)).toBe(false);
    expect(await unlockVaultWithPassword(secured, 'ClaveClinica2026!')).toBe(true);
    expect(isVaultUnlocked(secured)).toBe(true);
  });

  it('2. Anonymization profiles (standard/strict/research), PHI tag filtering & audit sanitization', () => {
    const vol = makeTestVolume();
    const std = applyAnonymizationProfile(vol.meta, true, 'standard');
    const strict = applyAnonymizationProfile(vol.meta, true, 'strict');
    const research = applyAnonymizationProfile(vol.meta, true, 'research');

    expect(std.patient).not.toContain('PEREZ');
    expect(strict.patient).not.toContain('PEREZ');
    expect(strict.institution).not.toContain('HOSPITAL CENTRAL');
    expect(strict.studyInstanceUid).not.toBe(vol.meta.studyInstanceUid);
    expect(research.studyDate).toMatch(/^\d{4}/);
    expect(research.patient).not.toContain('PEREZ');

    const filteredStrict = filterDicomTagsForProfile(vol.tags, true, 'strict');
    const serialized = JSON.stringify(filteredStrict);
    expect(serialized).not.toContain('PEREZ');
    expect(serialized).not.toContain('HC-987654');
    expect(serialized).not.toContain('HOSPITAL CENTRAL');

    const entries = [
      {
        id: 'a1',
        timestamp: '2026-05-10T12:00:00Z',
        action: 'AUTH',
        detail: 'Bearer super-secret-token-123 user doctor@hospital.org'
      }
    ];
    const csv = exportAuditLogCsv(entries);
    const json = exportAuditLogJson(entries);
    expect(csv).not.toContain('super-secret-token-123');
    expect(csv).not.toContain('doctor@hospital.org');
    expect(json).not.toContain('super-secret-token-123');
    expect(json).not.toContain('doctor@hospital.org');
  });

  it('3. Local RBAC role permissions matrix (viewer / reporter / admin)', () => {
    const viewer = getRolePermissions('viewer');
    const reporter = getRolePermissions('reporter');
    const admin = getRolePermissions('admin');
    expect(viewer.canEditReports).toBe(false);
    expect(viewer.canDeleteLibrary).toBe(false);
    expect(reporter.canEditReports).toBe(true);
    expect(reporter.canManageSecurity).toBe(false);
    expect(admin.canDeleteLibrary).toBe(true);
    expect(admin.canManageSecurity).toBe(true);
  });

  it('4. Hanging Protocols priority matching for thorax & PET-CT fusion', () => {
    const thoraxVol = makeTestVolume();
    const thoraxSeries = makeLoadedSeries(thoraxVol, {
      studyDesc: 'TC TORAX ALTA RESOLUCION',
      seriesDesc: 'Pulmon 1mm'
    });
    const matchedThorax = matchHangingProtocol(DEFAULT_HANGING_PROTOCOLS, thoraxSeries, [
      thoraxSeries
    ]);
    expect(matchedThorax).not.toBeNull();
    expect(matchedThorax!.ww).toBeGreaterThanOrEqual(1000);

    const ptVol = makeTestVolume({ modality: 'PT' });
    const ptSeries = makeLoadedSeries(ptVol, {
      seriesUid: '1.2.3.pt',
      modality: 'PT',
      studyDesc: 'PET CT ONCOLOGIA'
    });
    const matchedPet = matchHangingProtocol(DEFAULT_HANGING_PROTOCOLS, thoraxSeries, [
      thoraxSeries,
      ptSeries
    ]);
    expect(matchedPet?.layout).toBe('fusion');

    const disabledAll = DEFAULT_HANGING_PROTOCOLS.map((r) => ({ ...r, enabled: false }));
    expect(matchHangingProtocol(disabledAll, thoraxSeries, [thoraxSeries])).toBeNull();
  });

  it('5. Session snapshot persistence & loggedOut PHI restore guard', () => {
    const saved = saveSessionSnapshot({
      studyUid: '1.2.3.study',
      studyLabel: 'TC Abdomen',
      openSeriesUids: ['1.2.3.s1'],
      activeSeriesUid: '1.2.3.s1',
      compareSeriesUid: '',
      fusionSeriesUid: '',
      layout: 'mprStrip',
      ww: 400,
      wl: 40,
      invert: false,
      colormap: 'gray',
      projMode: 'thin',
      slabMm: 10,
      pos: { x: 5, y: 6, z: 3 },
      obliqueDeg: 0,
      obliqueTiltDeg: 0,
      fusionOpacity: 0.45,
      fusionMode: 'overlay',
      fusionColormap: 'hot',
      measurements3D: [],
      centerlines: []
    });
    expect(saved).toBe(true);
    expect(
      loadLastSessionSnapshot({ ...DEFAULT_SECURITY_SETTINGS, loggedOut: false })?.studyUid
    ).toBe('1.2.3.study');
    expect(loadLastSessionSnapshot({ ...DEFAULT_SECURITY_SETTINGS, loggedOut: true })).toBeNull();
    clearSavedSessionSnapshot();
    expect(loadLastSessionSnapshot()).toBeNull();
  });

  it('6. ByteLruCache byte budget eviction & pinning', () => {
    const MB = 1024 * 1024;
    const cache = new ByteLruCache<string>(2 * MB);
    cache.set('a', 'A', MB);
    cache.pin('a');
    cache.set('b', 'B', MB);
    cache.set('c', 'C', MB); // should evict 'b', keeping pinned 'a'
    expect(cache.get('a')).toBe('A');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe('C');
    expect(cache.stats().totalBytes).toBeLessThanOrEqual(2 * MB);
  });

  it('7. Deflated Explicit VR Little Endian (1.2.840.10008.1.2.1.99) roundtrip', async () => {
    const plainDataset = concatBytes([
      elemExplicitShort(0x0008, 0x0060, 'CS', strBytes('CT')),
      elemExplicitShort(0x0010, 0x0010, 'PN', strBytes('DEFLATE^TEST'))
    ]);
    const compressed = await deflateRawBytes(plainDataset);
    const part10 = buildPart10(DEFLATED_EXPLICIT_VR_LE, compressed);
    const inflated = await maybeInflateDeflatedDicom(part10);
    const ds = dicomParser.parseDicom(inflated);
    expect((ds.string('x00080060') || '').trim()).toBe('CT');
    expect((ds.string('x00100010') || '').trim()).toBe('DEFLATE^TEST');
  });

  it('8. DICOMDIR parser & relative file resolver', () => {
    const recImg1 = seqItem([
      elemExplicitShort(0x0004, 0x1430, 'CS', strBytes('IMAGE')),
      elemExplicitShort(0x0004, 0x1500, 'CS', strBytes('STUDIES\\S1\\IM0001.DCM')),
      elemExplicitShort(0x0004, 0x1511, 'UI', strBytes('1.2.3.4.1', 0x00))
    ]);
    const recImg2 = seqItem([
      elemExplicitShort(0x0004, 0x1430, 'CS', strBytes('IMAGE')),
      elemExplicitShort(0x0004, 0x1500, 'CS', strBytes('STUDIES\\S1\\IM0002.DCM')),
      elemExplicitShort(0x0004, 0x1511, 'UI', strBytes('1.2.3.4.2', 0x00))
    ]);
    const seqVal = concatBytes([recImg1, recImg2]);
    const dirBody = elemExplicitLong(0x0004, 0x1220, 'SQ', seqVal);
    const dicomDirBytes = buildPart10('1.2.840.10008.1.2.1', dirBody);

    const parsed = parseDicomDir(dicomDirBytes.buffer.slice(0) as ArrayBuffer);
    expect(parsed.referencedPaths.length).toBe(2);

    const fakeFile = new File([new Uint8Array([1, 2, 3])], 'IM0001.DCM');
    Object.defineProperty(fakeFile, 'webkitRelativePath', {
      value: 'ROOT/STUDIES/S1/IM0001.DCM'
    });
    const resolved = resolveDicomDirFiles(parsed, [fakeFile]);
    expect(resolved.matchedCount).toBe(1);
    expect(resolved.missingCount).toBe(1);
    expect(resolved.orderedFiles.length).toBe(1);
  });

  it('9. Interoperable DICOM writers (SEG, SR, RTSTRUCT, GSPS) roundtrip + zero PHI leak', () => {
    const vol = makeTestVolume({ nx: 12, ny: 12, nz: 6 });
    const mask = new Uint8Array(vol.nx * vol.ny * vol.nz);
    for (let z = 1; z <= 3; z++) {
      for (let y = 4; y <= 7; y++) {
        for (let x = 4; x <= 7; x++) {
          mask[z * vol.nx * vol.ny + y * vol.nx + x] = 1;
        }
      }
    }
    const segs: SegmentItem[] = [
      {
        id: 1,
        name: 'Lesion_A',
        color: '#E11D48',
        visible: true,
        opacity: 0.85,
        voxelCount: 48,
        volumeMl: 0.072,
        meanHU: 180,
        maxHU: 260,
        seedHU: 180,
        preset: 'organ',
        method: 'region-grow'
      }
    ];
    const lengths: LengthMeasurement[] = [
      { id: 1, view: 'axial', slice: 2, u1: 2, v1: 2, u2: 8, v2: 2, mm: 6.0 }
    ];
    const rois: RoiMeasurement[] = [
      {
        id: 2,
        view: 'axial',
        slice: 2,
        shape: 'ellipse',
        u1: 3,
        v1: 3,
        u2: 9,
        v2: 9,
        areaMm: 28.3,
        perimeterMm: 18.8,
        mean: 45,
        stdDev: 12,
        min: 20,
        max: 80,
        count: 30
      }
    ];

    const segOut = buildDicomSeg({
      volume: vol,
      maskData: mask,
      segments: segs,
      anonymize: true,
      anonymizationProfile: 'strict'
    });
    expect(validateDicomRoundTrip(segOut.bytes, SOP_CLASS_SEG).valid).toBe(true);

    const draft = createDraftFromTemplate(
      vol.meta.seriesInstanceUid!,
      BUILTIN_REPORT_TEMPLATES[0]
    );
    const srOut = buildDicomSr({
      volume: vol,
      draft,
      lengths,
      angles: [],
      rois,
      probes: [],
      segments: segs,
      anonymize: true,
      anonymizationProfile: 'strict'
    });
    expect(validateDicomRoundTrip(srOut.bytes, SOP_CLASS_ENHANCED_SR).valid).toBe(true);

    const rtOut = buildDicomRtStruct({
      volume: vol,
      maskData: mask,
      segments: segs,
      anonymize: true,
      anonymizationProfile: 'strict'
    });
    expect(rtOut.contourCount).toBeGreaterThan(0);
    expect(validateDicomRoundTrip(rtOut.bytes, SOP_CLASS_RTSTRUCT).valid).toBe(true);

    const gspsOut = buildDicomGsps({
      volume: vol,
      ww: 400,
      wl: 40,
      invert: false,
      lengths,
      rois,
      textAnnotations: [],
      anonymize: true,
      anonymizationProfile: 'strict'
    });
    expect(validateDicomRoundTrip(gspsOut.bytes, SOP_CLASS_GSPS).valid).toBe(true);

    // Ensure zero patient PHI leaked in any strict-anonymized DICOM byte stream
    const dec = new TextDecoder('latin1');
    for (const bytes of [segOut.bytes, srOut.bytes, rtOut.bytes, gspsOut.bytes]) {
      const txt = dec.decode(bytes);
      expect(txt).not.toContain('PEREZ');
      expect(txt).not.toContain('HC-987654');
      expect(txt).not.toContain('HOSPITAL CENTRAL');
    }
  });

  it('10. Structured report template engine deduplicates measurements + CSV/JSON exports', () => {
    const vol = makeTestVolume();
    const draft = createDraftFromTemplate('ser-1', BUILTIN_REPORT_TEMPLATES[1]);
    const lengths: LengthMeasurement[] = [
      { id: 10, view: 'axial', slice: 4, u1: 0, v1: 0, u2: 10, v2: 0, mm: 10 }
    ];
    const first = insertMeasurementsDeduplicated(draft, {
      lengths,
      angles: [],
      rois: [],
      probes: [],
      segments: []
    });
    expect(first.addedCount).toBe(1);
    const second = insertMeasurementsDeduplicated(first.draft, {
      lengths,
      angles: [],
      rois: [],
      probes: [],
      segments: []
    });
    expect(second.addedCount).toBe(0);

    const csv = exportMeasurementsCsv({
      lengths,
      angles: [],
      rois: [],
      probes: [],
      segments: []
    });
    expect(csv).toContain('10.00');
    const json = exportStudyQuantJson({
      volume: vol,
      anonymize: true,
      lengths,
      angles: [],
      rois: [],
      probes: [],
      textAnnotations: [],
      segments: [],
      urology: EMPTY_UROLOGY,
      comparisonDeltas: []
    });
    expect(json).not.toContain('PEREZ');
  });

  it('11. Rigid 3D registration recovers synthetic shift & computes landmark transform', async () => {
    const fixed = makeTestVolume({ nx: 20, ny: 20, nz: 14, spx: 1, spy: 1, spz: 1, fill: 0 });
    const moving = makeTestVolume({ nx: 20, ny: 20, nz: 14, spx: 1, spy: 1, spz: 1, fill: 0 });
    const paintSphere = (v: VolumeData, cx: number, cy: number, cz: number, r: number) => {
      for (let z = 0; z < v.nz; z++) {
        for (let y = 0; y < v.ny; y++) {
          for (let x = 0; x < v.nx; x++) {
            const d2 = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2;
            v.data[z * v.nx * v.ny + y * v.nx + x] = Math.exp(-d2 / (2 * r * r)) * 800;
          }
        }
      }
    };
    paintSphere(fixed, 10, 10, 7, 3);
    paintSphere(moving, 13, 10, 7, 3); // shifted +3 mm in X

    const before = evaluateRegistrationMetrics(fixed, moving, createIdentityTransform());
    const result = await runAutoRigidRegistration(fixed, moving, { optimizeRotation: false });
    const after = evaluateRegistrationMetrics(fixed, moving, result);
    expect(after.ncc).toBeGreaterThan(before.ncc);
    expect(after.ncc).toBeGreaterThan(0.95);
    expect(Math.abs(result.txMm - 3)).toBeLessThan(1.5);

    const lm = computeRigidFromLandmarks(fixed, moving, [
      { id: '1', label: 'P1', fixedVoxel: { x: 8, y: 8, z: 6 }, movingVoxel: { x: 11, y: 8, z: 6 } },
      { id: '2', label: 'P2', fixedVoxel: { x: 12, y: 8, z: 6 }, movingVoxel: { x: 15, y: 8, z: 6 } },
      { id: '3', label: 'P3', fixedVoxel: { x: 10, y: 12, z: 8 }, movingVoxel: { x: 13, y: 12, z: 8 } }
    ]);
    expect(Math.abs(lm.txMm - 3)).toBeLessThan(0.5);

    const slice = sampleRegisteredSliceHU(fixed, moving, 'axial', 7, result);
    expect(slice.w).toBe(20);
    expect(slice.h).toBe(20);
  });

  it('12. Advanced 3D: measurements, CPR centerline, stenosis, reversible bone hide & OBJ export', () => {
    const vol = makeTestVolume({ nx: 20, ny: 20, nz: 16, spx: 1, spy: 1, spz: 1, fill: -50 });
    for (let z = 0; z < vol.nz; z++) {
      const r = z >= 6 && z <= 9 ? 1.5 : 3.0;
      for (let y = 0; y < vol.ny; y++) {
        for (let x = 0; x < vol.nx; x++) {
          if ((x - 10) ** 2 + (y - 10) ** 2 <= r * r) {
            vol.data[z * vol.nx * vol.ny + y * vol.nx + x] = 320;
          }
        }
      }
    }
    for (let z = 2; z <= 5; z++) {
      for (let y = 1; y <= 3; y++) {
        for (let x = 1; x <= 3; x++) {
          vol.data[z * vol.nx * vol.ny + y * vol.nx + x] = 900;
        }
      }
    }

    expect(computeDistance3DMm(vol, { x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBeCloseTo(5, 4);
    expect(
      computeAngle3DDeg(vol, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })
    ).toBeCloseTo(90, 2);

    const cl = buildResampledCenterline(
      vol,
      [
        { x: 10, y: 10, z: 1 },
        { x: 10, y: 10, z: 8 },
        { x: 10, y: 10, z: 14 }
      ],
      1.0
    );
    expect(cl.length).toBeGreaterThan(8);
    const cpr = generateStraightenedCpr(vol, cl, { widthPx: 32, halfWidthMm: 8 });
    expect(cpr.data.length).toBe(cpr.w * cpr.h);

    const secRef = analyzeCrossSectionAt(vol, cpr.frames[2], 2, 2, 150, {
      sizePx: 32,
      halfWidthMm: 8
    });
    const secMid = analyzeCrossSectionAt(
      vol,
      cpr.frames[Math.floor(cpr.frames.length / 2)],
      7,
      7,
      150,
      {
        sizePx: 32,
        halfWidthMm: 8,
        referenceAreaMm2: secRef.metrics.areaMm2
      }
    );
    expect(secRef.metrics.areaMm2).toBeGreaterThan(secMid.metrics.areaMm2);
    expect(secMid.metrics.stenosisPct ?? 0).toBeGreaterThan(10);
    expect(exportCenterlineCsv([secRef.metrics, secMid.metrics])).toContain('areaMm2');

    const mask = new Uint8Array(vol.nx * vol.ny * vol.nz);
    mask[3 * vol.nx * vol.ny + 2 * vol.nx + 2] = 1; // protected voxel inside bone block
    const removed = computeAngioBoneRemoval({
      volume: vol,
      maskData: mask,
      boneThresholdHU: 500,
      dilateVoxels: 0,
      protectSegmentIds: [1]
    });
    expect(removed.hiddenVoxels).toBeGreaterThan(0);
    expect(mask[3 * vol.nx * vol.ny + 2 * vol.nx + 2] & 0x80).toBe(0);
    const restored = restoreHiddenVoxelsInMask(mask);
    expect(restored).toBe(removed.hiddenVoxels);

    const obj = exportSegmentToOBJ(vol, mask, 1, 'test_seg');
    expect(obj.vertexCount).toBeGreaterThan(0);
    expect(obj.faceCount).toBeGreaterThan(0);
    expect(obj.objText).toContain('v ');
    expect(obj.objText).toContain('f ');
  });

  it('13. Deterministic AI quantifiers (Agatston weights 1–4, Radiomics 3D & safe plugin isolation)', async () => {
    const vol = makeTestVolume({ nx: 16, ny: 16, nz: 4, spx: 1, spy: 1, spz: 3, fill: 0 });
    for (let y = 2; y <= 3; y++) {
      for (let x = 2; x <= 3; x++) {
        vol.data[1 * 256 + y * 16 + x] = 150; // weight 1
      }
    }
    for (let y = 10; y <= 11; y++) {
      for (let x = 10; x <= 11; x++) {
        vol.data[2 * 256 + y * 16 + x] = 450; // weight 4
      }
    }
    const ag = computeAgatstonCalciumScore(vol, { thresholdHU: 130, minAreaMm2: 1 });
    expect(ag.lesionCount).toBe(2);
    expect(ag.totalAgatston).toBeCloseTo(4 * 1 + 4 * 4, 1);

    const rad = computeRadiomics3D(vol, 'Full');
    expect(rad.voxelCount).toBe(vol.data.length);
    expect(rad.entropyBits).toBeGreaterThan(0);
    expect(rad.histogramBins.length).toBe(32);

    const brokenPlugin: AiQuantPluginV1 = {
      id: 'broken-test',
      apiVersion: '1.0',
      name: 'Broken',
      version: '1.0.0',
      kind: 'deterministic-local',
      regulatoryStatus: 'research-only',
      description: 'Throws intentionally',
      defaultEnabled: false,
      run: async () => {
        throw new Error('simulated crash');
      }
    };
    const audits: string[] = [];
    const safeRes = await runAiPluginSafely(brokenPlugin, { volume: vol }, (a) => audits.push(a));
    expect(safeRes.ok).toBe(false);
    expect(audits.length).toBeGreaterThan(0);
  });

  it('14. PACS DIMSE config validation & injectable mock transport', async () => {
    const cfg: PacsDimseServerConfig = {
      id: 'srv1',
      name: 'Orthanc Local',
      host: '127.0.0.1',
      port: 4242,
      calledAeTitle: 'ORTHANC',
      callingAeTitle: 'VISORTOMO',
      localMovePort: 11112,
      tlsEnabled: false,
      timeoutSec: 10
    };
    expect(validateDimseConfig(cfg).ok).toBe(true);
    expect(validateDimseConfig({ ...cfg, port: 99999 }).ok).toBe(false);
    expect(validateDimseConfig({ ...cfg, calledAeTitle: 'INVALID_TOO_LONG_AETITLE_123' }).ok).toBe(
      false
    );

    const prev = getPacsTransport();
    const mock: PacsDimseTransport = {
      cEcho: async () => ({ ok: true, latencyMs: 12, message: 'Success', calledAe: 'ORTHANC' }),
      cFind: async () => [
        {
          studyInstanceUid: '1.2.3.99',
          patientName: 'ANON^01',
          patientId: 'ID1',
          studyDate: '20260510',
          modality: 'CT',
          studyDescription: 'TC CRANEO',
          accessionNumber: 'A1',
          numberOfSeries: 2,
          numberOfInstances: 120
        }
      ],
      cMove: async () => ({ ok: true, receivedCount: 1, message: 'OK' }),
      cStore: async () => ({ ok: true, sentCount: 1, statusCode: 0, message: 'Stored' }),
      mwlFind: async () => [],
      cancel: async () => undefined
    };
    setPacsTransport(mock);
    try {
      const echo = await getPacsTransport().cEcho(cfg);
      expect(echo.ok).toBe(true);
      const studies = await getPacsTransport().cFind(cfg, { modality: 'CT' });
      expect(studies.length).toBe(1);
    } finally {
      setPacsTransport(prev);
    }
  });

  it('15. i18n ES/EN key parity & keyboard shortcut conflict detector', () => {
    const esKeys = Object.keys(TRANSLATIONS.es).sort();
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    expect(enKeys).toEqual(esKeys);

    expect(findShortcutConflicts(DEFAULT_SHORTCUTS)).toEqual([]);
    const conflicted = { ...DEFAULT_SHORTCUTS, openLibrary: DEFAULT_SHORTCUTS.commandPalette };
    expect(findShortcutConflicts(conflicted).length).toBeGreaterThan(0);
  });
});
