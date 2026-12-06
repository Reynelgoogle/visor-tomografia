import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { setupTauriTiming } from './tauriTiming';
import { registerBuiltinWasmCodecs } from './dicom/wasmCodecs';

// En la app Tauri escribe visor-timing.log junto al .exe; en web no hace nada.
setupTauriTiming();
// Registra decodificadores diferidos reales para JPEG 2000 (OpenJPEG) y JPEG-LS (CharLS).
registerBuiltinWasmCodecs();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
