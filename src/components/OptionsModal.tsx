import React, { useState } from 'react';
import {
  BookOpen,
  Box,
  Check,
  Copy,
  ExternalLink,
  Heart,
  Keyboard,
  Mail,
  MessageCircle,
  PanelLeft,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  X
} from 'lucide-react';
import type { PhantomId } from '../dicom/phantoms';
import {
  SIDEBAR_WIDTH_PX,
  type AppPreferences,
  type SidebarWidthPreset
} from '../utils/preferences';

export type OptionsModalTab =
  | 'preferences'
  | 'interface'
  | 'performance'
  | 'shortcuts'
  | 'guide'
  | 'credits';

interface OptionsModalProps {
  open: boolean;
  activeTab: OptionsModalTab;
  prefs: AppPreferences;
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
    icon: <MessageCircle className="w-4 h-4 text-emerald-400" />
  },
  {
    id: 'facebook',
    platform: 'Facebook',
    handle: 'Reynel Busto',
    copyValue: 'Reynel Busto',
    href: 'https://www.facebook.com/search/top?q=Reynel%20Busto',
    note: 'Perfil personal y mensajes directos',
    icon: (
      <svg className="w-4 h-4 text-sky-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
      <svg className="w-4 h-4 text-pink-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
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
    icon: <Mail className="w-4 h-4 text-amber-400" />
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
  <label className="flex items-start justify-between gap-4 py-2.5 border-b border-slate-800/75 last:border-b-0 cursor-pointer">
    <div className="space-y-0.5">
      <div className="text-xs font-medium text-slate-200">{title}</div>
      <div className="text-[11px] text-slate-400 leading-relaxed">{description}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`mt-0.5 relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
        checked
          ? 'bg-cyan-500/80 border-cyan-400'
          : 'bg-slate-800 border-slate-700'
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
  onTabChange,
  onUpdatePrefs,
  onResetPrefs,
  onToggleFocusMode,
  isFocusMode,
  onClose
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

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
        className="w-full max-w-3xl max-h-[86vh] flex flex-col bg-[#0E1118] border border-slate-700/85 rounded-lg overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-slate-800 bg-[#0A0D13] shrink-0">
          <div className="flex items-center gap-2.5">
            <Scan className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Opciones · Visor de Tomografía
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
            aria-label="Cerrar opciones"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body split: left sidebar nav + right content */}
        <div className="flex-1 flex flex-col sm:flex-row min-h-0">
          <nav
            aria-label="Secciones de opciones"
            className="sm:w-52 shrink-0 bg-[#0A0D13] border-b sm:border-b-0 sm:border-r border-slate-800 p-2 flex sm:flex-col gap-1 overflow-x-auto"
          >
            {NAV_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange(t.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium text-left transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <span className={active ? 'text-cyan-400' : 'text-slate-500'}>{t.icon}</span>
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-5">
            {activeTab === 'preferences' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Preferencias del visor</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Los cambios se guardan localmente en este equipo.
                  </p>
                </div>

                <div className="space-y-3 border-t border-slate-800 pt-3">
                  <div className="flex items-center justify-between gap-4 py-1">
                    <div>
                      <div className="text-xs font-medium text-slate-200">Estudio de prueba al iniciar</div>
                      <div className="text-[11px] text-slate-400">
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
                          className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                            prefs.defaultPhantom === ph.id
                              ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-300'
                              : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {ph.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-1 border-t border-slate-800/75 pt-3">
                    <div>
                      <div className="text-xs font-medium text-slate-200">Forma de ROI predeterminada</div>
                      <div className="text-[11px] text-slate-400">
                        Geometría activa al seleccionar la herramienta ROI.
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {(
                        [
                          { id: 'ellipse', label: 'Elíptica' },
                          { id: 'rect', label: 'Rectangular' }
                        ] as Array<{ id: 'ellipse' | 'rect'; label: string }>
                      ).map((sh) => (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => onUpdatePrefs({ defaultRoiShape: sh.id })}
                          className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                            prefs.defaultRoiShape === sh.id
                              ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-300'
                              : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {sh.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-slate-800/75 pt-3">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-medium text-slate-200">Velocidad de Cine inicial</span>
                      <span className="font-mono text-cyan-400">{prefs.defaultCineFps} fps</span>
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

                <div className="border-t border-slate-800 pt-1">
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
              </div>
            )}

            {activeTab === 'interface' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Interfaz y paneles</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Oculta los paneles laterales para dar todo el protagonismo a las imágenes.
                  </p>
                </div>

                <div className="border-t border-slate-800 pt-1">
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

                <div className="flex items-center justify-between gap-4 border-t border-slate-800 pt-3">
                  <div>
                    <div className="text-xs font-medium text-slate-200">Ancho de paneles laterales</div>
                    <div className="text-[11px] text-slate-400">
                      Se aplica en pantallas de escritorio.
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {(['compact', 'standard', 'wide'] as SidebarWidthPreset[]).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onUpdatePrefs({ sidebarWidth: w })}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                          prefs.sidebarWidth === w
                            ? 'bg-cyan-500/15 border-cyan-500/60 text-cyan-300'
                            : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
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
                    className="px-3.5 py-2 rounded-md border border-cyan-500/50 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-medium text-cyan-200 transition-colors"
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
                  <h3 className="text-sm font-semibold text-slate-100">Motor 3D y rendimiento</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Ajusta la carga en GPU y los valores iniciales de reconstrucción volumétrica.
                  </p>
                </div>

                <div className="border-t border-slate-800 pt-1">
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

                <div className="flex items-center justify-between gap-4 border-t border-slate-800 pt-3">
                  <div>
                    <div className="text-xs font-medium text-slate-200">Fondo de la vista 3D</div>
                    <div className="text-[11px] text-slate-400">Color base del lienzo WebGL2.</div>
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
                        className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                          prefs.default3DBgMode === bg.id
                            ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                            : 'bg-[#141923] border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {bg.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-3">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-200">Tolerancia HU inicial al aislar órganos</span>
                    <span className="font-mono text-emerald-400">±{prefs.defaultSegToleranceHU} HU</span>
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

            {activeTab === 'shortcuts' && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Atajos de teclado y ratón</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Referencia rápida de comandos activos en la estación.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {SHORTCUT_GROUPS.map((grp) => (
                    <div key={grp.title} className="space-y-1.5">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400 border-b border-slate-800 pb-1">
                        {grp.title}
                      </h4>
                      <div className="divide-y divide-slate-800/60">
                        {grp.rows.map((r) => (
                          <div key={r.keys} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                            <span className="text-slate-300">{r.desc}</span>
                            <kbd className="font-mono text-[10.5px] text-slate-200 bg-[#141923] border border-slate-700/80 px-1.5 py-0.5 rounded whitespace-nowrap shrink-0">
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
              <div className="space-y-4 text-xs text-slate-300 leading-relaxed">
                <div>
                  <h3 className="text-sm font-semibold text-slate-100">Guía rápida de uso</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Flujo recomendado para abrir, explorar y reconstruir estudios DICOM.
                  </p>
                </div>

                <ol className="space-y-3 border-t border-slate-800 pt-3 list-decimal list-inside">
                  <li>
                    <span className="font-medium text-slate-100">Carga local de estudios:</span> arrastra
                    archivos DICOM, una carpeta completa o un paquete <span className="font-mono">.zip</span>{' '}
                    sobre el visor, o usa <span className="font-medium text-slate-100">Archivo → Abrir</span>.
                    Todo se procesa en tu equipo sin subir datos a Internet.
                  </li>
                  <li>
                    <span className="font-medium text-slate-100">Navegación MPR y ventana:</span> usa la
                    rueda del ratón para recorrer cortes, <span className="font-mono">Ctrl+rueda</span>{' '}
                    para zoom y arrastra con el clic derecho para ajustar ancho y nivel (WW/WL). Pulsa{' '}
                    <span className="font-mono">F</span> para esconder ambos paneles laterales.
                  </li>
                  <li>
                    <span className="font-medium text-slate-100">Reconstrucción 3D bajo demanda:</span>{' '}
                    elige <span className="font-mono">2×2 + 3D</span>, <span className="font-mono">3+1 3D</span>{' '}
                    o <span className="font-mono">Solo 3D</span> cuando la necesites. Usa el botón de
                    encendido en la vista 3D o <span className="font-mono">Ctrl+3</span> para liberar la GPU.
                  </li>
                  <li>
                    <span className="font-medium text-slate-100">Aislamiento ligero de órganos y vasos:</span>{' '}
                    activa <span className="font-medium text-slate-100">Aislar</span> (<span className="font-mono">S</span>),
                    elige un tipo de tejido en el panel derecho y haz clic sobre el vaso, riñón o hueso en
                    un corte 2D. Oculta el icono del ojo para sustraer costillas o hueso en 3D.
                  </li>
                  <li>
                    <span className="font-medium text-slate-100">Tijera 3D y mesa del tomógrafo:</span>{' '}
                    en la barra superior del visor 3D usa <span className="font-medium text-slate-100">Quitar mesa</span>{' '}
                    o dibuja un lazo con <span className="font-medium text-slate-100">Cortar dentro</span> /{' '}
                    <span className="font-medium text-slate-100">Dejar dentro</span>. Todo es reversible con{' '}
                    <span className="font-mono">Ctrl+Z</span>.
                  </li>
                </ol>
              </div>
            )}

            {activeTab === 'credits' && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-cyan-400">
                      Versión 1.0.0 · Aplicación local de escritorio y web
                    </div>
                    <h3 className="text-base font-semibold text-slate-100">
                      Visor de Tomografía (MPR · 3D)
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed max-w-lg">
                      Desarrollado de forma independiente por{' '}
                      <span className="text-slate-100 font-semibold">Reynel Busto</span>. Procesamiento
                      DICOM multiplanar, reconstrucción volumétrica WebGL2 y segmentación ligera 100%
                      local.
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                      <Heart className="w-3.5 h-3.5 text-rose-400" />
                      Contacto, redes sociales y donaciones
                    </h4>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Si esta aplicación te resulta útil y deseas apoyar su desarrollo con una donación,
                      reportar una mejora o comunicarte con el autor, puedes escribir directamente por
                      cualquiera de estas vías:
                    </p>
                  </div>

                  <div className="divide-y divide-slate-800/80 border-t border-b border-slate-800">
                    {AUTHOR_CHANNELS.map((ch) => {
                      const isCopied = copiedId === ch.id;
                      return (
                        <div
                          key={ch.id}
                          className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 py-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-md bg-[#141923] border border-slate-800 flex items-center justify-center shrink-0">
                              {ch.icon}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-400">{ch.platform}</span>
                                <span aria-hidden="true" className="text-slate-600">·</span>
                                <span className="font-mono font-medium text-slate-100 truncate">
                                  {ch.handle}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">{ch.note}</div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                            <button
                              type="button"
                              onClick={() => handleCopy(ch.id, ch.copyValue)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700/80 bg-[#141923] hover:border-slate-600 text-[11px] font-medium text-slate-200 transition-colors"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  <span className="text-emerald-300">Copiado</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                                  <span>Copiar</span>
                                </>
                              )}
                            </button>
                            <a
                              href={ch.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-[11px] font-medium text-cyan-200 transition-colors"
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

                <div className="text-[11px] text-slate-500 leading-relaxed flex flex-col gap-1">
                  <span>
                    Créditos: Autoría, diseño y desarrollo por <strong className="text-slate-300">Reynel Busto</strong>.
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
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-slate-800 bg-[#0A0D13] shrink-0">
          {activeTab === 'preferences' || activeTab === 'interface' || activeTab === 'performance' ? (
            <button
              type="button"
              onClick={onResetPrefs}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restablecer predeterminados
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">
              © {new Date().getFullYear()} Reynel Busto
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
