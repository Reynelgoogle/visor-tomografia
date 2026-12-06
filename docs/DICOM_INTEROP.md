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
| `1.2.840.10008.1.2.4.80/.81` | JPEG-LS Lossless / Near-Lossless | Soportado (CharLS WASM/JS, carga diferida) |
| `1.2.840.10008.1.2.4.90/.91/.92/.93` | JPEG 2000 Lossless / Lossy | Soportado (OpenJPEG WASM/JS, carga diferida) |
| `1.2.840.10008.1.2.4.50/.51` | JPEG Baseline / Extended | Decodificación 8-bit nativa del navegador (con aviso si `BitsStored > 8`) |

## DICOMDIR y Multi-frame

- **DICOMDIR (lectura y escritura)**: se analiza `(0004,1220) DirectoryRecordSequence` al abrir carpetas y se genera un índice `DICOMDIR` estándar (`PATIENT → STUDY → SERIES → IMAGE`) al exportar paquetes `.zip` completos (con anonimización y *shutters* PHI opcionales aplicados a píxeles).
- **Multi-frame clásico**: cuando `NumberOfFrames > 1` carece de `PerFrameFunctionalGroupsSequence (5200,9230)`, se sintetiza `ImagePositionPatient` por corte usando `SpacingBetweenSlices` o `SliceThickness` y el vector normal de `IOP`.

## Objetos DICOM generados e importados (Part 10)

Todos los exportadores escriben **Explicit VR Little Endian (`1.2.840.10008.1.2.1`)** y validan round-trip con `dicomParser.parseDicom` (`validateDicomRoundTrip`). Además, `dicomCompanionReader.ts` detecta e importa automáticamente `SEG`, `SR`, `RTSTRUCT`, `GSPS` y `KOS`:

- **DICOM SEG (`1.2.840.10008.5.1.4.1.1.66.4`)**: lectura y escritura `BINARY` (empaquetada por bits) y lectura `FRACTIONAL` 8-bit.
- **Enhanced / Basic SR (`1.2.840.10008.5.1.4.1.1.88.*`)**: escritura y lectura recursiva de `ContentSequence (0040,a730)` con unidades UCUM.
- **RT Structure Set (`1.2.840.10008.5.1.4.1.1.481.3`)**: escritura, superposición de contornos axiales 2D y rasterización a máscara 3D editable.
- **GSPS (`1.2.840.10008.5.1.4.1.1.11.1`)**: lectura y escritura de ventana (`WW/WL`), polaridad, gráficos vectoriales y anotaciones de texto.
- **Key Object Selection / KOS (`1.2.840.10008.5.1.4.1.1.88.59`)**: marcado, lectura y exportación de imágenes clave.
- **Encapsulated PDF (`1.2.840.10008.5.1.4.1.1.104.1`) y Secondary Capture (`SC`)**: Dicomizer integrado desde `PDF`, `PNG` y `JPEG`.
- **Anotaciones XML**: exportación e importación con parser de lista blanca (rechaza `<!DOCTYPE` / `<!ENTITY`).

## Anonimización en exportación

Al activar **Anonimizar (PHI)**, todos los escritores aplican el perfil elegido (`standard`, `strict` o `research`), sustituyendo identificadores y generando UIDs deterministas consistentes para mantener la relación estudio/serie sin filtrar PHI.

## Envío a PACS

Desde la pestaña **DICOM interoperable** del modal de exportación es posible descargar el archivo `.dcm` o enviarlo mediante **STOW-RS** a un servidor DICOMweb configurado.
