import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  MapPin,
  Plus,
  Stethoscope,
  Trash2,
  X
} from 'lucide-react';
import type {
  HydronephrosisGrade,
  Laterality,
  LengthMeasurement,
  LithiasisEntry,
  LoadedSeries,
  RenalMassEntry,
  RoiMeasurement,
  SegmentItem,
  StoneLocation,
  UrologyCaseData,
  VolumeData
} from '../types/dicom';
import {
  computeEllipsoidVolumeMl,
  computeUreterPathLengthMm
} from '../utils/storagePersistence';

export type UrologyTab = 'stones' | 'masses' | 'uroct' | 'pelvis';

interface UrologyModalProps {
  open: boolean;
  volume: VolumeData;
  pos: { x: number; y: number; z: number };
  seriesList: LoadedSeries[];
  activeSeriesUid: string;
  lengths: LengthMeasurement[];
  rois: RoiMeasurement[];
  segments: SegmentItem[];
  data: UrologyCaseData;
  onChange: (next: UrologyCaseData) => void;
  onSelectSeries: (uid: string) => void;
  onJumpToVoxel: (voxel: { x: number; y: number; z: number }) => void;
  onClose: () => void;
}

const STONE_LOCATIONS: StoneLocation[] = [
  'Cáliz superior',
  'Cáliz medio',
  'Cáliz inferior',
  'Pelvis renal',
  'Unión pieloureteral (UPU)',
  'Uréter proximal',
  'Uréter medio',
  'Uréter distal',
  'Unión ureterovesical (UUV)',
  'Vejiga'
];

const HYDRO_GRADES: HydronephrosisGrade[] = [
  'Ausente',
  'Grado I (leve)',
  'Grado II (moderada)',
  'Grado III',
  'Grado IV (severa)'
];

const LATERALITIES: Laterality[] = ['Derecho', 'Izquierdo', 'Bilateral', 'Línea media'];

export const UrologyModal: React.FC<UrologyModalProps> = ({
  open,
  volume,
  pos,
  seriesList,
  activeSeriesUid,
  lengths,
  rois,
  segments,
  data,
  onChange,
  onSelectSeries,
  onJumpToVoxel,
  onClose
}) => {
  const [tab, setTab] = useState<UrologyTab>('stones');

  // Stone form
  const [stLat, setStLat] = useState<Laterality>('Derecho');
  const [stLoc, setStLoc] = useState<StoneLocation>('Cáliz inferior');
  const [stX, setStX] = useState('');
  const [stY, setStY] = useState('');
  const [stZ, setStZ] = useState('');
  const [stMeanHU, setStMeanHU] = useState('');
  const [stMaxHU, setStMaxHU] = useState('');
  const [stSsd, setStSsd] = useState('');
  const [stPrior, setStPrior] = useState('');
  const [stHydro, setStHydro] = useState<HydronephrosisGrade>('Ausente');
  const [stSegId, setStSegId] = useState('');
  const [stNotes, setStNotes] = useState('');

  // Renal mass form
  const [rmLat, setRmLat] = useState<Laterality>('Derecho');
  const [rmX, setRmX] = useState('');
  const [rmY, setRmY] = useState('');
  const [rmZ, setRmZ] = useState('');
  const [rmExo, setRmExo] = useState<RenalMassEntry['exophyticProp']>('≥50% exofítica');
  const [rmNear, setRmNear] = useState('>7 mm');
  const [rmAp, setRmAp] = useState<RenalMassEntry['anteriorPosterior']>('Anterior');
  const [rmPolar, setRmPolar] = useState<RenalMassEntry['polarLocation']>('Interpolar');
  const [rmSinus, setRmSinus] = useState('');
  const [rmColl, setRmColl] = useState('');
  const [rmSegId, setRmSegId] = useState('');
  const [rmPrior, setRmPrior] = useState('');
  const [rmNotes, setRmNotes] = useState('');

  // Ureter waypoint side
  const [ureterSide, setUreterSide] = useState<'Derecho' | 'Izquierdo'>('Derecho');
  const [ureterLabel, setUreterLabel] = useState('');

  const sameStudySeries = useMemo(() => {
    const cur = seriesList.find((s) => s.seriesUid === activeSeriesUid);
    if (!cur) return seriesList;
    return seriesList.filter((s) => s.studyUid === cur.studyUid);
  }, [seriesList, activeSeriesUid]);

  if (!open) return null;

  const latestLen = lengths[lengths.length - 1];
  const latestRoi = rois[rois.length - 1];

  const handleAddStone = () => {
    const x = Math.max(0, Number(stX) || 0);
    const y = Math.max(0, Number(stY) || 0);
    const z = Math.max(0, Number(stZ) || 0);
    if (x <= 0 && y <= 0 && z <= 0) return;
    const linkedSeg = segments.find((s) => String(s.id) === stSegId);
    const entry: LithiasisEntry = {
      id: `${Date.now()}`,
      laterality: stLat,
      location: stLoc,
      axisXmm: x,
      axisYmm: y || x,
      axisZmm: z || x,
      maxDiameterMm: Math.max(x, y, z),
      meanHU: Number(stMeanHU) || (linkedSeg ? Math.round(linkedSeg.meanHU) : 0),
      maxHU: Number(stMaxHU) || (linkedSeg?.maxHU ? Math.round(linkedSeg.maxHU) : 0),
      manualEllipsoidMl: computeEllipsoidVolumeMl(x, y || x, z || x),
      segmentedVolumeMl: linkedSeg?.volumeMl,
      linkedSegmentName: linkedSeg?.name,
      ssdMm: stSsd.trim() ? Number(stSsd) : null,
      hydronephrosis: stHydro,
      priorMaxMm: stPrior.trim() ? Number(stPrior) : null,
      coordsVoxel: { ...pos },
      notes: stNotes.trim()
    };
    onChange({ ...data, stones: [...data.stones, entry] });
    setStX(''); setStY(''); setStZ(''); setStMeanHU(''); setStMaxHU(''); setStSsd(''); setStPrior(''); setStNotes('');
  };

  const handleAddMass = () => {
    const x = Math.max(0, Number(rmX) || 0);
    const y = Math.max(0, Number(rmY) || 0);
    const z = Math.max(0, Number(rmZ) || 0);
    if (x <= 0 && y <= 0 && z <= 0) return;
    const linkedSeg = segments.find((s) => String(s.id) === rmSegId);
    const entry: RenalMassEntry = {
      id: `${Date.now()}`,
      laterality: rmLat,
      axisXmm: x,
      axisYmm: y || x,
      axisZmm: z || x,
      ellipsoidVolMl: computeEllipsoidVolumeMl(x, y || x, z || x),
      segmentedVolMl: linkedSeg?.volumeMl,
      linkedSegmentName: linkedSeg?.name,
      exophyticProp: rmExo,
      nearnessSinusMm: rmNear,
      anteriorPosterior: rmAp,
      polarLocation: rmPolar,
      sinusRelation: rmSinus.trim(),
      collectingSystemRelation: rmColl.trim(),
      priorMaxMm: rmPrior.trim() ? Number(rmPrior) : null,
      notes: rmNotes.trim()
    };
    onChange({ ...data, masses: [...data.masses, entry] });
    setRmX(''); setRmY(''); setRmZ(''); setRmSinus(''); setRmColl(''); setRmPrior(''); setRmNotes('');
  };

  const updatePelvisAxis = (
    field:
      | 'prostateTransverseMm'
      | 'prostateApMm'
      | 'prostateCcMm'
      | 'bladderTransverseMm'
      | 'bladderApMm'
      | 'bladderCcMm',
    raw: string
  ) => {
    const val = raw.trim() === '' ? null : Number(raw);
    const nextPelvis = { ...data.pelvis, [field]: Number.isFinite(val as number) ? val : null };
    if (
      nextPelvis.prostateTransverseMm &&
      nextPelvis.prostateApMm &&
      nextPelvis.prostateCcMm
    ) {
      nextPelvis.prostateEllipsoidMl = computeEllipsoidVolumeMl(
        nextPelvis.prostateTransverseMm,
        nextPelvis.prostateApMm,
        nextPelvis.prostateCcMm
      );
    } else {
      nextPelvis.prostateEllipsoidMl = null;
    }
    if (
      nextPelvis.bladderTransverseMm &&
      nextPelvis.bladderApMm &&
      nextPelvis.bladderCcMm
    ) {
      nextPelvis.bladderEllipsoidMl = computeEllipsoidVolumeMl(
        nextPelvis.bladderTransverseMm,
        nextPelvis.bladderApMm,
        nextPelvis.bladderCcMm
      );
    } else {
      nextPelvis.bladderEllipsoidMl = null;
    }
    onChange({ ...data, pelvis: nextPelvis });
  };

  const addUreterPoint = () => {
    const countSide = data.ureterTrack.filter((p) => p.side === ureterSide).length;
    const pt = {
      id: `${Date.now()}`,
      side: ureterSide,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      label: ureterLabel.trim() || `${ureterSide === 'Derecho' ? 'UD' : 'UI'}-${countSide + 1}`
    };
    onChange({ ...data, ureterTrack: [...data.ureterTrack, pt] });
    setUreterLabel('');
  };

  const lenRight = computeUreterPathLengthMm(data.ureterTrack, volume, 'Derecho');
  const lenLeft = computeUreterPathLengthMm(data.ureterTrack, volume, 'Izquierdo');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Módulo clínico de Urología"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#FBFAF6] border border-[#D2CCBE]/85 rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#DEDAD0] bg-[#F8F5EF] shrink-0">
          <div className="flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-[#9A6A1E]" />
            <h2 className="text-[15px] font-semibold text-[#191C24]">
              Módulo de Urología · Registro Estructurado
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex items-center gap-1 px-4 py-2 bg-[#F7F4EE] border-b border-[#DEDAD0] overflow-x-auto shrink-0">
          {(
            [
              { id: 'stones', label: `Litiasis (${data.stones.length})` },
              { id: 'masses', label: `Masas renales (${data.masses.length})` },
              { id: 'uroct', label: `Uro-TC / Uréter (${data.ureterTrack.length})` },
              { id: 'pelvis', label: 'Próstata y Vejiga' }
            ] as Array<{ id: UrologyTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded text-sm font-medium border whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'bg-[#A9662A]/15 border-[#9A6A1E]/60 text-[#8A5A12]'
                  : 'border-transparent text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/60'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-4 text-sm">
          {/* LITIASIS */}
          {tab === 'stones' && (
            <>
              <div className="flex items-start gap-2 rounded border border-[#8A5A12]/40 bg-[#F6EBD9]/25 px-3 py-2 text-[13px] text-[#8A5A12]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#9A6A1E]" />
                <span>
                  El volumen manual usa fórmula elipsoide (<span className="font-mono">L×A×H×π/6</span>) y se muestra
                  separado del volumen segmentado por vóxeles. <strong>No se infiere composición química a partir de HU.</strong>
                </span>
              </div>

              <div className="rounded border border-[#DEDAD0] bg-[#F8F5EF] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#2A2D35]">Registrar cálculo</span>
                  <div className="flex flex-wrap gap-1.5 text-[12.5px]">
                    {latestLen && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!stX) setStX(latestLen.mm.toFixed(1));
                          else if (!stY) setStY(latestLen.mm.toFixed(1));
                          else if (!stZ) setStZ(latestLen.mm.toFixed(1));
                          else setStSsd(latestLen.mm.toFixed(1));
                        }}
                        className="px-2 py-0.5 rounded border border-[#24406F]/50 bg-[#24406F]/10 text-[#5E77A0]"
                      >
                        + Última regla ({latestLen.mm.toFixed(1)} mm)
                      </button>
                    )}
                    {latestRoi && (
                      <button
                        type="button"
                        onClick={() => {
                          setStMeanHU(latestRoi.mean.toFixed(0));
                          setStMaxHU(latestRoi.max.toFixed(0));
                        }}
                        className="px-2 py-0.5 rounded border border-[#0E8A63]/50 bg-[#0E8A63]/10 text-[#0F7A5A]"
                      >
                        + Último ROI ({latestRoi.mean.toFixed(0)}/{latestRoi.max.toFixed(0)} HU)
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Lateralidad</span>
                    <select value={stLat} onChange={(e) => setStLat(e.target.value as Laterality)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      {LATERALITIES.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </label>
                  <label className="space-y-0.5 sm:col-span-2">
                    <span className="text-[12.5px] text-[#6A6E78]">Ubicación anatómica</span>
                    <select value={stLoc} onChange={(e) => setStLoc(e.target.value as StoneLocation)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      {STONE_LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Hidronefrosis</span>
                    <select value={stHydro} onChange={(e) => setStHydro(e.target.value as HydronephrosisGrade)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      {HYDRO_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Eje L (mm)</span>
                    <input type="number" step="0.1" value={stX} onChange={(e) => setStX(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Eje A (mm)</span>
                    <input type="number" step="0.1" value={stY} onChange={(e) => setStY(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Eje H (mm)</span>
                    <input type="number" step="0.1" value={stZ} onChange={(e) => setStZ(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">SSD piel-cálculo (mm)</span>
                    <input type="number" step="0.5" value={stSsd} onChange={(e) => setStSsd(e.target.value)} placeholder="Opcional" className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">HU media</span>
                    <input type="number" value={stMeanHU} onChange={(e) => setStMeanHU(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">HU máxima</span>
                    <input type="number" value={stMaxHU} onChange={(e) => setStMaxHU(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Ø previo (mm)</span>
                    <input type="number" step="0.1" value={stPrior} onChange={(e) => setStPrior(e.target.value)} placeholder="Seguimiento" className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Vincular segmento 3D</span>
                    <select value={stSegId} onChange={(e) => setStSegId(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      <option value="">Ninguno</option>
                      {segments.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.name} ({s.volumeMl.toFixed(2)} mL)
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={stNotes}
                    onChange={(e) => setStNotes(e.target.value)}
                    placeholder="Notas (morfología, cambios perirrenales, catéter doble J…)"
                    className="flex-1 px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                  />
                  <button
                    type="button"
                    onClick={handleAddStone}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#A9662A] hover:bg-[#B8763A] text-[#F7F4EC] font-semibold shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> Añadir cálculo
                  </button>
                </div>
              </div>

              {data.stones.length > 0 && (
                <div className="space-y-2">
                  {data.stones.map((st, idx) => (
                    <div key={st.id} className="rounded border border-[#DEDAD0] bg-[#F4F1EA] p-3 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="font-semibold text-[#191C24]">
                          #{idx + 1} · {st.laterality} — {st.location}{' '}
                          <span className="font-mono text-[#8A5A12] ml-1">Ø máx {st.maxDiameterMm.toFixed(1)} mm</span>
                        </div>
                        <div className="font-mono text-[12.5px] text-[#3A3D45] flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>Ejes: {st.axisXmm.toFixed(1)}×{st.axisYmm.toFixed(1)}×{st.axisZmm.toFixed(1)} mm</span>
                          <span>HU: {st.meanHU.toFixed(0)} media / {st.maxHU.toFixed(0)} máx</span>
                          <span>Elipsoide manual: {st.manualEllipsoidMl.toFixed(2)} mL</span>
                          {st.segmentedVolumeMl !== undefined && (
                            <span className="text-[#0F7A5A]">
                              Segmentado ({st.linkedSegmentName}): {st.segmentedVolumeMl.toFixed(2)} mL
                            </span>
                          )}
                          {st.ssdMm !== null && <span>SSD: {st.ssdMm.toFixed(1)} mm</span>}
                          <span>Hidro: {st.hydronephrosis}</span>
                          {typeof st.priorMaxMm === 'number' && (
                            <span className="text-[#3F5F8F]">
                              Δ previo: {(st.maxDiameterMm - st.priorMaxMm) >= 0 ? '+' : ''}
                              {(st.maxDiameterMm - st.priorMaxMm).toFixed(1)} mm
                            </span>
                          )}
                        </div>
                        {st.notes && <div className="text-[13px] text-[#6A6E78]">{st.notes}</div>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {st.coordsVoxel && (
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToVoxel(st.coordsVoxel!);
                              onClose();
                            }}
                            title="Ir al corte guardado"
                            className="p-1.5 rounded border border-[#D2CCBE] text-[#3F5F8F] hover:bg-[#E4E0D5]"
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onChange({ ...data, stones: data.stones.filter((x) => x.id !== st.id) })
                          }
                          className="p-1.5 rounded border border-[#DEDAD0] text-[#8A8C92] hover:text-[#B44343]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* MASAS RENALES */}
          {tab === 'masses' && (
            <>
              <div className="flex items-start gap-2 rounded border border-[#D2CCBE] bg-[#F8F5EF] px-3 py-2 text-[13px] text-[#3A3D45]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#2E4F80]" />
                <span>
                  Registra descriptores anatómicos compatibles con nefrometría <strong>RENAL</strong> de forma
                  estructurada. <strong>No calcula puntuaciones numéricas automáticas no validadas.</strong>
                </span>
              </div>

              <div className="rounded border border-[#DEDAD0] bg-[#F8F5EF] p-3.5 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Riñón</span>
                    <select value={rmLat} onChange={(e) => setRmLat(e.target.value as Laterality)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      <option value="Derecho">Derecho</option>
                      <option value="Izquierdo">Izquierdo</option>
                      <option value="Bilateral">Bilateral</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Eje L (mm)</span>
                    <input type="number" step="0.1" value={rmX} onChange={(e) => setRmX(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Eje A (mm)</span>
                    <input type="number" step="0.1" value={rmY} onChange={(e) => setRmY(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Eje H (mm)</span>
                    <input type="number" step="0.1" value={rmZ} onChange={(e) => setRmZ(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Componente (E)</span>
                    <select value={rmExo} onChange={(e) => setRmExo(e.target.value as RenalMassEntry['exophyticProp'])} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      <option value="≥50% exofítica">≥50% exofítica</option>
                      <option value="<50% exofítica">&lt;50% exofítica</option>
                      <option value="Totalmente endofítica">Totalmente endofítica</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Cercanía seno (N)</span>
                    <select value={rmNear} onChange={(e) => setRmNear(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      <option value=">7 mm">&gt;7 mm</option>
                      <option value="4–7 mm">4–7 mm</option>
                      <option value="≤4 mm">≤4 mm</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Plano (A/P)</span>
                    <select value={rmAp} onChange={(e) => setRmAp(e.target.value as RenalMassEntry['anteriorPosterior'])} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      <option value="Anterior">Anterior</option>
                      <option value="Posterior">Posterior</option>
                      <option value="No definible (x)">No definible (x)</option>
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Ubicación polar (L)</span>
                    <select value={rmPolar} onChange={(e) => setRmPolar(e.target.value as RenalMassEntry['polarLocation'])} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      <option value="Polo superior">Polo superior</option>
                      <option value="Interpolar">Interpolar</option>
                      <option value="Polo inferior">Polo inferior</option>
                      <option value="Cruza línea polar">Cruza línea polar</option>
                      <option value="Hiliar">Hiliar</option>
                    </select>
                  </label>

                  <label className="space-y-0.5 sm:col-span-2">
                    <span className="text-[12.5px] text-[#6A6E78]">Relación con seno renal / vasos</span>
                    <input type="text" value={rmSinus} onChange={(e) => setRmSinus(e.target.value)} placeholder="Ej. Contacta grasa sinusal sin trombo venoso" className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Sistema colector</span>
                    <input type="text" value={rmColl} onChange={(e) => setRmColl(e.target.value)} placeholder="Libre / desplazado" className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]" />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[12.5px] text-[#6A6E78]">Segmento 3D</span>
                    <select value={rmSegId} onChange={(e) => setRmSegId(e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]">
                      <option value="">Ninguno</option>
                      {segments.map((s) => (
                        <option key={s.id} value={String(s.id)}>{s.name} ({s.volumeMl.toFixed(2)} mL)</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex gap-2">
                  <input type="number" step="0.1" value={rmPrior} onChange={(e) => setRmPrior(e.target.value)} placeholder="Ø previo mm" className="w-28 px-2 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                  <input type="text" value={rmNotes} onChange={(e) => setRmNotes(e.target.value)} placeholder="Realce, calcificaciones, tabiques, notas…" className="flex-1 px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]" />
                  <button type="button" onClick={handleAddMass} className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#24406F] hover:bg-[#2E4F80] text-[#F7F4EC] font-semibold shrink-0">
                    <Plus className="w-3.5 h-3.5" /> Añadir masa
                  </button>
                </div>
              </div>

              {data.masses.map((m, i) => (
                <div key={m.id} className="rounded border border-[#DEDAD0] bg-[#F4F1EA] p-3 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-semibold text-[#191C24]">
                      #{i + 1} · Riñón {m.laterality} · {m.axisXmm.toFixed(1)}×{m.axisYmm.toFixed(1)}×{m.axisZmm.toFixed(1)} mm
                    </div>
                    <div className="font-mono text-[12.5px] text-[#3A3D45] flex flex-wrap gap-x-3">
                      <span>Elipsoide: {m.ellipsoidVolMl.toFixed(2)} mL</span>
                      {m.segmentedVolMl !== undefined && (
                        <span className="text-[#0F7A5A]">Segmentado: {m.segmentedVolMl.toFixed(2)} mL</span>
                      )}
                      <span>{m.exophyticProp}</span>
                      <span>Seno: {m.nearnessSinusMm}</span>
                      <span>{m.anteriorPosterior}</span>
                      <span>{m.polarLocation}</span>
                    </div>
                    {(m.sinusRelation || m.collectingSystemRelation || m.notes) && (
                      <div className="text-[13px] text-[#6A6E78]">
                        {[m.sinusRelation, m.collectingSystemRelation, m.notes].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onChange({ ...data, masses: data.masses.filter((x) => x.id !== m.id) })}
                    className="p-1.5 text-[#8A8C92] hover:text-[#B44343]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </>
          )}

          {/* URO-TC / URETER */}
          {tab === 'uroct' && (
            <div className="space-y-4">
              {sameStudySeries.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#2A2D35]">
                    Cambio rápido de fases en el estudio activo ({sameStudySeries.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                    {sameStudySeries.map((s) => (
                      <button
                        key={s.seriesUid}
                        type="button"
                        onClick={() => onSelectSeries(s.seriesUid)}
                        className={`text-left px-2.5 py-2 rounded border transition-colors ${
                          s.seriesUid === activeSeriesUid
                            ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#5E77A0]'
                            : 'bg-[#F8F5EF] border-[#DEDAD0] text-[#3A3D45] hover:border-[#C4BDAF]'
                        }`}
                      >
                        <div className="text-[13px] font-medium truncate">
                          #{s.seriesNumber} {s.seriesDesc}
                        </div>
                        <div className="font-mono text-[12px] text-[#6A6E78]">
                          {s.phaseLabel} · {s.sliceCount} img
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded border border-[#DEDAD0] bg-[#F8F5EF] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#2A2D35]">
                    Seguimiento de trayecto ureteral (cursor actual: {pos.x}, {pos.y}, {pos.z})
                  </span>
                  <span className="font-mono text-[12.5px] text-[#6A6E78]">
                    Der: {lenRight.toFixed(1)} mm · Izq: {lenLeft.toFixed(1)} mm
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={ureterSide}
                    onChange={(e) => setUreterSide(e.target.value as 'Derecho' | 'Izquierdo')}
                    className="px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                  >
                    <option value="Derecho">Uréter Derecho</option>
                    <option value="Izquierdo">Uréter Izquierdo</option>
                  </select>
                  <input
                    type="text"
                    value={ureterLabel}
                    onChange={(e) => setUreterLabel(e.target.value)}
                    placeholder="Etiqueta opcional (ej. UPU, cruce ilíaco, UUV)"
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                  />
                  <button
                    type="button"
                    onClick={addUreterPoint}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#24406F]/20 border border-[#24406F]/60 text-[#5E77A0] hover:bg-[#24406F]/30 font-medium"
                  >
                    <MapPin className="w-3.5 h-3.5" /> Marcar punto
                  </button>
                </div>

                {data.ureterTrack.length > 0 && (
                  <div className="divide-y divide-[#DEDAD0]/80 max-h-44 overflow-y-auto thin-scroll">
                    {data.ureterTrack.map((pt) => (
                      <div key={pt.id} className="flex items-center justify-between py-1.5 text-[13px]">
                        <button
                          type="button"
                          onClick={() => {
                            onJumpToVoxel({ x: pt.x, y: pt.y, z: pt.z });
                            onClose();
                          }}
                          className="flex items-center gap-2 text-left hover:text-[#3F5F8F]"
                        >
                          <span
                            className="w-2 h-2 rotate-45 inline-block"
                            style={{ backgroundColor: pt.side === 'Derecho' ? '#22D3EE' : '#F59E0B' }}
                          />
                          <span className="font-medium text-[#2A2D35]">{pt.label}</span>
                          <span className="text-[#6A6E78]">({pt.side})</span>
                          <span className="font-mono text-[12px] text-[#8A8C92]">
                            corte Z #{pt.z + 1} · ({pt.x},{pt.y},{pt.z})
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...data,
                              ureterTrack: data.ureterTrack.filter((x) => x.id !== pt.id)
                            })
                          }
                          className="text-[#8A8C92] hover:text-[#B44343]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-[#6A6E78]">Hidronefrosis global</span>
                  <select
                    value={data.pelvis.uroCtHydronephrosis}
                    onChange={(e) =>
                      onChange({
                        ...data,
                        pelvis: {
                          ...data.pelvis,
                          uroCtHydronephrosis: e.target.value as HydronephrosisGrade
                        }
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                  >
                    {HYDRO_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#6A6E78]">Notas pielocaliciales / fase excretora</span>
                  <textarea
                    rows={2}
                    value={data.pelvis.uroCtUreterNotes}
                    onChange={(e) =>
                      onChange({
                        ...data,
                        pelvis: { ...data.pelvis, uroCtUreterNotes: e.target.value }
                      })
                    }
                    placeholder="Opacificación ureteral, defectos de repleción, duplicidad…"
                    className="w-full px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                  />
                </label>
              </div>
            </div>
          )}

          {/* PROSTATA Y VEJIGA */}
          {tab === 'pelvis' && (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded border border-[#8A5A12]/40 bg-[#F6EBD9]/25 px-3 py-2 text-[13px] text-[#8A5A12]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#9A6A1E]" />
                <span>
                  Limitación de modalidad: La TC permite estimar volumen prostático aproximado por
                  elipsoide (<span className="font-mono">T×AP×CC×π/6</span>), pero <strong>no sustituye a la RM multiparamétrica</strong>{' '}
                  para la caracterización zonal ni detección de lesiones intraprostáticas.
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded border border-[#DEDAD0] bg-[#F8F5EF] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#2A2D35]">Volumen prostático</span>
                    <span className="font-mono text-[15px] font-bold text-[#8A5A12]">
                      {data.pelvis.prostateEllipsoidMl !== null
                        ? `${data.pelvis.prostateEllipsoidMl.toFixed(1)} mL`
                        : '— mL'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[12.5px] text-[#6A6E78]">Transv. (mm)</span>
                      <input type="number" step="0.5" value={data.pelvis.prostateTransverseMm ?? ''} onChange={(e) => updatePelvisAxis('prostateTransverseMm', e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[12.5px] text-[#6A6E78]">AP (mm)</span>
                      <input type="number" step="0.5" value={data.pelvis.prostateApMm ?? ''} onChange={(e) => updatePelvisAxis('prostateApMm', e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[12.5px] text-[#6A6E78]">CC (mm)</span>
                      <input type="number" step="0.5" value={data.pelvis.prostateCcMm ?? ''} onChange={(e) => updatePelvisAxis('prostateCcMm', e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                    </label>
                  </div>
                </div>

                <div className="rounded border border-[#DEDAD0] bg-[#F8F5EF] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#2A2D35]">Volumen vesical</span>
                    <span className="font-mono text-[15px] font-bold text-[#3F5F8F]">
                      {data.pelvis.bladderEllipsoidMl !== null
                        ? `${data.pelvis.bladderEllipsoidMl.toFixed(1)} mL`
                        : '— mL'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="space-y-0.5">
                      <span className="text-[12.5px] text-[#6A6E78]">Transv. (mm)</span>
                      <input type="number" step="0.5" value={data.pelvis.bladderTransverseMm ?? ''} onChange={(e) => updatePelvisAxis('bladderTransverseMm', e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[12.5px] text-[#6A6E78]">AP (mm)</span>
                      <input type="number" step="0.5" value={data.pelvis.bladderApMm ?? ''} onChange={(e) => updatePelvisAxis('bladderApMm', e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[12.5px] text-[#6A6E78]">CC (mm)</span>
                      <input type="number" step="0.5" value={data.pelvis.bladderCcMm ?? ''} onChange={(e) => updatePelvisAxis('bladderCcMm', e.target.value)} className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24]" />
                    </label>
                  </div>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-[#6A6E78]">Hallazgos pélvicos / vesicales</span>
                <textarea
                  rows={3}
                  value={data.pelvis.pelvicLesionNotes}
                  onChange={(e) =>
                    onChange({
                      ...data,
                      pelvis: { ...data.pelvis, pelvicLesionNotes: e.target.value }
                    })
                  }
                  placeholder="Engrosamiento parietal vesical, divertículos, protrusión prostática intravesical, adenopatías…"
                  className="w-full px-2.5 py-1.5 rounded bg-[#F3F0E8] border border-[#D2CCBE] text-[#191C24]"
                />
              </label>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-[#DEDAD0] bg-[#F8F5EF] shrink-0">
          <span className="text-[13px] text-[#8A8C92]">
            Guardado automático por serie · Incluido al exportar informe PDF / JSON
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-[#A9662A] hover:bg-[#B8763A] text-[#F7F4EC] text-sm font-semibold"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
};
