import React from 'react';
import {
  AppWindow,
  Columns2,
  ExternalLink,
  Film,
  FolderPlus,
  Fullscreen,
  Grid2x2,
  Link2,
  Link2Off,
  Pause,
  Play,
  Plus,
  Square,
  X
} from 'lucide-react';
import type { StudyWindowSnapshot, WindowArrangementMode } from '../types/dicom';
import type { DetachedWindowSummary } from '../utils/detachedWindowBridge';

interface StudyWorkspaceBarProps {
  windows: StudyWindowSnapshot[];
  activeWindowId: string | null;
  windowMode: WindowArrangementMode;
  syncMultiScroll: boolean;
  anonymize: boolean;
  onSelectWindow: (id: string) => void;
  onCloseWindow: (id: string) => void;
  onNewWindowFiles: () => void;
  onNewWindowFolder: () => void;
  onWindowModeChange: (mode: WindowArrangementMode) => void;
  onToggleSyncScroll: () => void;
  onCascadeFloating?: () => void;
  onDetachWindow?: (id: string) => void;
  onDetachActiveView?: () => void;
  onToggleActiveFullscreen?: () => void;
  activeViewLabel?: string;
  detachedWindows?: DetachedWindowSummary[];
  onFocusDetachedWindow?: (channelId: string) => void;
  onCloseDetachedWindow?: (channelId: string) => void;
  cine4DInfo?: {
    playing: boolean;
    phaseIdx: number;
    totalPhases: number;
    fps: number;
    onTogglePlay: () => void;
    onOpen4D: () => void;
  } | null;
}

export const StudyWorkspaceBar: React.FC<StudyWorkspaceBarProps> = ({
  windows,
  activeWindowId,
  windowMode,
  syncMultiScroll,
  anonymize,
  onSelectWindow,
  onCloseWindow,
  onNewWindowFiles,
  onNewWindowFolder,
  onWindowModeChange,
  onToggleSyncScroll,
  onCascadeFloating,
  onDetachWindow,
  onDetachActiveView,
  onToggleActiveFullscreen,
  activeViewLabel,
  detachedWindows = [],
  onFocusDetachedWindow,
  onCloseDetachedWindow,
  cine4DInfo
}) => {
  if (windows.length === 0 && detachedWindows.length === 0) return null;

  const modes: Array<{ id: WindowArrangementMode; label: string; title: string; icon: React.ReactNode }> = [
    {
      id: 'tabs',
      label: 'Pestaña',
      title: 'Mostrar estudio activo a pantalla completa (MPR + 3D)',
      icon: <Square className="w-3 h-3" />
    },
    {
      id: 'tile-1x2',
      label: '1×2',
      title: 'Mosaico de 2 estudios lado a lado',
      icon: <Columns2 className="w-3 h-3" />
    },
    {
      id: 'tile-2x2',
      label: '2×2',
      title: 'Cuadrícula de hasta 4 estudios simultáneos',
      icon: <Grid2x2 className="w-3 h-3" />
    },
    {
      id: 'floating',
      label: 'Ventanas',
      title: 'Subventanas flotantes arrastrables y redimensionables (estilo MDI)',
      icon: <AppWindow className="w-3 h-3" />
    }
  ];

  return (
    <div className="flex items-center gap-1.5 px-2 py-1 bg-[#EAE6DC] border-b border-[#D4CFC2] shrink-0 overflow-x-auto select-none">
      {/* Open study tabs */}
      <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto">
        {windows.map((win, idx) => {
          const isActive = win.id === activeWindowId;
          const displayTitle = anonymize
            ? `Estudio ${idx + 1} (Anónimo)`
            : win.title || `Estudio ${idx + 1}`;
          return (
            <div
              key={win.id}
              onClick={() => onSelectWindow(win.id)}
              role="tab"
              aria-selected={isActive}
              title={`${displayTitle} · ${win.subtitle} (${win.loadedSeries.length} serie/s · ${win.volume.nz} cortes)`}
              className={`group flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-t-md border text-[12px] cursor-pointer max-w-[240px] shrink-0 transition-colors ${
                isActive
                  ? 'bg-[#FBFAF6] border-[#C6C0B2] border-b-[#FBFAF6] text-[#191C24] font-semibold shadow-sm'
                  : 'bg-[#F3F0E8]/75 border-transparent text-[#555963] hover:bg-[#FBFAF6]/80 hover:text-[#191C24]'
              }`}
            >
              <span
                className={`px-1 rounded font-mono text-[10px] font-bold shrink-0 ${
                  isActive ? 'bg-[#24406F] text-[#FBFAF6]' : 'bg-[#DEDAD0] text-[#3A3D45]'
                }`}
              >
                {win.modality || 'CT'}
              </span>
              <span className="truncate">{displayTitle}</span>
              <span className="font-mono text-[10px] text-[#7A7E88] shrink-0">
                {win.volume.nz}
              </span>
              {onDetachWindow && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDetachWindow(win.id);
                  }}
                  title="Sacar este estudio a ventana independiente fuera de la app"
                  className="p-0.5 rounded text-[#7A7E88] hover:text-[#24406F] hover:bg-[#EAE6DC] transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseWindow(win.id);
                }}
                title="Cerrar ventana de estudio"
                className="p-0.5 rounded text-[#7A7E88] hover:text-rose-700 hover:bg-rose-100/70 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        {/* Open additional study into a new window/tab */}
        <button
          type="button"
          onClick={onNewWindowFiles}
          title="Abrir archivo(s) DICOM en una nueva ventana sin cerrar los estudios actuales"
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed border-[#B8B2A4] bg-[#F6F3EC] text-[11.5px] font-medium text-[#24406F] hover:bg-[#FBFAF6] hover:border-[#24406F] whitespace-nowrap shrink-0 transition-colors"
        >
          <Plus className="w-3 h-3" />
          <span>Nuevo estudio</span>
        </button>
        <button
          type="button"
          onClick={onNewWindowFolder}
          title="Abrir carpeta DICOM en una nueva ventana"
          className="inline-flex items-center gap-1 px-1.5 py-1 rounded border border-[#D4CFC2] bg-[#F6F3EC] text-[11.5px] text-[#3A3D45] hover:bg-[#FBFAF6] hover:text-[#24406F] whitespace-nowrap shrink-0 transition-colors"
        >
          <FolderPlus className="w-3 h-3" />
        </button>
      </div>

      {/* Multi-window controls */}
      <div className="flex items-center gap-1 shrink-0 pl-2 border-l border-[#D4CFC2]">
        {cine4DInfo && cine4DInfo.totalPhases >= 2 && (
          <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#24406F]/50 bg-[#24406F]/10 text-[#24406F] text-[11px] font-mono font-semibold whitespace-nowrap">
            <button
              type="button"
              onClick={cine4DInfo.onTogglePlay}
              title={cine4DInfo.playing ? 'Pausar cine 4D' : 'Reanudar cine 4D'}
              className="inline-flex items-center gap-1 hover:text-[#191C24]"
            >
              {cine4DInfo.playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>
                4D {Math.min(cine4DInfo.phaseIdx + 1, cine4DInfo.totalPhases)}/{cine4DInfo.totalPhases}
              </span>
            </button>
            <button
              type="button"
              onClick={cine4DInfo.onOpen4D}
              title="Configurar fases y velocidad 4D"
              className="p-0.5 rounded hover:bg-[#24406F]/15"
            >
              <Film className="w-3 h-3" />
            </button>
          </div>
        )}

        {windowMode !== 'tabs' && windows.length > 1 && (
          <button
            type="button"
            onClick={onToggleSyncScroll}
            title={
              syncMultiScroll
                ? 'Scroll sincronizado entre ventanas activado'
                : 'Sincronizar desplazamiento de cortes entre estudios abiertos'
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11.5px] font-medium whitespace-nowrap transition-colors ${
              syncMultiScroll
                ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#24406F]'
                : 'bg-[#F6F3EC] border-[#D4CFC2] text-[#6A6E78] hover:text-[#191C24]'
            }`}
          >
            {syncMultiScroll ? <Link2 className="w-3 h-3" /> : <Link2Off className="w-3 h-3" />}
            <span>Sync</span>
          </button>
        )}

        {windowMode === 'floating' && onCascadeFloating && windows.length > 1 && (
          <button
            type="button"
            onClick={onCascadeFloating}
            title="Ordenar ventanas flotantes en cascada"
            className="px-2 py-1 rounded border border-[#D4CFC2] bg-[#F6F3EC] text-[11.5px] text-[#3A3D45] hover:bg-[#FBFAF6] whitespace-nowrap"
          >
            Cascada
          </button>
        )}

        <div className="inline-flex items-center rounded border border-[#D4CFC2] bg-[#F6F3EC] p-0.5">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onWindowModeChange(m.id)}
              title={m.title}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                windowMode === m.id
                  ? 'bg-[#24406F] text-[#FBFAF6]'
                  : 'text-[#555963] hover:text-[#191C24]'
              }`}
            >
              {m.icon}
              <span className="hidden sm:inline">{m.label}</span>
            </button>
          ))}
        </div>

        {(onDetachActiveView || onToggleActiveFullscreen) && (
          <div className="inline-flex items-center gap-1 pl-1 border-l border-[#D4CFC2]">
            {onDetachActiveView && (
              <button
                type="button"
                onClick={onDetachActiveView}
                title={`Sacar vista ${activeViewLabel ?? 'activa'} a una ventana independiente fuera de la app`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D4CFC2] bg-[#F6F3EC] text-[11.5px] font-medium text-[#24406F] hover:bg-[#FBFAF6] hover:border-[#24406F] whitespace-nowrap transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span className="hidden md:inline">Sacar {activeViewLabel ?? 'vista'}</span>
              </button>
            )}
            {onToggleActiveFullscreen && (
              <button
                type="button"
                onClick={onToggleActiveFullscreen}
                title={`Abrir vista ${activeViewLabel ?? 'activa'} en pantalla completa (Esc para salir)`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D4CFC2] bg-[#F6F3EC] text-[11.5px] font-medium text-[#3A3D45] hover:bg-[#FBFAF6] hover:text-[#24406F] hover:border-[#24406F] whitespace-nowrap transition-colors"
              >
                <Fullscreen className="w-3 h-3" />
                <span className="hidden lg:inline">Pantalla completa</span>
              </button>
            )}
          </div>
        )}

        {detachedWindows.length > 0 && (
          <div className="inline-flex items-center gap-1 pl-1.5 border-l border-[#D4CFC2]">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#555963] whitespace-nowrap">
              Externas ({detachedWindows.length}):
            </span>
            {detachedWindows.map((dw) => (
              <div
                key={dw.channelId}
                className="inline-flex items-center gap-0.5 pl-1.5 pr-0.5 py-0.5 rounded border border-[#24406F]/40 bg-[#FBFAF6] text-[11px] text-[#24406F] shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => onFocusDetachedWindow?.(dw.channelId)}
                  title={`Traer al frente ventana "${dw.title}"`}
                  className="font-medium hover:underline truncate max-w-[120px]"
                >
                  {dw.view === 'volume'
                    ? '3D'
                    : dw.kind === 'study'
                      ? dw.title
                      : dw.view.charAt(0).toUpperCase() + dw.view.slice(1)}
                </button>
                <button
                  type="button"
                  onClick={() => onCloseDetachedWindow?.(dw.channelId)}
                  title="Cerrar esta ventana externa"
                  className="p-0.5 rounded text-[#7A7E88] hover:text-rose-700 hover:bg-rose-100/70"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
