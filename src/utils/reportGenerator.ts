import { jsPDF } from 'jspdf';
import type {
  AngleMeasurement,
  CapturedSnapshot,
  ColorMapId,
  ComparisonDeltaEntry,
  HuProbe,
  LengthMeasurement,
  MprProjectionMode,
  Plane2D,
  RoiMeasurement,
  SegmentItem,
  StudyMeta,
  TextAnnotation,
  UrologyCaseData,
  VolumeData
} from '../types/dicom';
import { getDisplayMeta } from '../dicom/dicomGeometry';
import { get2DColorLut } from './colormaps';
import { extractMprSliceHU, getPlaneDims } from './mprEngine';
import { computeUreterPathLengthMm } from './storagePersistence';

export type ReportTemplateId = 'general' | 'uro_stone' | 'renal_mass' | 'followup';

export interface ReportTemplateDef {
  id: ReportTemplateId;
  label: string;
  defaultTitle: string;
  defaultTechnique: string;
}

export const REPORT_TEMPLATES: ReportTemplateDef[] = [
  {
    id: 'general',
    label: 'General TC / MPR',
    defaultTitle: 'Informe Técnico de Revisión DICOM',
    defaultTechnique: 'Revisión multiplanar (axial, coronal, sagital) y reconstrucción volumétrica interactiva.'
  },
  {
    id: 'uro_stone',
    label: 'Uro-TC / Litiasis',
    defaultTitle: 'Informe Estructurado de Urolitiasis',
    defaultTechnique: 'Estudio tomográfico de tracto urinario con evaluación de atenuación (HU), ejes máximos y SSD.'
  },
  {
    id: 'renal_mass',
    label: 'Masa Renal',
    defaultTitle: 'Informe Estructurado de Lesión Renal',
    defaultTechnique: 'Análisis multiplanar y volumétrico con descriptores anatómicos tipo RENAL (sin puntuación automática).'
  },
  {
    id: 'followup',
    label: 'Seguimiento Evolutivo',
    defaultTitle: 'Informe de Comparación Evolutiva',
    defaultTechnique: 'Comparación pareada entre estudio previo y actual con registro explícito de diámetros e intervalo.'
  }
];

export interface PdfReportParams {
  volume: VolumeData;
  anonymize: boolean;
  templateId: ReportTemplateId;
  title: string;
  technique: string;
  observations: string;
  conclusions: string;
  ww: number;
  wl: number;
  projMode: MprProjectionMode;
  slabMm: number;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  segments: SegmentItem[];
  urology: UrologyCaseData;
  comparisonDeltas: ComparisonDeltaEntry[];
  snapshots: CapturedSnapshot[];
}

export function exportClinicalPdfReport(params: PdfReportParams): string {
  const {
    volume,
    anonymize,
    title,
    technique,
    observations,
    conclusions,
    ww,
    wl,
    projMode,
    slabMm,
    lengths,
    angles,
    rois,
    probes,
    textAnnotations,
    segments,
    urology,
    comparisonDeltas,
    snapshots
  } = params;

  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = margin;

  const meta = getDisplayMeta(volume.meta, anonymize);
  const generatedAt = new Date().toLocaleString('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 18) {
      doc.addPage();
      y = margin;
    }
  };

  const sectionHeading = (text: string) => {
    ensureSpace(12);
    y += 3;
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setDrawColor(14, 116, 144);
    doc.setLineWidth(0.7);
    doc.line(margin, y, margin, y + 6.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(text.toUpperCase(), margin + 3, y + 4.5);
    y += 9;
  };

  const writeWrapped = (text: string, size = 8.5, color: [number, number, number] = [30, 41, 59], italic = false) => {
    if (!text.trim()) return;
    doc.setFont('helvetica', italic ? 'italic' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines = doc.splitTextToSize(text.trim(), contentW) as string[];
    const lh = size * 0.44;
    for (const line of lines) {
      ensureSpace(lh + 1);
      doc.text(line, margin, y);
      y += lh;
    }
    y += 1.5;
  };

  const drawKeyValueGrid = (rows: Array<[string, string]>, cols = 2) => {
    const colW = contentW / cols;
    const rowH = 5.1;
    doc.setFontSize(8);
    for (let i = 0; i < rows.length; i += cols) {
      ensureSpace(rowH + 1);
      for (let c = 0; c < cols; c++) {
        const pair = rows[i + c];
        if (!pair) continue;
        const x = margin + c * colW;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text(`${pair[0]}:`, x, y);
        const labelW = doc.getTextWidth(`${pair[0]}: `);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        const val = doc.splitTextToSize(pair[1] || '—', Math.max(12, colW - labelW - 3))[0] || '—';
        doc.text(String(val), x + labelW, y);
      }
      y += rowH;
    }
  };

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(title || 'Informe Técnico DICOM', margin, 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Visor MPR · 3D  |  Generado: ${generatedAt}${anonymize ? '  |  MODO ANONIMIZADO' : ''}`,
    margin,
    18
  );
  y = 30;

  // Warning banner for non-calibrated / irregular data
  const notices: string[] = [];
  if (volume.geometry && !volume.geometry.hasPhysicalSpacing) {
    notices.push('Sin calibración PixelSpacing física explícita; mediciones en mm son aproximadas.');
  }
  if (volume.geometry?.irregularSpacing) {
    notices.push(
      `Espaciado Z irregular detectado (${volume.geometry.minGapMm.toFixed(2)}–${volume.geometry.maxGapMm.toFixed(2)} mm).`
    );
  }
  if (volume.geometry && Math.abs(volume.geometry.gantryTiltDeg) > 0.5) {
    notices.push(`Inclinación de gantry: ${volume.geometry.gantryTiltDeg.toFixed(1)}°.`);
  }
  if (notices.length > 0) {
    const boxH = 5 + notices.length * 4;
    ensureSpace(boxH + 3);
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.rect(margin, y, contentW, boxH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(120, 53, 15);
    notices.forEach((n, idx) => {
      doc.text(`• ${n}`, margin + 3, y + 4.2 + idx * 4);
    });
    y += boxH + 3;
  }

  // Patient & Study Metadata
  sectionHeading('1. Identificación y Trazabilidad DICOM');
  drawKeyValueGrid([
    ['Paciente', meta.patient],
    ['ID Paciente', meta.patientId],
    ['Estudio', meta.study],
    ['Fecha / Hora', `${meta.studyDate}${meta.studyTime ? ` · ${meta.studyTime}` : ''}`],
    ['Serie', meta.series],
    ['Modalidad / Fase', `${meta.modality}${meta.phaseLabel ? ` · ${meta.phaseLabel}` : ''}`],
    ['Equipo', `${meta.manufacturer}${meta.manufacturerModel ? ` ${meta.manufacturerModel}` : ''}`],
    ['Institución', meta.institution],
    ['Matriz', `${volume.nx} × ${volume.ny} × ${volume.nz}`],
    ['Voxel (mm)', `${volume.spx.toFixed(2)} × ${volume.spy.toFixed(2)} × ${volume.spz.toFixed(2)}`],
    ['Ventana activa', `WW ${Math.round(ww)} / WL ${Math.round(wl)}`],
    ['Proyección MPR', projMode === 'thin' ? 'Corte fino' : `${projMode.toUpperCase()} (${slabMm.toFixed(0)} mm)`]
  ]);
  y += 1;
  doc.setFont('courier', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  const uids = [
    `StudyInstanceUID:  ${meta.studyInstanceUid || 'No disponible'}`,
    `SeriesInstanceUID: ${meta.seriesInstanceUid || 'No disponible'}`,
    `SOPInstanceUID[0]: ${meta.sopInstanceUidFirst || 'No disponible'}`
  ];
  for (const u of uids) {
    ensureSpace(3.8);
    doc.text(u, margin, y);
    y += 3.5;
  }

  // Technique / Observations / Conclusions
  if (technique.trim()) {
    sectionHeading('2. Técnica');
    writeWrapped(technique);
  }
  if (observations.trim()) {
    sectionHeading('3. Observaciones / Hallazgos');
    writeWrapped(observations);
  }

  // Quantitative Measurements
  const hasAnyMeas =
    lengths.length > 0 ||
    angles.length > 0 ||
    rois.length > 0 ||
    probes.length > 0 ||
    textAnnotations.length > 0;
  if (hasAnyMeas) {
    sectionHeading('4. Mediciones y Anotaciones 2D');

    if (lengths.length > 0) {
      writeWrapped('Distancias lineales:', 8.2, [15, 23, 42]);
      lengths.forEach((m, i) => {
        ensureSpace(4.2);
        doc.setFont('courier', 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(30, 41, 59);
        doc.text(
          `L${i + 1}  ${m.view.toUpperCase().padEnd(8)} corte #${String(m.slice + 1).padEnd(4)}  ${m.mm.toFixed(2)} mm${m.label ? `  (${m.label})` : ''}`,
          margin + 2,
          y
        );
        y += 3.9;
      });
      y += 1.5;
    }

    if (angles.length > 0) {
      writeWrapped('Ángulos:', 8.2, [15, 23, 42]);
      angles.forEach((a, i) => {
        ensureSpace(4.2);
        doc.setFont('courier', 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(30, 41, 59);
        doc.text(
          `A${i + 1}  ${a.view.toUpperCase().padEnd(8)} corte #${String(a.slice + 1).padEnd(4)}  ${a.deg.toFixed(1)}°`,
          margin + 2,
          y
        );
        y += 3.9;
      });
      y += 1.5;
    }

    if (rois.length > 0) {
      writeWrapped('Regiones de interés (ROI — desviación estándar Welford):', 8.2, [15, 23, 42]);
      rois.forEach((r, i) => {
        ensureSpace(4.4);
        doc.setFont('courier', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(30, 41, 59);
        doc.text(
          `R${i + 1} [${r.shape}] ${r.view} #${r.slice + 1}: media ${r.mean.toFixed(1)} ± ${r.stdDev.toFixed(1)} HU | min ${r.min.toFixed(0)} / max ${r.max.toFixed(0)} | área ${r.areaMm.toFixed(1)} mm² | perím ${r.perimeterMm.toFixed(1)} mm (n=${r.count})`,
          margin + 2,
          y
        );
        y += 4.0;
      });
      y += 1.5;
    }

    if (probes.length > 0) {
      writeWrapped('Sondas puntuales HU:', 8.2, [15, 23, 42]);
      probes.forEach((p, i) => {
        ensureSpace(4.0);
        doc.setFont('courier', 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(30, 41, 59);
        doc.text(
          `P${i + 1} ${p.view} #${p.slice + 1} (${p.x},${p.y},${p.z}): ${p.hu.toFixed(1)} HU`,
          margin + 2,
          y
        );
        y += 3.8;
      });
      y += 1.5;
    }

    if (textAnnotations.length > 0) {
      writeWrapped('Anotaciones:', 8.2, [15, 23, 42]);
      textAnnotations.forEach((an) => {
        ensureSpace(4.0);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(30, 41, 59);
        doc.text(
          `• [${an.kind.toUpperCase()}] ${an.view} #${an.slice + 1}: ${an.label}`,
          margin + 2,
          y
        );
        y += 4.0;
      });
    }
  }

  // 3D Segments
  if (segments.length > 0) {
    sectionHeading('5. Estructuras Segmentadas 3D (Volumen Voxel)');
    writeWrapped(
      'Nota: Los volúmenes mostrados corresponden al conteo físico de vóxeles segmentados en la máscara 3D (diferente del cálculo manual por fórmula elipsoide).',
      7.4,
      [71, 85, 105],
      true
    );
    segments.forEach((s, i) => {
      ensureSpace(4.4);
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(30, 41, 59);
      const maxPart = typeof s.maxHU === 'number' ? ` | máx ${s.maxHU.toFixed(0)} HU` : '';
      doc.text(
        `S${i + 1} ${s.name.slice(0, 24).padEnd(24)}  ${s.volumeMl.toFixed(2)} mL  | media ${s.meanHU.toFixed(0)} HU${maxPart}  | ${s.method || 'region-grow'} (${s.voxelCount.toLocaleString()} vox)`,
        margin + 2,
        y
      );
      y += 4.1;
    });
  }

  // Urology Module Sheet
  const hasUrology =
    urology.stones.length > 0 ||
    urology.masses.length > 0 ||
    urology.ureterTrack.length > 0 ||
    urology.pelvis.prostateEllipsoidMl !== null ||
    urology.pelvis.bladderEllipsoidMl !== null ||
    urology.pelvis.pelvicLesionNotes.trim().length > 0 ||
    urology.pelvis.uroCtUreterNotes.trim().length > 0;

  if (hasUrology) {
    sectionHeading('6. Módulo Clínico de Urología');

    if (urology.stones.length > 0) {
      writeWrapped('Litiasis urinaria:', 8.4, [15, 23, 42]);
      urology.stones.forEach((st, i) => {
        const volText =
          st.segmentedVolumeMl !== undefined
            ? `Elipsoide manual: ${st.manualEllipsoidMl.toFixed(2)} mL | Segmentado: ${st.segmentedVolumeMl.toFixed(2)} mL`
            : `Elipsoide manual: ${st.manualEllipsoidMl.toFixed(2)} mL`;
        const ssdText = st.ssdMm !== null ? ` | SSD: ${st.ssdMm.toFixed(1)} mm` : '';
        const deltaText =
          typeof st.priorMaxMm === 'number'
            ? ` | Previo: ${st.priorMaxMm.toFixed(1)} mm (Δ ${(st.maxDiameterMm - st.priorMaxMm).toFixed(1)} mm)`
            : '';
        writeWrapped(
          `#${i + 1} ${st.laterality} — ${st.location}: ${st.axisXmm.toFixed(1)}×${st.axisYmm.toFixed(1)}×${st.axisZmm.toFixed(1)} mm (Ø máx ${st.maxDiameterMm.toFixed(1)} mm) | HU media ${st.meanHU.toFixed(0)} / máx ${st.maxHU.toFixed(0)} | ${volText}${ssdText} | Hidronefrosis: ${st.hydronephrosis}${deltaText}${st.notes ? ` | Notas: ${st.notes}` : ''}`,
          7.6
        );
      });
      writeWrapped(
        'Aviso clínico: No se infiere ni clasifica composición química de los cálculos a partir de valores HU.',
        7.3,
        [146, 64, 14],
        true
      );
    }

    if (urology.masses.length > 0) {
      writeWrapped('Masas renales (descriptores anatómicos tipo RENAL sin puntuación automática):', 8.4, [15, 23, 42]);
      urology.masses.forEach((rm, i) => {
        const volText =
          rm.segmentedVolMl !== undefined
            ? `Elipsoide: ${rm.ellipsoidVolMl.toFixed(2)} mL | Segmentado: ${rm.segmentedVolMl.toFixed(2)} mL`
            : `Elipsoide: ${rm.ellipsoidVolMl.toFixed(2)} mL`;
        writeWrapped(
          `#${i + 1} Riñón ${rm.laterality}: ${rm.axisXmm.toFixed(1)}×${rm.axisYmm.toFixed(1)}×${rm.axisZmm.toFixed(1)} mm (${volText}) | ${rm.exophyticProp} | Cercanía seno: ${rm.nearnessSinusMm} | ${rm.anteriorPosterior} | ${rm.polarLocation}${rm.sinusRelation ? ` | Seno: ${rm.sinusRelation}` : ''}${rm.collectingSystemRelation ? ` | Sist. colector: ${rm.collectingSystemRelation}` : ''}${rm.notes ? ` | ${rm.notes}` : ''}`,
          7.6
        );
      });
    }

    if (urology.ureterTrack.length > 0 || urology.pelvis.uroCtUreterNotes.trim()) {
      const lenR = computeUreterPathLengthMm(urology.ureterTrack, volume, 'Derecho');
      const lenL = computeUreterPathLengthMm(urology.ureterTrack, volume, 'Izquierdo');
      writeWrapped(
        `Uro-TC / Seguimiento ureteral — Hidronefrosis: ${urology.pelvis.uroCtHydronephrosis} | Puntos D: ${urology.ureterTrack.filter((p) => p.side === 'Derecho').length} (${lenR.toFixed(1)} mm) | Puntos I: ${urology.ureterTrack.filter((p) => p.side === 'Izquierdo').length} (${lenL.toFixed(1)} mm)${urology.pelvis.uroCtUreterNotes ? ` | ${urology.pelvis.uroCtUreterNotes}` : ''}`,
        7.7
      );
    }

    if (
      urology.pelvis.prostateEllipsoidMl !== null ||
      urology.pelvis.bladderEllipsoidMl !== null ||
      urology.pelvis.pelvicLesionNotes.trim()
    ) {
      if (urology.pelvis.prostateEllipsoidMl !== null) {
        writeWrapped(
          `Próstata (elipsoide π/6): ${urology.pelvis.prostateTransverseMm ?? '—'}×${urology.pelvis.prostateApMm ?? '—'}×${urology.pelvis.prostateCcMm ?? '—'} mm → ${urology.pelvis.prostateEllipsoidMl.toFixed(1)} mL.`,
          7.8
        );
        writeWrapped(
          'Limitación técnica: La TC presenta menor resolución de contraste tisular que la RM multiparamétrica para la caracterización zonal prostática.',
          7.2,
          [146, 64, 14],
          true
        );
      }
      if (urology.pelvis.bladderEllipsoidMl !== null) {
        writeWrapped(
          `Vejiga (elipsoide π/6): ${urology.pelvis.bladderTransverseMm ?? '—'}×${urology.pelvis.bladderApMm ?? '—'}×${urology.pelvis.bladderCcMm ?? '—'} mm → ${urology.pelvis.bladderEllipsoidMl.toFixed(1)} mL.`,
          7.8
        );
      }
      if (urology.pelvis.pelvicLesionNotes.trim()) {
        writeWrapped(`Notas pélvicas: ${urology.pelvis.pelvicLesionNotes}`, 7.7);
      }
    }
  }

  // Comparison evolution table
  if (comparisonDeltas.length > 0) {
    sectionHeading('7. Comparación Evolutiva (Previo vs Actual)');
    comparisonDeltas.forEach((d, i) => {
      const diff = d.currentMm - d.priorMm;
      const pct = d.priorMm > 0 ? (diff / d.priorMm) * 100 : 0;
      const sign = diff > 0 ? '+' : '';
      writeWrapped(
        `#${i + 1} ${d.label}: previo ${d.priorMm.toFixed(1)} mm → actual ${d.currentMm.toFixed(1)} mm (${sign}${diff.toFixed(1)} mm / ${sign}${pct.toFixed(1)}%)${d.notes ? ` — ${d.notes}` : ''}`,
        7.8
      );
    });
  }

  // Conclusions
  if (conclusions.trim()) {
    sectionHeading('Conclusiones / Impresión');
    writeWrapped(conclusions, 8.8, [15, 23, 42]);
  }

  // Embedded snapshots (2 per row)
  if (snapshots.length > 0) {
    sectionHeading(`Capturas Adjuntas (${snapshots.length})`);
    const cellW = (contentW - 6) / 2;
    const cellH = 66;
    for (let i = 0; i < snapshots.length; i += 2) {
      ensureSpace(cellH + 12);
      for (let c = 0; c < 2; c++) {
        const snap = snapshots[i + c];
        if (!snap) continue;
        const x = margin + c * (cellW + 6);
        doc.setFillColor(0, 0, 0);
        doc.rect(x, y, cellW, cellH, 'F');
        try {
          const fmt = snap.dataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
          doc.addImage(snap.dataUrl, fmt, x + 0.5, y + 0.5, cellW - 1, cellH - 1, undefined, 'FAST');
        } catch {
          doc.setTextColor(255, 255, 255);
          doc.setFontSize(7);
          doc.text('Imagen no embebible', x + 4, y + cellH / 2);
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(51, 65, 85);
        doc.text(`${snap.view} · ${snap.caption || 'Captura'}`, x, y + cellH + 3.8);
      }
      y += cellH + 9;
    }
  }

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Herramienta de visualización de apoyo técnico. No certificada como dispositivo médico diagnóstico. Validar en estación clínica oficial.',
      margin,
      pageH - 7.5
    );
    doc.setFont('helvetica', 'normal');
    doc.text(`Pág. ${p}/${pageCount}`, pageW - margin, pageH - 7.5, { align: 'right' });
  }

  const safeSlug = (anonymize ? meta.patientId : meta.patient || 'estudio')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32);
  const filename = `informe_dicom_${safeSlug}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
  return filename;
}

/* ======================== Real DICOM Secondary Capture (.dcm) ======================== */

function encodeAscii(str: string, padByte: number): Uint8Array {
  const clean = str.replace(/[^\x20-\x7e]/g, ' ');
  const len = clean.length + (clean.length % 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < clean.length; i++) out[i] = clean.charCodeAt(i);
  if (clean.length % 2 === 1) out[clean.length] = padByte;
  return out;
}

function makeDicomTag(group: number, elem: number, vr: string, payload: Uint8Array): Uint8Array {
  const isLongVr = vr === 'OB' || vr === 'OW' || vr === 'OF' || vr === 'SQ' || vr === 'UT' || vr === 'UN';
  const paddedLen = payload.length + (payload.length % 2);
  const headerLen = isLongVr ? 12 : 8;
  const out = new Uint8Array(headerLen + paddedLen);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, group, true);
  dv.setUint16(2, elem, true);
  out[4] = vr.charCodeAt(0);
  out[5] = vr.charCodeAt(1);
  if (isLongVr) {
    dv.setUint16(6, 0, true);
    dv.setUint32(8, paddedLen, true);
    out.set(payload, 12);
  } else {
    dv.setUint16(6, paddedLen, true);
    out.set(payload, 8);
  }
  return out;
}

function makeUsTag(group: number, elem: number, val: number): Uint8Array {
  const p = new Uint8Array(2);
  new DataView(p.buffer).setUint16(0, val & 0xffff, true);
  return makeDicomTag(group, elem, 'US', p);
}

function makeUlTag(group: number, elem: number, val: number): Uint8Array {
  const p = new Uint8Array(4);
  new DataView(p.buffer).setUint32(0, val >>> 0, true);
  return makeDicomTag(group, elem, 'UL', p);
}

function concatUint8(chunks: Uint8Array[]): Uint8Array {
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

function generateNumericUid(): string {
  const ts = Date.now();
  const rnd = Math.floor(Math.random() * 900000000 + 100000000);
  return `2.25.${ts}${rnd}`;
}

/**
 * Builds a valid DICOM Part 10 Secondary Capture Image Storage (`1.2.840.10008.5.1.4.1.1.7`)
 * file using Explicit VR Little Endian (`1.2.840.10008.1.2.1`) from RGBA pixels.
 */
export function buildDicomSecondaryCapture(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  rawMeta: StudyMeta,
  anonymize: boolean,
  seriesDescription = 'Secondary Capture - Visor MPR 3D'
): Uint8Array {
  const meta = getDisplayMeta(rawMeta, anonymize);
  const scClassUid = '1.2.840.10008.5.1.4.1.1.7';
  const transferSyntax = '1.2.840.10008.1.2.1';
  const sopUid = generateNumericUid();
  const studyUid = meta.studyInstanceUid && /^[0-9.]+$/.test(meta.studyInstanceUid)
    ? meta.studyInstanceUid
    : generateNumericUid();
  const seriesUid = generateNumericUid();
  const studyDate = (meta.studyDate || '').replace(/[^0-9]/g, '').slice(0, 8) || new Date().toISOString().slice(0, 10).replace(/-/g, '');

  // Group 0002 File Meta Information
  const metaBody = concatUint8([
    makeDicomTag(0x0002, 0x0001, 'OB', new Uint8Array([0x00, 0x01])),
    makeDicomTag(0x0002, 0x0002, 'UI', encodeAscii(scClassUid, 0)),
    makeDicomTag(0x0002, 0x0003, 'UI', encodeAscii(sopUid, 0)),
    makeDicomTag(0x0002, 0x0010, 'UI', encodeAscii(transferSyntax, 0)),
    makeDicomTag(0x0002, 0x0012, 'UI', encodeAscii('2.25.783662026', 0)),
    makeDicomTag(0x0002, 0x0013, 'SH', encodeAscii('VISOR_MPR_3D', 0x20))
  ]);
  const metaGroupLen = makeUlTag(0x0002, 0x0000, metaBody.length);

  // Convert RGBA -> interleaved RGB
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i++, j += 3) {
    const o = i * 4;
    rgb[j] = rgba[o];
    rgb[j + 1] = rgba[o + 1];
    rgb[j + 2] = rgba[o + 2];
  }

  const dataset = concatUint8([
    makeDicomTag(0x0008, 0x0008, 'CS', encodeAscii('DERIVED\\SECONDARY', 0x20)),
    makeDicomTag(0x0008, 0x0016, 'UI', encodeAscii(scClassUid, 0)),
    makeDicomTag(0x0008, 0x0018, 'UI', encodeAscii(sopUid, 0)),
    makeDicomTag(0x0008, 0x0020, 'DA', encodeAscii(studyDate, 0x20)),
    makeDicomTag(0x0008, 0x0060, 'CS', encodeAscii((meta.modality || 'OT').slice(0, 16), 0x20)),
    makeDicomTag(0x0008, 0x0064, 'CS', encodeAscii('WSD', 0x20)),
    makeDicomTag(0x0008, 0x0070, 'LO', encodeAscii('Visor MPR 3D', 0x20)),
    makeDicomTag(0x0008, 0x1030, 'LO', encodeAscii((meta.study || 'Estudio DICOM').slice(0, 64), 0x20)),
    makeDicomTag(0x0008, 0x103e, 'LO', encodeAscii(seriesDescription.slice(0, 64), 0x20)),
    makeDicomTag(0x0010, 0x0010, 'PN', encodeAscii((meta.patient || 'ANON').slice(0, 64), 0x20)),
    makeDicomTag(0x0010, 0x0020, 'LO', encodeAscii((meta.patientId || 'ANON').slice(0, 64), 0x20)),
    makeDicomTag(0x0020, 0x000d, 'UI', encodeAscii(studyUid, 0)),
    makeDicomTag(0x0020, 0x000e, 'UI', encodeAscii(seriesUid, 0)),
    makeDicomTag(0x0020, 0x0011, 'IS', encodeAscii('990', 0x20)),
    makeDicomTag(0x0020, 0x0013, 'IS', encodeAscii('1', 0x20)),
    makeUsTag(0x0028, 0x0002, 3),
    makeDicomTag(0x0028, 0x0004, 'CS', encodeAscii('RGB', 0x20)),
    makeUsTag(0x0028, 0x0006, 0),
    makeUsTag(0x0028, 0x0010, height),
    makeUsTag(0x0028, 0x0011, width),
    makeUsTag(0x0028, 0x0100, 8),
    makeUsTag(0x0028, 0x0101, 8),
    makeUsTag(0x0028, 0x0102, 7),
    makeUsTag(0x0028, 0x0103, 0),
    makeDicomTag(0x7fe0, 0x0010, 'OB', rgb)
  ]);

  const preamble = new Uint8Array(132);
  preamble[128] = 0x44; // D
  preamble[129] = 0x49; // I
  preamble[130] = 0x43; // C
  preamble[131] = 0x4d; // M

  return concatUint8([preamble, metaGroupLen, metaBody, dataset]);
}

export async function dataUrlToRgba(
  dataUrl: string,
  maxSide = 1024
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
      const w = Math.max(2, Math.round(img.width * scale) & ~1);
      const h = Math.max(2, Math.round(img.height * scale) & ~1);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo inicializar canvas 2D.'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      resolve({ rgba: data.data, width: w, height: h });
    };
    img.onerror = () => reject(new Error('Error al decodificar la captura de imagen.'));
    img.src = dataUrl;
  });
}

/* ======================== Real WebM Slice Cine Exporter ======================== */

export async function recordSliceCineWebM(params: {
  volume: VolumeData;
  plane: Plane2D;
  ww: number;
  wl: number;
  invert: boolean;
  colormap: ColorMapId;
  fps: number;
  projMode: MprProjectionMode;
  slabMm: number;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Este navegador/WebView no soporta grabación de vídeo MediaRecorder.');
  }

  const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
  if (!mimeType) {
    throw new Error('No hay un códec WebM disponible en este sistema.');
  }

  const { volume, plane, ww, wl, invert, colormap, fps, projMode, slabMm, onProgress, signal } = params;
  const dims = getPlaneDims(volume, plane);
  const physW = dims.w * dims.su;
  const physH = dims.h * dims.sv;
  const outMax = 512;
  const scale = outMax / Math.max(physW, physH, 1);
  const outW = Math.max(128, Math.round(physW * scale) & ~1);
  const outH = Math.max(128, Math.round(physH * scale) & ~1);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('No se pudo crear el canvas de exportación.');

  const off = document.createElement('canvas');
  off.width = dims.w;
  off.height = dims.h;
  const offCtx = off.getContext('2d', { alpha: false });
  if (!offCtx) throw new Error('No se pudo crear el buffer de corte.');
  const imgData = offCtx.createImageData(dims.w, dims.h);
  const pixels32 = new Uint32Array(imgData.data.buffer);
  const effectiveInvert = invert !== Boolean(volume.geometry?.isMonochrome1);
  const lut = get2DColorLut(colormap, effectiveInvert);
  const lut32 = new Uint32Array(lut.buffer, lut.byteOffset, 256);

  const stream = canvas.captureStream(Math.max(4, Math.min(30, fps)));
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_200_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('Error durante la codificación de vídeo WebM.'));
  });

  recorder.start();
  const sliceBuf = new Float32Array(dims.w * dims.h);
  const totalSlices = dims.maxSlice + 1;
  // Cap exported frame count to ~220 so 600-slice CT exports finish smoothly
  const step = Math.max(1, Math.ceil(totalSlices / 220));
  const frameMs = Math.max(25, Math.round(1000 / Math.max(4, fps)));
  const low = wl - ww / 2;
  const invRange = 255 / Math.max(1, ww);

  for (let s = 0; s < totalSlices; s += step) {
    if (signal?.aborted) {
      recorder.stop();
      throw new Error('Exportación de vídeo cancelada.');
    }
    const pos = {
      x: Math.floor(volume.nx / 2),
      y: Math.floor(volume.ny / 2),
      z: Math.floor(volume.nz / 2),
      [dims.axis]: s
    };
    extractMprSliceHU(volume, plane, pos, projMode, slabMm, 0, sliceBuf);
    for (let i = 0; i < sliceBuf.length; i++) {
      let idx = ((sliceBuf[i] - low) * invRange) | 0;
      if (idx < 0) idx = 0;
      else if (idx > 255) idx = 255;
      pixels32[i] = lut32[idx];
    }
    offCtx.putImageData(imgData, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(off, 0, 0, outW, outH);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '11px monospace';
    ctx.fillText(`${plane.toUpperCase()} ${s + 1}/${totalSlices}  WW:${Math.round(ww)} WL:${Math.round(wl)}`, 8, outH - 8);
    onProgress?.(Math.round(((s + 1) / totalSlices) * 100));
    await new Promise((r) => window.setTimeout(r, frameMs));
  }

  recorder.stop();
  stream.getTracks().forEach((t) => t.stop());
  return stopPromise;
}

/* ======================== Codec Probe (MP4 / WebM) ======================== */

export function detectBestVideoFormat(): { mimeType: string; ext: 'mp4' | 'webm'; label: string } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm'; label: string }> = [
    { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4', label: 'MP4 (H.264)' },
    { mimeType: 'video/mp4', ext: 'mp4', label: 'MP4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm', label: 'WebM (VP9)' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm', label: 'WebM (VP8)' },
    { mimeType: 'video/webm', ext: 'webm', label: 'WebM' }
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c.mimeType)) ?? null;
}

/* ======================== Tabular CSV & Full JSON Exports ======================== */

function escCsv(val: string | number): string {
  const s = String(val).replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportMeasurementsCsv(params: {
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  segments: SegmentItem[];
  measurements3D?: Array<{ id: string; kind: string; label: string; value: number; unit: string }>;
}): string {
  const rows = ['type,id,view,slice,label,value,unit,extra'];
  params.lengths.forEach((l, i) =>
    rows.push(
      ['LENGTH', `L${i + 1}`, l.view, l.slice + 1, l.label || '', l.mm.toFixed(2), 'mm', '']
        .map(escCsv)
        .join(',')
    )
  );
  params.angles.forEach((a, i) =>
    rows.push(
      ['ANGLE', `A${i + 1}`, a.view, a.slice + 1, a.label || '', a.deg.toFixed(1), 'deg', '']
        .map(escCsv)
        .join(',')
    )
  );
  params.rois.forEach((r, i) =>
    rows.push(
      [
        'ROI',
        `R${i + 1}`,
        r.view,
        r.slice + 1,
        r.label || r.shape,
        r.mean.toFixed(1),
        'HU',
        `sd=${r.stdDev.toFixed(1)};min=${r.min.toFixed(0)};max=${r.max.toFixed(0)};areaMm2=${r.areaMm.toFixed(1)};n=${r.count}`
      ]
        .map(escCsv)
        .join(',')
    )
  );
  params.probes.forEach((p, i) =>
    rows.push(
      ['PROBE', `P${i + 1}`, p.view, p.slice + 1, p.label || '', p.hu.toFixed(1), 'HU', `xyz=${p.x};${p.y};${p.z}`]
        .map(escCsv)
        .join(',')
    )
  );
  params.measurements3D?.forEach((m, i) =>
    rows.push(['3D_' + m.kind.toUpperCase(), `M3D${i + 1}`, '3d', '', m.label, m.value.toFixed(2), m.unit, ''].map(escCsv).join(','))
  );
  params.segments.forEach((s) =>
    rows.push(
      [
        'SEGMENT',
        `S${s.id}`,
        '3d',
        '',
        s.name,
        s.volumeMl.toFixed(3),
        'mL',
        `meanHU=${s.meanHU.toFixed(1)};voxels=${s.voxelCount};method=${s.method || 'region-grow'}`
      ]
        .map(escCsv)
        .join(',')
    )
  );
  return rows.join('\n');
}

export function exportStudyQuantJson(params: {
  volume: VolumeData;
  anonymize: boolean;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  segments: SegmentItem[];
  urology: UrologyCaseData;
  comparisonDeltas: ComparisonDeltaEntry[];
  measurements3D?: unknown[];
  reportDraft?: unknown;
}): string {
  const safeMeta = getDisplayMeta(params.volume.meta, params.anonymize);
  return JSON.stringify(
    {
      schema: 'visor-tomo-export-v2',
      exportedAt: new Date().toISOString(),
      anonymized: params.anonymize,
      disclaimer:
        'Herramienta de apoyo técnico no certificada como dispositivo médico diagnóstico. Validar en estación clínica oficial.',
      study: {
        patient: safeMeta.patient,
        patientId: safeMeta.patientId,
        study: safeMeta.study,
        studyDate: safeMeta.studyDate,
        series: safeMeta.series,
        modality: safeMeta.modality,
        studyInstanceUid: safeMeta.studyInstanceUid,
        seriesInstanceUid: safeMeta.seriesInstanceUid,
        dimensions: [params.volume.nx, params.volume.ny, params.volume.nz],
        spacingMm: [params.volume.spx, params.volume.spy, params.volume.spz]
      },
      measurements: {
        lengths: params.lengths,
        angles: params.angles,
        rois: params.rois,
        probes: params.probes,
        textAnnotations: params.textAnnotations,
        measurements3D: params.measurements3D ?? []
      },
      segments: params.segments,
      urology: params.urology,
      comparisonDeltas: params.comparisonDeltas,
      reportDraft: params.reportDraft ?? null
    },
    null,
    2
  );
}

