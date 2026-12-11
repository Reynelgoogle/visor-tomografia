# Avisos de terceros

## Tipografías incluidas

El binario distribuye localmente las siguientes tipografías, todas bajo la **SIL Open Font License 1.1 (OFL-1.1)**:

| Familia | Autor / Copyright | Licencia |
| --- | --- | --- |
| Manrope | Copyright 2018 The Manrope Project Authors | OFL-1.1 |
| IBM Plex Mono | Copyright © 2017 IBM Corp. (Reserved Font Name "Plex") | OFL-1.1 |
| Instrument Serif | Copyright 2022 The Instrument Serif Project Authors | OFL-1.1 |

Los textos completos de las licencias se incluyen en:

- `public/licenses/OFL-Manrope.txt`
- `public/licenses/OFL-IBM-Plex-Mono.txt`
- `public/licenses/OFL-Instrument-Serif.txt`

Vite copia el contenido de `public/` a `dist/`, por lo que estos archivos viajan dentro del ejecutable portable y quedan disponibles junto a la aplicación.

## Dependencias de software

El resto de dependencias de JavaScript/Rust conserva las licencias declaradas por sus respectivos paquetes en `node_modules` y en el registro de Cargo. Este documento cubre específicamente los recursos tipográficos embebidos en la aplicación.
