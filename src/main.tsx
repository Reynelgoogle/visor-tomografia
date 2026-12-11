import React, { lazy, Suspense, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { getDetachedChannelId } from './utils/detachedWindowBridge';
import { notifyTauriWindowReady, setupTauriTiming } from './tauriTiming';
import { registerBuiltinWasmCodecs } from './dicom/wasmCodecs';

const DetachedViewApp = lazy(() =>
  import('./components/DetachedViewApp').then((m) => ({ default: m.DetachedViewApp }))
);

const detachedChannelId = getDetachedChannelId();

// En la app Tauri escribe visor-timing.log junto al .exe; en web no hace nada.
if (!detachedChannelId) {
  setupTauriTiming();
}
// Registra decodificadores diferidos reales para JPEG 2000 (OpenJPEG) y JPEG-LS (CharLS).
registerBuiltinWasmCodecs();

function RootShell() {
  useEffect(() => {
    if (!detachedChannelId) {
      notifyTauriWindowReady();
    }
  }, []);

  return (
    <ErrorBoundary>
      {detachedChannelId ? (
        <Suspense
          fallback={
            <div className="h-screen w-screen grid place-items-center bg-[#F1F0EA] text-sm text-[#6A6E78]">
              Inicializando ventana independiente…
            </div>
          }
        >
          <DetachedViewApp channelId={detachedChannelId} />
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootShell />
  </React.StrictMode>
);
