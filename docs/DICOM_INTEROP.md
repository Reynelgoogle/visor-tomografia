# Interoperabilidad DICOM

## Sintaxis de transferencia (lectura)

La tabla completa y actualizada puede consultarse dentro de la app en **Opciones → Métricas de rendimiento y matriz de códecs** (`TRANSFER_SYNTAX_MATRIX` en `src/dicom/dicomCodecs.ts`).

| UID | Nombre | Estado |
| --- | --- | --- |
| `1.2.840.10008.1.2` | Implicit VR Little Endian | Soportado |
| `1.2.840.10008.1.2.1` | Explicit VR Little Endian | Soportado |
| `1.2.840.10008.1.2.2` | Explicit VR Big Endian (retirado) | Soportado |
| `1.2.840.10008.1.2.1.99` | Deflated Explicit VR Little Endian | Soportado (RFC 1951 `deflate-raw`) |
| `1.2.840.10008.1.2.5` | RLE Lossless | Soportado |
| JPEG / JPEG-LS / JPEG 2000 | Encapsulados comprimidos | Hook extensible `registerDicomFrameDecoder` (requiere códec WASM externo) |

## DICOMDIR y Multi-frame

- **DICOMDIR**: se analiza `(0004,1220) DirectoryRecordSequence` y se resuelven rutas `(0004,1500)` contra los archivos de la carpeta seleccionada, informando coincidencias y archivos faltantes.
- **Multi-frame clásico**: cuando `NumberOfFrames > 1` carece de `PerFrameFunctionalGroupsSequence (5200,9230)`, se sintetiza `ImagePositionPatient` por corte usando `SpacingBetweenSlices` o `SliceThickness` y el vector normal de `IOP`.

## Objetos DICOM generados (escritura Part 10)

Todos los exportadores escriben **Explicit VR Little Endian (`1.2.840.10008.1.2.1`)** y validan round-trip con `dicomParser.parseDicom` (`validateDicomRoundTrip`):

- **DICOM SEG (`1.2.840.10008.5.1.4.1.1.66.4`)**: segmentación `BINARY` empaquetada por bits, un conjunto de planos por segmento visible.
- **Enhanced SR (`1.2.840.10008.5.1.4.1.1.88.22`)**: informe estructurado con secciones de texto y mediciones `NUM` con unidades UCUM (`mm`, `deg`, `mm2`, `[hnsf'U]`, `ml`).
- **RT Structure Set (`1.2.840.10008.5.1.4.1.1.481.3`)**: contornos cerrados planares en coordenadas físicas LPS (`mm`).
- **GSPS (`1.2.840.10008.5.1.4.1.1.11.1`)**: estado de presentación en escala de grises (VOI LUT `WW/WL`, polaridad e inversión, gráficos vectoriales y anotaciones de texto).
- **Secondary Capture (`SC`)**: captura rasterizada del visor activo.

## Anonimización en exportación

Al activar **Anonimizar (PHI)**, todos los escritores aplican el perfil elegido (`standard`, `strict` o `research`), sustituyendo identificadores y generando UIDs deterministas consistentes para mantener la relación estudio/serie sin filtrar PHI.

## Envío a PACS

Desde la pestaña **DICOM interoperable** del modal de exportación es posible descargar el archivo `.dcm` o enviarlo mediante **STOW-RS** a un servidor DICOMweb configurado.
