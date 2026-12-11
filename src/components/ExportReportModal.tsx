import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  ListPlus,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import type {
  AngleMeasurement,
  AnonymizationProfile,
  CapturedSnapshot,
  CobbAngleMeasurement,
  ColorMapId,
  ComparisonDeltaEntry,
  HuProbe,
  KeyImageItem,
  LengthMeasurement,
  LocalRole,
  Measurement3D,
  MprProjectionMode,
  Plane2D,
  RecistMeasurement,
  RoiMeasurement,
  SegmentItem,
  StructuredReportDraft,
  StructuredReportTemplate,
  TextAnnotation,
  ViewName,
  VolumeData
} from '../types/dicom';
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
  buildDicomSecondaryCapture,
  dataUrlToRgba,
  detectBestVideoFormat,
  exportClinicalPdfReport,
  exportMeasurementsCsv,
  exportStudyQuantJson,
  recordSliceCineWebM
} from '../utils/reportGenerator';
import {
  createDraftFromTemplate,
  deleteCustomReportTemplate,
  getAllReportTemplates,
  insertMeasurementsDeduplicated,
  loadReportDraft,
  saveCustomReportTemplate,
  saveReportDraft
} from '../utils/reportTemplates';
import { applyAnonymizationProfile, getRolePermissions } from '../utils/securityCrypto';
import { loadDicomWebServers, storeStowInstances } from '../utils/dicomWebClient';

interface ExportReportModalProps {
  open: boolean;
  volume: VolumeData;
  activeView: ViewName;
  ww: number;
  wl: number;
  invert: boolean;
  colormap: ColorMapId;
  projMode: MprProjectionMode;
  slabMm: number;
  cineFps: number;
  anonymize: boolean;
  anonymizationProfile?: AnonymizationProfile;
  role?: LocalRole;
  maskData?: Uint8Array | null;
  measurements3D?: Measurement3D[];
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  cobbAngles?: CobbAngleMeasurement[];
  recistMeasures?: RecistMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  segments: SegmentItem[];
  comparisonDeltas: ComparisonDeltaEntry[];
  snapshots: CapturedSnapshot[];
  keyImages?: KeyImageItem[];
  onAttachKeyImagesToSnapshots?: () => number;
  onToggleAnonymize: () => void;
  onCaptureActiveSnapshot: (caption: string) => void;
  onRemoveSnapshot: (id: string) => void;
  onCaptureActiveDataUrl: () => string | null;
  onAudit: (action: string, detail: string) => void;
  onClose: () => void;
}

type ModalTab = 'report' | 'dicom' | 'media';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export const ExportReportModal: React.FC<ExportReportModalProps> = ({
  open,
  volume,
  activeView,
  ww,
  wl,
  invert,
  colormap,
  projMode,
  slabMm,
  cineFps,
  anonymize,
  anonymizationProfile = 'standard',
  role = 'admin',
  maskData = null,
  measurements3D = [],
  lengths,
  angles,
  cobbAngles = [],
  recistMeasures = [],
  rois,
  probes,
  textAnnotations,
  segments,
  comparisonDeltas,
  snapshots,
  keyImages = [],
  onAttachKeyImagesToSnapshots,
  onToggleAnonymize,
  onCaptureActiveSnapshot,
  onRemoveSnapshot,
  onCaptureActiveDataUrl,
  onAudit,
  onClose
}) => {
  const seriesKey = volume.meta.seriesInstanceUid || volume.id;
  const perms = useMemo(() => getRolePermissions(role), [role]);
  const [tab, setTab] = useState<ModalTab>('report');
  const [templates, setTemplates] = useState<StructuredReportTemplate[]>(() => getAllReportTemplates());
  const [draft, setDraft] = useState<StructuredReportDraft>(() => {
    const saved = loadReportDraft(seriesKey);
    return saved ?? createDraftFromTemplate(seriesKey, getAllReportTemplates()[0]);
  });
  const [showPreview, setShowPreview] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [snapCaption, setSnapCaption] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [videoPlane, setVideoPlane] = useState<Plane2D>('axial');
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoPct, setVideoPct] = useState(0);
  const videoAbortRef = useRef<AbortController | null>(null);
  const [stowServerId, setStowServerId] = useState('');
  const [stowToken, setStowToken] = useState('');
  const [stowBusy, setStowBusy] = useState(false);

  const dicomWebServers = useMemo(() => (open ? loadDicomWebServers() : []), [open]);
  const bestVideo = useMemo(() => detectBestVideoFormat(), []);

  useEffect(() => {
    if (!open) return;
    setTemplates(getAllReportTemplates());
    const saved = loadReportDraft(seriesKey);
    setDraft(saved ?? createDraftFromTemplate(seriesKey, getAllReportTemplates()[0]));
    setStatus(null);
    setError(null);
  }, [open, seriesKey]);

  // Auto-save draft per series
  useEffect(() => {
    if (!open || !seriesKey) return;
    const t = window.setTimeout(() => saveReportDraft(draft), 400);
    return () => window.clearTimeout(t);
  }, [open, seriesKey, draft]);

  if (!open) return null;

  const displayMeta = applyAnonymizationProfile(volume.meta, anonymize, anonymizationProfile);
  const activeSegments = segments.filter((s) => s.voxelCount > 0);
  const slug = (displayMeta.patientId || 'estudio').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);

  const applyTemplate = (tplId: string) => {
    const found = templates.find((t) => t.id === tplId);
    if (!found) return;
    setDraft((prev) => ({
      ...createDraftFromTemplate(seriesKey, found),
      signerName: prev.signerName,
      signerRole: prev.signerRole
    }));
    setStatus(`Plantilla "${found.label}" aplicada.`);
  };

  const handleSaveCustomTemplate = () => {
    const label = newTplName.trim();
    if (!label) return;
    const custom: StructuredReportTemplate = {
      id: `custom-${Date.now()}`,
      label: label.slice(0, 36),
      defaultTitle: draft.title || label,
      technique: draft.technique,
      comparison: draft.comparison,
      findings: draft.findings,
      impression: draft.impression,
      recommendations: draft.recommendations,
      isCustom: true
    };
    saveCustomReportTemplate(custom);
    setTemplates(getAllReportTemplates());
    setNewTplName('');
    setStatus(`Plantilla personalizada "${label}" guardada.`);
  };

  const handleInsertMeasurements = () => {
    const res = insertMeasurementsDeduplicated(draft, {
      lengths,
      angles,
      cobbAngles,
      recistMeasures,
      rois,
      probes,
      segments,
      measurements3D,
      comparisonDeltas
    });
    setDraft(res.draft);
    setStatus(
      res.addedCount > 0
        ? `Insertadas ${res.addedCount} medición(es) sin duplicar.`
        : 'Todas las mediciones actuales ya estaban insertadas en Hallazgos.'
    );
  };

  const handleSignDraft = () => {
    if (!perms.canSignReports) {
      setError('Tu rol local actual no permite firmar informes.');
      return;
    }
    const now = new Date().toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
    setDraft((p) => ({ ...p, signedAt: now }));
    onAudit('REPORT_SIGNED', `Informe firmado localmente (${pRoleLabel(draft.signerRole || role)})`);
    setStatus(`Informe marcado como firmado (${now}).`);
  };

  const pRoleLabel = (r: string) => r.slice(0, 32);

  const handleExportPdf = () => {
    setError(null);
    const fullObs = [
      draft.comparison.trim() ? `COMPARACIÓN:\n${draft.comparison.trim()}` : '',
      draft.findings.trim() ? `HALLAZGOS:\n${draft.findings.trim()}` : '',
      cobbAngles.length > 0
        ? `ÁNGULOS DE COBB:\n${cobbAngles.map((c, i) => `• C${i + 1} (${c.view} #${c.slice + 1}): ${c.deg.toFixed(1)}°`).join('\n')}`
        : '',
      recistMeasures.length > 0
        ? `MEDICIONES RECIST:\n${recistMeasures.map((r, i) => `• R${i + 1} (${r.view} #${r.slice + 1}): ${r.longMm.toFixed(1)} × ${r.shortMm.toFixed(1)} mm`).join('\n')}`
        : '',
      measurements3D.length > 0
        ? `MEDICIONES 3D:\n${measurements3D.map((m) => `• ${m.label}: ${m.value.toFixed(1)} ${m.unit}`).join('\n')}`
        : ''
    ]
      .filter(Boolean)
      .join('\n\n');

    const fullConc = [
      draft.impression.trim(),
      draft.recommendations.trim() ? `RECOMENDACIONES:\n${draft.recommendations.trim()}` : '',
      draft.signerName.trim() && !anonymize
        ? `Firmado por: ${draft.signerName}${draft.signerRole ? ` (${draft.signerRole})` : ''}${draft.signedAt ? ` · ${draft.signedAt}` : ''}`
        : '',
      anonymize ? `Perfil de anonimización aplicado: ${anonymizationProfile.toUpperCase()}.` : ''
    ]
      .filter(Boolean)
      .join('\n\n');

    const fname = exportClinicalPdfReport({
      volume,
      anonymize,
      templateId: draft.templateId === 'followup' ? 'followup' : 'general',
      title: draft.title,
      technique: draft.technique,
      observations: fullObs,
      conclusions: fullConc,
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
      comparisonDeltas,
      snapshots
    });
    onAudit('EXPORT_PDF', `Informe PDF generado (${fname})`);
    setStatus(`PDF descargado: ${fname}`);
  };

  const handleExportDicomObj = async (kind: 'seg' | 'sr' | 'rtstruct' | 'gsps' | 'sc', sendStow = false) => {
    if (!perms.canExportDicom) {
      setError('Tu rol local actual no permite exportar objetos DICOM.');
      return;
    }
    setError(null);
    setStatus(null);
    try {
      let bytes: Uint8Array;
      let filename = '';
      let expectedClass: string | undefined;
      let summary = '';

      if (kind === 'seg') {
        if (!maskData || activeSegments.length === 0) {
          throw new Error('Segmenta al menos una estructura 3D antes de exportar DICOM SEG.');
        }
        const res = buildDicomSeg({
          volume,
          maskData,
          segments: activeSegments,
          anonymize,
          anonymizationProfile
        });
        bytes = res.bytes;
        expectedClass = SOP_CLASS_SEG;
        filename = `seg_${slug}.dcm`;
        summary = `DICOM SEG validado (${res.segmentCount} seg, ${res.frameCount} frames)${res.warnings.length ? ` · Aviso: ${res.warnings[0]}` : ''}`;
      } else if (kind === 'sr') {
        const res = buildDicomSr({
          volume,
          draft,
          lengths,
          angles,
          rois,
          probes,
          segments,
          measurements3D,
          anonymize,
          anonymizationProfile
        });
        bytes = res.bytes;
        expectedClass = SOP_CLASS_ENHANCED_SR;
        filename = `sr_${slug}.dcm`;
        summary = `DICOM Enhanced SR validado (${res.itemCount} ítems estructurados)`;
      } else if (kind === 'rtstruct') {
        if (!maskData || activeSegments.length === 0) {
          throw new Error('Segmenta al menos una estructura 3D antes de exportar RTSTRUCT.');
        }
        const res = buildDicomRtStruct({
          volume,
          maskData,
          segments: activeSegments,
          anonymize,
          anonymizationProfile
        });
        bytes = res.bytes;
        expectedClass = SOP_CLASS_RTSTRUCT;
        filename = `rtstruct_${slug}.dcm`;
        summary = `DICOM RTSTRUCT validado (${res.roiCount} ROI, ${res.contourCount} contornos cerrados)`;
      } else if (kind === 'gsps') {
        const res = buildDicomGsps({
          volume,
          ww,
          wl,
          invert,
          lengths,
          rois,
          textAnnotations,
          anonymize,
          anonymizationProfile
        });
        bytes = res.bytes;
        expectedClass = SOP_CLASS_GSPS;
        filename = `gsps_${slug}.dcm`;
        summary = `DICOM GSPS validado (WW/WL + ${res.graphicCount} gráficos/textos)`;
      } else {
        const dataUrl = onCaptureActiveDataUrl();
        if (!dataUrl) throw new Error('No hay vista activa disponible para capturar DICOM SC.');
        const { rgba, width, height } = await dataUrlToRgba(dataUrl, 1024);
        bytes = buildDicomSecondaryCapture(rgba, width, height, displayMeta, anonymize);
        filename = `sc_${slug}_${activeView}.dcm`;
        summary = `DICOM Secondary Capture generado (${width}×${height})`;
      }

      const check = validateDicomRoundTrip(bytes, expectedClass);
      if (!check.valid) {
        throw new Error(`Validación DICOM Part 10 falló: ${check.error}`);
      }

      if (sendStow) {
        if (!perms.canSendStow) throw new Error('Tu rol no permite enviar objetos vía STOW-RS.');
        const srv = dicomWebServers.find((s) => s.id === stowServerId) ?? dicomWebServers[0];
        if (!srv) throw new Error('Configura primero un servidor DICOMweb en Archivo → Conectar PACS.');
        setStowBusy(true);
        const res = await storeStowInstances(
          { ...srv, bearerToken: stowToken || srv.bearerToken },
          [bytes]
        );
        setStowBusy(false);
        if (!res.ok) throw new Error(`STOW-RS devolvió HTTP ${res.status}.`);
        onAudit('STOW_SEND', `${kind.toUpperCase()} enviado a ${srv.name} (HTTP ${res.status})`);
        setStatus(`${summary} · Enviado por STOW-RS a ${srv.name} (HTTP ${res.status}).`);
      } else {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        triggerDownload(new Blob([copy.buffer], { type: 'application/dicom' }), filename);
        onAudit(`EXPORT_DICOM_${kind.toUpperCase()}`, `${filename} (${bytes.byteLength} B, anon=${anonymize})`);
        setStatus(`${summary} · Descargado: ${filename}`);
      }
    } catch (e) {
      setStowBusy(false);
      setError(e instanceof Error ? e.message : 'Error al generar objeto DICOM.');
    }
  };

  const handleExportCsv = () => {
    const csv = exportMeasurementsCsv({ lengths, angles, rois, probes, segments, measurements3D });
    triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `mediciones_${slug}.csv`);
    onAudit('EXPORT_CSV', `Tabla de mediciones CSV exportada`);
    setStatus('CSV de mediciones descargado.');
  };

  const handleExportJson = () => {
    const json = exportStudyQuantJson({
      volume,
      anonymize,
      lengths,
      angles,
      rois,
      probes,
      textAnnotations,
      segments,
      comparisonDeltas,
      measurements3D,
      reportDraft: draft
    });
    triggerDownload(new Blob([json], { type: 'application/json' }), `estudio_${slug}.json`);
    onAudit('EXPORT_JSON', `Resumen cuantitativo JSON exportado (anon=${anonymize})`);
    setStatus('JSON completo descargado.');
  };

  const handleExportImage = (fmt: 'png' | 'jpeg') => {
    const url = onCaptureActiveDataUrl();
    if (!url) {
      setError('No se pudo capturar la vista activa.');
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = `captura_${slug}_${activeView}.${fmt}`;
    a.click();
    setStatus(`Imagen ${fmt.toUpperCase()} descargada.`);
  };

  const handleRecordVideo = async () => {
    if (videoBusy) {
      videoAbortRef.current?.abort();
      return;
    }
    const ctrl = new AbortController();
    videoAbortRef.current = ctrl;
    setVideoBusy(true);
    setVideoPct(0);
    setError(null);
    try {
      const blob = await recordSliceCineWebM({
        volume,
        plane: videoPlane,
        ww,
        wl,
        invert,
        colormap,
        fps: cineFps,
        projMode,
        slabMm,
        onProgress: setVideoPct,
        signal: ctrl.signal
      });
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      triggerDownload(blob, `cine_${slug}_${videoPlane}.${ext}`);
      onAudit('EXPORT_VIDEO', `Vídeo ${ext.toUpperCase()} exportado (${videoPlane})`);
      setStatus(`Vídeo ${ext.toUpperCase()} descargado.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al grabar vídeo.');
    } finally {
      setVideoBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Informes estructurados y exportación interoperable"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Informes estructurados y exportación clínica</h2>
            <p className="text-[11px] text-[#6A6E78]">
              {displayMeta.patient} ({displayMeta.patientId}) · {displayMeta.modality} · {displayMeta.study}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAnonymize}
              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs ${
                anonymize
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                  : 'border-[#D2CCBE] bg-[#FBFAF6] text-[#3A3D45]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {anonymize ? `Anonimizado (${anonymizationProfile})` : 'Anonimizar al exportar'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
              aria-label="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#DEDAD0] bg-[#F6F3EC] px-4 text-xs">
          {(
            [
              ['report', 'Informe estructurado & PDF', FileText],
              ['dicom', 'DICOM interoperable (SEG / SR / RTSTRUCT / GSPS / SC)', FileCode2],
              ['media', 'Imágenes, Vídeo, CSV y JSON', Film]
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-medium ${
                tab === id
                  ? 'border-[#24406F] text-[#24406F]'
                  : 'border-transparent text-[#6A6E78] hover:text-[#191C24]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-1.5 text-xs text-red-800">{error}</div>
        )}
        {status && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-xs text-emerald-900">
            {status}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {tab === 'report' && (
            <div className="space-y-3">
              {/* Template bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="font-medium text-[#3A3D45]">Plantilla:</label>
                  <select
                    value={draft.templateId}
                    onChange={(e) => applyTemplate(e.target.value)}
                    disabled={!perms.canEditReports}
                    className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1 text-xs"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                        {t.isCustom ? ' ★' : ''}
                      </option>
                    ))}
                  </select>
                  {templates.find((t) => t.id === draft.templateId)?.isCustom && (
                    <button
                      type="button"
                      onClick={() => {
                        deleteCustomReportTemplate(draft.templateId);
                        setTemplates(getAllReportTemplates());
                      }}
                      className="rounded border border-red-200 px-1.5 py-1 text-[11px] text-red-700"
                      title="Eliminar plantilla personalizada"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!perms.canEditReports}
                    onClick={handleInsertMeasurements}
                    className="inline-flex items-center gap-1 rounded border border-[#24406F] bg-[#FBFAF6] px-2.5 py-1 text-[11px] font-medium text-[#24406F] hover:bg-[#EEF2F7] disabled:opacity-40"
                  >
                    <ListPlus className="h-3.5 w-3.5" /> Insertar mediciones (sin duplicar)
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowPreview((v) => !v)}
                    className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2.5 py-1 text-[11px]"
                  >
                    {showPreview ? 'Editar' : 'Vista previa'}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-1 rounded bg-[#24406F] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#2E4F80]"
                  >
                    <Download className="h-3.5 w-3.5" /> Exportar PDF
                  </button>
                </div>
              </div>

              {showPreview ? (
                <div className="rounded border border-[#D2CCBE] bg-white p-5 space-y-3 text-xs leading-relaxed">
                  <div className="border-b border-[#DEDAD0] pb-2">
                    <h3 className="text-base font-bold text-[#191C24]">{draft.title}</h3>
                    <p className="text-[11px] text-[#6A6E78]">
                      Paciente: {displayMeta.patient} · ID: {displayMeta.patientId} · Fecha: {displayMeta.studyDate} · {displayMeta.modality}
                    </p>
                  </div>
                  {draft.technique && (
                    <div>
                      <p className="font-semibold text-[#24406F]">TÉCNICA</p>
                      <p className="whitespace-pre-wrap">{draft.technique}</p>
                    </div>
                  )}
                  {draft.comparison && (
                    <div>
                      <p className="font-semibold text-[#24406F]">COMPARACIÓN</p>
                      <p className="whitespace-pre-wrap">{draft.comparison}</p>
                    </div>
                  )}
                  <div>
                    <p className="font-semibold text-[#24406F]">HALLAZGOS</p>
                    <p className="whitespace-pre-wrap">{draft.findings || '—'}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#24406F]">IMPRESIÓN / CONCLUSIÓN</p>
                    <p className="whitespace-pre-wrap">{draft.impression || '—'}</p>
                  </div>
                  {draft.recommendations && (
                    <div>
                      <p className="font-semibold text-[#24406F]">RECOMENDACIONES</p>
                      <p className="whitespace-pre-wrap">{draft.recommendations}</p>
                    </div>
                  )}
                  {draft.signerName && !anonymize && (
                    <div className="border-t border-[#DEDAD0] pt-2 text-[11px] text-[#3A3D45]">
                      Firma local: <strong>{draft.signerName}</strong> ({draft.signerRole || role}){' '}
                      {draft.signedAt ? `· ${draft.signedAt}` : '· Borrador sin firmar'}
                    </div>
                  )}
                  <p className="border-t border-[#DEDAD0] pt-2 text-[10.5px] italic text-[#6A6E78]">
                    Borrador guardado automáticamente para esta serie. Herramienta de apoyo técnico no certificada como dispositivo médico diagnóstico.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-2.5">
                    <label className="block">
                      <span className="font-medium text-[#3A3D45]">Título del informe</span>
                      <input
                        type="text"
                        disabled={!perms.canEditReports}
                        value={draft.title}
                        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                        className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-[#3A3D45]">Técnica</span>
                      <textarea
                        rows={2}
                        disabled={!perms.canEditReports}
                        value={draft.technique}
                        onChange={(e) => setDraft({ ...draft, technique: e.target.value })}
                        className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-[#3A3D45]">Comparación con previos</span>
                      <textarea
                        rows={2}
                        disabled={!perms.canEditReports}
                        value={draft.comparison}
                        onChange={(e) => setDraft({ ...draft, comparison: e.target.value })}
                        className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-[#3A3D45]">Hallazgos</span>
                      <textarea
                        rows={6}
                        disabled={!perms.canEditReports}
                        value={draft.findings}
                        onChange={(e) => setDraft({ ...draft, findings: e.target.value })}
                        placeholder="Describe hallazgos o pulsa 'Insertar mediciones'…"
                        className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2.5 py-1.5 font-mono text-[11px]"
                      />
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    <label className="block">
                      <span className="font-medium text-[#3A3D45]">Impresión / Conclusión</span>
                      <textarea
                        rows={4}
                        disabled={!perms.canEditReports}
                        value={draft.impression}
                        onChange={(e) => setDraft({ ...draft, impression: e.target.value })}
                        className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="font-medium text-[#3A3D45]">Recomendaciones</span>
                      <textarea
                        rows={2}
                        disabled={!perms.canEditReports}
                        value={draft.recommendations}
                        onChange={(e) => setDraft({ ...draft, recommendations: e.target.value })}
                        className="mt-0.5 w-full rounded border border-[#D2CCBE] bg-white px-2.5 py-1.5 text-xs"
                      />
                    </label>

                    {/* Signature block */}
                    <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#24406F]">Firma básica del informe</span>
                        {draft.signedAt && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-800">
                            <Check className="h-3 w-3" /> Firmado {draft.signedAt}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={draft.signerName}
                          onChange={(e) => setDraft({ ...draft, signerName: e.target.value })}
                          placeholder="Médico / Usuario"
                          className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                        />
                        <input
                          type="text"
                          value={draft.signerRole}
                          onChange={(e) => setDraft({ ...draft, signerRole: e.target.value })}
                          placeholder="Especialidad / Rol"
                          className="rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!perms.canSignReports}
                        onClick={handleSignDraft}
                        className="rounded border border-[#24406F] bg-[#FBFAF6] px-2.5 py-1 text-[11px] text-[#24406F] hover:bg-[#EEF2F7] disabled:opacity-40"
                      >
                        Registrar fecha de firma
                      </button>
                    </div>

                    {/* Save custom template */}
                    <div className="flex items-center gap-1.5 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2">
                      <input
                        type="text"
                        value={newTplName}
                        onChange={(e) => setNewTplName(e.target.value)}
                        placeholder="Guardar como nueva plantilla…"
                        className="flex-1 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleSaveCustomTemplate}
                        className="inline-flex items-center gap-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2 py-1 text-[11px] hover:bg-[#EAE5DA]"
                      >
                        <Plus className="h-3 w-3" /> Guardar
                      </button>
                    </div>

                    {/* Snapshots quick attach */}
                    <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={snapCaption}
                          onChange={(e) => setSnapCaption(e.target.value)}
                          placeholder="Pie de captura para PDF…"
                          className="flex-1 rounded border border-[#D2CCBE] bg-white px-2 py-1 text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onCaptureActiveSnapshot(snapCaption || `Vista ${activeView}`);
                            setSnapCaption('');
                          }}
                          className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2 py-1 text-[11px] text-white"
                        >
                          <Camera className="h-3 w-3" /> Capturar ({snapshots.length})
                        </button>
                      </div>
                      {keyImages.length > 0 && onAttachKeyImagesToSnapshots && (
                        <button
                          type="button"
                          onClick={() => {
                            const added = onAttachKeyImagesToSnapshots();
                            setStatus(
                              added > 0
                                ? `${added} imagen(es) clave ★ adjuntada(s) al informe PDF.`
                                : 'Las imágenes clave ★ ya estaban adjuntadas al informe.'
                            );
                          }}
                          className="w-full rounded border border-amber-400 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                        >
                          Adjuntar imágenes clave ★ al PDF ({keyImages.length})
                        </button>
                      )}
                      {snapshots.length > 0 && (
                        <div className="flex gap-1.5 overflow-x-auto pt-1">
                          {snapshots.map((sn) => (
                            <div key={sn.id} className="relative h-12 w-12 shrink-0 rounded border border-[#D2CCBE] bg-black">
                              <img src={sn.dataUrl} alt={sn.caption} className="h-full w-full object-contain" />
                              <button
                                type="button"
                                onClick={() => onRemoveSnapshot(sn.id)}
                                className="absolute -right-1 -top-1 rounded-full bg-red-700 px-1 text-[9px] text-white"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'dicom' && (
            <div className="space-y-3">
              <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 text-[11px] text-[#3A3D45]">
                Todos los objetos generados cumplen <strong>DICOM Part 10 Explicit VR Little Endian</strong>, conservan UIDs y referencia espacial (<code>StudyInstanceUID</code>, <code>FrameOfReferenceUID</code>, <code>IOP/IPP</code>) y se auto-validan con <code>dicom-parser</code> antes de descargarse. Cuando <strong>Anonimizar</strong> está activo, se aplica el perfil <strong>{anonymizationProfile.toUpperCase()}</strong> sin filtrar PHI.
              </div>

              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {[
                  {
                    kind: 'seg' as const,
                    title: 'DICOM SEG (Segmentación binaria)',
                    uid: SOP_CLASS_SEG,
                    desc: `${activeSegments.length} segmento(s) 3D activos · bit-packed BINARY + PerFrame IPP.`,
                    disabled: activeSegments.length === 0 || !maskData
                  },
                  {
                    kind: 'sr' as const,
                    title: 'DICOM Enhanced SR (Informe estructurado)',
                    uid: SOP_CLASS_ENHANCED_SR,
                    desc: `Secciones del informe + mediciones NUM con unidades UCUM (mm, deg, mm2, mL, HU).`,
                    disabled: false
                  },
                  {
                    kind: 'rtstruct' as const,
                    title: 'DICOM RTSTRUCT (Contornos poligonales)',
                    uid: SOP_CLASS_RTSTRUCT,
                    desc: `${activeSegments.length} ROI(s) · polígonos cerrados CLOSED_PLANAR en coordenadas LPS (mm).`,
                    disabled: activeSegments.length === 0 || !maskData
                  },
                  {
                    kind: 'gsps' as const,
                    title: 'DICOM GSPS (Estado de presentación)',
                    uid: SOP_CLASS_GSPS,
                    desc: `WW ${Math.round(ww)} / WL ${Math.round(wl)}, inversión y ${lengths.length + rois.length + textAnnotations.length} gráfico(s)/texto(s).`,
                    disabled: false
                  },
                  {
                    kind: 'sc' as const,
                    title: 'DICOM SC (Secondary Capture)',
                    uid: '1.2.840.10008.5.1.4.1.1.7',
                    desc: `Captura RGB de la vista activa (${activeView.toUpperCase()}) empaquetada como .dcm.`,
                    disabled: false
                  }
                ].map((item) => (
                  <div
                    key={item.kind}
                    className="flex flex-col justify-between rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 font-semibold text-[#191C24]">
                        <Layers className="h-3.5 w-3.5 text-[#24406F]" />
                        {item.title}
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-[#6A6E78]">{item.uid}</p>
                      <p className="mt-1 text-[11px] text-[#3A3D45]">{item.desc}</p>
                    </div>
                    <div className="mt-2.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={item.disabled || !perms.canExportDicom}
                        onClick={() => void handleExportDicomObj(item.kind, false)}
                        className="inline-flex items-center gap-1 rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white hover:bg-[#2E4F80] disabled:opacity-40"
                      >
                        <Download className="h-3 w-3" /> Descargar .dcm
                      </button>
                      {dicomWebServers.length > 0 && perms.canSendStow && (
                        <button
                          type="button"
                          disabled={item.disabled || stowBusy}
                          onClick={() => void handleExportDicomObj(item.kind, true)}
                          className="inline-flex items-center gap-1 rounded border border-[#24406F] bg-[#FBFAF6] px-2 py-1 text-[11px] text-[#24406F] hover:bg-[#EEF2F7] disabled:opacity-40"
                        >
                          <Send className="h-3 w-3" /> STOW-RS
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {dicomWebServers.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5 text-[11px]">
                  <span className="font-medium">Destino STOW-RS:</span>
                  <select
                    value={stowServerId || dicomWebServers[0]?.id || ''}
                    onChange={(e) => setStowServerId(e.target.value)}
                    className="rounded border border-[#D2CCBE] bg-white px-2 py-1"
                  >
                    {dicomWebServers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.baseUrl})
                      </option>
                    ))}
                  </select>
                  <input
                    type="password"
                    value={stowToken}
                    onChange={(e) => setStowToken(e.target.value)}
                    placeholder="Bearer token (solo memoria, opcional)"
                    className="flex-1 min-w-[180px] rounded border border-[#D2CCBE] bg-white px-2 py-1"
                  />
                </div>
              )}
            </div>
          )}

          {tab === 'media' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <ImageIcon className="h-3.5 w-3.5 text-[#24406F]" /> Captura de imagen
                </p>
                <p className="text-[11px] text-[#6A6E78]">
                  Exporta la vista activa ({activeView.toUpperCase()}) en formato sin pérdida o comprimido.
                </p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleExportImage('png')}
                    className="rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white"
                  >
                    PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportImage('jpeg')}
                    className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-2.5 py-1 text-[11px]"
                  >
                    JPEG
                  </button>
                </div>
              </div>

              <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Film className="h-3.5 w-3.5 text-[#24406F]" /> Vídeo cine de cortes
                </p>
                <p className="text-[11px] text-[#6A6E78]">
                  Códec detectado: <strong>{bestVideo ? bestVideo.label : 'No disponible'}</strong>
                  {bestVideo?.ext === 'webm' ? ' (MP4 no soportado por este WebView; se usa WebM)' : ''}.
                </p>
                <select
                  value={videoPlane}
                  onChange={(e) => setVideoPlane(e.target.value as Plane2D)}
                  className="w-full rounded border border-[#D2CCBE] bg-white px-2 py-1 text-xs"
                >
                  <option value="axial">Plano Axial</option>
                  <option value="coronal">Plano Coronal</option>
                  <option value="sagital">Plano Sagital</option>
                </select>
                <button
                  type="button"
                  disabled={!bestVideo}
                  onClick={() => void handleRecordVideo()}
                  className="w-full rounded bg-[#24406F] px-2.5 py-1.5 text-[11px] text-white disabled:opacity-40"
                >
                  {videoBusy ? `Grabando… ${videoPct}% (Cancelar)` : 'Grabar cine'}
                </button>
              </div>

              <div className="rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3 space-y-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#24406F]" /> Datos cuantitativos
                </p>
                <p className="text-[11px] text-[#6A6E78]">
                  Tablas de longitudes, ángulos, ROIs, sondas HU, mediciones 3D y segmentos volumétricos.
                </p>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="rounded bg-[#24406F] px-2.5 py-1 text-[11px] text-white"
                  >
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="rounded border border-[#24406F] bg-[#FBFAF6] px-2.5 py-1 text-[11px] text-[#24406F]"
                  >
                    JSON completo
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
