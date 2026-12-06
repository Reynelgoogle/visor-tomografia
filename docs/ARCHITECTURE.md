# Arquitectura de `visor-tomografia`

Estación de visualización DICOM local-first construida con **React 19**, **TypeScript estricto**, **Vite 8**, **Tailwind CSS v4**, **WebGL2** y **Tauri 2** (ejecutable portable para Windows). El visor arranca completamente vacío: no incluye fantasmas sintéticos ni estudios de demostración embebidos.

## Capas principales

1. **Ingestión y geometría DICOM (`src/dicom/`)**
   - `dicomLoader.ts`: lectura Part 10 con `dicom-parser`, agrupación por Paciente → Estudio → Serie, deduplicación por `SOPInstanceUID`, soporte ZIP (`jszip`), indexación `DICOMDIR`, descompresión `Deflated Explicit VR Little Endian` y síntesis IPP en multiframe clásico.
   - `dicomCodecs.ts`: matriz explícita de sintaxis de transferencia soportadas y descompresión RFC 1951 (`DecompressionStream('deflate-raw')`).
   - `dicomDirParser.ts`: recorrido de `DirectoryRecordSequence (0004,1220)` y resolución de rutas relativas.
   - `dicomGeometry.ts`: reconstrucción LPS, cosenos directores (`IOP`), `gantryTiltDeg` y `voxelToPatientLPS`.
   - `dicomWriter.ts`: escritores puros TypeScript (Explicit VR Little Endian) para `SEG`, `SR` (Enhanced SR), `RTSTRUCT` y `GSPS`, con validación round-trip.
   - `emptyVolume.ts`: volumen interno vacío (`0` estudios) cuando no hay carga activa.

2. **Motores de cálculo (`src/utils/` y `src/workers/`)**
   - `mprEngine.ts`: muestreo MPR axial/coronal/sagital, MIP/MinIP/Avg, planos oblicuos e interpolación lineal/vecino.
   - `segmentationEngine.ts`: máscaras `Uint8Array`, Region Growing 3D, umbral, pincel 2D, lazo 3D con historial deshacer y exportación STL binaria.
   - `registrationEngine.ts`: registro rígido 3D (`tx/ty/tz/rx/ry/rz/scale`), inicialización desde LPS, optimización NCC multirresolución cancelable y alineación por puntos anatómicos.
   - `advanced3dEngine.ts`: mediciones 3D (distancia/ángulo), centerline Catmull-Rom remuestreada, marcos de Bishop sin torsión, CPR enderezado, análisis de lumen y estenosis (%), ocultación reversible de hueso angio (`bit 0x80`) y exportación Wavefront `.obj`.
   - `aiQuantification.ts`: registro de plugins deterministas v1.0 (Agatston de calcio y radiómica 3D de primer orden), desactivados por defecto y aislados con `runAiPluginSafely`.
   - `dicomWorker.ts` / `workerClient.ts`: descarga fuera del hilo principal con cancelación por `AbortSignal` y respaldo transparente en hilo principal.
   - `volumeLruCache.ts` y `perfMonitor.ts`: caché LRU acotada por bytes (`768 MB` volúmenes, `256 MB` máscaras) e instrumentación con buffer circular.

3. **Persistencia local, seguridad e interop (`src/utils/`)**
   - `studyLibraryDb.ts`: IndexedDB versionada (`visor_tomo_library_db`, v2), descarga automática a OPFS para volúmenes `>= 32 MB`, miniaturas axiales, etiquetas, favoritos, borrado seguro (sobrescritura con ceros en OPFS) y migración de anotaciones heredadas.
   - `securityCrypto.ts`: bóveda opcional `AES-GCM` 256 bits con `PBKDF2-SHA256` (`250 000` iteraciones), clave solo en memoria, roles locales (`viewer`/`reporter`/`admin`), perfiles de anonimización (`standard`/`strict`/`research`) y exportación de auditoría saneada.
   - `sessionManager.ts`: autoguardado diferido del estado de lectura; respeta `security.loggedOut` para evitar restauraciones tras cierre de sesión.
   - `hangingProtocols.ts`: reglas automáticas por modalidad, descripción y número de series.
   - `dicomWebClient.ts` y `pacsNativeBridge.ts`: cliente QIDO-RS/WADO-RS/STOW-RS/UPS-RS con reintentos exponenciales y puente tipado hacia comandos Rust/Tauri DIMSE.

4. **Interfaz (`src/components/` y `src/App.tsx`)**
   - Identidad visual **Marfil Galería** (`#F1F0EA`, `#FBFAF6`, `#24406F`, `#DEDAD0`), manteniendo fondo oscuro exclusivamente dentro de los lienzos médicos.
   - `Viewport2D.tsx`, `Viewport3D.tsx` (WebGL2 + respaldo MIP axial 2D por software), `CompareView.tsx`, `FusionView.tsx`.
   - Modales desacoplados: `StudyLibraryModal`, `ExportReportModal`, `Advanced3DModal`, `AiQuantModal`, `DicomWebModal`, `SecurityHubModal`, `CommandPaletteModal`, `LockScreenOverlay`, `OnboardingModal`, `WeasisToolsModal`, `DicomTagsModal` y `OptionsModal` (créditos y donaciones intactos).

5. **Backend de escritorio (`src-tauri/`)**
   - `main.rs`: comandos `save_timing_log`, `pacs_c_echo`, `pacs_c_find`, `pacs_c_move`, `pacs_c_store`, `pacs_mwl_find`, `pacs_cancel`.
   - `pacs.rs`: cliente TCP en Rust seguro (sin `unsafe`) para `A-ASSOCIATE-RQ` y `C-ECHO-RQ` DICOM PS3.8 con cancelación atómica y timeouts.
   - `tauri.conf.json`: política CSP estricta no nula.
