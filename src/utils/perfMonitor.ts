import type { PerfMetricEntry } from '../types/dicom';

const MAX_SAMPLES = 300;
const samples: PerfMetricEntry[] = [];

export const INTERACTIVE_BUDGET_MS = 100;

export function recordPerfMetric(
  kind: PerfMetricEntry['kind'],
  ms: number,
  note?: string
): PerfMetricEntry {
  const safeMs = Number.isFinite(ms) ? Math.max(0, Math.round(ms * 10) / 10) : 0;
  const entry: PerfMetricEntry = {
    kind,
    ms: safeMs,
    timestamp: new Date().toISOString(),
    note: note ? note.slice(0, 80) : undefined
  };
  samples.push(entry);
  if (samples.length > MAX_SAMPLES) {
    samples.splice(0, samples.length - MAX_SAMPLES);
  }
  return entry;
}

export function getPerfMetrics(kind?: PerfMetricEntry['kind']): PerfMetricEntry[] {
  if (!kind) return [...samples];
  return samples.filter((s) => s.kind === kind);
}

export function clearPerfMetrics(): void {
  samples.length = 0;
}

export interface PerfSummaryRow {
  kind: PerfMetricEntry['kind'];
  label: string;
  count: number;
  lastMs: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  overBudget: boolean;
}

const LABELS: Record<PerfMetricEntry['kind'], string> = {
  parseMs: 'Parseo DICOM',
  reconstructMs: 'Reconstrucción volumen 3D',
  firstImageMs: 'Primera imagen visible',
  sliceChangeMs: 'Cambio de corte 2D',
  rotate3DMs: 'Rotación 3D',
  segmentMs: 'Segmentación 3D',
  registerMs: 'Registro rígido 3D',
  exportMs: 'Exportación DICOM/PDF',
  aiQuantMs: 'Cuantificación IA'
};

const INTERACTIVE_KINDS = new Set<PerfMetricEntry['kind']>(['sliceChangeMs', 'rotate3DMs']);

export function getPerfSummary(): PerfSummaryRow[] {
  const byKind = new Map<PerfMetricEntry['kind'], number[]>();
  for (const s of samples) {
    const arr = byKind.get(s.kind);
    if (arr) arr.push(s.ms);
    else byKind.set(s.kind, [s.ms]);
  }
  const rows: PerfSummaryRow[] = [];
  for (const [kind, vals] of byKind.entries()) {
    const sorted = [...vals].sort((a, b) => a - b);
    const sum = vals.reduce((a, b) => a + b, 0);
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    const avgMs = Math.round((sum / vals.length) * 10) / 10;
    const p95Ms = sorted[p95Idx];
    rows.push({
      kind,
      label: LABELS[kind],
      count: vals.length,
      lastMs: vals[vals.length - 1],
      avgMs,
      p95Ms,
      maxMs: sorted[sorted.length - 1],
      overBudget: INTERACTIVE_KINDS.has(kind) && p95Ms > INTERACTIVE_BUDGET_MS
    });
  }
  return rows;
}
