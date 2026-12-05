# Plugins de IA y Cuantificación Determinista

El visor incluye una API versionada (`apiVersion: '1.0'`) en `src/utils/aiQuantification.ts` diseñada para algoritmos reproducibles de cuantificación y adaptadores externos opcionales.

## Principios clínicos y de seguridad

1. **Desactivados por defecto**: ningún plugin se ejecuta automáticamente al abrir un estudio; el usuario debe habilitarlo explícitamente (*opt-in*).
2. **Aviso obligatorio**: toda ejecución muestra el descargo de que los resultados son de apoyo cuantitativo y **no** constituyen un diagnóstico médico ni sustituyen la lectura radiológica.
3. **Aislamiento de fallos**: `runAiPluginSafely` captura cualquier excepción del plugin, registra el evento en la auditoría local y evita que el visor se bloquee.
4. **Cancelación**: los plugins aceptan `AbortSignal` y permiten detener cálculos largos.
5. **Revisión trazable**: cada hallazgo incluye coordenadas en vóxel para saltar directamente al corte correspondiente.

## Plugins integrados (100% locales y deterministas)

- **Score de calcio Agatston (`builtin-agatston-v1`)**:
  - Detecta componentes conectados por corte por encima del umbral configurado (por defecto `≥ 130 HU`) con área mínima en `mm²`.
  - Aplica pesos clásicos de Agatston según pico HU: `130–199 → ×1`, `200–299 → ×2`, `300–399 → ×3`, `≥ 400 → ×4`.
  - Puede ejecutarse sobre el volumen completo o restringido a un segmento.
- **Radiómica 3D de primer orden (`builtin-radiomics-v1`)**:
  - Calcula media, desviación estándar, mediana, IQR, P10, P90, asimetría (*skewness*), curtosis, entropía de Shannon (bits), energía e histograma de 32 bins.
  - Puede aplicarse al volumen completo o a cualquier máscara segmentada.

## Conectar un servicio de inferencia externo (esqueleto)

Se incluye `createExternalHttpAiAdapter` para conectar un microservicio propio (por ejemplo ONNX Runtime, MONAI Deploy o servidor hospitalario interno) vía HTTPS:

```ts
import { createExternalHttpAiAdapter, registerAiQuantPlugin } from './utils/aiQuantification';

const plugin = createExternalHttpAiAdapter({
  id: 'hospital-monai-lung',
  name: 'Nódulos pulmonares (MONAI interno)',
  description: 'Servicio hospitalario en red privada',
  endpointUrl: 'https://ai.hospital.local/v1/infer',
  modalities: ['CT']
});

registerAiQuantPlugin(plugin);
```

> Requiere configurar previamente el endpoint HTTPS, CORS/TLS y validación clínica institucional.
