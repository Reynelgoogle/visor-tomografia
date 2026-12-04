import type { PhantomId } from '../dicom/phantoms';
import type { InterpolationMode, RoiShape } from '../types/dicom';

export type SidebarWidthPreset = 'compact' | 'standard' | 'wide';

export interface AppPreferences {
  defaultPhantom: PhantomId;
  showLeftPanel: boolean;
  showRightPanel: boolean;
  showToolbar: boolean;
  sidebarWidth: SidebarWidthPreset;
  showViewportOverlays: boolean;
  showCrosshairsDefault: boolean;
  showSegOverlay2DDefault: boolean;
  defaultCineFps: number;
  defaultRoiShape: RoiShape;
  defaultInterpolation: InterpolationMode;
  monitorDpi: number;
  anonymizeByDefault: boolean;
  start3DDisabled: boolean;
  default3DHighQuality: boolean;
  default3DBgMode: 'black' | 'navy' | 'white';
  default3DCrosshairs: boolean;
  defaultSegToleranceHU: number;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  defaultPhantom: 'craneo',
  showLeftPanel: true,
  showRightPanel: true,
  showToolbar: true,
  sidebarWidth: 'standard',
  showViewportOverlays: true,
  showCrosshairsDefault: true,
  showSegOverlay2DDefault: true,
  defaultCineFps: 12,
  defaultRoiShape: 'ellipse',
  defaultInterpolation: 'linear',
  monitorDpi: 96,
  anonymizeByDefault: false,
  start3DDisabled: true,
  default3DHighQuality: true,
  default3DBgMode: 'black',
  default3DCrosshairs: true,
  defaultSegToleranceHU: 28
};

export const SIDEBAR_WIDTH_PX: Record<SidebarWidthPreset, { left: string; right: string; label: string }> = {
  compact: { left: 'lg:w-[248px]', right: 'lg:w-[260px]', label: 'Compacto' },
  standard: { left: 'lg:w-[276px]', right: 'lg:w-[292px]', label: 'Estándar' },
  wide: { left: 'lg:w-[312px]', right: 'lg:w-[328px]', label: 'Amplio' }
};

const STORAGE_KEY = 'visor_tomografia_prefs_v1';

export function loadPreferences(): AppPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      defaultPhantom:
        parsed.defaultPhantom === 'craneo' ||
        parsed.defaultPhantom === 'torax' ||
        parsed.defaultPhantom === 'abdomen'
          ? parsed.defaultPhantom
          : DEFAULT_PREFERENCES.defaultPhantom,
      showLeftPanel:
        typeof parsed.showLeftPanel === 'boolean'
          ? parsed.showLeftPanel
          : DEFAULT_PREFERENCES.showLeftPanel,
      showRightPanel:
        typeof parsed.showRightPanel === 'boolean'
          ? parsed.showRightPanel
          : DEFAULT_PREFERENCES.showRightPanel,
      showToolbar:
        typeof parsed.showToolbar === 'boolean'
          ? parsed.showToolbar
          : DEFAULT_PREFERENCES.showToolbar,
      sidebarWidth:
        parsed.sidebarWidth === 'compact' ||
        parsed.sidebarWidth === 'standard' ||
        parsed.sidebarWidth === 'wide'
          ? parsed.sidebarWidth
          : DEFAULT_PREFERENCES.sidebarWidth,
      showViewportOverlays:
        typeof parsed.showViewportOverlays === 'boolean'
          ? parsed.showViewportOverlays
          : DEFAULT_PREFERENCES.showViewportOverlays,
      showCrosshairsDefault:
        typeof parsed.showCrosshairsDefault === 'boolean'
          ? parsed.showCrosshairsDefault
          : DEFAULT_PREFERENCES.showCrosshairsDefault,
      showSegOverlay2DDefault:
        typeof parsed.showSegOverlay2DDefault === 'boolean'
          ? parsed.showSegOverlay2DDefault
          : DEFAULT_PREFERENCES.showSegOverlay2DDefault,
      defaultCineFps:
        typeof parsed.defaultCineFps === 'number' &&
        parsed.defaultCineFps >= 4 &&
        parsed.defaultCineFps <= 30
          ? Math.round(parsed.defaultCineFps)
          : DEFAULT_PREFERENCES.defaultCineFps,
      defaultRoiShape:
        parsed.defaultRoiShape === 'rect' ||
        parsed.defaultRoiShape === 'ellipse' ||
        parsed.defaultRoiShape === 'circle' ||
        parsed.defaultRoiShape === 'polygon'
          ? parsed.defaultRoiShape
          : DEFAULT_PREFERENCES.defaultRoiShape,
      defaultInterpolation:
        parsed.defaultInterpolation === 'nearest' || parsed.defaultInterpolation === 'linear'
          ? parsed.defaultInterpolation
          : DEFAULT_PREFERENCES.defaultInterpolation,
      monitorDpi:
        typeof parsed.monitorDpi === 'number' &&
        parsed.monitorDpi >= 60 &&
        parsed.monitorDpi <= 320
          ? Math.round(parsed.monitorDpi)
          : DEFAULT_PREFERENCES.monitorDpi,
      anonymizeByDefault:
        typeof parsed.anonymizeByDefault === 'boolean'
          ? parsed.anonymizeByDefault
          : DEFAULT_PREFERENCES.anonymizeByDefault,
      start3DDisabled:
        typeof parsed.start3DDisabled === 'boolean'
          ? parsed.start3DDisabled
          : DEFAULT_PREFERENCES.start3DDisabled,
      default3DHighQuality:
        typeof parsed.default3DHighQuality === 'boolean'
          ? parsed.default3DHighQuality
          : DEFAULT_PREFERENCES.default3DHighQuality,
      default3DBgMode:
        parsed.default3DBgMode === 'black' ||
        parsed.default3DBgMode === 'navy' ||
        parsed.default3DBgMode === 'white'
          ? parsed.default3DBgMode
          : DEFAULT_PREFERENCES.default3DBgMode,
      default3DCrosshairs:
        typeof parsed.default3DCrosshairs === 'boolean'
          ? parsed.default3DCrosshairs
          : DEFAULT_PREFERENCES.default3DCrosshairs,
      defaultSegToleranceHU:
        typeof parsed.defaultSegToleranceHU === 'number' &&
        parsed.defaultSegToleranceHU >= 8 &&
        parsed.defaultSegToleranceHU <= 260
          ? Math.round(parsed.defaultSegToleranceHU)
          : DEFAULT_PREFERENCES.defaultSegToleranceHU
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: AppPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or restricted context errors
  }
}
