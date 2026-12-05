import type { ShortcutActionId, ShortcutMap } from '../types/dicom';

const SHORTCUTS_KEY = 'visor_tomo_shortcuts_v1';

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  openFiles: 'Ctrl+O',
  openLibrary: 'Ctrl+Shift+L',
  commandPalette: 'Ctrl+K',
  toggleLeftPanel: 'F9',
  toggleRightPanel: 'F10',
  togglePanelsBoth: 'Tab',
  toolExplore: '1',
  toolWindow: '2',
  toolMeasure: '3',
  toolAngle: '4',
  toolRoi: '5',
  toolProbe: '6',
  toolPan: '7',
  toolZoom: '8',
  copyAnnotation: 'Ctrl+Shift+C',
  pasteAnnotation: 'Ctrl+Shift+V',
  lockSession: 'Ctrl+Alt+L',
  exportReport: 'Ctrl+E',
  openFusion: 'Ctrl+Shift+F',
  openAdvanced3D: 'Ctrl+Shift+3'
};

export const SHORTCUT_LABELS: Record<ShortcutActionId, { es: string; en: string }> = {
  openFiles: { es: 'Abrir archivos DICOM / ZIP', en: 'Open DICOM / ZIP files' },
  openLibrary: { es: 'Abrir biblioteca local', en: 'Open local library' },
  commandPalette: { es: 'Abrir paleta de comandos', en: 'Open command palette' },
  toggleLeftPanel: { es: 'Mostrar/ocultar panel izquierdo', en: 'Toggle left panel' },
  toggleRightPanel: { es: 'Mostrar/ocultar panel derecho', en: 'Toggle right panel' },
  togglePanelsBoth: { es: 'Alternar ambos paneles', en: 'Toggle both panels' },
  toolExplore: { es: 'Herramienta Explorar', en: 'Tool: Explore' },
  toolWindow: { es: 'Herramienta Ventana W/L', en: 'Tool: Window/Level' },
  toolMeasure: { es: 'Herramienta Regla', en: 'Tool: Measure' },
  toolAngle: { es: 'Herramienta Ángulo', en: 'Tool: Angle' },
  toolRoi: { es: 'Herramienta ROI', en: 'Tool: ROI' },
  toolProbe: { es: 'Herramienta Sonda HU', en: 'Tool: HU Probe' },
  toolPan: { es: 'Herramienta Pan', en: 'Tool: Pan' },
  toolZoom: { es: 'Herramienta Zoom', en: 'Tool: Zoom' },
  copyAnnotation: { es: 'Copiar última medición/ROI', en: 'Copy last measurement/ROI' },
  pasteAnnotation: { es: 'Pegar medición/ROI en corte actual', en: 'Paste measurement/ROI on current slice' },
  lockSession: { es: 'Bloquear sesión', en: 'Lock session' },
  exportReport: { es: 'Abrir informe y exportación', en: 'Open report & export' },
  openFusion: { es: 'Abrir modo Fusión 2D/3D', en: 'Open 2D/3D Fusion mode' },
  openAdvanced3D: { es: 'Abrir herramientas 3D (CPR/Hueso)', en: 'Open Advanced 3D (CPR/Bone)' }
};

export function loadShortcuts(): ShortcutMap {
  try {
    const raw = globalThis.localStorage?.getItem(SHORTCUTS_KEY);
    if (!raw) return { ...DEFAULT_SHORTCUTS };
    const parsed = JSON.parse(raw) as Partial<ShortcutMap>;
    return { ...DEFAULT_SHORTCUTS, ...parsed };
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveShortcuts(map: ShortcutMap): void {
  try {
    globalThis.localStorage?.setItem(SHORTCUTS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function formatKeyboardEventCombo(ev: KeyboardEvent): string {
  const parts: string[] = [];
  if (ev.ctrlKey || ev.metaKey) parts.push('Ctrl');
  if (ev.altKey) parts.push('Alt');
  if (ev.shiftKey) parts.push('Shift');
  const k = ev.key.length === 1 ? ev.key.toUpperCase() : ev.key;
  if (!['Control', 'Shift', 'Alt', 'Meta'].includes(k)) {
    parts.push(k);
  }
  return parts.join('+');
}

export function matchesShortcut(ev: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  return formatKeyboardEventCombo(ev).toLowerCase() === binding.trim().toLowerCase();
}

export function findShortcutConflicts(map: ShortcutMap): Array<[ShortcutActionId, ShortcutActionId, string]> {
  const seen = new Map<string, ShortcutActionId>();
  const conflicts: Array<[ShortcutActionId, ShortcutActionId, string]> = [];
  (Object.keys(map) as ShortcutActionId[]).forEach((id) => {
    const norm = map[id].trim().toLowerCase();
    if (!norm) return;
    const prev = seen.get(norm);
    if (prev) conflicts.push([prev, id, map[id]]);
    else seen.set(norm, id);
  });
  return conflicts;
}
