import type {
  DicomTagEntry,
  LoadedSeries,
  Plane2D,
  StudyMeta,
  StudyTreePatient,
  VolumeData
} from '../types/dicom';

export const DEFAULT_IOP: [number, number, number, number, number, number] = [1, 0, 0, 0, 1, 0];

/**
 * Computes unit slice normal vector from DICOM ImageOrientationPatient (row × col).
 */
export function computeSliceNormal(iop: number[]): [number, number, number] {
  const o = iop.length === 6 ? iop : DEFAULT_IOP;
  const nx = o[1] * o[5] - o[2] * o[4];
  const ny = o[2] * o[3] - o[0] * o[5];
  const nz = o[0] * o[4] - o[1] * o[3];
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-6) return [0, 0, 1];
  return [nx / len, ny / len, nz / len];
}

/**
 * Converts a 3D direction vector in DICOM LPS (Left, Posterior, Superior) patient space
 * into anatomical edge orientation letters (e.g. 'R', 'L', 'A', 'P', 'H', 'F', or oblique 'LA').
 */
export function lpsDirectionToLabel(vx: number, vy: number, vz: number): string {
  const len = Math.hypot(vx, vy, vz);
  if (len < 1e-5) return '';
  const x = vx / len;
  const y = vy / len;
  const z = vz / len;

  const components: Array<{ abs: number; char: string }> = [
    { abs: Math.abs(x), char: x >= 0 ? 'L' : 'R' },
    { abs: Math.abs(y), char: y >= 0 ? 'P' : 'A' },
    { abs: Math.abs(z), char: z >= 0 ? 'H' : 'F' }
  ];
  components.sort((a, b) => b.abs - a.abs);

  let label = components[0].char;
  if (components[1].abs > 0.38) label += components[1].char;
  return label;
}

/**
 * Derives true anatomical edge letters (top, bottom, left, right) for any 2D MPR plane,
 * accounting for DICOM ImageOrientationPatient plus live flipH / flipV / rot90 transforms.
 */
export function getPlaneOrientationLabels(
  volume: VolumeData,
  plane: Plane2D,
  flipH = false,
  flipV = false,
  rot90 = 0
): { oriT: string; oriB: string; oriL: string; oriR: string } {
  const iop = volume.geometry?.iop ?? DEFAULT_IOP;
  const row: [number, number, number] = [iop[0], iop[1], iop[2]]; // +u in axial (cols, +x)
  const col: [number, number, number] = [iop[3], iop[4], iop[5]]; // +v in axial (rows, +y)
  const norm = volume.geometry?.normal ?? computeSliceNormal(iop); // +z in volume

  // Un-transformed screen +right and +down vectors in LPS patient space
  let rightVec: [number, number, number];
  let downVec: [number, number, number];

  if (plane === 'axial') {
    rightVec = row;
    downVec = col;
  } else if (plane === 'coronal') {
    // u = +x (row), v = nz - 1 - z (-norm)
    rightVec = row;
    downVec = [-norm[0], -norm[1], -norm[2]];
  } else {
    // sagital: u = +y (col), v = nz - 1 - z (-norm)
    rightVec = col;
    downVec = [-norm[0], -norm[1], -norm[2]];
  }

  let oriR = lpsDirectionToLabel(rightVec[0], rightVec[1], rightVec[2]);
  let oriL = lpsDirectionToLabel(-rightVec[0], -rightVec[1], -rightVec[2]);
  let oriB = lpsDirectionToLabel(downVec[0], downVec[1], downVec[2]);
  let oriT = lpsDirectionToLabel(-downVec[0], -downVec[1], -downVec[2]);

  if (flipH) {
    [oriL, oriR] = [oriR, oriL];
  }
  if (flipV) {
    [oriT, oriB] = [oriB, oriT];
  }

  const turns = ((rot90 % 4) + 4) % 4;
  for (let i = 0; i < turns; i++) {
    // 90° clockwise rotation: top -> right -> bottom -> left -> top
    const prevT = oriT;
    oriT = oriL;
    oriL = oriB;
    oriB = oriR;
    oriR = prevT;
  }

  return { oriT, oriB, oriL, oriR };
}

/**
 * Converts a continuous or integer voxel index (x, y, z) to DICOM Patient LPS coordinates (mm).
 * Uses real per-slice position along the slice normal when available (handles irregular spacing).
 */
export function voxelToPatientLPS(
  volume: VolumeData,
  x: number,
  y: number,
  z: number
): [number, number, number] {
  const g = volume.geometry;
  if (!g) {
    return [x * volume.spx, y * volume.spy, z * volume.spz];
  }
  const { iop, ipp0, normal, slicePositions } = g;
  const dx = x * volume.spx;
  const dy = y * volume.spy;

  let dzMm: number;
  if (slicePositions.length === volume.nz && volume.nz > 0) {
    const zClamped = Math.max(0, Math.min(volume.nz - 1, z));
    const z0 = Math.floor(zClamped);
    const z1 = Math.min(volume.nz - 1, z0 + 1);
    const frac = zClamped - z0;
    const pInterp = slicePositions[z0] + (slicePositions[z1] - slicePositions[z0]) * frac;
    dzMm = pInterp - slicePositions[0];
  } else {
    dzMm = z * volume.spz;
  }

  return [
    ipp0[0] + dx * iop[0] + dy * iop[3] + dzMm * normal[0],
    ipp0[1] + dx * iop[1] + dy * iop[4] + dzMm * normal[1],
    ipp0[2] + dx * iop[2] + dy * iop[5] + dzMm * normal[2]
  ];
}

/**
 * Converts DICOM Patient LPS coordinates (mm) into the nearest continuous voxel coordinate
 * in the target volume. Useful for explicit spatial comparison between two series sharing
 * the same FrameOfReferenceUID.
 */
export function patientLPSToVoxel(
  volume: VolumeData,
  lps: [number, number, number]
): { x: number; y: number; z: number; inBounds: boolean } {
  const g = volume.geometry;
  if (!g) {
    const x = lps[0] / Math.max(1e-4, volume.spx);
    const y = lps[1] / Math.max(1e-4, volume.spy);
    const z = lps[2] / Math.max(1e-4, volume.spz);
    return {
      x: Math.max(0, Math.min(volume.nx - 1, Math.round(x))),
      y: Math.max(0, Math.min(volume.ny - 1, Math.round(y))),
      z: Math.max(0, Math.min(volume.nz - 1, Math.round(z))),
      inBounds: x >= 0 && x <= volume.nx - 1 && y >= 0 && y <= volume.ny - 1 && z >= 0 && z <= volume.nz - 1
    };
  }

  const rx = lps[0] - g.ipp0[0];
  const ry = lps[1] - g.ipp0[1];
  const rz = lps[2] - g.ipp0[2];

  const dxMm = rx * g.iop[0] + ry * g.iop[1] + rz * g.iop[2];
  const dyMm = rx * g.iop[3] + ry * g.iop[4] + rz * g.iop[5];
  const dzMm = rx * g.normal[0] + ry * g.normal[1] + rz * g.normal[2];

  const xRaw = dxMm / Math.max(1e-4, volume.spx);
  const yRaw = dyMm / Math.max(1e-4, volume.spy);

  let zRaw = dzMm / Math.max(1e-4, volume.spz);
  const sp = g.slicePositions;
  if (sp.length === volume.nz && volume.nz > 1) {
    const targetP = sp[0] + dzMm;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < sp.length; i++) {
      const d = Math.abs(sp[i] - targetP);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    zRaw = bestIdx;
  }

  const inBounds =
    xRaw >= -0.5 &&
    xRaw <= volume.nx - 0.5 &&
    yRaw >= -0.5 &&
    yRaw <= volume.ny - 0.5 &&
    zRaw >= -0.5 &&
    zRaw <= volume.nz - 0.5;

  return {
    x: Math.max(0, Math.min(volume.nx - 1, Math.round(xRaw))),
    y: Math.max(0, Math.min(volume.ny - 1, Math.round(yRaw))),
    z: Math.max(0, Math.min(volume.nz - 1, Math.round(zRaw))),
    inBounds
  };
}

/**
 * Formats DICOM TM (HHMMSS.frac) into readable HH:MM:SS.
 */
export function formatDicomTime(raw?: string): string {
  if (!raw) return '—';
  const clean = raw.trim().split('.')[0];
  if (/^\d{6}$/.test(clean)) {
    return `${clean.slice(0, 2)}:${clean.slice(2, 4)}:${clean.slice(4, 6)}`;
  }
  if (/^\d{4}$/.test(clean)) {
    return `${clean.slice(0, 2)}:${clean.slice(2, 4)}`;
  }
  return clean || '—';
}

/**
 * Conservative phase inference based strictly on DICOM SeriesDescription keywords.
 * Always informational (never a validated diagnostic assertion).
 */
export function inferStudyPhase(seriesDesc: string, modality: string): string {
  const d = seriesDesc.toLowerCase();
  if (d.includes('scout') || d.includes('topo') || d.includes('localiz') || d.includes('surview')) {
    return 'Localizador';
  }
  if (d.includes('excret') || d.includes('uro') || d.includes('tardi') || d.includes('delay') || d.includes('elim')) {
    return 'Excretora / Tardía';
  }
  if (d.includes('nefro') || d.includes('nephro')) {
    return 'Nefrográfica';
  }
  if (d.includes('cortico') || d.includes('arter') || d.includes('angio') || d.includes('cta')) {
    return 'Arterial / Corticomed.';
  }
  if (d.includes('portal') || d.includes('venos') || d.includes('pvp')) {
    return 'Portal / Venosa';
  }
  if (d.includes('simple') || d.includes('basal') || d.includes('sin cont') || d.includes('non-con') || d.includes('unenh') || d.includes('ncct') || d.includes('nativ')) {
    return 'Simple / Sin contraste';
  }
  if (d.includes('cor') && !d.includes('cort')) return 'Reconstrucción Coronal';
  if (d.includes('sag')) return 'Reconstrucción Sagital';
  if (d.includes('mip')) return 'MIP';
  return modality === 'CT' ? 'Estándar' : modality;
}

/**
 * Groups flat loaded DICOM series into a Patient -> Study -> Series clinical tree,
 * flagging multiphase studies when >= 2 series differ in inferred contrast phase or acquisition time.
 */
export function groupSeriesHierarchy(seriesList: LoadedSeries[]): StudyTreePatient[] {
  const patientMap = new Map<string, StudyTreePatient>();

  for (const s of seriesList) {
    let patient = patientMap.get(s.patientKey);
    if (!patient) {
      patient = {
        patientKey: s.patientKey,
        patientName: s.patientName,
        patientId: s.patientId,
        studies: []
      };
      patientMap.set(s.patientKey, patient);
    }

    let study = patient.studies.find((st) => st.studyUid === s.studyUid);
    if (!study) {
      study = {
        studyUid: s.studyUid,
        studyDesc: s.studyDesc,
        studyDate: s.studyDate,
        studyTime: s.studyTime,
        modalities: [],
        isMultiphase: false,
        series: []
      };
      patient.studies.push(study);
    }

    study.series.push(s);
    if (!study.modalities.includes(s.modality)) {
      study.modalities.push(s.modality);
    }
  }

  const patients = Array.from(patientMap.values());
  for (const p of patients) {
    p.studies.sort((a, b) => `${b.studyDate} ${b.studyTime}`.localeCompare(`${a.studyDate} ${a.studyTime}`));
    for (const st of p.studies) {
      st.series.sort((a, b) => a.seriesNumber - b.seriesNumber || b.sliceCount - a.sliceCount);
      const nonScout = st.series.filter((s) => s.phaseLabel !== 'Localizador' && s.sliceCount >= 3);
      const distinctPhases = new Set(
        nonScout
          .map((s) => s.phaseLabel)
          .filter((ph) =>
            [
              'Simple / Sin contraste',
              'Arterial / Corticomed.',
              'Portal / Venosa',
              'Nefrográfica',
              'Excretora / Tardía'
            ].includes(ph)
          )
      );
      const distinctAcqTimes = new Set(
        nonScout.map((s) => s.acquisitionTime).filter((t) => t && t !== '—')
      );
      st.isMultiphase = distinctPhases.size >= 2 || (nonScout.length >= 2 && distinctAcqTimes.size >= 2);
    }
  }

  return patients;
}

function shortStableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

const PHI_TAG_SET = new Set([
  '(0010,0010)', // PatientName
  '(0010,0020)', // PatientID
  '(0010,0030)', // PatientBirthDate
  '(0010,1000)', // OtherPatientIDs
  '(0010,1040)', // PatientAddress
  '(0010,2154)', // PatientTelephoneNumbers
  '(0008,0050)', // AccessionNumber
  '(0008,0080)', // InstitutionName
  '(0008,0081)', // InstitutionAddress
  '(0008,0090)', // ReferringPhysicianName
  '(0008,1048)', // PhysiciansOfRecord
  '(0008,1050)', // PerformingPhysicianName
  '(0008,1070)' // OperatorsName
]);

/**
 * Returns a privacy-safe copy of StudyMeta when anonymization mode is active.
 */
export function getDisplayMeta(meta: StudyMeta, anonymize: boolean): StudyMeta {
  if (!anonymize) return meta;
  const code = shortStableHash(`${meta.patientId}|${meta.patient}`);
  return {
    ...meta,
    patient: `ANON-${code.slice(0, 6)}`,
    patientId: `ID-${code}`,
    institution: 'Institución anonimizada',
    studyDate: meta.studyDate && meta.studyDate.length >= 4 ? `${meta.studyDate.slice(0, 4)}-XX-XX` : '—'
  };
}

/**
 * Masks identifying DICOM tags in the inspector and exported JSON/reports when anonymize is enabled.
 */
export function getDisplayTags(tags: DicomTagEntry[], anonymize: boolean): DicomTagEntry[] {
  if (!anonymize) return tags;
  return tags.map((t) =>
    PHI_TAG_SET.has(t.tag.toUpperCase()) ? { ...t, value: '[ANONIMIZADO]' } : t
  );
}

/**
 * Computes human-readable label for common DICOM Transfer Syntax UIDs.
 */
export function describeTransferSyntax(uid: string): string {
  const map: Record<string, string> = {
    '1.2.840.10008.1.2': 'Implicit VR Little Endian',
    '1.2.840.10008.1.2.1': 'Explicit VR Little Endian',
    '1.2.840.10008.1.2.1.99': 'Deflated Explicit VR LE',
    '1.2.840.10008.1.2.2': 'Explicit VR Big Endian',
    '1.2.840.10008.1.2.4.50': 'JPEG Baseline (8-bit)',
    '1.2.840.10008.1.2.4.51': 'JPEG Extended (12-bit)',
    '1.2.840.10008.1.2.4.57': 'JPEG Lossless P14',
    '1.2.840.10008.1.2.4.70': 'JPEG Lossless SV1',
    '1.2.840.10008.1.2.4.80': 'JPEG-LS Lossless',
    '1.2.840.10008.1.2.4.81': 'JPEG-LS Near-Lossless',
    '1.2.840.10008.1.2.4.90': 'JPEG 2000 Lossless',
    '1.2.840.10008.1.2.4.91': 'JPEG 2000',
    '1.2.840.10008.1.2.5': 'RLE Lossless'
  };
  return map[uid] || uid;
}
