import { invoke, isTauri } from '@tauri-apps/api/core';
import type {
  AngleMeasurement,
  Camera3DState,
  ClipBox,
  CobbAngleMeasurement,
  ColorMapId,
  HuProbe,
  ImportedRtRoi,
  InterpolationMode,
  LengthMeasurement,
  MprCut3DMode,
  MprProjectionMode,
  PetSuvParams,
  Plane2D,
  RecistMeasurement,
  RoiMeasurement,
  SegmentItem,
  Settings3D,
  ShutterBox,
  TextAnnotation,
  ViewName,
  Viewport2DTransformState,
  VoiLutShape,
  VolumeData
} from '../types/dicom';

export const DETACHED_CHANNEL_NAME = 'visor-tomografia-detached-v1';
export const WINDOW_INSTANCE_ID = `win-${Math.random().toString(36).slice(2, 10)}`;

export interface DetachedSessionPayload {
  channelId: string;
  kind: 'viewport' | 'study';
  view: ViewName;
  studyWindowId?: string;
  title: string;
  subtitle: string;
  volume: VolumeData;
  pos: { x: number; y: number; z: number };
  ww: number;
  wl: number;
  lutShape: VoiLutShape;
  invert: boolean;
  colormap: ColorMapId;
  projMode: MprProjectionMode;
  slabMm: number;
  obliqueDeg: number;
  obliqueTiltDeg: number;
  interpolation: InterpolationMode;
  showCrosshairs: boolean;
  showOverlays: boolean;
  transforms: Record<Plane2D, Viewport2DTransformState>;
  lengths: LengthMeasurement[];
  angles: AngleMeasurement[];
  cobbAngles: CobbAngleMeasurement[];
  recistMeasures: RecistMeasurement[];
  rois: RoiMeasurement[];
  probes: HuProbe[];
  textAnnotations: TextAnnotation[];
  shutterBoxes: ShutterBox[];
  importedRtRois: ImportedRtRoi[];
  segments: SegmentItem[];
  segMaskData: Uint8Array | null;
  camera3D: Camera3DState;
  settings3D: Settings3D;
  clipBox: ClipBox;
  mprCutMode: MprCut3DMode;
  mprCutFlip: boolean;
  petSuvParams: PetSuvParams | null;
  anonymize: boolean;
  wantsFullscreen?: boolean;
}

export interface DetachedSyncPatch {
  pos?: { x: number; y: number; z: number };
  ww?: number;
  wl?: number;
  lutShape?: VoiLutShape;
  invert?: boolean;
  colormap?: ColorMapId;
  projMode?: MprProjectionMode;
  slabMm?: number;
  obliqueDeg?: number;
  obliqueTiltDeg?: number;
  showCrosshairs?: boolean;
  showOverlays?: boolean;
  view?: ViewName;
  transforms?: Record<Plane2D, Viewport2DTransformState>;
  camera3D?: Camera3DState;
  settings3D?: Settings3D;
  clipBox?: ClipBox;
  mprCutMode?: MprCut3DMode;
  mprCutFlip?: boolean;
  addLength?: Omit<LengthMeasurement, 'id'>;
  addAngle?: Omit<AngleMeasurement, 'id'>;
  addRoi?: Omit<RoiMeasurement, 'id'>;
  addProbe?: Omit<HuProbe, 'id'>;
  addAnnotation?: Omit<TextAnnotation, 'id'>;
  addCobb?: Omit<CobbAngleMeasurement, 'id'>;
  addRecist?: Omit<RecistMeasurement, 'id'>;
}

export type DetachedBridgeMessage =
  | { type: 'HELLO'; channelId: string; senderId: string }
  | { type: 'SNAPSHOT'; channelId: string; senderId: string; payload: DetachedSessionPayload }
  | { type: 'SYNC'; channelId: string; senderId: string; patch: DetachedSyncPatch }
  | { type: 'CLOSED'; channelId: string; senderId: string };

declare global {
  interface Window {
    __VISOR_DETACHED_CHANNEL__?: string;
    __VISOR_DETACHED_GET__?: (channelId: string) => DetachedSessionPayload | undefined;
    __VISOR_DETACHED_SYNC__?: (channelId: string, patch: DetachedSyncPatch, senderId: string) => void;
    __VISOR_DETACHED_CLOSED__?: (channelId: string) => void;
  }
}

export function getDetachedChannelId(): string | null {
  if (typeof window === 'undefined') return null;
  if (typeof window.__VISOR_DETACHED_CHANNEL__ === 'string' && window.__VISOR_DETACHED_CHANNEL__.length > 0) {
    return window.__VISOR_DETACHED_CHANNEL__;
  }
  const params = new URLSearchParams(window.location.search);
  const detached = params.get('detached');
  const channel = params.get('channel');
  if (detached === '1' && channel) return channel;
  return null;
}

export function getDetachedWantsFullscreen(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('fs') === '1';
}

export function createDetachedChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(DETACHED_CHANNEL_NAME);
  } catch {
    return null;
  }
}

export async function toggleTargetFullscreen(
  el?: HTMLElement | null
): Promise<'element' | 'tauri' | 'failed'> {
  // 1) Element fullscreen works for isolating a single viewport/card in both Chromium & WebView2.
  if (el && typeof document !== 'undefined') {
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
        return 'element';
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        return 'element';
      }
    } catch {
      // Fallback below
    }
  }

  // 2) Tauri native OS window fullscreen
  if (isTauri()) {
    try {
      await invoke<boolean>('toggle_window_fullscreen', { fullscreen: null });
      return 'tauri';
    } catch {
      return 'failed';
    }
  }

  // 3) Browser document fullscreen fallback
  if (typeof document !== 'undefined') {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
      return 'element';
    } catch {
      return 'failed';
    }
  }
  return 'failed';
}

export interface DetachedWindowSummary {
  channelId: string;
  label: string;
  title: string;
  view: ViewName;
  kind: 'viewport' | 'study';
  mode: 'tauri' | 'popup';
}

let nextDetachedSeq = 1;

export function createDetachedIds(prefix: string): { channelId: string; label: string; seq: number } {
  const seq = nextDetachedSeq++;
  const stamp = `${seq}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    seq,
    channelId: `det_${safePrefix}_${stamp}`,
    label: `detached-${safePrefix}-${stamp}`
  };
}

export async function openDetachedOsOrPopupWindow(params: {
  channelId: string;
  label: string;
  title: string;
  width?: number;
  height?: number;
  fullscreen?: boolean;
  cascadeIndex?: number;
}): Promise<{ ok: boolean; mode: 'tauri' | 'popup' | 'blocked'; popup?: Window }> {
  const width = params.width ?? 1040;
  const height = params.height ?? 780;
  const fullscreen = Boolean(params.fullscreen);
  const cascadeIndex = params.cascadeIndex ?? 0;

  if (isTauri()) {
    try {
      await invoke('open_detached_window', {
        label: params.label,
        title: params.title,
        channelId: params.channelId,
        width,
        height,
        fullscreen,
        cascadeIndex
      });
      return { ok: true, mode: 'tauri' };
    } catch (err) {
      console.error('[DetachedWindow] Error Tauri open_detached_window:', err);
      return { ok: false, mode: 'blocked' };
    }
  }

  const base = window.location.href.split('?')[0].split('#')[0];
  const qs = new URLSearchParams({
    detached: '1',
    channel: params.channelId,
    ...(fullscreen ? { fs: '1' } : {})
  });
  const url = `${base}?${qs.toString()}`;

  // Stagger popup windows so multiple open views are visible side-by-side instead of directly overlapping
  const slot = cascadeIndex % 6;
  const availW = typeof window.screen?.availWidth === 'number' ? window.screen.availWidth : 1440;
  const availH = typeof window.screen?.availHeight === 'number' ? window.screen.availHeight : 900;
  const w = Math.min(Math.round(width), Math.max(560, availW - 80));
  const h = Math.min(Math.round(height), Math.max(440, availH - 90));
  const baseLeft = typeof window.screenX === 'number' ? window.screenX + 48 : 60;
  const baseTop = typeof window.screenY === 'number' ? window.screenY + 48 : 50;
  const left = Math.max(0, Math.min(Math.max(0, availW - w), baseLeft + slot * 44));
  const top = Math.max(0, Math.min(Math.max(0, availH - h), baseTop + slot * 36));

  const features = `popup=yes,width=${w},height=${h},left=${Math.round(left)},top=${Math.round(top)},resizable=yes,scrollbars=no`;
  const popup = window.open(url, `visor_${params.channelId}`, features);
  if (!popup || popup.closed) {
    return { ok: false, mode: 'blocked' };
  }
  try {
    popup.focus();
  } catch {
    // Ignore cross-window focus restriction
  }
  return { ok: true, mode: 'popup', popup };
}

export async function focusDetachedWindow(params: {
  label: string;
  mode: 'tauri' | 'popup';
  popup?: Window | null;
}): Promise<boolean> {
  if (params.mode === 'tauri' && isTauri()) {
    try {
      return await invoke<boolean>('focus_detached_window', { label: params.label });
    } catch {
      return false;
    }
  }
  if (params.popup && !params.popup.closed) {
    try {
      params.popup.focus();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function closeDetachedWindowByTarget(params: {
  label: string;
  mode: 'tauri' | 'popup';
  popup?: Window | null;
}): Promise<void> {
  if (params.mode === 'tauri' && isTauri()) {
    try {
      await invoke('close_detached_window', { label: params.label });
      return;
    } catch {
      // Ignore
    }
  }
  if (params.popup && !params.popup.closed) {
    try {
      params.popup.close();
    } catch {
      // Ignore
    }
  }
}

export async function listTauriDetachedLabels(): Promise<string[] | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<string[]>('list_detached_windows');
  } catch {
    return null;
  }
}

export async function closeCurrentDetachedWindow(): Promise<void> {
  if (isTauri()) {
    try {
      const mod = await import('@tauri-apps/api/window');
      await mod.getCurrentWindow().close();
      return;
    } catch {
      // Fallback below
    }
  }
  window.close();
}
