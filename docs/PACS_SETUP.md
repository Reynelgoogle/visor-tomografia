# Guía de Conexión PACS, DICOMweb y Worklist

El visor soporta dos vías desde **Clínica → Conectar DICOMweb / PACS DIMSE / Worklist**:

## 1. DICOMweb (navegador y escritorio Tauri)

- **Servicios**: `QIDO-RS` (búsqueda de estudios/series), `WADO-RS` (descarga de instancias), `STOW-RS` (envío de objetos `SEG`/`SR`/`RTSTRUCT`/`GSPS`/`SC`) y `UPS-RS` (`workitems` para lista de trabajo).
- **Resiliencia**: timeouts configurables y reintentos con espera exponencial (`fetchWithRetry` en `src/utils/dicomWebClient.ts`).
- **Autenticación**: token Bearer mantenido **exclusivamente en memoria** (no se persiste en `localStorage`).
- **Prueba de conexión**: botón dedicado que valida acceso y latencia antes de consultar.
- **CORS**: si usas el visor en navegador contra Orthanc, dcm4chee o DCMTK, habilita encabezados CORS para el origen del visor y los métodos `GET, POST, OPTIONS`.

### Ejemplo rápido con Orthanc local

- URL base DICOMweb: `http://127.0.0.1:8042/dicom-web`
- Puerto DIMSE por defecto: `4242`, AE Title: `ORTHANC`.

## 2. PACS clásico DIMSE (escritorio Tauri / Rust)

Implementado en `src-tauri/src/pacs.rs` y expuesto mediante `src/utils/pacsNativeBridge.ts`:

- `pacs_c_echo`: implementa negociación real `A-ASSOCIATE-RQ` + `C-ECHO-RQ` sobre TCP (DICOM PS3.8) sin código `unsafe`, con timeout y cancelación atómica.
- `pacs_c_find`, `pacs_c_move`, `pacs_c_store`, `pacs_mwl_find`, `pacs_cancel`: interfaz de comandos Tauri registrada y validada con transporte inyectable para pruebas unitarias.

### Estado y requisitos externos

- La validación contra un PACS real (Orthanc / dcm4chee) y la compilación de Rust (`cargo check` / `cargo test` en `src-tauri/`) deben ejecutarse en un equipo con toolchain Rust o en el workflow de GitHub Actions de Windows.
- Para `C-FIND`, `C-MOVE`, `C-STORE` y `MWL` completos en producción hospitalaria con TLS mutuo, se recomienda enlazar un crate DICOM completo (p. ej. `dicom-ul` / `dicom-object`) o un proxy TLS local en la red clínica.
- En modo navegador puro (sin Tauri), los sockets TCP crudos no existen por seguridad del navegador; la pestaña DIMSE lo indica claramente y sugiere usar DICOMweb o el ejecutable portable de Windows.
