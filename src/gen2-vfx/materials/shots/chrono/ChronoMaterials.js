import {
  AdditiveBlending,
  Color,
  DoubleSide,
  FrontSide,
  NormalBlending,
  Vector2,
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
  fract,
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
  positionLocal,
  normalLocal,
  modelWorldMatrix,
  cameraViewMatrix,
  cameraProjectionMatrix,
  cameraPosition
} from 'three/tsl';
import { safeNorm3, safeNorm2, safePow, safeAtan2, sq } from '../../../shaders/tsl/safe.js';
import { snoise3, snoise01, ridged } from '../../../shaders/tsl/noise.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

/* ========================================================================== */
/* Shared TSL Vertex Helpers                                                  */
/* ========================================================================== */

/**
 * Full-screen quad vertex node for screen-space Chrono overlays.
 * Uses NDC Z = 0.001 for WebGPU [0, 1] clip depth (replacing WebGL -0.999).
 */
function buildScreenQuadVertex() {
  const vUv = varyingProperty('vec2', 'vUv');
  const vertexNode = Fn(() => {
    vUv.assign(uv());
    return vec4(positionGeometry.xy.mul(2.0), 0.001, 1.0);
  })();
  return { vertexNode, vUv };
}

/**
 * Camera-facing view-space billboard centered at local origin (0, 0, 0),
 * scaled in view XY by `u.uSize`.
 */
function buildCenterBillboardVertex(u) {
  const vUv = varyingProperty('vec2', 'vUv');
  const vertexNode = Fn(() => {
    vUv.assign(uv());
    const mvCenter = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)));
    const viewPos = vec4(mvCenter.xy.add(positionGeometry.xy.mul(u.uSize)), mvCenter.z, 1.0);
    return cameraProjectionMatrix.mul(viewPos);
  })();
  return { vertexNode, vUv };
}

/**
 * Standard non-instanced world-space varyings matching GLSL
 * `mat3(modelMatrix) * normal` (including non-uniform scales).
 */
function buildWorldVaryings({ includeUv = true, includeLocalPos = false, includeWorldPos = false } = {}) {
  const wp = modelWorldMatrix.mul(vec4(positionLocal, 1.0));
  const out = {
    vNormalW: varying(safeNorm3(modelWorldMatrix.mul(vec4(normalLocal, 0.0)).xyz), 'vNormalW'),
    vViewDir: varying(safeNorm3(cameraPosition.sub(wp.xyz)), 'vViewDir')
  };
  if (includeUv) out.vUv = varying(uv(), 'vUv');
  if (includeLocalPos) out.vLocalPos = varying(positionLocal, 'vLocalPos');
  if (includeWorldPos) out.vWorldPos = varying(wp.xyz, 'vWorldPos');
  return out;
}

/* ========================================================================== */
/* 1. Golden Translucent Clock Dials & Hands (f02–f22)                        */
/* ========================================================================== */

export function createClockDialMaterial(texture, phase = 0) {
  return createUniformNodeMaterial(
    {
      name: 'ChronoClockDial',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uMap: texture,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uHotCore: 0.0,
      uPhase: phase,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe49a')
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        // Sample mipmapped CanvasTexture unconditionally before any Discard (WGSL uniformity).
        const tex = u.uMap.sample(vUv).toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();

        // Subtle soft antique-gold aura along teeth & glowing center hub
        const rimGlow = exp(sq(r.sub(0.89).div(0.075)).negate()).mul(0.08).toVar();
        const hubGlow = exp(sq(r.div(0.22)).negate())
          .mul(float(0.04).add(u.uHotCore.mul(0.42)))
          .toVar();

        const mask = tex.a;
        Discard(mask.lessThan(0.01).and(rimGlow.add(hubGlow).lessThan(0.012)));

        const ang = safeAtan2(p.y, p.x);
        const sheen = sin(ang.mul(2.0).add(u.uTime.mul(2.2)).add(u.uPhase)).mul(0.14).add(0.88);

        // Rich antique brass/gold (kept below whiteout threshold so numerals stay razor-crisp!)
        const strokeCol = mix(
          u.uColorGold.mul(0.88),
          u.uColorBright,
          clamp(tex.r.mul(0.35).add(u.uHotCore.mul(0.30)), 0.0, 0.72)
        );
        const col0 = strokeCol
          .mul(mask)
          .mul(float(0.86).add(u.uHotCore.mul(0.26)))
          .mul(sheen)
          .add(u.uColorGold.mul(rimGlow))
          .add(mix(u.uColorGold, u.uColorBright, 0.48).mul(hubGlow));

        const col = min(col0.mul(u.uIntensity), vec3(1.55));
        const alpha = clamp(max(mask, rimGlow.add(hubGlow).mul(0.85)).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Horizontal 3D Gear Ring Rim Wall (fine continuous antique brass teeth)  */
/* ========================================================================== */

export function createGearRimMaterial(teeth = 88) {
  return createUniformNodeMaterial(
    {
      name: 'ChronoGearRim',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uTeeth: teeth,
      uSparkle: 0.0,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe49a')
    },
    (u) => {
      const { vUv, vNormalW, vViewDir } = buildWorldVaryings({ includeUv: true });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        // Fine watchmaker gear teeth + solid top/bottom gold rim fillets
        const toothWave = fract(vUv.x.mul(u.uTeeth)).toVar();
        const tooth = smoothstep(0.18, 0.28, toothWave)
          .mul(float(1.0).sub(smoothstep(0.68, 0.78, toothWave)))
          .toVar();
        const topBand = float(1.0).sub(smoothstep(0.0, 0.28, abs(vUv.y.sub(0.86))));
        const botBand = float(1.0).sub(smoothstep(0.0, 0.28, abs(vUv.y.sub(0.14))));
        const mask = clamp(max(tooth.mul(0.82), max(topBand, botBand).mul(0.72)), 0.0, 1.0).toVar();

        const ndv = abs(dot(safeNorm3(vNormalW), safeNorm3(vViewDir)));
        const glint = safePow(float(1.0).sub(ndv), 1.3).mul(0.45).add(0.70);
        const grain = snoise01(vec3(vUv.x.mul(56.0), vUv.y.mul(8.0), u.uTime.mul(3.2)));
        const spark = smoothstep(0.70, 0.94, grain).mul(u.uSparkle).mul(0.95).toVar();

        const baseCol = mix(
          u.uColorGold,
          u.uColorBright,
          clamp(tooth.mul(0.35).add(spark.mul(0.75)), 0.0, 0.85)
        );
        const col = min(baseCol.mul(mask.mul(0.85).mul(glint).add(spark)).mul(u.uIntensity), vec3(1.50));

        const alpha = clamp(mask.mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Floor Gold Ring Pulse (f05-f12) + Under-Tile Golden Cracks (f12-f23)    */
/* ========================================================================== */

export function createFloorRingPulseMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoFloorRingPulse',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uPulseRadius: 0.0,
      uPulseOpacity: 0.0,
      uCrackOpacity: 0.0,
      uIntensity: 1.0,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe49a')
    },
    (u) => {
      const vLocalXZ = varying(positionLocal.xz, 'vLocalXZ');

      const outputNode = Fn(() => {
        Discard(u.uPulseOpacity.lessThanEqual(0.002).and(u.uCrackOpacity.lessThanEqual(0.002)));

        const r = length(vLocalXZ).toVar();
        Discard(r.greaterThan(5.35));
        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();

        const col = vec3(0.0).toVar();

        /* ---- Phase A: Crisp Expanding Golden Floor Ring Pulse (f05-f12) ---- */
        If(u.uPulseOpacity.greaterThan(0.002).and(u.uPulseRadius.greaterThan(0.1)), () => {
          const dr = r.sub(u.uPulseRadius).toVar();
          const coreLine = exp(sq(dr.div(0.055)).negate());
          const midHalo = exp(sq(dr.div(0.19)).negate()).toVar();
          const innerRing = exp(sq(r.sub(u.uPulseRadius.mul(0.87)).div(0.048)).negate()).mul(0.55).toVar();
          const outerRing = exp(sq(r.sub(u.uPulseRadius.add(0.22)).div(0.040)).negate()).mul(0.32);

          // Swirling golden filaments tightly hugging the expanding ring band
          const swirl = snoise3(vec3(cos(ang).mul(3.2), sin(ang).mul(3.2), u.uTime.mul(2.0)))
            .mul(0.24)
            .add(0.80);
          const streakArcs = smoothstep(
            0.35,
            0.88,
            snoise01(vec3(ang.mul(3.0).add(u.uTime.mul(1.5)), r.mul(2.5), 1.7))
          ).mul(midHalo);

          const pCol = u.uColorGold
            .mul(midHalo.mul(0.78).add(innerRing.mul(0.75)).add(outerRing.mul(0.55)).add(streakArcs.mul(0.45)))
            .add(u.uColorBright.mul(coreLine.mul(0.92).add(innerRing.mul(0.35))));
          col.addAssign(pCol.mul(swirl).mul(u.uPulseOpacity));
        });

        /* ---- Phase B: Warm Golden Light Leaking Under the Lifted Hex Ring (f12-f23) ---- */
        If(u.uCrackOpacity.greaterThan(0.002), () => {
          // Strictly localized under the 12 hexagonal tiles (r ~ 2.35..4.15 m); center stays dark!
          const bandOuter = exp(sq(r.sub(3.68).div(0.42)).negate());
          const bandInner = exp(sq(r.sub(2.48).div(0.26)).negate());
          const band = max(bandOuter.mul(0.92), bandInner.mul(0.65));

          // Organic energy hotspots leaking between the 12 lifted tiles
          const seam12 = safePow(abs(cos(ang.mul(6.0))), 4.0);
          const n1 = snoise01(vec3(vLocalXZ.mul(1.05), u.uTime.mul(0.55)));
          const hotSpots = smoothstep(0.32, 0.86, n1.mul(0.65).add(seam12.mul(0.45)));

          const floorGlow = band.mul(float(0.34).add(hotSpots.mul(0.78))).toVar();
          const cCol = mix(u.uColorGold, u.uColorBright, smoothstep(0.50, 1.05, floorGlow));
          col.addAssign(cCol.mul(floorGlow).mul(0.96).mul(u.uCrackOpacity));
        });

        col.assign(min(col.mul(u.uIntensity), vec3(1.55)));
        const lum = max(col.r, max(col.g, col.b)).toVar();
        Discard(lum.lessThan(0.004));

        return vec4(col.mul(u.uGlobalGlow), clamp(lum, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 4a. World-Space Freeze Star Burst at Dummy (f10–f11)                       */
/* ========================================================================== */

export function createFreezeBurstMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoFreezeBurst',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uSize: new Vector2(3.6, 3.6),
      uProgress: 0.0,
      uOpacity: 0.0,
      uColorCore: new Color('#eef7ff'),
      uColorCyan: new Color('#6ce4ff')
    },
    (u) => {
      const { vertexNode, vUv } = buildCenterBillboardVertex(u);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));
        const ang = safeAtan2(p.y, p.x).toVar();

        // 22 sharp feathery white-silver spikes bursting radially from behind the dummy
        const spike1 = cos(ang.mul(22.0).add(0.35)).mul(0.5).add(0.5).toVar();
        const spike2 = cos(ang.mul(13.0).sub(1.1)).mul(0.5).add(0.5);
        const jitter = snoise01(vec3(cos(ang).mul(4.5), sin(ang).mul(4.5), 2.7));
        const rayLen = float(0.38)
          .add(
            float(0.56)
              .mul(safePow(spike1, 1.6).mul(0.65).add(safePow(spike2, 2.0).mul(0.35)))
              .mul(float(0.76).add(jitter.mul(0.34)))
          )
          .toVar();

        const innerEdge = u.uProgress.mul(0.25);
        const innerHole = smoothstep(innerEdge, innerEdge.add(0.14), r);
        const radialFade = float(1.0).sub(smoothstep(rayLen.mul(0.10), rayLen, r));
        const sharpTips = safePow(max(0.0, float(1.0).sub(r.div(max(rayLen, 0.05)))), 0.62);
        const streakDetail = smoothstep(0.22, 0.85, spike1).mul(0.42).add(0.68);

        const shape = radialFade
          .mul(sharpTips)
          .mul(streakDetail)
          .mul(mix(1.0, innerHole, smoothstep(0.28, 0.80, u.uProgress)));
        const coreHalo = exp(sq(r.div(0.24)).negate())
          .mul(float(1.0).sub(u.uProgress.mul(0.6)))
          .mul(0.55);

        const intensity = clamp(shape.mul(0.95).add(coreHalo), 0.0, 1.25).toVar();
        Discard(intensity.lessThan(0.01));

        const baseCol = mix(u.uColorCyan, u.uColorCore, smoothstep(0.18, 0.72, intensity));
        const col = min(baseCol.mul(intensity).mul(1.05), vec3(1.22));

        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), clamp(intensity.mul(u.uOpacity), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4b. Screen-Space Time-Stop Radial Streaks & Subtle Desaturation Veil       */
/* Strictly ignores planar reflection pass (cameraPosition.y < 0)             */
/* ========================================================================== */

export function createFreezeStreakWaveMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoFreezeStreakWave',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uInnerR: 0.22,
      uOuterR: 0.95,
      uOpacity: 0.0,
      uCenterUv: new Vector2(0.5, 0.48),
      uColorCore: new Color('#dce6f0'),
      uColorTint: new Color('#8ea8bc')
    },
    (u) => {
      const { vertexNode, vUv } = buildScreenQuadVertex();

      const outputNode = Fn(() => {
        Discard(cameraPosition.y.lessThan(0.0).or(u.uOpacity.lessThanEqual(0.002)));

        const d = vUv.sub(u.uCenterUv);
        const p = vec2(d.x.mul(1.7778), d.y).toVar();
        const r = length(p).toVar();
        const ang = safeAtan2(p.y, p.x).toVar();

        // Sleek fine peripheral radial time-stop streaks (feathered, never heavy bars)
        const s1 = cos(ang.mul(44.0).add(0.25)).mul(0.5).add(0.5);
        const s2 = cos(ang.mul(27.0).sub(1.2)).mul(0.5).add(0.5);
        const s3 = snoise01(vec3(cos(ang).mul(9.5), sin(ang).mul(9.5), 4.1));
        const spikes = safePow(s1, 1.8)
          .mul(0.50)
          .add(safePow(s2, 2.2).mul(0.30))
          .add(s3.mul(0.30))
          .toVar();

        const innerJitter = u.uInnerR.add(float(1.0).sub(spikes).mul(0.20)).toVar();
        const outerJitter = u.uOuterR.add(spikes.mul(0.24)).toVar();
        const ringIn = smoothstep(innerJitter.sub(0.10), innerJitter.add(0.22), r);
        const ringOut = float(1.0).sub(smoothstep(outerJitter.sub(0.24), outerJitter.add(0.10), r));

        const mask = ringIn.mul(ringOut).mul(smoothstep(0.14, 0.88, spikes)).toVar();
        Discard(mask.lessThan(0.01));

        // Restrained peripheral silver-white streaks (<= 0.72 HDR -> never washes white!)
        const baseCol = mix(u.uColorTint, u.uColorCore, smoothstep(0.32, 0.92, spikes));
        const col = min(baseCol.mul(mask).mul(0.72).mul(u.uOpacity), vec3(0.75));

        return vec4(col.mul(u.uGlobalGlow), clamp(mask.mul(u.uOpacity).mul(0.80), 0.0, 0.80));
      })();

      return { vertexNode, outputNode };
    }
  );
}

export function createFreezeDesatVeilMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoFreezeDesatVeil',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uCenterUv: new Vector2(0.5, 0.48),
      uColorSlate: new Color('#242c38')
    },
    (u) => {
      const { vertexNode, vUv } = buildScreenQuadVertex();

      const outputNode = Fn(() => {
        Discard(cameraPosition.y.lessThan(0.0).or(u.uOpacity.lessThanEqual(0.002)));

        const d = vUv.sub(u.uCenterUv).mul(vec2(1.7778, 1.0));
        const r = length(d);
        const vig = mix(0.45, 1.0, smoothstep(0.22, 0.95, r));
        const alpha = clamp(u.uOpacity.mul(vig), 0.0, 0.22);
        return vec4(u.uColorSlate, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4c. LAYER.DISTORTION Time-Ripple Shock Ring (f10-f13)                      */
/* ========================================================================== */

export function createTimeDistortionMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoTimeDistortion',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uStrength: 0.0
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        Discard(u.uStrength.lessThanEqual(0.002));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const ring = exp(sq(r.sub(0.72).div(0.16)).negate()).toVar();
        const dir = safeNorm2(p);
        const offset = dir.mul(ring).mul(u.uStrength).mul(0.45);
        // Preserves exact WebGL baseline channel layout (B = 0.0, G > 0.5 for +Y screen-up).
        return vec4(
          float(0.5).add(offset.x),
          float(0.5).add(offset.y),
          0.0,
          clamp(ring.mul(u.uStrength), 0.0, 1.0)
        );
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Fractured Hexagonal Floor Slabs (Dark Polished Obsidian + Gold Edges)   */
/* ========================================================================== */

export function createHexSlabMaterial(marbleTex) {
  return createUniformNodeMaterial(
    {
      name: 'ChronoHexSlab',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uMarbleMap: marbleTex,
      uCenter: new Vector3(),
      uGoldEdge: 1.0,
      uUnderGlow: 1.0,
      uOverheadLight: 1.0,
      uOpacity: 1.0,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe49a'),
      uRetintCyan: new Vector3(0, 1, 1)
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vNormalL = varyingProperty('vec3', 'vNormalL');
      const vLocalPos = varyingProperty('vec3', 'vLocalPos');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vSeed = varyingProperty('float', 'vSeed');

      // Custom vertexNode preserves pre-instance local position/normal, per-instance
      // `instanceIndex` hash seed, and exact `mat3(modelMatrix * instanceMatrix) * normal`.
      const vertexNode = Fn((_, builder) => {
        const obj = builder.object;
        const isInstanced = Boolean(
          obj && obj.isInstancedMesh && obj.instanceMatrix && obj.instanceMatrix.isInstancedBufferAttribute
        );

        vLocalPos.assign(positionGeometry);
        vNormalL.assign(normalGeometry);

        let wp;
        let wn;
        if (isInstanced) {
          const matrices = obj.instanceMatrix;
          const instMat = buffer(matrices.array, 'mat4', Math.max(matrices.count, 1)).element(instanceIndex);
          const instPos = instMat.mul(vec4(positionGeometry, 1.0));
          wp = modelWorldMatrix.mul(instPos).toVar();
          const instNorm = instMat.mul(vec4(normalGeometry, 0.0)).xyz;
          wn = modelWorldMatrix.mul(vec4(instNorm, 0.0)).xyz;
          vSeed.assign(fract(sin(float(instanceIndex).mul(127.1).add(311.7)).mul(43758.5453)));
        } else {
          wp = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
          wn = modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz;
          vSeed.assign(0.5);
        }

        vWorldPos.assign(wp.xyz);
        vNormalW.assign(safeNorm3(wn));
        vViewDir.assign(safeNorm3(cameraPosition.sub(wp.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(wp));
      })();

      const outputNode = Fn(() => {
        // Sample mipmapped CanvasTexture unconditionally before Discard (WGSL uniformity).
        const mUv = vLocalPos.xz.mul(0.58).add(vec2(vSeed.mul(1.73), vSeed.mul(3.19)));
        const marbleSrgb = u.uMarbleMap.sample(mUv).rgb.toVar();

        Discard(u.uOpacity.lessThanEqual(0.005));

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir).toVar();
        const L = safeNorm3(u.uLightDir);

        // Convert to true dark linear obsidian-slate with crisp pale veins
        const marbleLin = marbleSrgb.mul(marbleSrgb);
        const vein = smoothstep(0.022, 0.088, marbleLin.b);

        const isTop = smoothstep(0.55, 0.88, vNormalL.y).toVar();
        const isSide = float(1.0).sub(isTop).toVar();

        const radXZ = length(vLocalPos.xz);
        const topRim = smoothstep(0.84, 0.96, radXZ).mul(isTop);
        const sideBottom = float(1.0).sub(smoothstep(-0.49, -0.08, vLocalPos.y)).mul(isSide).toVar();
        const sideTopLip = smoothstep(0.36, 0.49, vLocalPos.y).mul(isSide).toVar();

        // Deep dark polished obsidian-marble with crisp mineral veins on top face
        const darkStone = vec3(0.015, 0.019, 0.027).add(vec3(0.14, 0.15, 0.17).mul(vein).mul(isTop));
        const baseCol = mix(vec3(0.008, 0.010, 0.014), darkStone, isTop).toVar();

        const ndl = max(dot(N, L), 0.0);
        const lit = baseCol.mul(float(0.45).add(ndl.mul(0.85))).toVar();

        // Warm golden overhead specular bounce from the clockwork / hourglass at (0, 3.3, 0)
        const toClock = u.uCenter.add(vec3(0.0, 3.3, 0.0)).sub(vWorldPos).toVar();
        const dClock = max(length(toClock), 0.25).toVar();
        const Lc = toClock.div(dClock).toVar();
        const ndc = max(dot(N, Lc), 0.0);
        const Hc = safeNorm3(Lc.add(V));
        const spec = safePow(max(dot(N, Hc), 0.0), 16.0);
        const clockAtten = float(1.0).div(float(1.0).add(sq(dClock).mul(0.065)));
        lit.addAssign(
          u.uColorGold
            .mul(baseCol.mul(1.45).mul(ndc).add(vec3(0.32).mul(spec).mul(isTop)))
            .mul(clockAtten)
            .mul(u.uOverheadLight)
        );

        // Subtle cool cyan rim reflection facing the levitating cyan dummy
        const toDummy = u.uCenter.add(vec3(0.0, 1.35, 0.0)).sub(vWorldPos).toVar();
        const dDummy = max(length(toDummy), 0.35).toVar();
        const ndDum = max(dot(N, toDummy.div(dDummy)), 0.0);
        lit.addAssign(
          retint(vec3(0.02, 0.22, 0.30), u.uRetintCyan)
            .mul(ndDum)
            .mul(float(1.0).div(float(1.0).add(sq(dDummy).mul(0.14))))
            .mul(u.uUnderGlow)
            .mul(0.38)
        );

        // Warm antique-gold glowing edges along top chamfer lip and under-lit bottom rim
        const edgeNoise = snoise01(vWorldPos.mul(2.4)).mul(0.36).add(0.72);
        const goldBevel = topRim
          .mul(0.38)
          .add(sideTopLip.mul(0.65))
          .add(sideBottom.mul(0.78))
          .mul(edgeNoise);
        const emissiveGold = mix(
          u.uColorGold,
          u.uColorBright,
          clamp(sideTopLip.mul(0.45).add(sideBottom.mul(0.25)), 0.0, 0.7)
        );
        lit.addAssign(emissiveGold.mul(goldBevel).mul(u.uGoldEdge).mul(0.46).mul(u.uGlobalGlow));

        lit.addAssign(u.uColorGold.mul(sideBottom).mul(0.28).mul(u.uUnderGlow));

        return vec4(lit, u.uOpacity);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 6a. Levitating Cyan-Holographic Core Dummy (f11–f29)                       */
/* ========================================================================== */

export function createHoloDummyCoreMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoHoloDummyCore',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uOpacity: 1.0,
      uHoloBlend: 0.0,
      uDissolve: 0.0,
      uRimBoost: 1.0,
      uColorCyan: new Color('#00dfff'),
      uColorHot: new Color('#8ef8ff'),
      uRetintCyan: new Vector3(0, 1, 1)
    },
    (u) => {
      const { vNormalW, vViewDir, vLocalPos } = buildWorldVaryings({
        includeUv: false,
        includeLocalPos: true
      });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir);
        const L = safeNorm3(u.uLightDir);

        // Progressive dissolve during late hourglass (f27-f29+)
        const hNorm = clamp(vLocalPos.y.sub(0.05).div(1.75), 0.0, 1.0);
        const nVal = snoise01(vLocalPos.mul(3.8).add(vec3(0.0, u.uTime.mul(-2.2), 0.0))).toVar();
        const cut = u.uDissolve.mul(1.15).sub(float(1.0).sub(hNorm).mul(0.45)).toVar();
        Discard(u.uDissolve.greaterThan(0.01).and(nVal.lessThan(cut)));
        const burnEdge = select(
          u.uDissolve.greaterThan(0.01),
          float(1.0).sub(smoothstep(cut, cut.add(0.22), nVal)),
          float(0.0)
        );

        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const ndl = max(dot(N, L), 0.0);
        const topLit = smoothstep(-0.35, 0.85, N.y);

        // Sculpted cool matte-silver mannequin torso/head
        const solidCore = mix(
          retint(vec3(0.06, 0.14, 0.18), u.uRetintCyan),
          retint(vec3(0.36, 0.42, 0.46), u.uRetintCyan),
          float(0.25).add(ndl.mul(0.35)).add(topLit.mul(0.45))
        );

        // Vivid saturated electric cyan-teal Fresnel rim!
        const fres = safePow(float(1.0).sub(ndv), 1.45).toVar();
        const rim = smoothstep(0.08, 0.68, fres).toVar();
        const scan = sin(vLocalPos.y.mul(36.0).sub(u.uTime.mul(8.0))).mul(0.10).add(0.90);

        const holoCol = mix(
          u.uColorCyan.mul(0.48),
          u.uColorCyan.mul(1.35).add(u.uColorHot.mul(0.35)),
          rim
        ).mul(scan);

        const col0 = mix(solidCore, holoCol, u.uHoloBlend)
          .add(
            u.uColorCyan
              .mul(rim)
              .mul(u.uRimBoost.mul(1.35))
              .mul(float(1.0).sub(u.uHoloBlend.mul(0.35)))
          )
          .add(
            mix(u.uColorCyan, u.uColorHot, 0.45).mul(
              safePow(fres, 2.2).mul(0.55).add(burnEdge.mul(1.10))
            )
          );

        const col = min(col0, vec3(1.85));
        const alpha = mix(1.0, float(0.62).add(rim.mul(0.38)), u.uHoloBlend).mul(u.uOpacity);
        return vec4(col.mul(u.uGlobalGlow), clamp(alpha, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 6b. Translucent Cyan Afterimages & Holographic Energy Limbs                */
/* ========================================================================== */

export function createHoloAfterimageMaterial(rimPower = 1.45) {
  return createUniformNodeMaterial(
    {
      name: 'ChronoHoloAfterimage',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.0,
      uDissolve: 0.0,
      uRimPower: rimPower,
      uColorCyan: new Color('#00dfff'),
      uColorHot: new Color('#8ef8ff')
    },
    (u) => {
      const { vNormalW, vViewDir, vLocalPos, vWorldPos } = buildWorldVaryings({
        includeUv: false,
        includeLocalPos: true,
        includeWorldPos: true
      });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const nVal = snoise01(vLocalPos.mul(4.2).add(vec3(0.0, u.uTime.mul(-2.8), 0.0))).toVar();
        const cut = u.uDissolve.mul(1.15).toVar();
        Discard(u.uDissolve.greaterThan(0.01).and(nVal.lessThan(cut)));
        const burn = select(
          u.uDissolve.greaterThan(0.01),
          float(1.0).sub(smoothstep(cut, cut.add(0.20), nVal)),
          float(0.0)
        ).toVar();

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), u.uRimPower).toVar();
        const scan = sin(vWorldPos.y.mul(40.0).sub(u.uTime.mul(9.0))).mul(0.12).add(0.88);

        // Rich saturated electric cyan-teal glow (clearly visible limbs & echo afterimages!)
        const intensity = float(0.34).add(fres.mul(1.35)).add(burn.mul(0.85)).mul(scan);
        const baseCol = mix(
          u.uColorCyan.mul(0.85),
          u.uColorHot,
          smoothstep(0.45, 0.98, fres.add(burn.mul(0.45)))
        );
        const col = min(baseCol.mul(intensity).mul(u.uOpacity), vec3(1.65));

        const alpha = clamp(float(0.32).add(fres.mul(0.68)).mul(u.uOpacity), 0.0, 1.0);
        return vec4(col.mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 6c. Rising Cyan Dissolve Vapor Column into Hourglass Base (f25–f29)        */
/* ========================================================================== */

export function createCyanDrainBeamMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoCyanDrainBeam',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uColorCyan: new Color('#00dfff'),
      uColorHot: new Color('#8ef8ff')
    },
    (u) => {
      const { vUv, vNormalW, vViewDir } = buildWorldVaryings({ includeUv: true });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const softCyl = safePow(ndv, 0.85);

        const n1 = snoise01(vec3(vUv.x.mul(7.0), vUv.y.mul(3.5).sub(u.uTime.mul(2.6)), 1.3));
        const n2 = ridged(vec3(vUv.x.mul(11.0), vUv.y.mul(5.0).sub(u.uTime.mul(3.8)), 4.7), 4);
        const wisps = smoothstep(0.24, 0.88, n1.mul(0.55).add(n2.mul(0.55))).toVar();

        const vFade = smoothstep(0.0, 0.14, vUv.y).mul(float(1.0).sub(smoothstep(0.72, 1.0, vUv.y)));
        const mask = softCyl.mul(wisps).mul(vFade).toVar();
        Discard(mask.lessThan(0.01));

        // Saturated cyan-teal vapor column (not pale white!)
        const baseCol = mix(u.uColorCyan.mul(0.85), u.uColorHot, smoothstep(0.55, 0.96, wisps));
        const col = min(baseCol.mul(mask).mul(1.15).mul(u.uOpacity), vec3(1.35));

        return vec4(col.mul(u.uGlobalGlow), clamp(mask.mul(u.uOpacity), 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7. Rewind Flash — Gold Anamorphic Horizontal Streak + Starburst (f22–f25)  */
/* ========================================================================== */

export function createRewindFlareMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoRewindFlare',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uSize: new Vector2(22.0, 5.2),
      uCoreIntensity: 0.0,
      uStreakIntensity: 0.0,
      uBurstIntensity: 0.0,
      uColorCore: new Color('#fff4cf'),
      uColorGold: new Color('#de982c')
    },
    (u) => {
      const { vertexNode, vUv } = buildCenterBillboardVertex(u);

      const outputNode = Fn(() => {
        Discard(
          u.uCoreIntensity
            .lessThanEqual(0.002)
            .and(u.uStreakIntensity.lessThanEqual(0.002))
            .and(u.uBurstIntensity.lessThanEqual(0.002))
        );

        const p = vUv.sub(0.5).mul(2.0).toVar();
        // Quad is 22.0m x 5.2m -> aspect 4.23
        const pr = vec2(p.x.mul(4.23), p.y).toVar();
        const r = length(pr).toVar();
        const ang = safeAtan2(pr.y, pr.x).toVar();

        const col = vec3(0.0).toVar();

        /* ---- 1. Razor-thin Full-Width Horizontal Gold Anamorphic Streak ---- */
        If(u.uStreakIntensity.greaterThan(0.002), () => {
          const yNeedle = exp(sq(p.y.div(0.011)).negate()).toVar();
          const yGold = exp(sq(p.y.div(0.036)).negate());
          const yHalo = exp(sq(p.y.div(0.095)).negate());

          const absPx = abs(p.x).toVar();
          const xCore = exp(absPx.mul(-3.2));
          const xWing = exp(absPx.mul(-1.10)).mul(float(1.0).sub(smoothstep(0.85, 1.0, absPx))).toVar();

          const streak = u.uColorCore
            .mul(yNeedle.mul(1.45).mul(xCore).add(yNeedle.mul(0.35).mul(xWing)))
            .add(u.uColorGold.mul(yGold.mul(1.25).mul(xWing).add(yHalo.mul(0.22).mul(xWing))));
          col.addAssign(streak.mul(u.uStreakIntensity));
        });

        /* ---- 2. Compact Blazing Gold-White Core (localized, zero screen wash!) ---- */
        If(u.uCoreIntensity.greaterThan(0.002), () => {
          const cHot = exp(r.mul(-8.2)).mul(1.55);
          const cMid = exp(r.mul(-3.2)).mul(0.85);
          const cHalo = exp(r.mul(-1.50)).mul(0.14);
          col.addAssign(u.uColorCore.mul(cHot).add(u.uColorGold.mul(cMid.add(cHalo))).mul(u.uCoreIntensity));
        });

        /* ---- 3. Jagged Golden Starburst Rays bursting up/down around the core ---- */
        If(u.uBurstIntensity.greaterThan(0.002), () => {
          const rayA = cos(ang.mul(26.0).add(0.5)).mul(0.5).add(0.5);
          const rayB = cos(ang.mul(17.0).sub(0.9)).mul(0.5).add(0.5);
          const n = snoise01(vec3(cos(ang).mul(5.0), sin(ang).mul(5.0), u.uTime.mul(4.0)));
          const rays = safePow(rayA, 2.6).mul(0.60).add(safePow(rayB, 3.0).mul(0.40)).toVar();
          const vertBias = float(0.65).add(abs(sin(ang)).mul(0.55));
          const rDecay = exp(r.negate().mul(float(1.75).sub(rays.mul(vertBias).mul(0.62))));
          const burstMask = rDecay
            .mul(float(0.24).add(rays.mul(0.95).mul(float(0.72).add(n.mul(0.36)))))
            .mul(float(1.0).sub(smoothstep(0.18, 1.0, abs(p.y))))
            .toVar();
          col.addAssign(
            mix(u.uColorGold, u.uColorCore, smoothstep(0.38, 0.98, burstMask))
              .mul(burstMask)
              .mul(1.18)
              .mul(u.uBurstIntensity)
          );
        });

        // Tight HDR cap keeps sky dark & golden flare ultra-cinematic!
        col.assign(min(col, vec3(2.15)));
        const lum = max(col.r, max(col.g, col.b)).toVar();
        Discard(lum.lessThan(0.004));

        return vec4(col.mul(u.uGlobalGlow), clamp(lum, 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Golden Hourglass Sigil — Frame, Glass Bulbs & Upward-Draining Sand      */
/* ========================================================================== */

export function createHourglassFrameMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoHourglassFrame',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe49a')
    },
    (u) => {
      const { vNormalW, vViewDir, vLocalPos } = buildWorldVaryings({
        includeUv: false,
        includeLocalPos: true
      });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 1.4).toVar();
        const shimmer = sin(vLocalPos.y.mul(5.0).sub(u.uTime.mul(3.2))).mul(0.10).add(0.92);

        // Rich luminous antique gold frame (crisp silhouette without white blowout!)
        const baseCol = mix(u.uColorGold, u.uColorBright, clamp(float(0.24).add(fres.mul(0.52)), 0.0, 0.78));
        const col = min(
          baseCol.mul(float(0.95).add(fres.mul(0.42))).mul(shimmer).mul(u.uIntensity),
          vec3(1.55)
        );

        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), clamp(u.uOpacity, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

export function createHourglassGlassMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoHourglassGlass',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe49a')
    },
    (u) => {
      const { vNormalW, vViewDir, vLocalPos } = buildWorldVaryings({
        includeUv: false,
        includeLocalPos: true
      });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        // Delicate translucent golden crystal glass — edge Fresnel crisp, interior transparent so sand reads!
        const fresOuter = safePow(float(1.0).sub(ndv), 2.3).toVar();
        const fresSharp = smoothstep(0.52, 0.96, fresOuter).toVar();
        const waistGlow = exp(sq(vLocalPos.y.div(0.22)).negate()).mul(0.16).toVar();

        const glint = sin(vLocalPos.y.mul(4.0).add(u.uTime.mul(2.4))).mul(0.14).add(0.88);
        const mask = clamp(
          fresOuter.mul(0.68).add(fresSharp.mul(0.42)).add(0.03).add(waistGlow),
          0.0,
          1.15
        ).toVar();

        const baseCol = mix(u.uColorGold, u.uColorBright, clamp(fresSharp.mul(0.58).add(waistGlow), 0.0, 0.80));
        const col = min(baseCol.mul(mask).mul(glint).mul(u.uIntensity), vec3(1.38));

        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), clamp(mask.mul(0.78).mul(u.uOpacity), 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

export function createHourglassSandMaterial(isStream = false) {
  return createUniformNodeMaterial(
    {
      name: isStream ? 'ChronoHourglassSandStream' : 'ChronoHourglassSandMound',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: isStream ? AdditiveBlending : NormalBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIsStream: isStream ? 1.0 : 0.0,
      uIntensity: 1.0,
      uColorSand: new Color('#de982c'),
      uColorBright: new Color('#ffe49a')
    },
    (u) => {
      const { vUv, vNormalW, vViewDir, vLocalPos } = buildWorldVaryings({
        includeUv: true,
        includeLocalPos: true
      });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();

        const col = vec3(0.0).toVar();
        const alpha = float(0.0).toVar();

        If(u.uIsStream.greaterThan(0.5), () => {
          // Fine glittering golden sand thread draining UPWARD through the waist!
          const grains = snoise01(vec3(vUv.x.mul(16.0), vUv.y.mul(22.0).sub(u.uTime.mul(9.5)), 2.3));
          const sparkle = smoothstep(0.32, 0.92, grains).toVar();
          const core = safePow(ndv, 0.65).toVar();
          const endFade = smoothstep(0.0, 0.10, vUv.y).mul(float(1.0).sub(smoothstep(0.88, 1.0, vUv.y)));
          const mask = core.mul(float(0.48).add(sparkle.mul(0.78))).mul(endFade).toVar();
          col.assign(
            mix(u.uColorSand, u.uColorBright, clamp(sparkle.mul(0.65).add(core.mul(0.20)), 0.0, 0.85))
              .mul(mask)
              .mul(1.15)
          );
          alpha.assign(clamp(mask.mul(u.uOpacity), 0.0, 1.0));
        }).Else(() => {
          // Warm glowing granular golden sand mound inside BOTH upper & lower glass bulbs!
          const grain = snoise01(vLocalPos.mul(28.0).add(vec3(0.0, u.uTime.mul(-1.4), 0.0))).toVar();
          const topSurface = smoothstep(0.42, 0.92, abs(N.y)).toVar();
          const meniscus = exp(sq(vLocalPos.y.sub(0.64).div(0.07)).negate()).mul(0.65).toVar();
          const fres = safePow(float(1.0).sub(ndv), 1.4).toVar();
          const shimmer = float(0.78).add(grain.mul(0.36)).add(topSurface.mul(0.42)).add(meniscus);
          col.assign(
            mix(
              u.uColorSand.mul(0.90),
              u.uColorBright,
              clamp(
                topSurface.mul(0.55).add(fres.mul(0.35)).add(meniscus.mul(0.55)).add(grain.mul(0.18)),
                0.0,
                0.88
              )
            )
              .mul(shimmer)
              .mul(0.98)
          );
          alpha.assign(clamp(float(0.80).add(fres.mul(0.20)).mul(u.uOpacity), 0.0, 1.0));
        });

        col.assign(min(col.mul(u.uIntensity), vec3(1.42)));
        Discard(alpha.lessThan(0.005));
        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. GPU-Analytic Particles: Frozen Dust, Rewind Sparks, Spiral Sand, Puffs  */
/* ========================================================================== */

export function createFrozenDustMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoFrozenDust',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uAge: 0.0,
      uFreezeFactor: 1.0,
      uDropAmount: 0.0,
      uSizeScale: 1.0,
      uOpacity: 0.0,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe8a6')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vSeed = varyingProperty('float', 'vSeed');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aParams = attribute('aParams', 'vec4');

        vUv.assign(uv());
        vSeed.assign(aParams.w);

        const slowT = u.uAge.mul(mix(1.0, 0.08, u.uFreezeFactor)).toVar();
        const px = aStart.x.add(sin(slowT.mul(aParams.y).add(aParams.x)).mul(0.16));
        const py = max(
          aStart.y
            .add(cos(slowT.mul(aParams.y).mul(0.8).add(aParams.x.mul(1.7))).mul(0.10))
            .sub(u.uDropAmount.mul(float(0.45).add(aParams.w.mul(0.55)))),
          0.08
        );
        const pz = aStart.z.add(cos(slowT.mul(aParams.y).mul(0.9).add(aParams.x.mul(0.6))).mul(0.16));

        const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(px, py, pz, 1.0)));
        const s = aParams.z.mul(u.uSizeScale);
        const viewPos = vec4(mvPos.xy.add(positionGeometry.xy.mul(s)), mvPos.z, 1.0);
        return cameraProjectionMatrix.mul(viewPos);
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const p = vUv.sub(0.5).mul(2.0);
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const core = exp(sq(r.div(0.34)).negate()).toVar();
        const halo = exp(sq(r.div(0.72)).negate()).mul(0.42).toVar();
        const twinkle = sin(u.uTime.mul(4.5).add(vSeed.mul(43.0))).mul(0.34).add(0.74);

        const baseCol = mix(u.uColorGold, u.uColorBright, clamp(core.mul(0.8), 0.0, 0.9));
        const col = min(baseCol.mul(core.mul(1.35).add(halo)).mul(twinkle), vec3(1.75));

        const alpha = clamp(core.add(halo).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.005));
        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

export function createBurstSparkMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoBurstSpark',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uAge: 0.0,
      uDrag: 1.25,
      uStretch: 0.65,
      uSizeScale: 1.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorCore: new Color('#fff4cf'),
      uColorGold: new Color('#de982c')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vLife = varyingProperty('float', 'vLife');
      const vSeed = varyingProperty('float', 'vSeed');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4');

        vUv.assign(uv());
        vSeed.assign(aParams.w);

        const age = u.uAge.sub(aParams.x).toVar();
        const t = age.div(max(aParams.y, 0.01)).toVar();
        vLife.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();
        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = max(u.uDrag, 0.05).toVar();
          const expK = exp(k.negate().mul(age)).toVar();
          const travel = float(1.0).sub(expK).div(k);

          const pos = aStart.add(aVel.mul(travel)).add(vec3(0.0, sq(age).mul(-0.35), 0.0));
          const instVel = aVel.mul(expK).add(vec3(0.0, age.mul(-0.70), 0.0)).toVar();

          const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0)));
          const velView = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(instVel, 0.0))).xyz;
          const dir = safeNorm2(velView.xy).toVar();
          const perp = vec2(dir.y.negate(), dir.x);

          const env = smoothstep(0.0, 0.06, t).mul(float(1.0).sub(smoothstep(0.55, 1.0, t).mul(0.45)));
          const w = aParams.z.mul(u.uSizeScale).mul(env).toVar();
          const spd = length(instVel);
          const len = w.mul(float(1.8).add(u.uStretch.mul(spd)));

          const offsetXY = dir.mul(positionGeometry.y.mul(len)).add(perp.mul(positionGeometry.x.mul(w)));
          const viewPos = vec4(mvPos.xy.add(offsetXY), mvPos.z, 1.0);
          clipPos.assign(cameraProjectionMatrix.mul(viewPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vLife.lessThan(0.0).or(vLife.greaterThan(1.0)).or(u.uOpacity.lessThanEqual(0.004)));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const across = exp(sq(c.x.div(0.34)).negate());
        const along = float(1.0).sub(smoothstep(0.0, 1.0, abs(c.y)));
        const head = exp(sq(c.y.sub(0.18).div(0.48)).negate()).toVar();
        const shape = across.mul(along.mul(0.65).add(head.mul(0.60))).toVar();
        Discard(shape.lessThan(0.01));

        const fade = smoothstep(0.0, 0.05, vLife).mul(float(1.0).sub(smoothstep(0.52, 1.0, vLife))).toVar();
        const baseCol = mix(u.uColorGold, u.uColorCore, smoothstep(0.45, 0.95, shape));
        const col = min(
          baseCol.mul(float(1.05).add(head.mul(0.48))).mul(fade).mul(u.uIntensity),
          vec3(1.85)
        );

        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), clamp(shape.mul(fade).mul(u.uOpacity), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

export function createSpiralSandMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoSpiralSand',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uAge: 0.0,
      uBaseY: 1.88,
      uHeight: 2.48,
      uSizeScale: 1.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorGold: new Color('#de982c'),
      uColorBright: new Color('#ffe6a3')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vHeightFrac = varyingProperty('float', 'vHeightFrac');
      const vSeed = varyingProperty('float', 'vSeed');

      const vertexNode = Fn(() => {
        const aOrbital = attribute('aOrbital', 'vec4');
        const aExtra = attribute('aExtra', 'vec4');

        vUv.assign(uv());
        vSeed.assign(aExtra.w);

        const h = fract(aOrbital.z.add(u.uAge.mul(aOrbital.w))).toVar();
        vHeightFrac.assign(h);

        const waistPinch = float(0.56).add(abs(h.mul(2.0).sub(1.0)).mul(0.44));
        const rad = aOrbital.y
          .mul(waistPinch)
          .add(sin(h.mul(6.2831).add(aExtra.w.mul(12.0))).mul(aExtra.z))
          .toVar();
        const ang = aOrbital.x.add(h.mul(aExtra.y)).add(u.uAge.mul(1.95)).toVar();

        const pos = vec3(cos(ang).mul(rad), u.uBaseY.add(h.mul(u.uHeight)), sin(ang).mul(rad));

        const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0)));
        const env = smoothstep(0.0, 0.12, h).mul(float(1.0).sub(smoothstep(0.88, 1.0, h)));
        const s = aExtra.x.mul(u.uSizeScale).mul(float(0.68).add(env.mul(0.55)));
        const viewPos = vec4(mvPos.xy.add(positionGeometry.xy.mul(s)), mvPos.z, 1.0);
        return cameraProjectionMatrix.mul(viewPos);
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const p = vUv.sub(0.5).mul(2.0);
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const dotCore = exp(sq(r.div(0.44)).negate()).toVar();
        const env = smoothstep(0.0, 0.12, vHeightFrac)
          .mul(float(1.0).sub(smoothstep(0.88, 1.0, vHeightFrac)))
          .toVar();
        const twinkle = sin(u.uTime.mul(8.5).add(vSeed.mul(57.0))).mul(0.42).add(0.68);

        const baseCol = mix(u.uColorGold, u.uColorBright, clamp(dotCore.mul(0.72), 0.0, 0.85));
        const col = min(
          baseCol.mul(dotCore).mul(float(1.18).add(twinkle.mul(0.35))).mul(env).mul(u.uIntensity),
          vec3(1.75)
        );

        const alpha = clamp(dotCore.mul(env).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.005));
        return vec4(col.mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

export function createRimDustPuffMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'ChronoRimDustPuff',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uAge: 0.0,
      uSizeScale: 1.0,
      uOpacity: 0.0,
      uColorDust: new Color('#686a73')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vLife = varyingProperty('float', 'vLife');
      const vSeed = varyingProperty('float', 'vSeed');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4');

        vUv.assign(uv());
        vSeed.assign(aParams.w);

        const age = u.uAge.sub(aParams.x).toVar();
        const t = age.div(max(aParams.y, 0.01)).toVar();
        vLife.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();
        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const travel = float(1.0).sub(exp(age.mul(-1.8))).div(1.8);
          const pos = aStart.add(aVel.mul(travel));

          const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0)));
          const grow = float(0.65).add(smoothstep(0.0, 0.75, t).mul(0.78));
          const s = aParams.z.mul(grow).mul(u.uSizeScale);
          const viewPos = vec4(mvPos.xy.add(positionGeometry.xy.mul(s)), mvPos.z, 1.0);
          clipPos.assign(cameraProjectionMatrix.mul(viewPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vLife.lessThan(0.0).or(vLife.greaterThan(1.0)).or(u.uOpacity.lessThanEqual(0.004)));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const n = snoise01(vec3(p.mul(2.1).add(vec2(vSeed.mul(7.3), vSeed.mul(4.1))), vLife.mul(0.8)));
        const puff = float(1.0).sub(smoothstep(0.14, 1.0, r)).mul(float(0.55).add(n.mul(0.52)));
        const env = smoothstep(0.0, 0.14, vLife).mul(float(1.0).sub(smoothstep(0.40, 1.0, vLife)));

        const alpha = clamp(puff.mul(env).mul(0.40).mul(u.uOpacity), 0.0, 0.44).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(u.uColorDust, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}
