import type {
  AngleMeasurement,
  ComparisonDeltaEntry,
  HuProbe,
  LengthMeasurement,
  Measurement3D,
  RoiMeasurement,
  SegmentItem,
  StructuredReportDraft,
  StructuredReportTemplate,
  UrologyCaseData
} from '../types/dicom';

const CUSTOM_TPL_KEY = 'visor_tomo_report_templates_v1';
const DRAFT_PREFIX = 'visor_tomo_report_draft_v1_';

export const BUILTIN_REPORT_TEMPLATES: StructuredReportTemplate[] = [
  {
    id: 'general',
    label: 'General TC / MPR',
    defaultTitle: 'Informe Técnico de Revisión DICOM',
    technique: 'Adquisición tomográfica revisada con reconstrucción multiplanar (axial, coronal y sagital).',
    comparison: 'No se dispone de estudios previos para comparación en esta sesión.',
    findings: '',
    impression: '',
    recommendations: 'Correlacionar con antecedentes clínicos y validar en estación diagnóstica oficial.'
  },
  {
    id: 'thorax',
    label: 'Tórax',
    defaultTitle: 'Informe Estructurado — TC de Tórax',
    technique: 'TC torácica evaluada en ventanas de pulmón (WW 1500 / WL -600), mediastino (WW 350 / WL 40) y hueso.',
    comparison: 'Sin estudios torácicos previos vinculados.',
    findings:
      '• Parénquima pulmonar: \n• Vía aérea central y distal: \n• Pleura y espacio pleural: \n• Mediastino y grandes vasos: \n• Corazón y pericardio: \n• Pared torácica y estructuras óseas: ',
    impression: '',
    recommendations: ''
  },
  {
    id: 'abdomen',
    label: 'Abdomen y Pelvis',
    defaultTitle: 'Informe Estructurado — TC Abdominopélvica',
    technique: 'TC de abdomen y pelvis con reconstrucciones multiplanares en ventana de partes blandas (WW 400 / WL 60).',
    comparison: 'Sin estudios previos vinculados.',
    findings:
      '• Hígado y vía biliar: \n• Vesícula biliar: \n• Páncreas: \n• Bazo: \n• Glándulas suprarrenales: \n• Riñones y tracto urinario: \n• Tracto gastrointestinal y mesenterio: \n• Retroperitoneo y vasos: \n• Órganos pélvicos: ',
    impression: '',
    recommendations: ''
  },
  {
    id: 'uro_stone',
    label: 'Urología / Litiasis',
    defaultTitle: 'Informe Estructurado de Urolitiasis (Uro-TC)',
    technique: 'Evaluación tomográfica de tracto urinario con registro de ejes máximos, atenuación (HU), volumen y distancia piel-cálculo (SSD).',
    comparison: 'Sin estudio urológico previo vinculado.',
    findings:
      '• Riñón derecho: \n• Riñón izquierdo: \n• Uréteres y unión pieloureteral/ureterovesical: \n• Hidronefrosis / signos obstructivos: \n• Vejiga: ',
    impression: '',
    recommendations: 'Nota: No se infiere composición química a partir de valores HU aislados.'
  },
  {
    id: 'trauma',
    label: 'Trauma / Urgencias',
    defaultTitle: 'Informe Estructurado — TC de Trauma',
    technique: 'Revisión sistemática multiplanar con ventanas de parénquima, pulmón, angio y hueso.',
    comparison: 'Estudio agudo sin comparativo previo.',
    findings:
      '• Líquido libre / hemoperitoneo / neumoperitoneo: \n• Órganos sólidos (hígado, bazo, riñones): \n• Tórax (neumotórax, hemotórax, contusión): \n• Estructuras vasculares / extravasación activa: \n• Esqueleto axial y apendicular: ',
    impression: '',
    recommendations: 'Correlación hemodinámica inmediata.'
  },
  {
    id: 'oncology',
    label: 'Oncología / Seguimiento',
    defaultTitle: 'Informe Estructurado — Seguimiento Oncológico',
    technique: 'Evaluación volumétrica y diamétrica comparativa multiplanar.',
    comparison: 'Comparar explícitamente con estudio basal/previo registrado.',
    findings:
      '• Lesiones diana (ejes mayores en mm): \n• Lesiones no diana: \n• Adenopatías: \n• Hallazgos nuevos: ',
    impression: '',
    recommendations: 'Criterios formales RECIST deben confirmarse por el radiólogo responsable.'
  },
  {
    id: 'angio_ct',
    label: 'Angio-TC / Vascular',
    defaultTitle: 'Informe Estructurado — Angio-TC Vascular',
    technique: 'Angio-TC revisada con MPR, MIP, reconstrucción 3D vascular y análisis de línea central / CPR.',
    comparison: 'Sin angio-TC previo vinculado.',
    findings:
      '• Calibre luminal y permeabilidad: \n• Placas calcificadas / no calcificadas: \n• Estenosis significativas (% respecto a referencia): \n• Disección / aneurisma / trombo mural: ',
    impression: '',
    recommendations: ''
  }
];

export function loadCustomReportTemplates(): StructuredReportTemplate[] {
  try {
    const raw = globalThis.localStorage?.getItem(CUSTOM_TPL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t): t is StructuredReportTemplate => t && typeof t.id === 'string' && typeof t.label === 'string')
      .map((t) => ({ ...t, isCustom: true }));
  } catch {
    return [];
  }
}

export function saveCustomReportTemplate(tpl: StructuredReportTemplate): StructuredReportTemplate[] {
  const existing = loadCustomReportTemplates().filter((t) => t.id !== tpl.id);
  const next = [...existing, { ...tpl, isCustom: true }];
  try {
    globalThis.localStorage?.setItem(CUSTOM_TPL_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteCustomReportTemplate(id: string): StructuredReportTemplate[] {
  const next = loadCustomReportTemplates().filter((t) => t.id !== id);
  try {
    globalThis.localStorage?.setItem(CUSTOM_TPL_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getAllReportTemplates(): StructuredReportTemplate[] {
  return [...BUILTIN_REPORT_TEMPLATES, ...loadCustomReportTemplates()];
}

function draftKey(seriesUid: string): string {
  return DRAFT_PREFIX + seriesUid.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 88);
}

export function createDraftFromTemplate(
  seriesUid: string,
  template: StructuredReportTemplate
): StructuredReportDraft {
  return {
    seriesUid,
    templateId: template.id,
    title: template.defaultTitle,
    technique: template.technique,
    comparison: template.comparison,
    findings: template.findings,
    impression: template.impression,
    recommendations: template.recommendations,
    signerName: '',
    signerRole: '',
    signedAt: '',
    updatedAt: new Date().toISOString(),
    insertedMeasureKeys: []
  };
}

export function loadReportDraft(seriesUid: string): StructuredReportDraft | null {
  try {
    if (!seriesUid) return null;
    const raw = globalThis.localStorage?.getItem(draftKey(seriesUid));
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StructuredReportDraft>;
    if (!p || typeof p.title !== 'string') return null;
    return {
      seriesUid,
      templateId: p.templateId || 'general',
      title: p.title,
      technique: p.technique || '',
      comparison: p.comparison || '',
      findings: p.findings || '',
      impression: p.impression || '',
      recommendations: p.recommendations || '',
      signerName: p.signerName || '',
      signerRole: p.signerRole || '',
      signedAt: p.signedAt || '',
      updatedAt: p.updatedAt || '',
      insertedMeasureKeys: Array.isArray(p.insertedMeasureKeys) ? p.insertedMeasureKeys : []
    };
  } catch {
    return null;
  }
}

export function saveReportDraft(draft: StructuredReportDraft): void {
  try {
    if (!draft.seriesUid) return;
    globalThis.localStorage?.setItem(
      draftKey(draft.seriesUid),
      JSON.stringify({ ...draft, updatedAt: new Date().toISOString() })
    );
  } catch {
    // ignore
  }
}

/**
 * Inserts quantitative study measurements into the draft's `findings` section
 * WITHOUT duplicating any previously inserted item (tracked by stable keys).
 */
export function insertMeasurementsDeduplicated(
  draft: StructuredReportDraft,
  data: {
    lengths: LengthMeasurement[];
    angles: AngleMeasurement[];
    rois: RoiMeasurement[];
    probes: HuProbe[];
    segments: SegmentItem[];
    measurements3D?: Measurement3D[];
    urology?: UrologyCaseData;
    comparisonDeltas?: ComparisonDeltaEntry[];
  }
): { draft: StructuredReportDraft; addedCount: number } {
  const seen = new Set(draft.insertedMeasureKeys);
  const newLines: string[] = [];

  const push = (key: string, line: string) => {
    if (seen.has(key) || draft.findings.includes(line)) return;
    seen.add(key);
    newLines.push(line);
  };

  data.lengths.forEach((l, i) => {
    push(
      `len:${l.id}:${l.mm.toFixed(1)}`,
      `- Distancia L${i + 1} (${l.view} #${l.slice + 1}): ${l.mm.toFixed(1)} mm${l.label ? ` [${l.label}]` : ''}`
    );
  });
  data.angles.forEach((a, i) => {
    push(`ang:${a.id}:${a.deg.toFixed(1)}`, `- Ángulo A${i + 1} (${a.view} #${a.slice + 1}): ${a.deg.toFixed(1)}°`);
  });
  data.rois.forEach((r, i) => {
    push(
      `roi:${r.id}:${r.mean.toFixed(1)}:${r.areaMm.toFixed(1)}`,
      `- ROI R${i + 1} (${r.shape}, ${r.view} #${r.slice + 1}): ${r.mean.toFixed(1)} ± ${r.stdDev.toFixed(1)} HU, área ${r.areaMm.toFixed(1)} mm²`
    );
  });
  data.probes.forEach((p, i) => {
    push(`prb:${p.id}:${p.hu.toFixed(1)}`, `- Sonda P${i + 1} (${p.x},${p.y},${p.z}): ${p.hu.toFixed(1)} HU`);
  });
  data.measurements3D?.forEach((m) => {
    push(`m3d:${m.id}:${m.value.toFixed(1)}`, `- 3D ${m.label}: ${m.value.toFixed(1)} ${m.unit}`);
  });
  data.segments.forEach((s) => {
    push(
      `seg:${s.id}:${s.voxelCount}`,
      `- Segmento 3D "${s.name}": ${s.volumeMl.toFixed(2)} mL (media ${s.meanHU.toFixed(0)} HU, ${s.voxelCount.toLocaleString()} vox)`
    );
  });
  data.urology?.stones.forEach((st, i) => {
    push(
      `stone:${st.id}:${st.maxDiameterMm.toFixed(1)}`,
      `- Litiasis #${i + 1} (${st.laterality}, ${st.location}): Ø máx ${st.maxDiameterMm.toFixed(1)} mm, media ${st.meanHU.toFixed(0)} HU, elipsoide ${st.manualEllipsoidMl.toFixed(2)} mL`
    );
  });
  data.comparisonDeltas?.forEach((d) => {
    const diff = d.currentMm - d.priorMm;
    const sign = diff >= 0 ? '+' : '';
    push(
      `delta:${d.id}:${d.priorMm}:${d.currentMm}`,
      `- Evolución "${d.label}": ${d.priorMm.toFixed(1)} → ${d.currentMm.toFixed(1)} mm (${sign}${diff.toFixed(1)} mm)`
    );
  });

  if (newLines.length === 0) {
    return { draft, addedCount: 0 };
  }

  const base = draft.findings.trimEnd();
  const block = newLines.join('\n');
  return {
    draft: {
      ...draft,
      findings: base ? `${base}\n\n${block}` : block,
      insertedMeasureKeys: Array.from(seen)
    },
    addedCount: newLines.length
  };
}
