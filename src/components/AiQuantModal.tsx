import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Cpu, Crosshair, Play, Square, X } from 'lucide-react';
import type { AiInferenceFinding, SegmentItem, VolumeData } from '../types/dicom';
import {
  AI_CLINICAL_DISCLAIMER,
  listAiQuantPlugins,
  loadEnabledAiPluginIds,
  runAiPluginSafely,
  saveEnabledAiPluginIds
} from '../utils/aiQuantification';
import { recordPerfMetric } from '../utils/perfMonitor';

interface AiQuantModalProps {
  open: boolean;
  volume: VolumeData;
  maskData: Uint8Array | null;
  segments: SegmentItem[];
  findings: AiInferenceFinding[];
  onChangeFindings: (findings: AiInferenceFinding[]) => void;
  onJumpToVoxel: (pt: { x: number; y: number; z: number }) => void;
  onAudit: (action: string, detail: string) => void;
  onClose: () => void;
}

export const AiQuantModal: React.FC<AiQuantModalProps> = ({
  open,
  volume,
  maskData,
  segments,
  findings,
  onChangeFindings,
  onJumpToVoxel,
  onAudit,
  onClose
}) => {
  const plugins = useMemo(() => listAiQuantPlugins(), []);
  const [enabledIds, setEnabledIds] = useState<string[]>(() => loadEnabledAiPluginIds());
  const [selectedSegId, setSelectedSegId] = useState<number>(0); // 0 = full volume
  const [thresholdHU, setThresholdHU] = useState<number>(130);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const togglePlugin = (id: string) => {
    const next = enabledIds.includes(id)
      ? enabledIds.filter((x) => x !== id)
      : [...enabledIds, id];
    setEnabledIds(next);
    saveEnabledAiPluginIds(next);
  };

  const handleRun = async (pluginId: string) => {
    if (runningId === pluginId) {
      abortRef.current?.abort();
      return;
    }
    const plugin = plugins.find((p) => p.id === pluginId);
    if (!plugin) return;

    // Seamless 1-click opt-in if user explicitly triggers execution
    if (!enabledIds.includes(pluginId)) {
      const next = [...enabledIds, pluginId];
      setEnabledIds(next);
      saveEnabledAiPluginIds(next);
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunningId(pluginId);
    setError(null);
    setSummary(null);
    setProgressMsg('Iniciando análisis…');

    const t0 = performance.now();
    const targetSeg = segments.find((s) => s.id === selectedSegId);
    const res = await runAiPluginSafely(
      plugin,
      {
        volume,
        maskData: selectedSegId > 0 && maskData ? maskData : undefined,
        segmentId: selectedSegId > 0 ? selectedSegId : undefined,
        segmentName: targetSeg?.name,
        thresholdHU,
        signal: ctrl.signal,
        onProgress: (pct, msg) => setProgressMsg(`${pct}% — ${msg}`)
      },
      onAudit
    );
    recordPerfMetric('aiQuantMs', performance.now() - t0, plugin.id);

    setRunningId(null);
    setProgressMsg(null);
    if (!res.ok) {
      setError(`Plugin aislado sin afectar al visor: ${res.error}`);
      return;
    }
    setSummary(res.summaryText);
    onChangeFindings(res.findings);
  };

  const handleCopyFindings = async () => {
    if (findings.length === 0 && !summary) return;
    const text = [
      summary ?? '',
      ...findings.map(
        (f) =>
          `- ${f.category}: ${f.label}${
            typeof f.volumeMl === 'number' ? ` (${f.volumeMl.toFixed(3)} mL)` : ''
          }`
      )
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('No se pudo copiar al portapapeles.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cuantificación automática local"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#D2CCBE] bg-[#FBFAF6] text-[#191C24] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#DEDAD0] bg-[#F5F2EB] px-4 py-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#24406F]" />
            <div>
              <h2 className="text-sm font-semibold">Cuantificación automática local</h2>
              <p className="text-[11px] text-[#6A6E78]">
                Histograma HU, score de calcio Agatston y detección determinista de nódulos en local
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#6A6E78] hover:bg-[#E7E3D9]"
            aria-label="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mandatory clinical disclaimer */}
        <div className="flex items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-[11.5px] font-medium text-amber-950">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          {AI_CLINICAL_DISCLAIMER}
        </div>

        <div className="flex-1 overflow-y-auto p-4 text-xs space-y-4">
          {/* Scope controls */}
          <div className="flex flex-wrap items-center gap-3 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-2.5">
            <label className="flex items-center gap-1.5 text-[11px]">
              <span className="font-medium">Región objetivo:</span>
              <select
                value={selectedSegId}
                onChange={(e) => setSelectedSegId(Number(e.target.value))}
                className="rounded border border-[#D2CCBE] bg-white px-2 py-1"
              >
                <option value={0}>Volumen completo ({volume.nx}×{volume.ny}×{volume.nz})</option>
                {segments
                  .filter((s) => s.voxelCount > 0)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Segmento: {s.name} ({s.volumeMl.toFixed(2)} mL)
                    </option>
                  ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-[11px]">
              <span className="font-medium">Umbral calcio (HU):</span>
              <input
                type="number"
                min={50}
                max={1000}
                step={10}
                value={thresholdHU}
                onChange={(e) => setThresholdHU(Number(e.target.value) || 130)}
                className="w-20 rounded border border-[#D2CCBE] bg-white px-2 py-1 font-mono"
              />
            </label>
          </div>

          {/* Registered plugins */}
          <div className="space-y-2">
            {plugins.map((pl) => {
              const isEnabled = enabledIds.includes(pl.id);
              const isRunning = runningId === pl.id;
              return (
                <div
                  key={pl.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#DEDAD0] bg-[#F6F3EC] p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 font-semibold text-[#191C24] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          onChange={() => togglePlugin(pl.id)}
                        />
                        {pl.name}
                      </label>
                      <span className="rounded border border-[#D2CCBE] bg-[#FBFAF6] px-1.5 py-0.5 font-mono text-[10px] text-[#3A3D45]">
                        v{pl.version} · {pl.kind === 'deterministic-local' ? 'Determinista local' : 'HTTP externo'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6A6E78]">{pl.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRun(pl.id)}
                    className={`inline-flex items-center gap-1 rounded px-3 py-1.5 text-[11px] font-medium text-white ${
                      isRunning ? 'bg-amber-700 hover:bg-amber-800' : 'bg-[#24406F] hover:bg-[#2E4F80]'
                    }`}
                  >
                    {isRunning ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    {isRunning ? 'Cancelar' : isEnabled ? 'Ejecutar' : 'Activar y ejecutar'}
                  </button>
                </div>
              );
            })}
          </div>

          {progressMsg && (
            <div className="rounded border border-[#DEDAD0] bg-[#EEF2F7] px-3 py-2 text-[11px] text-[#24406F]">
              {progressMsg}
            </div>
          )}
          {error && (
            <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-800">
              {error}
            </div>
          )}
          {summary && (
            <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-950">
              {summary}
            </div>
          )}

          {/* Reviewable findings */}
          {findings.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#24406F]">
                  Hallazgos para revisión humana ({findings.length})
                </h3>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleCopyFindings()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#24406F] hover:underline"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Copiado' : 'Copiar hallazgos'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeFindings([])}
                    className="text-[11px] text-[#6A6E78] hover:text-red-700"
                  >
                    Limpiar resultados
                  </button>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-[#DEDAD0] rounded border border-[#DEDAD0] bg-white">
                {findings.map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
                    <div>
                      <span className="font-semibold text-[#191C24]">{f.category}:</span>{' '}
                      <span className="text-[#3A3D45]">{f.label}</span>
                      {typeof f.volumeMl === 'number' && (
                        <span className="ml-2 font-mono text-[10px] text-[#6A6E78]">
                          ({f.volumeMl.toFixed(3)} mL)
                        </span>
                      )}
                    </div>
                    {f.voxel && (
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToVoxel(f.voxel!);
                          onClose();
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-[#24406F] px-2 py-0.5 text-[10.5px] text-[#24406F] hover:bg-[#EEF2F7]"
                      >
                        <Crosshair className="h-3 w-3" /> Ir ({f.voxel.x},{f.voxel.y},{f.voxel.z + 1})
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
