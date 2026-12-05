import type { HangingProtocolRule, LoadedSeries } from '../types/dicom';

const HP_RULES_KEY = 'visor_tomo_hanging_protocols_v1';
const HP_AUTO_KEY = 'visor_tomo_hp_auto_apply_v1';

export const DEFAULT_HANGING_PROTOCOLS: HangingProtocolRule[] = [
  {
    id: 'hp-ct-thorax',
    name: 'TC Tórax (Pulmón MPR)',
    enabled: true,
    builtIn: true,
    priority: 10,
    modality: 'CT',
    studyDescPattern: 'torax|thorax|chest|pulm|lung|tacar',
    minSeriesCount: 1,
    layout: 'mprStrip',
    windowPresetId: 'lung',
    ww: 1500,
    wl: -600,
    colormap: 'gray',
    preset3D: 'lung',
    showLeftPanel: true,
    showRightPanel: false
  },
  {
    id: 'hp-ct-angio',
    name: 'Angio-TC (MPR + 3D Vascular)',
    enabled: true,
    builtIn: true,
    priority: 15,
    modality: 'CT',
    studyDescPattern: 'angio|cta|aort|coronar|vascular|tep|pe\\b',
    minSeriesCount: 1,
    layout: 'quad',
    windowPresetId: 'angio',
    ww: 600,
    wl: 180,
    colormap: 'gray',
    preset3D: 'angio',
    showLeftPanel: true,
    showRightPanel: true
  },
  {
    id: 'hp-ct-uro',
    name: 'Uro-TC / Litiasis',
    enabled: true,
    builtIn: true,
    priority: 18,
    modality: 'CT',
    studyDescPattern: 'uro|renal|ri[nñ]on|litias|kidney|kub|stone',
    minSeriesCount: 1,
    layout: 'mprStrip',
    windowPresetId: 'abdomen',
    ww: 400,
    wl: 60,
    colormap: 'gray',
    preset3D: 'kidney',
    showLeftPanel: true,
    showRightPanel: true
  },
  {
    id: 'hp-ct-brain',
    name: 'TC Cráneo / Cerebro',
    enabled: true,
    builtIn: true,
    priority: 20,
    modality: 'CT',
    studyDescPattern: 'brain|cerebr|crane|head|neuro|stroke|acv',
    minSeriesCount: 1,
    layout: 'mprStrip',
    windowPresetId: 'brain',
    ww: 80,
    wl: 40,
    colormap: 'gray',
    preset3D: 'bone',
    showLeftPanel: false,
    showRightPanel: false
  },
  {
    id: 'hp-ct-abdomen',
    name: 'TC Abdomen / Pelvis',
    enabled: true,
    builtIn: true,
    priority: 30,
    modality: 'CT',
    studyDescPattern: 'abdo|pelv|hepat|liver|pancrea',
    minSeriesCount: 1,
    layout: 'mprStrip',
    windowPresetId: 'abdomen',
    ww: 400,
    wl: 60,
    colormap: 'gray',
    preset3D: 'viscera',
    showLeftPanel: true,
    showRightPanel: false
  },
  {
    id: 'hp-pet-ct-fusion',
    name: 'PET-TC (Fusión 2D)',
    enabled: true,
    builtIn: true,
    priority: 5,
    modality: 'PT',
    studyDescPattern: '',
    minSeriesCount: 2,
    layout: 'fusion',
    colormap: 'hot',
    showLeftPanel: true,
    showRightPanel: false
  },
  {
    id: 'hp-multiseries-compare',
    name: 'Estudio multifase (Comparar ≥2 series)',
    enabled: false,
    builtIn: true,
    priority: 50,
    modality: 'CT',
    studyDescPattern: '',
    minSeriesCount: 2,
    layout: 'compare',
    windowPresetId: 'soft',
    ww: 350,
    wl: 50,
    colormap: 'gray',
    showLeftPanel: true,
    showRightPanel: false
  }
];

export function loadHangingProtocols(): HangingProtocolRule[] {
  try {
    const raw = globalThis.localStorage?.getItem(HP_RULES_KEY);
    if (!raw) return DEFAULT_HANGING_PROTOCOLS.map((r) => ({ ...r }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_HANGING_PROTOCOLS.map((r) => ({ ...r }));
    }
    return parsed
      .filter((r): r is HangingProtocolRule => r && typeof r.id === 'string' && typeof r.name === 'string')
      .sort((a, b) => a.priority - b.priority);
  } catch {
    return DEFAULT_HANGING_PROTOCOLS.map((r) => ({ ...r }));
  }
}

export function saveHangingProtocols(rules: HangingProtocolRule[]): void {
  try {
    globalThis.localStorage?.setItem(HP_RULES_KEY, JSON.stringify(rules));
  } catch {
    // ignore
  }
}

export function loadHangingProtocolsAutoApply(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(HP_AUTO_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function saveHangingProtocolsAutoApply(enabled: boolean): void {
  try {
    globalThis.localStorage?.setItem(HP_AUTO_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

function safePatternMatches(pattern: string, text: string): boolean {
  const clean = pattern.trim();
  if (!clean) return true;
  if (clean.length > 160) return text.toLowerCase().includes(clean.toLowerCase());
  try {
    const re = new RegExp(clean, 'i');
    return re.test(text);
  } catch {
    return text.toLowerCase().includes(clean.toLowerCase());
  }
}

/**
 * Matches the highest-priority enabled Hanging Protocol against loaded series & active series.
 */
export function matchHangingProtocol(
  rules: HangingProtocolRule[],
  active: LoadedSeries,
  allSeries: LoadedSeries[]
): HangingProtocolRule | null {
  const ordered = [...rules].filter((r) => r.enabled).sort((a, b) => a.priority - b.priority);
  const modalitiesInStudy = new Set(allSeries.map((s) => (s.modality || '').toUpperCase()));
  const textCorpus = `${active.studyDesc} ${active.seriesDesc} ${active.phaseLabel}`;

  for (const rule of ordered) {
    if (allSeries.length < Math.max(1, rule.minSeriesCount || 1)) continue;
    if (rule.modality.trim()) {
      const target = rule.modality.trim().toUpperCase();
      if (active.modality.toUpperCase() !== target && !modalitiesInStudy.has(target)) {
        continue;
      }
    }
    if (!safePatternMatches(rule.studyDescPattern, textCorpus)) continue;
    return rule;
  }
  return null;
}
