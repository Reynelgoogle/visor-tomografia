#!/usr/bin/env node
/**
 * Benchmark reproducible de rendimiento local en Node.js (sin datos PHI ni fantasmas embebidos en la app).
 * Mide muestreo MPR, proyección MIP axial, histograma radiómico y compresión deflate-raw.
 * Uso: node scripts/benchmark.mjs [nx=512] [ny=512] [nz=128]
 */
import { performance } from 'node:perf_hooks';

const nx = Number(process.argv[2] || 256);
const ny = Number(process.argv[3] || 256);
const nz = Number(process.argv[4] || 96);
const total = nx * ny * nz;

console.log(`Benchmark visor-tomografia · matriz ${nx}x${ny}x${nz} (${((total * 4) / 1048576).toFixed(1)} MB Float32)`);

const tAlloc = performance.now();
const vol = new Float32Array(total);
for (let i = 0; i < total; i++) {
  vol[i] = ((i * 2654435761) >>> 22) - 512;
}
console.log(`- Asignación/llenado: ${(performance.now() - tAlloc).toFixed(1)} ms`);

const strideZ = nx * ny;
const tAxial = performance.now();
const slice = new Uint8ClampedArray(strideZ);
const zMid = Math.floor(nz / 2) * strideZ;
for (let r = 0; r < 60; r++) {
  for (let i = 0; i < strideZ; i++) {
    const g = ((vol[zMid + i] + 160) * 255) / 400;
    slice[i] = g < 0 ? 0 : g > 255 ? 255 : g;
  }
}
console.log(`- 60 cortes axiales (W/L): ${(performance.now() - tAxial).toFixed(1)} ms (${((performance.now() - tAxial) / 60).toFixed(2)} ms/corte)`);

const tMip = performance.now();
const mip = new Float32Array(strideZ);
mip.fill(-32768);
for (let z = 0; z < nz; z++) {
  const off = z * strideZ;
  for (let i = 0; i < strideZ; i++) {
    const v = vol[off + i];
    if (v > mip[i]) mip[i] = v;
  }
}
console.log(`- MIP axial completo (${nz} cortes): ${(performance.now() - tMip).toFixed(1)} ms`);

const tHist = performance.now();
const bins = new Uint32Array(32);
for (let i = 0; i < total; i++) {
  const b = Math.min(31, Math.max(0, Math.floor(((vol[i] + 512) / 1024) * 32)));
  bins[b]++;
}
console.log(`- Histograma 32 bins (${total.toLocaleString()} vóxeles): ${(performance.now() - tHist).toFixed(1)} ms`);
