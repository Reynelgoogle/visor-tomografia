import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import {
  Crosshair,
  Eye,
  EyeOff,
  Fullscreen,
  Minimize2,
  RefreshCw,
  SunMoon,
  X
} from 'lucide-react';
import { Viewport2D } from './Viewport2D';
import type {
  AngleMeasurement,
  Camera3DState,
  ClipBox,
  CobbAngleMeasurement,
  HuProbe,
  LengthMeasurement,
  MprCut3DMode,
  Plane2D,
  RecistMeasurement,
  RoiMeasurement,
  TextAnnotation,
  ViewName,
  Viewport2DTransformState
} from '../types/dicom';
import {
  closeCurrentDetachedWindow,
  createDetachedChannel,
  getDetachedWantsFullscreen,
  toggleTargetFullscreen,
  WINDOW_INSTANCE_ID,
  type DetachedBridgeMessage,
  type DetachedSessionPayload,
  type DetachedSyncPatch
} from '../utils/detachedWindowBridge';
import type { SegmentationMask } from '../utils/segmentationEngine';

const Viewport3D = lazy(() =>
  import('./Viewport3D').then((m) => ({ default: m.Viewport3D }))
);

interface DetachedViewAppProps {
  channelId: string;
}

const VIEW_LABELS: Record<ViewName, string> = {
  axial: 'Axial',
  coronal: 'Coronal',
  sagital: 'Sagital',
  volume: '3D Volumétrico'
};

export const DetachedViewApp: React.FC<DetachedViewAppProps> = ({ channelId }) => {
  const [session, setSession] = useState<DetachedSessionPayload | null>(() => {
    try {
      const opener = window.opener as Window | null;
      return opener?.__VISOR_DETACHED_GET__?.(channelId) ?? null;
    } catch {
      return null;
    }
  });
  const [activeView, setActiveView] = useState<ViewName>(session?.view ?? 'axial');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showFsBanner, setShowFsBanner] = useState<boolean>(() => getDetachedWantsFullscreen() && !isTauri());
  const [timedOut, setTimedOut] = useState<boolean>(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const rootContainerRef = useRef<HTMLDivElement | null>(null);
  const localSeqRef = useRef<number>(900_000);

  const initializedViewRef = useRef<boolean>(Boolean(session));

  // Sync window title with detached study/view
  useEffect(() => {
    if (!session) return;
    const prefix = VIEW_LABELS[activeView] || 'Vista';
    const patient = session.anonymize ? 'Estudio (Anónimo)' : session.title;
    document.title = `${prefix} · ${patient} — Visor de Tomografía`;
  }, [session, activeView]);

  // Keep local ViewName synced when snapshot first arrives
  useEffect(() => {
    if (session?.view && !initializedViewRef.current) {
      initializedViewRef.current = true;
      setActiveView(session.view);
    }
  }, [session?.view]);

  const sendSyncPatch = useCallback(
    (patch: DetachedSyncPatch) => {
      try {
        const opener = window.opener as Window | null;
        opener?.__VISOR_DETACHED_SYNC__?.(channelId, patch, WINDOW_INSTANCE_ID);
      } catch {
        // Opener may not exist in Tauri separate WebView2 window
      }
      channelRef.current?.postMessage({
        type: 'SYNC',
        channelId,
        senderId: WINDOW_INSTANCE_ID,
        patch
      } satisfies DetachedBridgeMessage);
    },
    [channelId]
  );

  // Connect BroadcastChannel + handshake HELLO until snapshot arrives
  useEffect(() => {
    const ch = createDetachedChannel();
    channelRef.current = ch;

    const handleMsg = (ev: MessageEvent<DetachedBridgeMessage>) => {
      const msg = ev.data;
      if (!msg || msg.channelId !== channelId || msg.senderId === WINDOW_INSTANCE_ID) return;
      if (msg.type === 'SNAPSHOT') {
        setSession(msg.payload);
        setActiveView(msg.payload.view);
        setTimedOut(false);
      } else if (msg.type === 'SYNC') {
        const p = msg.patch;
        setSession((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            ...(p.pos ? { pos: p.pos } : {}),
            ...(typeof p.ww === 'number' ? { ww: p.ww } : {}),
            ...(typeof p.wl === 'number' ? { wl: p.wl } : {}),
            ...(p.lutShape ? { lutShape: p.lutShape } : {}),
            ...(typeof p.invert === 'boolean' ? { invert: p.invert } : {}),
            ...(p.colormap ? { colormap: p.colormap } : {}),
            ...(p.projMode ? { projMode: p.projMode } : {}),
            ...(typeof p.slabMm === 'number' ? { slabMm: p.slabMm } : {}),
            ...(typeof p.obliqueDeg === 'number' ? { obliqueDeg: p.obliqueDeg } : {}),
            ...(typeof p.obliqueTiltDeg === 'number' ? { obliqueTiltDeg: p.obliqueTiltDeg } : {}),
            ...(typeof p.showCrosshairs === 'boolean' ? { showCrosshairs: p.showCrosshairs } : {}),
            ...(typeof p.showOverlays === 'boolean' ? { showOverlays: p.showOverlays } : {}),
            ...(p.transforms ? { transforms: p.transforms } : {}),
            ...(p.camera3D ? { camera3D: p.camera3D } : {}),
            ...(p.settings3D ? { settings3D: p.settings3D } : {}),
            ...(p.clipBox ? { clipBox: p.clipBox } : {}),
            ...(p.mprCutMode ? { mprCutMode: p.mprCutMode } : {}),
            ...(typeof p.mprCutFlip === 'boolean' ? { mprCutFlip: p.mprCutFlip } : {})
          };
        });
      }
    };

    if (ch) {
      ch.addEventListener('message', handleMsg);
      if (!session) {
        ch.postMessage({ type: 'HELLO', channelId, senderId: WINDOW_INSTANCE_ID } satisfies DetachedBridgeMessage);
      }
    }

    let retryTimer: number | undefined;
    let timeoutTimer: number | undefined;
    if (!session) {
      retryTimer = window.setInterval(() => {
        try {
          const opener = window.opener as Window | null;
          const snap = opener?.__VISOR_DETACHED_GET__?.(channelId);
          if (snap) {
            setSession(snap);
            setActiveView(snap.view);
            return;
          }
        } catch {
          // Ignore
        }
        ch?.postMessage({
          type: 'HELLO',
          channelId,
          senderId: WINDOW_INSTANCE_ID
        } satisfies DetachedBridgeMessage);
      }, 220);
      timeoutTimer = window.setTimeout(() => {
        setTimedOut(true);
      }, 6500);
    }

    const notifyClosed = () => {
      try {
        const opener = window.opener as Window | null;
        opener?.__VISOR_DETACHED_CLOSED__?.(channelId);
      } catch {
        // Ignore
      }
      ch?.postMessage({
        type: 'CLOSED',
        channelId,
        senderId: WINDOW_INSTANCE_ID
      } satisfies DetachedBridgeMessage);
    };

    window.addEventListener('beforeunload', notifyClosed);

    return () => {
      window.removeEventListener('beforeunload', notifyClosed);
      if (retryTimer) window.clearInterval(retryTimer);
      if (timeoutTimer) window.clearTimeout(timeoutTimer);
      if (ch) {
        ch.removeEventListener('message', handleMsg);
        ch.close();
      }
      channelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId]);

  const handleToggleFullscreen = useCallback(async () => {
    setShowFsBanner(false);
    const res = await toggleTargetFullscreen(isTauri() ? null : rootContainerRef.current);
    if (res === 'tauri') {
      setIsFullscreen((v) => !v);
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        void handleToggleFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleToggleFullscreen]);

  const segMask = useMemo<SegmentationMask | null>(() => {
    if (!session?.segMaskData) return null;
    const { nx, ny, nz } = session.volume;
    if (session.segMaskData.length !== nx * ny * nz) return null;
    return {
      volumeId: session.volume.id,
      nx,
      ny,
      nz,
      data: session.segMaskData,
      version: 1,
      undoStack: [],
      erasedCount: 0
    };
  }, [session?.segMaskData, session?.volume]);

  const updateLocal = useCallback(
    (updater: (prev: DetachedSessionPayload) => DetachedSessionPayload, syncPatch?: DetachedSyncPatch) => {
      setSession((prev) => (prev ? updater(prev) : prev));
      if (syncPatch) sendSyncPatch(syncPatch);
    },
    [sendSyncPatch]
  );

  const handleMoveCursor = useCallback(
    (nextPos: { x: number; y: number; z: number }) => {
      updateLocal((prev) => ({ ...prev, pos: nextPos }), { pos: nextPos });
    },
    [updateLocal]
  );

  const handleWindowChange = useCallback(
    (nextWW: number, nextWL: number) => {
      updateLocal((prev) => ({ ...prev, ww: nextWW, wl: nextWL }), { ww: nextWW, wl: nextWL });
    },
    [updateLocal]
  );

  const handleTransformChange = useCallback(
    (plane: Plane2D, next: Viewport2DTransformState) => {
      updateLocal((prev) => {
        const nextTransforms = { ...prev.transforms, [plane]: next };
        sendSyncPatch({ transforms: nextTransforms });
        return { ...prev, transforms: nextTransforms };
      });
    },
    [updateLocal, sendSyncPatch]
  );

  const handleCamera3DChange = useCallback(
    (next: Camera3DState) => {
      updateLocal((prev) => ({ ...prev, camera3D: next }), { camera3D: next });
    },
    [updateLocal]
  );

  const handleMprCutChange = useCallback(
    (mode: MprCut3DMode) => {
      updateLocal((prev) => ({ ...prev, mprCutMode: mode }), { mprCutMode: mode });
    },
    [updateLocal]
  );

  const handleAddLength = useCallback(
    (m: Omit<LengthMeasurement, 'id'>) => {
      const id = localSeqRef.current++;
      updateLocal((prev) => ({ ...prev, lengths: [...prev.lengths, { ...m, id }] }), { addLength: m });
    },
    [updateLocal]
  );
  const handleAddAngle = useCallback(
    (a: Omit<AngleMeasurement, 'id'>) => {
      const id = localSeqRef.current++;
      updateLocal((prev) => ({ ...prev, angles: [...prev.angles, { ...a, id }] }), { addAngle: a });
    },
    [updateLocal]
  );
  const handleAddRoi = useCallback(
    (r: Omit<RoiMeasurement, 'id'>) => {
      const id = localSeqRef.current++;
      updateLocal((prev) => ({ ...prev, rois: [...prev.rois, { ...r, id }] }), { addRoi: r });
    },
    [updateLocal]
  );
  const handleAddProbe = useCallback(
    (p: Omit<HuProbe, 'id'>) => {
      const id = localSeqRef.current++;
      updateLocal((prev) => ({ ...prev, probes: [...prev.probes, { ...p, id }] }), { addProbe: p });
    },
    [updateLocal]
  );
  const handleAddAnnotation = useCallback(
    (a: Omit<TextAnnotation, 'id'>) => {
      const id = localSeqRef.current++;
      updateLocal((prev) => ({ ...prev, textAnnotations: [...prev.textAnnotations, { ...a, id }] }), {
        addAnnotation: a
      });
    },
    [updateLocal]
  );
  const handleAddCobb = useCallback(
    (c: Omit<CobbAngleMeasurement, 'id'>) => {
      const id = localSeqRef.current++;
      updateLocal((prev) => ({ ...prev, cobbAngles: [...prev.cobbAngles, { ...c, id }] }), { addCobb: c });
    },
    [updateLocal]
  );
  const handleAddRecist = useCallback(
    (r: Omit<RecistMeasurement, 'id'>) => {
      const id = localSeqRef.current++;
      updateLocal((prev) => ({ ...prev, recistMeasures: [...prev.recistMeasures, { ...r, id }] }), {
        addRecist: r
      });
    },
    [updateLocal]
  );

  if (!session) {
    return (
      <div className="h-screen w-screen bg-[#F1F0EA] text-[#191C24] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-[#DEDAD0] bg-[#FBFAF6] p-6 shadow-sm space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[#24406F]">
            Ventana independiente · Visor de Tomografía
          </div>
          <h1 className="text-base font-semibold">
            {timedOut ? 'No se recibió respuesta de la ventana principal' : 'Conectando estudio desacoplado…'}
          </h1>
          <p className="text-sm text-[#6A6E78]">
            {timedOut
              ? 'Asegúrate de mantener abierta la ventana principal del visor y reintenta la conexión.'
              : 'Sincronizando volumen DICOM y estado clínico en tiempo real…'}
          </p>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setTimedOut(false);
                channelRef.current?.postMessage({
                  type: 'HELLO',
                  channelId,
                  senderId: WINDOW_INSTANCE_ID
                } satisfies DetachedBridgeMessage);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#24406F] text-white text-xs font-medium hover:bg-[#1C3258]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reintentar sincronización
            </button>
            <button
              type="button"
              onClick={() => void closeCurrentDetachedWindow()}
              className="px-3 py-1.5 rounded-md border border-[#DEDAD0] bg-[#FBFAF6] text-xs font-medium text-[#3A3D45] hover:bg-[#EAE7DF]"
            >
              Cerrar ventana
            </button>
          </div>
        </div>
      </div>
    );
  }

  const displayTitle = session.anonymize ? 'Estudio (Anónimo)' : session.title;
  const effectiveClipBox: ClipBox = session.clipBox;

  return (
    <div ref={rootContainerRef} className="h-screen w-screen flex flex-col bg-[#F1F0EA] text-[#191C24] overflow-hidden">
      {/* Compact Intuitive Header */}
      <header className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#FBFAF6] border-b border-[#DEDAD0] shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-[#24406F] text-[#FBFAF6] font-mono text-[10.5px] font-bold shrink-0">
            {session.volume.meta.modality || 'CT'}
          </span>
          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold truncate text-[#191C24]">{displayTitle}</div>
            {session.subtitle && !session.anonymize && (
              <div className="text-[10.5px] text-[#6A6E78] truncate">{session.subtitle}</div>
            )}
          </div>
        </div>

        {/* Plane / 3D Switcher inside detached window */}
        <div className="inline-flex items-center rounded border border-[#D4CFC2] bg-[#F1F0EA] p-0.5 shrink-0">
          {(['axial', 'coronal', 'sagital', 'volume'] as ViewName[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setActiveView(v)}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                activeView === v
                  ? 'bg-[#24406F] text-[#FBFAF6]'
                  : 'text-[#555963] hover:text-[#191C24]'
              }`}
            >
              {v === 'volume' ? '3D' : v.charAt(0).toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {activeView !== 'volume' && (
            <>
              <button
                type="button"
                onClick={() =>
                  updateLocal(
                    (prev) => ({ ...prev, showCrosshairs: !prev.showCrosshairs }),
                    { showCrosshairs: !session.showCrosshairs }
                  )
                }
                title="Mostrar / ocultar líneas de referencia MPR"
                className={`p-1.5 rounded border text-xs transition-colors ${
                  session.showCrosshairs
                    ? 'bg-[#24406F]/10 border-[#24406F]/50 text-[#24406F]'
                    : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78]'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  updateLocal(
                    (prev) => ({ ...prev, invert: !prev.invert }),
                    { invert: !session.invert }
                  )
                }
                title="Invertir escala de grises"
                className={`p-1.5 rounded border text-xs transition-colors ${
                  session.invert
                    ? 'bg-[#24406F]/10 border-[#24406F]/50 text-[#24406F]'
                    : 'bg-[#F6F3EC] border-[#DEDAD0] text-[#6A6E78]'
                }`}
              >
                <SunMoon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  updateLocal(
                    (prev) => ({ ...prev, showOverlays: !prev.showOverlays }),
                    { showOverlays: !session.showOverlays }
                  )
                }
                title="Mostrar / ocultar overlays DICOM"
                className="p-1.5 rounded border border-[#DEDAD0] bg-[#F6F3EC] text-[#6A6E78] hover:text-[#191C24]"
              >
                {session.showOverlays ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            title={isFullscreen ? 'Salir de pantalla completa (F11 / Esc)' : 'Pantalla completa (F11)'}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11.5px] font-medium transition-colors ${
              isFullscreen
                ? 'bg-[#24406F] border-[#24406F] text-[#FBFAF6]'
                : 'bg-[#F6F3EC] border-[#D4CFC2] text-[#191C24] hover:border-[#24406F]'
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Fullscreen className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Restaurar' : 'Pantalla completa'}</span>
          </button>
          <button
            type="button"
            onClick={() => void closeCurrentDetachedWindow()}
            title="Cerrar ventana independiente y volver a la ventana principal"
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#D4CFC2] bg-[#F6F3EC] text-[11.5px] text-[#3A3D45] hover:text-rose-700 hover:border-rose-300"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Reacoplar</span>
          </button>
        </div>
      </header>

      {showFsBanner && !isFullscreen && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#24406F] text-[#FBFAF6] text-xs shrink-0">
          <span>El navegador requiere un clic en esta ventana para entrar en pantalla completa.</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              className="px-2.5 py-0.5 rounded bg-[#FBFAF6] text-[#24406F] font-semibold hover:bg-[#EAE7DF]"
            >
              Activar ahora
            </button>
            <button
              type="button"
              onClick={() => setShowFsBanner(false)}
              className="text-white/80 hover:text-white"
            >
              Ocultar
            </button>
          </div>
        </div>
      )}

      {/* Main Viewport Surface */}
      <main className="flex-1 min-h-0 p-2 flex">
        <div className="flex-1 min-h-0 min-w-0 flex [&>*]:flex-1">
          {activeView === 'volume' ? (
            <Suspense
              fallback={
                <div className="flex-1 min-h-0 grid place-items-center rounded-lg border border-[#DEDAD0] bg-[#FBFAF6] text-sm text-[#6A6E78]">
                  Inicializando motor 3D WebGL2…
                </div>
              }
            >
              <Viewport3D
                volume={session.volume}
                pos={session.pos}
                ww={session.ww}
                wl={session.wl}
                clipBox={effectiveClipBox}
                camera={session.camera3D}
                settings={session.settings3D}
                segMask={segMask}
                segMaskVersion={1}
                segments={session.segments}
                showBaseVolume
                isolatedSegId={null}
                tool3D="orbit"
                undoSculptCount={0}
                hasSculptCuts={false}
                isActive
                isExpanded
                onActivate={() => undefined}
                onToggleExpand={() => void handleToggleFullscreen()}
                onToggleFullscreen={() => void handleToggleFullscreen()}
                isFullscreen={isFullscreen}
                onCameraChange={handleCamera3DChange}
                onResetCamera={() =>
                  handleCamera3DChange({ yaw: 0.48, pitch: -0.2, dist: 2.15 })
                }
                onTool3DChange={() => undefined}
                onLassoSculpt={() => undefined}
                onRemoveTable={() => undefined}
                onUndoSculpt={() => undefined}
                onRestoreSculpt={() => undefined}
                onDisable3D={() => setActiveView('axial')}
                mprCutMode={session.mprCutMode}
                mprCutFlip={session.mprCutFlip}
                onMprCutModeChange={handleMprCutChange}
                onMprCutFlipToggle={() =>
                  updateLocal(
                    (prev) => ({ ...prev, mprCutFlip: !prev.mprCutFlip }),
                    { mprCutFlip: !session.mprCutFlip }
                  )
                }
              />
            </Suspense>
          ) : (
            <Viewport2D
              plane={activeView}
              volume={session.volume}
              pos={session.pos}
              ww={session.ww}
              wl={session.wl}
              invert={session.invert}
              colormap={session.colormap}
              projMode={session.projMode}
              slabMm={session.slabMm}
              obliqueDeg={session.obliqueDeg}
              obliqueTiltDeg={session.obliqueTiltDeg}
              interpolation={session.interpolation}
              showCrosshairs={session.showCrosshairs}
              tool="explore"
              roiShape="ellipse"
              isActive
              isExpanded
              transform={session.transforms[activeView]}
              lengths={session.lengths}
              angles={session.angles}
              rois={session.rois}
              probes={session.probes}
              textAnnotations={session.textAnnotations}
              segMask={segMask}
              segMaskVersion={1}
              segments={session.segments}
              showSegOverlay2D
              isolatedSegId={null}
              showOverlays={session.showOverlays}
              onActivate={() => undefined}
              onToggleExpand={() => void handleToggleFullscreen()}
              onToggleFullscreen={() => void handleToggleFullscreen()}
              isFullscreen={isFullscreen}
              onMoveCursor={handleMoveCursor}
              onWindowChange={handleWindowChange}
              onTransformChange={handleTransformChange}
              onAddLength={handleAddLength}
              onAddAngle={handleAddAngle}
              onAddRoi={handleAddRoi}
              onAddProbe={handleAddProbe}
              onAddAnnotation={handleAddAnnotation}
              onSegmentSeed={() => undefined}
              onBrushStroke={() => undefined}
              onBrushStrokeEnd={() => undefined}
              lutShape={session.lutShape}
              cobbAngles={session.cobbAngles}
              recistMeasures={session.recistMeasures}
              shutterBoxes={session.shutterBoxes}
              importedRtRois={session.importedRtRois}
              petSuvParams={session.volume.meta.modality === 'PT' ? session.petSuvParams : null}
              onAddCobb={handleAddCobb}
              onAddRecist={handleAddRecist}
            />
          )}
        </div>
      </main>
    </div>
  );
};
