# Visor de Tomografía

Estación local-first de visualización y análisis DICOM con MPR multiplanar (axial, coronal, sagital), proyecciones MIP/MinIP/Avg, planos oblicuos, reconstrucción volumétrica 3D por GPU (**WebGL2** + respaldo MIP 2D por software), fusión/registro rígido 3D, CPR enderezado, segmentación, exportación DICOM interoperable e informes estructurados.

El visor **arranca completamente vacío** (sin fantasmas sintéticos ni estudios de demostración embebidos). Todo el procesamiento es **100% local**: ningún estudio sale de tu equipo salvo conexión explícita a tu propio PACS/DICOMweb.

**Stack**: React 19 + TypeScript estricto + Vite 8 + Tailwind CSS v4 + WebGL2 + Tauri 2 (Windows portable `.exe`). `dicom-parser`, `jspdf`, `jszip`, `vitest`.

## Capacidades principales

- **Ingestión DICOM**: archivos sueltos, carpetas, paquetes `.zip`, indexación `DICOMDIR`, deduplicación por `SOPInstanceUID`, lectura `Deflated Explicit VR Little Endian (1.2.840.10008.1.2.1.99)` y síntesis IPP en multi-frame clásico.
- **Biblioteca local y sesión**: IndexedDB v2 + descarga automática a OPFS para volúmenes `≥ 32 MB`, miniaturas, búsqueda, etiquetas, favoritos, borrado seguro y restauración opcional de última sesión (bloqueada al cerrar sesión).
- **Hanging Protocols**: 7 reglas automáticas configurables por modalidad, descripción y número de series.
- **Visualización y 3D**: MPR sincronizado, paletas aptas para daltonismo (`cividis`, `inferno`), comparación lado a lado, **Fusión y registro rígido 3D** (`overlay`, `difference`, `side-by-side`, `flicker`, NCC automático cancelable y puntos anatómicos), **CPR / Centerline** con cálculo de estenosis (%), ocultación reversible de hueso angio (`bit 0x80`) y exportación de mallas **STL** y **OBJ**.
- **Exportación e informes**: 7 plantillas clínicas estructuradas, inserción deduplicada de mediciones, PDF, `CSV`, `JSON`, vídeo (`MP4`/`WebM`) y escritores DICOM Part 10 puros (**SEG**, **Enhanced SR**, **RTSTRUCT**, **GSPS**, **SC**) con validación round-trip.
- **Cuantificación determinista (opt-in)**: API de plugins v1.0 desactivados por defecto con **Score de calcio Agatston** y **Radiómica 3D de primer orden**, aislados ante fallos.
- **PACS y Worklist**: `QIDO-RS` / `WADO-RS` / `STOW-RS` / `UPS-RS` con reintentos exponenciales y puente nativo Rust/Tauri DIMSE (`A-ASSOCIATE-RQ` + `C-ECHO-RQ` TCP y comandos `c_find`/`c_move`/`c_store`/`mwl_find`).
- **Seguridad y UX**: bóveda opcional **AES-GCM 256 bits** (`PBKDF2-SHA256`, 250k iteraciones, clave solo en memoria), bloqueo manual/por inactividad, roles locales (`viewer`/`reporter`/`admin`), 3 perfiles de anonimización, auditoría saneada, idiomas **ES/EN**, alto contraste, paleta de comandos (`Ctrl+K`) y atajos configurables.

## Scripts de desarrollo y verificación

```sh
npm install
npm run dev              # Servidor local en http://localhost:3000
npm run lint             # Verificación TypeScript estricta (tsc --noEmit)
npm test                 # Suite Vitest (geometría + fases 1–7)
npm run build            # Genera dist/
node server.js           # Sirve dist/ en el puerto 3000
node scripts/benchmark.mjs 256 256 96   # Benchmark reproducible local
```

Para abrir la ventana nativa de escritorio Tauri:

```sh
npm run tauri dev
```

Para verificar el backend Rust en un equipo con toolchain Rust instalada:

```sh
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

Para ejecutar las pruebas smoke E2E con Playwright (`@playwright/test` ya declarado en `devDependencies`):

```sh
npm install
npx playwright install chromium
npx playwright test
```

## Windows portable (sin instalador)

La versión de Windows se construye como ejecutable **portable** único con **Tauri 2** (Rust + Microsoft Edge WebView2 Runtime del sistema) mediante `.github/workflows/windows-portable.yml`.

1. Abre **Releases**: https://github.com/Reynelgoogle/visor-tomografia/releases
2. Descarga `Visor de Tomografía-Windows-Portable-1.0.0.exe`.
3. Ejecútalo desde un disco local rápido (SSD/NVMe recomendado; evita ejecutarlo desde USB lento o carpeta sincronizada).

### Requisito de WebView2 en Windows 10 vs Windows 11

- **Windows 11**: incluye Microsoft Edge WebView2 Runtime de serie.
- **Windows 10**: **no está garantizado** (especialmente en equipos recién instalados, versiones LTSC o sistemas corporativos sin Edge actualizado). Si falta o es muy antiguo, el arranque falla o se bloquea esperando la inicialización.

Para verificar si WebView2 está instalado en Windows 10/11 (PowerShell):

```powershell
Get-ItemProperty 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' -Name pv
```

Si la clave no existe (o tampoco en `HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`), instala el **Evergreen Bootstrapper** oficial desde Microsoft (`https://developer.microsoft.com/en-us/microsoft-edge/webview2/`).

### Medición y diagnóstico de arranque (`visor-timing.log`)

Cada ejecución del `.exe` escribe `visor-timing.log` en la misma carpeta que el ejecutable con dos métricas:

- `app-ready-ms`: milisegundos desde el arranque del proceso nativo hasta que la interfaz web completa su carga.
- `window-load-ms`: milisegundos desde el inicio de la navegación en WebView2 hasta el evento `load`.

Interpretación rápida:
- **`window-load-ms` alto** (p. ej. > 5.000 ms): el cuello de botella está en la carga web (recursos/red/JS). Desde la v1.0, las fuentes tipográficas van embebidas localmente sin peticiones externas al arranque.
- **`app-ready-ms` alto con `window-load-ms` bajo**: el retraso ocurre antes o durante la creación del proceso WebView2 (primer arranque en frío del perfil WebView2, antivirus/Windows Defender analizando un `.exe` sin firmar, o disco lento/USB).

Para inspeccionar la pestaña **Network** y **Performance** dentro del `.exe` en Windows:

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222"
.\Visor` de` Tomografía-Windows-Portable-1.0.0.exe
```

Luego abre `http://localhost:9222` (o `edge://inspect`) en Edge/Chrome.

### Firma digital recomendada (SmartScreen y antivirus)

El binario portable generado por CI actualmente **no está firmado con certificado Authenticode**. En Windows 10/11 con Windows Defender o antivirus corporativos, un `.exe` sin firma puede sufrir un escaneo heurístico en frío (10–30 s en el primer arranque o tras cada actualización) y avisos de SmartScreen. Para distribución clínica/institucional se recomienda firmar el `.exe` con un certificado EV/OV o **Azure Trusted Signing** en el pipeline de release.

Al habilitar actualizaciones firmadas (*auto-updater*) en el futuro, genera un par de claves (`tauri signer generate`) y guarda la clave privada como secreto en GitHub Actions (`TAURI_SIGNING_PRIVATE_KEY`); nunca la subas al repositorio.

## Documentación técnica

- [Arquitectura](docs/ARCHITECTURE.md)
- [Interoperabilidad DICOM y códecs](docs/DICOM_INTEROP.md)
- [Seguridad y privacidad clínica](docs/SECURITY_PRIVACY.md)
- [Plugins de cuantificación e IA determinista](docs/AI_PLUGINS.md)
- [Configuración PACS, DICOMweb y Worklist](docs/PACS_SETUP.md)
- [Changelog](CHANGELOG.md)

## Licencias de terceros

Las tipografías Manrope, IBM Plex Mono e Instrument Serif se distribuyen bajo SIL Open Font License 1.1. Los textos completos están en [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) y en `public/licenses/`.

## Autor, contacto y apoyo

- **Autor**: Reynel Busto
- **Facebook**: Reynel Busto
- **WhatsApp**: +5353646832
- **Instagram**: @reynelbusto
- **Email**: reynelbusto@gmail.com

## Alcance y limitaciones

Herramienta orientada a estudio, docencia, investigación y segunda opinión. **No** cuenta con certificación regulatoria (CE/FDA) para diagnóstico clínico primario. La decodificación de sintaxis JPEG/JPEG-LS/JPEG 2000 encapsuladas requiere registrar un códec WASM externo mediante `registerDicomFrameDecoder`.
