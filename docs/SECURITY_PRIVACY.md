# Seguridad y Privacidad Clínica

`visor-tomografia` procesa todas las imágenes DICOM **localmente** en el navegador o en la app de escritorio Tauri. Ningún archivo ni dato de paciente se envía a servidores externos salvo que el usuario inicie explícitamente una operación contra su propio PACS/DICOMweb.

## Cifrado local opcional (AES-GCM 256 bits)

- Implementado con WebCrypto estándar (`src/utils/securityCrypto.ts`).
- Derivación de clave mediante **PBKDF2-SHA256** con **250 000 iteraciones** y *salt* aleatorio de 16 bytes.
- Cifrado autenticado **AES-GCM** con IV aleatorio de 12 bytes por bloque.
- La contraseña **nunca** se guarda; la clave derivada (`CryptoKey`) reside únicamente en memoria RAM y se borra al bloquear o cerrar sesión.
- Se almacena solo un verificador cifrado para comprobar el desbloqueo.

## Bloqueo de sesión y protección PHI

- **Bloqueo manual**: menú **Archivo → Bloquear sesión** o atajo configurable (`Ctrl+Alt+L`).
- **Auto-bloqueo por inactividad**: configurable en minutos desde **Opciones → Seguridad**. Oculta de inmediato todo contenido clínico tras `LockScreenOverlay`.
- **Cierre seguro y limpieza de memoria**: libera caché LRU, máscaras de segmentación, snapshot de sesión y marca `loggedOut: true` para evitar restauraciones automáticas al reabrir.
- **Borrado seguro en biblioteca**: los archivos en OPFS se sobrescriben con ceros antes de eliminarse.

## Roles locales

Control de acciones en interfaz (`viewer`, `reporter`, `admin`):

- **Lector (`viewer`)**: visualización, mediciones y navegación sin exportación de informes ni borrado de estudios.
- **Informante (`reporter`)**: incluye redacción/exportación de informes y objetos DICOM.
- **Administrador (`admin`)**: acceso completo a borrado de biblioteca, configuración PACS y ajustes de seguridad.

> Nota: estos roles son locales al puesto de trabajo; para entornos multiusuario institucionales se debe integrar autenticación corporativa del hospital.

## Perfiles de anonimización

- **Estándar**: enmascara nombre, ID, fecha de nacimiento y médico referente.
- **Estricto**: elimina además institución, estación, accesión y remapea UIDs de estudio/serie/instancia de forma determinista.
- **Investigación**: conserva año de estudio, modalidad y parámetros técnicos relevantes manteniendo identidad anonimizada.

## Auditoría sin fugas

El registro de auditoría local sanea automáticamente tokens `Bearer` y direcciones de correo al exportar a CSV o JSON. No se registran datos de pacientes en la consola del navegador.

## Credenciales PACS y CSP

- Los tokens Bearer de DICOMweb se mantienen **solo en memoria** durante la sesión (nunca en `localStorage`).
- Las URLs DICOMweb se validan estrictamente (`http:`/`https:`).
- La app Tauri define una política **CSP estricta no nula** en `src-tauri/tauri.conf.json` (`object-src 'none'; frame-ancestors 'none'`).
