import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { notifyTauriWindowReady, setupTauriTiming } from './tauriTiming';
import { registerBuiltinWasmCodecs } from './dicom/wasmCodecs';

// En la app Tauri escribe visor-timing.log junto al .exe; en web no hace nada.
setupTauriTiming();
// Registra decodificadores diferidos reales para JPEG 2000 (OpenJPEG) y JPEG-LS (CharLS).
registerBuiltinWasmCodecs();

function RootShell() {
  useEffect(() => {
    notifyTauriWindowReady();
  }, []);

  return (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootShell />
  </React.StrictMode>
);
