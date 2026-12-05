import type {
  AgatstonLesion,
  AgatstonSummary,
  AiInferenceFinding,
  AiQuantPluginV1,
  AiRadiomicsResult,
  VolumeData
} from '../types/dicom';

export const AI_CLINICAL_DISCLAIMER =
  'Apoyo a la decisión cuantitativa, no diagnóstico autónomo. Requiere revisión y validación humana.';

const ENABLED_PLUGINS_KEY = 'visor_tomo_ai_enabled_v1';

/* ======================== Plugin Registry (Versioned 1.0, Disabled by Default) ======================== */

const pluginRegistry = new Map<string, AiQuantPluginV1>();

export function registerAiQuantPlugin(plugin: AiQuantPluginV1): void {
  if (plugin.apiVersion !== '1.0') {
    throw new Error(`Versión de API de plugin IA no soportada: ${String(plugin.apiVersion)}`);
  }
  pluginRegistry.set(plugin.id, plugin);
}

export function unregisterAiQuantPlugin(id: string): void {
  pluginRegistry.delete(id);
}

export function listAiQuantPlugins(): AiQuantPluginV1[] {
  return Array.from(pluginRegistry.values());
}

export function loadEnabledAiPluginIds(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(ENABLED_PLUGINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveEnabledAiPluginIds(ids: string[]): void {
  try {
    globalThis.localStorage?.setItem(ENABLED_PLUGINS_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore
  }
}

/* ======================== Deterministic Agatston Calcium Score (Non-ML) ======================== */

function agatstonDensityWeight(maxHU: number): 1 | 2 | 3 | 4 {
  if (maxHU >= 400) return 4;
  if (maxHU >= 300) return 3;
  if (maxHU >= 200) return 2;
  return 1;
}

/**
 * Deterministic 2D slice-by-slice connected-component calcification quantification
 * using standard Agatston thresholds (>=130 HU, peak weights 1/2/3/4 at 130/200/300/400 HU).
 * Strictly non-ML mathematical rule; normalizes slice thickness to 3.0 mm reference when spz differs.
 */
export function computeAgatstonCalciumScore(
  volume: VolumeData,
  options?: {
    thresholdHU?: number;
    minAreaMm2?: number;
    maxLesions?: number;
    maskData?: Uint8Array;
    segmentId?: number;
    signal?: AbortSignal;
  }
): AgatstonSummary {
  const t0 = performance.now();
  const thresholdHU = options?.thresholdHU ?? 130;
  const minAreaMm2 = options?.minAreaMm2 ?? 1.0;
  const maxLesions = options?.maxLesions ?? 200;
  const maskData = options?.maskData;
  const segmentId = options?.segmentId;
  const { nx, ny, nz, spx, spy, spz, data } = volume;

  const pixelAreaMm2 = spx * spy;
  const voxelVolMm3 = pixelAreaMm2 * spz;
  const minPixels = Math.max(1, Math.ceil(minAreaMm2 / Math.max(1e-6, pixelAreaMm2)));
  const thicknessFactor = spz > 0 ? spz / 3.0 : 1.0;

  const visited = new Uint8Array(nx * ny);
  const queueX = new Int32Array(nx * ny);
  const queueY = new Int32Array(nx * ny);
  const lesions: AgatstonLesion[] = [];
  let totalAgatston = 0;
  let totalVolumeMm3 = 0;

  for (let z = 0; z < nz; z++) {
    if (options?.signal?.aborted) {
      throw new Error('Cuantificación cancelada por el usuario.');
    }
    visited.fill(0);
    const zOff = z * nx * ny;

    for (let y = 0; y < ny; y++) {
      const rowOff = y * nx;
      for (let x = 0; x < nx; x++) {
        const idx2 = rowOff + x;
        if (visited[idx2]) continue;
        const idx3 = zOff + idx2;
        if (maskData && segmentId !== undefined && (maskData[idx3] & 0x7f) !== segmentId) {
          continue;
        }
        const hu = data[idx3];
        if (hu < thresholdHU) continue;

        // 4-connected BFS within axial slice
        let head = 0;
        let tail = 0;
        queueX[tail] = x;
        queueY[tail] = y;
        tail++;
        visited[idx2] = 1;

        let count = 0;
        let maxHU = -Infinity;
        let sumHU = 0;
        let sumX = 0;
        let sumY = 0;

        while (head < tail) {
          const cx = queueX[head];
          const cy = queueY[head];
          head++;
          const cIdx2 = cy * nx + cx;
          const cIdx3 = zOff + cIdx2;
          const v = data[cIdx3];
          count++;
          if (v > maxHU) maxHU = v;
          sumHU += v;
          sumX += cx;
          sumY += cy;

          const neighbors: Array<[number, number]> = [
            [cx - 1, cy],
            [cx + 1, cy],
            [cx, cy - 1],
            [cx, cy + 1]
          ];
          for (const [nxp, nyp] of neighbors) {
            if (nxp < 0 || nxp >= nx || nyp < 0 || nyp >= ny) continue;
            const nIdx2 = nyp * nx + nxp;
            if (visited[nIdx2]) continue;
            const nIdx3 = zOff + nIdx2;
            if (maskData && segmentId !== undefined && (maskData[nIdx3] & 0x7f) !== segmentId) {
              continue;
            }
            if (data[nIdx3] >= thresholdHU) {
              visited[nIdx2] = 1;
              queueX[tail] = nxp;
              queueY[tail] = nyp;
              tail++;
            }
          }
        }

        if (count >= minPixels) {
          const areaMm2 = count * pixelAreaMm2;
          const volumeMm3 = count * voxelVolMm3;
          const weight = agatstonDensityWeight(maxHU);
          const score = areaMm2 * weight * thicknessFactor;
          totalAgatston += score;
          totalVolumeMm3 += volumeMm3;
          lesions.push({
            id: `ca-${z + 1}-${lesions.length + 1}`,
            voxelCount: count,
            areaMm2: Math.round(areaMm2 * 100) / 100,
            volumeMm3: Math.round(volumeMm3 * 100) / 100,
            maxHU: Math.round(maxHU * 10) / 10,
            meanHU: Math.round((sumHU / count) * 10) / 10,
            weight,
            agatstonScore: Math.round(score * 100) / 100,
            centroidVoxel: {
              x: Math.round(sumX / count),
              y: Math.round(sumY / count),
              z
            }
          });
        }
      }
    }
  }

  lesions.sort((a, b) => b.agatstonScore - a.agatstonScore);

  return {
    thresholdHU,
    minAreaMm2,
    totalAgatston: Math.round(totalAgatston * 10) / 10,
    totalVolumeMm3: Math.round(totalVolumeMm3 * 10) / 10,
    lesionCount: lesions.length,
    lesions: lesions.slice(0, maxLesions),
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    disclaimer: AI_CLINICAL_DISCLAIMER
  };
}

/* ======================== Deterministic 3D First-Order Radiomics ======================== */

function percentileSorted(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, (p / 100) * (sorted.length - 1)));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Computes first-order 3D radiomics (mean, SD, median, IQR, P10/P90, skewness,
 * excess kurtosis, Shannon entropy in bits, energy, volume mL, 32-bin histogram)
 * over either a specific segmentation label or the full volume (subsampled safely if huge).
 */
export function computeRadiomics3D(
  volume: VolumeData,
  targetName = 'Volumen completo',
  maskData?: Uint8Array,
  segmentId?: number,
  binCount = 32
): AiRadiomicsResult {
  const t0 = performance.now();
  const { data, spx, spy, spz } = volume;
  const total = data.length;
  const voxelVolMl = (spx * spy * spz) / 1000;

  let count = 0;
  let mean = 0;
  let m2 = 0;
  let minHU = Infinity;
  let maxHU = -Infinity;
  let energy = 0;

  const filterByMask = Boolean(maskData && segmentId !== undefined && maskData.length === total);

  for (let i = 0; i < total; i++) {
    if (filterByMask && (maskData![i] & 0x7f) !== segmentId) continue;
    const v = data[i];
    count++;
    const delta = v - mean;
    mean += delta / count;
    m2 += delta * (v - mean);
    if (v < minHU) minHU = v;
    if (v > maxHU) maxHU = v;
    energy += v * v;
  }

  if (count === 0) {
    return {
      targetName,
      voxelCount: 0,
      volumeMl: 0,
      meanHU: 0,
      stdDevHU: 0,
      minHU: 0,
      maxHU: 0,
      medianHU: 0,
      p10HU: 0,
      p25HU: 0,
      p75HU: 0,
      p90HU: 0,
      iqrHU: 0,
      skewness: 0,
      kurtosis: 0,
      entropyBits: 0,
      energy: 0,
      histogramBins: new Array(binCount).fill(0),
      elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
      disclaimer: AI_CLINICAL_DISCLAIMER
    };
  }

  const variance = count > 1 ? m2 / count : 0;
  const stdDev = Math.sqrt(Math.max(0, variance));
  const bins = new Array<number>(binCount).fill(0);
  const range = Math.max(1e-6, maxHU - minHU);
  const sampleStride = Math.max(1, Math.ceil(count / 250_000));
  const sampleCap = Math.ceil(count / sampleStride) + 1;
  const sample = new Float32Array(sampleCap);
  let sLen = 0;
  let seen = 0;
  let m3 = 0;
  let m4 = 0;

  for (let i = 0; i < total; i++) {
    if (filterByMask && (maskData![i] & 0x7f) !== segmentId) continue;
    const v = data[i];
    const d = v - mean;
    const d2 = d * d;
    m3 += d2 * d;
    m4 += d2 * d2;
    let b = Math.floor(((v - minHU) / range) * binCount);
    if (b >= binCount) b = binCount - 1;
    if (b < 0) b = 0;
    bins[b]++;
    if (seen % sampleStride === 0 && sLen < sampleCap) {
      sample[sLen++] = v;
    }
    seen++;
  }

  const sorted = sample.subarray(0, sLen).sort();
  const p10 = percentileSorted(sorted, 10);
  const p25 = percentileSorted(sorted, 25);
  const median = percentileSorted(sorted, 50);
  const p75 = percentileSorted(sorted, 75);
  const p90 = percentileSorted(sorted, 90);

  const skewness = stdDev > 1e-6 ? m3 / count / (stdDev * stdDev * stdDev) : 0;
  const kurtosis = stdDev > 1e-6 ? m4 / count / (variance * variance) - 3 : 0;

  let entropyBits = 0;
  for (let b = 0; b < binCount; b++) {
    if (bins[b] > 0) {
      const p = bins[b] / count;
      entropyBits -= p * Math.log2(p);
    }
  }

  const r1 = (n: number) => Math.round(n * 10) / 10;
  const r3 = (n: number) => Math.round(n * 1000) / 1000;

  return {
    targetName,
    voxelCount: count,
    volumeMl: r3(count * voxelVolMl),
    meanHU: r1(mean),
    stdDevHU: r1(stdDev),
    minHU: r1(minHU),
    maxHU: r1(maxHU),
    medianHU: r1(median),
    p10HU: r1(p10),
    p25HU: r1(p25),
    p75HU: r1(p75),
    p90HU: r1(p90),
    iqrHU: r1(p75 - p25),
    skewness: r3(skewness),
    kurtosis: r3(kurtosis),
    entropyBits: r3(entropyBits),
    energy: Math.round(energy),
    histogramBins: bins,
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    disclaimer: AI_CLINICAL_DISCLAIMER
  };
}

/* ======================== Isolated Plugin Runner ======================== */

export async function runAiPluginSafely(
  plugin: AiQuantPluginV1,
  ctx: Parameters<AiQuantPluginV1['run']>[0],
  onAudit?: (action: string, detail: string) => void
): Promise<
  | { ok: true; findings: AiInferenceFinding[]; summaryText: string; metrics?: Record<string, number | string> }
  | { ok: false; error: string }
> {
  const t0 = performance.now();
  try {
    const res = await plugin.run(ctx);
    const ms = Math.round(performance.now() - t0);
    onAudit?.(
      'AI_PLUGIN_RUN',
      `Plugin ${plugin.id}@${plugin.version} (${plugin.kind}) OK: ${res.findings.length} hallazgo(s) en ${ms} ms`
    );
    return { ok: true, ...res };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error desconocido en plugin IA.';
    onAudit?.('AI_PLUGIN_ERROR', `Plugin ${plugin.id}@${plugin.version} falló: ${msg.slice(0, 120)}`);
    return { ok: false, error: msg };
  }
}

/* ======================== Built-in Deterministic Plugins ======================== */

export const BUILTIN_AGATSTON_PLUGIN: AiQuantPluginV1 = {
  apiVersion: '1.0',
  id: 'local-agatston-calcium',
  name: 'Score de calcio tipo Agatston (determinista)',
  version: '1.0.0',
  kind: 'deterministic-local',
  regulatoryStatus: 'non-diagnostic-aid',
  description:
    'Detecta componentes conexos >=130 HU por corte axial y calcula puntuación tipo Agatston (pesos 1/2/3/4) y volumen en mm³. Sin modelos ML.',
  defaultEnabled: false,
  async run({ volume, maskData, segmentId, thresholdHU = 130, signal, onProgress }) {
    onProgress?.(20, 'Analizando calcificaciones ≥130 HU…');
    const summary = computeAgatstonCalciumScore(volume, {
      thresholdHU,
      maskData,
      segmentId,
      signal
    });
    onProgress?.(100, 'Cuantificación completada');
    const findings: AiInferenceFinding[] = summary.lesions.slice(0, 50).map((l, idx) => ({
      id: l.id,
      category: 'Calcificación (≥130 HU)',
      label: `Foco #${idx + 1} · Agatston ${l.agatstonScore.toFixed(1)} (máx ${l.maxHU.toFixed(0)} HU, peso ×${l.weight})`,
      confidence: 1.0,
      voxel: l.centroidVoxel,
      volumeMl: Math.round((l.volumeMm3 / 1000) * 1000) / 1000,
      disclaimer: AI_CLINICAL_DISCLAIMER
    }));
    return {
      findings,
      summaryText: `Total tipo Agatston: ${summary.totalAgatston.toFixed(1)} · Volumen: ${summary.totalVolumeMm3.toFixed(1)} mm³ · ${summary.lesionCount} foco(s) en ${summary.elapsedMs} ms.`,
      metrics: {
        totalAgatston: summary.totalAgatston,
        totalVolumeMm3: summary.totalVolumeMm3,
        lesionCount: summary.lesionCount,
        thresholdHU: summary.thresholdHU,
        elapsedMs: summary.elapsedMs
      }
    };
  }
};

export const BUILTIN_RADIOMICS_PLUGIN: AiQuantPluginV1 = {
  apiVersion: '1.0',
  id: 'local-radiomics-3d',
  name: 'Radiomics de primer orden e histograma 3D',
  version: '1.0.0',
  kind: 'deterministic-local',
  regulatoryStatus: 'non-diagnostic-aid',
  description:
    'Calcula media, DE, mediana, IQR, P10/P90, asimetría, curtosis, entropía (bits) y volumen en mL sobre el segmento activo o volumen completo.',
  defaultEnabled: false,
  async run({ volume, maskData, segmentId, segmentName, onProgress }) {
    onProgress?.(25, 'Calculando estadísticas 3D e histograma…');
    const r = computeRadiomics3D(
      volume,
      segmentName || (segmentId !== undefined ? `Segmento #${segmentId}` : 'Volumen completo'),
      maskData,
      segmentId
    );
    onProgress?.(100, 'Radiomics completadas');
    return {
      findings: [
        {
          id: `rad-${Date.now()}`,
          category: 'Radiomics 3D',
          label: `${r.targetName}: media ${r.meanHU} ± ${r.stdDevHU} HU | med ${r.medianHU} (IQR ${r.iqrHU}) | entropía ${r.entropyBits} bits`,
          confidence: 1.0,
          volumeMl: r.volumeMl,
          disclaimer: AI_CLINICAL_DISCLAIMER
        }
      ],
      summaryText: `${r.targetName} (${r.voxelCount.toLocaleString()} vox, ${r.volumeMl} mL): media ${r.meanHU} HU, DE ${r.stdDevHU} HU, asimetría ${r.skewness}, curtosis ${r.kurtosis}, entropía ${r.entropyBits} bits.`,
      metrics: {
        voxelCount: r.voxelCount,
        volumeMl: r.volumeMl,
        meanHU: r.meanHU,
        stdDevHU: r.stdDevHU,
        medianHU: r.medianHU,
        iqrHU: r.iqrHU,
        skewness: r.skewness,
        kurtosis: r.kurtosis,
        entropyBits: r.entropyBits
      }
    };
  }
};

/**
 * Optional external HTTP inference adapter skeleton.
 * Disabled by default; requires explicit user consent and HTTPS/HTTP URL validation.
 */
export function createExternalHttpAiAdapter(config: {
  id: string;
  name: string;
  endpointUrl: string;
  bearerToken?: string;
}): AiQuantPluginV1 {
  return {
    apiVersion: '1.0',
    id: config.id,
    name: config.name,
    version: '1.0.0',
    kind: 'external-http',
    regulatoryStatus: 'research-only',
    description: `Adaptador externo HTTP (${config.endpointUrl}). Requiere servidor de inferencia configurado y consentimiento explícito.`,
    defaultEnabled: false,
    requiresConsent: true,
    async run({ volume, signal }) {
      const u = new URL(config.endpointUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        throw new Error('Solo se permiten endpoints http:// o https://.');
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (config.bearerToken?.trim()) {
        headers['Authorization'] = `Bearer ${config.bearerToken.trim()}`;
      }
      const res = await fetch(u.toString(), {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          schema: 'visor-tomo-ai-v1',
          dimensions: [volume.nx, volume.ny, volume.nz],
          spacingMm: [volume.spx, volume.spy, volume.spz],
          modality: volume.meta.modality,
          studyInstanceUid: volume.meta.studyInstanceUid ?? ''
        })
      });
      if (!res.ok) {
        throw new Error(`El servidor de inferencia respondió HTTP ${res.status}.`);
      }
      const payload = (await res.json()) as {
        findings?: AiInferenceFinding[];
        summaryText?: string;
      };
      const findings = (payload.findings ?? []).map((f) => ({
        ...f,
        disclaimer: f.disclaimer || AI_CLINICAL_DISCLAIMER
      }));
      return {
        findings,
        summaryText: payload.summaryText || `${findings.length} hallazgo(s) recibidos del servicio externo.`
      };
    }
  };
}

// Register built-in deterministic plugins (remain disabled until user opts in)
registerAiQuantPlugin(BUILTIN_AGATSTON_PLUGIN);
registerAiQuantPlugin(BUILTIN_RADIOMICS_PLUGIN);
