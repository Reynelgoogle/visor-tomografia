import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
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
  TextAnnotation,
  UrologyCaseData,
  ViewName,
  VolumeData
} from '../types/dicom';
import { getDisplayMeta } from '../dicom/dicomGeometry';
import {
  buildDicomSecondaryCapture,
  dataUrlToRgba,
  exportClinicalPdfReport,
  recordSliceCineWebM,
  REPORT_TEMPLATES,
  type ReportTemplateId
} from '../utils/reportGenerator';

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
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  segments: SegmentItem[];
  urology: UrologyCaseData;
  comparisonDeltas: ComparisonDeltaEntry[];
  snapshots: CapturedSnapshot[];
  onToggleAnonymize: () => void;
  onCaptureActiveSnapshot: (caption: string) => void;
  onRemoveSnapshot: (id: string) => void;
  onCaptureActiveDataUrl: () => string | null;
  onAudit: (action: string, detail: string) => void;
  onClose: () => void;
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
  lengths,
  angles,
  rois,
  probes,
  textAnnotations,
  segments,
  urology,
  comparisonDeltas,
  snapshots,
  onToggleAnonymize,
  onCaptureActiveSnapshot,
  onRemoveSnapshot,
  onCaptureActiveDataUrl,
  onAudit,
  onClose
}) => {
  const [templateId, setTemplateId] = useState<ReportTemplateId>('general');
  const [title, setTitle] = useState(REPORT_TEMPLATES[0].defaultTitle);
  const [technique, setTechnique] = useState(REPORT_TEMPLATES[0].defaultTechnique);
  const [observations, setObservations] = useState('');
  const [conclusions, setConclusions] = useState('');
  const [snapCaption, setSnapCaption] = useState('');
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [recordingPct, setRecordingPct] = useState<number | null>(null);
  const recordAbortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const meta = getDisplayMeta(volume.meta, anonymize);

  const handleSelectTemplate = (id: ReportTemplateId) => {
    setTemplateId(id);
    const tpl = REPORT_TEMPLATES.find((t) => t.id === id);
    if (tpl) {
      setTitle(tpl.defaultTitle);
      setTechnique(tpl.defaultTechnique);
    }
  };

  const buildSummaryText = () => {
    const lines: string[] = [
      title.toUpperCase(),
      `Paciente: ${meta.patient} (${meta.patientId})${anonymize ? ' [ANONIMIZADO]' : ''}`,
      `Estudio: ${meta.study} · Fecha: ${meta.studyDate} · Serie: ${meta.series}`,
      `Modalidad: ${meta.modality} · Matriz: ${volume.nx}×${volume.ny}×${volume.nz} · Vóxel: ${volume.spx.toFixed(2)}×${volume.spy.toFixed(2)}×${volume.spz.toFixed(2)} mm`,
      `Ventana: WW ${Math.round(ww)} / WL ${Math.round(wl)}`,
      `StudyUID: ${meta.studyInstanceUid || 'N/D'} | SeriesUID: ${meta.seriesInstanceUid || 'N/D'}`,
      ''
    ];
    if (technique.trim()) lines.push(`TÉCNICA: ${technique.trim()}`, '');
    if (observations.trim()) lines.push(`OBSERVACIONES:\n${observations.trim()}`, '');
    if (lengths.length) {
      lines.push(`LONGITUDES (${lengths.length}):`);
      lengths.forEach((m, i) =>
        lines.push(`  - L${i + 1} (${m.view} #${m.slice + 1}): ${m.mm.toFixed(2)} mm`)
      );
      lines.push('');
    }
    if (angles.length) {
      lines.push(`ÁNGULOS (${angles.length}):`);
      angles.forEach((a, i) =>
        lines.push(`  - A${i + 1} (${a.view} #${a.slice + 1}): ${a.deg.toFixed(1)}°`)
      );
      lines.push('');
    }
    if (rois.length) {
      lines.push(`ROIs (${rois.length}):`);
      rois.forEach((r, i) =>
        lines.push(
          `  - R${i + 1} [${r.shape}] (${r.view} #${r.slice + 1}): μ ${r.mean.toFixed(1)} ± ${r.stdDev.toFixed(1)} HU | ${r.min.toFixed(0)}..${r.max.toFixed(0)} | área ${r.areaMm.toFixed(1)} mm² | perím ${r.perimeterMm.toFixed(1)} mm`
        )
      );
      lines.push('');
    }
    if (segments.length) {
      lines.push(`SEGMENTOS 3D — VOLUMEN VOXEL (${segments.length}):`);
      segments.forEach((s) =>
        lines.push(`  - ${s.name}: ${s.volumeMl.toFixed(2)} mL | media ${s.meanHU.toFixed(0)} HU`)
      );
      lines.push('');
    }
    if (urology.stones.length) {
      lines.push(`LITIASIS (${urology.stones.length}):`);
      urology.stones.forEach((s, i) =>
        lines.push(
          `  - #${i + 1} ${s.laterality} ${s.location}: Ø máx ${s.maxDiameterMm.toFixed(1)} mm | HU ${s.meanHU.toFixed(0)}/${s.maxHU.toFixed(0)} | elipsoide ${s.manualEllipsoidMl.toFixed(2)} mL${s.ssdMm !== null ? ` | SSD ${s.ssdMm.toFixed(1)} mm` : ''}`
        )
      );
      lines.push('  (No se infiere composición química a partir de HU.)', '');
    }
    if (conclusions.trim()) lines.push(`CONCLUSIONES:\n${conclusions.trim()}`, '');
    lines.push('Aviso: Apoyo visual no certificado como dispositivo médico diagnóstico.');
    return lines.join('\n');
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportPdf = () => {
    try {
      const snapsToInclude =
        snapshots.length > 0
          ? snapshots
          : (() => {
              const url = onCaptureActiveDataUrl();
              return url
                ? [
                    {
                      id: 'auto-active',
                      view: activeView.toUpperCase(),
                      caption: `WW ${Math.round(ww)} / WL ${Math.round(wl)}`,
                      dataUrl: url,
                      createdAt: new Date().toISOString()
                    }
                  ]
                : [];
            })();
      const fname = exportClinicalPdfReport({
        volume,
        anonymize,
        templateId,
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
        snapshots: snapsToInclude
      });
      setStatusMsg(`PDF descargado: ${fname}`);
      onAudit('EXPORT_PDF', `${fname}${anonymize ? ' (anonimizado)' : ''}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error generando PDF.');
    }
  };

  const handleDownloadImage = (format: 'png' | 'jpeg') => {
    const url = onCaptureActiveDataUrl();
    if (!url) {
      setStatusMsg('No se pudo capturar la vista activa.');
      return;
    }
    if (format === 'png') {
      const a = document.createElement('a');
      a.href = url;
      a.download = `captura_${activeView}_${meta.patientId || 'dicom'}.png`;
      a.click();
      setStatusMsg('Imagen PNG guardada.');
      onAudit('EXPORT_PNG', `Vista ${activeView}`);
      return;
    }
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
      c.toBlob(
        (blob) => {
          if (blob) {
            triggerDownload(blob, `captura_${activeView}_${meta.patientId || 'dicom'}.jpg`);
            setStatusMsg('Imagen JPEG guardada.');
            onAudit('EXPORT_JPEG', `Vista ${activeView}`);
          }
        },
        'image/jpeg',
        0.92
      );
    };
    img.src = url;
  };

  const handleExportDicomSC = async () => {
    const url = onCaptureActiveDataUrl();
    if (!url) {
      setStatusMsg('No hay captura disponible para Secondary Capture.');
      return;
    }
    try {
      const { rgba, width, height } = await dataUrlToRgba(url, 1024);
      const dcmBytes = buildDicomSecondaryCapture(
        rgba,
        width,
        height,
        volume.meta,
        anonymize,
        `SC ${activeView.toUpperCase()} - Visor MPR 3D`
      );
      const blob = new Blob([dcmBytes.slice().buffer as ArrayBuffer], { type: 'application/dicom' });
      const fname = `secondary_capture_${activeView}_${Date.now().toString().slice(-6)}.dcm`;
      triggerDownload(blob, fname);
      setStatusMsg(`DICOM Secondary Capture (.dcm) generado (${width}×${height} RGB).`);
      onAudit('EXPORT_DICOM_SC', `${fname} (${width}x${height})`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error generando DICOM SC.');
    }
  };

  const handleExportVideo = async () => {
    if (recordingPct !== null) {
      recordAbortRef.current?.abort();
      setRecordingPct(null);
      return;
    }
    const plane: Plane2D = activeView === 'volume' ? 'axial' : activeView;
    const ac = new AbortController();
    recordAbortRef.current = ac;
    setRecordingPct(0);
    setStatusMsg(`Grabando secuencia ${plane.toUpperCase()} en WebM…`);
    try {
      const blob = await recordSliceCineWebM({
        volume,
        plane,
        ww,
        wl,
        invert,
        colormap,
        fps: cineFps,
        projMode,
        slabMm,
        onProgress: setRecordingPct,
        signal: ac.signal
      });
      const fname = `cine_${plane}_${meta.patientId || 'dicom'}.webm`;
      triggerDownload(blob, fname);
      setStatusMsg(`Vídeo WebM descargado: ${fname}`);
      onAudit('EXPORT_WEBM', `${fname} (${cineFps} fps)`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'No se pudo exportar vídeo WebM.');
    } finally {
      setRecordingPct(null);
      recordAbortRef.current = null;
    }
  };

  const handleDownloadJson = () => {
    const payload = {
      schemaVersion: '2.0',
      exportedAt: new Date().toISOString(),
      anonymized: anonymize,
      template: templateId,
      report: { title, technique, observations, conclusions },
      study: meta,
      geometry: volume.geometry ?? null,
      dimensions: { nx: volume.nx, ny: volume.ny, nz: volume.nz },
      spacingMm: { x: volume.spx, y: volume.spy, z: volume.spz },
      window: { ww, wl },
      measurements: { lengths, angles, rois, probes, textAnnotations },
      segments3D: segments,
      urology,
      comparisonDeltas,
      disclaimer: 'Datos de apoyo visual no certificados para diagnóstico primario.'
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const fname = `informe_completo_${meta.patientId || 'estudio'}.json`;
    triggerDownload(blob, fname);
    setStatusMsg(`JSON trazable descargado: ${fname}`);
    onAudit('EXPORT_JSON', fname);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildSummaryText());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusMsg('No se pudo acceder al portapapeles.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Generador de informes y exportación clínica"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#FBFAF6] border border-[#D2CCBE]/85 rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#DEDAD0] bg-[#F8F5EF] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-[#2E4F80] shrink-0" />
            <h2 className="text-[15px] font-semibold text-[#191C24] truncate">
              Informe Clínico y Exportación · {meta.patient}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAnonymize}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[13px] font-medium border transition-colors ${
                anonymize
                  ? 'bg-[#0E8A63]/15 border-[#0E8A63]/60 text-[#0F7A5A]'
                  : 'bg-[#F0EDE5] border-[#D2CCBE] text-[#3A3D45] hover:border-[#B6AE9E]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {anonymize ? 'Anonimizado: Sí' : 'Anonimizar PHI'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Structured report editor */}
          <div className="lg:col-span-7 space-y-3">
            <div>
              <div className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78] mb-1.5">
                Plantilla personalizable
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {REPORT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectTemplate(tpl.id)}
                    className={`px-2 py-1.5 rounded text-[13px] font-medium border transition-colors truncate ${
                      templateId === tpl.id
                        ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#5E77A0]'
                        : 'bg-[#F4F1EA] border-[#DEDAD0] text-[#6A6E78] hover:text-[#191C24]'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-[13px] text-[#6A6E78]">Título del informe</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-sm text-[#191C24] focus:outline-none focus:border-[#24406F]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[13px] text-[#6A6E78]">Técnica</span>
              <textarea
                rows={2}
                value={technique}
                onChange={(e) => setTechnique(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-sm text-[#191C24] focus:outline-none focus:border-[#24406F]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[13px] text-[#6A6E78]">Observaciones / Hallazgos</span>
              <textarea
                rows={4}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Describe los hallazgos relevantes…"
                className="w-full px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-sm text-[#191C24] focus:outline-none focus:border-[#24406F]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[13px] text-[#6A6E78]">Conclusiones / Impresión</span>
              <textarea
                rows={3}
                value={conclusions}
                onChange={(e) => setConclusions(e.target.value)}
                placeholder="Impresión resumida y recomendaciones…"
                className="w-full px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-sm text-[#191C24] focus:outline-none focus:border-[#24406F]"
              />
            </label>

            <div className="rounded border border-[#DEDAD0]/80 bg-[#F8F5EF] p-2.5 font-mono text-[12px] text-[#6A6E78] space-y-0.5">
              <div>
                Conteo incluido: {lengths.length} long. · {angles.length} áng. · {rois.length} ROI ·{' '}
                {probes.length} sondas · {textAnnotations.length} notas · {segments.length} seg. 3D
              </div>
              <div>
                Urología: {urology.stones.length} litiasis · {urology.masses.length} masas ·{' '}
                {urology.ureterTrack.length} pts uréter · Comparación: {comparisonDeltas.length} filas
              </div>
              <div className="truncate text-[#8A8C92]">
                StudyUID: {meta.studyInstanceUid || 'No disponible'}
              </div>
            </div>
          </div>

          {/* Right: Snapshots & export targets */}
          <div className="lg:col-span-5 space-y-3 flex flex-col">
            <div className="space-y-2">
              <div className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78]">
                Capturas adjuntas al PDF ({snapshots.length})
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={snapCaption}
                  onChange={(e) => setSnapCaption(e.target.value)}
                  placeholder={`Pie de foto (${activeView})`}
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-[#F3F0E8] border border-[#DEDAD0] text-[13px] text-[#191C24]"
                />
                <button
                  type="button"
                  onClick={() => {
                    onCaptureActiveSnapshot(
                      snapCaption.trim() || `WW ${Math.round(ww)} / WL ${Math.round(wl)}`
                    );
                    setSnapCaption('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#E4E0D5] hover:bg-[#D8D2C6] border border-[#D2CCBE] text-[13px] font-medium text-[#5E77A0] shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Capturar
                </button>
              </div>
              {snapshots.length === 0 ? (
                <p className="text-[13px] text-[#8A8C92] border border-dashed border-[#DEDAD0] rounded p-3">
                  Sin capturas manuales. Al exportar PDF se adjuntará automáticamente la vista activa.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto thin-scroll">
                  {snapshots.map((s) => (
                    <div
                      key={s.id}
                      className="relative rounded overflow-hidden border border-[#DEDAD0] bg-black"
                    >
                      <img src={s.dataUrl} alt={s.caption} className="w-full h-24 object-contain" />
                      <div className="px-1.5 py-1 bg-[#F8F5EF] text-[11.5px] text-[#3A3D45] truncate">
                        {s.view}: {s.caption}
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveSnapshot(s.id)}
                        title="Quitar captura"
                        className="absolute top-1 right-1 p-1 rounded bg-black/75 text-[#3A3D45] hover:text-[#B44343]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-[#DEDAD0]">
              <div className="text-[13px] font-semibold uppercase tracking-wider text-[#6A6E78]">
                Formatos de salida
              </div>
              <button
                type="button"
                onClick={handleExportPdf}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-md bg-[#24406F] hover:bg-[#2E4F80] text-sm font-semibold text-[#F7F4EC] transition-colors"
              >
                <FileText className="w-4 h-4" />
                Exportar Informe PDF (trazable)
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadImage('png')}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded border border-[#D2CCBE] bg-[#F0EDE5] hover:bg-[#E4E0D5] text-[13px] font-medium text-[#2A2D35]"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#2E4F80]" />
                  PNG vista activa
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadImage('jpeg')}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded border border-[#D2CCBE] bg-[#F0EDE5] hover:bg-[#E4E0D5] text-[13px] font-medium text-[#2A2D35]"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#9A6A1E]" />
                  JPEG vista activa
                </button>
                <button
                  type="button"
                  onClick={handleExportDicomSC}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded border border-[#D2CCBE] bg-[#F0EDE5] hover:bg-[#E4E0D5] text-[13px] font-medium text-[#2A2D35]"
                  title="Genera archivo DICOM Part 10 Secondary Capture RGB real"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-[#0E8A63]" />
                  DICOM SC (.dcm)
                </button>
                <button
                  type="button"
                  onClick={handleExportVideo}
                  className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded border text-[13px] font-medium ${
                    recordingPct !== null
                      ? 'border-[#C0504D]/70 bg-[#B44343]/20 text-[#A33A3A]'
                      : 'border-[#D2CCBE] bg-[#F0EDE5] hover:bg-[#E4E0D5] text-[#2A2D35]'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  {recordingPct !== null ? `Cancelar (${recordingPct}%)` : 'Vídeo WebM'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-[#DEDAD0] bg-[#F4F1EA] hover:bg-[#E4E0D5] text-[13px] text-[#3A3D45]"
                >
                  <Download className="w-3.5 h-3.5" />
                  JSON completo
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-[#DEDAD0] bg-[#F4F1EA] hover:bg-[#E4E0D5] text-[13px] text-[#3A3D45]"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[#0E8A63]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied ? 'Copiado' : 'Copiar texto'}
                </button>
              </div>

              {statusMsg && (
                <div className="text-[13px] font-mono text-[#3F5F8F] bg-[#E7EAF2]/30 border border-[#24406F]/30 rounded px-2.5 py-1.5">
                  {statusMsg}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
