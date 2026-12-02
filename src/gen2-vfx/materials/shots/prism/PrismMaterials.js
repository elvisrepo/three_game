import {
  AdditiveBlending,
  NormalBlending,
  DoubleSide,
  FrontSide,
  Color,
  Vector3,
  DataTexture,
  RGBAFormat,
  UnsignedByteType,
  FloatType,
  RepeatWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter
} from 'three/webgpu';
import {
  Fn,
  If,
  Discard,
  float,
  int,
  vec2,
  vec3,
  vec4,
  ivec2,
  abs,
  attribute,
  clamp,
  cos,
  cross,
  dot,
  exp,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  mod,
  reflect,
  round,
  select,
  sin,
  smoothstep,
  step,
  textureLoad,
  uv,
  varying,
  varyingProperty,
  positionGeometry,
  normalGeometry,
  positionLocal,
  normalLocal,
  modelWorldMatrix,
  cameraViewMatrix,
  cameraProjectionMatrix,
  cameraPosition
} from 'three/tsl';
import { safeNorm3, safePow, safeAtan2, sq } from '../../../shaders/tsl/safe.js';
import { hash11 } from '../../../shaders/tsl/noise.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

/* ========================================================================== */
/* Pre-baked tileable stained-glass Voronoi + smooth noise DataTexture        */
/* Computed ONCE at module init -> replaces 2x Voronoi + 3D snoise per pixel! */
/* ========================================================================== */
let _prismStainedTex = null;

function hash2D(ix, iy, seed) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function getPrismStainedTexture() {
  if (_prismStainedTex) return _prismStainedTex;

  const SIZE = 512;
  const N1 = 16; // 16x16 periodic primary stained-glass cells (32 texels/cell!)
  const N2 = 32; // 32x32 periodic secondary sub-facets
  const MASK1 = N1 - 1;
  const MASK2 = N2 - 1;

  const ox1 = new Float32Array(N1 * N1);
  const oy1 = new Float32Array(N1 * N1);
  const id1 = new Float32Array(N1 * N1);
  for (let y = 0; y < N1; y++) {
    for (let x = 0; x < N1; x++) {
      const k = y * N1 + x;
      ox1[k] = hash2D(x, y, 17);
      oy1[k] = hash2D(x, y, 53);
      id1[k] = hash2D(x, y, 97);
    }
  }

  const ox2 = new Float32Array(N2 * N2);
  const oy2 = new Float32Array(N2 * N2);
  const id2 = new Float32Array(N2 * N2);
  for (let y = 0; y < N2; y++) {
    for (let x = 0; x < N2; x++) {
      const k = y * N2 + x;
      ox2[k] = hash2D(x, y, 131);
      oy2[k] = hash2D(x, y, 193);
      id2[k] = hash2D(x, y, 241);
    }
  }

  // Tileable smooth value noise (period 16) for A channel
  const valGrid = new Float32Array(N1 * N1);
  for (let y = 0; y < N1; y++) {
    for (let x = 0; x < N1; x++) {
      valGrid[y * N1 + x] = hash2D(x, y, 311);
    }
  }

  const data = new Uint8Array(SIZE * SIZE * 4);
  const invSize = 1 / SIZE;

  for (let py = 0; py < SIZE; py++) {
    const v = py * invSize;
    const p1y = v * N1;
    const n1y = Math.floor(p1y);
    const f1y = p1y - n1y;
    const sy = f1y * f1y * (3 - 2 * f1y);

    const p2y = v * N2;
    const n2y = Math.floor(p2y);
    const f2y = p2y - n2y;

    const vy0 = n1y & MASK1;
    const vy1 = (n1y + 1) & MASK1;

    for (let px = 0; px < SIZE; px++) {
      const u = px * invSize;
      const p1x = u * N1;
      const n1x = Math.floor(p1x);
      const f1x = p1x - n1x;
      const sx = f1x * f1x * (3 - 2 * f1x);

      // Primary Voronoi (d2 - d1 edge distance + cell ID)
      let d1 = 8.0;
      let d2 = 8.0;
      let cid = 0.0;
      for (let j = -1; j <= 1; j++) {
        const cy = (n1y + j) & MASK1;
        const row = cy * N1;
        for (let i = -1; i <= 1; i++) {
          const cx = (n1x + i) & MASK1;
          const k = row + cx;
          const rx = i + ox1[k] - f1x;
          const ry = j + oy1[k] - f1y;
          const d = rx * rx + ry * ry;
          if (d < d1) {
            d2 = d1;
            d1 = d;
            cid = id1[k];
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      const borderDist = Math.sqrt(Math.max(d2, 1e-5)) - Math.sqrt(Math.max(d1, 1e-5));

      // Secondary Voronoi (cell ID only for subFacet brightness!)
      const p2x = u * N2;
      const n2x = Math.floor(p2x);
      const f2x = p2x - n2x;
      let sd1 = 8.0;
      let cid2 = 0.0;
      for (let j = -1; j <= 1; j++) {
        const cy = (n2y + j) & MASK2;
        const row = cy * N2;
        for (let i = -1; i <= 1; i++) {
          const cx = (n2x + i) & MASK2;
          const k = row + cx;
          const rx = i + ox2[k] - f2x;
          const ry = j + oy2[k] - f2y;
          const d = rx * rx + ry * ry;
          if (d < sd1) {
            sd1 = d;
            cid2 = id2[k];
          }
        }
      }

      // Smooth tileable value noise
      const vx0 = n1x & MASK1;
      const vx1 = (n1x + 1) & MASK1;
      const a00 = valGrid[vy0 * N1 + vx0];
      const a10 = valGrid[vy0 * N1 + vx1];
      const a01 = valGrid[vy1 * N1 + vx0];
      const a11 = valGrid[vy1 * N1 + vx1];
      const smoothN = (a00 + (a10 - a00) * sx) * (1 - sy) + (a01 + (a11 - a01) * sx) * sy;

      const idx = (py * SIZE + px) * 4;
      // Encode borderDist in [0..0.35] -> [0..255] for crisp lead-came precision
      data[idx + 0] = Math.min(255, Math.max(0, Math.round((borderDist / 0.35) * 255)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(cid * 255)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(cid2 * 255)));
      data[idx + 3] = Math.min(255, Math.max(0, Math.round(smoothN * 255)));
    }
  }

  const tex = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  _prismStainedTex = tex;
  return tex;
}

/* ========================================================================== */
/* Shared TSL helpers: fallback piece-transform texture, quatRotate, spectrum */
/* ========================================================================== */

let _fallbackPieceXformTex = null;
function getFallbackPieceXformTex() {
  if (!_fallbackPieceXformTex) {
    const data = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]);
    const tex = new DataTexture(data, 1, 2, RGBAFormat, FloatType);
    tex.minFilter = NearestFilter;
    tex.magFilter = NearestFilter;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.needsUpdate = true;
    _fallbackPieceXformTex = tex;
  }
  return _fallbackPieceXformTex;
}

const quatRotate = /*@__PURE__*/ Fn(([q, v]) => {
  return v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2.0));
});

// Exact relative-tint variant of prismSpectrum(): identity when all t* == vec3(1.0)
const prismSpectrumTinted = /*@__PURE__*/ Fn(([t, tCyan, tViolet, tPink, tTeal, tGold]) => {
  const x = clamp(float(t), 0.0, 1.0);
  const c0 = vec3(0.46, 0.12, 1.00).mul(tViolet);
  const c1 = vec3(0.10, 0.44, 1.00).mul(mix(tCyan, tViolet, 0.45));
  const c2 = vec3(0.04, 0.94, 0.96).mul(tCyan);
  const c3 = vec3(0.12, 0.96, 0.24).mul(tTeal);
  const c4 = vec3(1.00, 0.90, 0.08).mul(tGold);
  const c5 = vec3(1.00, 0.36, 0.04).mul(mix(tGold, tPink, 0.35));
  const c6 = vec3(0.98, 0.08, 0.24).mul(tPink);
  const c7 = vec3(0.68, 0.10, 0.96).mul(mix(tViolet, tPink, 0.50));

  const s = x.mul(7.0);
  const m1 = mix(c0, c1, smoothstep(0.0, 1.0, s));
  const m2 = mix(m1, c2, smoothstep(1.0, 2.0, s));
  const m3 = mix(m2, c3, smoothstep(2.0, 3.0, s));
  const m4 = mix(m3, c4, smoothstep(3.0, 4.0, s));
  const m5 = mix(m4, c5, smoothstep(4.0, 5.0, s));
  const m6 = mix(m5, c6, smoothstep(5.0, 6.0, s));
  return mix(m6, c7, smoothstep(6.0, 7.0, s));
});

// Cyclic vivid spectral hue for bokeh dust
const spectralHue = /*@__PURE__*/ Fn(([h]) => {
  const k = vec3(1.0, 2.0 / 3.0, 1.0 / 3.0);
  const p = abs(fract(vec3(float(h)).add(k)).mul(6.0).sub(3.0));
  const rgb = clamp(p.sub(1.0), 0.0, 1.0);
  return mix(vec3(0.05), rgb, 0.98);
});

// Cyclic tint matching spectralHue(h) wheel: identity vec3(1.0) when all t* == vec3(1.0)
const spectralTint = /*@__PURE__*/ Fn(([h, tCyan, tViolet, tPink, tTeal, tGold]) => {
  const x = fract(float(h)).mul(6.0).toVar();
  const w0 = vec3(tPink);
  const w1 = vec3(tGold);
  const w2 = vec3(tTeal);
  const w3 = vec3(tCyan);
  const w4 = vec3(tViolet);
  const w5 = mix(w4, w0, 0.5);
  const out = vec3(1.0).toVar();
  If(x.lessThan(1.0), () => {
    out.assign(mix(w0, w1, x));
  })
    .ElseIf(x.lessThan(2.0), () => {
      out.assign(mix(w1, w2, x.sub(1.0)));
    })
    .ElseIf(x.lessThan(3.0), () => {
      out.assign(mix(w2, w3, x.sub(2.0)));
    })
    .ElseIf(x.lessThan(4.0), () => {
      out.assign(mix(w3, w4, x.sub(3.0)));
    })
    .ElseIf(x.lessThan(5.0), () => {
      out.assign(mix(w4, w5, x.sub(4.0)));
    })
    .Else(() => {
      out.assign(mix(w5, w0, x.sub(5.0)));
    });
  return out;
});

/**
 * Shared vertex-stage transform builder for the 4 merged cathedral draw calls.
 * Fetches row 0 (pos.xyz, scale) and row 1 (quat.xyzw) from the 256x2 FloatType
 * DataTexture via integer `textureLoad` (WGSL-compliant in vertex stage).
 */
function buildPieceXformVertex(u, { includeNormalView = true, includePaletteMode = false } = {}) {
  const vUv = varyingProperty('vec2', 'vUv');
  const vWorldPos = varyingProperty('vec3', 'vWorldPos');
  const vNormalW = includeNormalView ? varyingProperty('vec3', 'vNormalW') : null;
  const vViewDir = includeNormalView ? varyingProperty('vec3', 'vViewDir') : null;
  const vPaletteMode = includePaletteMode ? varyingProperty('float', 'vPaletteMode') : null;

  const vertexNode = Fn(() => {
    vUv.assign(uv());
    if (includePaletteMode) {
      vPaletteMode.assign(attribute('aPaletteMode', 'float'));
    }

    const pieceIdx = clamp(int(round(attribute('aPieceId', 'float'))), int(0), int(255)).toVar();
    const ps = u.uPieceXform.load(ivec2(pieceIdx, int(0))).toVar();

    const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();
    vWorldPos.assign(vec3(0.0));
    if (includeNormalView) {
      vNormalW.assign(vec3(0.0, 1.0, 0.0));
      vViewDir.assign(vec3(0.0, 0.0, 1.0));
    }

    If(ps.w.greaterThan(0.0001), () => {
      const q = u.uPieceXform.load(ivec2(pieceIdx, int(1))).toVar();
      const localP = quatRotate(q, positionGeometry.mul(ps.w)).add(ps.xyz);
      const world = modelWorldMatrix.mul(vec4(localP, 1.0)).toVar();
      vWorldPos.assign(world.xyz);
      if (includeNormalView) {
        const localN = quatRotate(q, normalGeometry);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(localN, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(world.xyz)));
      }
      clipPos.assign(cameraProjectionMatrix.mul(cameraViewMatrix.mul(world)));
    });

    return clipPos;
  })();

  return { vertexNode, vUv, vWorldPos, vNormalW, vViewDir, vPaletteMode };
}

/* ========================================================================== */
/* 1. Sky Beam (f02-f12)                                                      */
/* ========================================================================== */

export function createSkyBeamMaterial(isCore = true) {
  return createUniformNodeMaterial(
    {
      name: isCore ? 'PrismSkyBeamCore' : 'PrismSkyBeamHalo',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: isCore ? NormalBlending : AdditiveBlending,
      side: FrontSide
    },
    {
      uBottomY: 2.0,
      uOpacity: 0.01,
      uIntensity: 1.0,
      uIsCore: isCore ? 1.0 : 0.0,
      uColorCore: new Color('#ffffff'),
      uColorHalo: new Color('#7fd4ff')
    },
    (u) => {
      const worldPos = modelWorldMatrix.mul(vec4(positionLocal, 1.0)).xyz;
      const vUv = varying(uv(), 'vUv');
      const vWorldY = varying(worldPos.y, 'vWorldY');
      const vNormalW = varying(safeNorm3(modelWorldMatrix.mul(vec4(normalLocal, 0.0)).xyz), 'vNormalW');
      const vViewDir = varying(safeNorm3(cameraPosition.sub(worldPos)), 'vViewDir');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vWorldY.lessThan(u.uBottomY)));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();

        const flicker = sin(u.uTime.mul(26.0).add(vWorldY.mul(1.8))).mul(0.05).add(0.95);
        const streak = sin(
          vUv.x.mul(50.265).add(sin(vWorldY.mul(1.4).sub(u.uTime.mul(7.5))).mul(1.6))
        )
          .mul(0.07)
          .add(0.93);
        const footFade = smoothstep(u.uBottomY, u.uBottomY.add(0.28), vWorldY).toVar();
        const footHot = exp(max(0.0, vWorldY.sub(u.uBottomY)).mul(-1.8)).mul(0.28).toVar();

        const col = vec3(0.0).toVar();
        const alpha = float(0.0).toVar();
        If(u.uIsCore.greaterThan(0.5), () => {
          const core = safePow(ndv, 1.25).toVar();
          col.assign(
            mix(u.uColorHalo.mul(0.95), u.uColorCore.mul(1.48), smoothstep(0.36, 0.88, core)).add(
              u.uColorCore.mul(footHot).mul(core)
            )
          );
          alpha.assign(smoothstep(0.08, 0.62, ndv).mul(footFade).mul(u.uOpacity));
        }).Else(() => {
          const halo = safePow(ndv, 2.8).toVar();
          col.assign(
            mix(u.uColorHalo.mul(0.65), u.uColorCore.mul(0.85), halo.mul(0.45)).mul(
              footHot.mul(0.5).add(1.0)
            )
          );
          alpha.assign(halo.mul(0.48).mul(footFade).mul(u.uOpacity));
        });

        col.mulAssign(flicker.mul(streak).mul(u.uIntensity).mul(u.uGlobalGlow));
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.22);
        });
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.26).add(1.0));

        Discard(alpha.lessThan(0.004));
        return vec4(col, clamp(alpha, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Hovering Prism Crystal (f02-f12)                                        */
/* Crisp 3D faceted diamond with icy-sapphire depth + bright silver-white rim */
/* ========================================================================== */

export function createPrismCrystalMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismCrystal',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.01,
      uIntensity: 1.0,
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const worldPos = modelWorldMatrix.mul(vec4(positionLocal, 1.0)).xyz;
      const vLocalPos = varying(positionGeometry, 'vLocalPos');
      const vNormalW = varying(safeNorm3(modelWorldMatrix.mul(vec4(normalLocal, 0.0)).xyz), 'vNormalW');
      const vViewDir = varying(safeNorm3(cameraPosition.sub(worldPos)), 'vViewDir');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir).toVar();
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();
        const fres = safePow(float(1.0).sub(ndv), 2.0).toVar();

        // Distinct faceted lighting so every triangular diamond face is starkly visible!
        const L1 = safeNorm3(vec3(0.55, 0.72, 0.42));
        const L2 = safeNorm3(vec3(-0.68, 0.25, 0.65));
        const d1 = clamp(dot(N, L1), 0.0, 1.0);
        const d2 = clamp(dot(N, L2), 0.0, 1.0);
        const spec = safePow(clamp(dot(reflect(V.negate(), N), L1), 0.0, 1.0), 32.0);

        // Subtle thin-film prism iridescence on grazing facets
        const film = fract(ndv.mul(1.4).add(dot(N, vec3(0.45, 0.5, 0.35)).mul(0.55)).add(u.uTime.mul(0.12)));
        const irid = prismSpectrumTinted(
          film,
          u.uTintCyan,
          u.uTintViolet,
          u.uTintPink,
          u.uTintTeal,
          u.uTintGold
        );

        // Deep icy-cyan shadow faces contrasted with pale white-blue lit faces
        const deepFace = vec3(0.16, 0.36, 0.62).mul(u.uTintCyan);
        const midFace = vec3(0.46, 0.80, 0.98).mul(u.uTintCyan);
        const hiFace = vec3(0.92, 0.97, 1.04).mul(u.uTintBeam);
        const c0 = mix(deepFace, midFace, clamp(d2.mul(0.85).add(0.15), 0.0, 1.0));
        const c1 = mix(c0, hiFace, smoothstep(0.35, 0.92, d1));
        const col = mix(c1, irid.mul(0.95), float(0.14).add(fres.mul(0.24))).toVar();

        // Crisp equatorial & vertical diamond facet ridges
        const eqRidge = float(1.0).sub(smoothstep(0.0, 0.055, abs(vLocalPos.y)));
        const diagRidge = float(1.0).sub(smoothstep(0.0, 0.045, min(abs(vLocalPos.x), abs(vLocalPos.z))));
        col.addAssign(
          vec3(0.92, 0.98, 1.06)
            .mul(u.uTintBeam)
            .mul(fres.mul(1.15).add(spec.mul(1.35)).add(eqRidge.add(diagRidge.mul(0.6)).mul(0.55)))
        );

        col.mulAssign(u.uIntensity.mul(u.uGlobalGlow));
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.42).add(1.0));

        const alpha = clamp(float(0.84).add(fres.mul(0.16)).mul(u.uOpacity), 0.0, 1.0).toVar();
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.20);
          alpha.mulAssign(0.50);
        });
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Spectrum Fan (f04-f15)                                                  */
/* Bold, rich, saturated V-shaped rainbow prism fan shooting UP and OUT       */
/* ========================================================================== */

export function createSpectrumFanMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismSpectrumFan',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.01,
      uReach: 0.5,
      uHalfAngle: 1.05,
      uIntensity: 1.0,
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(u.uReach.lessThanEqual(0.005)));

        // Origin at bottom-center (vUv = (0.5, 0.0))
        const p = vec2(vUv.x.sub(0.5).mul(2.0), vUv.y);
        const iso = vec2(p.x.mul(1.65), p.y).toVar();
        const r = length(iso).toVar();
        Discard(r.lessThan(0.004).or(r.greaterThan(1.08)));

        const ang = safeAtan2(iso.x, max(iso.y, 1e-4)).toVar();
        const absAng = abs(ang);
        const normAng = absAng.div(max(u.uHalfAngle, 0.1)).toVar();
        Discard(normAng.greaterThan(1.12));

        // Smooth outer violet feathering
        const outerEdge = float(1.0).sub(smoothstep(0.82, 1.06, normAng));
        const innerMerge = smoothstep(0.012, 0.12, normAng);

        // Distinct curved arc frontier matching f05/f06 growing rainbow wings!
        const reachSafe = max(u.uReach, 0.005).toVar();
        const lenMask = float(1.0)
          .sub(smoothstep(reachSafe.mul(0.64), reachSafe.mul(1.02), r))
          .mul(smoothstep(0.010, 0.055, r));
        const baseHot = exp(r.mul(-5.2)).mul(0.62).toVar();

        // Mirrored rainbow spectrum
        const sideShift = select(ang.lessThan(0.0), float(0.02), float(0.14));
        const specPos = clamp(normAng.mul(0.92).add(sideShift), 0.0, 1.0);
        const specCol = prismSpectrumTinted(
          specPos,
          u.uTintCyan,
          u.uTintViolet,
          u.uTintPink,
          u.uTintTeal,
          u.uTintGold
        );

        // Crisp fine radial prismatic ray striations radiating out of the crystal
        const rayJitter = sin(ang.mul(7.0).add(u.uTime.mul(0.8)))
          .mul(0.62)
          .add(sin(ang.mul(13.7).sub(u.uTime.mul(1.15))).mul(0.38));
        const rayFine = clamp(
          float(0.78)
            .add(sin(ang.mul(44.0).add(rayJitter.mul(1.2))).mul(0.16))
            .add(sin(ang.mul(88.0).sub(u.uTime.mul(2.0))).mul(0.10)),
          0.52,
          1.18
        );

        // Keep full chromatic saturation through the whole fan; white-hot only right at crystal apex!
        const col = mix(
          specCol.mul(1.15),
          vec3(0.96, 0.99, 1.02).mul(u.uTintBeam),
          baseHot.mul(0.68).add(float(1.0).sub(innerMerge).mul(0.48).mul(exp(r.mul(-2.4))))
        ).toVar();
        const strength = outerEdge.mul(lenMask).mul(rayFine).mul(float(0.92).add(baseHot.mul(0.45))).toVar();

        col.mulAssign(strength.mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow));
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.16);
        });
        // Gentle rolloff preserves saturated emerald/gold/crimson/violet without desaturating to white
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.36).add(1.0));

        const alpha = clamp(strength.mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Instanced Glass Shards (Orbit -> Spiral-In -> Shatter!)                 */
/* Crisp saturated electric-cyan & amethyst-violet shards with glowing rims   */
/* ========================================================================== */

export function createGlassShardMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismGlassShard',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 1.0,
      uIntensity: 0.95,
      uIgnite: 0.0,
      uStainedTex: getPrismStainedTexture(),
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1)
    },
    (u) => {
      const vColor = varyingProperty('vec3', 'vColor');
      const vParams = varyingProperty('vec4', 'vParams');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vUv = varyingProperty('vec2', 'vUv');

      const positionNode = Fn(() => {
        vColor.assign(attribute('aColor', 'vec3'));
        vParams.assign(attribute('aParams', 'vec4'));
        vUv.assign(uv());

        // On InstancedMesh, setupPosition() already applied instanceMatrix to
        // positionLocal and normalLocal before positionNode executes.
        const worldPos = modelWorldMatrix.mul(vec4(positionLocal, 1.0)).xyz;
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalLocal, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(worldPos)));
        return positionLocal;
      })();

      const outputNode = Fn(() => {
        // Sample uStainedTex unconditionally for WGSL uniform control flow (preserves mipmaps)
        const facetTex = u.uStainedTex.sample(
          vUv.mul(0.32).add(vec2(vParams.x.mul(0.73), u.uTime.mul(0.016)))
        ).a;

        const op = u.uOpacity.mul(vParams.z).toVar();
        Discard(op.lessThanEqual(0.004));

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir).toVar();
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 1.8);

        // Crisp luminous perimeter bevel + deep jewel translucent crystal interior
        const edgeD = min(vUv, vec2(1.0).sub(vUv));
        const minEdge = min(edgeD.x, edgeD.y).toVar();
        const rimEdge = float(1.0).sub(smoothstep(0.015, 0.15, minEdge)).toVar();
        const outerRim = float(1.0).sub(smoothstep(0.008, 0.062, minEdge)).toVar();

        const L = safeNorm3(vec3(0.32, 0.85, 0.45));
        const diff = float(0.42).add(clamp(dot(N, L).mul(0.5).add(0.5), 0.0, 1.0).mul(0.58));
        const spec = safePow(clamp(dot(reflect(V.negate(), N), L), 0.0, 1.0), 26.0);

        const facet = float(0.65).add(facetTex.mul(0.35));

        // Preserve exact baked vertex colour vColor and apply relative palette tint (identity at default!)
        const cid = vParams.w;
        const shardTint = vec3(1.0).toVar();
        If(cid.lessThan(0.5), () => {
          shardTint.assign(u.uTintCyan);
        })
          .ElseIf(cid.lessThan(1.5), () => {
            shardTint.assign(mix(u.uTintCyan, u.uTintViolet, 0.45));
          })
          .ElseIf(cid.lessThan(2.5), () => {
            shardTint.assign(u.uTintViolet);
          })
          .ElseIf(cid.lessThan(3.5), () => {
            shardTint.assign(mix(u.uTintViolet, u.uTintPink, 0.30));
          })
          .ElseIf(cid.lessThan(4.5), () => {
            shardTint.assign(u.uTintPink);
          })
          .ElseIf(cid.lessThan(5.5), () => {
            shardTint.assign(u.uTintTeal);
          })
          .Else(() => {
            shardTint.assign(u.uTintCyan);
          });
        const shardCol = vColor.mul(shardTint).toVar();

        // Saturated jewel glass interior + gleaming crisp electric crystal bevel rim (no whiteout!)
        const bodyCol = shardCol.mul(float(0.38).add(diff.mul(facet).mul(0.50)));
        const rimCol = mix(shardCol.mul(1.45), vec3(0.94, 0.99, 1.06).mul(u.uTintBeam), 0.56);
        const col = bodyCol
          .add(
            rimCol.mul(rimEdge.mul(0.48).add(outerRim.mul(0.96)).add(fres.mul(0.52)).add(spec.mul(0.68)))
          )
          .toVar();

        col.mulAssign(
          float(0.94).add(vParams.y.mul(0.42)).add(u.uIgnite.mul(0.22)).mul(u.uIntensity).mul(u.uGlobalGlow)
        );

        // Controlled HDR cap preserves deep cyan/violet/magenta saturation with crisp sparkling edges!
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.56).add(1.0));

        const alpha = clamp(
          float(0.72).add(rimEdge.mul(0.20)).add(outerRim.mul(0.12)).mul(op),
          0.0,
          1.0
        ).toVar();
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.22);
          alpha.mulAssign(0.50);
        });
        return vec4(col, alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Cathedral Gothic Frame Material (Sculpted silver-ice crystal ribs!)     */
/* Deep cool slate-navy bevel shadows + crisp luminous pearl-white highlights */
/* ========================================================================== */

export function createCathedralFrameMaterial(pieceXformTex = null) {
  return createUniformNodeMaterial(
    {
      name: 'PrismCathedralFrame',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 1.0,
      uBuildY: 6.0,
      uIgnite: 0.0,
      uIntensity: 0.9,
      uRoseCenter: new Vector3(0, 3.22, 0.76),
      uPieceXform: textureLoad(pieceXformTex ?? getFallbackPieceXformTex()),
      uStainedTex: getPrismStainedTexture(),
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const { vertexNode, vUv, vWorldPos, vNormalW, vViewDir } = buildPieceXformVertex(u, {
        includeNormalView: true,
        includePaletteMode: false
      });

      const outputNode = Fn(() => {
        // Sample uStainedTex unconditionally for WGSL uniform control flow (preserves mipmaps)
        const jitterSample = u.uStainedTex.sample(vWorldPos.xz.mul(0.15).add(vec2(0.11, 0.23))).a;
        const frost = u.uStainedTex.sample(vWorldPos.xy.mul(0.32).add(vec2(vWorldPos.z.mul(0.21), 0.0))).a;

        Discard(u.uOpacity.lessThanEqual(0.004));

        const buildMask = float(1.0).toVar();
        const buildRim = float(0.0).toVar();
        If(u.uBuildY.lessThan(5.5), () => {
          const jitter = jitterSample.sub(0.5).mul(0.28);
          const hDelta = u.uBuildY.sub(vWorldPos.y.add(jitter)).toVar();
          Discard(hDelta.lessThan(-0.10));
          buildMask.assign(smoothstep(-0.10, 0.22, hDelta));
          buildRim.assign(
            float(1.0)
              .sub(smoothstep(0.0, 0.28, abs(hDelta)))
              .mul(step(u.uBuildY, 5.4))
          );
        });

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir).toVar();
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();
        const fres = safePow(float(1.0).sub(ndv), 2.6).toVar();

        // Baked 3D BVH ambient occlusion & moulding cavity (uv.x = AO, uv.y = ridge exposure)
        const ao = mix(0.12, 1.0, safePow(clamp(vUv.x, 0.05, 1.0), 1.45)).toVar();
        const ridge = clamp(vUv.y, 0.0, 1.0).toVar();
        // Subtle architectural depth recession (rear sanctuary darker cool blue-grey than front facade)
        const zDepth = mix(0.46, 1.0, smoothstep(-0.92, 0.85, vWorldPos.z));

        // Directional architectural relief lighting (cool silver-blue stone with dark crevices!)
        const Lkey = safeNorm3(vec3(0.46, 0.74, 0.50));
        const Lrim = safeNorm3(vec3(-0.66, 0.38, 0.30));
        const diff1 = clamp(dot(N, Lkey), 0.0, 1.0);
        const diff2 = clamp(dot(N, Lrim), 0.0, 1.0);
        const topLight = clamp(N.y.mul(0.5).add(0.5), 0.0, 1.0);
        const spec = safePow(clamp(dot(reflect(V.negate(), N), Lkey), 0.0, 1.0), 38.0);

        const irid = prismSpectrumTinted(
          fract(vWorldPos.y.mul(0.24).add(ndv.mul(0.45)).add(0.10)),
          u.uTintCyan,
          u.uTintViolet,
          u.uTintPink,
          u.uTintTeal,
          u.uTintGold
        );

        const dRose = length(vWorldPos.sub(u.uRoseCenter));
        const roseGlow = exp(dRose.mul(-1.38)).mul(u.uIgnite);
        const floorBounce = exp(max(0.0, vWorldPos.y).mul(-1.9)).mul(0.075).mul(ao);

        // Linear HDR pale silver-blue crystal stonework (crevices stay dark, outer bevels gleam silver-ice!)
        const creviceCol = vec3(0.016, 0.032, 0.082);
        const shadowCol = vec3(0.062, 0.112, 0.215);
        const midCol = vec3(0.245, 0.355, 0.515).mul(u.uTintBeam);
        const hiCol = vec3(0.585, 0.725, 0.895).mul(u.uTintBeam);

        const baseLit0 = mix(shadowCol, midCol, float(0.22).add(topLight.mul(0.42)).add(diff2.mul(0.34)));
        const baseLit = mix(baseLit0, hiCol, smoothstep(0.20, 0.88, diff1).mul(float(0.48).add(ridge.mul(0.52))));

        // Apply real 3D cavity/AO darkening & rear depth recession
        const col = mix(creviceCol, baseLit.mul(zDepth), ao).toVar();

        // Subtle cool prism sheen + crisp ice-silver ridge specular (masked by AO so crevices stay dark!)
        col.assign(mix(col, irid.mul(0.48), float(0.05).add(fres.mul(0.12)).mul(ao)));
        col.addAssign(
          vec3(0.58, 0.78, 0.96)
            .mul(u.uTintBeam)
            .mul(fres.mul(0.36).mul(ao).add(spec.mul(0.46).mul(ridge)).add(frost.mul(0.032).mul(ao)))
        );
        col.addAssign(vec3(0.95, 0.72, 0.28).mul(u.uTintGold).mul(floorBounce));
        col.addAssign(vec3(0.36, 0.80, 1.00).mul(u.uTintCyan).mul(buildRim).mul(0.88));
        col.addAssign(vec3(0.92, 0.82, 1.02).mul(mix(u.uTintBeam, u.uTintPink, 0.35)).mul(roseGlow).mul(0.52));

        col.mulAssign(u.uIntensity.mul(u.uGlobalGlow));
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.56).add(1.0));

        const alpha = clamp(float(0.94).add(fres.mul(0.06)).mul(buildMask).mul(u.uOpacity), 0.0, 1.0).toVar();
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.14);
          alpha.mulAssign(0.40);
        });
        Discard(alpha.lessThan(0.005));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5b. Rose Window 3D Dark Interior Tracery Material (Charcoal-Indigo Lead!)  */
/* Keeps 12 spokes, petal arches, oculus & eyelets razor-sharp against glass  */
/* ========================================================================== */

export function createRoseTraceryMaterial(pieceXformTex = null) {
  return createUniformNodeMaterial(
    {
      name: 'PrismRoseTracery',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 1.0,
      uBuildY: 6.0,
      uIgnite: 0.0,
      uIntensity: 1.0,
      uPieceXform: textureLoad(pieceXformTex ?? getFallbackPieceXformTex())
    },
    (u) => {
      const { vertexNode, vUv, vWorldPos, vNormalW, vViewDir } = buildPieceXformVertex(u, {
        includeNormalView: true,
        includePaletteMode: false
      });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const hDelta = u.uBuildY.sub(vWorldPos.y).toVar();
        Discard(hDelta.lessThan(-0.10));
        const buildMask = smoothstep(-0.10, 0.22, hDelta);

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir).toVar();
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 2.4).toVar();

        const ao = mix(0.25, 1.0, clamp(vUv.x, 0.08, 1.0)).toVar();
        const Lkey = safeNorm3(vec3(0.42, 0.75, 0.52));
        const diff = clamp(dot(N, Lkey), 0.0, 1.0);

        // Deep dark charcoal-indigo Gothic wrought tracery (linear HDR -> dark slate sRGB!)
        const deepLead = vec3(0.007, 0.011, 0.026);
        const litLead = vec3(0.036, 0.052, 0.098);
        const col = mix(deepLead, litLead, diff.mul(0.78).mul(ao)).toVar();
        col.addAssign(vec3(0.14, 0.20, 0.34).mul(fres).mul(0.26).mul(ao));
        // Gentle warm pink-white rim catch during rose ignition without washing out
        col.addAssign(vec3(0.22, 0.16, 0.28).mul(u.uIgnite).mul(float(0.28).add(fres.mul(0.35))));

        col.mulAssign(u.uIntensity.mul(u.uGlobalGlow));
        const alpha = clamp(float(0.98).mul(buildMask).mul(u.uOpacity), 0.0, 1.0).toVar();
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.12);
          alpha.mulAssign(0.38);
        });
        Discard(alpha.lessThan(0.005));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 6. Stained Glass Panel Material (Deep Jewel Voronoi Mosaic Glass!)         */
/* ========================================================================== */

export function createStainedGlassMaterial(pieceXformTex = null) {
  return createUniformNodeMaterial(
    {
      name: 'PrismStainedGlass',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 1.0,
      uBuildY: 6.0,
      uIgnite: 0.0,
      uIntensity: 1.0,
      uRoseCenter: new Vector3(0, 3.22, 0.76),
      uPieceXform: textureLoad(pieceXformTex ?? getFallbackPieceXformTex()),
      uStainedTex: getPrismStainedTexture(),
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1)
    },
    (u) => {
      const { vertexNode, vWorldPos, vNormalW, vViewDir, vPaletteMode } = buildPieceXformVertex(u, {
        includeNormalView: true,
        includePaletteMode: true
      });

      const outputNode = Fn(() => {
        // Sample uStainedTex unconditionally for WGSL uniform control flow (preserves mipmaps)
        const jitterSample = u.uStainedTex.sample(vWorldPos.xz.mul(0.14).add(vec2(0.31, 0.17))).a;
        const cellUv = vWorldPos.xy.mul(7.2).add(vec2(vWorldPos.z.mul(3.0), 0.0)).mul(1.0 / 16.0);
        const mosaic = u.uStainedTex.sample(cellUv).toVar();
        const sparkleSample = u.uStainedTex.sample(
          vWorldPos.xy.mul(0.47).add(vec2(vWorldPos.z.mul(0.25), u.uTime.mul(0.025)))
        ).a;

        Discard(u.uOpacity.lessThanEqual(0.004));

        const buildMask = float(1.0).toVar();
        const buildRim = float(0.0).toVar();
        If(u.uBuildY.lessThan(5.5), () => {
          const jitter = jitterSample.sub(0.5).mul(0.28);
          const hDelta = u.uBuildY.sub(vWorldPos.y.add(jitter)).toVar();
          Discard(hDelta.lessThan(-0.10));
          buildMask.assign(smoothstep(-0.10, 0.24, hDelta));
          buildRim.assign(
            float(1.0)
              .sub(smoothstep(0.0, 0.28, abs(hDelta)))
              .mul(step(u.uBuildY, 5.4))
          );
        });

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 2.0).toVar();

        // Pre-baked crystalline stained-glass Voronoi jewel mosaic (16x16 primary + 32x32 sub-facets!)
        const borderDist = mosaic.r.mul(0.35);
        const cid = mosaic.g.toVar();
        const subFacet = float(0.68).add(mosaic.b.mul(0.46));
        const leadLine = float(1.0).sub(smoothstep(0.012, 0.046, borderDist)).toVar();

        // Deep, jewel-saturated linear HDR stained-glass colours with relative live palette tints
        const cViolet = vec3(0.26, 0.032, 0.88).mul(u.uTintViolet);
        const cMagenta = vec3(0.72, 0.055, 0.58).mul(u.uTintPink);
        const cPink = vec3(0.76, 0.160, 0.66).mul(u.uTintPink);
        const cCyan = vec3(0.030, 0.56, 0.90).mul(u.uTintCyan);
        const cTeal = vec3(0.024, 0.68, 0.38).mul(u.uTintTeal);
        const cLavIce = vec3(0.32, 0.34, 0.82).mul(mix(u.uTintViolet, u.uTintBeam, 0.35));

        const paneCol = vec3(0.0).toVar();
        If(vPaletteMode.lessThan(0.5), () => {
          paneCol.assign(
            select(
              cid.lessThan(0.36),
              cViolet,
              select(cid.lessThan(0.64), cMagenta, select(cid.lessThan(0.84), cPink, cLavIce))
            )
          );
        })
          .ElseIf(vPaletteMode.lessThan(1.5), () => {
            paneCol.assign(
              select(
                cid.lessThan(0.42),
                cTeal,
                select(cid.lessThan(0.70), cCyan, select(cid.lessThan(0.88), cViolet, cLavIce))
              )
            );
          })
          .Else(() => {
            paneCol.assign(
              select(
                cid.lessThan(0.28),
                cLavIce,
                select(
                  cid.lessThan(0.52),
                  cCyan,
                  select(cid.lessThan(0.72), cViolet, select(cid.lessThan(0.88), cPink, cTeal))
                )
              )
            );
          });

        const sparkle = float(0.76).add(sparkleSample.mul(0.36));
        const dRose = length(vWorldPos.sub(u.uRoseCenter));
        const roseGlow = exp(dRose.mul(-1.18)).mul(u.uIgnite);
        const innerGrad = float(0.76).add(smoothstep(0.0, 2.8, vWorldPos.y).mul(0.32));
        const zDepth = mix(0.55, 1.0, smoothstep(-0.90, 0.85, vWorldPos.z));

        const col = paneCol
          .mul(subFacet)
          .mul(innerGrad)
          .mul(zDepth)
          .mul(float(0.74).add(sparkle.mul(0.32)))
          .toVar();
        // Crisp dark cathedral lead cames + delicate frosted crystal sheen
        col.assign(mix(col, vec3(0.014, 0.022, 0.048), leadLine.mul(0.76)));
        col.addAssign(vec3(0.46, 0.64, 0.84).mul(u.uTintBeam).mul(fres.mul(0.24).add(buildRim.mul(0.76))));
        col.addAssign(vec3(0.95, 0.82, 1.04).mul(mix(u.uTintBeam, u.uTintPink, 0.30)).mul(roseGlow).mul(0.42));

        col.mulAssign(u.uIntensity.mul(u.uGlobalGlow));
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.48).add(1.0));

        const baseAlpha = select(vPaletteMode.greaterThan(1.5), float(0.74), float(0.88));
        const alpha = clamp(
          baseAlpha.add(leadLine.mul(0.14)).add(fres.mul(0.08)).mul(buildMask).mul(u.uOpacity),
          0.0,
          1.0
        ).toVar();
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.20);
          alpha.mulAssign(0.45);
        });
        Discard(alpha.lessThan(0.005));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 7. Hero Gothic Rose Window (Razor-crisp dark tracery + luminous petals!)   */
/* ========================================================================== */

export function createRoseWindowMaterial(pieceXformTex = null) {
  return createUniformNodeMaterial(
    {
      name: 'PrismRoseWindow',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 1.0,
      uBuildY: 6.0,
      uIgnite: 0.0,
      uIntensity: 1.0,
      uPieceXform: textureLoad(pieceXformTex ?? getFallbackPieceXformTex()),
      uStainedTex: getPrismStainedTexture(),
      uTintBeam: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1)
    },
    (u) => {
      const { vertexNode, vUv, vWorldPos } = buildPieceXformVertex(u, {
        includeNormalView: false,
        includePaletteMode: false
      });

      const outputNode = Fn(() => {
        const p = vUv.sub(0.5).mul(2.0).toVar();
        // Sample uStainedTex unconditionally for WGSL uniform control flow (preserves mipmaps)
        const shimmerSample = u.uStainedTex.sample(p.mul(0.28).add(vec2(0.0, u.uTime.mul(0.05)))).a;

        Discard(u.uOpacity.lessThanEqual(0.004));

        const hDelta = u.uBuildY.sub(vWorldPos.y).toVar();
        Discard(hDelta.lessThan(-0.10));
        const buildMask = smoothstep(-0.10, 0.22, hDelta);

        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const ang = safeAtan2(p.y, p.x).toVar();
        const sector = float(12.0);
        const angNorm = fract(ang.div(6.2831853).add(1.0)).toVar();
        const aFrac = fract(angNorm.mul(sector)).toVar();
        const aSym = abs(aFrac.sub(0.5)).mul(2.0).toVar(); // 0 at petal centerline, 1 at spoke

        // Bold, unmistakable Gothic Rose Window tracery (aligned with 3D roseLead ribs!)
        const outerRim = smoothstep(0.90, 0.96, r);
        const innerOculusRing = float(1.0).sub(smoothstep(0.024, 0.056, abs(r.sub(0.24))));
        // Pointed lancet petal arch tips around r ~ 0.58..0.80
        const petalArc = abs(r.sub(float(0.58).add(float(0.21).mul(float(1.0).sub(safePow(aSym, 1.35))))));
        const midArchRing = float(1.0).sub(smoothstep(0.022, 0.054, petalArc));
        // 12 crisp radial spokes
        const spokeW = mix(0.068, 0.036, smoothstep(0.22, 0.92, r)).toVar();
        const spoke = float(1.0)
          .sub(smoothstep(spokeW.mul(0.42), spokeW, float(1.0).sub(aSym).mul(r)))
          .mul(step(0.22, r))
          .mul(float(1.0).sub(smoothstep(0.64, 0.74, r)));
        // Outer scalloped rosette eyelets around rim
        const outerCusps = float(1.0)
          .sub(
            smoothstep(
              0.018,
              0.048,
              abs(r.sub(float(0.78).add(cos(aFrac.sub(0.5).mul(6.28318)).mul(0.11))))
            )
          )
          .mul(step(0.64, r));

        const tracery = clamp(
          max(max(outerRim, innerOculusRing), max(max(midArchRing, spoke), outerCusps)),
          0.0,
          1.0
        ).toVar();

        // Clear pink / violet / white stained-glass petals (luminous pastel-rose & lavender!)
        const petalIdx = floor(angNorm.mul(sector)).toVar();
        const alt = mod(petalIdx, 2.0).toVar();
        const pWhite = vec3(0.72, 0.64, 0.78).mul(u.uTintBeam);
        const pPink = vec3(0.76, 0.26, 0.62).mul(u.uTintPink);
        const pViolet = vec3(0.38, 0.18, 0.80).mul(u.uTintViolet);
        const pMagent = vec3(0.68, 0.14, 0.56).mul(u.uTintPink);

        // Inner petals transition cleanly from luminous pearl-white near oculus -> pink/violet tips!
        const petalTipCol = mix(pPink, pViolet, alt.mul(0.62).add(sin(petalIdx.mul(1.57)).mul(0.18)));
        const glass0 = mix(pWhite, petalTipCol, smoothstep(0.28, 0.72, r));
        // Outer rosette lobes glow rich pink-violet & lavender
        const outerCol = mix(pMagent, pViolet, float(0.38).add(float(1.0).sub(alt).mul(0.48)));
        const glass1 = mix(glass0, outerCol, smoothstep(0.66, 0.84, r));
        // Soft petal-center brightening so each individual petal reads like glowing stained glass
        const petalGlow = float(0.80).add(float(1.0).sub(sq(aSym)).mul(0.26));
        const glass2 = glass1.mul(petalGlow);

        // Luminous pale pink-white central oculus medallion
        const oculusMask = float(1.0).sub(smoothstep(0.20, 0.24, r));
        const glass3 = mix(glass2, vec3(0.78, 0.66, 0.78).mul(u.uTintBeam), oculusMask.mul(0.88));

        const shimmer = float(0.93).add(shimmerSample.mul(0.10));
        const glassCol = glass3
          .mul(shimmer)
          .mul(float(0.94).add(u.uIgnite.mul(0.65)))
          .add(vec3(0.95, 0.86, 1.00).mul(u.uTintBeam).mul(exp(r.mul(-2.8))).mul(u.uIgnite).mul(0.75));

        // RAZOR-DARK CHARCOAL-INDIGO lead tracery so every petal & cusp reads starkly!
        const darkLead = vec3(0.008, 0.012, 0.028);
        const col = mix(glassCol, darkLead, tracery.mul(0.96)).toVar();

        col.mulAssign(u.uIntensity.mul(u.uGlobalGlow));
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.48).add(1.0));

        const alpha = clamp(float(0.92).add(tracery.mul(0.08)).mul(buildMask).mul(u.uOpacity), 0.0, 1.0).toVar();
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.16);
          alpha.mulAssign(0.44);
        });
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Floor Glow Pool (Strictly confined inside the inner sanctum circle!)    */
/* ========================================================================== */

export function createFloorPoolMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismFloorPool',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.01,
      uGoldMix: 0.0,
      uRadius: 2.35,
      uIntensity: 1.0,
      uStainedTex: getPrismStainedTexture(),
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz, 'vLocalXZ');

      const outputNode = Fn(() => {
        // Sample uStainedTex unconditionally for WGSL uniform control flow (preserves mipmaps)
        const nSample = u.uStainedTex.sample(
          vLocalXZ.mul(0.10).add(vec2(u.uTime.mul(0.03), u.uTime.mul(-0.02)))
        ).a;

        Discard(cameraPosition.y.lessThan(0.0).or(u.uOpacity.lessThanEqual(0.002)));

        const r = length(vLocalXZ).div(max(u.uRadius, 0.1)).toVar();
        Discard(r.greaterThan(1.02));

        const pool = exp(sq(r).mul(-2.4)).mul(float(1.0).sub(smoothstep(0.14, 1.0, r)));
        const drRim = r.sub(0.78).div(0.15);
        const ringRim = exp(sq(drRim).negate()).mul(0.28);
        const n = nSample.mul(2.0).sub(1.0);
        const caustic = float(0.92).add(n.mul(0.10));

        const iceCol = vec3(0.42, 0.68, 0.95).mul(mix(u.uTintCyan, u.uTintBeam, 0.40));
        const goldCol = vec3(0.95, 0.56, 0.12).mul(u.uTintGold);
        const col = mix(iceCol, goldCol, clamp(u.uGoldMix, 0.0, 1.0)).toVar();

        const energy = pool.mul(0.88).add(ringRim).mul(caustic).mul(u.uOpacity).toVar();
        col.mulAssign(energy.mul(u.uIntensity).mul(u.uGlobalGlow));

        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.52).add(1.0));

        const alpha = clamp(energy.mul(0.82), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. Floor Rainbow Caustic Streaks (f09-f29+)                                */
/* Crisp saturated rainbow beams radiating OUTSIDE the rune circle rim!       */
/* ========================================================================== */

export function createFloorCausticsMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismFloorCaustics',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.01,
      uRadius: 8.8,
      uIntensity: 1.0,
      uStainedTex: getPrismStainedTexture(),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz, 'vLocalXZ');

      const outputNode = Fn(() => {
        const dist = length(vLocalXZ);
        const r = dist.div(max(u.uRadius, 0.1)).toVar();
        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();
        // Sample uStainedTex unconditionally for WGSL uniform control flow (preserves mipmaps)
        const cnSample = u.uStainedTex.sample(
          vec2(ang.mul(0.65), r.mul(0.22).sub(u.uTime.mul(0.05)))
        ).a;

        Discard(cameraPosition.y.lessThan(0.0).or(u.uOpacity.lessThanEqual(0.002)));
        Discard(r.lessThan(0.36).or(r.greaterThan(1.02)));

        // 18 crisp prismatic rainbow beams radiating outward from the rune ring rim (4.2m..8.5m)
        const rotAng = ang.add(u.uTime.mul(0.045));
        const wedgeCount = float(18.0);
        const rotCycles = rotAng.div(6.2831853).add(1.0).toVar();
        const wPhase = fract(rotCycles.mul(wedgeCount)).toVar();

        // Clear dark obsidian shadow channels between stained-glass caustic beams!
        const wedgeMask = smoothstep(0.14, 0.30, wPhase).mul(
          float(1.0).sub(smoothstep(0.70, 0.86, wPhase))
        );
        const wedgeIdx = floor(fract(rotCycles).mul(wedgeCount));
        const lenVar = float(0.80).add(hash11(wedgeIdx.mul(7.31).add(1.9)).mul(0.22)).toVar();

        // Radial mask: starts cleanly at outer rune rim (r ~ 0.44), peaks outside rim!
        const radialIn = smoothstep(0.40, 0.56, r);
        const radialOut = float(1.0).sub(smoothstep(lenVar.mul(0.60), lenVar.mul(1.00), r));

        // Keep front medallion center clear & legible
        const cn = cnSample.mul(2.0).sub(1.0);
        const causticNoise = float(0.86).add(cn.mul(0.18));

        // Rich saturated rainbow spectrum (balanced luminance so green/cyan don't wash out red/orange/violet)
        const hueT = clamp(wPhase.sub(0.16).div(0.68), 0.0, 1.0);
        const prismCol = prismSpectrumTinted(
          float(1.0).sub(hueT),
          u.uTintCyan,
          u.uTintViolet,
          u.uTintPink,
          u.uTintTeal,
          u.uTintGold
        ).mul(vec3(1.08, 0.86, 1.04));

        const energy = wedgeMask.mul(radialIn).mul(radialOut).mul(causticNoise).toVar();
        const col = prismCol.mul(energy).mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow).mul(0.84).toVar();

        // Strict HDR rolloff so rays stay rich saturated rainbow on dark midnight marble!
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.48).add(1.0));

        const alpha = clamp(energy.mul(u.uOpacity).mul(0.90), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 10. Rose Window Starburst Flare (f18-f24)                                  */
/* Tight blazing white core + crisp spiky 12-point star — ZERO screen wash!   */
/* ========================================================================== */

const evalSpikeFold = /*@__PURE__*/ Fn(([da, r, len, width]) => {
  const safeLen = max(float(len), 0.01).toVar();
  const t = clamp(float(r).div(safeLen), 0.0, 1.0);
  const w = float(width).mul(safePow(float(1.0).sub(t), 1.55)).add(0.003).toVar();
  return float(1.0)
    .sub(smoothstep(w.mul(0.12), w, da))
    .mul(float(1.0).sub(smoothstep(safeLen.mul(0.04), safeLen, r)));
});

export function createRoseFlareMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismRoseFlare',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.01,
      uBurst: 0.0,
      uIntensity: 1.0,
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const ang = safeAtan2(p.y, p.x).toVar();

        // Compact blazing white star core localized tightly over the rose window!
        const coreR = mix(0.14, 0.28, u.uBurst);
        const core = exp(sq(r.div(coreR)).negate()).mul(1.75).toVar();
        const innerHalo = exp(r.mul(-5.2)).mul(0.44);

        // 16 razor-crisp contained crystalline star needles via O(1) modular angle folding (8 major + 8 minor)
        const STEP8 = 6.2831853 / 8.0;
        const HALF_STEP8 = 6.2831853 / 16.0;
        const aRel = ang.sub(0.06).toVar();
        const daMajor = abs(fract(aRel.div(STEP8).add(0.5)).sub(0.5)).mul(STEP8);
        const daMinor = abs(fract(aRel.sub(HALF_STEP8).div(STEP8).add(0.5)).sub(0.5)).mul(STEP8);
        const burstLen = float(0.76).add(u.uBurst.mul(0.24)).toVar();
        const burstWid = float(0.86).add(u.uBurst.mul(0.30)).toVar();
        const spikes = max(
          evalSpikeFold(daMajor, r, burstLen.mul(0.94), burstWid.mul(0.056)),
          evalSpikeFold(daMinor, r, burstLen.mul(0.52), burstWid.mul(0.028))
        ).toVar();
        const anam = exp(abs(p.y).mul(-24.0))
          .mul(float(1.0).sub(smoothstep(0.04, 0.82, abs(p.x))))
          .mul(0.36)
          .toVar();

        // Crisp jagged white crystalline shatter-flower petals at peak burst f23 (strictly inside rose zone!)
        const jagged = float(0.62).add(
          sin(ang.mul(12.0).add(0.4))
            .mul(cos(ang.mul(6.0).sub(u.uTime.mul(2.2))))
            .mul(0.38)
        );
        const burstCorona = float(1.0)
          .sub(smoothstep(0.16, 0.68, r.div(max(jagged, 0.34))))
          .mul(u.uBurst)
          .mul(1.15)
          .toVar();

        // Pure blazing white star center with subtle warm-prismatic tips
        const rayTint = mix(
          vec3(1.02, 0.98, 1.06).mul(u.uTintBeam),
          prismSpectrumTinted(
            fract(ang.div(6.2831853).mul(2.0).add(0.25)),
            u.uTintCyan,
            u.uTintViolet,
            u.uTintPink,
            u.uTintTeal,
            u.uTintGold
          ).mul(vec3(1.08, 0.86, 1.06)),
          smoothstep(0.16, 0.72, r).mul(0.26)
        );
        const col = rayTint
          .mul(spikes.mul(1.24).add(innerHalo).add(anam))
          .add(vec3(1.12, 1.06, 1.14).mul(u.uTintBeam).mul(core.add(burstCorona)))
          .toVar();

        const edgeFade = float(1.0).sub(smoothstep(0.56, 0.98, r)).toVar();
        col.mulAssign(edgeFade.mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow));
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.06);
        });

        // Controlled HDR cap lets flare bloom crisply over the rose window without washing the sky!
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.52).add(1.0));

        const alpha = clamp(
          core.mul(0.85).add(spikes.mul(0.85)).add(burstCorona).add(anam).mul(edgeFade).mul(u.uOpacity),
          0.0,
          1.0
        ).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 11. Volumetric Prismatic God Rays (f18-f29+)                               */
/* Dramatic long rainbow light shafts bursting 360 deg from the Rose Window   */
/* ========================================================================== */

export function createGodRaysMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismGodRays',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.01,
      uReach: 0.98,
      uIntensity: 1.0,
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(u.uReach.lessThanEqual(0.005)));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.lessThan(0.015).or(r.greaterThan(1.0)));

        const ang = safeAtan2(p.y, p.x).toVar();

        // 14 narrow prismatic stained-glass shafts radiating cleanly out through the rose window
        const rot = ang.add(u.uTime.mul(0.025)).toVar();
        const ray14 = safePow(cos(rot.mul(14.0)).mul(0.5).add(0.5), 4.4);
        const ray8 = safePow(sin(rot.mul(8.0).add(0.5)).mul(0.5).add(0.5), 4.0).mul(0.55);
        const shimmer = float(0.86)
          .add(sin(ang.mul(5.0).add(u.uTime.mul(1.4))).mul(0.10))
          .add(cos(ang.mul(11.0).sub(u.uTime.mul(1.9))).mul(0.06));

        const beams = ray14.mul(1.15).add(ray8).mul(shimmer);

        // Contained radial decay: vivid shafts around the cathedral, cleanly zero before mannequins!
        const reachSafe = max(u.uReach, 0.005).toVar();
        const radial = smoothstep(0.02, 0.10, r)
          .mul(exp(r.mul(-1.48)))
          .mul(float(1.0).sub(smoothstep(reachSafe.mul(0.36), reachSafe, r)));
        // Trim horizontal & downward streaks so they stay contained around the cathedral silhouette
        const sideTrim = mix(0.62, 1.0, smoothstep(0.0, 0.58, abs(sin(ang))));
        const downTrim = mix(0.55, 1.0, smoothstep(-0.78, 0.12, p.y));

        // Balanced warm-prismatic spectrum (gold/pink/violet/cyan — NO green-white sky wash!)
        const hue = fract(ang.div(6.2831853).mul(2.0).add(0.24));
        const spec = prismSpectrumTinted(
          hue,
          u.uTintCyan,
          u.uTintViolet,
          u.uTintPink,
          u.uTintTeal,
          u.uTintGold
        ).mul(vec3(1.14, 0.78, 1.02));
        const rayCol = mix(spec, vec3(1.00, 0.94, 1.00).mul(u.uTintBeam), exp(r.mul(-4.4)).mul(0.58));

        const energy = beams.mul(radial).mul(sideTrim).mul(downTrim).mul(u.uOpacity).toVar();
        const col = rayCol.mul(energy).mul(u.uIntensity).mul(u.uGlobalGlow).mul(1.06).toVar();
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.06);
        });

        // Strict HDR cap preserves crisp rainbow shafts against dark sky!
        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.78).add(1.0));

        const alpha = clamp(energy, 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 12. Rainbow Sparkle & Bokeh Dust Cloud (f22-f29+)                          */
/* ========================================================================== */

export function createRainbowDustMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'PrismRainbowDust',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uElapsed: 0.5,
      uSpeed: 1.0,
      uGlobalSize: 1.0,
      uOpacity: 0.01,
      uIntensity: 1.0,
      uTintBeam: new Vector3(1, 1, 1),
      uTintCyan: new Vector3(1, 1, 1),
      uTintViolet: new Vector3(1, 1, 1),
      uTintPink: new Vector3(1, 1, 1),
      uTintTeal: new Vector3(1, 1, 1),
      uTintGold: new Vector3(1, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vAlpha = varyingProperty('float', 'vAlpha');
      const vHue = varyingProperty('float', 'vHue');
      const vSparkle = varyingProperty('float', 'vSparkle');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4'); // x = delay, y = life, z = size, w = hue

        vUv.assign(uv());
        vHue.assign(aParams.w);
        vAlpha.assign(0.0);
        vSparkle.assign(0.0);

        const age = u.uElapsed.sub(aParams.x).toVar();
        const life = max(aParams.y, 0.01);
        const uLife = age.div(life).toVar();

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThan(0.0).and(uLife.lessThan(1.0)), () => {
          const drag = float(0.58);
          const dtEff = float(1.0).sub(exp(drag.negate().mul(age).mul(u.uSpeed))).div(drag);
          const swirl = age.mul(1.25).add(aParams.w.mul(25.0)).toVar();
          const localPos = aStart
            .add(aVel.mul(dtEff))
            .add(
              vec3(
                sin(swirl).mul(0.07).mul(age),
                sq(age).mul(-0.14 * 0.32).add(cos(swirl.mul(0.85)).mul(0.05).mul(age)),
                0.0
              )
            );

          const worldCenter = modelWorldMatrix.mul(vec4(localPos, 1.0));
          const viewCenter = cameraViewMatrix.mul(worldCenter);

          const fadeIn = smoothstep(0.0, 0.09, uLife);
          const fadeOut = float(1.0).sub(smoothstep(0.58, 1.0, uLife));
          const twinkle = float(0.74).add(
            sin(age.mul(float(6.0).add(aParams.w.mul(10.0))).add(aParams.w.mul(41.0))).mul(0.26)
          );

          vAlpha.assign(fadeIn.mul(fadeOut).mul(twinkle));
          vSparkle.assign(fract(aParams.w.mul(13.37)));

          const sz = aParams.z.mul(u.uGlobalSize).mul(float(0.78).add(sin(uLife.mul(3.14159)).mul(0.38)));
          const viewPos = viewCenter.xyz.add(vec3(positionGeometry.xy.mul(sz), 0.0));
          clipPos.assign(cameraProjectionMatrix.mul(vec4(viewPos, 1.0)));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        const a = vAlpha.mul(u.uOpacity).toVar();
        Discard(a.lessThanEqual(0.004));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        // Crisp, tiny jewel rainbow bokeh pearls & pinprick sparkles (dark sky reads clearly between!)
        const disc = float(1.0).sub(smoothstep(0.40, 0.92, r));
        const core = exp(sq(r).mul(-7.2)).toVar();
        const crossGlint = exp(abs(p.x).mul(-18.0))
          .mul(exp(abs(p.y).mul(-4.5)))
          .add(exp(abs(p.y).mul(-18.0)).mul(exp(abs(p.x).mul(-4.5))))
          .mul(step(0.66, vSparkle))
          .mul(0.42)
          .toVar();

        // Rich jewel spectrum (damp green slightly so overlapping bokeh stays vibrant rainbow, not white-green!)
        const hueCol = spectralHue(vHue)
          .mul(spectralTint(vHue, u.uTintCyan, u.uTintViolet, u.uTintPink, u.uTintTeal, u.uTintGold))
          .mul(vec3(1.14, 0.80, 1.06));
        const col = mix(
          hueCol.mul(1.08),
          vec3(1.04, 0.98, 0.94).mul(u.uTintBeam),
          core.mul(0.34).add(crossGlint.mul(0.46))
        ).toVar();

        const energy = disc.mul(0.58).add(core.mul(0.72)).add(crossGlint).mul(a).toVar();
        col.mulAssign(energy.mul(u.uIntensity).mul(u.uGlobalGlow));
        If(cameraPosition.y.lessThan(0.0), () => {
          col.mulAssign(0.10);
        });

        const pk = max(col.r, max(col.g, col.b));
        col.divAssign(pk.mul(0.72).add(1.0));

        Discard(energy.lessThan(0.004));
        return vec4(col, clamp(energy, 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}
