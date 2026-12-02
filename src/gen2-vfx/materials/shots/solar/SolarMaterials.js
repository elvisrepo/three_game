import {
  AdditiveBlending,
  Color,
  DataTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  NormalBlending,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector3
} from 'three/webgpu';
import {
  Fn,
  If,
  Discard,
  float,
  vec2,
  vec3,
  vec4,
  abs,
  attribute,
  buffer,
  clamp,
  cos,
  dot,
  exp,
  frontFacing,
  instanceIndex,
  length,
  max,
  min,
  mix,
  select,
  sin,
  smoothstep,
  uv,
  varying,
  varyingProperty,
  positionGeometry,
  normalGeometry,
  modelWorldMatrix,
  cameraViewMatrix,
  cameraProjectionMatrix,
  cameraPosition
} from 'three/tsl';
import { safeNorm3, safePow, safeAtan2, sq } from '../../../shaders/tsl/safe.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

/* ========================================================================== */
/* Shared Pre-baked Tileable GPU Textures (computed ONCE at module init)      */
/* Replaces ~100x 3D snoise + 72 Voronoi iterations/pixel across Solar Lotus! */
/* ========================================================================== */

let _solarNoiseTex = null;
let _solarLavaTex = null;

function hash2i(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function periodicValue(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a00 = hash2i(x0, y0, seed);
  const a10 = hash2i(x1, y0, seed);
  const a01 = hash2i(x0, y1, seed);
  const a11 = hash2i(x1, y1, seed);
  return (a00 + (a10 - a00) * sx) * (1 - sy) + (a01 + (a11 - a01) * sx) * sy;
}

function periodicFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicValue(u, v, p, seed + o * 31);
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

function periodicRidged(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const n = periodicValue(u, v, p, seed + o * 43) * 2.0 - 1.0;
    const r = 1.0 - Math.abs(n);
    sum += amp * r * r;
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * 256x256 seamless RGBA tileable noise atlas shared across all Solar shaders:
 *   R = 3-octave smooth fbm (period 6)
 *   G = 3-octave smooth fbm (period 6, decorrelated)
 *   B = 4-octave ridged multifractal (period 8)
 *   A = 2-octave fine detail noise (period 14)
 */
export function getSolarNoiseTexture() {
  if (_solarNoiseTex) return _solarNoiseTex;

  const SIZE = 256;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const inv = 1 / SIZE;

  for (let py = 0; py < SIZE; py++) {
    const v = py * inv;
    for (let px = 0; px < SIZE; px++) {
      const u = px * inv;
      const r = periodicFbm(u, v, 6, 3, 11);
      const g = periodicFbm(u, v, 6, 3, 59);
      const b = periodicRidged(u, v, 8, 4, 107);
      const a = periodicFbm(u, v, 14, 2, 179);
      const idx = (py * SIZE + px) * 4;
      data[idx + 0] = Math.min(255, Math.max(0, Math.round(r * 255)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(g * 255)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(b * 255)));
      data[idx + 3] = Math.min(255, Math.max(0, Math.round(a * 255)));
    }
  }

  const tex = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  _solarNoiseTex = tex;
  return tex;
}

/**
 * 512x512 seamless warped 2-pass exact-bisector Voronoi lava atlas:
 *   R = warped primary Voronoi bisector edge distance [0..0.5] -> [0..255]
 *   G = primary cell ID [0..1]
 *   B = warped secondary fine Voronoi bisector edge distance [0..0.4] -> [0..255]
 *   A = boiling organic fbm modulation [0..1]
 */
export function getSolarLavaTexture() {
  if (_solarLavaTex) return _solarLavaTex;

  const SIZE = 512;
  const N1 = 8; // 8x8 periodic cells (64 texels/cell!)
  const N2 = 16; // 16x16 periodic fine cells (32 texels/cell!)
  const MASK1 = N1 - 1;
  const MASK2 = N2 - 1;

  const ox1 = new Float32Array(N1 * N1);
  const oy1 = new Float32Array(N1 * N1);
  const id1 = new Float32Array(N1 * N1);
  for (let y = 0; y < N1; y++) {
    for (let x = 0; x < N1; x++) {
      const k = y * N1 + x;
      ox1[k] = 0.5 + 0.40 * Math.sin(hash2i(x, y, 19) * 6.2831853);
      oy1[k] = 0.5 + 0.40 * Math.sin(hash2i(x, y, 47) * 6.2831853);
      id1[k] = hash2i(x, y, 89);
    }
  }

  const ox2 = new Float32Array(N2 * N2);
  const oy2 = new Float32Array(N2 * N2);
  for (let y = 0; y < N2; y++) {
    for (let x = 0; x < N2; x++) {
      const k = y * N2 + x;
      ox2[k] = 0.5 + 0.40 * Math.sin(hash2i(x, y, 137) * 6.2831853);
      oy2[k] = 0.5 + 0.40 * Math.sin(hash2i(x, y, 181) * 6.2831853);
    }
  }

  // Precompute smooth periodic 2-stage warp field at 128x128 & bilinearly upsample (fast!)
  const WSIZE = 128;
  const WMASK = WSIZE - 1;
  const w1x = new Float32Array(WSIZE * WSIZE);
  const w1y = new Float32Array(WSIZE * WSIZE);
  const boilField = new Float32Array(WSIZE * WSIZE);
  for (let wy = 0; wy < WSIZE; wy++) {
    const v = wy / WSIZE;
    for (let wx = 0; wx < WSIZE; wx++) {
      const u = wx / WSIZE;
      const k = wy * WSIZE + wx;
      const f1x = periodicFbm(u, v, 4, 3, 211) * 2.0 - 1.0;
      const f1y = periodicFbm(u, v, 4, 3, 257) * 2.0 - 1.0;
      const f2x = periodicFbm(u + f1x * 0.08, v + f1y * 0.08, 8, 2, 307) * 2.0 - 1.0;
      const f2y = periodicFbm(u + f1x * 0.08, v + f1y * 0.08, 8, 2, 353) * 2.0 - 1.0;
      // Total organic domain warp in cell units (matches 2-stage petal lava curl!)
      w1x[k] = f1x * 0.56 + f2x * 0.22;
      w1y[k] = f1y * 0.56 + f2y * 0.22;
      boilField[k] = periodicFbm(u, v, 8, 3, 409);
    }
  }

  const evalExactVoronoi = (px, py, N, mask, ox, oy, idArr) => {
    const nx = Math.floor(px);
    const ny = Math.floor(py);
    const fx = px - nx;
    const fy = py - ny;

    let md = 8.0;
    let mrx = 0.0;
    let mry = 0.0;
    let mgx = 0;
    let mgy = 0;
    let cid = 0.0;

    for (let j = -1; j <= 1; j++) {
      const cy = (ny + j) & mask;
      const row = cy * N;
      for (let i = -1; i <= 1; i++) {
        const cx = (nx + i) & mask;
        const k = row + cx;
        const rx = i + ox[k] - fx;
        const ry = j + oy[k] - fy;
        const d = rx * rx + ry * ry;
        if (d < md) {
          md = d;
          mrx = rx;
          mry = ry;
          mgx = i;
          mgy = j;
          if (idArr) cid = idArr[k];
        }
      }
    }

    let edge = 8.0;
    for (let j = -1; j <= 1; j++) {
      const gy = mgy + j;
      const cy = (ny + gy) & mask;
      const row = cy * N;
      for (let i = -1; i <= 1; i++) {
        const gx = mgx + i;
        const cx = (nx + gx) & mask;
        const k = row + cx;
        const rx = gx + ox[k] - fx;
        const ry = gy + oy[k] - fy;
        const dx = rx - mrx;
        const dy = ry - mry;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.0001) {
          const invL = 1.0 / Math.sqrt(d2);
          const dist = 0.5 * ((mrx + rx) * dx + (mry + ry) * dy) * invL;
          if (dist < edge) edge = dist;
        }
      }
    }

    return [edge, cid];
  };

  const data = new Uint8Array(SIZE * SIZE * 4);
  const invSize = 1 / SIZE;

  for (let py = 0; py < SIZE; py++) {
    const v = py * invSize;
    const wyF = v * WSIZE;
    const wy0 = Math.floor(wyF) & WMASK;
    const wy1 = (wy0 + 1) & WMASK;
    const wfy = wyF - Math.floor(wyF);
    const row0 = wy0 * WSIZE;
    const row1 = wy1 * WSIZE;

    for (let px = 0; px < SIZE; px++) {
      const u = px * invSize;
      const wxF = u * WSIZE;
      const wx0 = Math.floor(wxF) & WMASK;
      const wx1 = (wx0 + 1) & WMASK;
      const wfx = wxF - Math.floor(wxF);

      const i00 = row0 + wx0;
      const i10 = row0 + wx1;
      const i01 = row1 + wx0;
      const i11 = row1 + wx1;

      const wxVal =
        (w1x[i00] + (w1x[i10] - w1x[i00]) * wfx) * (1 - wfy) +
        (w1x[i01] + (w1x[i11] - w1x[i01]) * wfx) * wfy;
      const wyVal =
        (w1y[i00] + (w1y[i10] - w1y[i00]) * wfx) * (1 - wfy) +
        (w1y[i01] + (w1y[i11] - w1y[i01]) * wfx) * wfy;
      const boil =
        (boilField[i00] + (boilField[i10] - boilField[i00]) * wfx) * (1 - wfy) +
        (boilField[i01] + (boilField[i11] - boilField[i01]) * wfx) * wfy;

      const p1x = u * N1 + wxVal;
      const p1y = v * N1 + wyVal;
      const [edge1, cid1] = evalExactVoronoi(p1x, p1y, N1, MASK1, ox1, oy1, id1);

      const p2x = u * N2 + wxVal * 2.15 + 3.4;
      const p2y = v * N2 + wyVal * 2.15 + 1.7;
      const [edge2] = evalExactVoronoi(p2x, p2y, N2, MASK2, ox2, oy2, null);

      const idx = (py * SIZE + px) * 4;
      data[idx + 0] = Math.min(255, Math.max(0, Math.round((edge1 / 0.5) * 255)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(cid1 * 255)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round((edge2 / 0.4) * 255)));
      data[idx + 3] = Math.min(255, Math.max(0, Math.round(boil * 255)));
    }
  }

  const tex = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  _solarLavaTex = tex;
  return tex;
}

/* ========================================================================== */
/* 1. Falling Golden Seed + Glow Halo + Deterministic Sparkle Trail           */
/* ========================================================================== */

export function createSeedMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarSeed',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.01,
      uIntensity: 1.0,
      uColorCore: new Color('#fff4b0'),
      uColorGold: new Color('#ff9e18'),
      uColorOrange: new Color('#ff4806')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');

      const positionNode = Fn(() => {
        const texUv = uv();
        vUv.assign(texUv);

        const tail = smoothstep(0.35, 1.0, texUv.y);
        const n1 = sin(positionGeometry.y.mul(14.0).sub(u.uTime.mul(16.0)).add(positionGeometry.x.mul(7.0)))
          .mul(0.65)
          .add(cos(positionGeometry.y.mul(23.0).sub(u.uTime.mul(21.0))).mul(0.35));
        const n2 = cos(positionGeometry.y.mul(13.0).sub(u.uTime.mul(15.0)).add(positionGeometry.z.mul(7.0)).add(1.9))
          .mul(0.65)
          .add(sin(positionGeometry.y.mul(21.0).sub(u.uTime.mul(19.0))).mul(0.35));

        const pos = vec3(
          positionGeometry.x.add(n1.mul(0.03).mul(tail)),
          positionGeometry.y,
          positionGeometry.z.add(n2.mul(0.03).mul(tail))
        ).toVar();

        const world = modelWorldMatrix.mul(vec4(pos, 1.0));
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(cameraPosition.sub(world.xyz));
        return pos;
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const ndv = clamp(abs(dot(safeNorm3(vNormalW), safeNorm3(vViewDir))), 0.0, 1.0);
        const core = safePow(ndv, 1.45).toVar();
        const tipFade = float(1.0).sub(smoothstep(0.84, 1.0, vUv.y));

        const c0 = mix(u.uColorOrange.mul(0.95), u.uColorGold.mul(1.35), smoothstep(0.05, 0.55, core));
        const col = mix(c0, u.uColorCore.mul(1.75), smoothstep(0.50, 0.92, core));

        const alpha = clamp(float(0.80).add(core.mul(0.20)).mul(tipFade).mul(u.uOpacity), 0.0, 1.0);
        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

export function createSeedGlowMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarSeedGlow',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.01,
      uIntensity: 1.0,
      uColorCore: new Color('#fff4b0'),
      uColorGold: new Color('#ff9e18'),
      uColorOrange: new Color('#ff4806')
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const c = vUv.sub(0.5).mul(2.0);
        const sc = vec2(c.x.mul(1.38), c.y.mul(0.95).add(0.05));
        const d = length(sc).toVar();
        Discard(d.greaterThan(1.0));

        const inner = exp(sq(d).mul(-10.0)).toVar();
        const oneMinusD = max(0.0, float(1.0).sub(d)).toVar();
        const halo = safePow(oneMinusD, 3.4).toVar();
        const outerHalo = safePow(oneMinusD, 2.1);

        const col = u.uColorCore
          .mul(inner)
          .mul(0.88)
          .add(u.uColorGold.mul(halo).mul(0.72))
          .add(u.uColorOrange.mul(outerHalo).mul(0.28));
        const alpha = clamp(inner.mul(0.72).add(halo.mul(0.62)).mul(u.uOpacity), 0.0, 1.0);
        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ---- Deterministic GPU Sparkle Trail above falling seed ---- */
export function createSeedTrailMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarSeedTrail',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0.1,
      uSeedY: 1.8,
      uOpacity: 0.01,
      uSizeScale: 1.0,
      uColorCore: new Color('#fff4b0'),
      uColorGold: new Color('#ff9e18'),
      uColorOrange: new Color('#ff4806')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vHeat = varyingProperty('float', 'vHeat');
      const vAlpha = varyingProperty('float', 'vAlpha');

      const vertexNode = Fn(() => {
        const aOffset = attribute('aOffset', 'vec3');
        const aParams = attribute('aParams', 'vec3');

        vUv.assign(uv());

        const h = aOffset.y.toVar();
        const drift = u.uLocalTime.mul(aParams.y).toVar();
        const heightAboveFloor = max(0.06, u.uSeedY.add(h).add(drift.mul(0.35)));

        const spread = aOffset.x
          .mul(float(0.30).add(clamp(h.div(4.2), 0.0, 1.0).mul(1.05)))
          .add(drift.mul(0.16))
          .toVar();
        const ang = aOffset.z.add(u.uLocalTime.mul(0.9).mul(aParams.z.sub(0.5))).toVar();

        const worldCenter = vec3(cos(ang).mul(spread), heightAboveFloor, sin(ang).mul(spread));

        const twinkle = float(0.55).add(sin(u.uLocalTime.mul(18.0).add(aParams.z.mul(37.0))).mul(0.45)).toVar();
        const topFade = float(1.0).sub(smoothstep(2.6, 4.9, h));
        const bottomFade = smoothstep(-0.05, 0.20, h);
        vHeat.assign(clamp(float(1.0).sub(h.div(3.0)), 0.0, 1.0));
        const alphaV = u.uOpacity.mul(twinkle).mul(topFade).mul(bottomFade).toVar();
        vAlpha.assign(alphaV);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();
        If(alphaV.greaterThan(0.004), () => {
          const sz = aParams.x.mul(u.uSizeScale).mul(float(0.75).add(twinkle.mul(0.45)));
          const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(worldCenter, 1.0)));
          const viewPos = vec3(mvPos.xy.add(positionGeometry.xy.mul(sz)), mvPos.z);
          clipPos.assign(cameraProjectionMatrix.mul(vec4(viewPos, 1.0)));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        const c = vUv.sub(0.5).mul(2.0);
        const d = length(c).toVar();
        Discard(d.greaterThan(1.0));

        const spark = exp(sq(d).mul(-5.8)).toVar();
        const c0 = mix(u.uColorOrange.mul(1.05), u.uColorGold.mul(1.45), vHeat);
        const col = mix(c0, u.uColorCore.mul(1.75), spark.mul(vHeat));

        const alpha = spark.mul(vAlpha).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col.mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Granulated Sun-Surface Lotus Petal Shader (Instanced + Baked Lava Tex!) */
/* ========================================================================== */

export function createPetalMaterial(tierIndex = 0, petalSeed = 0) {
  return createUniformNodeMaterial(
    {
      name: `SolarPetalTier${tierIndex}`,
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uTierIndex: tierIndex,
      uTipCurlExtra: 0,
      uFlutter: 1.0,
      uPetalSeed: petalSeed,
      uOpacity: 1.0,
      uIntensity: 1.06,
      uCellScale: 1.12,
      uChar: 0,
      uFlash: 0,
      uBudGlow: 0,
      uDissolve: 0,
      uLavaTex: getSolarLavaTexture(),
      uNoiseTex: getSolarNoiseTexture(),
      uColorCore: new Color('#fff2a6'),
      uColorGold: new Color('#ff9c14'),
      uColorOrange: new Color('#ff3e04'),
      uColorCrimson: new Color('#520600'),
      uColorAsh: new Color('#070303'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uRetintCrimson: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vMetricPos = varyingProperty('vec2', 'vMetricPos');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vPetalSeed = varyingProperty('float', 'vPetalSeed');

      // Custom vertexNode so tip/edge curl and flutter apply in pre-instance petal local space
      // before instanceMatrix * modelWorldMatrix, matching GLSL PETAL_VERT 1:1.
      const vertexNode = Fn((_, builder) => {
        const obj = builder.object;
        const isInstanced = Boolean(
          obj && obj.isInstancedMesh && obj.instanceMatrix && obj.instanceMatrix.isInstancedBufferAttribute
        );

        const texUv = uv();
        vUv.assign(texUv);
        vMetricPos.assign(attribute('aMetric', 'vec2'));

        const seed = (isInstanced ? attribute('aPetalSeed', 'float') : u.uPetalSeed).toVar();
        vPetalSeed.assign(seed);

        const tipFactor = safePow(clamp(texUv.y, 0.0, 1.0), 1.9).toVar();
        const ux = texUv.x.mul(2.0).sub(1.0);
        const edgeCurl = sq(ux).mul(sin(texUv.y.mul(3.14159265)));
        const tierLift = select(u.uTierIndex.greaterThan(1.5), float(1.15), float(0.35));

        const wave = sin(u.uLocalTime.mul(2.6).add(texUv.y.mul(3.8)).add(seed.mul(19.0)))
          .mul(0.014)
          .mul(texUv.y)
          .mul(u.uFlutter);

        const pos = vec3(
          positionGeometry.x,
          positionGeometry.y
            .add(u.uTipCurlExtra.mul(0.42).mul(tipFactor).mul(tierLift))
            .add(u.uTipCurlExtra.mul(0.14).mul(edgeCurl)),
          positionGeometry.z.sub(u.uTipCurlExtra.mul(tipFactor))
        ).add(normalGeometry.mul(wave));

        let world;
        let wn;
        if (isInstanced) {
          const matrices = obj.instanceMatrix;
          const instMat = buffer(matrices.array, 'mat4', Math.max(matrices.count, 1)).element(instanceIndex);
          const instPos = instMat.mul(vec4(pos, 1.0));
          world = modelWorldMatrix.mul(instPos).toVar();
          const instNorm = instMat.mul(vec4(normalGeometry, 0.0)).xyz;
          wn = modelWorldMatrix.mul(vec4(instNorm, 0.0)).xyz;
        } else {
          world = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
          wn = modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz;
        }

        vNormalW.assign(safeNorm3(wn));
        vViewDir.assign(cameraPosition.sub(world.xyz));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        const uCoord = vUv.x.mul(2.0).sub(1.0);
        const absU = abs(uCoord).toVar();
        const v = vUv.y.toVar();

        // Physical arc-length metric space -> rich organic boiling solar lava cells (~6-8 across a broad petal)
        const cellP = vec2(vMetricPos.x.mul(3.45), vMetricPos.y.mul(3.15))
          .mul(u.uCellScale)
          .add(vec2(vPetalSeed.mul(11.3), vPetalSeed.mul(5.7)))
          .toVar();
        const flowT = u.uLocalTime.mul(0.30).toVar();

        // Evaluate all mipmapped texture lookups unconditionally BEFORE any Discard/If (WGSL uniform control flow)
        const liveN = u.uNoiseTex
          .sample(cellP.mul(0.075).add(vec2(vPetalSeed.mul(0.37), flowT.mul(-0.036))))
          .toVar();
        const cellNoisePre = liveN.r;
        const charFront = clamp(
          u.uChar.mul(1.48).sub(float(1.0).sub(v).mul(0.44)).add(cellNoisePre.sub(0.5).mul(0.20)),
          0.0,
          1.0
        );
        const charAmount = smoothstep(0.0, 1.0, charFront).toVar();

        // Sample pre-baked 2-stage warped exact-bisector Voronoi lava atlas (8x8 primary + 16x16 fine!)
        const liveWarp = liveN.rg.sub(0.5).mul(mix(0.28, 0.12, charAmount));
        const lavaUv = cellP.add(liveWarp).sub(vec2(0.0, flowT.mul(0.22))).mul(1.0 / 8.0);
        const lava = u.uLavaTex.sample(lavaUv).toVar();

        const flameFlow = u.uNoiseTex
          .sample(vMetricPos.mul(0.28).add(vec2(vPetalSeed, u.uLocalTime.mul(-0.16))))
          .r.toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));

        // Crisp bright yellow rim hugging only the outer almond edge so dark lava cells stay rich & fiery inside!
        const sideRim = smoothstep(0.85, 0.990, absU);
        const tipRim = smoothstep(0.89, 0.996, v);
        const rimLine = clamp(max(sideRim, tipRim.mul(0.88)), 0.0, 1.0).toVar();
        const crispOuterEdge = clamp(
          smoothstep(0.91, 0.996, absU).add(smoothstep(0.94, 1.0, v).mul(0.82)),
          0.0,
          1.0
        ).toVar();

        const v1x = lava.r.mul(0.50).toVar();
        const v1z = lava.g;
        const v2x = lava.b.mul(0.40).toVar();
        const boil = lava.a.toVar();
        const hotPatch = smoothstep(0.36, 0.86, boil).toVar();

        // Modulate cell border distance with organic noise: solid dark crimson lava islands framed by glowing yellow rivers!
        const organicEdge = max(
          0.0,
          v1x.add(boil.sub(0.5).mul(0.062).mul(float(1.0).sub(charAmount.mul(0.65))))
        ).toVar();
        const haloW = mix(0.115, 0.195, hotPatch);
        const coreW = mix(0.038, 0.080, hotPatch);
        const crackHalo = float(1.0).sub(smoothstep(0.018, haloW, organicEdge));
        const crackCore = float(1.0).sub(smoothstep(0.008, coreW, organicEdge)).toVar();
        const subVeins = float(1.0).sub(smoothstep(0.010, 0.056, v2x)).mul(float(0.10).add(hotPatch.mul(0.14)));

        const cellNoise = liveN.a.mul(0.42).add(boil.mul(0.58)).toVar();
        const pocketDepth = smoothstep(0.05, 0.26, organicEdge);
        const cellTemp = mix(0.05, 0.54, cellNoise)
          .mul(mix(1.0, 0.26, pocketDepth))
          .mul(float(0.62).add(v1z.mul(0.38)))
          .toVar();

        // Subtle warm heart right at the very base of the lotus cup (doesn't wash out lower lava cells!)
        const baseHeat = safePow(float(1.0).sub(v), 3.4).mul(0.30).toVar();
        const innerFaceBoost = select(frontFacing, float(0.88), float(1.06));

        const rawN = safeNorm3(vNormalW).toVar();
        const N = select(frontFacing, rawN, rawN.negate()).toVar();
        const V = safeNorm3(vViewDir);
        const ndv = clamp(dot(N, V), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 2.8).toVar();

        // Sculptural bowl shading + subtle darker depth just inside the rim so the yellow rim pops crisply!
        const cupShade = mix(0.80, 1.08, clamp(float(0.5).add(N.y.mul(0.5)), 0.0, 1.0));
        const rimContrastDip = float(1.0).sub(
          smoothstep(0.56, 0.82, absU)
            .mul(float(1.0).sub(smoothstep(0.82, 0.94, absU)))
            .mul(0.24)
        );

        const dissField = cellNoise.mul(0.65).add(float(1.0).sub(v).mul(0.35));
        Discard(u.uDissolve.greaterThan(0.001).and(dissField.lessThan(u.uDissolve)));

        // --- HIGH-CONTRAST FIERY LAVA PALETTE ---
        const coreHueK = vec3(u.uRetintCore.x, min(u.uRetintCore.y, 1.0), 1.0).toVar();
        const deepLava = u.uColorCrimson.mul(1.31).toVar();
        const darkMagma = u.uColorCrimson.mul(5.60).add(u.uColorGold.mul(0.07));
        const fireOrange = retint(vec3(1.10, 0.22, 0.003), u.uRetintOrange).toVar();
        const solarGold = mix(
          retint(vec3(1.42, 0.82, 0.038), u.uRetintGold),
          u.uColorCore.mul(retint(vec3(1.42, 0.92, 0.10), coreHueK)),
          0.45
        ).toVar();
        const hotYellow = u.uColorCore.mul(retint(vec3(1.68, 1.42, 0.40), coreHueK)).toVar();

        const colInt0 = mix(deepLava, darkMagma, smoothstep(0.06, 0.56, cellTemp));
        const colInterior = mix(
          colInt0,
          fireOrange.mul(0.80),
          smoothstep(0.54, 0.96, cellTemp.add(baseHeat.mul(0.36)))
        ).mul(innerFaceBoost.mul(cupShade).mul(rimContrastDip));

        // Fiery orange-to-yellow molten lava veins wrapping solid dark crimson lava cells
        const pCol0 = mix(colInterior, fireOrange.mul(1.02), clamp(crackHalo.mul(0.90).add(subVeins.mul(0.40)), 0.0, 1.0));
        const pCol1 = mix(pCol0, solarGold, clamp(crackCore.mul(0.90).add(baseHeat.mul(0.20)), 0.0, 1.0));
        const hotNodes = clamp(
          crackCore.mul(float(0.44).add(hotPatch.mul(0.52))).add(baseHeat.mul(crackCore).mul(0.42)),
          0.0,
          1.0
        );
        const pCol2 = mix(pCol1, hotYellow, smoothstep(0.46, 0.92, hotNodes));

        // Crisp luminous bright yellow rim framing every broad almond petal
        const rimCol = mix(solarGold, hotYellow, smoothstep(0.40, 0.95, crispOuterEdge));
        const plasmaCol = mix(pCol2, rimCol, rimLine.mul(0.78))
          .add(solarGold.mul(crispOuterEdge.mul(0.20).add(fres.mul(0.10))))
          .toVar();

        // Early blazing fire-bud warmth (f02..f05): rich fiery ORANGE-GOLD lotus flame cup
        If(u.uBudGlow.greaterThan(0.001), () => {
          const budCore = safePow(float(1.0).sub(v), 1.45).mul(0.70).add(0.30).toVar();
          const budTint = mix(
            retint(vec3(0.76, 0.11, 0.002), u.uRetintOrange),
            retint(vec3(1.30, 0.58, 0.025), u.uRetintGold),
            clamp(flameFlow.mul(0.55).add(budCore.mul(0.48)), 0.0, 1.0)
          );
          plasmaCol.assign(mix(plasmaCol, budTint, u.uBudGlow.mul(0.74)));
          plasmaCol.addAssign(
            mix(fireOrange, solarGold, budCore.mul(0.7)).mul(u.uBudGlow).mul(float(0.06).add(budCore.mul(0.10)))
          );
        });

        // Controlled flare response on petals
        plasmaCol.addAssign(
          mix(fireOrange, solarGold, 0.58)
            .mul(u.uFlash)
            .mul(float(0.02).add(crackCore.mul(0.08)).add(rimLine.mul(0.12)))
        );

        const finalCol = plasmaCol.toVar();

        // --- Blackened cinder state (f24..f29): charred black plates with glowing RED-ORANGE cracks ---
        If(charAmount.greaterThan(0.001), () => {
          const cinderCrack = float(1.0)
            .sub(smoothstep(0.008, 0.086, v1x))
            .mul(float(0.72).add(boil.mul(0.36)));
          const cinderSub = float(1.0).sub(smoothstep(0.006, 0.046, v2x)).mul(0.28);
          const magmaVeins = clamp(cinderCrack.add(cinderSub), 0.0, 1.15).toVar();
          const tipCool = mix(1.0, 0.28, smoothstep(0.24, 0.95, v).mul(smoothstep(0.42, 1.0, u.uChar)));
          const veinHeat = clamp(
            float(1.0).sub(max(0.0, u.uChar.sub(0.85)).mul(1.35)).mul(tipCool),
            0.16,
            1.0
          ).toVar();

          const ashSurface = u.uColorAsh
            .mul(float(0.35).add(cellNoise.mul(0.40)))
            .add(deepLava.mul(float(1.0).sub(charAmount).mul(0.16).add(fres.mul(0.04))));
          const redGlow = u.uColorCrimson
            .mul(12.2)
            .add(retint(vec3(0.22, 0.068, 0.003), u.uRetintCrimson))
            .toVar();
          const emberOrng = retint(vec3(1.42, 0.34, 0.010), u.uRetintOrange);
          const emberGold = mix(
            retint(vec3(1.62, 0.76, 0.048), u.uRetintGold),
            u.uColorCore.mul(retint(vec3(1.62, 0.86, 0.125), coreHueK)),
            0.45
          );
          const mCol0 = mix(redGlow, emberOrng, smoothstep(0.28, 0.78, magmaVeins));
          const magmaCol = mix(
            mCol0,
            emberGold,
            smoothstep(0.76, 1.12, magmaVeins).mul(float(1.0).sub(v.mul(0.62)))
          );
          const cinderCol = mix(ashSurface, magmaCol.mul(veinHeat), clamp(magmaVeins, 0.0, 1.0)).add(
            redGlow.mul(rimLine).mul(0.40).mul(veinHeat)
          );

          finalCol.assign(mix(plasmaCol, cinderCol, charAmount));
        });

        const alpha = u.uOpacity.mul(smoothstep(0.0, 0.04, float(1.0).sub(u.uDissolve)));
        finalCol.mulAssign(u.uIntensity.mul(u.uGlobalGlow).mul(mix(0.78, 1.0, u.uShaderIntensity)));

        return vec4(finalCol, clamp(alpha, 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Rising Mini Sun Sphere (Crisp Granulated Disk + Luminous Chromosphere)  */
/* ========================================================================== */

export function createSunMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarSun',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.01,
      uIntensity: 1.02,
      uBoil: 1.0,
      uFlare: 0,
      uEmberCool: 0,
      uColorCore: new Color('#fff2a6'),
      uColorCrimson: new Color('#520600'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uRetintCrimson: new Vector3(0, 1, 1),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vLocalDir = varyingProperty('vec3', 'vLocalDir');

      const positionNode = Fn(() => {
        const localDir = safeNorm3(positionGeometry).toVar();
        vLocalDir.assign(localDir);

        const disp = sin(localDir.x.mul(11.0).add(u.uLocalTime.mul(2.4)))
          .mul(cos(localDir.y.mul(10.0).sub(u.uLocalTime.mul(2.1))))
          .mul(sin(localDir.z.mul(11.0).add(u.uLocalTime.mul(1.7))))
          .mul(0.012)
          .mul(u.uBoil);
        const pos = positionGeometry.add(normalGeometry.mul(disp)).toVar();

        const world = modelWorldMatrix.mul(vec4(pos, 1.0));
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(cameraPosition.sub(world.xyz));
        return pos;
      })();

      const outputNode = Fn(() => {
        // Slowly rotating 3D solar coordinates (computed before Discard so triplanar samples stay in uniform control flow)
        const ang = u.uLocalTime.mul(0.25);
        const cs = cos(ang);
        const sn = sin(ang);
        const p = vec3(
          cs.mul(vLocalDir.x).sub(sn.mul(vLocalDir.z)),
          vLocalDir.y,
          sn.mul(vLocalDir.x).add(cs.mul(vLocalDir.z))
        ).toVar();

        // Seamless triplanar granulation + ridged active filaments from baked noise atlas
        const aw0 = abs(p);
        const aw3 = aw0.mul(aw0).mul(aw0);
        const aw = aw3.div(aw3.x.add(aw3.y).add(aw3.z).add(1e-5)).toVar();

        const tXY = u.uNoiseTex.sample(p.xy.mul(0.46).add(vec2(0.0, u.uLocalTime.mul(-0.045))));
        const tZY = u.uNoiseTex.sample(p.zy.mul(0.46).add(vec2(0.31, u.uLocalTime.mul(-0.040))));
        const tXZ = u.uNoiseTex.sample(p.xz.mul(0.46).add(vec2(0.17, u.uLocalTime.mul(0.035))));
        const tri = tXY.mul(aw.z).add(tZY.mul(aw.x)).add(tXZ.mul(aw.y)).toVar();

        const warp = tri.rg.sub(0.5).mul(0.26);
        const det = u.uNoiseTex
          .sample(
            p.xy
              .add(p.z.mul(0.37))
              .mul(0.88)
              .add(warp)
              .add(vec2(u.uLocalTime.mul(0.03), u.uLocalTime.mul(-0.04)))
          )
          .toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(dot(N, V), 0.0, 1.0).toVar();

        const granCoarse = clamp(tri.r.mul(0.55).add(det.g.mul(0.45)), 0.0, 1.0).toVar();
        const granFine = det.a;
        const gran = mix(granCoarse, granFine, 0.40).toVar();

        const flareFil = det.b.mul(0.65).add(tri.b.mul(0.35));
        const activeZones = smoothstep(0.56, 0.90, flareFil)
          .mul(float(0.50).add(granCoarse.mul(0.50)))
          .toVar();
        const sunSpots = smoothstep(0.68, 0.90, tri.a.mul(0.45).add(det.a.mul(0.55))).toVar();

        // Crisp granulation contrast + radiant golden-white chromosphere rim
        const coreHueK = vec3(u.uRetintCore.x, min(u.uRetintCore.y, 1.0), 1.0).toVar();
        const deepAmber = u.uColorCrimson
          .mul(2.50)
          .add(retint(vec3(0.03, 0.0215, 0.001), u.uRetintCrimson))
          .toVar();
        const richOrange = retint(vec3(0.84, 0.21, 0.005), u.uRetintOrange).toVar();
        const solarGold = mix(
          retint(vec3(1.24, 0.62, 0.028), u.uRetintGold),
          u.uColorCore.mul(retint(vec3(1.24, 0.70, 0.074), coreHueK)),
          0.35
        ).toVar();
        const hotSpeck = u.uColorCore.mul(retint(vec3(1.68, 1.40, 0.63), coreHueK)).toVar();
        const limbRing = u.uColorCore.mul(retint(vec3(1.92, 1.67, 1.10), coreHueK)).toVar();

        // Subtle limb darkening across disk interior, then crisp luminous chromosphere rim
        const limbDark = mix(0.56, 1.06, safePow(ndv, 0.50));
        const disk0 = mix(deepAmber, richOrange, smoothstep(0.20, 0.56, gran));
        const disk1 = mix(disk0, solarGold, smoothstep(0.54, 0.85, gran));
        const disk = disk1.add(hotSpeck.mul(activeZones.mul(0.56).add(sunSpots.mul(0.52)))).mul(limbDark);

        // Crisp incandescent golden-white chromosphere ring framing the granulated sphere (f09..f29)
        const ringOuter = float(1.0).sub(smoothstep(0.24, 0.56, ndv)).toVar();
        const ringCore = float(1.0).sub(smoothstep(0.14, 0.42, ndv));
        const rimCol = mix(solarGold.mul(1.18), limbRing, ringCore);

        const col0 = mix(disk, rimCol, clamp(ringOuter.mul(0.96), 0.0, 1.0));

        // At flare peak (f19): brighten rim & hot spots gently while keeping the granulated sun sphere readable
        const col1 = col0.add(
          mix(solarGold, limbRing, 0.58)
            .mul(u.uFlare)
            .mul(float(0.08).add(ringOuter.mul(0.28)).add(activeZones.mul(0.24)))
        );

        // Late tiny ember orb/ring (f26..f29): rich orange-amber glowing disk with crisp bright ring
        const emberDisk0 = mix(deepAmber.mul(0.78), richOrange.mul(0.98), gran)
          .mul(0.88)
          .add(hotSpeck.mul(sunSpots).mul(0.45));
        const emberRing = float(1.0).sub(smoothstep(0.26, 0.66, ndv));
        const emberDisk = mix(emberDisk0, limbRing.mul(1.12), emberRing);
        const col = mix(col1, emberDisk, u.uEmberCool.mul(0.86)).mul(u.uIntensity).mul(u.uGlobalGlow);

        return vec4(col, clamp(u.uOpacity, 0.0, 1.0));
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Sun Soft Corona + Large Fiery Spiky Flare Rays + Thin Rose Streak       */
/* ========================================================================== */

export function createCoronaMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarCorona',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.01,
      uIntensity: 0.90,
      uFlare: 0.2,
      uSunRadiusNorm: 0.25,
      uColorPink: new Color('#ff1878'),
      uColorCore: new Color('#fff2a6'),
      uColorCrimson: new Color('#520600'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uRetintCrimson: new Vector3(0, 1, 1),
      uRetintProm: new Vector3(0, 1, 1),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const c = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(c).toVar();
        const rLimb = max(0.02, u.uSunRadiusNorm).toVar();
        const ang = safeAtan2(c.y, c.x).toVar();
        const dir = vec2(cos(ang), sin(ang)).toVar();
        const dOut = max(0.0, r.sub(rLimb.mul(0.97)))
          .div(max(0.05, float(1.0).sub(rLimb.mul(0.97))))
          .toVar();

        // Sample both mipmapped noise lookups unconditionally BEFORE any Discard/If (WGSL uniform control flow)
        const nTuft = u.uNoiseTex
          .sample(dir.mul(0.42).add(vec2(r.mul(0.25), u.uLocalTime.mul(-0.12))))
          .toVar();
        const nFlame = u.uNoiseTex
          .sample(dir.mul(0.34).add(vec2(dOut.mul(0.22), u.uLocalTime.mul(-0.18))))
          .toVar();

        Discard(u.uOpacity.lessThanEqual(0.002).or(r.greaterThan(1.0)));

        // Strictly outside the sun disk so the granulated sphere stays razor crisp!
        const outsideSun = smoothstep(rLimb.mul(0.94), rLimb.mul(1.03), r).toVar();
        Discard(outsideSun.lessThan(0.002));

        const flareAmt = clamp(u.uFlare, 0.0, 1.25).toVar();

        // Saturated fiery orange-flame palette
        const coreHueK = vec3(u.uRetintCore.x, min(u.uRetintCore.y, 1.0), 1.0);
        const crimson = u.uColorCrimson.mul(9.5).add(retint(vec3(0.12, 0.093, 0.003), u.uRetintCrimson));
        const deepOrng = retint(vec3(1.24, 0.34, 0.008), u.uRetintOrange).toVar();
        const goldCol = retint(vec3(1.46, 0.80, 0.045), u.uRetintGold).toVar();
        const hotCore = u.uColorCore.mul(retint(vec3(1.66, 1.33, 0.47), coreHueK));

        // 1. Tight razor-hugging chromosphere rim right outside the sun sphere
        const tightRim = exp(sq(dOut).mul(-125.0))
          .mul(0.52)
          .add(exp(dOut.mul(-28.0)).mul(0.08))
          .toVar();

        // 2. Crisp short spiky golden-orange coronal flame tufts hugging sun rim
        const tuftCurl = nTuft.r.mul(2.0).sub(1.0).mul(0.12);
        const tuftAng = ang.add(tuftCurl).toVar();
        const tuftWaveA = safePow(float(1.0).sub(abs(sin(tuftAng.mul(12.0).add(0.4)))), 5.2).toVar();
        const tuftWaveB = safePow(
          float(1.0).sub(abs(sin(tuftAng.mul(20.0).sub(u.uLocalTime.mul(0.5)).add(1.9)))),
          6.8
        );
        const tuftNoise = nTuft.a;
        const tuftLen = mix(0.30, 0.16, clamp(flareAmt, 0.0, 1.0)).mul(
          float(0.45).add(tuftNoise.mul(0.55)).add(tuftWaveA.mul(0.38))
        );
        const tufts = float(1.0)
          .sub(smoothstep(0.0, max(tuftLen, 1e-4), dOut))
          .mul(smoothstep(0.14, 0.85, tuftWaveA.mul(0.95).add(tuftWaveB.mul(0.60))))
          .mul(outsideSun)
          .toVar();

        const spikyFlames = float(0.0).toVar();
        const horizStreak = float(0.0).toVar();

        // 3. TIGHT SHARP RING OF BOLD SPIKY ORANGE FLAME TONGUES at flare peak (f18..f19)
        If(flareAmt.greaterThan(0.004), () => {
          const flameCurl = nFlame.r.mul(2.0).sub(1.0).mul(0.12);
          const aF = ang.add(flameCurl).toVar();

          const taperA = mix(3.4, 11.5, clamp(dOut.mul(1.15), 0.0, 1.0));
          const taperB = mix(5.0, 14.5, clamp(dOut.mul(1.25), 0.0, 1.0));
          const warpA = nFlame.g.mul(2.0).sub(1.0).mul(0.52);
          const warpB = nTuft.g.mul(2.0).sub(1.0).mul(0.62);

          const tongueA = safePow(float(1.0).sub(abs(sin(aF.mul(7.0).add(0.35).add(warpA)))), taperA);
          const tongueB = safePow(float(1.0).sub(abs(sin(aF.mul(11.0).sub(0.85).add(warpB)))), taperB);

          const lenVar = float(0.52).add(nFlame.a.mul(0.48));
          const skyBias = mix(0.62, 1.04, smoothstep(-0.75, 0.25, dir.y));

          const reachA = clamp(float(0.54).add(lenVar.mul(0.42)).mul(skyBias), 0.26, 0.96).toVar();
          const reachB = clamp(float(0.40).add(lenVar.mul(0.34)).mul(skyBias), 0.20, 0.76).toVar();

          const flameA = float(1.0).sub(smoothstep(reachA.mul(0.10), reachA, dOut)).mul(tongueA).toVar();
          const flameB = float(1.0).sub(smoothstep(reachB.mul(0.08), reachB, dOut)).mul(tongueB).toVar();

          const rawTongues = clamp(
            max(flameA.mul(1.18), flameB.mul(0.98)).add(flameA.mul(flameB).mul(0.40)),
            0.0,
            1.30
          );
          spikyFlames.assign(smoothstep(0.11, 0.78, rawTongues).mul(flareAmt).mul(outsideSun));

          // 4. Crisp narrow horizontal pink-orange anamorphic flare streak slicing across the sun at f18..f19
          horizStreak.assign(
            exp(abs(c.y).mul(-90.0))
              .mul(exp(abs(c.x).mul(-1.9)))
              .mul(flareAmt)
              .mul(outsideSun)
              .mul(0.84)
          );
        });

        const quadFade = float(1.0).sub(smoothstep(0.88, 1.0, r));

        const col = vec3(0.0).toVar();
        col.addAssign(
          mix(deepOrng, goldCol, 0.55)
            .mul(tightRim)
            .mul(outsideSun)
            .mul(float(0.72).add(flareAmt.mul(0.18)))
        );
        col.addAssign(
          mix(deepOrng, goldCol, smoothstep(0.28, 0.92, float(1.0).sub(dOut.mul(3.4))))
            .mul(tufts)
            .mul(0.88)
        );

        If(spikyFlames.greaterThan(0.001), () => {
          const invD = float(1.0).sub(dOut).toVar();
          const fCol0 = mix(crimson, deepOrng, smoothstep(0.04, 0.44, invD));
          const fCol1 = mix(fCol0, goldCol, smoothstep(0.46, 0.82, invD));
          const flameCol = mix(fCol1, hotCore, smoothstep(0.80, 0.98, invD).mul(spikyFlames));
          col.addAssign(flameCol.mul(spikyFlames).mul(1.15));
        });

        If(horizStreak.greaterThan(0.001), () => {
          col.addAssign(
            mix(
              u.uColorPink.mul(1.14),
              retint(vec3(1.44, 1.00, 1.16), u.uRetintProm),
              exp(abs(c.y).mul(-165.0))
            ).mul(horizStreak)
          );
        });

        // Keep fiery orange bold & saturated without turning into a white bloom blob
        col.assign(
          min(col, retint(vec3(1.52, 0.94, 0.20), vec3(u.uRetintOrange.x, min(u.uRetintOrange.y, 1.0), 1.0)))
        );

        const alpha = clamp(
          tightRim
            .mul(outsideSun)
            .add(tufts.mul(0.86))
            .add(spikyFlames)
            .add(horizStreak)
            .mul(quadFade)
            .mul(u.uOpacity),
          0.0,
          1.0
        ).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Coronal Mass Ejection Plasma Crown / Jagged Ring (f18..f22)             */
/* ========================================================================== */

export function createFlareShellMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarFlareShell',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uProgress: 0.3,
      uOpacity: 0.01,
      uIntensity: 0.92,
      uSunRadiusNorm: 0.32,
      uColorCore: new Color('#fff2a6'),
      uColorCrimson: new Color('#520600'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uRetintCrimson: new Vector3(0, 1, 1),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const c = vUv.sub(0.5).mul(2.0);
        const p = vec2(c.x, c.y.mul(0.94).sub(0.04)).toVar();
        const r = length(p).toVar();
        const ang = safeAtan2(p.y, p.x).toVar();
        const dir = vec2(cos(ang), sin(ang)).toVar();

        // Sample all 3 mipmapped noise lookups unconditionally BEFORE any Discard (WGSL uniform control flow)
        const nRing = u.uNoiseTex
          .sample(dir.mul(0.44).add(vec2(u.uProgress.mul(0.18), u.uLocalTime.mul(0.12))))
          .toVar();
        const nSpoke = u.uNoiseTex
          .sample(dir.mul(0.72).add(vec2(r.mul(0.14), u.uLocalTime.mul(0.14))))
          .toVar();
        const nBreak = u.uNoiseTex
          .sample(p.mul(0.46).add(vec2(0.31, u.uLocalTime.mul(-0.09))))
          .toVar();

        Discard(u.uOpacity.lessThanEqual(0.002).or(r.greaterThan(1.0)));

        // Clean transparent window matching the exact sun disk radius so granulation always shines crisply!
        const rLimb = max(0.14, u.uSunRadiusNorm).toVar();
        const clearCenter = smoothstep(rLimb.mul(1.02), rLimb.mul(1.24), r).toVar();
        Discard(clearCenter.lessThan(0.004));

        // Tight blazing ring of solar flames around the sun (f18..f20) -> ragged crimson shreds (f21..f22)
        const ringR = mix(rLimb.mul(1.32), 0.78, safePow(u.uProgress, 0.68));
        const wobble = nRing.r.mul(2.0).sub(1.0).mul(0.10);
        const fineJagged = nRing.b.mul(0.095);
        const targetR = ringR.add(wobble).add(fineJagged.mul(float(0.55).add(u.uProgress.mul(0.45)))).toVar();

        // Bold blazing flame crest + sharp spiky outward flame tongues licking off the crest!
        const thickness = mix(0.068, 0.036, u.uProgress);
        const dRing = r.sub(targetR).div(max(thickness, 1e-4));
        const ringMask = exp(sq(dRing).negate()).toVar();

        const tongueCurl = nSpoke.g.mul(2.0).sub(1.0).mul(0.13);
        const tongueRidge = safePow(
          float(1.0).sub(abs(sin(ang.add(tongueCurl).mul(9.0).add(0.7)))),
          mix(3.2, 8.8, clamp(r.sub(targetR).mul(4.5), 0.0, 1.0))
        );
        const outerTongues = smoothstep(targetR.sub(0.03), targetR.add(0.02), r)
          .mul(exp(safePow(max(1e-5, r.sub(targetR)).div(mix(0.18, 0.11, u.uProgress)), 1.5).negate()))
          .mul(smoothstep(0.12, 0.80, tongueRidge))
          .mul(float(1.0).sub(u.uProgress.mul(0.52)))
          .toVar();

        // Bold separated fiery radial plasma ribs bridging sun rim to flame crest
        const spokeField = nSpoke.b.mul(0.72).add(nRing.b.mul(0.28));
        const spokeLo = rLimb.mul(1.04);
        const spokeHi = max(spokeLo.add(1e-4), targetR.add(0.04));
        const spokes = smoothstep(0.50, 0.88, spokeField)
          .mul(float(1.0).sub(smoothstep(spokeLo, spokeHi, r)))
          .mul(clearCenter)
          .toVar();

        // Organic breakup into jagged glowing crimson-orange shreds at f21..f22
        const breakupNoise = nBreak.r;
        const erosion = smoothstep(u.uProgress.mul(0.80).sub(0.20), u.uProgress.mul(0.80).add(0.16), breakupNoise);

        const upperBias = smoothstep(-0.78, 0.10, p.y);
        const energy = clamp(
          ringMask
            .mul(1.05)
            .add(outerTongues.mul(1.08))
            .add(spokes.mul(0.78))
            .mul(erosion)
            .mul(upperBias)
            .mul(clearCenter),
          0.0,
          1.25
        );

        const coreHueK = vec3(u.uRetintCore.x, min(u.uRetintCore.y, 1.0), 1.0);
        const crimson = u.uColorCrimson.mul(10.0).add(retint(vec3(0.12, 0.062, 0.002), u.uRetintCrimson)).toVar();
        const orange = retint(vec3(1.30, 0.32, 0.006), u.uRetintOrange).toVar();
        const gold = retint(vec3(1.50, 0.78, 0.040), u.uRetintGold);
        const hotCore = u.uColorCore.mul(retint(vec3(1.68, 1.28, 0.42), coreHueK));

        const hotBand = clamp(ringMask.mul(0.96).add(spokes.mul(0.42)), 0.0, 1.0).toVar();
        const hc0 = mix(crimson, orange, smoothstep(0.06, 0.45, hotBand.add(outerTongues.mul(0.55))));
        const hc1 = mix(hc0, gold, smoothstep(0.42, 0.82, hotBand));
        const hotCol = mix(hc1, hotCore, smoothstep(0.76, 1.0, ringMask).mul(float(1.0).sub(u.uProgress.mul(0.82))));
        const coolCol = mix(crimson, orange, smoothstep(0.20, 0.82, ringMask.add(outerTongues.mul(0.4))));
        const col = min(
          mix(hotCol, coolCol, smoothstep(0.26, 0.68, u.uProgress)),
          retint(vec3(1.50, 0.94, 0.18), vec3(u.uRetintOrange.x, min(u.uRetintOrange.y, 1.0), 1.0))
        );

        const quadFade = float(1.0).sub(smoothstep(0.86, 1.0, r));
        const alpha = clamp(energy.mul(quadFade).mul(u.uOpacity).mul(0.94), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 6. Prominence Loops (Thick Vivid Magenta-Pink Arcs & Red Flame Wisps!)     */
/* ========================================================================== */

export function createProminenceMaterial({
  colorCore = '#ffd4ea',
  colorEdge = '#ff0f74',
  colorOuter = '#9e0246',
  seed = 0,
  wobble = 0.04,
  flowSpeed = 2.6,
  strandCount = 2.5,
  coreWeight = 1.0
} = {}) {
  return createUniformNodeMaterial(
    {
      name: 'SolarProminence',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.01,
      uIntensity: 1.0,
      uReveal: 1.0,
      uSeed: seed,
      uWobble: wobble,
      uFlowSpeed: flowSpeed,
      uStrandCount: strandCount,
      uCoreWeight: coreWeight,
      uColorCore: new Color(colorCore),
      uColorEdge: new Color(colorEdge),
      uColorOuter: new Color(colorOuter),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');

      const positionNode = Fn(() => {
        const texUv = uv();
        vUv.assign(texUv);

        const span = sin(texUv.x.mul(3.14159265));
        const p = texUv.x.mul(9.5).sub(u.uLocalTime.mul(3.2)).add(u.uSeed.mul(7.0)).toVar();
        const n1 = sin(p).mul(0.62).add(sin(p.mul(1.9).add(1.4)).mul(0.38)).toVar();
        const n2 = cos(p.mul(1.15).add(2.7)).mul(0.62).add(sin(p.mul(2.1).sub(0.8)).mul(0.38));

        const pos = positionGeometry.add(vec3(n1, n2.mul(0.65), n1.mul(0.45)).mul(u.uWobble).mul(span)).toVar();
        const world = modelWorldMatrix.mul(vec4(pos, 1.0));
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(cameraPosition.sub(world.xyz));
        return pos;
      })();

      const outputNode = Fn(() => {
        // Sample uNoiseTex unconditionally BEFORE any Discard (WGSL uniform control flow)
        const flowU = vUv.x.mul(4.2).sub(u.uLocalTime.mul(u.uFlowSpeed));
        const nFlow = u.uNoiseTex
          .sample(vec2(flowU.mul(0.18).add(u.uSeed.mul(0.37)), vUv.y.mul(0.42).add(u.uLocalTime.mul(0.06))))
          .r.toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));

        const revealMask = float(1.0).sub(smoothstep(u.uReveal.sub(0.14), u.uReveal, vUv.x)).toVar();
        Discard(revealMask.lessThanEqual(0.002));

        const ndv = clamp(abs(dot(safeNorm3(vNormalW), safeNorm3(vViewDir))), 0.0001, 1.0).toVar();
        const thinCore = safePow(ndv, 5.5).mul(u.uCoreWeight);
        const tubeBody = safePow(ndv, 1.45);
        const tubeHalo = safePow(ndv, 0.72);

        const strandWave = float(0.5)
          .add(sin(vUv.y.mul(6.2831).mul(u.uStrandCount).add(nFlow.mul(3.0))).mul(0.5))
          .toVar();
        const filaments = mix(0.72, 1.14, strandWave.mul(0.55).add(nFlow.mul(0.45)));

        const endFade = smoothstep(0.0, 0.09, vUv.x).mul(float(1.0).sub(smoothstep(0.88, 1.0, vUv.x)));

        const c0 = mix(u.uColorOuter.mul(1.15), u.uColorEdge.mul(1.45), tubeBody);
        const col = mix(c0, u.uColorCore.mul(1.55), thinCore.mul(float(0.58).add(strandWave.mul(0.42)))).mul(
          filaments
        );

        const alpha = clamp(tubeHalo.mul(endFade).mul(revealMask).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ---- Dedicated Twisted Red Flame Wisp Material for Upper f25..f29 Plumes ---- */
export function createFlamePlumeMaterial(seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'SolarFlamePlume',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.01,
      uIntensity: 1.0,
      uSeed: seed,
      uColorCrimson: new Color('#520600'),
      uRetintCrimson: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        // Rising sinuous flame turbulence twisting up the wisp (sample unconditionally before Discard)
        const p = vec2(
          vUv.x.mul(0.56).sub(u.uLocalTime.mul(0.18)),
          vUv.y.mul(0.36).add(sin(vUv.x.mul(6.0).sub(u.uLocalTime.mul(1.8))).mul(0.05))
        ).toVar();
        const t1 = u.uNoiseTex.sample(p.add(vec2(u.uSeed.mul(0.37), u.uLocalTime.mul(0.05))));
        const n1 = t1.r.toVar();
        const n2 = u.uNoiseTex
          .sample(p.mul(1.8).add(vec2(0.0, n1.mul(0.18).sub(u.uLocalTime.mul(0.08)))))
          .b.toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));

        // vUv.x = 0..1 along wisp length, vUv.y = 0..1 across ribbon width
        const across = abs(vUv.y.mul(2.0).sub(1.0)).toVar();
        const endFade = smoothstep(0.0, 0.12, vUv.x).mul(float(1.0).sub(smoothstep(0.80, 1.0, vUv.x)));

        const widthEdge = float(1.0)
          .sub(smoothstep(0.12, 0.94, across.add(float(0.52).sub(n1).mul(0.48))))
          .toVar();
        const rimFlame = smoothstep(0.22, 0.78, across).mul(widthEdge).mul(1.25).toVar();
        const innerVein = smoothstep(0.46, 0.88, n2).mul(widthEdge).toVar();
        const body = widthEdge.mul(smoothstep(0.20, 0.76, n1)).toVar();

        const deepCrimson = u.uColorCrimson.mul(8.2).add(retint(vec3(0.03, 0.010, 0.003), u.uRetintCrimson));
        const vividRed = retint(vec3(1.24, 0.14, 0.006), u.uRetintOrange);
        const fireOrange = retint(vec3(1.52, 0.46, 0.020), u.uRetintOrange);

        const col = deepCrimson
          .mul(body)
          .mul(0.95)
          .add(vividRed.mul(rimFlame.mul(0.90).add(innerVein.mul(0.82))))
          .add(fireOrange.mul(safePow(innerVein, 2.2)).mul(0.72));
        const alpha = clamp(
          body.mul(0.68).add(rimFlame.mul(0.82)).add(innerVein.mul(0.68)).mul(endFade).mul(u.uOpacity),
          0.0,
          1.0
        ).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7. Floor Plasma Ring Shockwave + Crisp High-Contrast Radial Streaks        */
/* ========================================================================== */

export function createShockwaveMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarShockwave',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uRadiusNorm: 0.4,
      uDiscScale: 1.0,
      uOpacity: 0.01,
      uIntensity: 0.88,
      uColorCore: new Color('#fff2a6'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vDiscPos = varyingProperty('vec2', 'vDiscPos');

      const positionNode = Fn(() => {
        // Tightly shrink the floor circle to active shockwave radius while preserving exact normalized disc coords!
        vDiscPos.assign(uv().sub(0.5).mul(2.0).mul(u.uDiscScale));
        return vec3(positionGeometry.x.mul(u.uDiscScale), positionGeometry.y, positionGeometry.z.mul(u.uDiscScale));
      })();

      const outputNode = Fn(() => {
        const c = vDiscPos;
        const r = length(c).toVar();
        const ang = safeAtan2(c.y, c.x).toVar();
        const dir = vec2(cos(ang), sin(ang)).toVar();

        // Sample both mipmapped noise lookups unconditionally BEFORE any Discard (WGSL uniform control flow)
        const n1 = u.uNoiseTex
          .sample(dir.mul(0.34).add(vec2(r.mul(0.22), u.uLocalTime.mul(-0.08))))
          .toVar();
        const n2 = u.uNoiseTex
          .sample(dir.mul(0.58).add(c.mul(0.18)).add(vec2(0.41, u.uLocalTime.mul(-0.10))))
          .toVar();

        Discard(u.uOpacity.lessThanEqual(0.002).or(r.greaterThan(1.0)));

        const edgeWarp = n1.a.mul(2.0).sub(1.0).mul(0.014);
        const frontR = u.uRadiusNorm.add(edgeWarp).toVar();

        // 1. Bold, clearly separated radial solar plasma blast streaks with WIDE DARK FLOOR GAPS!
        const waveWarp = n1.r.mul(2.0).sub(1.0).mul(0.18).toVar();
        const waveWarp2 = n2.g.mul(2.0).sub(1.0).mul(0.08);
        const aWarped = ang.add(waveWarp).add(waveWarp2);

        const s1Raw = float(1.0).sub(abs(sin(aWarped.mul(9.0).add(r.mul(1.15)))));
        const streakMod = float(0.60).add(n1.g.mul(0.40)).toVar();
        const streak1 = safePow(s1Raw, 3.8).mul(streakMod);

        const s2Raw = float(1.0).sub(abs(sin(ang.sub(waveWarp.mul(0.75)).mul(7.0).sub(r.mul(1.6)).add(1.15))));
        const branchMask = smoothstep(0.48, 0.82, n2.a);
        const streak2 = safePow(s2Raw, 7.2).mul(branchMask).mul(0.68);

        const rawStreaks = clamp(streak1.add(streak2), 0.0, 1.22).toVar();
        const streaks = smoothstep(0.15, 0.86, rawStreaks).toVar();
        const streakCore = smoothstep(0.52, 0.96, rawStreaks);

        // 2. Bright leading plasma ring right at frontR
        const ringFadeLate = float(1.0).sub(smoothstep(0.60, 0.88, u.uRadiusNorm).mul(0.58)).toVar();
        const ringWidth = mix(0.025, 0.034, u.uRadiusNorm).toVar();
        const dRB = r.sub(frontR).div(max(ringWidth, 1e-4));
        const dSL = r.sub(frontR).div(max(ringWidth.mul(0.36), 1e-4));
        const ringBand = exp(sq(dRB).negate())
          .mul(float(0.72).add(streakMod.mul(0.34)).add(streaks.mul(0.34)))
          .mul(ringFadeLate);
        const sharpLip = exp(sq(dSL).negate())
          .mul(float(0.82).add(streaks.mul(0.32)))
          .mul(ringFadeLate)
          .toVar();

        // Behind-front wake mask
        const behindFront = float(1.0).sub(smoothstep(frontR.sub(0.024), frontR.add(0.018), r));
        const innerStart = smoothstep(0.03, 0.08, r);
        const lateHollow = smoothstep(max(0.08, frontR.sub(0.46)), max(0.22, frontR.sub(0.14)), r);
        const wakeMask = behindFront.mul(mix(innerStart, lateHollow, smoothstep(0.44, 0.78, u.uRadiusNorm))).toVar();

        // Bold feathery streak tips shooting just outside the ring edge
        const dOutR = max(0.0, r.sub(frontR)).div(mix(0.068, 0.115, u.uRadiusNorm));
        const outerReach = exp(sq(dOutR).negate())
          .mul(smoothstep(frontR.sub(0.014), frontR.add(0.014), r))
          .toVar();
        const outerStreaks = outerReach.mul(streaks).mul(1.02);

        const discFade = float(1.0).sub(smoothstep(0.86, 1.0, r));
        const wakeStreaks = streaks.mul(wakeMask).mul(float(1.0).sub(u.uRadiusNorm.mul(0.10)));

        const ringEnergy = clamp(ringBand.mul(0.88).add(sharpLip.mul(0.52)), 0.0, 1.12);
        const streakEnergy = clamp(wakeStreaks.mul(0.98).add(outerStreaks), 0.0, 1.08);
        const energy = max(ringEnergy, streakEnergy).toVar();

        const alpha = clamp(energy.mul(discFade).mul(u.uOpacity).mul(0.86), 0.0, 0.88).toVar();
        Discard(alpha.lessThan(0.008));

        const coreHueK = vec3(u.uRetintCore.x, min(u.uRetintCore.y, 1.0), 1.0);
        const deepOrng = retint(vec3(0.80, 0.26, 0.010), u.uRetintOrange);
        const warmGold = retint(vec3(1.06, 0.58, 0.038), u.uRetintGold);
        const hotCore = u.uColorCore.mul(retint(vec3(1.26, 0.99, 0.42), coreHueK));

        const c0 = mix(deepOrng, warmGold, smoothstep(0.16, 0.70, energy));
        const spine = clamp(max(streakCore.mul(wakeMask.add(outerReach)), sharpLip), 0.0, 1.0);
        const c1 = mix(c0, hotCore, smoothstep(0.30, 0.90, spine).mul(0.80));
        const col = min(
          c1,
          retint(vec3(1.18, 0.78, 0.14), vec3(u.uRetintGold.x, min(u.uRetintGold.y, 1.0), 1.0))
        );

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Radial Scorch Decal (Normal) + Glowing Molten Floor Cracks (Additive)   */
/* ========================================================================== */

export function createScorchFloorMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarScorchFloor',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.01,
      uRadiusGrow: 0.5,
      uColorChar: new Color('#040203'),
      uColorEmber: new Color('#361004'),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const c = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(c).toVar();
        const ang = safeAtan2(c.y, c.x);
        const dir = vec2(cos(ang), sin(ang));

        // Sample unconditionally BEFORE any Discard (WGSL uniform control flow)
        const streaks = u.uNoiseTex.sample(dir.mul(0.75).add(c.mul(0.18)).add(vec2(0.13, 0.27))).b.toVar();
        const rough = u.uNoiseTex.sample(c.mul(0.45).add(vec2(0.51, 0.19))).r.toVar();

        Discard(u.uOpacity.lessThanEqual(0.002).or(r.greaterThan(1.0)));

        const reach = u.uRadiusGrow.mul(float(0.72).add(streaks.mul(0.32))).toVar();
        const reachSafe = max(reach, 1e-4);

        const coreBurn = float(1.0).sub(smoothstep(0.16, 0.74, r.add(rough.sub(0.5).mul(0.20))));
        const radialBurn = select(
          reach.greaterThan(1e-4),
          float(1.0).sub(smoothstep(reachSafe.mul(0.24), reachSafe, r)),
          float(0.0)
        ).mul(smoothstep(0.30, 0.80, streaks));

        const mask = clamp(coreBurn.mul(0.92).add(radialBurn.mul(0.82)), 0.0, 0.96);
        const alpha = mask.mul(float(1.0).sub(smoothstep(0.84, 1.0, r))).mul(u.uOpacity).toVar();
        Discard(alpha.lessThan(0.004));

        const col = mix(u.uColorChar, u.uColorEmber.mul(0.14), smoothstep(0.55, 0.95, rough).mul(0.35));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

export function createCracksFloorMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarCracksFloor',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.01,
      uHeat: 1.0,
      uGrow: 0.5,
      uIntensity: 0.96,
      uColorCore: new Color('#fff2a6'),
      uColorCrimson: new Color('#520600'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uRetintCrimson: new Vector3(0, 1, 1),
      uLavaTex: getSolarLavaTexture(),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const c = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(c).toVar();

        // Sample both mipmapped atlases unconditionally BEFORE any Discard (WGSL uniform control flow)
        const lava = u.uLavaTex.sample(c.mul(2.85 / 8.0).add(vec2(0.18, 0.34))).toVar();
        const emberNoise = u.uNoiseTex.sample(c.mul(1.15).add(vec2(0.0, u.uLocalTime.mul(0.02)))).a.toVar();

        Discard(u.uOpacity.lessThanEqual(0.002).or(r.greaterThan(1.0)));

        const vMainX = lava.r.mul(0.50).toVar();
        const vFineX = lava.b.mul(0.40);

        const radLo = max(0.05, u.uGrow.mul(0.20)).toVar();
        const radHi = max(radLo.add(1e-4), u.uGrow);
        const radialFade = select(
          u.uGrow.greaterThan(0.05),
          float(1.0).sub(smoothstep(radLo, radHi, r)),
          float(0.0)
        ).toVar();

        const widthScale = mix(1.15, 0.34, clamp(r.div(max(u.uGrow, 0.1)), 0.0, 1.0)).toVar();

        const mainCrack = float(1.0).sub(smoothstep(0.014, widthScale.mul(0.095), vMainX)).mul(radialFade);
        const fineHi = max(0.1201, u.uGrow.mul(0.85));
        const fineRadial = select(
          u.uGrow.mul(0.85).greaterThan(0.12),
          float(1.0).sub(smoothstep(0.12, fineHi, r)),
          float(0.0)
        );
        const fineCrack = float(1.0).sub(smoothstep(0.008, widthScale.mul(0.054), vFineX)).mul(fineRadial).mul(0.65);
        const underglow = float(1.0)
          .sub(smoothstep(0.02, widthScale.mul(0.25), vMainX))
          .mul(radialFade)
          .mul(0.28)
          .toVar();

        const pulse = float(0.88).add(sin(r.mul(15.0).sub(u.uLocalTime.mul(3.2))).mul(0.12));
        const crackMask = clamp(mainCrack.add(fineCrack), 0.0, 1.25).mul(pulse).toVar();

        const coreHueK = vec3(u.uRetintCore.x, min(u.uRetintCore.y, 1.0), 1.0);
        const crimson = u.uColorCrimson.mul(7.2).add(retint(vec3(0.045, 0.037, 0.002), u.uRetintCrimson));
        const orange = retint(vec3(1.18, 0.30, 0.006), u.uRetintOrange).toVar();
        const gold = retint(vec3(1.52, 0.76, 0.042), u.uRetintGold);
        const hotCore = u.uColorCore.mul(retint(vec3(1.85, 1.51, 0.58), coreHueK));

        const crackHeat = crackMask.mul(u.uHeat).toVar();
        const vCol0 = mix(orange, gold, smoothstep(0.25, 0.78, crackHeat));
        const veinCol = mix(vCol0, hotCore, smoothstep(0.75, 1.12, crackHeat).mul(float(1.0).sub(r.mul(0.50))));

        const emberDots = smoothstep(0.82, 0.96, emberNoise).mul(radialFade).toVar();
        const col = crimson
          .mul(underglow)
          .add(veinCol.mul(crackMask))
          .add(orange.mul(emberDots).mul(0.90).mul(u.uHeat));

        const alpha = clamp(
          crackMask
            .add(underglow)
            .add(emberDots.mul(0.45))
            .mul(u.uOpacity)
            .mul(float(1.0).sub(smoothstep(0.88, 1.0, r))),
          0.0,
          1.0
        ).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. Radial Floor-Skimming Ember Dashes (f22..f29+ iconic ground sparks!)    */
/* ========================================================================== */

export function createFloorEmberDashMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarFloorEmberDash',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uAge: 0.4,
      uOpacity: 0.01,
      uIntensity: 1.08,
      uColorCore: new Color('#fff2a6'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vAlpha = varyingProperty('float', 'vAlpha');
      const vBright = varyingProperty('float', 'vBright');

      const vertexNode = Fn(() => {
        const aDash0 = attribute('aDash0', 'vec4');
        const aDash1 = attribute('aDash1', 'vec4');

        vUv.assign(uv());
        vAlpha.assign(0.0);
        vBright.assign(0.0);

        const localAge = u.uAge.sub(aDash0.w).toVar();
        const t = localAge.div(max(aDash1.z, 0.05)).toVar();

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();
        If(
          localAge.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)).and(u.uOpacity.greaterThan(0.002)),
          () => {
            const travel = aDash0.z.mul(float(1.0).sub(exp(localAge.mul(-1.15)))).div(1.15);
            const r = aDash0.y.add(travel);
            const ang = aDash0.x;
            const dir = vec2(cos(ang), sin(ang)).toVar();
            const perp = vec2(dir.y.negate(), dir.x);

            const len = aDash1.x.mul(mix(1.0, 0.56, t));
            const wid = aDash1.y.mul(mix(1.0, 0.72, t));

            const xz = dir.mul(r.add(positionGeometry.x.mul(len))).add(perp.mul(positionGeometry.y.mul(wid)));
            const worldPos = vec3(xz.x, 0.048, xz.y);

            const fadeIn = smoothstep(0.0, 0.07, t);
            const fadeOut = float(1.0).sub(smoothstep(0.66, 1.0, t));
            vAlpha.assign(fadeIn.mul(fadeOut).mul(u.uOpacity));
            vBright.assign(aDash1.w.mul(float(1.0).sub(t.mul(0.22))));

            clipPos.assign(cameraProjectionMatrix.mul(cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(worldPos, 1.0)))));
          }
        );

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vAlpha.lessThanEqual(0.002));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const along = float(1.0).sub(smoothstep(0.0, 1.0, abs(c.x)));
        const head = smoothstep(-0.7, 0.55, c.x).toVar();
        const across = exp(sq(c.y).mul(-5.2));

        const shape = along.mul(across).mul(float(0.48).add(head.mul(0.52))).toVar();
        Discard(shape.lessThan(0.008));

        const coreHueK = vec3(u.uRetintCore.x, min(u.uRetintCore.y, 1.0), 1.0);
        const c0 = mix(
          retint(vec3(1.18, 0.30, 0.008), u.uRetintOrange),
          retint(vec3(1.62, 0.84, 0.06), u.uRetintGold),
          head
        );
        const col = mix(
          c0,
          u.uColorCore.mul(retint(vec3(2.05, 1.73, 0.94), coreHueK)),
          smoothstep(0.56, 0.95, shape.mul(head))
        );

        return vec4(col.mul(vBright).mul(u.uIntensity).mul(u.uGlobalGlow), clamp(shape.mul(vAlpha), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 10. Delicate Low Plasma Mist Lip hugging the floor shockwave               */
/* ========================================================================== */

export function createShockMistMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SolarShockMist',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.01,
      uIntensity: 0.92,
      uRetintGold: new Vector3(0, 1, 1),
      uRetintOrange: new Vector3(0, 1, 1),
      uNoiseTex: getSolarNoiseTexture()
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        // Sample unconditionally BEFORE any Discard (WGSL uniform control flow)
        const n = u.uNoiseTex
          .sample(vec2(vUv.x.mul(2.0), vUv.y.mul(0.45).sub(u.uLocalTime.mul(0.14))))
          .r.toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));

        const invV = float(1.0).sub(vUv.y).toVar();
        const heightMask = smoothstep(0.0, 0.22, vUv.y).mul(safePow(invV, 2.3));
        const wisps = smoothstep(0.44, 0.88, n).mul(heightMask);

        const col = mix(
          retint(vec3(0.68, 0.18, 0.008), u.uRetintOrange),
          retint(vec3(0.90, 0.42, 0.028), u.uRetintGold),
          invV
        );
        const alpha = clamp(wisps.mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}
