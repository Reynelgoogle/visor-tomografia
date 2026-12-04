import React, { memo } from 'react';
import { Eye, EyeOff, Focus, Layers, Pipette, Trash2 } from 'lucide-react';
import type { SegmentItem, SegmentPresetId } from '../types/dicom';
import { MAX_SEGMENTS, SEGMENT_PRESETS } from '../utils/segmentationEngine';

interface SegmentationPanelProps {
  isSegmentToolActive: boolean;
  preset: SegmentPresetId;
  toleranceHU: number;
  maxRadiusMm: number;
  segments: SegmentItem[];
  showBaseVolume: boolean;
  showOverlay2D: boolean;
  isolatedSegId: number | null;
  enabled3D: boolean;
  lastNotice: string | null;
  onToggleSegmentTool: () => void;
  onSelectPreset: (preset: SegmentPresetId) => void;
  onToleranceChange: (hu: number) => void;
  onMaxRadiusChange: (mm: number) => void;
  onToggleBaseVolume: () => void;
  onToggleOverlay2D: () => void;
  onToggleSegVisible: (id: number) => void;
  onToggleSegIsolate: (id: number) => void;
  onSegOpacityChange: (id: number, opacity: number) => void;
  onSegRename: (id: number, name: string) => void;
  onDeleteSeg: (id: number) => void;
  onClearAllSegs: () => void;
  onEnable3D: () => void;
}

const SegmentationPanelInner: React.FC<SegmentationPanelProps> = ({
  isSegmentToolActive,
  preset,
  toleranceHU,
  maxRadiusMm,
  segments,
  showBaseVolume,
  showOverlay2D,
  isolatedSegId,
  enabled3D,
  lastNotice,
  onToggleSegmentTool,
  onSelectPreset,
  onToleranceChange,
  onMaxRadiusChange,
  onToggleBaseVolume,
  onToggleOverlay2D,
  onToggleSegVisible,
  onToggleSegIsolate,
  onSegOpacityChange,
  onSegRename,
  onDeleteSeg,
  onClearAllSegs,
  onEnable3D
}) => {
  return (
    <section className="space-y-2.5 pt-2 border-t border-slate-800/80">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5" />
          Aislar órganos ({segments.length}/{MAX_SEGMENTS})
        </h2>
        <button
          type="button"
          onClick={onToggleSegmentTool}
          title="Activar selección por clic en cualquier corte 2D"
          className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border transition-colors ${
            isSegmentToolActive
              ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-300'
              : 'border-slate-700 text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300'
          }`}
        >
          <Pipette className="w-3 h-3" />
          {isSegmentToolActive ? 'Activo' : 'Sembrar clic'}
        </button>
      </div>

      {/* Anatomical Preset Buttons */}
      <div className="grid grid-cols-3 gap-1">
        {SEGMENT_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onSelectPreset(p.id)}
            className={`px-1.5 py-1 rounded text-[11px] font-medium border truncate transition-colors ${
              preset === p.id
                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
            title={`${p.defaultName} · ±${p.toleranceHU} HU`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Tolerance & Max Radius Sliders */}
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
      </div>

      <p className="text-[11px] text-slate-400 leading-snug">
        {isSegmentToolActive
          ? 'Haz clic sobre un vaso, hueso, riñón o asa en cualquier corte 2D para aislarlo.'
          : lastNotice ||
            'Selecciona un tipo de tejido y pulsa «Sembrar clic» para separar estructuras conectadas.'}
      </p>

      {isSegmentToolActive && lastNotice && (
        <p className="text-[10.5px] font-mono text-emerald-300/90 leading-snug">{lastNotice}</p>
      )}

      {/* Visibility Mode Controls */}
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
              {showBaseVolume ? 'Fondo 3D: Sí' : 'Solo aislados'}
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
              return (
                <div
                  key={seg.id}
                  className={`px-2 py-1.5 rounded bg-[#141923] border text-xs space-y-1 transition-colors ${
                    isIsolated ? 'border-emerald-500/70' : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={seg.name}
                      onChange={(e) => onSegRename(seg.id, e.target.value)}
                      aria-label={`Nombre de estructura ${seg.id}`}
                      className="flex-1 min-w-0 bg-transparent text-slate-200 text-xs font-medium focus:outline-none focus:bg-slate-900/80 rounded px-1 -ml-1 truncate"
                    />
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
                      <Focus className="w-3.5 h-3.5" />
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
                      {seg.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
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
                  <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                    <span>{seg.volumeMl < 10 ? seg.volumeMl.toFixed(2) : seg.volumeMl.toFixed(1)} mL</span>
                    <span aria-hidden="true">·</span>
                    <span>{Math.round(seg.meanHU)} HU</span>
                    <input
                      type="range"
                      min={15}
                      max={100}
                      value={Math.round(seg.opacity * 100)}
                      onChange={(e) => onSegOpacityChange(seg.id, Number(e.target.value) / 100)}
                      title="Opacidad 3D de esta estructura"
                      className="ml-auto w-16 clinical-range"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            {!enabled3D ? (
              <button
                type="button"
                onClick={onEnable3D}
                className="text-[11px] font-semibold text-amber-400 hover:text-amber-300 underline"
              >
                Ver aislados en 3D
              </button>
            ) : (
              <span className="text-[10.5px] text-slate-500">
                Oculta el ojo para sustraer hueso/costillas
              </span>
            )}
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
