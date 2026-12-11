import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Crop,
  Eraser,
  ExternalLink,
  Fullscreen,
  Maximize2,
  Minimize2,
  MousePointer2,
  Power,
  RotateCcw,
  Scissors,
  Undo2
} from 'lucide-react';
import { toggleTargetFullscreen } from '../utils/detachedWindowBridge';
import type {
  Camera3DState,
  ClipBox,
  MprCut3DMode,
  SegmentItem,
  Settings3D,
  Tool3DMode,
  VolumeData,
  VolumePixelArray
} from '../types/dicom';
import {
  buildTransferTextureData,
  getVolumeGpuRange,
  TRANSFER_LUT_SIZE
} from '../utils/colormaps';
import {
  buildSegmentLutData,
  type SegmentationMask
} from '../utils/segmentationEngine';

interface Viewport3DProps {
  volume: VolumeData;
  pos: { x: number; y: number; z: number };
  ww: number;
  wl: number;
  clipBox: ClipBox;
  camera: Camera3DState;
  settings: Settings3D;
  segMask: SegmentationMask | null;
  segMaskVersion: number;
  segments: SegmentItem[];
  showBaseVolume: boolean;
  isolatedSegId: number | null;
  tool3D: Tool3DMode;
  undoSculptCount: number;
  hasSculptCuts: boolean;
  isActive: boolean;
  isExpanded: boolean;
  onActivate: () => void;
  onToggleExpand: () => void;
  onCameraChange: (next: Camera3DState) => void;
  onResetCamera: () => void;
  onTool3DChange: (mode: Tool3DMode) => void;
  onLassoSculpt: (
    points: Array<{ x: number; y: number }>,
    mode: 'eraseInside' | 'keepInside',
    camera: Camera3DState,
    aspect: number
  ) => void;
  onRemoveTable: () => void;
  onUndoSculpt: () => void;
  onRestoreSculpt: () => void;
  onDisable3D: () => void;
  registerCapture?: (fn: (() => string | null) | null) => void;
  mprCutMode?: MprCut3DMode;
  mprCutFlip?: boolean;
  onMprCutModeChange?: (mode: MprCut3DMode) => void;
  onMprCutFlipToggle?: () => void;
  onDetach?: () => void;
  onToggleFullscreen?: (el: HTMLElement | null) => void;
  isFullscreen?: boolean;
}

const VERTEX_SHADER = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uMVP;
out vec3 vPos;
void main() {
  vPos = aPos;
  gl_Position = uMVP * vec4(aPos, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D uVol;
uniform sampler2D uLUT;
uniform sampler3D uMask;
uniform sampler2D uSegLUT;
uniform vec3 uCamPos;
uniform vec3 uBoxMin;
uniform vec3 uBoxMax;
uniform vec3 uClipMin;
uniform vec3 uClipMax;
uniform vec3 uInvVolDims;
uniform vec3 uInvMaskDims;
uniform vec3 uInvVoxelSpacing;
uniform vec3 uCursor;
uniform vec3 uBgColor;

uniform float uThreshold;
uniform float uOpacity;
uniform float uShading;
uniform float uBrightness;
uniform float uEdgeBoost;
uniform float uLow;
uniform float uHigh;
uniform float uSteps;
uniform float uRayVoxelScale;
uniform float uJitter;
uniform int uMode;
uniform int uShowCrosshairs;
uniform int uShowClipBox;
uniform int uHasMask;
uniform int uOrtho;
uniform vec3 uRayDir;

in vec3 vPos;
out vec4 fragColor;

// 4-tap tetrahedral finite difference (33% fewer 3D texture reads than 6-tap)
vec4 estimateGradient(vec3 p) {
  vec3 e = uInvVolDims;
  const vec3 k0 = vec3( 1.0, -1.0, -1.0);
  const vec3 k1 = vec3(-1.0, -1.0,  1.0);
  const vec3 k2 = vec3(-1.0,  1.0, -1.0);
  const vec3 k3 = vec3( 1.0,  1.0,  1.0);
  float f0 = texture(uVol, p + k0 * e).r;
  float f1 = texture(uVol, p + k1 * e).r;
  float f2 = texture(uVol, p + k2 * e).r;
  float f3 = texture(uVol, p + k3 * e).r;
  vec3 raw = (k0 * f0 + k1 * f1 + k2 * f2 + k3 * f3) * 0.5;
  float rawMag = length(raw);
  vec3 g = raw * uInvVoxelSpacing;
  vec3 worldG = vec3(g.x, g.z, -g.y);
  float len = length(worldG);
  vec3 n = len > 0.0001 ? worldG / len : vec3(0.0, 0.0, 1.0);
  return vec4(n, rawMag);
}

// Smooth fallback normal from binary segment occupancy for isolated soft-tissue organs
vec3 estimateMaskGradient(vec3 p, int targetSeg) {
  vec3 e = uInvMaskDims * 1.4;
  const vec3 k0 = vec3( 1.0, -1.0, -1.0);
  const vec3 k1 = vec3(-1.0, -1.0,  1.0);
  const vec3 k2 = vec3(-1.0,  1.0, -1.0);
  const vec3 k3 = vec3( 1.0,  1.0,  1.0);
  float f0 = int(texture(uMask, p + k0 * e).r * 255.0 + 0.5) == targetSeg ? 1.0 : 0.0;
  float f1 = int(texture(uMask, p + k1 * e).r * 255.0 + 0.5) == targetSeg ? 1.0 : 0.0;
  float f2 = int(texture(uMask, p + k2 * e).r * 255.0 + 0.5) == targetSeg ? 1.0 : 0.0;
  float f3 = int(texture(uMask, p + k3 * e).r * 255.0 + 0.5) == targetSeg ? 1.0 : 0.0;
  vec3 raw = k0 * f0 + k1 * f1 + k2 * f2 + k3 * f3;
  vec3 g = raw * uInvVoxelSpacing;
  vec3 worldG = vec3(g.x, g.z, -g.y);
  float len = length(worldG);
  return len > 0.0001 ? worldG / len : vec3(0.0, 0.0, 1.0);
}

vec3 shadeBlinnPhong(vec3 baseCol, vec3 normal, vec3 viewDir) {
  // Orient the normal toward the viewer so surfaces facing us are lit, not
  // mirrored by abs(dot(...)) — this is what gives the volume real form.
  vec3 n = dot(normal, viewDir) < 0.0 ? -normal : normal;
  vec3 upHint = abs(viewDir.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 right = normalize(cross(upHint, viewDir));
  vec3 up = cross(viewDir, right);
  vec3 keyLight = normalize(viewDir * 0.55 + right * 0.45 + up * 0.80);
  vec3 fillLight = normalize(-right * 0.55 + up * 0.15 + viewDir * 0.35);

  float diff1 = max(dot(n, keyLight), 0.0);
  float diff2 = max(dot(n, fillLight), 0.0) * 0.32;
  vec3 halfVec = normalize(keyLight + viewDir);
  float spec = pow(max(dot(n, halfVec), 0.0), 48.0) * 0.22;
  float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0) * 0.10;

  vec3 lit = baseCol * (0.30 + 0.72 * diff1 + diff2) + vec3(spec) + baseCol * rim;
  return mix(baseCol, lit, uShading);
}

// Filmic tone map (Narkowicz ACES approximation): compresses bone/metal
// highlights instead of clipping them to a flat white blob.
vec3 toneMapACES(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec3 rd = uOrtho == 1 ? normalize(uRayDir) : normalize(vPos - uCamPos);
  vec3 ro = uOrtho == 1 ? (vPos - rd * 3.0) : uCamPos;

  vec3 span = uBoxMax - uBoxMin;
  vec3 invSpan = 1.0 / span;
  vec3 worldClipMin = vec3(uClipMin.x, uClipMin.z, 1.0 - uClipMax.y);
  vec3 worldClipMax = vec3(uClipMax.x, uClipMax.z, 1.0 - uClipMin.y);
  vec3 cMin = uBoxMin + worldClipMin * span;
  vec3 cMax = uBoxMin + worldClipMax * span;

  vec3 invRd = 1.0 / rd;
  vec3 t0 = (cMin - ro) * invRd;
  vec3 t1 = (cMax - ro) * invRd;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float tn = max(max(tmin.x, tmin.y), tmin.z);
  float tf = min(min(tmax.x, tmax.y), tmax.z);
  tn = max(tn, 0.0);

  if (tf <= tn) {
    fragColor = vec4(uBgColor, 1.0);
    return;
  }

  float dt = (tf - tn) / uSteps;
  // Interactive pass uses jitter to hide banding; the idle refine pass uses a
  // fixed mid-sample position so the final frame is smooth, not permanently grainy.
  float jitter = mix(0.5, fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453), uJitter);
  float t = tn + jitter * dt;

  vec4 acc = vec4(0.0);
  float maxVal = 0.0;
  float minVal = 1.0;
  float drrSum = 0.0;
  float avgSum = 0.0;
  float avgCnt = 0.0;
  vec3 viewDir = -rd;

  if (uShowClipBox == 1) {
    vec3 pStart = (ro + rd * tn - cMin) / max(cMax - cMin, vec3(0.0001));
    vec3 edge = min(pStart, 1.0 - pStart);
    int nearCount = (edge.x < 0.012 ? 1 : 0) + (edge.y < 0.012 ? 1 : 0) + (edge.z < 0.012 ? 1 : 0);
    if (nearCount >= 2) {
      acc.rgb += vec3(0.96, 0.62, 0.04) * 0.45;
      acc.a += 0.25;
    }
  }

  for (float stepIdx = 0.0; stepIdx < 640.0; stepIdx += 1.0) {
    if (stepIdx >= uSteps || t >= tf) break;
    vec3 wNorm = (ro + rd * t - uBoxMin) * invSpan;
    vec3 p = vec3(wNorm.x, 1.0 - wNorm.z, wNorm.y);

    int segId = 0;
    vec4 segInfo = vec4(0.0, 0.0, 0.0, 1.0);
    if (uHasMask == 1) {
      int mInt = int(texture(uMask, p).r * 255.0 + 0.5);
      if (mInt >= 128) {
        // Erased by 3D scissor / table removal
        t += dt * 1.55;
        continue;
      }
      segId = mInt;
      segInfo = texelFetch(uSegLUT, ivec2(segId, 0), 0);
      if (segInfo.a < 0.01) {
        // Base volume hidden (isolation mode) or individual segment subtracted
        t += dt * 1.55;
        continue;
      }
    }

    float v = texture(uVol, p).r;

    if (uMode == 1) {
      maxVal = max(maxVal, v);
    } else if (uMode == 2) {
      if (v > 0.005) minVal = min(minVal, v);
    } else if (uMode == 3) {
      float density = max(0.0, v - 0.05);
      drrSum += density * dt * 2.1;
    } else if (uMode == 5) {
      avgSum += v;
      avgCnt += 1.0;
    } else if (uMode == 4) {
      if (segId > 0) {
        vec4 gn = estimateGradient(p);
        vec3 n = gn.w > 0.015 ? gn.xyz : estimateMaskGradient(p, segId);
        vec3 shaded = shadeBlinnPhong(segInfo.rgb, n, viewDir) * uBrightness;
        acc.rgb = mix(acc.rgb, shaded, 1.0 - acc.a);
        acc.a = 1.0;
        break;
      } else if (v >= uThreshold) {
        vec3 n = estimateGradient(p).xyz;
        vec4 tfCol = texture(uLUT, vec2(v, 0.5));
        vec3 baseCol = length(tfCol.rgb) > 0.05 ? tfCol.rgb : vec3(0.92, 0.89, 0.82);
        vec3 shaded = shadeBlinnPhong(baseCol, n, viewDir) * uBrightness;
        acc.rgb = mix(acc.rgb, shaded, 1.0 - acc.a);
        acc.a = 1.0;
        break;
      }
    } else if (segId > 0) {
      // Shaded isolated/segmented organ or vessel
      vec3 col = segInfo.rgb;
      if (uShowCrosshairs == 1) {
        vec3 pd = abs(p - uCursor);
        float dp = min(pd.x, min(pd.y, pd.z));
        if (dp < 0.004) {
          vec3 pc = (pd.z <= pd.x && pd.z <= pd.y)
            ? vec3(0.92, 0.28, 0.60)
            : (pd.y <= pd.x ? vec3(0.02, 0.71, 0.83) : vec3(0.52, 0.80, 0.09));
          col = mix(col, pc, 0.45);
        }
      }
      if (uShading > 0.01) {
        vec4 gn = estimateGradient(p);
        vec3 mNorm = estimateMaskGradient(p, segId);
        float blendW = smoothstep(0.006, 0.035, gn.w);
        vec3 combined = normalize(mix(mNorm, gn.xyz, blendW * 0.75) + vec3(0.0, 0.0, 0.0001));
        col = shadeBlinnPhong(col, combined, viewDir);
      }
      float depthAtten = mix(1.0, 1.0 - acc.a * 0.28, uShading);
      col *= uBrightness * depthAtten;
      float aRef = clamp(segInfo.a * 0.82, 0.0, 1.0);
      float alpha = aRef >= 0.9999 ? 1.0 : 1.0 - pow(1.0 - aRef, dt * uRayVoxelScale * 0.75);
      acc.rgb += (1.0 - acc.a) * alpha * col;
      acc.a += (1.0 - acc.a) * alpha;
      if (acc.a > 0.985) break;
    } else {
      vec4 tfCol = texture(uLUT, vec2(v, 0.5));
      float a = tfCol.a;

      if (uShowCrosshairs == 1 && a > 0.015) {
        vec3 pd = abs(p - uCursor);
        float dp = min(pd.x, min(pd.y, pd.z));
        if (dp < 0.004) {
          vec3 pc = (pd.z <= pd.x && pd.z <= pd.y)
            ? vec3(0.92, 0.28, 0.60)
            : (pd.y <= pd.x ? vec3(0.02, 0.71, 0.83) : vec3(0.52, 0.80, 0.09));
          tfCol.rgb = mix(tfCol.rgb, pc, 0.55);
          a = max(a, 0.30);
        }
      }

      if (a > 0.005) {
        vec3 col = tfCol.rgb;
        float boundaryWeight = 1.0;
        if (uShading > 0.01 || uEdgeBoost > 0.01) {
          vec4 gn = estimateGradient(p);
          if (uEdgeBoost > 0.01) {
            float edgeFactor = smoothstep(0.004, 0.075, gn.w) * 1.35 + 0.12;
            boundaryWeight = mix(1.0, edgeFactor, uEdgeBoost);
          }
          if (uShading > 0.01) {
            col = shadeBlinnPhong(col, gn.xyz, viewDir);
          }
        }
        float depthAtten = mix(1.0, 1.0 - acc.a * 0.25, uShading);
        col *= uBrightness * depthAtten;
        // Opacity correction. The LUT stores a per-voxel opacity, but the ray
        // advances dt in normalized box units. Convert the per-voxel alpha to
        // the current sample spacing so the result does not depend on uSteps
        // and so a 2-3 voxel bone shell actually becomes opaque.
        float aRef = clamp(a * boundaryWeight * uOpacity, 0.0, 1.0);
        float alpha = aRef >= 0.9999 ? 1.0 : 1.0 - pow(1.0 - aRef, dt * uRayVoxelScale);
        acc.rgb += (1.0 - acc.a) * alpha * col;
        acc.a += (1.0 - acc.a) * alpha;
        if (acc.a > 0.985) break;
      } else {
        t += dt * 0.55;
      }
    }

    t += dt;
  }

  if (uMode == 1) {
    float g = clamp((maxVal - uLow) / max(uHigh - uLow, 0.001), 0.0, 1.0);
    fragColor = vec4(mix(uBgColor, vec3(g), g), 1.0);
  } else if (uMode == 2) {
    float g = clamp((minVal - uLow) / max(uHigh - uLow, 0.001), 0.0, 1.0);
    fragColor = vec4(vec3(g), 1.0);
  } else if (uMode == 3) {
    float xray = clamp(1.0 - exp(-drrSum * uBrightness * 1.15), 0.0, 1.0);
    fragColor = vec4(mix(uBgColor, vec3(xray * 0.95, xray * 0.97, xray), xray), 1.0);
  } else if (uMode == 5) {
    float meanV = avgCnt > 0.0 ? avgSum / avgCnt : 0.0;
    float g = clamp((meanV - uLow) / max(uHigh - uLow, 0.001), 0.0, 1.0);
    fragColor = vec4(mix(uBgColor, vec3(g), g), 1.0);
  } else {
    // Tone-map the accumulated volume colour while preserving the chosen
    // background exactly. Dividing by acc.a gives the un-premultiplied colour.
    vec3 volCol = acc.a > 0.0001 ? acc.rgb / acc.a : vec3(0.0);
    vec3 mapped = toneMapACES(volCol * 1.12);
    fragColor = vec4(mapped * acc.a + (1.0 - acc.a) * uBgColor, 1.0);
  }
}
`;

// Pre-allocated scratch matrices (zero heap allocations per WebGL frame)
const _rotX = new Float32Array(16);
const _rotY = new Float32Array(16);
const _model = new Float32Array(16);
const _proj = new Float32Array(16);
const _view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const _vm = new Float32Array(16);
const _mvp = new Float32Array(16);

function matMulInto(a: Float32Array, b: Float32Array, out: Float32Array): void {
  for (let c = 0; c < 4; c++) {
    const c4 = c * 4;
    const b0 = b[c4];
    const b1 = b[c4 + 1];
    const b2 = b[c4 + 2];
    const b3 = b[c4 + 3];
    for (let r = 0; r < 4; r++) {
      out[c4 + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3;
    }
  }
}

function setPerspective(out: Float32Array, fovy: number, aspect: number, near: number, far: number): void {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
}

function setOrtho(out: Float32Array, halfH: number, aspect: number, near: number, far: number): void {
  const halfW = halfH * Math.max(0.05, aspect);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = 1 / Math.max(1e-4, halfW);
  out[5] = 1 / Math.max(1e-4, halfH);
  out[10] = 2 * nf;
  out[14] = (far + near) * nf;
  out[15] = 1;
}

function setRotX(out: Float32Array, a: number): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  out.fill(0);
  out[0] = 1;
  out[5] = c;
  out[6] = s;
  out[9] = -s;
  out[10] = c;
  out[15] = 1;
}

function setRotY(out: Float32Array, a: number): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  out.fill(0);
  out[0] = c;
  out[2] = -s;
  out[5] = 1;
  out[8] = s;
  out[10] = c;
  out[15] = 1;
}

const _hfFloatView = new Float32Array(1);
const _hfIntView = new Int32Array(_hfFloatView.buffer);

function toHalfFloat(val: number): number {
  _hfFloatView[0] = val;
  const x = _hfIntView[0];
  let bits = (x >> 16) & 0x8000;
  let m = (x >> 12) & 0x07ff;
  const e = (x >> 23) & 0xff;
  if (e < 103) return bits;
  if (e > 142) {
    bits |= 0x7c00;
    bits |= (e === 255 ? 0 : 1) && x & 0x007fffff;
    return bits;
  }
  if (e < 113) {
    m |= 0x0800;
    bits |= (m >> (114 - e)) + ((m >> (113 - e)) & 1);
    return bits;
  }
  bits |= ((e - 112) << 10) | (m >> 1);
  bits += m & 1;
  return bits;
}

function resampleVolumeForGPU(
  volume: VolumeData,
  maxTexDim: number
): { nx: number; ny: number; nz: number; data: VolumePixelArray } {
  const maxVoxels = 24_000_000;
  let scale = 1;
  const maxSide = Math.max(volume.nx, volume.ny, volume.nz);
  if (maxSide > maxTexDim) {
    scale = Math.min(scale, maxTexDim / maxSide);
  }
  const total = volume.nx * volume.ny * volume.nz;
  if (total * scale * scale * scale > maxVoxels) {
    scale = Math.min(scale, Math.cbrt(maxVoxels / total));
  }
  if (scale >= 0.99) {
    return { nx: volume.nx, ny: volume.ny, nz: volume.nz, data: volume.data };
  }

  const nx = Math.max(2, Math.round(volume.nx * scale));
  const ny = Math.max(2, Math.round(volume.ny * scale));
  const nz = Math.max(2, Math.round(volume.nz * scale));
  const out = new Float32Array(nx * ny * nz);
  const src = volume.data;
  const sx = volume.nx / nx;
  const sy = volume.ny / ny;
  const sz = volume.nz / nz;
  const srcNxy = volume.nx * volume.ny;
  const nxMax = volume.nx - 1;
  const nyMax = volume.ny - 1;
  const nzMax = volume.nz - 1;

  // Trilinear resampling. Nearest-neighbour made downsampled bone surfaces
  // jagged/streaky; linear interpolation keeps thin cortex readable.
  for (let z = 0; z < nz; z++) {
    const fz = Math.min(nzMax, Math.max(0, (z + 0.5) * sz - 0.5));
    const z0 = Math.floor(fz);
    const z1 = Math.min(nzMax, z0 + 1);
    const tz = fz - z0;
    const z0Base = z0 * srcNxy;
    const z1Base = z1 * srcNxy;
    const dstZ = z * nx * ny;
    for (let y = 0; y < ny; y++) {
      const fy = Math.min(nyMax, Math.max(0, (y + 0.5) * sy - 0.5));
      const y0 = Math.floor(fy);
      const y1 = Math.min(nyMax, y0 + 1);
      const ty = fy - y0;
      const y00 = z0Base + y0 * volume.nx;
      const y01 = z0Base + y1 * volume.nx;
      const y10 = z1Base + y0 * volume.nx;
      const y11 = z1Base + y1 * volume.nx;
      const dstY = dstZ + y * nx;
      for (let x = 0; x < nx; x++) {
        const fx = Math.min(nxMax, Math.max(0, (x + 0.5) * sx - 0.5));
        const x0 = Math.floor(fx);
        const x1 = Math.min(nxMax, x0 + 1);
        const tx = fx - x0;
        const c000 = src[y00 + x0];
        const c100 = src[y00 + x1];
        const c010 = src[y01 + x0];
        const c110 = src[y01 + x1];
        const c001 = src[y10 + x0];
        const c101 = src[y10 + x1];
        const c011 = src[y11 + x0];
        const c111 = src[y11 + x1];
        const c00 = c000 + (c100 - c000) * tx;
        const c01 = c010 + (c110 - c010) * tx;
        const c10 = c001 + (c101 - c001) * tx;
        const c11 = c011 + (c111 - c011) * tx;
        const c0 = c00 + (c01 - c00) * ty;
        const c1 = c10 + (c11 - c10) * ty;
        out[dstY + x] = c0 + (c1 - c0) * tz;
      }
    }
  }
  return { nx, ny, nz, data: out };
}

function projectGizmoAxis(cam: Camera3DState, ax: number, ay: number, az: number) {
  const cy = Math.cos(cam.yaw);
  const sy = Math.sin(cam.yaw);
  const cp = Math.cos(cam.pitch);
  const sp = Math.sin(cam.pitch);
  const y1 = ay * cp - az * sp;
  const z1 = ay * sp + az * cp;
  const x2 = ax * cy + z1 * sy;
  return { x: x2 * 18, y: -y1 * 18 };
}

const MODE_MAP: Record<string, number> = { vr: 0, mip: 1, minip: 2, drr: 3, surface: 4, avg: 5 };

const Viewport3DInner: React.FC<Viewport3DProps> = ({
  volume,
  pos,
  ww,
  wl,
  clipBox,
  camera,
  settings,
  segMask,
  segMaskVersion,
  segments,
  showBaseVolume,
  isolatedSegId,
  tool3D,
  undoSculptCount,
  hasSculptCuts,
  isActive,
  isExpanded,
  onActivate,
  onToggleExpand,
  onCameraChange,
  onResetCamera,
  onTool3DChange,
  onLassoSculpt,
  onRemoveTable,
  onUndoSculpt,
  onRestoreSculpt,
  onDisable3D,
  registerCapture,
  mprCutMode = 'none',
  mprCutFlip = false,
  onMprCutModeChange,
  onMprCutFlipToggle,
  onDetach,
  onToggleFullscreen,
  isFullscreen = false
}) => {
  const sectionRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lassoCanvasRef = useRef<HTMLCanvasElement>(null);
  const [glError, setGlError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // SVG gizmo refs for zero-React-rerender orientation updates during orbit/autoSpin
  const axisRLineRef = useRef<SVGLineElement>(null);
  const axisALineRef = useRef<SVGLineElement>(null);
  const axisHLineRef = useRef<SVGLineElement>(null);
  const axisRTextRef = useRef<SVGTextElement>(null);
  const axisATextRef = useRef<SVGTextElement>(null);
  const axisHTextRef = useRef<SVGTextElement>(null);

  const glStateRef = useRef<{
    gl: WebGL2RenderingContext;
    prog: WebGLProgram;
    volTex: WebGLTexture;
    lutTex: WebGLTexture;
    maskTex: WebGLTexture;
    segLutTex: WebGLTexture;
    vbo: WebGLBuffer;
    uniforms: Record<string, WebGLUniformLocation | null>;
    draw: (isInteractive?: boolean) => void;
  } | null>(null);

  const draggingRef = useRef<{ x: number; y: number; pan: boolean } | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; camDist: number } | null>(null);
  const lassoPointsRef = useRef<Array<{ x: number; y: number }> | null>(null);
  const interactingRef = useRef(false);
  const dragRafRef = useRef<number>(0);
  const refineTimerRef = useRef<number>(0);
  const wheelCommitTimerRef = useRef<number>(0);

  // Local mutable camera state decouples 60 FPS orbit/zoom/autoSpin from React state tree
  const localCameraRef = useRef<Camera3DState>({ ...camera });
  const gpuRangeRef = useRef(getVolumeGpuRange(volume));
  const gpuDimsRef = useRef<{ nx: number; ny: number; nz: number }>({
    nx: volume.nx,
    ny: volume.ny,
    nz: volume.nz
  });
  const maskDimsRef = useRef<{ nx: number; ny: number; nz: number; active: boolean }>({
    nx: 1,
    ny: 1,
    nz: 1,
    active: false
  });

  const propsRef = useRef({ volume, pos, ww, wl, clipBox, settings });
  propsRef.current = { volume, pos, ww, wl, clipBox, settings };

  const updateGizmoDOM = useCallback((cam: Camera3DState) => {
    const r = projectGizmoAxis(cam, -1, 0, 0);
    const a = projectGizmoAxis(cam, 0, 0, 1);
    const h = projectGizmoAxis(cam, 0, 1, 0);

    if (axisRLineRef.current && axisRTextRef.current) {
      axisRLineRef.current.setAttribute('x2', r.x.toFixed(2));
      axisRLineRef.current.setAttribute('y2', r.y.toFixed(2));
      axisRTextRef.current.setAttribute('x', (r.x * 1.18).toFixed(2));
      axisRTextRef.current.setAttribute('y', (r.y * 1.18 + 3).toFixed(2));
    }
    if (axisALineRef.current && axisATextRef.current) {
      axisALineRef.current.setAttribute('x2', a.x.toFixed(2));
      axisALineRef.current.setAttribute('y2', a.y.toFixed(2));
      axisATextRef.current.setAttribute('x', (a.x * 1.18).toFixed(2));
      axisATextRef.current.setAttribute('y', (a.y * 1.18 + 3).toFixed(2));
    }
    if (axisHLineRef.current && axisHTextRef.current) {
      axisHLineRef.current.setAttribute('x2', h.x.toFixed(2));
      axisHLineRef.current.setAttribute('y2', h.y.toFixed(2));
      axisHTextRef.current.setAttribute('x', (h.x * 1.18).toFixed(2));
      axisHTextRef.current.setAttribute('y', (h.y * 1.18 + 3).toFixed(2));
    }
  }, []);

  const scheduleRefine = useCallback(() => {
    if (refineTimerRef.current) window.clearTimeout(refineTimerRef.current);
    refineTimerRef.current = window.setTimeout(() => {
      refineTimerRef.current = 0;
      if (!interactingRef.current && !propsRef.current.settings.autoSpin) {
        glStateRef.current?.draw(false);
      }
    }, 120);
  }, []);

  // Initialize WebGL2 pipeline
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: true
    });
    if (!gl) {
      setGlError('WebGL2 no disponible en este navegador.');
      return;
    }

    const compileShader = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.warn('WebGL2 Shader Error:', gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      setGlError('No se pudieron compilar los shaders 3D.');
      return;
    }

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('WebGL2 Link Error:', gl.getProgramInfoLog(prog));
      setGlError('Error al enlazar programa WebGL2.');
      return;
    }
    gl.useProgram(prog);

    const vbo = gl.createBuffer();
    if (!vbo) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const volTex = gl.createTexture();
    const lutTex = gl.createTexture();
    const maskTex = gl.createTexture();
    const segLutTex = gl.createTexture();
    if (!volTex || !lutTex || !maskTex || !segLutTex) return;

    // Seed tiny 1x1x1 dummy mask & 256x1 segment LUT so WebGL2 samplers are always complete
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, maskTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, 1, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, segLutTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const defaultSegLut = new Uint8Array(256 * 4);
    defaultSegLut[3] = 255;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, defaultSegLut);

    const uniformNames = [
      'uMVP', 'uCamPos', 'uBoxMin', 'uBoxMax', 'uClipMin', 'uClipMax',
      'uInvVolDims', 'uInvMaskDims', 'uInvVoxelSpacing', 'uCursor', 'uBgColor',
      'uThreshold', 'uOpacity', 'uShading', 'uBrightness', 'uEdgeBoost',
      'uLow', 'uHigh', 'uSteps', 'uRayVoxelScale', 'uJitter', 'uMode', 'uShowCrosshairs', 'uShowClipBox',
      'uHasMask', 'uOrtho', 'uRayDir', 'uVol', 'uLUT', 'uMask', 'uSegLUT'
    ];
    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of uniformNames) {
      uniforms[name] = gl.getUniformLocation(prog, name);
    }

    const draw = (isInteractive = false) => {
      const body = bodyRef.current;
      if (!body || gl.isContextLost()) return;
      const rect = body.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;

      const { volume: vol, pos: p, ww: curWW, wl: curWL, clipBox: cb, settings: st } =
        propsRef.current;
      const cam = localCameraRef.current;

      // Progressive resolution scaling: fast pass during interaction, crisp pass when idle
      const maxDim = isInteractive ? 640 : st.highQuality ? 1536 : 1024;
      // Final pass is supersampled (2x) then reduced by the browser, which
      // removes the stair-stepping on bone edges without touching interaction
      // performance. maxDim still caps the cost on large viewports.
      const dpr = isInteractive ? 1 : 2;
      const fit = Math.min(1, maxDim / (Math.max(rect.width, rect.height) * dpr));
      const w = Math.max(2, Math.round(rect.width * dpr * fit));
      const h = Math.max(2, Math.round(rect.height * dpr * fit));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      gl.viewport(0, 0, w, h);
      const bgR = st.bgMode === 'white' ? 0.95 : st.bgMode === 'navy' ? 0.03 : 0.0;
      const bgG = st.bgMode === 'white' ? 0.96 : st.bgMode === 'navy' ? 0.06 : 0.0;
      const bgB = st.bgMode === 'white' ? 0.98 : st.bgMode === 'navy' ? 0.12 : 0.0;
      gl.clearColor(bgR, bgG, bgB, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(prog);
      setRotY(_rotY, cam.yaw);
      setRotX(_rotX, cam.pitch);
      matMulInto(_rotY, _rotX, _model);
      const isOrtho = Boolean(cam.ortho);
      if (isOrtho) {
        setOrtho(_proj, cam.dist * Math.tan(0.68 / 2), w / h, 0.1, 15);
      } else {
        setPerspective(_proj, 0.68, w / h, 0.1, 15);
      }
      _view[12] = cam.panX ?? 0;
      _view[13] = cam.panY ?? 0;
      _view[14] = -cam.dist;
      matMulInto(_view, _model, _vm);
      matMulInto(_proj, _vm, _mvp);
      gl.uniformMatrix4fv(uniforms.uMVP, false, _mvp);

      gl.uniform1i(uniforms.uOrtho, isOrtho ? 1 : 0);
      gl.uniform3f(uniforms.uRayDir, -_model[2], -_model[6], -_model[10]);
      // Inverse of (model) applied to camera position in view space (-panX, -panY, dist)
      const px = -(cam.panX ?? 0);
      const py = -(cam.panY ?? 0);
      const pz = cam.dist;
      gl.uniform3f(
        uniforms.uCamPos,
        _model[0] * px + _model[1] * py + _model[2] * pz,
        _model[4] * px + _model[5] * py + _model[6] * pz,
        _model[8] * px + _model[9] * py + _model[10] * pz
      );
      gl.uniform3f(uniforms.uBgColor, bgR, bgG, bgB);

      gl.uniform3f(uniforms.uClipMin, cb.xMin, cb.yMin, cb.zMin);
      gl.uniform3f(uniforms.uClipMax, cb.xMax, cb.yMax, cb.zMax);
      gl.uniform3f(
        uniforms.uInvVolDims,
        1 / Math.max(1, gpuDimsRef.current.nx),
        1 / Math.max(1, gpuDimsRef.current.ny),
        1 / Math.max(1, gpuDimsRef.current.nz)
      );
      gl.uniform3f(
        uniforms.uInvVoxelSpacing,
        1 / Math.max(0.01, vol.spx),
        1 / Math.max(0.01, vol.spy),
        1 / Math.max(0.01, vol.spz)
      );
      gl.uniform3f(uniforms.uCursor, (p.x + 0.5) / vol.nx, (p.y + 0.5) / vol.ny, (p.z + 0.5) / vol.nz);

      const gRange = gpuRangeRef.current;
      gl.uniform1f(uniforms.uThreshold, (st.thresholdHU - gRange.min) / gRange.range);
      gl.uniform1f(uniforms.uOpacity, st.opacity);
      gl.uniform1f(uniforms.uShading, st.shading);
      gl.uniform1f(uniforms.uBrightness, st.brightness);
      gl.uniform1f(uniforms.uEdgeBoost, st.edgeBoost);
      gl.uniform1f(uniforms.uLow, (curWL - curWW / 2 - gRange.min) / gRange.range);
      gl.uniform1f(uniforms.uHigh, (curWL + curWW / 2 - gRange.min) / gRange.range);

      // Sample count follows the volume resolution: at least ~1 sample per
      // voxel on the HD pass so thin cortical bone is not skipped.
      const maxVox = Math.max(
        gpuDimsRef.current.nx,
        gpuDimsRef.current.ny,
        gpuDimsRef.current.nz
      );
      const steps = isInteractive
        ? Math.min(192, Math.max(96, Math.round(maxVox * 0.35)))
        : Math.min(480, Math.max(210, Math.round(maxVox * (st.highQuality ? 1 : 0.65))));
      gl.uniform1f(uniforms.uSteps, steps);
      gl.uniform1f(
        uniforms.uRayVoxelScale,
        Math.max(gpuDimsRef.current.nx, gpuDimsRef.current.ny, gpuDimsRef.current.nz)
      );
      // Jitter during interaction hides slice banding; the idle refine pass
      // samples at cell centers so the final image is smooth instead of grainy.
      gl.uniform1f(uniforms.uJitter, isInteractive ? 1 : 0);

      gl.uniform3f(
        uniforms.uInvMaskDims,
        1 / Math.max(1, maskDimsRef.current.nx),
        1 / Math.max(1, maskDimsRef.current.ny),
        1 / Math.max(1, maskDimsRef.current.nz)
      );
      gl.uniform1i(uniforms.uHasMask, maskDimsRef.current.active ? 1 : 0);

      gl.uniform1i(uniforms.uMode, MODE_MAP[st.renderMode] ?? 0);
      gl.uniform1i(uniforms.uShowCrosshairs, st.showCrosshairs ? 1 : 0);
      gl.uniform1i(uniforms.uShowClipBox, st.showClipBox ? 1 : 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, volTex);
      gl.uniform1i(uniforms.uVol, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, lutTex);
      gl.uniform1i(uniforms.uLUT, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, maskTex);
      gl.uniform1i(uniforms.uMask, 2);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, segLutTex);
      gl.uniform1i(uniforms.uSegLUT, 3);

      gl.drawArrays(gl.TRIANGLES, 0, 36);
    };

    glStateRef.current = {
      gl,
      prog,
      volTex,
      lutTex,
      maskTex,
      segLutTex,
      vbo,
      uniforms,
      draw
    };

    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    return () => {
      if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
      if (refineTimerRef.current) window.clearTimeout(refineTimerRef.current);
      if (wheelCommitTimerRef.current) window.clearTimeout(wheelCommitTimerRef.current);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      gl.deleteTexture(volTex);
      gl.deleteTexture(lutTex);
      gl.deleteTexture(maskTex);
      gl.deleteTexture(segLutTex);
      gl.deleteBuffer(vbo);
      gl.deleteProgram(prog);
      glStateRef.current = null;
    };
  }, []);

  // Sync external camera prop changes (e.g., reset camera, ortho toggle, pan)
  useEffect(() => {
    const cur = localCameraRef.current;
    if (
      cur.yaw !== camera.yaw ||
      cur.pitch !== camera.pitch ||
      cur.dist !== camera.dist ||
      (cur.panX ?? 0) !== (camera.panX ?? 0) ||
      (cur.panY ?? 0) !== (camera.panY ?? 0) ||
      Boolean(cur.ortho) !== Boolean(camera.ortho)
    ) {
      localCameraRef.current = { ...camera };
      updateGizmoDOM(camera);
      glStateRef.current?.draw(false);
    }
  }, [camera, updateGizmoDOM]);

  // Upload 3D Volume Geometry + Texture when volume changes
  useEffect(() => {
    const st = glStateRef.current;
    if (!st) return;
    const { gl, vbo, volTex, uniforms, draw } = st;

    const physX = volume.nx * volume.spx;
    const physY = volume.nz * volume.spz;
    const physZ = volume.ny * volume.spy;
    const maxPhys = Math.max(physX, physY, physZ, 1);
    const hx = 0.5 * (physX / maxPhys);
    const hy = 0.5 * (physY / maxPhys);
    const hz = 0.5 * (physZ / maxPhys);

    const verts = new Float32Array([
      -hx, -hy, -hz,  hx, -hy, -hz,  hx,  hy, -hz, -hx, -hy, -hz,  hx,  hy, -hz, -hx,  hy, -hz,
      -hx, -hy,  hz,  hx,  hy,  hz,  hx, -hy,  hz, -hx, -hy,  hz, -hx,  hy,  hz,  hx,  hy,  hz,
      -hx, -hy, -hz, -hx,  hy, -hz, -hx,  hy,  hz, -hx, -hy, -hz, -hx,  hy,  hz, -hx, -hy,  hz,
       hx, -hy, -hz,  hx,  hy,  hz,  hx,  hy, -hz,  hx, -hy, -hz,  hx, -hy,  hz,  hx,  hy,  hz,
      -hx, -hy, -hz, -hx, -hy,  hz,  hx, -hy,  hz, -hx, -hy, -hz,  hx, -hy,  hz,  hx, -hy, -hz,
      -hx,  hy, -hz,  hx,  hy, -hz,  hx,  hy,  hz, -hx,  hy, -hz,  hx,  hy,  hz, -hx,  hy,  hz
    ]);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.useProgram(st.prog);
    gl.uniform3f(uniforms.uBoxMin, -hx, -hy, -hz);
    gl.uniform3f(uniforms.uBoxMax, hx, hy, hz);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, volTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const gRange = getVolumeGpuRange(volume);
    gpuRangeRef.current = gRange;
    const max3dDim = (gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number) || 512;
    const gpuVol = resampleVolumeForGPU(volume, max3dDim);
    gpuDimsRef.current = { nx: gpuVol.nx, ny: gpuVol.ny, nz: gpuVol.nz };
    const len = gpuVol.data.length;
    const invRange = 1 / Math.max(1e-5, gRange.range);
    // R16F is texture-filterable in WebGL2 core, so use it unconditionally:
    // 8-bit quantization is what creates the stair-step banding on bone ramps.
    const halfData = new Uint16Array(len);
    for (let i = 0; i < len; i++) {
      const n = Math.max(0, Math.min(1, (gpuVol.data[i] - gRange.min) * invRange));
      halfData[i] = toHalfFloat(n);
    }
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.R16F,
      gpuVol.nx,
      gpuVol.ny,
      gpuVol.nz,
      0,
      gl.RED,
      gl.HALF_FLOAT,
      halfData
    );

    draw(false);
  }, [volume]);

  // Upload 1D Transfer Function LUT when preset, threshold, contrast, or volume range changes
  useEffect(() => {
    const st = glStateRef.current;
    if (!st) return;
    const { gl, lutTex, draw } = st;
    const gRange = getVolumeGpuRange(volume);
    gpuRangeRef.current = gRange;
    const lutBytes = buildTransferTextureData(
      settings.preset,
      settings.thresholdHU,
      settings.contrastScale,
      gRange.min,
      gRange.max
    );

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      TRANSFER_LUT_SIZE,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      lutBytes
    );

    draw(true);
    scheduleRefine();
  }, [settings.preset, settings.thresholdHU, settings.contrastScale, volume, scheduleRefine]);

  // Upload compact 3D segmentation / scissor mask texture only when mutated
  useEffect(() => {
    const st = glStateRef.current;
    if (!st) return;
    const { gl, maskTex, draw } = st;

    const isActive =
      Boolean(segMask) &&
      segMask!.volumeId === volume.id &&
      (segments.length > 0 || segMask!.erasedCount > 0 || !showBaseVolume || isolatedSegId !== null);

    if (!segMask || segMask.volumeId !== volume.id || !isActive) {
      maskDimsRef.current = { nx: 1, ny: 1, nz: 1, active: false };
      draw(false);
      return;
    }

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, maskTex);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.R8,
      segMask.nx,
      segMask.ny,
      segMask.nz,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      segMask.data
    );
    maskDimsRef.current = { nx: segMask.nx, ny: segMask.ny, nz: segMask.nz, active: true };
    draw(false);
  }, [segMask, segMaskVersion, volume.id, segments.length, showBaseVolume, isolatedSegId]);

  // Upload 256x1 segment color / visibility / isolation LUT
  useEffect(() => {
    const st = glStateRef.current;
    if (!st) return;
    const { gl, segLutTex, draw } = st;
    const lutBytes = buildSegmentLutData(segments, showBaseVolume, isolatedSegId);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, segLutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lutBytes);
    if (maskDimsRef.current.active || segments.length > 0 || !showBaseVolume || isolatedSegId !== null) {
      draw(true);
      scheduleRefine();
    }
  }, [segments, showBaseVolume, isolatedSegId, scheduleRefine]);

  // Redraw when clipBox or shading/opacity/mode/quality settings change (interactive + HD pass)
  useEffect(() => {
    const st = glStateRef.current;
    if (!st) return;
    st.draw(true);
    scheduleRefine();
  }, [clipBox, settings, scheduleRefine]);

  // Only redraw on 2D crosshair movement if 3D crosshairs are visible
  useEffect(() => {
    if (!settings.showCrosshairs) return;
    const st = glStateRef.current;
    if (!st) return;
    st.draw(true);
    scheduleRefine();
  }, [pos, settings.showCrosshairs, scheduleRefine]);

  // Only redraw on 2D WW/WL changes if 3D mode actually uses uLow/uHigh (MIP / MinIP / AvgIP)
  useEffect(() => {
    if (
      settings.renderMode !== 'mip' &&
      settings.renderMode !== 'minip' &&
      settings.renderMode !== 'avg'
    ) {
      return;
    }
    const st = glStateRef.current;
    if (!st) return;
    st.draw(true);
    scheduleRefine();
  }, [ww, wl, settings.renderMode, scheduleRefine]);

  // Auto-spin turntable animation loop: zero React state churn!
  useEffect(() => {
    if (!settings.autoSpin) return;
    let raf = 0;
    const tick = () => {
      const nextCam = {
        ...localCameraRef.current,
        yaw: localCameraRef.current.yaw + 0.012
      };
      localCameraRef.current = nextCam;
      updateGizmoDOM(nextCam);
      glStateRef.current?.draw(true);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      onCameraChange({ ...localCameraRef.current });
      scheduleRefine();
    };
  }, [settings.autoSpin, onCameraChange, scheduleRefine, updateGizmoDOM]);

  // ResizeObserver for layout transitions
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const ro = new ResizeObserver(() => {
      glStateRef.current?.draw(false);
    });
    ro.observe(body);
    return () => ro.disconnect();
  }, []);

  // PNG capture registration
  useEffect(() => {
    if (!registerCapture) return;
    registerCapture(() => {
      const canvas = canvasRef.current;
      const st = glStateRef.current;
      if (!canvas || !st) return null;
      st.draw(false);
      return canvas.toDataURL('image/png');
    });
    return () => registerCapture(null);
  }, [registerCapture]);

  const drawLassoOverlay = useCallback(
    (pts: Array<{ x: number; y: number }> | null, mode: Tool3DMode) => {
      const ov = lassoCanvasRef.current;
      const body = bodyRef.current;
      if (!ov || !body) return;
      const rect = body.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const pw = Math.max(2, Math.round(rect.width * dpr));
      const ph = Math.max(2, Math.round(rect.height * dpr));
      if (ov.width !== pw || ov.height !== ph) {
        ov.width = pw;
        ov.height = ph;
      }
      const ctx = ov.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      if (!pts || pts.length < 2) return;

      const isErase = mode === 'eraseInside';
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x * rect.width, pts[0].y * rect.height);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * rect.width, pts[i].y * rect.height);
      }
      ctx.closePath();
      ctx.fillStyle = isErase ? 'rgba(244, 63, 94, 0.22)' : 'rgba(6, 182, 212, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isErase ? '#FB7185' : '#22D3EE';
      ctx.lineWidth = 1.75;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    },
    []
  );

  const handlePointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    onActivate();
    const body = bodyRef.current;
    if (!body) return;
    body.setPointerCapture(ev.pointerId);

    activePointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (activePointersRef.current.size === 2) {
      const [a, b] = Array.from(activePointersRef.current.values());
      pinchStartRef.current = {
        dist: Math.max(10, Math.hypot(b.x - a.x, b.y - a.y)),
        camDist: localCameraRef.current.dist
      };
      draggingRef.current = null;
      interactingRef.current = true;
      return;
    }

    const useLasso = tool3D !== 'orbit' && ev.button === 0 && !ev.shiftKey;
    if (useLasso) {
      const rect = body.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
      lassoPointsRef.current = [{ x: nx, y: ny }];
      drawLassoOverlay(lassoPointsRef.current, tool3D);
      return;
    }

    const isPan = ev.button === 1 || ev.shiftKey;
    draggingRef.current = { x: ev.clientX, y: ev.clientY, pan: isPan };
    interactingRef.current = true;
    if (refineTimerRef.current) {
      window.clearTimeout(refineTimerRef.current);
      refineTimerRef.current = 0;
    }
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(ev.pointerId)) {
      activePointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    }
    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const [a, b] = Array.from(activePointersRef.current.values());
      const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
      const ratio = pinchStartRef.current.dist / dist;
      const nextDist = Math.max(0.95, Math.min(4.5, pinchStartRef.current.camDist * ratio));
      localCameraRef.current = { ...localCameraRef.current, dist: nextDist };
      if (!dragRafRef.current) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = 0;
          glStateRef.current?.draw(true);
        });
      }
      return;
    }

    if (lassoPointsRef.current) {
      const body = bodyRef.current;
      if (!body) return;
      const rect = body.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
      const pts = lassoPointsRef.current;
      const last = pts[pts.length - 1];
      if (Math.hypot((nx - last.x) * rect.width, (ny - last.y) * rect.height) >= 4) {
        pts.push({ x: nx, y: ny });
        drawLassoOverlay(pts, tool3D);
      }
      return;
    }

    if (!draggingRef.current) return;
    const dx = ev.clientX - draggingRef.current.x;
    const dy = ev.clientY - draggingRef.current.y;
    const isPan = draggingRef.current.pan;
    draggingRef.current = { x: ev.clientX, y: ev.clientY, pan: isPan };

    const cur = localCameraRef.current;
    if (isPan) {
      const panScale = cur.dist * 0.0016;
      localCameraRef.current = {
        ...cur,
        panX: Math.max(-0.9, Math.min(0.9, (cur.panX ?? 0) + dx * panScale)),
        panY: Math.max(-0.9, Math.min(0.9, (cur.panY ?? 0) - dy * panScale))
      };
    } else {
      localCameraRef.current = {
        ...cur,
        yaw: cur.yaw + dx * 0.009,
        pitch: Math.max(-1.48, Math.min(1.48, cur.pitch + dy * 0.009))
      };
    }

    if (!dragRafRef.current) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = 0;
        updateGizmoDOM(localCameraRef.current);
        glStateRef.current?.draw(true);
      });
    }
  };

  const endDrag = (ev: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(ev.pointerId);
    if (activePointersRef.current.size < 2 && pinchStartRef.current) {
      pinchStartRef.current = null;
      interactingRef.current = false;
      onCameraChange({ ...localCameraRef.current });
      scheduleRefine();
    }

    if (lassoPointsRef.current) {
      const pts = lassoPointsRef.current;
      lassoPointsRef.current = null;
      drawLassoOverlay(null, tool3D);
      const body = bodyRef.current;
      if (body && pts.length >= 3 && tool3D !== 'orbit') {
        const rect = body.getBoundingClientRect();
        const aspect = Math.max(0.05, rect.width / Math.max(1, rect.height));
        let minX = 1, maxX = 0, minY = 1, maxY = 0;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        if ((maxX - minX) * rect.width > 10 && (maxY - minY) * rect.height > 10) {
          onLassoSculpt(pts, tool3D, { ...localCameraRef.current }, aspect);
        }
      }
      return;
    }

    if (draggingRef.current) {
      draggingRef.current = null;
      interactingRef.current = false;
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      const committed = { ...localCameraRef.current };
      updateGizmoDOM(committed);
      onCameraChange(committed);
      scheduleRefine();
    }
  };

  const handleWheel = (ev: React.WheelEvent<HTMLDivElement>) => {
    ev.preventDefault();
    onActivate();
    const cur = localCameraRef.current;
    const nextDist = Math.max(1.15, Math.min(4.2, cur.dist * (ev.deltaY > 0 ? 1.08 : 0.92)));
    localCameraRef.current = { ...cur, dist: nextDist };

    if (!dragRafRef.current) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = 0;
        glStateRef.current?.draw(true);
      });
    }

    if (wheelCommitTimerRef.current) window.clearTimeout(wheelCommitTimerRef.current);
    wheelCommitTimerRef.current = window.setTimeout(() => {
      wheelCommitTimerRef.current = 0;
      onCameraChange({ ...localCameraRef.current });
      glStateRef.current?.draw(false);
    }, 160);
  };

  // Initial SVG gizmo coordinates
  const initR = projectGizmoAxis(camera, -1, 0, 0);
  const initA = projectGizmoAxis(camera, 0, 0, 1);
  const initH = projectGizmoAxis(camera, 0, 1, 0);

  const modeLabels: Record<string, string> = {
    vr: 'VR Sombreado',
    mip: 'MIP 3D',
    minip: 'MinIP 3D',
    avg: 'AvgIP 3D',
    drr: 'DRR Rayos X',
    surface: 'Iso-Superficie'
  };

  return (
    <section
      ref={sectionRef}
      className={`flex flex-col bg-black rounded-lg overflow-hidden min-h-0 min-w-0 border transition-colors ${
        isActive ? 'border-[#9A6A1E]' : 'border-[#DEDAD0]'
      }`}
      onClick={onActivate}
    >
      <div className="flex items-center gap-2 px-2.5 py-1.5 bg-[#FBFAF6] border-b border-[#DEDAD0]/80 shrink-0">
        <span className="text-[13px] font-bold tracking-wider uppercase text-[#9A6A1E] whitespace-nowrap">
          Reconstrucción 3D
        </span>
        <span className="font-mono text-[13px] text-[#6A6E78] ml-auto truncate">
          {modeLabels[settings.renderMode]} · {settings.preset.toUpperCase()}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onResetCamera();
          }}
          title="Restablecer cámara 3D"
          className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#9A6A1E] transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand();
          }}
          title={isExpanded ? 'Volver a rejilla' : 'Ampliar vista 3D dentro de la app'}
          className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#9A6A1E] transition-colors"
        >
          {isExpanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onToggleFullscreen) onToggleFullscreen(sectionRef.current);
            else void toggleTargetFullscreen(sectionRef.current);
          }}
          title={isFullscreen ? 'Salir de pantalla completa (Esc)' : 'Abrir vista 3D en pantalla completa'}
          className={`p-1 rounded border transition-colors ${
            isFullscreen
              ? 'border-[#9A6A1E] bg-[#9A6A1E] text-white'
              : 'border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#9A6A1E]'
          }`}
        >
          <Fullscreen className="w-3 h-3" />
        </button>
        {onDetach && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDetach();
            }}
            title="Sacar vista 3D a ventana externa independiente (multi-monitor)"
            className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#9A6A1E] transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDisable3D();
          }}
          title="Desactivar vista 3D para ahorrar memoria y GPU"
          className="p-1 rounded border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#B44343] hover:border-[#C0504D]/40 transition-colors"
        >
          <Power className="w-3 h-3" />
        </button>
      </div>

      {/* Compact 3D Sculpt / Scissor Bar */}
      <div
        className="flex items-center gap-1 px-2 py-1 bg-[#F8F5EF] border-b border-[#DEDAD0]/70 overflow-x-auto shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => onTool3DChange('orbit')}
          title="Orbitar volumen 3D"
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12.5px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
            tool3D === 'orbit'
              ? 'bg-[#A9662A]/15 border-[#A9662A]/60 text-[#8A5A12]'
              : 'border-transparent text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/60'
          }`}
        >
          <MousePointer2 className="w-3 h-3" />
          Orbitar
        </button>
        <button
          type="button"
          onClick={() => onTool3DChange(tool3D === 'eraseInside' ? 'orbit' : 'eraseInside')}
          title="Dibuja un lazo y borra todo lo de adentro (mesa, costillas, pared)"
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12.5px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
            tool3D === 'eraseInside'
              ? 'bg-[#B44343]/20 border-[#C0504D]/60 text-[#A33A3A]'
              : 'border-transparent text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/60'
          }`}
        >
          <Scissors className="w-3 h-3" />
          Cortar dentro
        </button>
        <button
          type="button"
          onClick={() => onTool3DChange(tool3D === 'keepInside' ? 'orbit' : 'keepInside')}
          title="Dibuja un lazo y conserva solo el interior para aislar una zona"
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12.5px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
            tool3D === 'keepInside'
              ? 'bg-[#24406F]/20 border-[#24406F]/60 text-[#3F5F8F]'
              : 'border-transparent text-[#6A6E78] hover:text-[#191C24] hover:bg-[#E4E0D5]/60'
          }`}
        >
          <Crop className="w-3 h-3" />
          Dejar dentro
        </button>

        <div className="h-3.5 w-px bg-[#E4E0D5] mx-0.5 shrink-0" />

        <button
          type="button"
          onClick={onRemoveTable}
          title="Elimina automáticamente mesa del tomógrafo e islas desconectadas del cuerpo"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12.5px] font-medium border border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#3A3D45] hover:border-[#A9662A]/50 hover:text-[#8A5A12] transition-colors whitespace-nowrap shrink-0"
        >
          <Eraser className="w-3 h-3" />
          Quitar mesa
        </button>

        {undoSculptCount > 0 && (
          <button
            type="button"
            onClick={onUndoSculpt}
            title="Deshacer último recorte 3D"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[12.5px] font-medium text-[#3A3D45] hover:text-[#8A5A12] hover:bg-[#E4E0D5]/60 transition-colors whitespace-nowrap shrink-0"
          >
            <Undo2 className="w-3 h-3" />
            Deshacer
          </button>
        )}
        {hasSculptCuts && (
          <button
            type="button"
            onClick={onRestoreSculpt}
            title="Restaurar todos los recortes de tijera 3D"
            className="px-1.5 py-0.5 rounded text-[12.5px] text-[#6A6E78] hover:text-[#191C24] underline whitespace-nowrap shrink-0"
          >
            Restaurar
          </button>
        )}

        {onMprCutModeChange && (
          <>
            <div className="h-3.5 w-px bg-[#E4E0D5] mx-0.5 shrink-0" />
            <label className="inline-flex items-center gap-1 text-[11.5px] text-[#6A6E78] shrink-0">
              <span>Corte MPR:</span>
              <select
                value={mprCutMode}
                onChange={(e) => onMprCutModeChange(e.target.value as MprCut3DMode)}
                title="Recorta el volumen 3D dinámicamente siguiendo el cursor MPR"
                className={`px-1.5 py-0.5 rounded border text-[11.5px] font-medium focus:outline-none ${
                  mprCutMode !== 'none'
                    ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#24406F]'
                    : 'bg-[#F0EDE5]/70 border-[#DEDAD0] text-[#3A3D45]'
                }`}
              >
                <option value="none">Libre</option>
                <option value="axial">Axial</option>
                <option value="coronal">Coronal</option>
                <option value="sagital">Sagital</option>
                <option value="octant">Octante</option>
              </select>
            </label>
            {mprCutMode !== 'none' && onMprCutFlipToggle && (
              <button
                type="button"
                onClick={onMprCutFlipToggle}
                title="Invertir lado recortado del plano MPR"
                className={`px-1.5 py-0.5 rounded text-[11.5px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  mprCutFlip
                    ? 'bg-[#24406F] border-[#24406F] text-[#FBFAF6]'
                    : 'bg-[#F0EDE5]/70 border-[#DEDAD0] text-[#3A3D45] hover:border-[#24406F]/50'
                }`}
              >
                Inv.
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => onCameraChange({ ...localCameraRef.current, ortho: !camera.ortho })}
          title="Alternar proyección Perspectiva / Ortográfica"
          className={`ml-auto px-2 py-0.5 rounded text-[12px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
            camera.ortho
              ? 'bg-[#24406F]/15 border-[#24406F]/60 text-[#3F5F8F]'
              : 'border-[#DEDAD0] bg-[#F0EDE5]/60 text-[#6A6E78] hover:text-[#191C24]'
          }`}
        >
          {camera.ortho ? 'ORTO' : 'PERSP'}
        </button>
      </div>

      <div
        ref={bodyRef}
        className={`relative flex-1 min-h-0 overflow-hidden touch-none select-none ${
          tool3D === 'orbit' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={handleWheel}
        onDoubleClick={tool3D === 'orbit' ? onToggleExpand : undefined}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
        <canvas ref={lassoCanvasRef} className="absolute inset-0 w-full h-full block pointer-events-none z-10" />

        {(glError || contextLost) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#101318] p-4 text-center z-20">
            {!contextLost && volume.nx > 0 && volume.ny > 0 && volume.nz > 0 && (
              <SoftwareMipFallback volume={volume} ww={ww} wl={wl} />
            )}
            <div className="max-w-sm rounded-md bg-[#FBFAF6]/95 border border-[#DEDAD0] px-3 py-2 text-xs text-[#3A3D45] shadow-sm">
              <div className="font-semibold text-[#191C24] mb-0.5">
                {contextLost
                  ? 'Contexto WebGL2 suspendido. Restaurando…'
                  : 'Modo respaldo MIP 2D (sin aceleración WebGL2)'}
              </div>
              {!contextLost && <div className="text-[#6A6E78]">{glError}</div>}
            </div>
          </div>
        )}

        {/* 3D Anatomical Orientation Gizmo (updated directly via DOM refs) */}
        <svg
          viewBox="-26 -26 52 52"
          className="pointer-events-none absolute top-2 right-2 w-12 h-12 drop-shadow z-10"
          aria-hidden="true"
        >
          <circle cx="0" cy="0" r="23" fill="rgba(7,9,13,0.55)" stroke="rgba(148,163,184,0.22)" strokeWidth="1" />
          <line ref={axisRLineRef} x1="0" y1="0" x2={initR.x} y2={initR.y} stroke="#EC4899" strokeWidth="1.6" />
          <line ref={axisALineRef} x1="0" y1="0" x2={initA.x} y2={initA.y} stroke="#06B6D4" strokeWidth="1.6" />
          <line ref={axisHLineRef} x1="0" y1="0" x2={initH.x} y2={initH.y} stroke="#84CC16" strokeWidth="1.6" />
          <text ref={axisRTextRef} x={initR.x * 1.18} y={initR.y * 1.18 + 3} fontSize="7" fontFamily="monospace" fontWeight="700" fill="#EC4899" textAnchor="middle">R</text>
          <text ref={axisATextRef} x={initA.x * 1.18} y={initA.y * 1.18 + 3} fontSize="7" fontFamily="monospace" fontWeight="700" fill="#06B6D4" textAnchor="middle">A</text>
          <text ref={axisHTextRef} x={initH.x * 1.18} y={initH.y * 1.18 + 3} fontSize="7" fontFamily="monospace" fontWeight="700" fill="#84CC16" textAnchor="middle">H</text>
        </svg>

        <div className="pointer-events-none absolute left-2 bottom-1.5 font-mono text-[12px] text-white/70 bg-black/50 px-1.5 py-0.5 rounded z-10">
          {tool3D === 'orbit'
            ? 'Arrastra: orbitar · Shift/Centro: pan · Rueda: zoom'
            : tool3D === 'eraseInside'
            ? 'Traza un lazo para borrar interior · Clic derecho orbita'
            : 'Traza un lazo para conservar solo el interior · Clic derecho orbita'}
        </div>
      </div>
    </section>
  );
};

const SoftwareMipFallback: React.FC<{ volume: VolumeData; ww: number; wl: number }> = ({
  volume,
  ww,
  wl
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || volume.nx <= 0 || volume.ny <= 0 || volume.nz <= 0) return;
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(volume.nx, volume.ny));
    const w = Math.max(1, Math.round(volume.nx * scale));
    const h = Math.max(1, Math.round(volume.ny * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    const out = img.data;
    const minHu = wl - Math.max(1, ww) / 2;
    const invW = 255 / Math.max(1, ww);
    const strideZ = volume.nx * volume.ny;
    const zStep = Math.max(1, Math.floor(volume.nz / 64));
    const voxels = volume.data;
    for (let py = 0; py < h; py++) {
      const sy = Math.min(volume.ny - 1, Math.floor((py / h) * volume.ny));
      const rowOff = sy * volume.nx;
      for (let px = 0; px < w; px++) {
        const sx = Math.min(volume.nx - 1, Math.floor((px / w) * volume.nx));
        let maxV = -32768;
        for (let sz = 0; sz < volume.nz; sz += zStep) {
          const v = voxels[sz * strideZ + rowOff + sx];
          if (v > maxV) maxV = v;
        }
        const g = Math.max(0, Math.min(255, Math.round((maxV - minHu) * invW)));
        const idx = (py * w + px) * 4;
        out[idx] = g;
        out[idx + 1] = g;
        out[idx + 2] = g;
        out[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [volume, ww, wl]);

  return (
    <canvas
      ref={ref}
      className="max-w-[70%] max-h-[62%] rounded border border-white/15 shadow-inner object-contain"
      aria-label="Proyección MIP axial por software"
    />
  );
};

export const Viewport3D = memo(Viewport3DInner);

