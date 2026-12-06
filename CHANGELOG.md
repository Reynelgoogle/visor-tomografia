# Changelog

## 2026-12-06 — Módulos avanzados estilo Weasis y gestor multiventana (MDI)

- **Decodificadores DICOM reales (carga diferida)**: integración de OpenJPEG (`@cornerstonejs/codec-openjpeg`) para **JPEG 2000** (`1.2.840.10008.1.2.4.90/.91/.92/.93`) y CharLS (`@cornerstonejs/codec-charls`) para **JPEG-LS** (`1.2.840.10008.1.2.4.80/.81`), con respaldo automático en JS puro compatible con `file://` (Tauri portable) y Node.
- **Gestor multiventana y pestañas de estudios**: barra superior de estudios abiertos (`StudyWorkspaceBar`) y área multipanel (`MultiWindowGrid`) con apertura simultánea de varios estudios (`+ Nuevo estudio` / menú **Ventanas**), modos **Pestaña**, **Mosaico 1×2**, **Cuadrícula 2×2** y **Subventanas flotantes arrastrables y redimensionables (MDI)**, cascada automática y **scroll sincronizado** entre estudios.
- **Lectores DICOM acompañantes (`dicomCompanionReader.ts`)**: auto-detección e importación de `SEG` (binario/fraccional), `SR` (árbol recursivo `ContentSequence`), `RTSTRUCT` (superposición 2D y rasterización a máscara 3D editable), `GSPS` (ventana, polaridad, gráficos y texto) y `KOS` (lectura y escritura `Key Object Selection`).
- **Exportador ZIP + `DICOMDIR` real (`dicomPackageExporter.ts`)**: exportación anonimizada de serie o estudio completo con índice `DICOMDIR` estándar `(0004,1220)`, grabación opcional de *shutters* negros directamente en los píxeles exportados y `ANNOTATIONS.xml`.
- **Herramientas clínicas 2D y 3D**: curvas **VOI LUT no lineales** (`linear`, `sigmoid` PS3.3 C.11.2.1.3.1, `logarithmic`, `exponential`), **lupa circular interactiva** (`2×–4×`), **ángulo de Cobb**, **RECIST bidimensional perpendicular**, **calibración espacial manual (`mm`)**, **ocultación de texto quemado (*shutters* PHI)**, **imágenes clave (KOS)** con estrella en cabecera y **corte 3D por planos MPR (*Crosshair Cut*)** (`axial`/`coronal`/`sagital`/`octant` + invertir lado).
- **Cine 4D / multifase, PET SUVbw, Dicomizer y XML seguro**: modal `WeasisToolsModal` con reproducción 4D sincronizada, cálculo real de `SUVbw` con corrección de decaimiento (aviso *estimado* ante ajuste manual), conversión de `PNG`/`JPEG` → DICOM SC y `PDF` → Encapsulated PDF DICOM (`1.2.840.10008.5.1.4.1.1.104.1`), e importación/exportación XML inmune a XXE/DTD.

## 2026-12-05 — Evolución integral de estación DICOM (Fases 1–7)

### Fase 1 · Biblioteca local, sesión y Hanging Protocols
- Biblioteca local en IndexedDB v2 (`visor_tomo_library_db`) con descarga automática a OPFS para volúmenes `>= 32 MB`, miniaturas axiales, búsqueda, filtros, etiquetas, favoritos y borrado seguro.
- Migración automática silenciosa de anotaciones heredadas en `localStorage`.
- Autoguardado diferido de sesión y banner opcional de restauración en pantalla vacía (bloqueado automáticamente tras cierre de sesión `loggedOut`).
- Motor de Hanging Protocols con 7 reglas integradas, prioridades y editor CRUD.

### Fase 2 · Rendimiento, Workers, caché LRU, códecs y DICOMDIR
- Caché LRU acotada por bytes (`volumeMemoryCache` 768 MB / `maskMemoryCache` 256 MB).
- Monitor de rendimiento con buffer circular (`perfMonitor.ts`).
- Soporte real de lectura para `Deflated Explicit VR Little Endian (1.2.840.10008.1.2.1.99)` y matriz explícita de sintaxis de transferencia.
- Parser `DICOMDIR` `(0004,1220)` con resolución de rutas y reporte de faltantes.
- Síntesis IPP para estudios multi-frame clásicos sin `5200,9230`.
- Web Worker modular (`dicomWorker.ts`) con cancelación y respaldo en hilo principal.
- Respaldo MIP axial 2D por software en `Viewport3D` cuando WebGL2 no está disponible.

### Fase 3 · Exportación DICOM interoperable e informes estructurados
- Escritores DICOM Part 10 puros en TypeScript: `SEG`, `Enhanced SR`, `RTSTRUCT` y `GSPS` con validación round-trip (`dicomParser.parseDicom`) y anonimización sin fugas PHI.
- 7 plantillas clínicas estructuradas, plantillas personalizadas, borradores por serie e inserción deduplicada de mediciones.
- Exportación `CSV`, `JSON` cuantitativo y detección automática del mejor formato de vídeo (`MP4`/`WebM`).

### Fase 4 · Fusión 3D rígida y herramientas 3D avanzadas
- Motor de registro rígido 3D (`registrationEngine.ts`) con inicialización LPS, optimización NCC multirresolución cancelable y registro por puntos anatómicos.
- Vista `FusionView` (`overlay`, `difference`, `side-by-side`, `flicker`) con mapa de color secundario, opacidad y badge visual de alineación manual vs automática.
- `Advanced3DModal` y `advanced3dEngine.ts`: mediciones 3D (distancia/ángulo), centerline Catmull-Rom, CPR enderezado, análisis de lumen/estenosis, ocultación reversible de hueso angio (`bit 0x80`) y exportación `.obj`.

### Fase 5 · PACS nativo Tauri, DICOMweb y CSP
- `dicomWebClient.ts` con reintentos exponenciales, timeouts, prueba de conexión y búsqueda Worklist (`UPS-RS`).
- Comandos Rust/Tauri en `src-tauri/src/pacs.rs` (`A-ASSOCIATE-RQ` + `C-ECHO-RQ` real sobre TCP, cancelación atómica y comandos `c_find`/`c_move`/`c_store`/`mwl_find`).
- Política CSP estricta no nula en `src-tauri/tauri.conf.json`.

### Fase 6 y 7 · Seguridad, UX, i18n, atajos e IA determinista
- Cifrado local opcional `AES-GCM` 256 bits (`PBKDF2-SHA256`, 250k iteraciones), roles locales (`viewer`/`reporter`/`admin`), 3 perfiles de anonimización y auditoría saneada.
- Pantalla de bloqueo (`LockScreenOverlay`) manual y por inactividad.
- Internacionalización `ES`/`EN`, modo alto contraste, paletas aptas para daltonismo (`cividis`, `inferno`), paleta de comandos (`Ctrl+K`), atajos configurables con detección de conflictos, copiar/pegar mediciones (`Alt+C`/`Alt+V`) y guía rápida opcional.
- Panel de cuantificación determinista (`AiQuantModal`) con Agatston de calcio y radiómica 3D, opt-in y aislado ante fallos.
- Suite extendida de 15 pruebas automatizadas, smoke E2E Playwright, script de benchmark y documentación técnica en `docs/`.
