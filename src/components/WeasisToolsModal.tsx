import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus2,
  FileText,
  Film,
  Image as ImageIcon,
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
  /* 4D Multiphase (lifted to App so playback continues after closing modal) */
  cine4DPlaying: boolean;
  cine4DFps: number;
  cine4DPhaseUids: string[];
  cine4DPhaseIdx: number;
  onCine4DPlayingChange: (next: boolean) => void;
  onCine4DFpsChange: (next: number) => void;
  onCine4DPhaseUidsChange: (next: string[]) => void;
  onCine4DPhaseIdxChange: (next: number) => void;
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
  onOpenDicomFiles?: (files: File[]) => void;
  onAttachKeyImagesToReport?: () => void;
  onOpenExportModal?: () => void;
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

function flattenSrNodesText(nodes: ImportedSrNode[], depth = 0): string[] {
  const lines: string[] = [];
  const indent = '  '.repeat(depth);
  for (const n of nodes) {
    const val = n.value ? `: ${n.value}${n.unit ? ` ${n.unit}` : ''}` : '';
    lines.push(`${indent}- ${n.conceptName || n.valueType}${val}`);
    if (n.children.length > 0) {
      lines.push(...flattenSrNodesText(n.children, depth + 1));
    }
  }
  return lines;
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
  cine4DPlaying,
  cine4DFps,
  cine4DPhaseUids,
  cine4DPhaseIdx,
  onCine4DPlayingChange,
  onCine4DFpsChange,
  onCine4DPhaseUidsChange,
  onCine4DPhaseIdxChange,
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
  onOpenDicomFiles,
  onAttachKeyImagesToReport,
  onOpenExportModal,
  onAudit
}) => {
  const [tab, setTab] = useState<WeasisModalTab>(initialTab);
  const [quantSubTab, setQuantSubTab] = useState<'cine4d' | 'petsuv'>('cine4d');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSrId, setCopiedSrId] = useState<string | null>(null);

  // KOS state
  const [kosNote, setKosNote] = useState('');
  const [kosTitle, setKosTitle] = useState('Selección de imágenes clave');

  // 4D Multiphase list (detected series)
  const multiphaseSeries = useMemo(() => detectMultiphaseSeries(loadedSeries), [loadedSeries]);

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
  const [dicAutoOpen, setDicAutoOpen] = useState(true);
  const [lastDicomized, setLastDicomized] = useState<{
    fileName: string;
    dcmBlob: Blob;
    pdfUrl?: string;
    kind: 'image' | 'pdf';
    summary: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (lastDicomized?.pdfUrl) URL.revokeObjectURL(lastDicomized.pdfUrl);
    };
  }, [lastDicomized]);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      if (initialTab === 'petsuv' || (initialTab === 'cine4d' && volume.meta.modality === 'PT')) {
        setQuantSubTab('petsuv');
      } else if (initialTab === 'cine4d') {
        setQuantSubTab('cine4d');
      } else if (volume.meta.modality === 'PT' && multiphaseSeries.length < 2) {
        setQuantSubTab('petsuv');
      }
      setStatusMsg(null);
      setErrorMsg(null);
      setZipAnon(anonymize);
      setDicPatient(hasStudy && !anonymize ? volume.meta.patient : 'ANONIMO');
      setDicPatientId(hasStudy && !anonymize ? volume.meta.patientId : 'ANON-001');
      if (multiphaseSeries.length >= 2 && cine4DPhaseUids.length < 2) {
        onCine4DPhaseUidsChange(multiphaseSeries.map((s) => s.seriesUid));
      }
    }
  }, [
    open,
    initialTab,
    anonymize,
    hasStudy,
    volume.meta.patient,
    volume.meta.patientId,
    volume.meta.modality,
    multiphaseSeries,
    cine4DPhaseUids.length,
    onCine4DPhaseUidsChange
  ]);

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
    const summary: string[] = [];
    const errors: string[] = [];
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
          errors.push(`${file.name}: no reconocido (${res.modality || res.sopClassUid || 'sin SOP'})`);
          continue;
        }
        if (!hasStudy && res.kind !== 'SR') {
          errors.push(
            `${file.name} (${res.kind}): carga primero un estudio DICOM base (CT/MR/PET) para superponerlo.`
          );
          continue;
        }
        if (res.kind === 'SEG') segOffset += res.data.segments.length;
        onCompanionImported(res, file.name);
        if (res.kind === 'SEG') {
          summary.push(
            `${file.name}: SEG (${res.data.segments.length} seg., ${res.data.totalVoxels.toLocaleString()} vóx.)`
          );
        }
        if (res.kind === 'SR') summary.push(`${file.name}: SR (${res.data.title})`);
        if (res.kind === 'RTSTRUCT') summary.push(`${file.name}: RTSTRUCT (${res.data.length} ROIs)`);
        if (res.kind === 'GSPS') {
          summary.push(
            `${file.name}: GSPS (${res.data.contentLabel}, ${res.data.lengths.length} med., ${res.data.texts.length} txt.)`
          );
        }
        if (res.kind === 'KOS') summary.push(`${file.name}: KOS (${res.data.length} imágenes clave)`);
      } catch (err) {
        errors.push(`${file.name}: error (${err instanceof Error ? err.message : 'parseo'})`);
      }
    }
    if (summary.length > 0) setStatusMsg(summary.join(' · '));
    if (errors.length > 0) setErrorMsg(errors.join(' · '));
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
        const copyDcm = new Uint8Array(out.bytes.byteLength);
        copyDcm.set(out.bytes);
        const dcmBlob = new Blob([copyDcm.buffer], { type: 'application/dicom' });
        const copyPdf = new Uint8Array(pdfBytes.byteLength);
        copyPdf.set(pdfBytes);
        const pdfUrl = URL.createObjectURL(new Blob([copyPdf.buffer], { type: 'application/pdf' }));
        const outName = `${file.name.replace(/\.pdf$/i, '')}_encapsulated.dcm`;
        setLastDicomized({
          fileName: outName,
          dcmBlob,
          pdfUrl,
          kind: 'pdf',
          summary: `${file.name} encapsulado en DICOM (${(out.bytes.byteLength / 1024).toFixed(1)} KB)`
        });
        if (!dicAutoOpen) {
          triggerDownload(dcmBlob, outName);
        }
        setStatusMsg(
          `PDF encapsulado en DICOM válido (${(out.bytes.byteLength / 1024).toFixed(1)} KB). Previsualízalo abajo o descárgalo.`
        );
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
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const dcmBlob = new Blob([copy.buffer], { type: 'application/dicom' });
        const outName = `${file.name.replace(/\.[^.]+$/, '')}_SC.dcm`;
        setLastDicomized({
          fileName: outName,
          dcmBlob,
          kind: 'image',
          summary: `Imagen ${imgData.width}×${imgData.height} convertida a DICOM Secondary Capture`
        });
        onAudit?.('DICOMIZE_IMAGE', `${file.name} (${imgData.width}x${imgData.height})`);

        if (dicAutoOpen && onOpenDicomFiles) {
          const dcmFile = new File([copy.buffer], outName, { type: 'application/dicom' });
          onOpenDicomFiles([dcmFile]);
          onClose();
          return;
        }
        triggerDownload(dcmBlob, outName);
        setStatusMsg(`Imagen ${imgData.width}×${imgData.height} convertida y descargada (${outName}).`);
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

  const handleCopySrText = async (doc: ImportedSrDocument) => {
    const lines = [
      `${doc.title} (${anonymize ? 'ANONIMO' : doc.patientName})`,
      ...flattenSrNodesText(doc.nodes)
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopiedSrId(doc.id);
      setStatusMsg('Contenido del informe SR copiado al portapapeles.');
      window.setTimeout(() => setCopiedSrId((cur) => (cur === doc.id ? null : cur)), 2000);
    } catch {
      setErrorMsg('No se pudo acceder al portapapeles.');
    }
  };

  const isQuantTab = tab === 'cine4d' || tab === 'petsuv';
  const navTabs: Array<{
    id: WeasisModalTab;
    active: boolean;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'kos',
      active: tab === 'kos',
      label: 'Imágenes clave',
      icon: <Star className="w-3.5 h-3.5" />,
      badge: keyImages.length || undefined
    },
    {
      id: 'dicomizer',
      active: tab === 'dicomizer',
      label: 'Dicomizer / XML',
      icon: <FilePlus2 className="w-3.5 h-3.5" />
    },
    {
      id: 'companions',
      active: tab === 'companions',
      label: 'SEG · SR · RT · GSPS',
      icon: <Layers className="w-3.5 h-3.5" />,
      badge: importedSrDocs.length + importedRtRois.length || undefined
    },
    {
      id: 'zip',
      active: tab === 'zip',
      label: 'ZIP + DICOMDIR',
      icon: <Archive className="w-3.5 h-3.5" />
    },
    {
      id: 'cine4d',
      active: isQuantTab,
      label: 'Cine 4D y PET SUV',
      icon: volume.meta.modality === 'PT' ? <Activity className="w-3.5 h-3.5" /> : <Film className="w-3.5 h-3.5" />,
      badge: multiphaseSeries.length >= 2 ? multiphaseSeries.length : undefined
    }
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-[#C8C2B4] bg-[#FBFAF6] text-[#191C24] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#F6F3EC] border-b border-[#DEDAD0]">
          <div>
            <h2 className="text-[15px] font-bold text-[#191C24]">
              Utilidades DICOM Avanzadas
            </h2>
            <p className="text-[12px] text-[#6A6E78]">
              Marcadores para informe PDF, conversión a DICOM, objetos SEG/SR/RT/GSPS, paquete DICOMDIR y cuantificación · Códecs J2K/JLS:{' '}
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

        {/* 5 Crisp Tabs */}
        <div className="flex items-center gap-1 px-3 py-2 bg-[#F1F0EA] border-b border-[#DEDAD0] overflow-x-auto">
          {navTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setStatusMsg(null);
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12.5px] font-medium whitespace-nowrap border transition-colors ${
                t.active
                  ? 'bg-[#24406F] text-[#FBFAF6] border-[#24406F]'
                  : 'bg-[#FBFAF6] text-[#3A3D45] border-[#DEDAD0] hover:border-[#24406F]/50'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.badge !== undefined && (
                <span
                  className={`px-1 rounded text-[10px] font-mono font-bold ${
                    t.active ? 'bg-white/20 text-white' : 'bg-[#EFECE3] text-[#24406F]'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Feedback banners */}
        {!hasStudy && tab !== 'dicomizer' && tab !== 'companions' && (
          <div className="px-4 pt-3">
            <div className="px-3 py-2 rounded-md bg-[#EEF2F7] border border-[#24406F]/25 text-[#24406F] text-[12px]">
              Carga primero un estudio DICOM (CT/MR/PET) para usar esta pestaña, o usa{' '}
              <button
                type="button"
                onClick={() => setTab('dicomizer')}
                className="font-semibold underline"
              >
                Dicomizer / XML
              </button>{' '}
              para abrir imágenes PNG/JPEG o PDF directamente.
            </div>
          </div>
        )}
        {(statusMsg || errorMsg) && (
          <div className="px-4 pt-3 space-y-1.5">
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
          {/* TAB 1: KEY IMAGES (KOS) */}
          {tab === 'kos' && (
            <div className="space-y-3">
              <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[13px] font-semibold text-[#191C24]">
                    Marcar corte actual ({activePlane.toUpperCase()} #{currentSliceForPlane + 1} · WW {Math.round(ww)} / WL {Math.round(wl)})
                  </div>
                  {keyImages.length > 0 && onAttachKeyImagesToReport && (
                    <button
                      type="button"
                      onClick={onAttachKeyImagesToReport}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-700 text-white text-[12px] font-semibold hover:bg-emerald-800"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Enviar {keyImages.length} al Informe PDF
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={kosNote}
                    onChange={(e) => setKosNote(e.target.value)}
                    placeholder="Hallazgo o nota clínica (ej. Nódulo LSD 8 mm)"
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
                    Añadir imagen clave
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={kosTitle}
                  onChange={(e) => setKosTitle(e.target.value)}
                  className="px-2.5 py-1 rounded border border-[#D2CCBE] bg-[#FBFAF6] text-[12.5px] w-72"
                  placeholder="Título de selección DICOM KOS"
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
                  Aún no hay imágenes clave. Pulsa la estrella ★ en la cabecera de cualquier vista 2D (o añade el corte arriba) para marcar cortes diagnósticos y llevarlos al informe PDF.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {keyImages.map((ki) => (
                    <div
                      key={ki.id}
                      className="flex gap-2.5 p-2 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] items-start"
                    >
                      <button
                        type="button"
                        onClick={() => onJumpKeyImage(ki)}
                        title="Clic para saltar a este corte con su WW/WL"
                        className="w-20 h-20 rounded bg-black border border-[#D2CCBE] overflow-hidden shrink-0 flex items-center justify-center hover:ring-2 hover:ring-[#24406F]"
                      >
                        {ki.thumbnailDataUrl ? (
                          <img
                            src={ki.thumbnailDataUrl}
                            alt={`${ki.view} #${ki.slice + 1}`}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ImageIcon className="w-6 h-6 text-neutral-500" />
                        )}
                      </button>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => onJumpKeyImage(ki)}
                            className="px-2 py-0.5 rounded bg-[#24406F]/12 text-[#24406F] font-mono text-[11px] font-semibold hover:bg-[#24406F]/25"
                          >
                            {ki.view.slice(0, 2).toUpperCase()} #{ki.slice + 1}
                          </button>
                          <span className="font-mono text-[10.5px] text-[#6A6E78]">
                            W {Math.round(ki.ww)} / L {Math.round(ki.wl)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDeleteKeyImage(ki.id)}
                            className="p-1 text-[#6A6E78] hover:text-rose-700"
                            title="Eliminar imagen clave"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={ki.note}
                          onChange={(e) => onUpdateKeyImageNote(ki.id, e.target.value)}
                          placeholder="Nota para el informe…"
                          className="w-full px-2 py-1 rounded border border-[#DEDAD0] bg-[#F6F3EC] text-[12px]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: DICOMIZER + XML */}
          {tab === 'dicomizer' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] space-y-3">
                <div>
                  <div className="text-[13px] font-semibold text-[#191C24]">
                    Convertir imagen (PNG/JPEG) o PDF a DICOM estándar
                  </div>
                  <p className="text-[11.5px] text-[#6A6E78]">
                    Empaqueta fotografías clínicas, ecografías externas o informes PDF como objetos DICOM compatibles con cualquier PACS.
                  </p>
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

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-[12px] text-[#3A3D45] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dicAutoOpen}
                      onChange={(e) => setDicAutoOpen(e.target.checked)}
                    />
                    Abrir automáticamente en el visor tras convertir (imágenes)
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F] text-[#FBFAF6] text-[12.5px] font-medium cursor-pointer hover:bg-[#2E4F80]">
                    <FilePlus2 className="w-3.5 h-3.5" />
                    Elegir PNG / JPEG o PDF…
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

                {lastDicomized && (
                  <div className="rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-[#191C24]">
                        {lastDicomized.summary}
                      </span>
                      <div className="flex items-center gap-2">
                        {lastDicomized.kind === 'image' && onOpenDicomFiles && (
                          <button
                            type="button"
                            onClick={async () => {
                              const buf = await lastDicomized.dcmBlob.arrayBuffer();
                              onOpenDicomFiles([
                                new File([buf], lastDicomized.fileName, { type: 'application/dicom' })
                              ]);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#24406F] text-[#24406F] text-[11.5px] font-semibold hover:bg-[#EEF2F7]"
                          >
                            <ExternalLink className="w-3 h-3" /> Abrir en visor
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => triggerDownload(lastDicomized.dcmBlob, lastDicomized.fileName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#24406F] text-white text-[11.5px] font-medium hover:bg-[#2E4F80]"
                        >
                          <Download className="w-3 h-3" /> Descargar .dcm
                        </button>
                      </div>
                    </div>
                    {lastDicomized.pdfUrl && (
                      <iframe
                        src={lastDicomized.pdfUrl}
                        title="Vista previa Encapsulated PDF"
                        className="w-full h-64 rounded border border-[#DEDAD0] bg-white"
                      />
                    )}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] space-y-2.5">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                  <FileCode2 className="w-4 h-4 text-[#24406F]" />
                  Anotaciones XML (intercambio entre estaciones)
                </div>
                <p className="text-[12px] text-[#6A6E78]">
                  Exporta e importa longitudes, ángulos, Cobb, RECIST, ROIs, sondas HU, etiquetas y rectángulos PHI en formato XML validado.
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

          {/* TAB 3: COMPANION DICOM OBJECTS */}
          {tab === 'companions' && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1 min-w-[240px]">
                  <div className="text-[13px] font-semibold">
                    Importar objetos DICOM acompañantes (.dcm)
                  </div>
                  <div className="text-[12px] text-[#6A6E78]">
                    Detecta DICOM SEG (máscaras), SR (informes estructurados), RTSTRUCT (contornos radioterapia), GSPS (ventana y mediciones) y KOS.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {hasStudy && onOpenExportModal && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenExportModal();
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#24406F]/50 bg-[#FBFAF6] text-[#24406F] text-[12px] font-medium hover:bg-[#24406F]/10"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Exportar SEG/SR/RT/GSPS…
                    </button>
                  )}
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
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-[#6A6E78]">
                              {anonymize ? 'ANONIMO' : doc.patientName} · {doc.studyDate}
                              {doc.completionFlag ? ` · ${doc.completionFlag}` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopySrText(doc)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#DEDAD0] bg-[#F6F3EC] text-[11px] text-[#24406F] hover:bg-[#EEF2F7]"
                            >
                              {copiedSrId === doc.id ? (
                                <Check className="w-3 h-3 text-emerald-700" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              Copiar texto
                            </button>
                          </div>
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

          {/* TAB 4: ZIP + DICOMDIR */}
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
                    Rectángulos PHI activos (herramienta «Especiales → Ocultar PHI»):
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

          {/* TAB 5: CINE 4D + PET SUV */}
          {isQuantTab && (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F1F0EA] border border-[#DEDAD0]">
                <button
                  type="button"
                  onClick={() => setQuantSubTab('cine4d')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-[12px] font-semibold transition-colors ${
                    quantSubTab === 'cine4d'
                      ? 'bg-[#24406F] text-white'
                      : 'text-[#3A3D45] hover:bg-[#E4E0D5]'
                  }`}
                >
                  <Film className="w-3.5 h-3.5" />
                  Cine 4D Multifase ({multiphaseSeries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQuantSubTab('petsuv')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-[12px] font-semibold transition-colors ${
                    quantSubTab === 'petsuv'
                      ? 'bg-[#24406F] text-white'
                      : 'text-[#3A3D45] hover:bg-[#E4E0D5]'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  PET SUVbw
                </button>
              </div>

              {quantSubTab === 'cine4d' ? (
                <div className="space-y-3">
                  {multiphaseSeries.length < 2 ? (
                    <div className="p-6 text-center rounded-lg border border-dashed border-[#D2CCBE] text-[13px] text-[#6A6E78]">
                      Este estudio tiene actualmente {multiphaseSeries.length} serie. Cuando cargues un estudio multifase (p. ej. basal + arterial + venosa + tardía o fases cardíacas), aquí podrás reproducir las fases sincronizadas al mismo nivel anatómico.
                    </div>
                  ) : (
                    <>
                      <div className="p-3 rounded-lg bg-[#F6F3EC] border border-[#DEDAD0] flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={cine4DPhaseUids.length < 2}
                          onClick={() => onCine4DPlayingChange(!cine4DPlaying)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F] text-[#FBFAF6] text-[12.5px] font-medium hover:bg-[#2E4F80] disabled:opacity-40"
                        >
                          {cine4DPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          {cine4DPlaying ? 'Pausar 4D' : 'Reproducir 4D'}
                        </button>
                        <label className="inline-flex items-center gap-2 text-[12.5px] text-[#3A3D45]">
                          <span>Velocidad:</span>
                          <input
                            type="range"
                            min={0.5}
                            max={8}
                            step={0.5}
                            value={cine4DFps}
                            onChange={(e) => onCine4DFpsChange(Number(e.target.value))}
                            className="w-28"
                          />
                          <span className="font-mono text-[12px] w-14">{cine4DFps.toFixed(1)} fps</span>
                        </label>
                        <span className="font-mono text-[12px] text-[#6A6E78] ml-auto">
                          Fase {Math.min(cine4DPhaseIdx + 1, cine4DPhaseUids.length)}/{cine4DPhaseUids.length}
                        </span>
                      </div>

                      {cine4DPhaseUids.length >= 2 && (
                        <div className="px-1">
                          <input
                            type="range"
                            min={0}
                            max={cine4DPhaseUids.length - 1}
                            value={Math.min(cine4DPhaseIdx, cine4DPhaseUids.length - 1)}
                            onChange={(e) => {
                              const idx = Number(e.target.value);
                              onCine4DPhaseIdxChange(idx);
                              const normZ = volume.nz > 1 ? pos.z / (volume.nz - 1) : 0;
                              onSelectSeriesSync(cine4DPhaseUids[idx], normZ);
                            }}
                            className="w-full"
                          />
                        </div>
                      )}

                      <div className="space-y-1">
                        {multiphaseSeries.map((ser, i) => {
                          const checked = cine4DPhaseUids.includes(ser.seriesUid);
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
                                  const next = e.target.checked
                                    ? [...cine4DPhaseUids, ser.seriesUid]
                                    : cine4DPhaseUids.filter((id) => id !== ser.seriesUid);
                                  onCine4DPhaseUidsChange(next);
                                  if (next.length < 2 && cine4DPlaying) {
                                    onCine4DPlayingChange(false);
                                  }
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
              ) : (
                <div className="space-y-4">
                  <div className="px-3 py-2 rounded-md bg-[#F6F3EC] border border-[#DEDAD0] text-[#3A3D45] text-[12px]">
                    Modalidad activa:{' '}
                    <span className="font-mono font-bold text-[#24406F]">{volume.meta.modality || 'N/A'}</span>
                    {volume.meta.modality !== 'PT' &&
                      ' · Los parámetros de radiotrazador aplican a estudios PET (PT en Bq/mL); puedes simular o ajustar valores manualmente abajo.'}
                  </div>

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
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
