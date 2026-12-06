import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus2,
  FileText,
  Film,
  Layers,
  Pause,
  Play,
  Star,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type {
  AngleMeasurement,
  AnonymizationProfile,
  CobbAngleMeasurement,
  HuProbe,
  ImportedRtRoi,
  ImportedSrDocument,
  ImportedSrNode,
  KeyImageItem,
  LengthMeasurement,
  LoadedSeries,
  PetSuvParams,
  Plane2D,
  RecistMeasurement,
  RoiMeasurement,
  ShutterBox,
  TextAnnotation,
  VolumeData
} from '../types/dicom';
import {
  buildDicomKos,
  importDicomCompanionBuffer,
  type CompanionImportResult
} from '../dicom/dicomCompanionReader';
import {
  buildEncapsulatedPdfDicom,
  buildImageDicomized,
  exportAnnotationsToXml,
  exportStudyDicomDirZip,
  importAnnotationsFromXml
} from '../dicom/dicomPackageExporter';
import { getWasmCodecStatus } from '../dicom/wasmCodecs';
import { computePetSuvBw, detectMultiphaseSeries } from '../utils/weasisClinical';

export type WeasisModalTab = 'kos' | 'companions' | 'cine4d' | 'petsuv' | 'zip' | 'dicomizer';

interface WeasisToolsModalProps {
  open: boolean;
  initialTab?: WeasisModalTab;
  onClose: () => void;
  hasStudy: boolean;
  volume: VolumeData;
  pos: { x: number; y: number; z: number };
  ww: number;
  wl: number;
  activePlane: Plane2D;
  loadedSeries: LoadedSeries[];
  activeSeriesUid: string | null;
  anonymize: boolean;
  anonymizationProfile: AnonymizationProfile;
  /* Key Images (KOS) */
  keyImages: KeyImageItem[];
  onToggleKeyImage: (plane: Plane2D, slice: number, note?: string) => void;
  onDeleteKeyImage: (id: string) => void;
  onJumpKeyImage: (ki: KeyImageItem) => void;
  onUpdateKeyImageNote: (id: string, note: string) => void;
  /* Companion DICOM objects */
  importedSrDocs: ImportedSrDocument[];
  importedRtRois: ImportedRtRoi[];
  existingMask: Uint8Array | null;
  nextSegmentId: number;
  onCompanionImported: (res: CompanionImportResult, fileName: string) => void;
  onToggleRtRoiVisible: (roiId: string) => void;
  onRasterizeRtRoi: (roi: ImportedRtRoi) => void;
  onClearSrDocs: () => void;
  /* 4D Multiphase */
  onSelectSeriesSync: (seriesUid: string, normZ: number) => void;
  /* PET SUV */
  petSuvParams: PetSuvParams;
  onPetSuvParamsChange: (next: PetSuvParams) => void;
  rois: RoiMeasurement[];
  /* Annotations & Shutters for ZIP + XML */
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  cobbAngles: CobbAngleMeasurement[];
  recistMeasures: RecistMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  shutterBoxes: ShutterBox[];
  onDeleteShutter: (id: number) => void;
  onImportXmlBundle: (bundle: ReturnType<typeof importAnnotationsFromXml>) => void;
  onAudit?: (action: string, detail: string) => void;
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const SrTreeNodeView: React.FC<{ node: ImportedSrNode; depth?: number }> = ({ node, depth = 0 }) => (
  <div
    className="text-[12px] leading-snug"
    style={{ paddingLeft: `${Math.min(depth, 6) * 14}px` }}
  >
    <div className="flex flex-wrap items-baseline gap-1.5 py-0.5 border-b border-[#DEDAD0]/50">
      <span className="font-mono text-[10px] px-1 rounded bg-[#EFECE3] text-[#6A6E78]">
        {node.valueType}
      </span>
      <span className="font-semibold text-[#191C24]">{node.conceptName || 'Ítem'}</span>
      {node.value && (
        <span className="text-[#24406F] font-mono">
          {node.value}
          {node.unit ? ` ${node.unit}` : ''}
        </span>
      )}
    </div>
    {node.children.map((ch, idx) => (
      <SrTreeNodeView key={`${depth}-${idx}-${ch.conceptName}`} node={ch} depth={depth + 1} />
    ))}
  </div>
);

export const WeasisToolsModal: React.FC<WeasisToolsModalProps> = ({
  open,
  initialTab = 'kos',
  onClose,
  hasStudy,
  volume,
  pos,
  ww,
  wl,
  activePlane,
  loadedSeries,
  activeSeriesUid,
  anonymize,
  anonymizationProfile,
  keyImages,
  onToggleKeyImage,
  onDeleteKeyImage,
  onJumpKeyImage,
  onUpdateKeyImageNote,
  importedSrDocs,
  importedRtRois,
  existingMask,
  nextSegmentId,
  onCompanionImported,
  onToggleRtRoiVisible,
  onRasterizeRtRoi,
  onClearSrDocs,
  onSelectSeriesSync,
  petSuvParams,
  onPetSuvParamsChange,
  rois,
  lengths,
  angles,
  cobbAngles,
  recistMeasures,
  probes,
  textAnnotations,
  shutterBoxes,
  onDeleteShutter,
  onImportXmlBundle,
  onAudit
}) => {
  const [tab, setTab] = useState<WeasisModalTab>(initialTab);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // KOS state
  const [kosNote, setKosNote] = useState('');
  const [kosTitle, setKosTitle] = useState('Selección de imágenes clave');

  // 4D Multiphase state
  const multiphaseSeries = useMemo(() => detectMultiphaseSeries(loadedSeries), [loadedSeries]);
  const [selectedPhaseUids, setSelectedPhaseUids] = useState<string[]>([]);
  const [playing4D, setPlaying4D] = useState(false);
  const [fps4D, setFps4D] = useState(2);
  const [phaseIdx, setPhaseIdx] = useState(0);

  // ZIP + DICOMDIR state
  const [zipScope, setZipScope] = useState<'active' | 'all'>('all');
  const [zipAnon, setZipAnon] = useState(anonymize);
  const [zipApplyShutters, setZipApplyShutters] = useState(true);
  const [zipIncludeXml, setZipIncludeXml] = useState(true);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipPct, setZipPct] = useState(0);
  const [zipLabel, setZipLabel] = useState('');
  const zipAbortRef = useRef<AbortController | null>(null);

  // Dicomizer state
  const [dicPatient, setDicPatient] = useState('');
  const [dicPatientId, setDicPatientId] = useState('');
  const [dicStudyDesc, setDicStudyDesc] = useState('Documento / Imagen Externa');
  const [dicDocTitle, setDicDocTitle] = useState('Informe clínico');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setStatusMsg(null);
      setErrorMsg(null);
      setZipAnon(anonymize);
      setDicPatient(hasStudy && !anonymize ? volume.meta.patient : 'ANONIMO');
      setDicPatientId(hasStudy && !anonymize ? volume.meta.patientId : 'ANON-001');
      if (multiphaseSeries.length >= 2) {
        setSelectedPhaseUids(multiphaseSeries.map((s) => s.seriesUid));
      } else {
        setSelectedPhaseUids([]);
        setPlaying4D(false);
      }
    } else {
      setPlaying4D(false);
    }
  }, [open, initialTab, anonymize, hasStudy, volume.meta.patient, volume.meta.patientId, multiphaseSeries]);

  // 4D Multiphase playback timer
  useEffect(() => {
    if (!playing4D || selectedPhaseUids.length < 2) return;
    const ms = Math.max(120, Math.round(1000 / Math.max(0.5, fps4D)));
    const id = window.setInterval(() => {
      setPhaseIdx((prev) => {
        const next = (prev + 1) % selectedPhaseUids.length;
        const normZ = volume.nz > 1 ? pos.z / (volume.nz - 1) : 0;
        onSelectSeriesSync(selectedPhaseUids[next], normZ);
        return next;
      });
    }, ms);
    return () => window.clearInterval(id);
  }, [playing4D, fps4D, selectedPhaseUids, volume.nz, pos.z, onSelectSeriesSync]);

  if (!open) return null;

  const currentSliceForPlane =
    activePlane === 'axial' ? pos.z : activePlane === 'coronal' ? pos.y : pos.x;

  const currentVoxelVal =
    hasStudy && volume.data.length > 0
      ? volume.data[
          Math.max(0, Math.min(volume.nz - 1, pos.z)) * volume.nx * volume.ny +
            Math.max(0, Math.min(volume.ny - 1, pos.y)) * volume.nx +
            Math.max(0, Math.min(volume.nx - 1, pos.x))
        ] ?? 0
      : 0;
  const cursorSuv = computePetSuvBw(currentVoxelVal, petSuvParams);
  const codecStatus = getWasmCodecStatus();

  const handleExportKos = () => {
    setErrorMsg(null);
    if (!hasStudy || keyImages.length === 0) {
      setErrorMsg('Marca al menos una imagen clave antes de exportar KOS.');
      return;
    }
    try {
      const res = buildDicomKos({
        volume,
        keyImages,
        title: kosTitle.trim() || 'Key Object Selection',
        anonymize,
        anonymizationProfile
      });
      triggerDownload(
        new Blob([res.bytes.buffer as ArrayBuffer], { type: 'application/dicom' }),
        `KOS_${(volume.meta.patientId || 'ESTUDIO').replace(/[^a-zA-Z0-9_-]/g, '_')}.dcm`
      );
      setStatusMsg(`Archivo DICOM KOS exportado (${res.count} imágenes referenciadas).`);
      onAudit?.('EXPORT_KOS', `KOS exportado con ${res.count} imágenes clave`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Error al exportar KOS.');
    }
  };

  const handleCompanionFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    if (!hasStudy) {
      setErrorMsg('Carga primero un estudio DICOM base para asociar SEG, RTSTRUCT, GSPS o KOS.');
      return;
    }
    const summary: string[] = [];
    let segOffset = nextSegmentId;
    for (const file of Array.from(files)) {
      try {
        const buf = await file.arrayBuffer();
        const res = await importDicomCompanionBuffer(buf, volume, {
          seriesUid: activeSeriesUid ?? volume.id,
          existingMask,
          startSegmentId: segOffset
        });
        if (res.kind === 'UNKNOWN') {
          summary.push(`${file.name}: no reconocido (${res.modality || res.sopClassUid || 'sin SOP'})`);
          continue;
        }
        if (res.kind === 'SEG') segOffset += res.data.segments.length;
        onCompanionImported(res, file.name);
        if (res.kind === 'SEG') summary.push(`${file.name}: SEG (${res.data.segments.length} seg.)`);
        if (res.kind === 'SR') summary.push(`${file.name}: SR (${res.data.title})`);
        if (res.kind === 'RTSTRUCT') summary.push(`${file.name}: RTSTRUCT (${res.data.length} ROIs)`);
        if (res.kind === 'GSPS') summary.push(`${file.name}: GSPS (${res.data.contentLabel})`);
        if (res.kind === 'KOS') summary.push(`${file.name}: KOS (${res.data.length} imágenes clave)`);
      } catch (err) {
        summary.push(`${file.name}: error (${err instanceof Error ? err.message : 'parseo'})`);
      }
    }
    setStatusMsg(summary.join(' · '));
  };

  const handleExportZip = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const list =
      zipScope === 'active'
        ? loadedSeries.filter((s) => s.seriesUid === activeSeriesUid)
        : loadedSeries;
    if (list.length === 0) {
      setErrorMsg('No hay series cargadas para empaquetar.');
      return;
    }
    const ctrl = new AbortController();
    zipAbortRef.current = ctrl;
    setZipBusy(true);
    setZipPct(2);
    setZipLabel('Preparando estudio…');
    try {
      const xml = zipIncludeXml
        ? exportAnnotationsToXml({
            seriesUid: activeSeriesUid || volume.id,
            lengths,
            angles,
            cobbAngles,
            recistMeasures,
            rois,
            probes,
            textAnnotations,
            shutterBoxes
          })
        : undefined;
      const out = await exportStudyDicomDirZip({
        seriesList: list,
        anonymize: zipAnon,
        anonymizationProfile,
        applyShutters: zipApplyShutters,
        shutters: shutterBoxes,
        activeSeriesUid: activeSeriesUid || undefined,
        includeXmlAnnotations: xml,
        onProgress: (pct, msg) => {
          setZipPct(pct);
          setZipLabel(msg);
        },
        signal: ctrl.signal
      });
      const base = zipAnon
        ? 'ESTUDIO_ANON_DICOMDIR'
        : (volume.meta.patientId || 'ESTUDIO').replace(/[^a-zA-Z0-9_-]/g, '_');
      triggerDownload(out.blob, `${base}.zip`);
      setStatusMsg(
        `ZIP + DICOMDIR generado: ${out.seriesCount} serie(s), ${out.sliceCount} corte(s)${
          zipApplyShutters && shutterBoxes.length > 0 ? ' (shutters aplicados en píxeles)' : ''
        }.`
      );
      onAudit?.(
        'EXPORT_ZIP_DICOMDIR',
        `${out.seriesCount} series, ${out.sliceCount} cortes, anon=${zipAnon}, shutters=${zipApplyShutters}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error generando ZIP.');
    } finally {
      setZipBusy(false);
      zipAbortRef.current = null;
    }
  };

  const handleDicomizeFile = async (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const lower = file.name.toLowerCase();
      if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
        const pdfBytes = new Uint8Array(await file.arrayBuffer());
        const out = buildEncapsulatedPdfDicom({
          pdfBytes,
          patientName: dicPatient.trim() || 'ANONIMO',
          patientId: dicPatientId.trim() || 'ANON',
          studyDesc: dicStudyDesc.trim() || 'Documento PDF',
          documentTitle: dicDocTitle.trim() || file.name,
          studyUid: hasStudy ? volume.meta.studyInstanceUid : undefined
        });
        triggerDownload(
          new Blob([out.bytes.buffer as ArrayBuffer], { type: 'application/dicom' }),
          `${file.name.replace(/\.pdf$/i, '')}_encapsulated.dcm`
        );
        setStatusMsg(`PDF encapsulado en DICOM válido (${(out.bytes.byteLength / 1024).toFixed(1)} KB).`);
        onAudit?.('DICOMIZE_PDF', file.name);
        return;
      }

      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lower)) {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('No se pudo crear contexto 2D.');
        ctx.drawImage(bitmap, 0, 0);
        const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        bitmap.close();
        const bytes = buildImageDicomized({
          rgba: imgData.data,
          width: imgData.width,
          height: imgData.height,
          patientName: dicPatient.trim() || 'ANONIMO',
          patientId: dicPatientId.trim() || 'ANON',
          studyDesc: dicStudyDesc.trim() || 'Imagen Externa',
          seriesDesc: dicDocTitle.trim() || file.name
        });
        triggerDownload(
          new Blob([bytes.buffer as ArrayBuffer], { type: 'application/dicom' }),
          `${file.name.replace(/\.[^.]+$/, '')}_SC.dcm`
        );
        setStatusMsg(
          `Imagen ${imgData.width}×${imgData.height} convertida a DICOM Secondary Capture.`
        );
        onAudit?.('DICOMIZE_IMAGE', `${file.name} (${imgData.width}x${imgData.height})`);
        return;
      }

      setErrorMsg('Selecciona un archivo PNG, JPEG o PDF.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo convertir el archivo a DICOM.');
    }
  };

  const handleExportXml = () => {
    const xml = exportAnnotationsToXml({
      seriesUid: activeSeriesUid || volume.id,
      lengths,
      angles,
      cobbAngles,
      recistMeasures,
      rois,
      probes,
      textAnnotations,
      shutterBoxes
    });
    triggerDownload(
      new Blob([xml], { type: 'application/xml;charset=utf-8' }),
      `anotaciones_${(volume.meta.patientId || 'serie').replace(/[^a-zA-Z0-9_-]/g, '_')}.xml`
    );
    setStatusMsg('Archivo ANNOTATIONS.xml exportado.');
    onAudit?.('EXPORT_XML_ANNOTATIONS', 'Exportación XML completada');
  };

  const handleImportXml = async (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const txt = await file.text();
      const parsed = importAnnotationsFromXml(txt, Date.now() % 100000);
      onImportXmlBundle(parsed);
      setStatusMsg(`Importadas ${parsed.totalImported} anotación(es) desde ${file.name}.`);
      onAudit?.('IMPORT_XML_ANNOTATIONS', `${parsed.totalImported} elementos desde ${file.name}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al leer XML.');
    }
  };

  const tabs: Array<{ id: WeasisModalTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'kos', label: 'Imágenes clave', icon: <Star className="w-3.5 h-3.5" />, badge: keyImages.length || undefined },
    {
      id: 'companions',
      label: 'SEG/SR/RT/GSPS',
      icon: <Layers className="w-3.5 h-3.5" />,
      badge: importedSrDocs.length + importedRtRois.length || undefined
    },
    { id: 'cine4d', label: '4D Multifase', icon: <Film className="w-3.5 h-3.5" />, badge: multiphaseSeries.length >= 2 ? multiphaseSeries.length : undefined },
    { id: 'petsuv', label: 'PET SUV', icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'zip', label: 'ZIP + DICOMDIR', icon: <Archive className="w-3.5 h-3.5" /> },
    { id: 'dicomizer', label: 'Dicomizer / XML', icon: <FilePlus2 className="w-3.5 h-3.5" /> }
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[86vh] flex flex-col rounded-xl border border-[#C8C2B4] bg-[#FBFAF6] text-[#191C24] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#F6F3EC] border-b border-[#DEDAD0]">
          <div>
            <h2 className="text-[15px] font-bold text-[#191C24]">
              Herramientas DICOM Avanzadas
            </h2>
            <p className="text-[12px] text-[#6A6E78]">
              KOS, lectores SEG/SR/RTSTRUCT/GSPS, cine 4D, cálculo PET SUVbw, ZIP + DICOMDIR y Dicomizer · Códecs J2K/JLS:{' '}
              <span className="font-mono text-[#24406F] font-semibold">
                {codecStatus.openjpegRegistered && codecStatus.charlsRegistered ? 'activos' : 'inactivos'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] text-[#6A6E78] hover:text-[#191C24]"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-3 py-2 bg-[#F1F0EA] border-b border-[#DEDAD0] overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setStatusMsg(null);
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium whitespace-nowrap border transition-colors ${
                tab === t.id
                  ? 'bg-[#24406F] text-[#FBFAF6] border-[#24406F]'
                  : 'bg-[#FBFAF6] text-[#3A3D45] border-[#DEDAD0] hover:border-[#24406F]/50'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge !== undefined && (
                <span
                  className={`px-1 rounded text-[10px] font-mono font-bold ${
                    tab === t.id ? 'bg-white/20 text-white' : 'bg-[#EFECE3] text-[#24406F]'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Feedback banners */}
        {(statusMsg || errorMsg) && (
          <div className="px-4 pt-3">
            {statusMsg && (
              <div className="px-3 py-2 rounded-md bg-emerald-50 border border-emerald-300 text-emerald-900 text-[12.5px]">
                {statusMsg}
              </div>
            )}
            {errorMsg && (
              <div className="px-3 py-2 rounded-md bg-rose-50 border border-rose-300 text-rose-900 text-[12.5px]">
                {errorMsg}
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'kos' && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] space-y-2">
                <div className="text-[13px] font-semibold text-[#191C24]">
                  Marcar corte actual ({activePlane.toUpperCase()} #{currentSliceForPlane + 1} · WW {Math.round(ww)} / WL {Math.round(wl)})
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={kosNote}
                    onChange={(e) => setKosNote(e.target.value)}
                    placeholder="Nota clínica opcional (ej. Nódulo lóbulo superior derecho)"
                    className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded border border-[#D2CCBE] bg-[#FBFAF6] text-[13px]"
                  />
                  <button
                    type="button"
                    disabled={!hasStudy}
                    onClick={() => {
                      onToggleKeyImage(activePlane, currentSliceForPlane, kosNote.trim());
                      setKosNote('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F] text-[#FBFAF6] text-[12.5px] font-medium hover:bg-[#2E4F80] disabled:opacity-40"
                  >
                    <Star className="w-3.5 h-3.5" />
                    Añadir / alternar
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={kosTitle}
                  onChange={(e) => setKosTitle(e.target.value)}
                  className="px-2.5 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] text-[12.5px] w-72"
                  placeholder="Título del documento KOS"
                />
                <button
                  type="button"
                  disabled={!hasStudy || keyImages.length === 0}
                  onClick={handleExportKos}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#24406F] bg-[#24406F]/10 text-[#24406F] text-[12.5px] font-semibold hover:bg-[#24406F]/20 disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar DICOM KOS (.dcm)
                </button>
              </div>

              {keyImages.length === 0 ? (
                <div className="p-6 text-center rounded-lg border border-dashed border-[#D2CCBE] text-[13px] text-[#6A6E78]">
                  Aún no hay imágenes clave. Pulsa la estrella en la cabecera de cualquier plano 2D o añade el corte actual arriba.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {keyImages.map((ki) => (
                    <div
                      key={ki.id}
                      className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6]"
                    >
                      <button
                        type="button"
                        onClick={() => onJumpKeyImage(ki)}
                        className="px-2 py-0.5 rounded bg-[#24406F]/12 text-[#24406F] font-mono text-[11.5px] font-semibold hover:bg-[#24406F]/25"
                      >
                        {ki.view.slice(0, 2).toUpperCase()} #{ki.slice + 1}
                      </button>
                      <span className="font-mono text-[11px] text-[#6A6E78]">
                        WW {Math.round(ki.ww)} / WL {Math.round(ki.wl)}
                      </span>
                      <input
                        type="text"
                        value={ki.note}
                        onChange={(e) => onUpdateKeyImageNote(ki.id, e.target.value)}
                        placeholder="Añadir nota…"
                        className="flex-1 min-w-[160px] px-2 py-0.5 rounded border border-[#DEDAD0] bg-[#F6F3EC] text-[12.5px]"
                      />
                      <button
                        type="button"
                        onClick={() => onDeleteKeyImage(ki.id)}
                        className="p-1 text-[#6A6E78] hover:text-rose-700"
                        title="Eliminar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'companions' && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-semibold">
                    Importar objetos DICOM acompañantes (.dcm)
                  </div>
                  <div className="text-[12px] text-[#6A6E78]">
                    Detecta automáticamente DICOM SEG (máscaras binarias/fraccionales), SR (informes estructurados), RTSTRUCT (contornos), GSPS (ventana y gráficos) y KOS.
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F] text-[#FBFAF6] text-[12.5px] font-medium cursor-pointer hover:bg-[#2E4F80]">
                  <Upload className="w-3.5 h-3.5" />
                  Seleccionar .dcm
                  <input
                    type="file"
                    multiple
                    accept=".dcm,application/dicom,*/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleCompanionFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {/* RTSTRUCT ROIs */}
              <div className="space-y-2">
                <h3 className="text-[13px] font-bold text-[#24406F]">
                  Contornos RTSTRUCT cargados ({importedRtRois.length})
                </h3>
                {importedRtRois.length === 0 ? (
                  <p className="text-[12px] text-[#6A6E78]">
                    Sin estructuras RTSTRUCT cargadas en este estudio.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {importedRtRois.map((roi) => (
                      <div
                        key={roi.id}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6]"
                      >
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-black/20"
                          style={{ backgroundColor: roi.color }}
                        />
                        <span className="font-medium text-[12.5px]">{roi.name}</span>
                        <span className="font-mono text-[11px] text-[#6A6E78] ml-auto">
                          {roi.contours.length} contornos
                        </span>
                        <button
                          type="button"
                          onClick={() => onToggleRtRoiVisible(roi.id)}
                          className="p-1 rounded border border-[#DEDAD0] text-[#3A3D45] hover:bg-[#EFECE3]"
                          title={roi.visible ? 'Ocultar en 2D' : 'Mostrar en 2D'}
                        >
                          {roi.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onRasterizeRtRoi(roi);
                            setStatusMsg(`ROI "${roi.name}" convertida a máscara 3D editable.`);
                          }}
                          className="px-2 py-0.5 rounded bg-[#24406F]/12 text-[#24406F] text-[11.5px] font-semibold hover:bg-[#24406F]/25"
                        >
                          Convertir a máscara 3D
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SR Documents */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-[13px] font-bold text-[#24406F] inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    Informes DICOM SR ({importedSrDocs.length})
                  </h3>
                  {importedSrDocs.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearSrDocs}
                      className="text-[11.5px] text-[#6A6E78] hover:text-rose-700 underline"
                    >
                      Limpiar SR
                    </button>
                  )}
                </div>
                {importedSrDocs.length === 0 ? (
                  <p className="text-[12px] text-[#6A6E78]">
                    Sin documentos DICOM SR cargados.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {importedSrDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="p-3 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-[#DEDAD0]">
                          <span className="font-semibold text-[13px]">{doc.title}</span>
                          <span className="font-mono text-[11px] text-[#6A6E78]">
                            {anonymize ? 'ANONIMO' : doc.patientName} · {doc.studyDate}
                            {doc.completionFlag ? ` · ${doc.completionFlag}` : ''}
                            {doc.verificationFlag ? ` · ${doc.verificationFlag}` : ''}
                          </span>
                        </div>
                        <div className="max-h-56 overflow-y-auto pr-1">
                          {doc.nodes.length === 0 ? (
                            <div className="text-[12px] text-[#6A6E78]">Sin nodos de contenido.</div>
                          ) : (
                            doc.nodes.map((n, i) => <SrTreeNodeView key={i} node={n} />)
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'cine4d' && (
            <div className="space-y-3">
              {multiphaseSeries.length < 2 ? (
                <div className="p-6 text-center rounded-lg border border-dashed border-[#D2CCBE] text-[13px] text-[#6A6E78]">
                  Carga un estudio con al menos 2 series (p. ej. sin contraste, arterial, venosa, tardía o fases cardíacas) para reproducir cine 4D sincronizado en el mismo corte anatómico.
                </div>
              ) : (
                <>
                  <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={selectedPhaseUids.length < 2}
                      onClick={() => setPlaying4D((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F] text-[#FBFAF6] text-[12.5px] font-medium hover:bg-[#2E4F80] disabled:opacity-40"
                    >
                      {playing4D ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {playing4D ? 'Pausar 4D' : 'Reproducir 4D'}
                    </button>
                    <label className="inline-flex items-center gap-2 text-[12.5px] text-[#3A3D45]">
                      <span>Velocidad:</span>
                      <input
                        type="range"
                        min={0.5}
                        max={8}
                        step={0.5}
                        value={fps4D}
                        onChange={(e) => setFps4D(Number(e.target.value))}
                        className="w-28"
                      />
                      <span className="font-mono text-[12px] w-14">{fps4D.toFixed(1)} fps</span>
                    </label>
                    <span className="font-mono text-[12px] text-[#6A6E78] ml-auto">
                      Fase {Math.min(phaseIdx + 1, selectedPhaseUids.length)}/{selectedPhaseUids.length} · Z normalizado mantenido
                    </span>
                  </div>

                  {selectedPhaseUids.length >= 2 && (
                    <div className="px-1">
                      <input
                        type="range"
                        min={0}
                        max={selectedPhaseUids.length - 1}
                        value={Math.min(phaseIdx, selectedPhaseUids.length - 1)}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          setPhaseIdx(idx);
                          const normZ = volume.nz > 1 ? pos.z / (volume.nz - 1) : 0;
                          onSelectSeriesSync(selectedPhaseUids[idx], normZ);
                        }}
                        className="w-full"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    {multiphaseSeries.map((ser, i) => {
                      const checked = selectedPhaseUids.includes(ser.seriesUid);
                      const isCur = ser.seriesUid === activeSeriesUid;
                      return (
                        <label
                          key={ser.seriesUid}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border cursor-pointer text-[12.5px] ${
                            isCur
                              ? 'border-[#24406F] bg-[#24406F]/8'
                              : 'border-[#DEDAD0] bg-[#FBFAF6]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedPhaseUids((prev) =>
                                e.target.checked
                                  ? [...prev, ser.seriesUid]
                                  : prev.filter((id) => id !== ser.seriesUid)
                              );
                            }}
                          />
                          <span className="font-mono text-[11px] text-[#6A6E78]">#{i + 1}</span>
                          <span className="font-medium flex-1 truncate">{ser.seriesDesc}</span>
                          <span className="font-mono text-[11px] text-[#6A6E78]">
                            {ser.modality} · {ser.volume.nz} cortes
                            {ser.acquisitionTime ? ` · ${ser.acquisitionTime.slice(0, 6)}` : ''}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'petsuv' && (
            <div className="space-y-4">
              {volume.meta.modality !== 'PT' && (
                <div className="px-3 py-2 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-[12px]">
                  La serie activa tiene modalidad <span className="font-mono font-bold">{volume.meta.modality || 'N/A'}</span>. El cálculo SUVbw está diseñado para estudios PET (<span className="font-mono">PT</span>) en Bq/mL.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0]">
                <label className="text-[12px] space-y-1">
                  <span className="font-semibold text-[#3A3D45]">Peso paciente (kg)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    value={petSuvParams.patientWeightKg ?? ''}
                    onChange={(e) => {
                      const v = Number.parseFloat(e.target.value);
                      onPetSuvParamsChange({
                        ...petSuvParams,
                        patientWeightKg: Number.isFinite(v) && v > 0 ? v : null,
                        isEstimated: true
                      });
                    }}
                    placeholder="Ej. 70"
                    className="w-full px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] font-mono text-[13px]"
                  />
                </label>
                <label className="text-[12px] space-y-1">
                  <span className="font-semibold text-[#3A3D45]">Dosis inyectada (MBq)</span>
                  <input
                    type="number"
                    step="1"
                    min="0.1"
                    value={
                      petSuvParams.injectedDoseBq !== null
                        ? Math.round((petSuvParams.injectedDoseBq / 1e6) * 100) / 100
                        : ''
                    }
                    onChange={(e) => {
                      const v = Number.parseFloat(e.target.value);
                      onPetSuvParamsChange({
                        ...petSuvParams,
                        injectedDoseBq: Number.isFinite(v) && v > 0 ? v * 1e6 : null,
                        isEstimated: true
                      });
                    }}
                    placeholder="Ej. 370 (FDG)"
                    className="w-full px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] font-mono text-[13px]"
                  />
                </label>
                <label className="text-[12px] space-y-1">
                  <span className="font-semibold text-[#3A3D45]">Semivida (s)</span>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={petSuvParams.halfLifeSec ?? ''}
                    onChange={(e) => {
                      const v = Number.parseFloat(e.target.value);
                      onPetSuvParamsChange({
                        ...petSuvParams,
                        halfLifeSec: Number.isFinite(v) && v > 0 ? v : null,
                        isEstimated: true
                      });
                    }}
                    placeholder="18F = 6586.2 s"
                    className="w-full px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] font-mono text-[13px]"
                  />
                </label>
              </div>

              <div className="p-3 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12.5px]">
                  <span className="font-semibold">Vóxel actual ({pos.x}, {pos.y}, {pos.z}):</span>{' '}
                  <span className="font-mono">{currentVoxelVal.toFixed(1)} {petSuvParams.units}</span>
                </div>
                <div className="font-mono text-[14px] font-bold text-[#24406F]">
                  {cursorSuv
                    ? `SUVbw = ${cursorSuv.suvBw.toFixed(3)} g/mL (${cursorSuv.elapsedMin} min dec.)`
                    : 'Introduce peso y dosis para calcular SUVbw'}
                </div>
              </div>

              {petSuvParams.isEstimated && cursorSuv && (
                <p className="text-[11.5px] text-amber-800">
                  Aviso: algún parámetro fue introducido o ajustado manualmente (valor estimado, verificar etiquetas DICOM 0010,1030 / 0018,1074 / 0018,1075).
                </p>
              )}

              <div className="space-y-1.5">
                <h3 className="text-[13px] font-bold text-[#24406F]">
                  SUVbw en ROIs activas ({rois.length})
                </h3>
                {rois.length === 0 ? (
                  <p className="text-[12px] text-[#6A6E78]">
                    Dibuja una ROI en 2D para ver SUVmean y SUVmax automáticamente.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-[#DEDAD0] rounded-lg">
                    <table className="w-full text-[12px] text-left">
                      <thead className="bg-[#F1F0EA] text-[#3A3D45]">
                        <tr>
                          <th className="px-2.5 py-1.5">ROI</th>
                          <th className="px-2.5 py-1.5">Plano / Corte</th>
                          <th className="px-2.5 py-1.5 font-mono">Media</th>
                          <th className="px-2.5 py-1.5 font-mono">Máx</th>
                          <th className="px-2.5 py-1.5 font-mono">SUVmean</th>
                          <th className="px-2.5 py-1.5 font-mono">SUVmax</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rois.map((r, idx) => {
                          const sm = computePetSuvBw(r.mean, petSuvParams);
                          const sx = computePetSuvBw(r.max, petSuvParams);
                          return (
                            <tr key={r.id} className="border-t border-[#DEDAD0]">
                              <td className="px-2.5 py-1.5 font-medium">{r.label || `ROI ${idx + 1}`}</td>
                              <td className="px-2.5 py-1.5 font-mono">{r.view.slice(0, 2).toUpperCase()} #{r.slice + 1}</td>
                              <td className="px-2.5 py-1.5 font-mono">{r.mean.toFixed(1)}</td>
                              <td className="px-2.5 py-1.5 font-mono">{r.max.toFixed(1)}</td>
                              <td className="px-2.5 py-1.5 font-mono font-semibold text-[#24406F]">
                                {sm ? sm.suvBw.toFixed(3) : '—'}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono font-semibold text-[#24406F]">
                                {sx ? sx.suvBw.toFixed(3) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'zip' && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] space-y-2.5 text-[13px]">
                <div className="font-semibold">
                  Exportar paquete DICOM estándar (.zip + índice DICOMDIR real)
                </div>
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={zipScope === 'all'}
                      onChange={() => setZipScope('all')}
                    />
                    Todas las series del estudio ({loadedSeries.length})
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={zipScope === 'active'}
                      onChange={() => setZipScope('active')}
                    />
                    Solo serie activa ({volume.nz} cortes)
                  </label>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={zipAnon}
                    onChange={(e) => setZipAnon(e.target.checked)}
                  />
                  Anonimizar metadatos y UIDs (perfil activo: <span className="font-mono font-semibold">{anonymizationProfile}</span>)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={zipApplyShutters}
                    onChange={(e) => setZipApplyShutters(e.target.checked)}
                  />
                  Grabar shutters en los píxeles exportados (oculta texto quemado PHI · {shutterBoxes.length} rectángulo(s))
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={zipIncludeXml}
                    onChange={(e) => setZipIncludeXml(e.target.checked)}
                  />
                  Incluir archivo <span className="font-mono">ANNOTATIONS.xml</span> con mediciones y ROIs
                </label>
              </div>

              {shutterBoxes.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[12px] font-semibold text-[#3A3D45]">
                    Shutters activos (herramienta “Ocultar PHI” en barra 2D):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {shutterBoxes.map((sb) => (
                      <span
                        key={sb.id}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-rose-300 bg-rose-50 text-rose-900 font-mono text-[11px]"
                      >
                        {sb.view.slice(0, 2).toUpperCase()} {sb.applyAllSlices ? 'todos' : `#${sb.slice + 1}`}
                        <button
                          type="button"
                          onClick={() => onDeleteShutter(sb.id)}
                          className="hover:text-rose-600"
                          title="Eliminar shutter"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {zipBusy && (
                <div className="space-y-1.5">
                  <div className="h-2.5 w-full rounded bg-[#E4E0D5] overflow-hidden">
                    <div
                      className="h-full bg-[#24406F] transition-all"
                      style={{ width: `${zipPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-[#6A6E78]">
                    <span>{zipLabel}</span>
                    <span className="font-mono">{zipPct}%</span>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasStudy || zipBusy}
                  onClick={() => void handleExportZip()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#24406F] text-[#FBFAF6] text-[13px] font-semibold hover:bg-[#2E4F80] disabled:opacity-40"
                >
                  <Archive className="w-4 h-4" />
                  {zipBusy ? 'Generando paquete…' : 'Generar y descargar .zip + DICOMDIR'}
                </button>
                {zipBusy && (
                  <button
                    type="button"
                    onClick={() => zipAbortRef.current?.abort()}
                    className="px-3 py-2 rounded-lg border border-[#DEDAD0] text-[12.5px] text-rose-700 hover:bg-rose-50"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'dicomizer' && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] space-y-3">
                <div className="text-[13px] font-semibold">
                  Dicomizer básico (PNG/JPEG → DICOM SC · PDF → Encapsulated PDF DICOM)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[12px]">
                  <label className="space-y-1">
                    <span className="font-medium text-[#3A3D45]">Paciente</span>
                    <input
                      type="text"
                      value={dicPatient}
                      onChange={(e) => setDicPatient(e.target.value)}
                      className="w-full px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#3A3D45]">ID Paciente</span>
                    <input
                      type="text"
                      value={dicPatientId}
                      onChange={(e) => setDicPatientId(e.target.value)}
                      className="w-full px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#3A3D45]">Descripción del estudio</span>
                    <input
                      type="text"
                      value={dicStudyDesc}
                      onChange={(e) => setDicStudyDesc(e.target.value)}
                      className="w-full px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-[#3A3D45]">Título / Serie</span>
                    <input
                      type="text"
                      value={dicDocTitle}
                      onChange={(e) => setDicDocTitle(e.target.value)}
                      className="w-full px-2 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6]"
                    />
                  </label>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F] text-[#FBFAF6] text-[12.5px] font-medium cursor-pointer hover:bg-[#2E4F80]">
                  <FilePlus2 className="w-3.5 h-3.5" />
                  Elegir imagen (PNG/JPEG) o PDF…
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf,.png,.jpg,.jpeg,.pdf"
                    className="hidden"
                    onChange={(e) => {
                      void handleDicomizeFile(e.target.files?.[0] ?? null);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              <div className="p-3 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] space-y-2.5">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                  <FileCode2 className="w-4 h-4 text-[#24406F]" />
                  Anotaciones XML (intercambio seguro, estilo Weasis)
                </div>
                <p className="text-[12px] text-[#6A6E78]">
                  Exporta e importa longitudes, ángulos, Cobb, RECIST, ROIs, sondas HU, etiquetas y shutters en XML limpio (rechaza automáticamente declaraciones DOCTYPE/ENTITY).
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!hasStudy}
                    onClick={handleExportXml}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#24406F] bg-[#24406F]/10 text-[#24406F] text-[12.5px] font-semibold hover:bg-[#24406F]/20 disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Exportar XML
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#DEDAD0] bg-[#F6F3EC] text-[#191C24] text-[12.5px] font-medium cursor-pointer hover:border-[#24406F]/50">
                    <Upload className="w-3.5 h-3.5" />
                    Importar XML…
                    <input
                      type="file"
                      accept=".xml,application/xml,text/xml"
                      className="hidden"
                      onChange={(e) => {
                        void handleImportXml(e.target.files?.[0] ?? null);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
