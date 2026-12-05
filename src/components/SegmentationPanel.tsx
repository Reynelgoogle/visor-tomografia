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
    <section className="space-y-2.5 pt-2 border-t border-[#DEDAD0]/80">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wider text-[#0E8A63] flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5" />
          Segmentación ({segments.length}/{MAX_SEGMENTS})
        </h2>
        <span className="font-mono text-[12px] text-[#8A8C92]">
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
      <div className="grid grid-cols-3 gap-1 text-[12.5px]">
        <button
          type="button"
          onClick={() => {
            setModeTab('seed');
            onSelectTool('segment');
          }}
          className={`inline-flex items-center justify-center gap-1 py-1 rounded border font-medium transition-colors ${
            modeTab === 'seed'
              ? 'bg-[#0E8A63]/18 border-[#0E8A63]/60 text-[#0F7A5A]'
              : 'bg-[#F5F2EB] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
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
              ? 'bg-[#0E8A63]/18 border-[#0E8A63]/60 text-[#0F7A5A]'
              : 'bg-[#F5F2EB] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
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
              ? 'bg-[#0E8A63]/18 border-[#0E8A63]/60 text-[#0F7A5A]'
              : 'bg-[#F5F2EB] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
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
            className={`px-1 py-1 rounded text-[12px] font-medium border truncate transition-colors ${
              preset === p.id
                ? 'bg-[#0E8A63]/15 border-[#0E8A63]/60 text-[#0F7A5A]'
                : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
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
            <div className="flex justify-between text-[13px] mb-0.5">
              <span className="text-[#3A3D45]">Tolerancia HU</span>
              <span className="font-mono text-[#0E8A63]">±{toleranceHU} HU</span>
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
            <div className="flex justify-between text-[13px] mb-0.5">
              <span className="text-[#3A3D45]">Radio máx. (evita fugas)</span>
              <span className="font-mono text-[#0E8A63]">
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
          <p className="text-[12.5px] text-[#6A6E78] leading-snug">
            Haz clic en cualquier corte 2D para aislar el componente conectado (Region Growing 3D).
          </p>
        </div>
      )}

      {modeTab === 'threshold' && (
        <div className="space-y-2 rounded border border-[#DEDAD0]/80 bg-[#F6F3EC] p-2">
          <div className="grid grid-cols-2 gap-2 text-[12.5px]">
            <label className="space-y-0.5">
              <span className="text-[#6A6E78]">HU mínimo</span>
              <input
                type="number"
                value={thrMin}
                onChange={(e) => setThrMin(Number(e.target.value))}
                className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24] text-[13px]"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[#6A6E78]">HU máximo</span>
              <input
                type="number"
                value={thrMax}
                onChange={(e) => setThrMax(Number(e.target.value))}
                className="w-full px-2 py-1 rounded bg-[#F3F0E8] border border-[#D2CCBE] font-mono text-[#191C24] text-[13px]"
              />
            </label>
          </div>
          <button
            type="button"
            disabled={segments.length >= MAX_SEGMENTS}
            onClick={() =>
              onRunThresholdSeg(thrMin, thrMax, `${currentPresetMeta.label} (${thrMin}..${thrMax})`)
            }
            className="w-full py-1.5 rounded bg-[#0E8A63]/20 hover:bg-[#0E8A63]/30 border border-[#0E8A63]/60 text-[13px] font-semibold text-[#0F7A5A] disabled:opacity-40 transition-colors"
          >
            Aplicar umbral (respeta Clip Box)
          </button>
        </div>
      )}

      {modeTab === 'brush' && (
        <div className="space-y-2 rounded border border-[#DEDAD0]/80 bg-[#F6F3EC] p-2">
          <div className="grid grid-cols-3 gap-1 text-[12.5px]">
            <button
              type="button"
              onClick={() => onSelectTool('brush')}
              className={`inline-flex items-center justify-center gap-1 py-1 rounded border ${
                activeTool === 'brush'
                  ? 'bg-[#A9662A]/20 border-[#9A6A1E]/70 text-[#8A5A12]'
                  : 'bg-[#F0EDE5] border-[#D2CCBE] text-[#3A3D45]'
              }`}
            >
              <Brush className="w-3 h-3" /> Pintar
            </button>
            <button
              type="button"
              onClick={() => onSelectTool('eraser')}
              className={`inline-flex items-center justify-center gap-1 py-1 rounded border ${
                activeTool === 'eraser'
                  ? 'bg-[#B44343]/20 border-[#B44343]/70 text-[#A33A3A]'
                  : 'bg-[#F0EDE5] border-[#D2CCBE] text-[#3A3D45]'
              }`}
            >
              <Eraser className="w-3 h-3" /> Borrar
            </button>
            <button
              type="button"
              onClick={onCreateEmptySegment}
              disabled={segments.length >= MAX_SEGMENTS}
              className="inline-flex items-center justify-center gap-1 py-1 rounded border border-[#D2CCBE] bg-[#F0EDE5] text-[#0F7A5A] hover:border-[#0E8A63]/60 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" /> Nueva
            </button>
          </div>
          <div>
            <div className="flex justify-between text-[12.5px] mb-0.5">
              <span className="text-[#6A6E78]">Radio pincel</span>
              <span className="font-mono text-[#8A5A12]">{brushRadiusMm} mm</span>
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
            <div className="text-[12px] text-[#6A6E78]">
              Capa destino:{' '}
              <span className="text-[#191C24] font-medium">
                {segments.find((s) => s.id === activeBrushSegId)?.name ?? segments[0]?.name}
              </span>{' '}
              (clic en el color para cambiar).
            </div>
          )}
        </div>
      )}

      {lastNotice && (
        <p className="text-[12.5px] font-mono text-[#0F7A5A]/90 leading-snug">{lastNotice}</p>
      )}

      {/* Visibility Mode Controls & Segment List */}
      {segments.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-1.5 text-[13px]">
            <button
              type="button"
              onClick={onToggleBaseVolume}
              disabled={isolatedSegId !== null}
              title="Oculta el resto de la tomografía en 3D para dejar solo tus estructuras"
              className={`px-2 py-1 rounded border font-medium transition-colors disabled:opacity-50 ${
                showBaseVolume && isolatedSegId === null
                  ? 'bg-[#E4E0D5] border-[#C4BDAF] text-[#191C24]'
                  : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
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
                  ? 'bg-[#E4E0D5] border-[#C4BDAF] text-[#191C24]'
                  : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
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
                  className={`px-2 py-1.5 rounded bg-[#F6F3EC] border text-sm space-y-1 transition-colors ${
                    isIsolated
                      ? 'border-[#0E8A63]/70'
                      : isBrushTarget && (activeTool === 'brush' || activeTool === 'eraser')
                        ? 'border-[#9A6A1E]/70'
                        : 'border-[#DEDAD0]'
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
                      className="flex-1 min-w-0 bg-transparent text-[#2A2D35] text-[13.5px] font-medium focus:outline-none focus:bg-[#F0EDE5]/80 rounded px-1 truncate"
                    />
                    <button
                      type="button"
                      onClick={() => onExportSegSTL(seg.id)}
                      disabled={seg.voxelCount === 0}
                      title="Exportar malla 3D binaria STL en mm (uso no diagnóstico)"
                      className="p-0.5 rounded text-[#6A6E78] hover:text-[#3F5F8F] disabled:opacity-30 transition-colors"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSegIsolate(seg.id)}
                      title={isIsolated ? 'Salir de modo solo' : 'Aislar solo esta estructura'}
                      className={`p-0.5 rounded transition-colors ${
                        isIsolated
                          ? 'text-[#0F7A5A] bg-[#0E8A63]/15'
                          : 'text-[#8A8C92] hover:text-[#0F7A5A]'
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
                        seg.visible ? 'text-[#3A3D45] hover:text-white' : 'text-[#A19F97] hover:text-[#3A3D45]'
                      }`}
                    >
                      {seg.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSeg(seg.id)}
                      title="Eliminar estructura"
                      className="p-0.5 text-[#8A8C92] hover:text-[#B44343] transition-colors"
                    >
                      ×
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px] font-mono text-[#6A6E78]">
                    <span>{seg.volumeMl < 10 ? seg.volumeMl.toFixed(2) : seg.volumeMl.toFixed(1)} mL</span>
                    <span>·</span>
                    <span>{Math.round(seg.meanHU)} HU</span>
                    {typeof seg.maxHU === 'number' && seg.voxelCount > 0 && (
                      <span className="text-[#8A8C92]">↑{Math.round(seg.maxHU)}</span>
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
            <span className="text-[12px] text-[#8A8C92]">
              {enabled3D
                ? 'Volumen voxel segmentado · STL en mm'
                : 'Activa 3D para visualizar volumen'}
            </span>
            <button
              type="button"
              onClick={onClearAllSegs}
              className="text-[13px] text-[#B44343] hover:text-[#A33A3A] inline-flex items-center gap-1 shrink-0"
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
