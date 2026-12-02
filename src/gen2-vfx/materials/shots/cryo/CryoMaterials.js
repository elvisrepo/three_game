import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  FrontSide,
  NormalBlending,
  Vector3
} from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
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
  cross,
  dot,
  exp,
  floor,
  frontFacing,
  instanceIndex,
  length,
  max,
  min,
  mix,
  mod,
  reflect,
  select,
  sin,
  smoothstep,
  step,
  uv,
  varying,
  varyingProperty,
  positionGeometry,
  normalGeometry,
  modelWorldMatrix,
  modelNormalMatrix,
  cameraViewMatrix,
  cameraProjectionMatrix,
  cameraPosition
} from 'three/tsl';
import {
  safeAcos,
  safeAtan2,
  safeNorm2,
  safeNorm3,
  safePow,
  safeSqrt,
  sq
} from '../../../shaders/tsl/safe.js';
import { curlNoise, fbm3, ridged, snoise01, snoise3 } from '../../../shaders/tsl/noise.js';
import { rot2, softFade } from '../../../shaders/tsl/common.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

/* ========================================================================== */
/* Shared TSL helpers                                                         */
/* ========================================================================== */

const softCapHDR = /*@__PURE__*/ Fn(([col_in, knee_in, slope_in]) => {
  const col = vec3(col_in).toVar();
  const knee = float(knee_in);
  const slope = float(slope_in);
  const peak = max(col.r, max(col.g, col.b)).toVar();
  If(peak.greaterThan(knee), () => {
    const excess = peak.sub(knee).toVar();
    const capped = knee.add(excess.div(excess.mul(slope).add(1.0)));
    col.mulAssign(capped.div(max(peak, 1e-5)));
  });
  return col;
});

/**
 * Extract world-space camera right/up rows directly from `cameraViewMatrix`,
 * matching GLSL `vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0])`
 * and `vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1])` even for
 * mirrored reflection cameras.
 */
function getCameraBasisWorld() {
  const c0 = cameraViewMatrix.mul(vec4(1.0, 0.0, 0.0, 0.0));
  const c1 = cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0));
  const c2 = cameraViewMatrix.mul(vec4(0.0, 0.0, 1.0, 0.0));
  return {
    camRight: vec3(c0.x, c1.x, c2.x),
    camUp: vec3(c0.y, c1.y, c2.y)
  };
}

/* ========================================================================== */
/* 1. Frozen Seed — Glowing pale-blue translucent teardrop crystal (f00-f02)  */
/* ========================================================================== */

export function createSeedMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoSeed',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uOpacity: 1,
      uIntensity: 1.0,
      uColorCore: new Color('#ecfbff'),
      uColorRim: new Color('#58d8ff'),
      uColorDeep: new Color('#114970')
    },
    (u) => {
      const worldPos = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz;
      const vLocalPos = varying(positionGeometry, 'vLocalPos');
      const vNormalW = varying(
        safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz, vec3(0.0, 1.0, 0.0)),
        'vNormalW'
      );
      const vViewDir = varying(
        safeNorm3(cameraPosition.sub(worldPos), vec3(0.0, 0.0, 1.0)),
        'vViewDir'
      );

      const outputNode = Fn(() => {
        const N = safeNorm3(vNormalW, vec3(0.0, 1.0, 0.0)).toVar();
        const V = safeNorm3(vViewDir, vec3(0.0, 0.0, 1.0)).toVar();
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const oneMinusNdv = float(1.0).sub(ndv).toVar();

        const fres = safePow(oneMinusNdv, 1.75);
        const rimGlow = smoothstep(0.14, 0.86, fres).toVar();
        const outerEdge = safePow(oneMinusNdv, 2.9);

        const iceNoise = snoise01(vLocalPos.mul(4.2).add(vec3(0.0, u.uTime.mul(0.45), 0.0)));
        const lightDir = safeNorm3(vec3(0.35, 0.82, 0.45), vec3(0.0, 1.0, 0.0));
        const spec = safePow(clamp(dot(reflect(V.negate(), N), lightDir), 0.0, 1.0), 20.0);

        const body = mix(
          u.uColorDeep.mul(0.52),
          u.uColorRim.mul(0.48),
          float(0.20).add(iceNoise.mul(0.28))
        );
        const color0 = mix(body, u.uColorRim.mul(0.96), rimGlow.mul(0.74)).add(
          u.uColorCore.mul(outerEdge.mul(1.12).add(rimGlow.mul(0.38)).add(spec.mul(0.38)))
        );
        const color = softCapHDR(color0.mul(u.uIntensity).mul(u.uGlobalGlow), 0.92, 1.25);

        const alpha = clamp(float(0.38).add(rimGlow.mul(0.60)).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.005));

        return vec4(color, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Impact Star — 360° isotropic floor star + 3D crossed upright spikes     */
/* ========================================================================== */

const evalStarRay = /*@__PURE__*/ Fn(([ang_in, r_in, targetAng_in, rayLen_in, w0_in]) => {
  const diff = float(ang_in).sub(float(targetAng_in)).toVar();
  const r = float(r_in);
  const rayLen = max(float(rayLen_in), 0.01).toVar();
  const da = abs(safeAtan2(sin(diff), cos(diff)));
  const t = clamp(r.div(rayLen), 0.0, 1.0).toVar();
  const halfW = float(w0_in).mul(safePow(float(1.0).sub(t), 1.38)).add(0.003).toVar();
  const bladeW = float(1.0).sub(smoothstep(halfW.mul(0.14), halfW, da));
  const bladeR = float(1.0).sub(smoothstep(rayLen.mul(0.06), rayLen, r));
  return bladeW.mul(bladeR).mul(float(1.0).sub(t.mul(0.30)));
});

export function createImpactStarMaterial(seed = 0.35, halfCrown = false) {
  return createUniformNodeMaterial(
    {
      name: halfCrown ? 'CryoImpactStarCrown' : 'CryoImpactStarFloor',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: 0,
      uIntensity: 0.72,
      uSeed: seed,
      uHalfCrown: halfCrown ? 1.0 : 0.0,
      uColorCore: new Color('#e8fcff'),
      uColorRay: new Color('#1fd8f8'),
      uColorOuter: new Color('#0570b8')
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const isCrown = u.uHalfCrown.greaterThan(0.5);
        const origin = select(isCrown, vec2(0.5, 0.06), vec2(0.5, 0.5));
        const scale = select(isCrown, vec2(0.5, 0.94), vec2(0.5, 0.5));
        const p = vUv.sub(origin).div(scale).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const groundMask = select(isCrown, smoothstep(-0.04, 0.05, p.y), float(1.0));
        const ang = safeAtan2(p.y, p.x).toVar();

        const blades = float(0.0).toVar();
        const aura = float(0.0).toVar();

        If(isCrown, () => {
          const crownRays = [
            [0.08, 0.96, 0.068, 1.0, 0.28],
            [3.06, 0.96, 0.068, 1.0, 0.28],
            [0.38, 0.82, 0.066, 1.0, 0.24],
            [2.76, 0.82, 0.066, 1.0, 0.24],
            [0.76, 0.68, 0.060, 1.0, 0.20],
            [2.38, 0.68, 0.060, 1.0, 0.20],
            [1.16, 0.56, 0.052, 0.88, 0.14],
            [1.98, 0.56, 0.052, 0.88, 0.14],
            [1.57, 0.48, 0.046, 0.78, 0.12]
          ];
          for (const [targetAng, rayLen, w0, bMul, aMul] of crownRays) {
            const b = evalStarRay(ang, r, targetAng, rayLen, w0).toVar();
            blades.assign(max(blades, bMul === 1.0 ? b : b.mul(bMul)));
            aura.addAssign(b.mul(aMul));
          }
        }).Else(() => {
          Loop(12, ({ i }) => {
            const fi = float(i).toVar();
            const a = fi.mul(0.5235988).add(u.uSeed.mul(0.15));
            const isMajor = mod(fi, 2.0).lessThan(0.5);
            const len = select(isMajor, float(0.96), float(0.74));
            const w = select(isMajor, float(0.068), float(0.058));
            const b = evalStarRay(ang, r, a, len, w).toVar();
            blades.assign(max(blades, b.mul(select(isMajor, float(1.0), float(0.86)))));
            aura.addAssign(b.mul(select(isMajor, float(0.26), float(0.18))));
          });
        });

        const core = exp(r.mul(-9.5)).mul(0.88).toVar();
        const cyanCore = exp(r.mul(-4.8)).mul(0.30).toVar();

        const fade = smoothstep(0.0, 0.06, u.uAge)
          .mul(float(1.0).sub(smoothstep(0.45, 1.0, u.uAge)))
          .toVar();
        const edgeClip = float(1.0).sub(smoothstep(0.84, 1.0, r)).mul(groundMask).toVar();

        const col0 = u.uColorOuter
          .mul(aura.mul(0.68).add(cyanCore.mul(0.56)))
          .add(u.uColorRay.mul(blades.mul(0.92).add(cyanCore.mul(0.42))))
          .add(
            u.uColorCore.mul(
              core
                .mul(0.86)
                .add(safePow(blades, 2.4).mul(0.42).mul(float(1.0).sub(smoothstep(0.04, 0.58, r))))
            )
          );
        const col = softCapHDR(col0.mul(edgeClip).mul(fade).mul(u.uIntensity).mul(u.uGlobalGlow), 0.88, 1.65);

        const energy = core.add(blades.mul(0.95)).add(aura.mul(0.35)).mul(edgeClip).mul(fade).toVar();
        Discard(energy.lessThan(0.005));

        return vec4(col, clamp(energy, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Floor Dendrite Frost — 360° 10-arm feathery snowflake (f03-f29+)        */
/* ========================================================================== */

export function createDendriteFloorMaterial(dendriteMap, haloMap) {
  return createUniformNodeMaterial(
    {
      name: 'CryoDendriteFloor',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uDendriteMap: dendriteMap,
      uHaloMap: haloMap,
      uGrowth: 0,
      uFade: 1,
      uCenterGlow: 0.62,
      uIntensity: 0.72,
      uColorCore: new Color('#dff8ff'),
      uColorIce: new Color('#36b6f5'),
      uColorDeep: new Color('#0c4f86'),
      uRetintIce: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');
      const vWorldPos = varying(
        modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz,
        'vWorldPos'
      );

      const outputNode = Fn(() => {
        // Sample mipmapped textures unconditionally before Discard for WGSL uniform control flow
        const tex = u.uDendriteMap.sample(vUv).rgb.toVar();
        const haloTex = u.uHaloMap.sample(vUv).rgb.toVar();

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(c).toVar();
        Discard(r.greaterThan(1.02));

        const ang = safeAtan2(c.y, c.x).toVar();
        const frontJitter = snoise3(vec3(cos(ang).mul(2.6), sin(ang).mul(2.6), 3.1)).mul(0.045);
        const rr = max(0.0, r.add(frontJitter)).toVar();

        const revPrimary = float(1.0).sub(smoothstep(u.uGrowth.sub(0.14), u.uGrowth, rr)).toVar();
        const revSecondary = float(1.0)
          .sub(smoothstep(u.uGrowth.sub(0.22), u.uGrowth.sub(0.04), rr))
          .toVar();
        const revTertiary = float(1.0)
          .sub(smoothstep(u.uGrowth.sub(0.28), u.uGrowth.sub(0.08), rr))
          .toVar();

        const primary = tex.r.mul(revPrimary).toVar();
        const secondary = tex.g.mul(revSecondary).toVar();
        const tertiary = tex.b.mul(revTertiary).toVar();

        const branchMask = clamp(
          primary.mul(0.96).add(secondary.mul(0.92)).add(tertiary.mul(0.84)),
          0.0,
          1.02
        ).toVar();
        const haloEnergy = clamp(
          haloTex.r
            .mul(revPrimary)
            .mul(0.34)
            .add(haloTex.g.mul(revSecondary).mul(0.24))
            .add(haloTex.b.mul(revTertiary).mul(0.16)),
          0.0,
          0.52
        ).toVar();

        const frontBand = float(1.0)
          .sub(smoothstep(0.0, 0.07, abs(rr.sub(u.uGrowth))))
          .mul(step(0.04, u.uGrowth))
          .mul(float(1.0).sub(smoothstep(1.02, 1.28, u.uGrowth)));
        const tipGleam = frontBand.mul(primary.add(secondary).add(tertiary)).mul(0.34);

        const centerCore = exp(r.mul(-11.5))
          .mul(0.46)
          .add(exp(r.mul(-22.0)).mul(0.36))
          .mul(u.uCenterGlow)
          .toVar();

        const sparkleNoise = snoise01(
          vec3(vWorldPos.xz.mul(7.8), floor(u.uTime.mul(8.0)).mul(0.41))
        );
        const sp = smoothstep(0.87, 0.99, sparkleNoise).toVar();
        const sparkle = sq(sp).mul(clamp(branchMask, 0.0, 1.0)).mul(0.42);

        const centerProx = float(1.0).sub(smoothstep(0.02, 0.42, r)).toVar();
        const radialBright = mix(0.88, 0.68, smoothstep(0.16, 0.98, r));
        const spineCore = smoothstep(0.42, 0.94, primary.mul(0.95).add(secondary.mul(0.22)));

        const vividCyan = retint(vec3(0.14, 0.68, 0.96), u.uRetintIce).toVar();
        const tipIceCol = mix(u.uColorDeep.mul(1.15), vividCyan.mul(0.90), 0.72);
        const midIceCol = mix(
          tipIceCol,
          vividCyan.mul(1.02),
          float(1.0).sub(smoothstep(0.28, 0.95, r))
        );
        const whiteMix = clamp(
          spineCore.mul(float(0.20).add(centerProx.mul(0.34))).add(centerProx.mul(0.26)),
          0.0,
          0.68
        );
        const branchCol = mix(midIceCol, u.uColorCore.mul(0.94), whiteMix);

        const color0 = mix(
          u.uColorDeep.mul(0.80),
          vividCyan.mul(0.68),
          float(0.28).add(centerProx.mul(0.45))
        )
          .mul(haloEnergy)
          .mul(0.42)
          .add(branchCol.mul(branchMask).mul(radialBright))
          .add(
            mix(vividCyan, u.uColorCore, 0.68).mul(
              tipGleam.add(sparkle).add(centerCore.mul(0.68))
            )
          )
          .mul(u.uIntensity)
          .mul(u.uFade)
          .mul(u.uGlobalGlow);

        const localKnee = mix(0.76, 0.94, float(1.0).sub(smoothstep(0.02, 0.22, r)));
        const color = softCapHDR(color0, localKnee, 2.2);

        const tipAlpha = mix(1.0, 0.84, smoothstep(0.76, 0.98, r));
        const alpha = clamp(
          branchMask.mul(0.94).add(haloEnergy.mul(0.22)).mul(tipAlpha).add(centerCore.mul(0.44)),
          0.0,
          1.0
        )
          .mul(u.uFade)
          .mul(float(1.0).sub(smoothstep(0.96, 1.01, r)))
          .toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(color, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Ice Spikes — Sculpted translucent glacial-blue ice bouquets (f05-f29+)  */
/* ========================================================================== */

export function createIceSpikeMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoIceSpike',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uFade: 1,
      uIntensity: 0.72,
      uSpellCenter: new Vector3(),
      uCenterLight: 0.40,
      uColorDeep: new Color('#073d74'),
      uColorMid: new Color('#1cb0ec'),
      uColorRim: new Color('#7ce0ff'),
      uColorCore: new Color('#dffaff'),
      uRetintIce: new Vector3(0, 1, 1)
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vHeight = varyingProperty('float', 'vHeight');

      // Custom vertexNode so vHeight reads pre-instance position.y and normals
      // transform via mat3(instanceMatrix) * normal (matching GLSL SPIKE_VERT 1:1).
      const vertexNode = Fn((_, builder) => {
        const obj = builder.object;
        const isInstanced = Boolean(
          obj &&
            obj.isInstancedMesh &&
            obj.instanceMatrix &&
            obj.instanceMatrix.isInstancedBufferAttribute
        );

        vHeight.assign(clamp(positionGeometry.y, 0.0, 1.0));

        let world;
        let wn;
        if (isInstanced) {
          const matrices = obj.instanceMatrix;
          const instMat = buffer(matrices.array, 'mat4', Math.max(matrices.count, 1)).element(
            instanceIndex
          );
          const instPos = instMat.mul(vec4(positionGeometry, 1.0));
          world = modelWorldMatrix.mul(instPos).toVar();
          const instNorm = instMat.mul(vec4(normalGeometry, 0.0)).xyz;
          wn = modelWorldMatrix.mul(vec4(instNorm, 0.0)).xyz;
        } else {
          world = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
          wn = modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz;
        }

        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(wn, vec3(0.0, 1.0, 0.0)));
        vViewDir.assign(safeNorm3(cameraPosition.sub(world.xyz), vec3(0.0, 0.0, 1.0)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        // ShaderMaterial defaults to forceSinglePass: true (single-pass DoubleSide with CULL_FACE off),
        // so gl_FrontFacing genuinely distinguishes CW vs CCW faces; MeshBasicNodeMaterial defaults to
        // forceSinglePass: false unless opted in above.
        const N = safeNorm3(vNormalW, vec3(0.0, 1.0, 0.0)).toVar();
        const V = safeNorm3(vViewDir, vec3(0.0, 0.0, 1.0)).toVar();
        If(frontFacing.not(), () => {
          N.assign(N.negate());
        });

        const ndv = clamp(dot(N, V), 0.0, 1.0).toVar();
        const fres = safePow(float(1.0).sub(ndv), 2.2).toVar();

        const L = safeNorm3(u.uLightDir, vec3(0.0, 1.0, 0.0)).toVar();
        const toCenter = safeNorm3(
          u.uSpellCenter.add(vec3(0.0, 1.2, 0.0)).sub(vWorldPos),
          vec3(0.0, 1.0, 0.0)
        ).toVar();
        const ndlSun = clamp(dot(N, L).mul(0.55).add(0.45), 0.0, 1.0);
        const ndlCore = clamp(dot(N, toCenter), 0.0, 1.0);

        const H1 = safeNorm3(L.add(V), N);
        const H2 = safeNorm3(toCenter.add(V), N);
        const spec = safePow(clamp(dot(N, H1), 0.0, 1.0), 42.0)
          .mul(0.36)
          .add(
            safePow(clamp(dot(N, H2), 0.0, 1.0), 28.0).mul(
              float(0.26).add(u.uCenterLight.mul(0.18))
            )
          );

        // Old noise.glsl.js ridged() hardcoded 4 octaves regardless of the 2nd arg.
        const veins = ridged(vWorldPos.mul(4.0).add(vec3(0.0, vHeight.mul(2.2), 0.0)), 4);
        const frostEdge = smoothstep(0.66, 0.98, veins)
          .mul(0.20)
          .add(smoothstep(0.74, 1.0, vHeight).mul(0.22))
          .toVar();
        const innerCore = safePow(ndv, 1.2).mul(
          float(0.42)
            .add(float(1.0).sub(vHeight.mul(0.62)).mul(0.30))
            .add(u.uCenterLight.mul(0.18))
        );
        const baseGlow = float(1.0)
          .sub(smoothstep(0.0, 0.45, vHeight))
          .mul(float(0.22).add(u.uCenterLight.mul(0.12)));

        const cyanCoreCol = retint(vec3(0.10, 0.72, 0.98), u.uRetintIce);
        const col0 = mix(
          u.uColorDeep.mul(0.56),
          u.uColorMid.mul(0.78),
          float(0.20).add(ndlSun.mul(0.44)).add(ndlCore.mul(0.24))
        ).add(cyanCoreCol.mul(innerCore.mul(0.42).add(baseGlow.mul(0.22))));
        const col1 = mix(col0, u.uColorRim.mul(0.88), clamp(frostEdge.add(fres.mul(0.52)), 0.0, 1.0))
          .add(u.uColorCore.mul(safePow(fres, 2.5).mul(0.28).add(spec.mul(0.34))));

        const col = softCapHDR(col1.mul(u.uIntensity).mul(u.uFade).mul(u.uGlobalGlow), 0.82, 2.0);

        const alpha = clamp(
          float(0.64).add(fres.mul(0.28)).add(frostEdge.mul(0.12)).mul(u.uFade),
          0.0,
          0.90
        ).toVar();
        Discard(alpha.lessThan(0.005));

        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4b. Tapered Upright Centre Frost Fern Plume (f07-f14 & f24-f29+)           */
/* ========================================================================== */

export function createUprightFernMaterial(uprightFernMap) {
  return createUniformNodeMaterial(
    {
      name: 'CryoUprightFern',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uMap: uprightFernMap,
      uGrow: 0,
      uFade: 1,
      uIntensity: 0.72,
      uColorCore: new Color('#dff8ff'),
      uColorIce: new Color('#36aee8')
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const tex = u.uMap.sample(vUv).rgb.toVar();
        const horizFade = smoothstep(0.0, 0.16, vUv.x).mul(
          float(1.0).sub(smoothstep(0.84, 1.0, vUv.x))
        );
        const topFade = float(1.0).sub(smoothstep(0.88, 1.0, vUv.y));
        const reveal = float(1.0).sub(smoothstep(u.uGrow.sub(0.18), u.uGrow, vUv.y)).toVar();

        const spine = tex.r.mul(reveal).toVar();
        const mist = tex.b.mul(reveal);
        const mask = clamp(spine.mul(0.96).add(mist.mul(0.30)), 0.0, 1.0).mul(horizFade).mul(topFade);

        const alpha = mask.mul(u.uFade).mul(smoothstep(0.0, 0.06, vUv.y)).toVar();
        Discard(alpha.lessThan(0.008));

        const col0 = mix(
          u.uColorIce.mul(0.78),
          u.uColorCore.mul(0.88),
          smoothstep(0.32, 0.94, spine).mul(0.44).add(float(1.0).sub(vUv.y).mul(0.14))
        );
        const col = softCapHDR(
          col0.mul(float(0.62).add(spine.mul(0.28))).mul(u.uIntensity).mul(u.uFade).mul(u.uGlobalGlow),
          0.78,
          2.2
        );
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Ice Dome — Crystal-clear glass shell + 360° ferns + 3D world cracks     */
/* ========================================================================== */

function makeEvalCrackFn(withFork) {
  return Fn(([dir_in, F_in, T1_in, T2_in, az_in, progress_in, reach_in, seed_in]) => {
    const dir = vec3(dir_in);
    const F = vec3(F_in);
    const T1 = vec3(T1_in);
    const T2 = vec3(T2_in);
    const az = float(az_in);
    const progress = float(progress_in);
    const reach = float(reach_in);
    const seed = float(seed_in);

    const rayTan = T1.mul(cos(az)).add(T2.mul(sin(az))).toVar();
    const planeN = safeNorm3(cross(F, rayTan), T2).toVar();

    const along = safeAcos(clamp(dot(dir, F), -0.99999, 0.99999)).toVar();
    const forward = dot(dir, rayTan);

    const out = vec2(0.0).toVar();
    If(forward.greaterThanEqual(-0.02), () => {
      const wiggle = snoise3(dir.mul(4.5).add(vec3(seed.mul(7.3))))
        .mul(0.009)
        .mul(smoothstep(0.16, 0.62, along))
        .add(snoise3(dir.mul(11.0).add(vec3(seed.mul(19.1)))).mul(0.0025))
        .toVar();

      const signedPlane = dot(dir, planeN).add(wiggle).toVar();
      const dPlane = abs(signedPlane).toVar();

      const maxAng = float(0.08).add(progress.mul(reach)).toVar();
      const tipMask = float(1.0)
        .sub(smoothstep(maxAng.sub(0.14), maxAng, along))
        .mul(smoothstep(0.05, 0.14, along))
        .toVar();
      const widthScale = mix(
        1.0,
        0.42,
        clamp(along.sub(0.08).div(max(reach, 0.01)), 0.0, 1.0)
      ).toVar();

      const core = float(1.0)
        .sub(smoothstep(widthScale.mul(0.0012), widthScale.mul(0.0068), dPlane))
        .mul(tipMask)
        .toVar();
      const aura = float(1.0)
        .sub(smoothstep(widthScale.mul(0.0028), widthScale.mul(0.022), dPlane))
        .mul(tipMask)
        .toVar();

      if (withFork) {
        If(along.greaterThan(0.64).and(progress.greaterThan(0.54)), () => {
          const forkAlong = along.sub(0.64).toVar();
          const forkOff = abs(signedPlane.sub(forkAlong.mul(0.34)));
          const forkOff2 = abs(signedPlane.add(forkAlong.mul(0.30)));
          const fMask = float(1.0)
            .sub(smoothstep(maxAng.sub(0.10), maxAng, along))
            .mul(smoothstep(0.64, 0.70, along))
            .toVar();
          const fDist = min(forkOff, forkOff2).toVar();
          core.assign(
            max(core, float(1.0).sub(smoothstep(0.0012, 0.0065, fDist)).mul(fMask).mul(0.90))
          );
          aura.assign(
            max(aura, float(1.0).sub(smoothstep(0.0028, 0.020, fDist)).mul(fMask).mul(0.68))
          );
        });
      }

      out.assign(vec2(core, aura));
    });

    return out;
  });
}

const evalCrackFork = /*@__PURE__*/ makeEvalCrackFn(true);
const evalCrackNoFork = /*@__PURE__*/ makeEvalCrackFn(false);

const evalHubCracks = /*@__PURE__*/ Fn(([dir_in, H_in, progress_in, hubSeed_in]) => {
  const dir = vec3(dir_in);
  const H = vec3(H_in);
  const progress = float(progress_in);
  const hubSeed = float(hubSeed_in);

  const out = vec2(0.0).toVar();
  If(dot(dir, H).greaterThanEqual(0.10), () => {
    const T1 = safeNorm3(cross(vec3(0.0, 1.0, 0.0), H), vec3(1.0, 0.0, 0.0)).toVar();
    const T2 = cross(H, T1).toVar();

    out.assign(max(out, evalCrackFork(dir, H, T1, T2, 1.06, progress, 1.04, hubSeed.add(1.1))));
    out.assign(max(out, evalCrackNoFork(dir, H, T1, T2, 0.14, progress, 0.86, hubSeed.add(2.3))));
    out.assign(max(out, evalCrackNoFork(dir, H, T1, T2, -0.68, progress, 0.86, hubSeed.add(3.7))));
    out.assign(max(out, evalCrackNoFork(dir, H, T1, T2, -2.44, progress, 0.86, hubSeed.add(4.9))));
    out.assign(max(out, evalCrackNoFork(dir, H, T1, T2, 3.00, progress, 0.86, hubSeed.add(6.2))));
    out.assign(max(out, evalCrackNoFork(dir, H, T1, T2, 2.22, progress, 1.04, hubSeed.add(7.5))));
  });
  return out;
});

const evalAllCracks = /*@__PURE__*/ Fn(([dir_in, progress_in]) => {
  const dir = vec3(dir_in);
  const progress = float(progress_in);
  const cracks = vec2(0.0).toVar();
  cracks.assign(max(cracks, evalHubCracks(dir, vec3(0.0, 0.355, 0.935), progress, 0.0)));
  cracks.assign(max(cracks, evalHubCracks(dir, vec3(0.935, 0.355, 0.0), progress, 11.3)));
  cracks.assign(max(cracks, evalHubCracks(dir, vec3(0.0, 0.355, -0.935), progress, 23.7)));
  cracks.assign(max(cracks, evalHubCracks(dir, vec3(-0.935, 0.355, 0.0), progress, 37.1)));
  return cracks;
});

export function createIceDomeMaterial(domeFernMap, backPass = false) {
  return createUniformNodeMaterial(
    {
      name: backPass ? 'CryoIceDomeBack' : 'CryoIceDomeFront',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: backPass ? BackSide : FrontSide
    },
    {
      uFernMap: domeFernMap,
      uOpacity: 0,
      uFernReveal: 0,
      uCrackProgress: 0,
      uCrackIntensity: 0,
      uCoreHeat: 0,
      uBackPass: backPass ? 1.0 : 0.0,
      uDomeRadius: 4.05,
      uDomeLift: 0.08,
      uColorGlass: new Color('#2ea4e6'),
      uColorRim: new Color('#92e0ff'),
      uColorFern: new Color('#8cd8ff'),
      uColorCrack: new Color('#2cd8ff'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintIce: new Vector3(0, 1, 1)
    },
    (u) => {
      const worldPos = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz;
      const vLocalPos = varying(positionGeometry, 'vLocalPos');
      const vWorldPos = varying(worldPos, 'vWorldPos');
      const vUv = varying(uv(), 'vUv');
      const vNormalW = varying(
        safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz, vec3(0.0, 1.0, 0.0)),
        'vNormalW'
      );
      const vViewDir = varying(
        safeNorm3(cameraPosition.sub(worldPos), vec3(0.0, 0.0, 1.0)),
        'vViewDir'
      );

      const outputNode = Fn(() => {
        // Sample mipmapped fern texture unconditionally before Discard for WGSL uniform control flow
        const heightNorm = clamp(
          vWorldPos.y.div(max(u.uDomeRadius.add(u.uDomeLift), 0.01)),
          0.0,
          1.0
        ).toVar();
        const fernV = safePow(heightNorm, 0.88);
        const fernTex = u.uFernMap.sample(vec2(vUv.x, fernV)).rgb.toVar();

        Discard(vWorldPos.y.lessThan(0.005));

        // WebGL sets gl.frontFace(CW) + gl.cullFace(BACK) on BackSide (and CCW + BACK on FrontSide),
        // so gl_FrontFacing is always true in both dome passes and `if (!gl_FrontFacing) N = -N`
        // never flips N (giving BackSide ndv=0 -> rimLine=1.0 across the inner wall). TSL's
        // `frontFacing` hardcodes `false` on BackSide, which flipped N inward.
        const N = safeNorm3(vNormalW, vec3(0.0, 1.0, 0.0)).toVar();
        const V = safeNorm3(vViewDir, vec3(0.0, 0.0, 1.0)).toVar();

        const dir = safeNorm3(vLocalPos, vec3(0.0, 1.0, 0.0)).toVar();
        const ndv = clamp(dot(N, V), 0.0, 1.0).toVar();

        const frontNoise = snoise3(vec3(dir.x.mul(3.0), dir.z.mul(3.0), 4.7)).mul(0.09);
        const fernHi = u.uFernReveal.mul(1.10).toVar();
        const fernWave = float(1.0)
          .sub(smoothstep(fernHi.sub(0.20), fernHi, heightNorm.add(frontNoise)))
          .toVar();
        const fernCrisp = fernTex.r.mul(fernWave).toVar();
        const fernFill = fernTex.g.mul(fernWave).toVar();
        const rimRime = fernTex.b.mul(smoothstep(0.0, 0.45, u.uFernReveal)).toVar();

        const oneMinusNdv = float(1.0).sub(ndv).toVar();
        const fres = safePow(oneMinusNdv, 4.1).toVar();
        const rimLine = safePow(oneMinusNdv, 7.6).toVar();
        const floorRing = exp(vWorldPos.y.mul(-7.5))
          .mul(float(0.20).add(u.uCoreHeat.mul(0.10)))
          .toVar();

        const topSheen = smoothstep(0.76, 0.99, heightNorm)
          .mul(float(0.10).add(snoise01(dir.mul(4.0)).mul(0.14)))
          .toVar();
        const sheenLight = safeNorm3(vec3(0.05, 0.92, 0.38), vec3(0.0, 1.0, 0.0));
        const H = safeNorm3(sheenLight.add(V), N);
        const spec = safePow(clamp(dot(N, H), 0.0, 1.0), 52.0).mul(0.28);

        const cracks = vec2(0.0).toVar();
        If(u.uCrackProgress.greaterThan(0.005).and(u.uCrackIntensity.greaterThan(0.005)), () => {
          cracks.assign(evalAllCracks(dir, u.uCrackProgress));
        });

        const out = vec4(0.0).toVar();

        If(u.uBackPass.greaterThan(0.5), () => {
          const bCol0 = mix(u.uColorGlass.mul(0.62), u.uColorFern.mul(0.72), 0.54)
            .mul(fernCrisp.mul(0.42).add(fernFill.mul(0.12)))
            .add(u.uColorRim.mul(rimLine.mul(0.22).add(floorRing.mul(0.18))))
            .add(u.uColorCrack.mul(cracks.y).mul(0.18).mul(u.uCrackIntensity))
            .add(
              retint(vec3(0.84, 0.96, 1.0), u.uRetintCore)
                .mul(cracks.x)
                .mul(0.36)
                .mul(u.uCrackIntensity)
            );
          const bCol = softCapHDR(bCol0.mul(u.uOpacity).mul(u.uGlobalGlow), 0.72, 2.0);

          const bAlpha = clamp(
            fernCrisp
              .mul(0.24)
              .add(fernFill.mul(0.08))
              .add(rimLine.mul(0.14))
              .add(floorRing.mul(0.14))
              .add(
                cracks.x.mul(0.38).add(cracks.y.mul(0.14)).mul(min(1.0, u.uCrackIntensity))
              ),
            0.0,
            0.44
          )
            .mul(u.uOpacity)
            .toVar();
          Discard(bAlpha.lessThan(0.005));
          out.assign(vec4(bCol, bAlpha));
        }).Else(() => {
          const colBase = u.uColorGlass
            .mul(float(0.018).mul(float(1.0).sub(ndv.mul(0.88))).add(fres.mul(0.34)).add(topSheen.mul(0.34)))
            .add(
              u.uColorRim.mul(
                fres.mul(0.36).add(rimLine.mul(0.62)).add(floorRing.mul(0.26)).add(spec)
              )
            )
            .add(
              mix(u.uColorGlass.mul(0.70), u.uColorFern.mul(0.82), 0.62).mul(
                fernCrisp.mul(0.62).add(fernFill.mul(0.16)).add(rimRime.mul(0.15))
              )
            );

          const domeCap = retint(
            vec3(0.70, 0.78, 0.84),
            vec3(u.uRetintIce.x, min(u.uRetintIce.y, 1.0), 1.0)
          );
          const col = min(colBase, domeCap).toVar();

          const alpha = clamp(
            float(0.008)
              .add(fres.mul(0.42))
              .add(rimLine.mul(0.48))
              .add(floorRing.mul(0.26))
              .add(topSheen.mul(0.12))
              .add(fernCrisp.mul(0.54))
              .add(fernFill.mul(0.13))
              .add(rimRime.mul(0.11)),
            0.0,
            0.82
          ).toVar();

          If(cracks.x.greaterThan(0.001).or(cracks.y.greaterThan(0.001)), () => {
            col.addAssign(u.uColorCrack.mul(cracks.y).mul(0.44).mul(u.uCrackIntensity));
            col.addAssign(
              retint(vec3(0.90, 0.98, 1.0), u.uRetintCore)
                .mul(cracks.x)
                .mul(0.96)
                .mul(u.uCrackIntensity)
            );
            alpha.assign(
              clamp(
                alpha.add(
                  cracks.x.mul(0.90).add(cracks.y.mul(0.36)).mul(min(1.0, u.uCrackIntensity))
                ),
                0.0,
                1.0
              )
            );
          });

          const finalCol = softCapHDR(col.mul(u.uOpacity).mul(u.uGlobalGlow), 0.90, 2.1);
          const finalAlpha = alpha.mul(u.uOpacity).toVar();
          Discard(finalAlpha.lessThan(0.004));
          out.assign(vec4(finalCol, finalAlpha));
        });

        return out;
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 5b. Dome Refraction Distortion Proxy — smooth interior only (zero rim)     */
/* ========================================================================== */

export function createDomeDistortionMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoDomeDistortion',
      transparent: false,
      depthWrite: false,
      depthTest: true,
      side: FrontSide
    },
    {
      uStrength: 0
    },
    (u) => {
      const vNormalV = varyingProperty('vec3', 'vNormalV');
      const vViewDirV = varyingProperty('vec3', 'vViewDirV');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');

      const vertexNode = Fn(() => {
        const world = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
        vWorldPos.assign(world.xyz);
        const mv = cameraViewMatrix.mul(world).toVar();
        const normW = modelNormalMatrix.mul(normalGeometry);
        const normV = cameraViewMatrix.mul(vec4(normW, 0.0)).xyz;
        vNormalV.assign(safeNorm3(normV, vec3(0.0, 0.0, 1.0)));
        vViewDirV.assign(safeNorm3(mv.xyz.negate(), vec3(0.0, 0.0, 1.0)));
        return cameraProjectionMatrix.mul(mv);
      })();

      const outputNode = Fn(() => {
        Discard(vWorldPos.y.lessThan(0.005).or(u.uStrength.lessThanEqual(0.001)));
        const N = safeNorm3(vNormalV, vec3(0.0, 0.0, 1.0)).toVar();
        const V = safeNorm3(vViewDirV, vec3(0.0, 0.0, 1.0));
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();
        const edgeFade = smoothstep(0.12, 0.48, ndv)
          .mul(float(1.0).sub(smoothstep(0.35, 0.95, ndv)))
          .toVar();
        const offset = N.xy.mul(edgeFade);
        return vec4(offset.mul(0.5).add(0.5), u.uStrength.mul(edgeFade), edgeFade);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 6a. Volumetric 3D Nova Core Orb — True 3D spoked plasma sphere (f13-f20)   */
/* ========================================================================== */

export function createNovaOrbMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoNovaOrb',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uProgress: 0,
      uIntensity: 0.85,
      uColorCore: new Color('#ecfcff'),
      uColorRing: new Color('#36d8ff'),
      uColorHalo: new Color('#0956be')
    },
    (u) => {
      const worldPos = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz;
      const vLocalDir = varying(safeNorm3(positionGeometry, vec3(0.0, 1.0, 0.0)), 'vLocalDir');
      const vNormalW = varying(
        safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz, vec3(0.0, 1.0, 0.0)),
        'vNormalW'
      );
      const vNormalV = varying(
        safeNorm3(
          cameraViewMatrix.mul(vec4(modelNormalMatrix.mul(normalGeometry), 0.0)).xyz,
          vec3(0.0, 0.0, 1.0)
        ),
        'vNormalV'
      );
      const vViewDir = varying(
        safeNorm3(cameraPosition.sub(worldPos), vec3(0.0, 0.0, 1.0)),
        'vViewDir'
      );

      const outputNode = Fn(() => {
        const N = safeNorm3(vNormalW, vec3(0.0, 1.0, 0.0));
        const V = safeNorm3(vViewDir, vec3(0.0, 0.0, 1.0));
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();

        const rn = safeSqrt(float(1.0).sub(sq(ndv))).toVar();
        const ang = safeAtan2(vNormalV.y, vNormalV.x).toVar();

        const ringWobble = snoise3(vLocalDir.mul(3.4).add(vec3(0.0, u.uTime.mul(1.8), 0.0))).mul(
          0.022
        );
        const dRing = rn.sub(0.91).add(ringWobble).div(0.072);
        const ring = exp(sq(dRing).negate()).mul(float(0.92).add(u.uProgress.mul(0.24))).toVar();

        const spoke1 = safePow(sin(ang.mul(24.0).add(u.uTime.mul(2.0))).mul(0.5).add(0.5), 4.2);
        const spoke2 = safePow(
          sin(ang.mul(38.0).sub(u.uTime.mul(1.6)).add(1.3)).mul(0.5).add(0.5),
          5.2
        );
        const volNoise = float(0.52).add(
          snoise01(vLocalDir.mul(4.2).sub(vec3(0.0, u.uTime.mul(2.2), 0.0))).mul(0.48)
        );
        const spokes = spoke1
          .mul(0.82)
          .add(spoke2.mul(0.48))
          .mul(volNoise)
          .mul(float(1.0).sub(smoothstep(0.80, 0.96, rn)))
          .mul(smoothstep(0.18, 0.38, rn))
          .toVar();

        const core = exp(rn.mul(-4.2))
          .mul(1.12)
          .add(float(1.0).sub(smoothstep(0.0, 0.36, rn)).mul(0.46))
          .toVar();

        const col0 = u.uColorHalo
          .mul(float(0.38).add(float(1.0).sub(smoothstep(0.35, 0.95, rn)).mul(0.40)))
          .add(u.uColorRing.mul(spokes.mul(0.96).add(ring.mul(0.92))))
          .add(u.uColorCore.mul(core.mul(0.88).add(ring.mul(0.36)).add(spokes.mul(0.28))));
        const col = softCapHDR(col0.mul(u.uIntensity).mul(u.uGlobalGlow), 0.94, 1.9);

        const alpha = clamp(
          float(0.26)
            .add(core.mul(0.58))
            .add(spokes.mul(0.56))
            .add(ring.mul(0.82))
            .mul(float(1.0).sub(smoothstep(0.92, 1.0, rn))),
          0.0,
          0.96
        ).toVar();
        Discard(alpha.lessThan(0.005));

        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 6b. Nova Core Soft Halo — View-space billboard + world-Y floor fade        */
/* ========================================================================== */

export function createNovaCoreMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoNovaCore',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uProgress: 0,
      uIntensity: 0.42,
      uColorCore: new Color('#ecfcff'),
      uColorRing: new Color('#36d8ff'),
      uColorHalo: new Color('#0854ba')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vWorldY = varyingProperty('float', 'vWorldY');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        const sx = length(modelWorldMatrix.mul(vec4(1.0, 0.0, 0.0, 0.0)).xyz);
        const sy = length(modelWorldMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        const centerW = modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        const { camRight, camUp } = getCameraBasisWorld();
        const worldPos = centerW
          .add(camRight.mul(positionGeometry.x.mul(sx)))
          .add(camUp.mul(positionGeometry.y.mul(sy)))
          .toVar();
        vWorldY.assign(worldPos.y);
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(worldPos, 1.0)));
      })();

      const outputNode = Fn(() => {
        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const floorFade = smoothstep(-0.02, 0.38, vWorldY).toVar();
        Discard(floorFade.lessThan(0.005));

        const ang = safeAtan2(p.y, p.x).toVar();

        const ray = safePow(sin(ang.mul(18.0).add(u.uTime.mul(2.1))).mul(0.5).add(0.5), 5.0)
          .mul(0.45)
          .add(safePow(sin(ang.mul(28.0).sub(u.uTime.mul(1.5))).mul(0.5).add(0.5), 6.0).mul(0.30));
        const core = exp(r.mul(-5.2)).mul(0.62).toVar();
        const halo = exp(r.mul(-3.6))
          .mul(0.36)
          .mul(float(1.0).sub(smoothstep(0.45, 1.0, r)))
          .toVar();
        const dRing = r.sub(0.52).div(0.065);
        const subtleRing = exp(sq(dRing).negate())
          .mul(float(0.28).add(u.uProgress.mul(0.14)))
          .toVar();

        const col0 = u.uColorHalo
          .mul(halo.mul(0.95))
          .add(u.uColorRing.mul(ray.mul(exp(r.mul(-2.2))).mul(0.58).add(subtleRing.mul(0.52))))
          .add(u.uColorCore.mul(core.mul(0.58)));
        const col = softCapHDR(col0.mul(floorFade).mul(u.uIntensity).mul(u.uGlobalGlow), 0.78, 2.2);

        const alpha = clamp(core.add(halo).add(subtleRing).mul(floorFade).mul(0.55), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.005));

        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 7a. 3D Volumetric Shatter Shock Shell (f21-f24)                            */
/* ========================================================================== */

export function createShatterShockMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoShatterShock',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: 0,
      uIntensity: 0.65,
      uColorCore: new Color('#e6fcff'),
      uColorRay: new Color('#1fd0f8'),
      uColorOuter: new Color('#0558a8')
    },
    (u) => {
      const worldPos = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz;
      const vLocalDir = varying(safeNorm3(positionGeometry, vec3(0.0, 1.0, 0.0)), 'vLocalDir');
      const vWorldPos = varying(worldPos, 'vWorldPos');
      const vNormalW = varying(
        safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz, vec3(0.0, 1.0, 0.0)),
        'vNormalW'
      );
      const vViewDir = varying(
        safeNorm3(cameraPosition.sub(worldPos), vec3(0.0, 0.0, 1.0)),
        'vViewDir'
      );

      const outputNode = Fn(() => {
        Discard(vWorldPos.y.lessThan(0.01));
        const floorFade = smoothstep(0.01, 0.28, vWorldPos.y).toVar();

        const N = safeNorm3(vNormalW, vec3(0.0, 1.0, 0.0));
        const V = safeNorm3(vViewDir, vec3(0.0, 0.0, 1.0));
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

        const fres = safePow(float(1.0).sub(ndv), 2.4).toVar();
        // Old noise.glsl.js ridged() hardcoded 4 octaves regardless of the 2nd arg.
        const shatterNoise = ridged(vLocalDir.mul(4.5).add(vec3(0.0, u.uAge.mul(1.4), 0.0)), 4);
        const band = smoothstep(0.28, 0.92, shatterNoise).toVar();
        const fade = smoothstep(0.0, 0.05, u.uAge)
          .mul(float(1.0).sub(smoothstep(0.22, 1.0, u.uAge)))
          .toVar();

        const col0 = mix(u.uColorOuter, u.uColorRay, float(0.35).add(fres.mul(0.55))).add(
          u.uColorCore.mul(safePow(fres, 2.8).mul(0.55).add(band.mul(0.28)))
        );
        const col = softCapHDR(
          col0
            .mul(fres.mul(0.85).add(band.mul(0.32)))
            .mul(fade)
            .mul(floorFade)
            .mul(u.uIntensity)
            .mul(u.uGlobalGlow),
          0.88,
          2.0
        );

        const alpha = clamp(
          fres.mul(0.72).add(band.mul(0.22)).mul(fade).mul(floorFade),
          0.0,
          0.85
        ).toVar();
        Discard(alpha.lessThan(0.005));

        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7b. Shatter Peak Burst — View-space god-rays + floor fade (no bloom wash!) */
/* ========================================================================== */

export function createShatterBurstMaterial(billboard = true) {
  return createUniformNodeMaterial(
    {
      name: billboard ? 'CryoShatterBurstBillboard' : 'CryoShatterBurstFloor',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: 0,
      uIntensity: 0.70,
      uBillboard: billboard ? 1.0 : 0.0,
      uColorCore: new Color('#e8fcff'),
      uColorRay: new Color('#18c8f2'),
      uColorOuter: new Color('#0558a8')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vWorldY = varyingProperty('float', 'vWorldY');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        const clipPos = vec4(0.0, 0.0, 0.0, 1.0).toVar();

        If(u.uBillboard.greaterThan(0.5), () => {
          const sx = length(modelWorldMatrix.mul(vec4(1.0, 0.0, 0.0, 0.0)).xyz);
          const sy = length(modelWorldMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          const centerW = modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          const { camRight, camUp } = getCameraBasisWorld();
          const worldPos = centerW
            .add(camRight.mul(positionGeometry.x.mul(sx)))
            .add(camUp.mul(positionGeometry.y.mul(sy)))
            .toVar();
          vWorldY.assign(worldPos.y);
          clipPos.assign(cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(worldPos, 1.0))));
        }).Else(() => {
          const world = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
          vWorldY.assign(world.y);
          clipPos.assign(cameraProjectionMatrix.mul(cameraViewMatrix.mul(world)));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const floorFade = select(
          u.uBillboard.greaterThan(0.5),
          smoothstep(-0.04, 0.52, vWorldY),
          float(1.0)
        ).toVar();
        Discard(floorFade.lessThan(0.005));

        const ang = safeAtan2(p.y, p.x).toVar();

        const rayA = safePow(sin(ang.mul(13.0).add(0.4)).mul(0.5).add(0.5), 10.5);
        const rayB = safePow(sin(ang.mul(21.0).sub(1.1)).mul(0.5).add(0.5), 13.5).mul(0.88);
        const rayC = safePow(sin(ang.mul(8.0).add(2.2)).mul(0.5).add(0.5), 8.5).mul(0.62);
        const rayVar = float(0.36).add(
          snoise01(vec3(cos(ang).mul(4.8), sin(ang).mul(4.8), 2.3)).mul(0.64)
        );
        const rays = max(rayA, max(rayB, rayC)).mul(rayVar);

        const rayReach = mix(0.98, 0.58, smoothstep(0.16, 0.88, u.uAge)).toVar();
        const rayTaper = safePow(clamp(float(1.0).sub(r.div(max(rayReach, 0.01))), 0.0, 1.0), 0.95);
        const rayEnergy = rays
          .mul(rayTaper)
          .mul(float(1.0).sub(smoothstep(0.05, max(rayReach, 0.051), r)))
          .mul(float(1.0).sub(smoothstep(0.28, 0.86, u.uAge)))
          .toVar();

        const coreFalloff = mix(10.8, 16.0, smoothstep(0.14, 0.88, u.uAge)).toVar();
        const core = exp(r.mul(coreFalloff).negate())
          .mul(0.92)
          .add(exp(r.mul(coreFalloff.mul(0.58)).negate()).mul(0.16))
          .toVar();

        const halo = exp(r.mul(-7.2))
          .mul(0.24)
          .mul(float(1.0).sub(smoothstep(0.45, 1.0, r)))
          .toVar();

        const fade = smoothstep(0.0, 0.04, u.uAge)
          .mul(float(1.0).sub(smoothstep(0.28, 1.0, u.uAge)))
          .toVar();
        const edgeClip = float(1.0).sub(smoothstep(0.80, 1.0, r)).toVar();

        const col0 = u.uColorOuter
          .mul(halo.mul(0.95).add(rayEnergy.mul(1.12)))
          .add(u.uColorRay.mul(rayEnergy.mul(0.86).add(exp(r.mul(-8.0)).mul(0.40))))
          .add(
            u.uColorCore.mul(
              core
                .mul(0.84)
                .add(rayEnergy.mul(0.22).mul(float(1.0).sub(smoothstep(0.0, 0.30, r))))
            )
          );
        const col = softCapHDR(
          col0.mul(fade).mul(edgeClip).mul(floorFade).mul(u.uIntensity).mul(u.uGlobalGlow),
          0.86,
          2.1
        );

        const total = core
          .add(rayEnergy.mul(0.95))
          .add(halo)
          .mul(fade)
          .mul(edgeClip)
          .mul(floorFade)
          .toVar();
        Discard(total.lessThan(0.005));

        return vec4(col, clamp(total.mul(0.65), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Flying Ice Shards — Crisp frosted 3D ice chunks (f21-f29+)              */
/* ========================================================================== */

export function createIceShardMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoIceShard',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uFade: 1,
      uIntensity: 0.76,
      uColorBody: new Color('#2278be'),
      uColorFrost: new Color('#72c6f2'),
      uColorRim: new Color('#e2f8ff')
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vLocalPos = varyingProperty('vec3', 'vLocalPos');
      const vSeed = varyingProperty('float', 'vSeed');

      // Custom vertexNode so vLocalPos is pre-instance geometry position and normals
      // transform via mat3(instanceMatrix) * normal (matching GLSL SHARD_VERT 1:1).
      const vertexNode = Fn((_, builder) => {
        const obj = builder.object;
        const isInstanced = Boolean(
          obj &&
            obj.isInstancedMesh &&
            obj.instanceMatrix &&
            obj.instanceMatrix.isInstancedBufferAttribute
        );

        vLocalPos.assign(positionGeometry);
        vSeed.assign(attribute('aSeed', 'float'));

        let world;
        let wn;
        if (isInstanced) {
          const matrices = obj.instanceMatrix;
          const instMat = buffer(matrices.array, 'mat4', Math.max(matrices.count, 1)).element(
            instanceIndex
          );
          const instPos = instMat.mul(vec4(positionGeometry, 1.0));
          world = modelWorldMatrix.mul(instPos).toVar();
          const instNorm = instMat.mul(vec4(normalGeometry, 0.0)).xyz;
          wn = modelWorldMatrix.mul(vec4(instNorm, 0.0)).xyz;
        } else {
          world = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
          wn = modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz;
        }

        vNormalW.assign(safeNorm3(wn, vec3(0.0, 1.0, 0.0)));
        vViewDir.assign(safeNorm3(cameraPosition.sub(world.xyz), vec3(0.0, 0.0, 1.0)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        // Matches ShaderMaterial's single-pass DoubleSide (forceSinglePass: true) gl_FrontFacing behavior.
        const N = safeNorm3(vNormalW, vec3(0.0, 1.0, 0.0)).toVar();
        const V = safeNorm3(vViewDir, vec3(0.0, 0.0, 1.0)).toVar();
        If(frontFacing.not(), () => {
          N.assign(N.negate());
        });

        const L = safeNorm3(u.uLightDir, vec3(0.0, 1.0, 0.0)).toVar();
        const ndv = clamp(dot(N, V), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 1.85).toVar();
        const ndl = clamp(dot(N, L).mul(0.5).add(0.5), 0.0, 1.0);
        const spec = safePow(clamp(dot(reflect(V.negate(), N), L), 0.0, 1.0), 22.0);

        const cloud = snoise01(vLocalPos.mul(2.8).add(vec3(vSeed.mul(17.0)))).toVar();
        const edgeDist = length(vLocalPos.xz);
        const rimFrost = smoothstep(0.42, 0.95, edgeDist).toVar();

        const col0 = mix(
          u.uColorBody.mul(0.62),
          u.uColorFrost.mul(0.80),
          float(0.24).add(cloud.mul(0.44)).add(ndl.mul(0.24))
        );
        const col1 = mix(col0, u.uColorRim.mul(0.88), clamp(fres.mul(0.58).add(rimFrost.mul(0.38)), 0.0, 1.0))
          .add(u.uColorRim.mul(spec.mul(0.34).add(fres.mul(0.24))));
        const col = softCapHDR(col1.mul(u.uIntensity).mul(u.uFade).mul(u.uGlobalGlow), 0.82, 2.0);

        const alpha = clamp(
          float(0.68).add(cloud.mul(0.14)).add(fres.mul(0.20)).add(rimFrost.mul(0.12)).mul(u.uFade),
          0.0,
          0.94
        ).toVar();
        Discard(alpha.lessThan(0.006));

        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. GPU-Analytic Low Puffy Broken Snow Powder Cloud (f22-f29+)              */
/* ========================================================================== */

export function createSnowCloudMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoSnowCloud',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: -1,
      uSpeedScale: 1.0,
      uSizeScale: 1.0,
      uOpacity: 0.22,
      uFade: 1.0,
      uColorLight: new Color('#c2e4fa'),
      uColorMid: new Color('#70acd6'),
      uColorShadow: new Color('#244a72')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vT = varyingProperty('float', 'vT');
      const vSeed = varyingProperty('float', 'vSeed');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3').toVar();
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4').toVar();

        vUv.assign(uv());
        const delay = aParams.x;
        const life = aParams.y;
        const size0 = aParams.z;
        const seed = aParams.w;
        vSeed.assign(seed);

        const age = u.uAge.sub(delay).toVar();
        const t = age.div(max(life, 1e-4)).toVar();
        vT.assign(t);
        vWorldPos.assign(vec3(0.0));

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = float(1.05);
          const travel = float(1.0).sub(exp(k.negate().mul(age))).div(k);
          const basePos = aStart.add(aVel.mul(u.uSpeedScale).mul(travel)).toVar();
          const drift = curlNoise(aStart.mul(0.42).add(vec3(0.0, age.mul(0.18), seed.mul(5.0))))
            .mul(0.24)
            .mul(age)
            .toVar();
          const pos = vec3(
            basePos.x.add(drift.x),
            max(0.18, basePos.y.add(age.mul(0.04))).add(drift.y.mul(0.28)),
            basePos.z.add(drift.z)
          );

          const worldCenter = modelWorldMatrix.mul(vec4(pos, 1.0));
          vWorldPos.assign(worldCenter.xyz);
          const mv = cameraViewMatrix.mul(worldCenter).toVar();

          const grow = smoothstep(0.0, 0.14, t);
          const size = size0.mul(u.uSizeScale).mul(mix(0.75, 1.24, t)).mul(grow);

          const rot = seed.sub(0.5).mul(1.1).mul(age).add(seed.mul(6.2831));
          const corner = rot2(rot).mul(positionGeometry.xy.mul(size));
          mv.xy.addAssign(corner);
          clipPos.assign(cameraProjectionMatrix.mul(mv));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        // Sample scene depth unconditionally before Discard for WGSL uniform control flow
        const depthFade = softFade(vWorldPos, 0.35).toVar();

        Discard(vT.lessThan(0.0).or(vT.greaterThan(1.0)));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const d = length(c).toVar();
        Discard(d.greaterThan(1.0));

        const n1 = fbm3(vec3(c.mul(2.15), vSeed.mul(23.0).add(u.uTime.mul(0.14)))).toVar();
        const n2 = snoise3(vec3(c.mul(4.4), vSeed.mul(41.0).sub(u.uTime.mul(0.10)))).mul(0.28);
        const edgeDist = d.add(n1.mul(0.50)).add(n2.mul(0.26));
        const puffBase = float(1.0).sub(smoothstep(0.16, 0.84, edgeDist));
        const wisp = smoothstep(-0.18, 0.48, n1.add(float(1.0).sub(d).mul(0.32)));
        const puff = puffBase.mul(mix(0.45, 1.0, wisp)).toVar();
        Discard(puff.lessThan(0.012));

        const lit = clamp(float(0.48).add(c.y.mul(0.42)).add(n1.mul(0.36)), 0.0, 1.0);
        const col = mix(u.uColorShadow, mix(u.uColorMid, u.uColorLight, lit), smoothstep(0.05, 0.85, puff));

        const lifeFade = smoothstep(0.0, 0.14, vT).mul(float(1.0).sub(smoothstep(0.55, 1.0, vT)));
        const alpha = puff.mul(lifeFade).mul(u.uOpacity).mul(u.uFade).mul(depthFade).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(0.68).mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 10. GPU-Analytic Velocity-Stretched Ice Streaks (Impact + Shatter!)        */
/* ========================================================================== */

export function createStreakCloudMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoStreakCloud',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: -1,
      uGravity: -3.2,
      uDrag: 0.48,
      uStretch: 0.45,
      uIntensity: 0.82,
      uColorCore: new Color('#e8fcff'),
      uColorEdge: new Color('#1ec6f5')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vT = varyingProperty('float', 'vT');
      const vSeed = varyingProperty('float', 'vSeed');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3').toVar();
        const aParams = attribute('aParams', 'vec4').toVar();

        vUv.assign(uv());
        const delay = aParams.x;
        const life = aParams.y;
        const size0 = aParams.z;
        vSeed.assign(aParams.w);

        const age = u.uAge.sub(delay).toVar();
        const t = age.div(max(life, 1e-4)).toVar();
        vT.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = max(u.uDrag, 1e-3).toVar();
          const decay = exp(k.negate().mul(age)).toVar();
          const travel = float(1.0).sub(decay).div(k);
          const pos = aStart
            .add(aVel.mul(travel))
            .add(vec3(0.0, u.uGravity.mul(0.5).mul(age).mul(age), 0.0));

          const instVel = aVel.mul(decay).add(vec3(0.0, u.uGravity.mul(age), 0.0));
          const mv = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0))).toVar();

          const velView = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(instVel, 0.0))).xyz.toVar();
          const dir = safeNorm2(velView.xy, vec2(0.0, 1.0)).toVar();
          const perp = vec2(dir.y.negate(), dir.x);

          const grow = smoothstep(0.0, 0.08, t);
          const size = size0.mul(mix(1.0, 0.38, t)).mul(grow).toVar();
          const lenMul = float(1.6).add(u.uStretch.mul(length(velView.xy)));

          const corner = dir
            .mul(positionGeometry.y.mul(size).mul(lenMul))
            .add(perp.mul(positionGeometry.x.mul(size)));
          mv.xy.addAssign(corner);
          clipPos.assign(cameraProjectionMatrix.mul(mv));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vT.lessThan(0.0).or(vT.greaterThan(1.0)));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const width = float(1.0).sub(smoothstep(0.0, 1.0, abs(c.x).mul(2.8)));
        const len = float(1.0).sub(smoothstep(0.0, 1.0, abs(c.y)));
        const mask = safePow(width.mul(len), 1.35).toVar();
        Discard(mask.lessThan(0.008));

        const fade = smoothstep(0.0, 0.06, vT)
          .mul(float(1.0).sub(smoothstep(0.42, 1.0, vT)))
          .toVar();
        const col0 = mix(u.uColorEdge, u.uColorCore, smoothstep(0.35, 0.94, mask));
        const col = softCapHDR(col0.mul(mask).mul(fade).mul(u.uIntensity).mul(u.uGlobalGlow), 0.86, 1.8);

        return vec4(col, clamp(mask.mul(fade), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 11. GPU-Analytic Twinkling Ice Glitter / Diamond Dust (f22-f29+)           */
/* ========================================================================== */

export function createGlitterMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoGlitter',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: -1,
      uIntensity: 0.90,
      uFade: 1.0,
      uColorCore: new Color('#ecfcff'),
      uColorEdge: new Color('#36c8f8')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vT = varyingProperty('float', 'vT');
      const vSeed = varyingProperty('float', 'vSeed');
      const vTwinkle = varyingProperty('float', 'vTwinkle');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3').toVar();
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4').toVar();

        vUv.assign(uv());
        const delay = aParams.x;
        const life = aParams.y;
        const size0 = aParams.z;
        const seed = aParams.w;
        vSeed.assign(seed);

        const age = u.uAge.sub(delay).toVar();
        const t = age.div(max(life, 1e-4)).toVar();
        vT.assign(t);
        vTwinkle.assign(0.0);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = float(1.20);
          const travel = float(1.0).sub(exp(k.negate().mul(age))).div(k);
          const drift = curlNoise(
            aStart.mul(0.75).add(vec3(0.0, u.uTime.mul(0.45), seed.mul(9.0)))
          )
            .mul(0.28)
            .mul(age);
          const pos = aStart
            .add(aVel.mul(travel))
            .add(vec3(0.0, age.mul(age).mul(-0.12), 0.0))
            .add(drift);

          const mv = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0))).toVar();
          const twinkle = float(0.45)
            .add(sin(u.uTime.mul(11.0).add(seed.mul(43.0))).mul(0.55))
            .toVar();
          vTwinkle.assign(twinkle);

          const size = size0.mul(mix(1.0, 0.42, t)).mul(float(0.65).add(twinkle.mul(0.55)));
          mv.xy.addAssign(positionGeometry.xy.mul(size));
          clipPos.assign(cameraProjectionMatrix.mul(mv));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vT.lessThan(0.0).or(vT.greaterThan(1.0)));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const d = length(c).toVar();
        Discard(d.greaterThan(1.0));

        const dotGlow = exp(d.mul(-5.0)).toVar();
        const star = exp(abs(c.x).mul(-14.0))
          .mul(exp(abs(c.y).mul(-3.8)))
          .add(exp(abs(c.y).mul(-14.0)).mul(exp(abs(c.x).mul(-3.8))));
        const mask = clamp(dotGlow.add(star.mul(0.34)), 0.0, 1.15)
          .mul(float(1.0).sub(smoothstep(0.5, 1.0, d)))
          .toVar();

        const fade = smoothstep(0.0, 0.08, vT)
          .mul(float(1.0).sub(smoothstep(0.55, 1.0, vT)))
          .mul(u.uFade)
          .toVar();
        const col0 = mix(u.uColorEdge, u.uColorCore, smoothstep(0.22, 0.85, dotGlow));
        const col = softCapHDR(
          col0.mul(mask).mul(fade).mul(vTwinkle).mul(u.uIntensity).mul(u.uGlobalGlow),
          0.88,
          1.8
        );

        return vec4(col, clamp(mask.mul(fade), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 12. Soft Floor Glow Disc under Spike Clusters & Centre Impact              */
/* ========================================================================== */

export function createGlowDiscMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'CryoGlowDisc',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: FrontSide
    },
    {
      uIntensity: 0,
      uColorCore: new Color('#58d8ff'),
      uColorEdge: new Color('#0a5890')
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const p = vUv.sub(0.5).mul(2.0);
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const oneMinusR = float(1.0).sub(r).toVar();
        const glow = safePow(oneMinusR, 2.6).toVar();
        const col0 = mix(u.uColorEdge, u.uColorCore, safePow(oneMinusR, 3.2));
        const alpha = clamp(glow.mul(u.uIntensity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));
        const col = softCapHDR(col0.mul(glow).mul(u.uIntensity).mul(u.uGlobalGlow), 0.55, 2.0);
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}
