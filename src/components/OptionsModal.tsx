import React, { useState } from 'react';
import {
  BookOpen,
  Box,
  Check,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Keyboard,
  Layers,
  Mail,
  MessageCircle,
  PanelLeft,
  Plus,
  RotateCcw,
  Scan,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X
} from 'lucide-react';
import type { PhantomId } from '../dicom/phantoms';
import type {
  AuditLogEntry,
  InterpolationMode,
  RoiShape,
  WindowPresetItem
} from '../types/dicom';
import {
  SIDEBAR_WIDTH_PX,
  type AppPreferences,
  type SidebarWidthPreset
} from '../utils/preferences';
import {
  FEATURE_MODULES,
  getAiPlugins,
  isModuleEnabled
} from '../utils/storagePersistence';

export type OptionsModalTab =
  | 'preferences'
  | 'interface'
  | 'performance'
  | 'modules'
  | 'shortcuts'
  | 'guide'
  | 'credits';

interface OptionsModalProps {
  open: boolean;
  activeTab: OptionsModalTab;
  prefs: AppPreferences;
  customPresets?: WindowPresetItem[];
  onSaveCustomPresets?: (presets: WindowPresetItem[]) => void;
  auditLog?: AuditLogEntry[];
  onClearAuditLog?: () => void;
  onTabChange: (tab: OptionsModalTab) => void;
  onUpdatePrefs: (patch: Partial<AppPreferences>) => void;
  onResetPrefs: () => void;
  onToggleFocusMode: () => void;
  isFocusMode: boolean;
  onClose: () => void;
}

interface ContactChannel {
  id: string;
  platform: string;
  handle: string;
  copyValue: string;
  href: string;
  note: string;
  icon: React.ReactNode;
}

const AUTHOR_CHANNELS: ContactChannel[] = [
  {
    id: 'whatsapp',
    platform: 'WhatsApp',
    handle: '+53 53646832',
    copyValue: '+5353646832',
    href: 'https://wa.me/5353646832',
    note: 'Contacto directo, soporte y coordinación de donaciones',
    icon: <MessageCircle className="w-4 h-4 text-[#0E8A63]" />
  },
  {
    id: 'facebook',
    platform: 'Facebook',
    handle: 'Reynel Busto',
    copyValue: 'Reynel Busto',
    href: 'https://www.facebook.com/search/top?q=Reynel%20Busto',
    note: 'Perfil personal y mensajes directos',
    icon: (
      <svg className="w-4 h-4 text-[#2F7396]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M13.5 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1v2.1H7.6v3h2.6V21h3.3Z" />
      </svg>
    )
  },
  {
    id: 'instagram',
    platform: 'Instagram',
    handle: '@reynelbusto',
    copyValue: '@reynelbusto',
    href: 'https://www.instagram.com/reynelbusto/',
    note: 'Novedades, capturas y mensaje directo',
    icon: (
      <svg className="w-4 h-4 text-[#B84A78]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
        <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none" />
      </svg>
    )
  },
  {
    id: 'email',
    platform: 'Correo electrónico',
    handle: 'reynelbusto@gmail.com',
    copyValue: 'reynelbusto@gmail.com',
    href: 'mailto:reynelbusto@gmail.com?subject=Apoyo%20a%20Visor%20de%20Tomograf%C3%ADa',
    note: 'Consultas técnicas, sugerencias y donaciones',
    icon: <Mail className="w-4 h-4 text-[#9A6A1E]" />
  }
];

const SHORTCUT_GROUPS: Array<{ title: string; rows: Array<{ keys: string; desc: string }> }> = [
  {
    title: 'Archivo y aplicación',
    rows: [
      { keys: 'Ctrl + O', desc: 'Abrir archivos DICOM o archivo .zip' },
      { keys: 'Ctrl + Shift + O', desc: 'Abrir carpeta DICOM completa' },
      { keys: 'Ctrl + I', desc: 'Inspector de metadatos DICOM' },
      { keys: 'Ctrl + S', desc: 'Guardar PNG de la vista activa' },
      { keys: 'Ctrl + E', desc: 'Exportar informe y capturas' },
      { keys: 'Ctrl + ,', desc: 'Abrir Opciones y preferencias' },
      { keys: 'F1', desc: 'Mostrar atajos de teclado' }
    ]
  },
  {
    title: 'Ventanas, paneles y vistas',
    rows: [
      { keys: 'Ctrl + B', desc: 'Mostrar / ocultar panel izquierdo' },
      { keys: 'Ctrl + J', desc: 'Mostrar / ocultar panel derecho' },
      { keys: 'F', desc: 'Modo visor protagonista (oculta ambos paneles)' },
      { keys: 'F11', desc: 'Activar / salir de pantalla completa' },
      { keys: '1 / 2 / 3 / 4', desc: 'Distribución 1×3, 2×2+3D, 3+1 y Solo 3D' },
      { keys: 'Ctrl + 3', desc: 'Encender / apagar motor 3D WebGL2' },
      { keys: 'Doble clic', desc: 'Ampliar o restaurar cualquier vista' },
      { keys: 'Esc', desc: 'Cerrar diálogo, salir de tijera 3D o restaurar rejilla' }
    ]
  },
  {
    title: 'Herramientas 2D y navegación',
    rows: [
      { keys: 'Q / W / M / G', desc: 'Explorar, Ventana, Regla, Ángulo' },
      { keys: 'O / U / P / S', desc: 'ROI Elipse, ROI Rect, Sonda HU, Aislar órgano' },
      { keys: 'D / Z', desc: 'Desplazar (Pan) y Zoom' },
      { keys: 'Rueda / Flechas', desc: 'Avanzar o retroceder cortes (Shift = ×5)' },
      { keys: 'Ctrl + Rueda', desc: 'Zoom sobre el corte activo' },
      { keys: 'Clic derecho + arrastrar', desc: 'Ajustar ventana WW / WL rápidamente' },
      { keys: 'Botón central', desc: 'Desplazar imagen (Pan) en cualquier modo' },
      { keys: 'Espacio', desc: 'Reproducir / pausar Cine (o giro 3D)' }
    ]
  },
  {
    title: 'Imagen y edición',
    rows: [
      { keys: 'A', desc: 'Ventana automática (Auto HU)' },
      { keys: 'I', desc: 'Invertir escala de grises' },
      { keys: 'L', desc: 'Mostrar / ocultar líneas MPR' },
      { keys: 'H / V / T', desc: 'Voltear horiz., voltear vert., rotar 90°' },
      { keys: 'Ctrl + Z', desc: 'Deshacer último recorte de tijera 3D' },
      { keys: 'R', desc: 'Restablecer todas las vistas y parámetros' }
    ]
  }
];

const NAV_TABS: Array<{ id: OptionsModalTab; label: string; icon: React.ReactNode }> = [
  { id: 'preferences', label: 'Preferencias', icon: <SlidersHorizontal className="w-4 h-4" /> },
  { id: 'interface', label: 'Interfaz y paneles', icon: <PanelLeft className="w-4 h-4" /> },
  { id: 'performance', label: 'Motor 3D', icon: <Box className="w-4 h-4" /> },
  { id: 'modules', label: 'Módulos y auditoría', icon: <Layers className="w-4 h-4" /> },
  { id: 'shortcuts', label: 'Atajos de teclado', icon: <Keyboard className="w-4 h-4" /> },
  { id: 'guide', label: 'Guía rápida', icon: <BookOpen className="w-4 h-4" /> },
  { id: 'credits', label: 'Créditos y donaciones', icon: <Heart className="w-4 h-4" /> }
];

const ToggleRow: React.FC<{
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ title, description, checked, onChange }) => (
  <label className="flex items-start justify-between gap-4 py-2.5 border-b border-[#DEDAD0]/75 last:border-b-0 cursor-pointer">
    <div className="space-y-0.5">
      <div className="text-sm font-medium text-[#2A2D35]">{title}</div>
      <div className="text-[13px] text-[#6A6E78] leading-relaxed">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`mt-0.5 relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
        checked
          ? 'bg-[#24406F]/80 border-[#2E4F80]'
          : 'bg-[#E4E0D5] border-[#D2CCBE]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  </label>
);

export const OptionsModal: React.FC<OptionsModalProps> = ({
  open,
  activeTab,
  prefs,
  customPresets = [],
  onSaveCustomPresets,
  auditLog = [],
  onClearAuditLog,
  onTabChange,
  onUpdatePrefs,
  onResetPrefs,
  onToggleFocusMode,
  isFocusMode,
  onClose
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [newPresetWW, setNewPresetWW] = useState('400');
  const [newPresetWL, setNewPresetWL] = useState('40');

  if (!open) return null;

  const handleAddCustomPreset = () => {
    if (!onSaveCustomPresets) return;
    const label = newPresetLabel.trim();
    const wwVal = Math.max(1, Math.min(8000, Math.round(Number(newPresetWW) || 400)));
    const wlVal = Math.max(-2000, Math.min(4000, Math.round(Number(newPresetWL) || 40)));
    if (!label) return;
    const id = `custom_${Date.now()}`;
    onSaveCustomPresets([
      ...customPresets,
      { id, label: label.slice(0, 24), ww: wwVal, wl: wlVal, isCustom: true }
    ]);
    setNewPresetLabel('');
  };

  const handleExportAuditJson = () => {
    const blob = new Blob([JSON.stringify(auditLog, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditoria-visor-dicom-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // Fallback copy via temporary input if clipboard API is unavailable
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Opciones, créditos y ayuda"
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col bg-[#FBFAF6] border border-[#D2CCBE]/85 rounded-lg overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-[#DEDAD0] bg-[#F8F5EF] shrink-0">
          <div className="flex items-center gap-2.5">
            <Scan className="w-4 h-4 text-[#2E4F80]" />
            <h2 className="text-[15px] font-semibold text-[#191C24]">
              Opciones · Visor de Tomografía
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5] transition-colors"
            aria-label="Cerrar opciones"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body split: left sidebar nav + right content */}
        <div className="flex-1 flex flex-col sm:flex-row min-h-0">
          <nav
            aria-label="Secciones de opciones"
            className="sm:w-52 shrink-0 bg-[#F8F5EF] border-b sm:border-b-0 sm:border-r border-[#DEDAD0] p-2 flex sm:flex-col gap-1 overflow-x-auto"
          >
            {NAV_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange(t.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-left transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#24406F]/15 text-[#5E77A0] border border-[#24406F]/40'
                      : 'text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/60 border border-transparent'
                  }`}
                >
                  <span className={active ? 'text-[#2E4F80]' : 'text-[#8A8C92]'}>{t.icon}</span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-5">
            {activeTab === 'preferences' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#191C24]">Preferencias del visor</h3>
                  <p className="text-sm text-[#6A6E78] mt-0.5">
                    Los cambios se guardan localmente en este equipo.
                  </p>
                </div>

                <div className="space-y-3 border-t border-[#DEDAD0] pt-3">
                  <div className="flex items-center justify-between gap-4 py-1">
                    <div>
                      <div className="text-sm font-medium text-[#2A2D35]">Estudio de prueba al iniciar</div>
                      <div className="text-[13px] text-[#6A6E78]">
                        Fantoma anatómico cargado antes de abrir un DICOM real.
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {(
                        [
                          { id: 'craneo', label: 'Cráneo' },
                          { id: 'torax', label: 'Tórax' },
                          { id: 'abdomen', label: 'Abdomen' }
                        ] as Array<{ id: PhantomId; label: string }>
                      ).map((ph) => (
                        <button
                          key={ph.id}
                          type="button"
                          onClick={() => onUpdatePrefs({ defaultPhantom: ph.id })}
                          className={`px-2.5 py-1 rounded text-[13px] font-medium border transition-colors ${
                            prefs.defaultPhantom === ph.id
                              ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
                              : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                          }`}
                        >
                          {ph.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 py-1 border-t border-[#DEDAD0]/75 pt-3">
                    <div>
                      <div className="text-sm font-medium text-[#2A2D35]">Forma de ROI predeterminada</div>
                      <div className="text-[13px] text-[#6A6E78]">
                        Geometría activa al seleccionar la herramienta ROI.
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          { id: 'ellipse', label: 'Elíptica' },
                          { id: 'rect', label: 'Rectangular' },
                          { id: 'circle', label: 'Circular' },
                          { id: 'polygon', label: 'Poligonal' }
                        ] as Array<{ id: RoiShape; label: string }>
                      ).map((sh) => (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => onUpdatePrefs({ defaultRoiShape: sh.id })}
                          className={`px-2 py-1 rounded text-[13px] font-medium border transition-colors ${
                            prefs.defaultRoiShape === sh.id
                              ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
                              : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                          }`}
                        >
                          {sh.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-1 border-t border-[#DEDAD0]/75 pt-3">
                    <div>
                      <div className="text-sm font-medium text-[#2A2D35]">Interpolación MPR predeterminada</div>
                      <div className="text-[13px] text-[#6A6E78]">
                        Suavizado bilineal/trilineal frente a píxel exacto (vecino más cercano).
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {(
                        [
                          { id: 'linear', label: 'Lineal' },
                          { id: 'nearest', label: 'Vecino' }
                        ] as Array<{ id: InterpolationMode; label: string }>
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => onUpdatePrefs({ defaultInterpolation: mode.id })}
                          className={`px-2.5 py-1 rounded text-[13px] font-medium border transition-colors ${
                            prefs.defaultInterpolation === mode.id
                              ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
                              : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[#DEDAD0]/75 pt-3">
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium text-[#2A2D35]">Calibración física del monitor (1:1 mm)</span>
                      <span className="font-mono text-[#2E4F80]">{prefs.monitorDpi} DPI</span>
                    </div>
                    <input
                      type="range"
                      min={60}
                      max={320}
                      step={2}
                      value={prefs.monitorDpi}
                      onChange={(e) => onUpdatePrefs({ monitorDpi: Number(e.target.value) })}
                      className="w-full clinical-range"
                    />
                    <div className="text-[12.5px] text-[#8A8C92] mt-0.5">
                      Referencia típica: 96 DPI (escritorio estándar), 110–140 DPI (portátil FHD/QHD), 160–220 DPI (HiDPI).
                    </div>
                  </div>

                  <div className="border-t border-[#DEDAD0]/75 pt-3">
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium text-[#2A2D35]">Velocidad de Cine inicial</span>
                      <span className="font-mono text-[#2E4F80]">{prefs.defaultCineFps} fps</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={30}
                      value={prefs.defaultCineFps}
                      onChange={(e) => onUpdatePrefs({ defaultCineFps: Number(e.target.value) })}
                      className="w-full clinical-range"
                    />
                  </div>
                </div>

                <div className="border-t border-[#DEDAD0] pt-1">
                  <ToggleRow
                    title="Anonimizar datos del paciente (PHI) al iniciar"
                    description="Enmascara nombre, ID, fechas y etiquetas sensibles en pantalla, inspector DICOM y exportaciones."
                    checked={prefs.anonymizeByDefault}
                    onChange={(v) => onUpdatePrefs({ anonymizeByDefault: v })}
                  />
                  <ToggleRow
                    title="Mostrar anotaciones de esquina y orientación"
                    description="Muestra letras anatómicas (A, P, R, L, H, F), WW/WL, matriz y zoom en los cortes 2D."
                    checked={prefs.showViewportOverlays}
                    onChange={(v) => onUpdatePrefs({ showViewportOverlays: v })}
                  />
                  <ToggleRow
                    title="Líneas de referencia MPR activas al abrir"
                    description="Dibuja la cruz sincronizada entre Axial, Coronal y Sagital."
                    checked={prefs.showCrosshairsDefault}
                    onChange={(v) => onUpdatePrefs({ showCrosshairsDefault: v })}
                  />
                  <ToggleRow
                    title="Contornos de segmentación 2D activos"
                    description="Superpone el tinte y borde de 1 px de los órganos aislados sobre los cortes."
                    checked={prefs.showSegOverlay2DDefault}
                    onChange={(v) => onUpdatePrefs({ showSegOverlay2DDefault: v })}
                  />
                </div>

                {onSaveCustomPresets && (
                  <div className="border-t border-[#DEDAD0] pt-3 space-y-2.5">
                    <div>
                      <div className="text-sm font-semibold text-[#2A2D35]">
                        Presets personalizados de ventana HU (WW / WL)
                      </div>
                      <div className="text-[13px] text-[#6A6E78]">
                        Se añaden al panel izquierdo y al menú Imagen → Ventana HU.
                      </div>
                    </div>
                    <div className="grid grid-cols-[1fr_76px_76px_auto] gap-1.5">
                      <input
                        type="text"
                        value={newPresetLabel}
                        onChange={(e) => setNewPresetLabel(e.target.value)}
                        placeholder="Nombre (ej. Litiasis)"
                        className="px-2 py-1.5 text-sm bg-[#F6F3EC] border border-[#D2CCBE] rounded text-[#191C24] placeholder:text-[#A19F97]"
                      />
                      <input
                        type="number"
                        value={newPresetWW}
                        onChange={(e) => setNewPresetWW(e.target.value)}
                        placeholder="WW"
                        aria-label="Ancho WW"
                        className="px-2 py-1.5 text-sm font-mono bg-[#F6F3EC] border border-[#D2CCBE] rounded text-[#191C24]"
                      />
                      <input
                        type="number"
                        value={newPresetWL}
                        onChange={(e) => setNewPresetWL(e.target.value)}
                        placeholder="WL"
                        aria-label="Nivel WL"
                        className="px-2 py-1.5 text-sm font-mono bg-[#F6F3EC] border border-[#D2CCBE] rounded text-[#191C24]"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomPreset}
                        disabled={!newPresetLabel.trim()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#24406F]/20 hover:bg-[#24406F]/30 disabled:opacity-40 border border-[#24406F]/50 text-sm font-medium text-[#5E77A0]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Añadir
                      </button>
                    </div>
                    {customPresets.length === 0 ? (
                      <div className="text-[13px] text-[#8A8C92]">
                        Aún no hay presets personalizados guardados.
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {customPresets.map((cp) => (
                          <div
                            key={cp.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#F6F3EC] border border-[#DEDAD0] text-sm"
                          >
                            <span className="text-[#2A2D35] font-medium truncate">{cp.label}</span>
                            <span className="font-mono text-[13px] text-[#3F5F8F] ml-auto">
                              WW {cp.ww} / WL {cp.wl}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onSaveCustomPresets(customPresets.filter((x) => x.id !== cp.id))
                              }
                              aria-label={`Eliminar preset ${cp.label}`}
                              className="p-1 text-[#8A8C92] hover:text-[#B44343]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'interface' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#191C24]">Interfaz y paneles</h3>
                  <p className="text-sm text-[#6A6E78] mt-0.5">
                    Oculta los paneles laterales para dar todo el protagonismo a las imágenes.
                  </p>
                </div>

                <div className="border-t border-[#DEDAD0] pt-1">
                  <ToggleRow
                    title="Panel izquierdo (Estudio, Ventana y MPR)"
                    description="Atajo rápido: Ctrl + B"
                    checked={prefs.showLeftPanel}
                    onChange={(v) => onUpdatePrefs({ showLeftPanel: v })}
                  />
                  <ToggleRow
                    title="Panel derecho (3D, Aislamiento y Mediciones)"
                    description="Atajo rápido: Ctrl + J"
                    checked={prefs.showRightPanel}
                    onChange={(v) => onUpdatePrefs({ showRightPanel: v })}
                  />
                  <ToggleRow
                    title="Barra de herramientas rápida"
                    description="Muestra iconos de acceso directo debajo del menú superior."
                    checked={prefs.showToolbar}
                    onChange={(v) => onUpdatePrefs({ showToolbar: v })}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-[#DEDAD0] pt-3">
                  <div>
                    <div className="text-sm font-medium text-[#2A2D35]">Ancho de paneles laterales</div>
                    <div className="text-[13px] text-[#6A6E78]">
                      Se aplica en pantallas de escritorio.
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {(['compact', 'standard', 'wide'] as SidebarWidthPreset[]).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onUpdatePrefs({ sidebarWidth: w })}
                        className={`px-2.5 py-1 rounded text-[13px] font-medium border transition-colors ${
                          prefs.sidebarWidth === w
                            ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
                            : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                        }`}
                      >
                        {SIDEBAR_WIDTH_PX[w].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={onToggleFocusMode}
                    className="px-3.5 py-2 rounded-md border border-[#24406F]/50 bg-[#24406F]/15 hover:bg-[#24406F]/25 text-sm font-medium text-[#5E77A0] transition-colors"
                  >
                    {isFocusMode
                      ? 'Mostrar paneles laterales de nuevo'
                      : 'Activar modo visor protagonista (tecla F)'}
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'performance' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#191C24]">Motor 3D y rendimiento</h3>
                  <p className="text-sm text-[#6A6E78] mt-0.5">
                    Ajusta la carga en GPU y los valores iniciales de reconstrucción volumétrica.
                  </p>
                </div>

                <div className="border-t border-[#DEDAD0] pt-1">
                  <ToggleRow
                    title="Iniciar con motor 3D desactivado (recomendado)"
                    description="Abre en 1×3 MPR sin reservar memoria de GPU hasta que elijas una vista 3D."
                    checked={prefs.start3DDisabled}
                    onChange={(v) => onUpdatePrefs({ start3DDisabled: v })}
                  />
                  <ToggleRow
                    title="Raycasting HD activado"
                    description="Refina los pasos de muestreo al detener la cámara. Desactívalo en portátiles con GPU integrada."
                    checked={prefs.default3DHighQuality}
                    onChange={(v) => onUpdatePrefs({ default3DHighQuality: v })}
                  />
                  <ToggleRow
                    title="Planos MPR dentro del volumen 3D"
                    description="Muestra las referencias de corte sincronizadas en la reconstrucción."
                    checked={prefs.default3DCrosshairs}
                    onChange={(v) => onUpdatePrefs({ default3DCrosshairs: v })}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-[#DEDAD0] pt-3">
                  <div>
                    <div className="text-sm font-medium text-[#2A2D35]">Fondo de la vista 3D</div>
                    <div className="text-[13px] text-[#6A6E78]">Color base del lienzo WebGL2.</div>
                  </div>
                  <div className="flex gap-1">
                    {(
                      [
                        { id: 'black', label: 'Negro' },
                        { id: 'navy', label: 'Azul' },
                        { id: 'white', label: 'Blanco' }
                      ] as Array<{ id: 'black' | 'navy' | 'white'; label: string }>
                    ).map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => onUpdatePrefs({ default3DBgMode: bg.id })}
                        className={`px-2.5 py-1 rounded text-[13px] font-medium border transition-colors ${
                          prefs.default3DBgMode === bg.id
                            ? 'bg-[#A9662A]/15 border-[#A9662A]/60 text-[#8A5A12]'
                            : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78] hover:text-[#2A2D35]'
                        }`}
                      >
                        {bg.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[#DEDAD0] pt-3">
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-[#2A2D35]">Tolerancia HU inicial al aislar órganos</span>
                    <span className="font-mono text-[#0E8A63]">±{prefs.defaultSegToleranceHU} HU</span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={260}
                    step={2}
                    value={prefs.defaultSegToleranceHU}
                    onChange={(e) => onUpdatePrefs({ defaultSegToleranceHU: Number(e.target.value) })}
                    className="w-full clinical-range"
                  />
                </div>
              </div>
            )}

            {activeTab === 'modules' && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#191C24]">
                    Arquitectura modular, plugins y auditoría local
                  </h3>
                  <p className="text-sm text-[#6A6E78] mt-0.5">
                    Todos los módulos están desbloqueados en esta compilación local. No se ejecutan modelos IA simulados.
                  </p>
                </div>

                <div className="space-y-2 border-t border-[#DEDAD0] pt-3">
                  <div className="text-[13px] font-semibold uppercase tracking-wider text-[#2E4F80]">
                    Módulos por nivel ({FEATURE_MODULES.length})
                  </div>
                  <div className="divide-y divide-[#DEDAD0]/70 border border-[#DEDAD0] rounded-md overflow-hidden">
                    {FEATURE_MODULES.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-start justify-between gap-3 px-3 py-2 bg-[#F7F4EE] text-sm"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[#191C24]">{m.name}</span>
                            <span className="font-mono text-[12px] text-[#6A6E78]">{m.tier}</span>
                          </div>
                          <div className="text-[13px] text-[#6A6E78] mt-0.5">{m.description}</div>
                        </div>
                        <span
                          className={`font-mono text-[12px] shrink-0 ${
                            m.status === 'active' && isModuleEnabled(m.id)
                              ? 'text-[#0E8A63]'
                              : 'text-[#8A5A12]'
                          }`}
                        >
                          {m.status === 'active' ? 'Activo' : 'Interfaz'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 border-t border-[#DEDAD0] pt-3">
                  <div className="text-[13px] font-semibold uppercase tracking-wider text-[#3A3D45] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0E8A63]" />
                    Registro de plugins de asistencia IA externa
                  </div>
                  {(() => {
                    const plugins = getAiPlugins();
                    if (plugins.length === 0) {
                      return (
                        <div className="p-3 rounded-md bg-[#F7F4EE] border border-[#DEDAD0] text-[13px] text-[#6A6E78] leading-relaxed">
                          <strong className="text-[#2A2D35]">0 plugins externos cargados</strong> — sin
                          modelos simulados. La estación expone el contrato{' '}
                          <span className="font-mono text-[#3F5F8F]">registerAiPlugin()</span> para
                          acoplar motores externos validados sin alterar el visor.
                        </div>
                      );
                    }
                    return (
                      <div className="space-y-1">
                        {plugins.map((pl) => (
                          <div
                            key={pl.id}
                            className="flex items-center justify-between px-3 py-2 rounded bg-[#F7F4EE] border border-[#DEDAD0] text-sm"
                          >
                            <span className="text-[#2A2D35] font-medium">
                              {pl.name} v{pl.version}
                            </span>
                            <span className="font-mono text-[12px] text-[#8A5A12]">
                              {pl.regulatoryStatus}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-2 border-t border-[#DEDAD0] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold uppercase tracking-wider text-[#3A3D45]">
                      Registro de auditoría local ({auditLog.length})
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleExportAuditJson}
                        disabled={auditLog.length === 0}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D2CCBE] bg-[#F6F3EC] hover:border-[#C4BDAF] disabled:opacity-40 text-[13px] text-[#2A2D35]"
                      >
                        <Download className="w-3 h-3" />
                        JSON
                      </button>
                      {onClearAuditLog && (
                        <button
                          type="button"
                          onClick={onClearAuditLog}
                          disabled={auditLog.length === 0}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#C0504D]/30 bg-[#F7E6E4]/30 hover:bg-[#F7E6E4]/50 disabled:opacity-40 text-[13px] text-[#A33A3A]"
                        >
                          <Trash2 className="w-3 h-3" />
                          Limpiar
                        </button>
                      )}
                    </div>
                  </div>
                  {auditLog.length === 0 ? (
                    <div className="text-[13px] text-[#8A8C92]">
                      Sin eventos registrados todavía en este equipo.
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto thin-scroll border border-[#DEDAD0] rounded-md divide-y divide-[#DEDAD0]/60 bg-[#F7F4EE]">
                      {auditLog.map((ev) => (
                        <div key={ev.id} className="px-3 py-1.5 text-[13px] flex items-start gap-2">
                          <span className="font-mono text-[12px] text-[#8A8C92] shrink-0">
                            {ev.timestamp.replace('T', ' ').slice(0, 19)}
                          </span>
                          <span className="font-mono text-[#3F5F8F] shrink-0">{ev.action}</span>
                          <span className="text-[#3A3D45] break-words min-w-0">{ev.detail}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'shortcuts' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#191C24]">Atajos de teclado y ratón</h3>
                  <p className="text-sm text-[#6A6E78] mt-0.5">
                    Referencia rápida de comandos activos en la estación.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {SHORTCUT_GROUPS.map((grp) => (
                    <div key={grp.title} className="space-y-1.5">
                      <h4 className="text-[13px] font-semibold uppercase tracking-wider text-[#2E4F80] border-b border-[#DEDAD0] pb-1">
                        {grp.title}
                      </h4>
                      <div className="divide-y divide-[#DEDAD0]/60">
                        {grp.rows.map((r) => (
                          <div key={r.keys} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                            <span className="text-[#3A3D45]">{r.desc}</span>
                            <kbd className="font-mono text-[12.5px] text-[#2A2D35] bg-[#F6F3EC] border border-[#D2CCBE]/80 px-1.5 py-0.5 rounded whitespace-nowrap shrink-0">
                              {r.keys}
                            </kbd>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'guide' && (
              <div className="space-y-4 text-sm text-[#3A3D45] leading-relaxed">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#191C24]">Guía rápida de uso</h3>
                  <p className="text-sm text-[#6A6E78] mt-0.5">
                    Flujo recomendado para abrir, explorar y reconstruir estudios DICOM.
                  </p>
                </div>

                <ol className="space-y-3 border-t border-[#DEDAD0] pt-3 list-decimal list-inside">
                  <li>
                    <span className="font-medium text-[#191C24]">Carga local de estudios:</span> arrastra
                    archivos DICOM, una carpeta completa o un paquete <span className="font-mono">.zip</span>{' '}
                    sobre el visor, o usa <span className="font-medium text-[#191C24]">Archivo → Abrir</span>.
                    Todo se procesa en tu equipo sin subir datos a Internet.
                  </li>
                  <li>
                    <span className="font-medium text-[#191C24]">Navegación MPR y ventana:</span> usa la
                    rueda del ratón para recorrer cortes, <span className="font-mono">Ctrl+rueda</span>{' '}
                    para zoom y arrastra con el clic derecho para ajustar ancho y nivel (WW/WL). Pulsa{' '}
                    <span className="font-mono">F</span> para esconder ambos paneles laterales.
                  </li>
                  <li>
                    <span className="font-medium text-[#191C24]">Reconstrucción 3D bajo demanda:</span>{' '}
                    elige <span className="font-mono">2×2 + 3D</span>, <span className="font-mono">3+1 3D</span>{' '}
                    o <span className="font-mono">Solo 3D</span> cuando la necesites. Usa el botón de
                    encendido en la vista 3D o <span className="font-mono">Ctrl+3</span> para liberar la GPU.
                  </li>
                  <li>
                    <span className="font-medium text-[#191C24]">Aislamiento ligero de órganos y vasos:</span>{' '}
                    activa <span className="font-medium text-[#191C24]">Aislar</span> (<span className="font-mono">S</span>),
                    elige un tipo de tejido en el panel derecho y haz clic sobre el vaso, riñón o hueso en
                    un corte 2D. Oculta el icono del ojo para sustraer costillas o hueso en 3D.
                  </li>
                  <li>
                    <span className="font-medium text-[#191C24]">Tijera 3D y mesa del tomógrafo:</span>{' '}
                    en la barra superior del visor 3D usa <span className="font-medium text-[#191C24]">Quitar mesa</span>{' '}
                    o dibuja un lazo con <span className="font-medium text-[#191C24]">Cortar dentro</span> /{' '}
                    <span className="font-medium text-[#191C24]">Dejar dentro</span>. Todo es reversible con{' '}
                    <span className="font-mono">Ctrl+Z</span>.
                  </li>
                </ol>
              </div>
            )}

            {activeTab === 'credits' && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4 border-b border-[#DEDAD0] pb-4">
                  <div className="space-y-1">
                    <div className="text-[13px] font-medium text-[#2E4F80]">
                      Versión 1.0.0 · Aplicación local de escritorio y web
                    </div>
                    <h3 className="text-[17px] font-semibold text-[#191C24]">
                      Visor de Tomografía (MPR · 3D)
                    </h3>
                    <p className="text-sm text-[#6A6E78] leading-relaxed max-w-lg">
                      Desarrollado de forma independiente por{' '}
                      <span className="text-[#191C24] font-semibold">Reynel Busto</span>. Procesamiento
                      DICOM multiplanar, reconstrucción volumétrica WebGL2 y segmentación ligera 100%
                      local.
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <h4 className="text-sm font-semibold uppercase tracking-wider text-[#2A2D35] flex items-center gap-1.5">
                      <Heart className="w-3.5 h-3.5 text-[#B44343]" />
                      Contacto, redes sociales y donaciones
                    </h4>
                    <p className="text-sm text-[#6A6E78] leading-relaxed">
                      Si esta aplicación te resulta útil y deseas apoyar su desarrollo con una donación,
                      reportar una mejora o comunicarte con el autor, puedes escribir directamente por
                      cualquiera de estas vías:
                    </p>
                  </div>

                  <div className="divide-y divide-[#DEDAD0]/80 border-t border-b border-[#DEDAD0]">
                    {AUTHOR_CHANNELS.map((ch) => {
                      const isCopied = copiedId === ch.id;
                      return (
                        <div
                          key={ch.id}
                          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 py-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-md bg-[#F6F3EC] border border-[#DEDAD0] flex items-center justify-center shrink-0">
                              {ch.icon}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-sm">
                                <span className="text-[#6A6E78]">{ch.platform}</span>
                                <span aria-hidden="true" className="text-[#A19F97]">·</span>
                                <span className="font-mono font-medium text-[#191C24] truncate">
                                  {ch.handle}
                                </span>
                              </div>
                              <div className="text-[13px] text-[#8A8C92] truncate">{ch.note}</div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                            <button
                              type="button"
                              onClick={() => handleCopy(ch.id, ch.copyValue)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#D2CCBE]/80 bg-[#F6F3EC] hover:border-[#C4BDAF] text-[13px] font-medium text-[#2A2D35] transition-colors"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#0E8A63]" />
                                  <span className="text-[#0F7A5A]">Copiado</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-[#6A6E78]" />
                                  <span>Copiar</span>
                                </>
                              )}
                            </button>
                            <a
                              href={ch.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#24406F]/40 bg-[#24406F]/10 hover:bg-[#24406F]/20 text-[13px] font-medium text-[#5E77A0] transition-colors"
                            >
                              <span>Abrir</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="text-[13px] text-[#8A8C92] leading-relaxed flex flex-col gap-1">
                  <span>
                    Créditos: Autoría, diseño y desarrollo por <strong className="text-[#3A3D45]">Reynel Busto</strong>.
                  </span>
                  <span>
                    Aviso: Herramienta orientada a uso académico, docente e investigación. No sustituye
                    software médico certificado para diagnóstico clínico primario.
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[#DEDAD0] bg-[#F8F5EF] shrink-0">
          {activeTab === 'preferences' || activeTab === 'interface' || activeTab === 'performance' ? (
            <button
              type="button"
              onClick={onResetPrefs}
              className="inline-flex items-center gap-1.5 text-sm text-[#6A6E78] hover:text-[#2A2D35] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restablecer predeterminados
            </button>
          ) : (
            <span className="text-[13px] text-[#8A8C92]">
              © {new Date().getFullYear()} Reynel Busto
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-[#24406F] hover:bg-[#2E4F80] text-[#F7F4EC] text-sm font-semibold transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
