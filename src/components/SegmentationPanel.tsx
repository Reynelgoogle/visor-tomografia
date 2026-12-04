import React, { memo, useState } from 'react';
import {
  Brush,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Focus,
  Layers,
  MousePointerClick,
  Plus,
  Sliders,
  Trash2
} from 'lucide-react';
import type { SegmentItem, SegmentPresetId, ToolMode } from '../types/dicom';
import { MAX_SEGMENTS, SEGMENT_PRESETS } from '../utils/segmentationEngine';

interface SegmentationPanelProps {
  activeTool: ToolMode;
  preset: SegmentPresetId;
  toleranceHU: number;
  maxRadiusMm: number;
  brushRadiusMm: number;
  activeBrushSegId: number | null;
  segments: SegmentItem[];
  showBaseVolume: boolean;
  showOverlay2D: boolean;
  isolatedSegId: number | null;
  enabled3D: boolean;
  lastNotice: string | null;
  onSelectPreset: (preset: SegmentPresetId) => void;
  onToleranceChange: (hu: number) => void;
  onMaxRadiusChange: (mm: number) => void;
  onBrushRadiusChange: (mm: number) => void;
  onSelectBrushSeg: (id: number) => void;
  onSelectTool: (tool: ToolMode) => void;
  onCreateEmptySegment: () => void;
  onRunThresholdSeg: (minHU: number, maxHU: number, name: string) => void;
  onExportSegSTL: (id: number) => void;
  onToggleBaseVolume: () => void;
  onToggleOverlay2D: () => void;
  onToggleSegVisible: (id: number) => void;
  onToggleSegIsolate: (id: number) => void;
  onSegOpacityChange: (id: number, opacity: number) => void;
  onSegRename: (id: number, name: string) => void;
  onDeleteSeg: (id: number) => void;
  onClearAllSegs: () => void;
}

const SegmentationPanelInner: React.FC<SegmentationPanelProps> = ({
  activeTool,
  preset,
  toleranceHU,
  maxRadiusMm,
  brushRadiusMm,
  activeBrushSegId,
  segments,
  showBaseVolume,
  showOverlay2D,
  isolatedSegId,
  enabled3D,
  lastNotice,
  onSelectPreset,
  onToleranceChange,
  onMaxRadiusChange,
  onBrushRadiusChange,
  onSelectBrushSeg,
  onSelectTool,
  onCreateEmptySegment,
  onRunThresholdSeg,
  onExportSegSTL,
  onToggleBaseVolume,
  onToggleOverlay2D,
  onToggleSegVisible,
  onToggleSegIsolate,
  onSegOpacityChange,
  onSegRename,
  onDeleteSeg,
  onClearAllSegs
}) => {
  const [modeTab, setModeTab] = useState<'seed' | 'threshold' | 'brush'>('seed');
  const currentPresetMeta = SEGMENT_PRESETS.find((p) => p.id === preset) ?? SEGMENT_PRESETS[0];
  const [thrMin, setThrMin] = useState(currentPresetMeta.minHU);
  const [thrMax, setThrMax] = useState(currentPresetMeta.maxHU);

  const handlePresetClick = (id: SegmentPresetId) => {
    onSelectPreset(id);
    const meta = SEGMENT_PRESETS.find((p) => p.id === id);
    if (meta) {
      setThrMin(meta.minHU);
      setThrMax(meta.maxHU);
    }
  };

  return (
    <section className="space-y-2.5 pt-2 border-t border-slate-800/80">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5" />
          Segmentación ({segments.length}/{MAX_SEGMENTS})
        </h2>
        <span className="font-mono text-[10px] text-slate-500">
          {activeTool === 'segment'
            ? 'Semilla 3D'
            : activeTool === 'brush'
              ? 'Pincel 2D'
              : activeTool === 'eraser'
                ? 'Borrador 2D'
                : 'Tecla S'}
        </span>
      </div>

      {/* Mode Switcher: Region Growing / Threshold / Manual Brush */}
      <div className="grid grid-cols-3 gap-1 text-[10.5px]">
        <button
          type="button"
          onClick={() => {
            setModeTab('seed');
            onSelectTool('segment');
          }}
          className={`inline-flex items-center justify-center gap-1 py-1 rounded border font-medium transition-colors ${
            modeTab === 'seed'
              ? 'bg-emerald-500/18 border-emerald-500/60 text-emerald-200'
              : 'bg-[#111621] border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          <MousePointerClick className="w-3 h-3" />
          Clic 3D
        </button>
        <button
          type="button"
          onClick={() => setModeTab('threshold')}
          className={`inline-flex items-center justify-center gap-1 py-1 rounded border font-medium transition-colors ${
            modeTab === 'threshold'
              ? 'bg-emerald-500/18 border-emerald-500/60 text-emerald-200'
              : 'bg-[#111621] border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sliders className="w-3 h-3" />
          Umbral
        </button>
        <button
          type="button"
          onClick={() => {
            setModeTab('brush');
            if (segments.length === 0) onCreateEmptySegment();
            onSelectTool('brush');
          }}
          className={`inline-flex items-center justify-center gap-1 py-1 rounded border font-medium transition-colors ${
            modeTab === 'brush'
              ? 'bg-emerald-500/18 border-emerald-500/60 text-emerald-200'
              : 'bg-[#111621] border-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Brush className="w-3 h-3" />
          Pincel
        </button>
      </div>

      {/* Anatomical Preset Buttons */}
      <div className="grid grid-cols-4 gap-1">
        {SEGMENT_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => handlePresetClick(p.id)}
            className={`px-1 py-1 rounded text-[10px] font-medium border truncate transition-colors ${
              preset === p.id
                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
            title={`${p.defaultName} · ${p.minHU}..${p.maxHU} HU`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {modeTab === 'seed' && (
        <div className="space-y-1.5">
          <div>
            <div className="flex justify-between text-[11px] mb-0.5">
              <span className="text-slate-300">Tolerancia HU</span>
              <span className="font-mono text-emerald-400">±{toleranceHU} HU</span>
            </div>
            <input
              type="range"
              min={8}
              max={260}
              step={2}
              value={toleranceHU}
              onChange={(e) => onToleranceChange(Number(e.target.value))}
              className="w-full clinical-range"
            />
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-0.5">
              <span className="text-slate-300">Radio máx. (evita fugas)</span>
              <span className="font-mono text-emerald-400">
                {maxRadiusMm >= 245 ? 'Sin límite' : `${maxRadiusMm} mm`}
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={250}
              step={5}
              value={maxRadiusMm}
              onChange={(e) => onMaxRadiusChange(Number(e.target.value))}
              className="w-full clinical-range"
            />
          </div>
          <p className="text-[10.5px] text-slate-400 leading-snug">
            Haz clic en cualquier corte 2D para aislar el componente conectado (Region Growing 3D).
          </p>
        </div>
      )}

      {modeTab === 'threshold' && (
        <div className="space-y-2 rounded border border-slate-800/80 bg-[#0D1119] p-2">
          <div className="grid grid-cols-2 gap-2 text-[10.5px]">
            <label className="space-y-0.5">
              <span className="text-slate-400">HU mínimo</span>
              <input
                type="number"
                value={thrMin}
                onChange={(e) => setThrMin(Number(e.target.value))}
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-slate-100 text-[11px]"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-slate-400">HU máximo</span>
              <input
                type="number"
                value={thrMax}
                onChange={(e) => setThrMax(Number(e.target.value))}
                className="w-full px-2 py-1 rounded bg-slate-950 border border-slate-700 font-mono text-slate-100 text-[11px]"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={segments.length >= MAX_SEGMENTS}
            onClick={() =>
              onRunThresholdSeg(thrMin, thrMax, `${currentPresetMeta.label} (${thrMin}..${thrMax})`)
            }
            className="w-full py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/60 text-[11px] font-semibold text-emerald-200 disabled:opacity-40 transition-colors"
          >
            Aplicar umbral (respeta Clip Box)
          </button>
        </div>
      )}

      {modeTab === 'brush' && (
        <div className="space-y-2 rounded border border-slate-800/80 bg-[#0D1119] p-2">
          <div className="grid grid-cols-3 gap-1 text-[10.5px]">
            <button
              type="button"
              onClick={() => onSelectTool('brush')}
              className={`inline-flex items-center justify-center gap-1 py-1 rounded border ${
                activeTool === 'brush'
                  ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              <Brush className="w-3 h-3" /> Pintar
            </button>
            <button
              type="button"
              onClick={() => onSelectTool('eraser')}
              className={`inline-flex items-center justify-center gap-1 py-1 rounded border ${
                activeTool === 'eraser'
                  ? 'bg-rose-500/20 border-rose-400/70 text-rose-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300'
              }`}
            >
              <Eraser className="w-3 h-3" /> Borrar
            </button>
            <button
              type="button"
              onClick={onCreateEmptySegment}
              disabled={segments.length >= MAX_SEGMENTS}
              className="inline-flex items-center justify-center gap-1 py-1 rounded border border-slate-700 bg-slate-900 text-emerald-300 hover:border-emerald-500/60 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" /> Nueva
            </button>
          </div>
          <div>
            <div className="flex justify-between text-[10.5px] mb-0.5">
              <span className="text-slate-400">Radio pincel</span>
              <span className="font-mono text-amber-300">{brushRadiusMm} mm</span>
            </div>
            <input
              type="range"
              min={2}
              max={35}
              step={1}
              value={brushRadiusMm}
              onChange={(e) => onBrushRadiusChange(Number(e.target.value))}
              className="w-full clinical-range"
            />
          </div>
          {segments.length > 0 && (
            <div className="text-[10px] text-slate-400">
              Capa destino:{' '}
              <span className="text-slate-100 font-medium">
                {segments.find((s) => s.id === activeBrushSegId)?.name ?? segments[0]?.name}
              </span>{' '}
              (clic en el color para cambiar).
            </div>
          )}
        </div>
      )}

      {lastNotice && (
        <p className="text-[10.5px] font-mono text-emerald-300/90 leading-snug">{lastNotice}</p>
      )}

      {/* Visibility Mode Controls & Segment List */}
      {segments.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={onToggleBaseVolume}
              disabled={isolatedSegId !== null}
              title="Oculta el resto de la tomografía en 3D para dejar solo tus estructuras"
              className={`px-2 py-1 rounded border font-medium transition-colors disabled:opacity-50 ${
                showBaseVolume && isolatedSegId === null
                  ? 'bg-slate-800 border-slate-600 text-slate-100'
                  : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {showBaseVolume ? 'Volumen base: Sí' : 'Solo aislados'}
            </button>
            <button
              type="button"
              onClick={onToggleOverlay2D}
              title="Mostrar u ocultar contornos de color en cortes 2D"
              className={`px-2 py-1 rounded border font-medium transition-colors ${
                showOverlay2D
                  ? 'bg-slate-800 border-slate-600 text-slate-100'
                  : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              Capa 2D: {showOverlay2D ? 'Sí' : 'No'}
            </button>
          </div>

          <div className="space-y-1.5 max-h-56 overflow-y-auto thin-scroll">
            {segments.map((seg) => {
              const isIsolated = isolatedSegId === seg.id;
              const isBrushTarget = activeBrushSegId === seg.id;
              return (
                <div
                  key={seg.id}
                  className={`px-2 py-1.5 rounded bg-[#141923] border text-xs space-y-1 transition-colors ${
                    isIsolated
                      ? 'border-emerald-500/70'
                      : isBrushTarget && (activeTool === 'brush' || activeTool === 'eraser')
                        ? 'border-amber-400/70'
                        : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSelectBrushSeg(seg.id)}
                      title="Seleccionar como capa activa de pincel"
                      className={`w-3 h-3 rounded-sm shrink-0 border ${
                        isBrushTarget ? 'border-white' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: seg.color }}
                    />
                    <input
                      type="text"
                      value={seg.name}
                      onChange={(e) => onSegRename(seg.id, e.target.value)}
                      aria-label={`Nombre de estructura ${seg.id}`}
                      className="flex-1 min-w-0 bg-transparent text-slate-200 text-[11.5px] font-medium focus:outline-none focus:bg-slate-900/80 rounded px-1 truncate"
                    />
                    <button
                      type="button"
                      onClick={() => onExportSegSTL(seg.id)}
                      disabled={seg.voxelCount === 0}
                      title="Exportar malla 3D binaria STL en mm (uso no diagnóstico)"
                      className="p-0.5 rounded text-slate-400 hover:text-cyan-300 disabled:opacity-30 transition-colors"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSegIsolate(seg.id)}
                      title={isIsolated ? 'Salir de modo solo' : 'Aislar solo esta estructura'}
                      className={`p-0.5 rounded transition-colors ${
                        isIsolated
                          ? 'text-emerald-300 bg-emerald-500/15'
                          : 'text-slate-500 hover:text-emerald-300'
                      }`}
                    >
                      <Focus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSegVisible(seg.id)}
                      title={
                        seg.visible
                          ? 'Ocultar / sustraer del 3D'
                          : 'Mostrar de nuevo en 3D y 2D'
                      }
                      className={`p-0.5 rounded transition-colors ${
                        seg.visible ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-300'
                      }`}
                    >
                      {seg.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSeg(seg.id)}
                      title="Eliminar estructura"
                      className="p-0.5 text-slate-500 hover:text-rose-400 transition-colors"
                    >
                      ×
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
                    <span>{seg.volumeMl < 10 ? seg.volumeMl.toFixed(2) : seg.volumeMl.toFixed(1)} mL</span>
                    <span>·</span>
                    <span>{Math.round(seg.meanHU)} HU</span>
                    {typeof seg.maxHU === 'number' && seg.voxelCount > 0 && (
                      <span className="text-slate-500">↑{Math.round(seg.maxHU)}</span>
                    )}
                    <input
                      type="range"
                      min={15}
                      max={100}
                      value={Math.round(seg.opacity * 100)}
                      onChange={(e) => onSegOpacityChange(seg.id, Number(e.target.value) / 100)}
                      title="Opacidad 3D de esta estructura"
                      className="ml-auto w-14 clinical-range"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[10px] text-slate-500">
              {enabled3D
                ? 'Volumen voxel segmentado · STL en mm'
                : 'Activa 3D para visualizar volumen'}
            </span>
            <button
              type="button"
              onClick={onClearAllSegs}
              className="text-[11px] text-rose-400 hover:text-rose-300 inline-flex items-center gap-1 shrink-0"
            >
              <Trash2 className="w-3 h-3" />
              Limpiar
            </button>
          </div>
        </>
      )}
    </section>
  );
};

export const SegmentationPanel = memo(SegmentationPanelInner);
