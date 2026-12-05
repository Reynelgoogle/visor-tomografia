import dicomParser from 'dicom-parser';
import type { DicomDirEntry } from '../types/dicom';

export interface ParsedDicomDir {
  entries: DicomDirEntry[];
  referencedPaths: string[];
  patientCount: number;
  studyCount: number;
  seriesCount: number;
  imageCount: number;
  warnings: string[];
}

function normalizeRefPath(raw: string): string {
  return raw
    .split(/[\\/]+/)
    .map((seg) => seg.trim())
    .filter(Boolean)
    .join('/')
    .toLowerCase();
}

/**
 * Parses a standard DICOM Part 10 DICOMDIR file reading `DirectoryRecordSequence (0004,1220)`
 * and extracting PATIENT, STUDY, SERIES, and IMAGE records along with `ReferencedFileID (0004,1500)`.
 */
export function parseDicomDir(buffer: ArrayBuffer): ParsedDicomDir {
  const bytes = new Uint8Array(buffer);
  const warnings: string[] = [];
  if (bytes.byteLength < 132) {
    return {
      entries: [],
      referencedPaths: [],
      patientCount: 0,
      studyCount: 0,
      seriesCount: 0,
      imageCount: 0,
      warnings: ['Archivo DICOMDIR demasiado pequeño.']
    };
  }

  let ds: dicomParser.DataSet;
  try {
    ds = dicomParser.parseDicom(bytes);
  } catch (err) {
    return {
      entries: [],
      referencedPaths: [],
      patientCount: 0,
      studyCount: 0,
      seriesCount: 0,
      imageCount: 0,
      warnings: [`Error al parsear DICOMDIR: ${err instanceof Error ? err.message : 'inválido'}`]
    };
  }

  const seq = ds.elements.x00041220;
  if (!seq || !Array.isArray(seq.items) || seq.items.length === 0) {
    return {
      entries: [],
      referencedPaths: [],
      patientCount: 0,
      studyCount: 0,
      seriesCount: 0,
      imageCount: 0,
      warnings: ['DICOMDIR no contiene DirectoryRecordSequence (0004,1220).']
    };
  }

  const entries: DicomDirEntry[] = [];
  const referencedPaths: string[] = [];
  let patientCount = 0;
  let studyCount = 0;
  let seriesCount = 0;
  let imageCount = 0;

  let curPatientName = '';
  let curPatientId = '';
  let curStudyUid = '';
  let curStudyDesc = '';
  let curStudyDate = '';
  let curSeriesUid = '';
  let curSeriesDesc = '';
  let curModality = '';

  for (const item of seq.items) {
    const ids = item.dataSet;
    if (!ids) continue;
    const rawType = (ids.string('x00041430') || '').trim().toUpperCase();
    const refRaw = (ids.string('x00041500') || '').trim();
    const refPath = refRaw ? normalizeRefPath(refRaw) : undefined;

    if (rawType === 'PATIENT') {
      patientCount++;
      curPatientName = (ids.string('x00100010') || '').replace(/\^+/g, ' ').trim();
      curPatientId = (ids.string('x00100020') || '').trim();
      entries.push({
        recordType: 'PATIENT',
        patientName: curPatientName,
        patientId: curPatientId
      });
    } else if (rawType === 'STUDY') {
      studyCount++;
      curStudyUid = (ids.string('x0020000d') || '').trim();
      curStudyDesc = (ids.string('x00081030') || '').trim();
      curStudyDate = (ids.string('x00080020') || '').trim();
      entries.push({
        recordType: 'STUDY',
        patientName: curPatientName,
        patientId: curPatientId,
        studyUid: curStudyUid,
        studyDesc: curStudyDesc,
        studyDate: curStudyDate
      });
    } else if (rawType === 'SERIES') {
      seriesCount++;
      curSeriesUid = (ids.string('x0020000e') || '').trim();
      curSeriesDesc = (ids.string('x0008103e') || '').trim();
      curModality = (ids.string('x00080060') || '').trim().toUpperCase();
      entries.push({
        recordType: 'SERIES',
        studyUid: curStudyUid,
        seriesUid: curSeriesUid,
        seriesDesc: curSeriesDesc,
        modality: curModality
      });
    } else if (rawType === 'IMAGE') {
      imageCount++;
      const sop = (ids.string('x00041511') || ids.string('x00080018') || '').trim();
      const inst = ids.intString('x00200013');
      if (refPath) referencedPaths.push(refPath);
      entries.push({
        recordType: 'IMAGE',
        studyUid: curStudyUid,
        seriesUid: curSeriesUid,
        modality: curModality,
        sopInstanceUid: sop || undefined,
        referencedFileId: refPath,
        instanceNumber: typeof inst === 'number' && Number.isFinite(inst) ? inst : undefined
      });
    } else {
      entries.push({
        recordType: 'OTHER',
        referencedFileId: refPath
      });
    }
  }

  return {
    entries,
    referencedPaths,
    patientCount,
    studyCount,
    seriesCount,
    imageCount,
    warnings
  };
}

/**
 * Matches DICOMDIR `ReferencedFileID` paths against a dropped folder's File list
 * (`webkitRelativePath` or `name`), returning files ordered per DICOMDIR first
 * plus count of missing referenced files.
 */
export function resolveDicomDirFiles(
  dicomDir: ParsedDicomDir,
  files: File[]
): { orderedFiles: File[]; matchedCount: number; missingCount: number } {
  if (dicomDir.referencedPaths.length === 0) {
    return { orderedFiles: files, matchedCount: 0, missingCount: 0 };
  }

  const byRel = new Map<string, File>();
  const byTail = new Map<string, File>();
  for (const f of files) {
    const relRaw = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const norm = normalizeRefPath(relRaw);
    byRel.set(norm, f);
    // Strip top-level root folder (e.g. "CD_ROOT/DICOM/IM0001" -> "dicom/im0001")
    const slash = norm.indexOf('/');
    if (slash >= 0) {
      byRel.set(norm.slice(slash + 1), f);
    }
    const base = norm.split('/').pop() || norm;
    if (!byTail.has(base)) byTail.set(base, f);
  }

  const used = new Set<File>();
  const matched: File[] = [];
  let missingCount = 0;

  for (const ref of dicomDir.referencedPaths) {
    let found = byRel.get(ref);
    if (!found) {
      // Suffix match for nested folders
      for (const [k, f] of byRel.entries()) {
        if (k.endsWith(`/${ref}`) || k === ref) {
          found = f;
          break;
        }
      }
    }
    if (!found) {
      const tail = ref.split('/').pop() || ref;
      found = byTail.get(tail);
    }
    if (found && !used.has(found)) {
      used.add(found);
      matched.push(found);
    } else if (!found) {
      missingCount++;
    }
  }

  // Keep any extra non-indexed files at the end so nothing real is silently dropped
  const extras = files.filter((f) => !used.has(f) && f.name.toLowerCase() !== 'dicomdir');
  return {
    orderedFiles: [...matched, ...extras],
    matchedCount: matched.length,
    missingCount
  };
}
