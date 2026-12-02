import {
  AdditiveBlending,
  NormalBlending,
  DoubleSide,
  FrontSide,
  BackSide,
  Color,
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
  clamp,
  cos,
  dot,
  exp,
  floor,
  length,
  max,
  min,
  mix,
  mod,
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
  cameraViewMatrix,
  cameraProjectionMatrix,
  cameraPosition
} from 'three/tsl';
import { fbm3, snoise3, snoise01, voronoi2 } from '../../../shaders/tsl/noise.js';
import { softFade } from '../../../shaders/tsl/common.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { safeAtan2, safeNorm2, safeNorm3, safePow, sq } from '../../../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';
import { getSporeCloudAtlas } from './SporeTextures.js';

/* ========================================================================== */
/* Shared TSL Cap Deformation (used identically by outer cap & inner veins)   */
/* ========================================================================== */
const deformCapVertex = /*@__PURE__*/ Fn(([posIn, flatten, pulse, wither, time]) => {
  const pos = vec3(posIn);
  const ang = safeAtan2(pos.z, pos.x).toVar();
  const h = clamp(pos.y, 0.0, 1.0).toVar();

  // Tall jellyfish dome (flatten=0) -> wide saucer umbrella at f13..f16 (flatten=1)
  const radialExpand = mix(1.0, 1.48, flatten);
  const heightSquash = mix(1.0, 0.58, flatten);

  const rimWeight = float(1.0).sub(smoothstep(0.0, 0.68, h)).toVar();
  const scallop = float(1.0).add(
    rimWeight.mul(
      sin(ang.mul(7.0).add(time.mul(2.4)))
        .mul(0.030)
        .add(sin(ang.mul(11.0).sub(time.mul(1.9))).mul(0.018))
    )
  );
  const breath = float(1.0).add(pulse.mul(rimWeight.mul(0.14).add(0.05)));

  const wCrinkle = float(1.0).sub(
    wither.mul(0.14).mul(float(0.5).add(sin(ang.mul(6.0).add(h.mul(8.0))).mul(0.5)))
  );
  const wScale = mix(1.0, 0.20, sq(wither)).toVar();

  const xzFactor = radialExpand.mul(scallop).mul(breath).mul(wCrinkle).mul(wScale);
  const outXZ = pos.xz.mul(xzFactor);
  const outY = h.mul(heightSquash).sub(wither.mul(0.20).mul(rimWeight)).mul(wScale);
  return vec3(outXZ.x, outY, outXZ.y);
});

/* ========================================================================== */
/* 1. Floor Shadow / Soil Blotch + Velvety Bioluminescent Reflection Pool     */
/* ========================================================================== */

export function createSporeFloorPoolMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeFloorPool',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uDarkRadius: 1.8,
      uDarkStrength: 0.0,
      uGlowCyan: 0.0,
      uGlowViolet: 0.0,
      uEmberAmount: 0.0,
      uColorCyan: new Color('#26e8ff'),
      uColorViolet: new Color('#9c3dff'),
      uRetintMagenta: new Vector3(0, 1, 1),
      uRetintTeal: new Vector3(0, 1, 1)
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const r = length(vLocalXZ).toVar();
        Discard(r.greaterThan(7.4));

        // Dark organic shadow puddle hugging the central root knot & darkened husk
        const n1 = snoise3(vec3(vLocalXZ.mul(1.25), 1.4));
        const n2 = snoise3(vec3(vLocalXZ.mul(2.8), 5.2));
        const warpedR = r.add(n1.mul(0.30)).add(n2.mul(0.10));
        const drHi = max(u.uDarkRadius, 0.05).toVar();
        const drLo = min(u.uDarkRadius.mul(0.25), drHi.sub(1e-4));
        const darkMask = float(1.0).sub(smoothstep(drLo, drHi, warpedR)).mul(u.uDarkStrength);

        // Velvety floor bounce glow (cyan during f12-f16 peak, rich purple-violet in f23-f29)
        const cyanFront = exp(sq(length(vLocalXZ.sub(vec2(0.0, 1.75))).div(1.65)).negate()).mul(u.uGlowCyan);
        const cyanMid = exp(sq(r.div(2.55)).negate()).mul(u.uGlowCyan).mul(0.30);

        const violetFront = exp(sq(length(vLocalXZ.sub(vec2(0.0, 1.95))).div(1.95)).negate()).mul(u.uGlowViolet);
        const violetRing = exp(sq(r.div(3.85)).negate()).mul(u.uGlowViolet).mul(0.44);

        const shimmer = float(0.86).add(snoise3(vec3(vLocalXZ.mul(1.4), u.uTime.mul(0.65))).mul(0.14));

        // Warm glowing decay embers nestled around the darkened husk base (f26-f29)
        const emberRing = smoothstep(0.30, 0.72, r).mul(float(1.0).sub(smoothstep(1.35, 2.35, r)));
        const vCell = voronoi2(vLocalXZ.mul(3.4).add(vec2(1.7, 3.1))).toVar();
        const emberDot = float(1.0)
          .sub(smoothstep(0.04, 0.32, vCell.x))
          .mul(step(0.38, vCell.y))
          .mul(emberRing)
          .mul(u.uEmberAmount);
        const emberFlicker = float(0.82).add(sin(u.uTime.mul(5.0).add(vCell.y.mul(37.0))).mul(0.18));
        const emberCol = retint(vec3(2.25, 0.72, 0.12), u.uRetintMagenta).mul(emberDot).mul(emberFlicker).toVar();

        const glowRaw = u.uColorCyan
          .mul(cyanFront.mul(0.48).add(cyanMid.mul(0.24)))
          .add(u.uColorViolet.mul(violetFront.mul(0.92).add(violetRing.mul(0.42))))
          .mul(shimmer);
        const glowCol = min(glowRaw.mul(u.uGlobalGlow), vec3(1.48)).toVar();

        const glowAmt = clamp(max(glowCol.r, max(glowCol.g, glowCol.b)), 0.0, 1.0).toVar();
        const emberAmt = clamp(max(emberCol.r, max(emberCol.g, emberCol.b)), 0.0, 1.0);
        const alpha = clamp(max(max(darkMask.mul(0.90), glowAmt.mul(0.70)), emberAmt), 0.0, 0.95)
          .mul(u.uOpacity)
          .toVar();
        Discard(alpha.lessThan(0.004));

        const baseDark = retint(vec3(0.005, 0.010, 0.020), u.uRetintTeal);
        const col = mix(baseDark, glowCol, smoothstep(0.03, 0.55, glowAmt)).add(emberCol.mul(u.uGlobalGlow));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Glowing Organic Branching Root Veins (f02-f29+, thick & sprawling)      */
/* ========================================================================== */

export function createSporeRootsMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeRoots',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uGrowRadius: 0.0,
      uPulseBoost: 0.0,
      uWither: 0.0,
      uColorCyan: new Color('#16ecff'),
      uColorViolet: new Color('#8c32ff'),
      uColorCore: new Color('#a6fbff')
    },
    (u) => {
      const vDist = varyingProperty('float', 'vDist');
      const vHueMix = varyingProperty('float', 'vHueMix');
      const vRootId = varyingProperty('float', 'vRootId');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');

      const vertexNode = Fn(() => {
        const aDist = attribute('aDist', 'float');
        const aHueMix = attribute('aHueMix', 'float');
        const aRootId = attribute('aRootId', 'float');

        vDist.assign(aDist);
        vHueMix.assign(aHueMix);
        vRootId.assign(aRootId);

        const reveal = float(1.0)
          .sub(smoothstep(u.uGrowRadius.sub(0.42), u.uGrowRadius.add(0.02), aDist))
          .toVar();

        const wiggleX = sin(aDist.mul(2.8).sub(u.uTime.mul(2.0)).add(aRootId.mul(17.0)))
          .mul(0.008)
          .mul(reveal);
        const wiggleZ = cos(aDist.mul(2.5).sub(u.uTime.mul(1.7)).add(aRootId.mul(11.0)))
          .mul(0.008)
          .mul(reveal);
        const pos = vec3(
          positionGeometry.x.add(wiggleX),
          positionGeometry.y.mul(mix(0.04, 1.0, reveal)),
          positionGeometry.z.add(wiggleZ)
        );

        const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(worldPos.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vDist.greaterThan(u.uGrowRadius.add(0.05))));

        const tipCut = float(1.0)
          .sub(smoothstep(u.uGrowRadius.sub(0.16), u.uGrowRadius.add(0.04), vDist))
          .toVar();
        Discard(tipCut.lessThanEqual(0.004));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();

        // Richly saturated bioluminescent cyan <-> vivid deep violet roots (sculpted 3D cords!)
        const waveHue = sin(vDist.mul(1.20).sub(u.uTime.mul(0.95)).add(vRootId.mul(19.0)))
          .mul(0.5)
          .add(0.5);
        const hueT = clamp(mix(vHueMix, waveHue, 0.34), 0.0, 1.0);
        // Tips glow crisp electric cyan
        const tipCyanBias = smoothstep(u.uGrowRadius.sub(1.10), u.uGrowRadius.sub(0.06), vDist).mul(0.68);
        const baseCol = mix(u.uColorCyan, u.uColorViolet, clamp(hueT.sub(tipCyanBias), 0.0, 1.0)).toVar();

        const flow = sin(vDist.mul(2.2).sub(u.uTime.mul(3.6)).add(vRootId.mul(13.0)))
          .mul(0.5)
          .add(0.5);
        const pulse = float(0.84)
          .add(safePow(flow, 2.0).mul(0.20))
          .add(u.uPulseBoost.mul(0.24));

        // Strong cylindrical volume shading so thick main roots read as sculpted glowing veins
        const coreRidge = safePow(ndv, 1.45).toVar();
        const rimDark = mix(0.22, 1.0, coreRidge);
        const hotLine = safePow(ndv, 6.0).mul(0.26);
        const tipFlash = smoothstep(u.uGrowRadius.sub(0.42), u.uGrowRadius.sub(0.04), vDist).mul(0.26);

        // Slight darkening near base during wither while outer veins keep bioluminescent glow
        const witherDim = mix(1.0, float(0.80).add(smoothstep(0.8, 3.2, vDist).mul(0.16)), u.uWither);

        const spineCol = mix(baseCol.mul(1.25), u.uColorCore, 0.24);
        const col0 = baseCol
          .mul(rimDark.mul(0.94).add(coreRidge.mul(0.22)))
          .add(spineCol.mul(hotLine.add(tipFlash)));
        const col = min(col0.mul(pulse).mul(witherDim).mul(u.uIntensity).mul(u.uGlobalGlow), vec3(1.38));

        return vec4(col, clamp(tipCut.mul(u.uOpacity), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Translucent Jellyfish Stalk & Ruffled Collar Skirt                      */
/* ========================================================================== */

export function createSporeStalkMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeStalk',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uWither: 0.0,
      uPulseBoost: 0.0,
      uColorCyan: new Color('#36ecff'),
      uColorTeal: new Color('#09364f'),
      uColorViolet: new Color('#8c46ff'),
      uColorHusk: new Color('#160d28')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vLocalPos = varyingProperty('vec3', 'vLocalPos');

      const vertexNode = Fn(() => {
        const texUv = uv();
        vUv.assign(texUv);
        const h = clamp(texUv.y, 0.0, 1.0).toVar();
        const swayMask = h.mul(float(1.0).sub(u.uWither.mul(0.75)));
        const pos = vec3(
          positionGeometry.x.add(sin(u.uTime.mul(1.7).add(h.mul(3.5))).mul(0.026).mul(swayMask)),
          positionGeometry.y,
          positionGeometry.z.add(cos(u.uTime.mul(1.4).add(h.mul(3.0))).mul(0.020).mul(swayMask))
        ).toVar();

        vLocalPos.assign(pos);
        const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(worldPos.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 2.3).toVar();

        const ang = safeAtan2(vLocalPos.z, vLocalPos.x).toVar();
        const ribs = sin(ang.mul(8.0).add(snoise3(vLocalPos.mul(2.4)).mul(1.6)))
          .mul(0.5)
          .add(0.5)
          .toVar();
        const vein = smoothstep(0.58, 0.92, ribs).toVar();
        const riseFlow = sin(vUv.y.mul(8.0).sub(u.uTime.mul(2.8)).add(ang.mul(2.0)))
          .mul(0.5)
          .add(0.5);

        // Translucent dark-teal interior with crisp glassy cyan edges
        const bodyCol = mix(u.uColorTeal.mul(0.28), u.uColorCyan.mul(0.72), fres.mul(0.78).add(vein.mul(0.14)))
          .add(u.uColorViolet.mul(float(1.0).sub(vUv.y).mul(float(0.55).add(ribs.mul(0.45))).mul(0.18)))
          .add(
            u.uColorCyan
              .mul(fres.mul(0.42).add(riseFlow.mul(vein).mul(0.14)))
              .mul(float(1.0).add(u.uPulseBoost.mul(0.35)))
          );

        // Darkened withered abyssal husk stalk
        const huskCol = mix(u.uColorHusk.mul(0.18), u.uColorViolet.mul(0.20), fres.mul(0.55)).add(
          u.uColorTeal.mul(fres).mul(0.10)
        );
        const col0 = mix(bodyCol, huskCol, u.uWither);

        const topFade = float(1.0).sub(smoothstep(0.84, 1.0, vUv.y));
        const col = min(col0.mul(u.uIntensity).mul(u.uGlobalGlow), vec3(1.25));
        const alpha = clamp(
          mix(0.32, 0.80, fres.mul(0.65).add(u.uWither.mul(0.45)))
            .mul(topFade)
            .mul(u.uOpacity),
          0.0,
          0.88
        ).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ---- Ruffled Jellyfish Collar / Velum Skirt ---- */

export function createSporeSkirtMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeSkirt',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uPulse: 0.0,
      uPulseBoost: 0.0,
      uColorCyan: new Color('#36e4ff'),
      uColorCore: new Color('#9ef2ff')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');

      const vertexNode = Fn(() => {
        const texUv = uv();
        vUv.assign(texUv);
        const hem = smoothstep(0.0, 1.0, float(1.0).sub(texUv.y)).toVar();
        const ang = safeAtan2(positionGeometry.z, positionGeometry.x).toVar();
        const ruffle = sin(ang.mul(9.0).add(u.uTime.mul(2.2))).mul(0.072).mul(hem);
        const flare = float(1.0).add(u.uPulse.mul(0.14).mul(hem));
        const radDir = safeNorm2(positionGeometry.xz.add(vec2(1e-5)));
        const outXZ = positionGeometry.xz.mul(flare).add(radDir.mul(ruffle));
        const outY = positionGeometry.y.add(sin(ang.mul(9.0).sub(u.uTime.mul(1.8))).mul(0.032).mul(hem));
        const pos = vec3(outXZ.x, outY, outXZ.y);

        const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(worldPos.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 2.2).toVar();

        const hemFade = smoothstep(0.0, 0.16, vUv.y).mul(float(1.0).sub(smoothstep(0.68, 1.0, vUv.y)));
        const hemGlow = float(1.0).sub(smoothstep(0.04, 0.36, vUv.y)).mul(0.36).toVar();

        const col0 = mix(
          u.uColorCyan.mul(0.44),
          u.uColorCore.mul(0.85),
          fres.mul(0.62).add(hemGlow.mul(0.35))
        );
        const col = min(
          col0.mul(float(1.0).add(u.uPulseBoost.mul(0.25))).mul(u.uIntensity).mul(u.uGlobalGlow),
          vec3(1.05)
        );

        const alpha = clamp(
          float(0.12).add(fres.mul(0.36)).add(hemGlow.mul(0.18)).mul(hemFade).mul(u.uOpacity),
          0.0,
          0.56
        ).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Translucent Glassy Cyan Jellyfish-Bell Cap (Dark Inside + Bright Rim!)  */
/* ========================================================================== */

export function createSporeCapMaterial(isFront = true) {
  return createUniformNodeMaterial(
    {
      name: isFront ? 'SporeCapFront' : 'SporeCapBack',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: isFront ? FrontSide : BackSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uFlatten: 0.0,
      uPulse: 0.0,
      uPulseBoost: 0.0,
      uCoreCharge: 0.0,
      uWither: 0.0,
      uIsFront: isFront ? 1.0 : 0.0,
      uColorCyan: new Color('#26e6ff'),
      uColorTeal: new Color('#062a42'),
      uColorMagenta: new Color('#ff3ec8'),
      uColorRim: new Color('#8ef4ff')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vBellPos = varyingProperty('vec3', 'vBellPos');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        vBellPos.assign(positionGeometry);
        const p = deformCapVertex(positionGeometry, u.uFlatten, u.uPulse, u.uWither, u.uTime);

        const radialExpand = max(mix(1.0, 1.48, u.uFlatten), 0.1);
        const heightSquash = max(mix(1.0, 0.58, u.uFlatten), 0.1);
        const n = safeNorm3(
          vec3(
            normalGeometry.x.div(radialExpand),
            normalGeometry.y.div(heightSquash),
            normalGeometry.z.div(radialExpand)
          )
        );

        const worldPos = modelWorldMatrix.mul(vec4(p, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(n, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(worldPos.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();

        const h = clamp(vBellPos.y, 0.0, 1.0).toVar();
        const ang = safeAtan2(vBellPos.z, vBellPos.x);

        // Translucent dark glassy bell: ultra-clear center, razor-crisp glowing cyan Fresnel rim!
        const oneMinusNdv = float(1.0).sub(ndv).toVar();
        const fresWide = safePow(oneMinusNdv, 2.5).toVar();
        const fresRim = safePow(oneMinusNdv, 5.0).toVar();

        const jellyNoise = snoise01(vBellPos.mul(2.6).add(vec3(0.0, u.uTime.mul(-0.4), 0.0))).toVar();
        const ribLines = sin(ang.mul(14.0).add(jellyNoise.mul(1.1)))
          .mul(0.5)
          .add(0.5);
        const subtleVeins = smoothstep(0.68, 0.96, ribLines)
          .mul(float(1.0).sub(smoothstep(0.22, 0.90, h)))
          .mul(0.08);

        // Delicate rounded glassy lower bell margin (no opaque white horizontal stripe!)
        const rimLip = float(1.0)
          .sub(smoothstep(0.015, 0.15, h))
          .mul(smoothstep(-0.02, 0.03, h))
          .toVar();

        // Subtle deep-pink inner apex translucency right where veins originate
        const crownPink = smoothstep(0.56, 0.98, h)
          .mul(float(0.34).add(u.uPulseBoost.mul(0.16)))
          .mul(float(1.0).sub(fresWide.mul(0.65)))
          .toVar();
        const pinkPulse = float(0.88).add(sin(u.uTime.mul(4.5).sub(h.mul(5.0))).mul(0.12)).toVar();

        const col = vec3(0.0).toVar();
        const alpha = float(0.0).toVar();

        If(u.uIsFront.lessThan(0.5), () => {
          // Back translucent glass wall: dark abyssal interior so background & veins clearly show through!
          col.assign(
            u.uColorTeal
              .mul(float(0.16).add(fresWide.mul(0.22)))
              .add(u.uColorCyan.mul(fresWide.mul(0.28).add(rimLip.mul(0.16)).add(0.03)))
              .add(u.uColorMagenta.mul(crownPink.mul(0.42).mul(pinkPulse)))
              .add(u.uColorCyan.mul(u.uCoreCharge.mul(0.18).mul(smoothstep(0.10, 0.78, h))))
          );
          alpha.assign(
            float(0.09)
              .add(fresWide.mul(0.24))
              .add(crownPink.mul(0.08))
              .add(rimLip.mul(0.12))
              .mul(u.uOpacity)
          );
        }).Else(() => {
          // Front glass membrane: dark transparent center + crisp icy-cyan Fresnel silhouette rim!
          const frontBase = u.uColorTeal
            .mul(float(0.08).add(jellyNoise.mul(0.08)))
            .add(u.uColorCyan.mul(fresWide.mul(0.58).add(rimLip.mul(0.28)).add(0.03).add(subtleVeins)))
            .add(u.uColorRim.mul(fresRim.mul(1.02).add(rimLip.mul(0.22))))
            .add(u.uColorMagenta.mul(crownPink.mul(0.22).mul(pinkPulse)))
            .add(u.uColorCyan.mul(u.uCoreCharge.mul(0.22).mul(float(0.20).add(fresWide.mul(0.80)))));
          col.assign(frontBase.mul(float(1.0).add(u.uPulseBoost.mul(0.14))));

          alpha.assign(
            float(0.05)
              .add(fresWide.mul(0.36))
              .add(fresRim.mul(0.46))
              .add(rimLip.mul(0.18))
              .mul(u.uOpacity)
          );
        });

        const finalCol = min(
          col.mul(mix(1.0, 0.30, u.uWither)).mul(u.uIntensity).mul(u.uGlobalGlow),
          vec3(1.36)
        );
        const finalAlpha = clamp(alpha, 0.0, 0.76).toVar();
        Discard(finalAlpha.lessThan(0.004));
        return vec4(finalCol, finalAlpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. 3D Interior Thin Pulsing Magenta/Pink Cap Veins                         */
/* ========================================================================== */

export function createSporeCapVeinMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeCapVeins',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uFlatten: 0.0,
      uPulse: 0.0,
      uPulseBoost: 0.0,
      uWither: 0.0,
      uColorMagenta: new Color('#ff42ca'),
      uColorCore: new Color('#ffb8f0'),
      uColorViolet: new Color('#b238ff')
    },
    (u) => {
      const vDist = varyingProperty('float', 'vDist');
      const vSeed = varyingProperty('float', 'vSeed');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');

      const vertexNode = Fn(() => {
        vDist.assign(attribute('aDist', 'float'));
        vSeed.assign(attribute('aSeed', 'float'));

        const p = deformCapVertex(positionGeometry, u.uFlatten, u.uPulse, u.uWither, u.uTime);
        const worldPos = modelWorldMatrix.mul(vec4(p, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(worldPos.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();

        const wave = sin(vDist.mul(8.0).sub(u.uTime.mul(4.8)).add(vSeed.mul(12.0)))
          .mul(0.5)
          .add(0.5);
        const crownHot = float(1.0).sub(smoothstep(0.0, 0.30, vDist));
        const tipFade = float(1.0).sub(smoothstep(0.72, 1.02, vDist));

        // Vivid thin pink-magenta veins clearly visible through dark translucent glass bell
        const baseCol = mix(u.uColorMagenta, u.uColorViolet, smoothstep(0.58, 0.96, vDist).mul(0.30));
        const col0 = mix(
          baseCol.mul(1.05),
          u.uColorCore.mul(1.25),
          crownHot.mul(0.48).add(safePow(ndv, 2.5).mul(0.22))
        );
        const col = min(
          col0
            .mul(float(0.86).add(wave.mul(0.24)).add(u.uPulseBoost.mul(0.30)))
            .mul(mix(1.0, 0.36, u.uWither))
            .mul(u.uIntensity)
            .mul(u.uGlobalGlow),
          vec3(1.52)
        );

        const alpha = clamp(tipFade.mul(float(0.80).add(ndv.mul(0.20))).mul(u.uOpacity), 0.0, 0.96).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 6. Thin Hanging Under-Cap Tendrils                                         */
/* ========================================================================== */

export function createHangingTendrilsMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeHangingTendrils',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uFlatten: 0.0,
      uPulse: 0.0,
      uColorCyan: new Color('#36e8ff'),
      uColorCore: new Color('#a6f4ff')
    },
    (u) => {
      const vDrop = varyingProperty('float', 'vDrop');
      const vSeed = varyingProperty('float', 'vSeed');

      const vertexNode = Fn(() => {
        const aDrop = attribute('aDrop', 'float');
        const aSeed = attribute('aSeed', 'float');
        vDrop.assign(aDrop);
        vSeed.assign(aSeed);

        const radialExpand = mix(1.0, 1.38, u.uFlatten).mul(float(1.0).add(u.uPulse.mul(0.10))).toVar();
        const xzScale = mix(radialExpand, float(1.0).add(radialExpand.sub(1.0).mul(0.42)), aDrop);
        const sway = sq(aDrop).toVar();
        const pos = vec3(
          positionGeometry.x
            .mul(xzScale)
            .add(sin(u.uTime.mul(2.0).add(aDrop.mul(5.0)).add(aSeed.mul(19.0))).mul(0.10).mul(sway)),
          positionGeometry.y,
          positionGeometry.z
            .mul(xzScale)
            .add(cos(u.uTime.mul(1.7).add(aDrop.mul(4.4)).add(aSeed.mul(13.0))).mul(0.10).mul(sway))
        );

        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0))));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const fade = smoothstep(0.0, 0.10, vDrop)
          .mul(float(1.0).sub(smoothstep(0.16, 1.0, vDrop)))
          .toVar();
        const shimmer = float(0.78)
          .add(sin(vDrop.mul(12.0).sub(u.uTime.mul(3.6)).add(vSeed.mul(25.0))).mul(0.22))
          .toVar();

        const col = min(
          mix(u.uColorCyan, u.uColorCore, shimmer.mul(0.25))
            .mul(fade.mul(0.72).mul(shimmer).mul(u.uIntensity).mul(u.uGlobalGlow)),
          vec3(1.15)
        );
        const alpha = clamp(fade.mul(0.48).mul(u.uOpacity), 0.0, 0.68).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 7. Pre-Peak Inner Starburst Core Flash (f13 — localized inside glass bell) */
/* ========================================================================== */

function buildBillboardVertexNode(vUv) {
  return Fn(() => {
    vUv.assign(uv());
    const sx = length(modelWorldMatrix.mul(vec4(1.0, 0.0, 0.0, 0.0)).xyz);
    const sy = length(modelWorldMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    const worldCenter = modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0));
    const mvCenter = cameraViewMatrix.mul(worldCenter).toVar();
    mvCenter.xy.addAssign(vec2(positionGeometry.x.mul(sx), positionGeometry.y.mul(sy)));
    return cameraProjectionMatrix.mul(mvCenter);
  })();
}

export function createCoreFlashMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeCoreFlash',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorCore: new Color('#d8ffff'),
      uColorCyan: new Color('#2ee6ff'),
      uColorPink: new Color('#e664ff')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vertexNode = buildBillboardVertexNode(vUv);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const ang = safeAtan2(p.y, p.x).toVar();
        const rays1 = safePow(sin(ang.mul(22.0).add(u.uTime.mul(2.5))).mul(0.5).add(0.5), 5.0);
        const rays2 = safePow(sin(ang.mul(37.0).sub(u.uTime.mul(3.1)).add(1.2)).mul(0.5).add(0.5), 6.0);
        const noiseMod = float(0.62).add(
          snoise01(vec3(cos(ang).mul(3.4), sin(ang).mul(3.4), r.mul(3.2).sub(u.uTime.mul(3.0)))).mul(0.38)
        );
        const rayMask = float(0.18).add(rays1.mul(0.62).add(rays2.mul(0.56)).mul(0.82)).mul(noiseMod);

        // Tight localized fibrous starburst inside bell throat (keeps glass dome clearly see-through!)
        const core = exp(sq(r.div(0.14)).negate()).toVar();
        const corona = exp(sq(r.div(0.50)).negate()).mul(rayMask).toVar();
        const edgeFade = float(1.0).sub(smoothstep(0.50, 1.0, r)).toVar();

        const col0 = u.uColorCore
          .mul(core.mul(1.28))
          .add(u.uColorCyan.mul(corona.mul(0.96)))
          .add(u.uColorPink.mul(corona.mul(0.30).mul(smoothstep(0.18, 0.68, r))));
        const col = min(col0.mul(edgeFade).mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow), vec3(1.62));

        const alpha = clamp(core.add(corona.mul(0.78)).mul(edgeFade).mul(u.uOpacity), 0.0, 0.92).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Base Curly Fiddlehead Tendrils / Darkened Withered Husk (f23-f29)       */
/* ========================================================================== */

export function createFiddleheadMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeFiddlehead',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uGrow: 0.0,
      uCurlIn: 0.0,
      uPulse: 0.0,
      uWither: 0.0,
      uPulseBoost: 0.0,
      uColorTeal: new Color('#124e68'),
      uColorCyan: new Color('#38e6ff'),
      uColorViolet: new Color('#9642f5'),
      uColorHusk: new Color('#1c1032')
    },
    (u) => {
      const vAlong = varyingProperty('float', 'vAlong');
      const vSeed = varyingProperty('float', 'vSeed');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vLocalPos = varyingProperty('vec3', 'vLocalPos');

      const vertexNode = Fn(() => {
        const aAlong = attribute('aAlong', 'float');
        const aAzimuth = attribute('aAzimuth', 'float');
        const aSeed = attribute('aSeed', 'float');

        vAlong.assign(aAlong);
        vSeed.assign(aSeed);

        const g = clamp(u.uGrow, 0.001, 1.0);
        const pos = positionGeometry.mul(mix(0.06, 1.0, g)).toVar();

        // During wither (uCurlIn -> 1), tendrils fold tightly inward into a dark bulbous husk pod
        const radDir = vec2(cos(aAzimuth), sin(aAzimuth)).toVar();
        const radProj = dot(pos.xz, radDir);
        const pullIn = u.uCurlIn.mul(smoothstep(0.04, 0.86, aAlong)).toVar();
        pos.xz.subAssign(radDir.mul(radProj.mul(0.46).mul(pullIn)));
        pos.y.addAssign(pullIn.mul(0.18).mul(sin(aAlong.mul(3.14159))));

        const sway = smoothstep(0.15, 1.0, aAlong).toVar();
        const swayWither = float(1.0).sub(u.uCurlIn.mul(0.6));
        pos.xz.addAssign(radDir.mul(u.uPulse.mul(0.07).mul(sway)));
        pos.x.addAssign(sin(u.uTime.mul(1.8).add(aSeed.mul(17.0)).add(aAlong.mul(4.0))).mul(0.018).mul(sway).mul(swayWither));
        pos.z.addAssign(cos(u.uTime.mul(1.5).add(aSeed.mul(13.0)).add(aAlong.mul(4.0))).mul(0.018).mul(sway).mul(swayWither));

        vLocalPos.assign(pos);
        const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(worldPos.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir);
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();
        const oneMinusNdv = float(1.0).sub(ndv).toVar();
        const fres = safePow(oneMinusNdv, 2.3).toVar();

        // Sculpted organic bioluminescent coral bumps (smoother, less harsh speckle)
        const pTex = vLocalPos.mul(5.6).add(vec3(vSeed.mul(9.0)));
        const bumps = snoise01(pTex).toVar();
        const cell = voronoi2(vec2(vAlong.mul(15.0), safeAtan2(N.z, N.x).mul(3.0).add(vSeed.mul(7.0))));
        const nodules = float(1.0).sub(smoothstep(0.14, 0.40, cell.x)).toVar();

        const L = safeNorm3(vec3(0.32, 0.84, 0.44));
        const diff = float(0.24).add(clamp(dot(N, L).mul(0.5).add(0.5), 0.0, 1.0).mul(0.76)).toVar();

        // Alive state (f06-f19): rich teal/indigo flesh with bioluminescent cyan-violet rim
        const coilGlow = smoothstep(0.42, 0.96, vAlong).toVar();
        const aliveFlesh = mix(u.uColorTeal.mul(0.34), u.uColorHusk.mul(0.48), 0.45);
        const aliveRim = mix(u.uColorCyan, u.uColorViolet, float(0.44).add(bumps.mul(0.30)));
        const aliveCol = aliveFlesh
          .mul(diff)
          .mul(float(0.72).add(bumps.mul(0.38)))
          .add(
            aliveRim.mul(
              nodules
                .mul(0.24)
                .mul(float(0.50).add(coilGlow.mul(0.50)))
                .add(fres.mul(0.62).mul(float(0.52).add(coilGlow.mul(0.48))))
            )
          )
          .add(u.uColorCyan.mul(safePow(oneMinusNdv, 3.6).mul(0.22).mul(float(0.55).add(coilGlow.mul(0.45)))));

        // Withered state (f23-f29): deeply darkened moody obsidian-indigo husk with crisp dark sculptural ribs!
        const huskFlesh = u.uColorHusk.mul(0.28).mul(diff).mul(float(0.68).add(bumps.mul(0.36)));
        const huskRim = mix(u.uColorViolet.mul(0.44), u.uColorTeal.mul(0.48), 0.42).mul(
          nodules.mul(0.20).add(fres.mul(0.50).mul(float(0.48).add(coilGlow.mul(0.52))))
        );
        const huskCol = huskFlesh.add(huskRim);

        const pulse = float(0.92)
          .add(sin(u.uTime.mul(3.0).sub(vAlong.mul(6.0)).add(vSeed.mul(15.0))).mul(0.08))
          .add(u.uPulseBoost.mul(0.20).mul(float(1.0).sub(u.uWither)));
        const col0 = mix(aliveCol, huskCol, smoothstep(0.0, 0.92, u.uWither)).mul(pulse).mul(u.uIntensity).mul(u.uGlobalGlow);
        const col = min(col0, mix(vec3(1.32), vec3(0.76), u.uWither));

        return vec4(col, clamp(u.uOpacity, 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. Art-Nouveau Curling Spore Smoke Streams & Foreground/Side Billows       */
/* ========================================================================== */

function buildSporeCloudOutputNode(u, { vLocalUv, vTileIdx, vColorType, vAgeNorm, vSeed, vRole, vWorldPos }) {
  return Fn(() => {
    // Gentle curl-noise UV distortion so Art-Nouveau scroll contours stay crisp while billowing!
    const nCoord = vec3(
      vLocalUv.mul(2.6).add(vec2(vSeed.mul(11.3), vSeed.mul(5.7))),
      u.uTime.mul(0.45)
    ).toVar();
    const curlWarp = vec2(
      snoise3(nCoord),
      snoise3(nCoord.add(vec3(19.1, 7.3, 13.7)))
    ).mul(smoothstep(0.0, 0.55, vAgeNorm.add(0.14)).mul(0.030));

    const warpedUv = clamp(vLocalUv.add(curlWarp), vec2(0.02), vec2(0.98)).toVar();

    const idx = floor(vTileIdx.add(0.5)).toVar();
    const colIdx = mod(idx, 2.0);
    const rowIdx = floor(idx.mul(0.5));
    const atlasUv = vec2(colIdx, float(1.0).sub(rowIdx)).add(warpedUv).mul(0.5);

    // Sample mipmapped atlas & scene depth unconditionally ahead of Discard (WGSL uniform control flow).
    const tex = u.uAtlas.sample(atlasUv).toVar();
    const depthSoft = softFade(vWorldPos, 0.32).toVar();

    Discard(
      u.uOpacity
        .lessThanEqual(0.002)
        .or(vAgeNorm.lessThanEqual(0.0))
        .or(vAgeNorm.greaterThanEqual(1.0))
        .or(tex.a.lessThan(0.018))
    );

    const swirlDetail = float(0.84).add(
      fbm3(vec3(warpedUv.mul(4.2).add(vec2(0.0, u.uTime.mul(-0.36))), vSeed.mul(17.0))).mul(0.22)
    );
    const density = clamp(tex.a.mul(swirlDetail), 0.0, 1.0);

    // Rich bioluminescent smoke palette: mostly cyan & orchid-pink with subtle pale-lime accents,
    // deepening dramatically in f23-f29 with dark shaded spiral curls!
    const ageRich = smoothstep(0.26, 0.78, vAgeNorm).toVar();
    const brightTint = vec3(0.0).toVar();
    const midTint = vec3(0.0).toVar();
    const shadowTint = vec3(0.0).toVar();
    const crestK = vec3(0.0, 1.0, 1.0).toVar();

    If(vColorType.lessThan(0.5), () => {
      brightTint.assign(mix(u.uColorCyan, retint(vec3(0.18, 0.84, 0.90), u.uRetintCyan), ageRich.mul(0.48)));
      midTint.assign(retint(vec3(0.06, 0.44, 0.56), u.uRetintCyan));
      shadowTint.assign(retint(vec3(0.012, 0.10, 0.18), u.uRetintCyan));
      crestK.assign(u.uRetintCyan);
    })
      .ElseIf(vColorType.lessThan(1.5), () => {
        brightTint.assign(mix(u.uColorPink, retint(vec3(0.76, 0.34, 0.88), u.uRetintPink), ageRich.mul(0.52)));
        midTint.assign(retint(vec3(0.42, 0.12, 0.52), u.uRetintPink));
        shadowTint.assign(retint(vec3(0.10, 0.025, 0.17), u.uRetintPink));
        crestK.assign(u.uRetintPink);
      })
      .Else(() => {
        brightTint.assign(mix(u.uColorLime, retint(vec3(0.46, 0.88, 0.56), u.uRetintLime), ageRich.mul(0.52)));
        midTint.assign(retint(vec3(0.14, 0.46, 0.30), u.uRetintLime));
        shadowTint.assign(retint(vec3(0.03, 0.13, 0.11), u.uRetintLime));
        crestK.assign(u.uRetintLime);
      });

    const body = clamp(tex.r, 0.0, 1.0).toVar();
    const ridge = clamp(tex.g, 0.0, 1.0).toVar();
    const cavity = clamp(tex.b, 0.0, 1.0);

    // Painterly scroll shading: dark shadowed inner curls -> mid smoky body -> luminous scroll crests!
    const col0 = mix(shadowTint, midTint, smoothstep(0.12, 0.62, body));
    const col1 = mix(col0, brightTint, smoothstep(0.42, 0.90, body.mul(0.65).add(ridge.mul(0.55))));
    // Carve deep dark shading inside the spiral eyes & concave scroll grooves!
    const cavityMask = smoothstep(0.24, 0.84, cavity).mul(float(0.68).add(ageRich.mul(0.24)));
    const col2 = mix(col1, shadowTint.mul(0.65), cavityMask);
    // Crisp luminous edge highlight along outer scroll ridges
    const crestGlow = mix(
      brightTint,
      retint(vec3(0.92, 0.98, 1.0), crestK),
      float(0.24).mul(float(1.0).sub(ageRich.mul(0.50)))
    );
    const col3 = mix(
      col2,
      crestGlow.mul(1.08),
      smoothstep(0.62, 0.96, ridge).mul(float(0.58).sub(ageRich.mul(0.14)))
    );

    const isStreamer = vRole.greaterThan(0.5).and(vRole.lessThan(1.5));
    const isEdge = vRole.greaterThanEqual(1.5);
    const fadeIn = smoothstep(0.0, 0.07, vAgeNorm);
    const fadeOut = select(
      isStreamer,
      float(1.0).sub(smoothstep(0.38, 0.94, vAgeNorm)),
      float(1.0).sub(smoothstep(0.80, 1.0, vAgeNorm))
    );
    const ageDim = mix(1.0, 0.72, ageRich);

    const col = min(col3.mul(ageDim).mul(u.uIntensity).mul(u.uGlobalGlow), vec3(1.10));

    const baseOp = select(
      isStreamer,
      float(0.68),
      select(isEdge, mix(0.88, 0.78, ageRich), mix(0.86, 0.72, ageRich))
    );
    const alpha = clamp(
      density.mul(fadeIn).mul(fadeOut).mul(depthSoft).mul(baseOp).mul(u.uOpacity),
      0.0,
      0.90
    ).toVar();
    Discard(alpha.lessThan(0.005));
    return vec4(col, alpha);
  })();
}

export function createSporeCloudMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeCloud',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAtlas: getSporeCloudAtlas(),
      uCloudAge: 0.0,
      uScaleMult: 1.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorCyan: new Color('#4aeefe'),
      uColorPink: new Color('#ea72ff'),
      uColorLime: new Color('#a8f694'),
      uRetintCyan: new Vector3(0, 1, 1),
      uRetintPink: new Vector3(0, 1, 1),
      uRetintLime: new Vector3(0, 1, 1)
    },
    (u) => {
      const vLocalUv = varyingProperty('vec2', 'vLocalUv');
      const vTileIdx = varyingProperty('float', 'vTileIdx');
      const vColorType = varyingProperty('float', 'vColorType');
      const vAgeNorm = varyingProperty('float', 'vAgeNorm');
      const vSeed = varyingProperty('float', 'vSeed');
      const vRole = varyingProperty('float', 'vRole');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');

      const vertexNode = Fn(() => {
        const aCloudA = attribute('aCloudA', 'vec4');
        const aCloudB = attribute('aCloudB', 'vec4');
        const aCloudC = attribute('aCloudC', 'vec4');

        vLocalUv.assign(uv());
        vTileIdx.assign(aCloudB.y);
        vColorType.assign(aCloudB.x);
        vSeed.assign(aCloudB.w);
        vRole.assign(aCloudB.z);
        vWorldPos.assign(vec3(0.0));

        const isStreamer = aCloudB.z.greaterThan(0.5).and(aCloudB.z.lessThan(1.5));
        const isEdge = aCloudB.z.greaterThanEqual(1.5);

        const age = u.uCloudAge.sub(aCloudA.y).toVar();
        const life = select(isStreamer, float(1.58), float(5.60));
        const t = age.div(max(life, 0.01)).toVar();
        vAgeNorm.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThan(0.0).and(t.lessThan(1.04)), () => {
          const az = aCloudA.x;
          // Organic sinuous curve as smoke streams sweep across the floor
          const azDrift = az.add(
            sin(age.mul(0.95).add(aCloudB.w.mul(17.0)))
              .mul(0.11)
              .mul(smoothstep(0.0, 1.8, age))
          ).toVar();
          const dirXZ = vec2(cos(azDrift), sin(azDrift)).toVar();

          const spd = aCloudC.x;
          const travelProgress = float(1.0).sub(exp(age.negate().mul(spd))).toVar();
          const startR = select(isStreamer, float(0.42), select(isEdge, float(1.85), float(0.72)));
          // Strong steady outward sweep so by f23-f29 clouds clear the inner rune circle and frame foreground/sides!
          const driftRate = select(isStreamer, float(0.36), select(isEdge, float(0.72), float(0.86)));
          const dist = startR.add(aCloudA.z.mul(travelProgress)).add(age.mul(driftRate)).toVar();

          // Hug floor low; front clouds stay low near foreground edge so roots & darkened husk stay clearly visible!
          const frontFactor = smoothstep(0.08, 0.90, dirXZ.y).toVar();
          const sideRearRise = float(1.0)
            .sub(frontFactor.mul(0.86))
            .mul(smoothstep(0.28, 0.88, t))
            .mul(0.42);
          const yLift = aCloudC.y
            .add(travelProgress.mul(0.22))
            .add(sideRearRise)
            .add(sin(age.mul(1.2).add(aCloudB.w.mul(11.0))).mul(0.07));
          const yPos = max(0.18, yLift.sub(frontFactor.mul(0.24)));
          const localCenter = vec3(dirXZ.x.mul(dist), yPos, dirXZ.y.mul(dist));

          // Compact buds at f13 -> lush overlapping Art-Nouveau scrolls at f16-f29
          const grow = mix(0.38, 1.0, smoothstep(0.0, 0.24, t)).mul(
            float(1.0).add(smoothstep(0.24, 0.84, t).mul(0.28))
          );
          const size = aCloudA.w.mul(u.uScaleMult).mul(grow).toVar();
          const aspectY = aCloudC.z.mul(
            float(1.0).add(
              smoothstep(0.04, 0.22, t)
                .mul(float(1.0).sub(smoothstep(0.30, 0.65, t)))
                .mul(0.22)
            )
          );

          const worldCenter = modelWorldMatrix.mul(vec4(localCenter, 1.0)).toVar();
          vWorldPos.assign(worldCenter.xyz);
          const mvCenter = cameraViewMatrix.mul(worldCenter).toVar();

          // Orient scroll head (+Y) radially OUTWARD along the floor stream!
          const radialWorld = safeNorm3(vec3(dirXZ.x, 0.26, dirXZ.y));
          const radialView = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(radialWorld, 0.0))).xyz;
          const screenOut = radialView.xy.toVar();
          const screenLen = length(screenOut).toVar();
          const outAxis = select(
            screenLen.greaterThan(0.04),
            screenOut.div(max(screenLen, 0.04)),
            vec2(0.0, 1.0)
          );

          // Streamers stay tightly radial; scroll puffs flow outward in f13-f19 then curl gracefully upward in f23-f29
          const lateCurlUp = smoothstep(0.35, 0.82, t).mul(float(1.0).sub(frontFactor.mul(0.55)));
          const upMix = select(
            isStreamer,
            float(0.14),
            select(isEdge, float(0.34).add(lateCurlUp.mul(0.26)), float(0.20).add(lateCurlUp.mul(0.34)))
          );
          const upAxisBase = safeNorm2(mix(outAxis, vec2(0.0, 1.0), upMix).add(vec2(1e-5))).toVar();

          const rollAng = aCloudC.w.add(sin(age.mul(0.85).add(aCloudB.w.mul(19.0))).mul(0.22)).toVar();
          const ca = cos(rollAng).toVar();
          const sa = sin(rollAng).toVar();
          const upAxis = vec2(
            upAxisBase.x.mul(ca).sub(upAxisBase.y.mul(sa)),
            upAxisBase.x.mul(sa).add(upAxisBase.y.mul(ca))
          ).toVar();
          const rightAxis = vec2(upAxis.y, upAxis.x.negate());

          const flipX = select(aCloudB.w.greaterThan(0.5), float(-1.0), float(1.0));
          const widthMult = select(isStreamer, float(0.78), float(1.12));
          const localOffset = rightAxis
            .mul(positionGeometry.x.mul(size).mul(flipX).mul(widthMult))
            .add(upAxis.mul(positionGeometry.y.mul(size).mul(aspectY)));
          mvCenter.xy.addAssign(localOffset);

          clipPos.assign(cameraProjectionMatrix.mul(mvCenter));
        });

        return clipPos;
      })();

      const outputNode = buildSporeCloudOutputNode(u, {
        vLocalUv,
        vTileIdx,
        vColorType,
        vAgeNorm,
        vSeed,
        vRole,
        vWorldPos
      });

      return { vertexNode, outputNode };
    }
  );
}

/* ---- 9b. Localized Dummy-Impact Spore Puff Bursts (reuses Spore cloud atlas & shader) ---- */

export function createDummySporePuffMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeDummyPuff',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAtlas: getSporeCloudAtlas(),
      uAge: 0.0,
      uScaleMult: 1.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorCyan: new Color('#4aeefe'),
      uColorPink: new Color('#ea72ff'),
      uColorLime: new Color('#a8f694'),
      uRetintCyan: new Vector3(0, 1, 1),
      uRetintPink: new Vector3(0, 1, 1),
      uRetintLime: new Vector3(0, 1, 1)
    },
    (u) => {
      const vLocalUv = varyingProperty('vec2', 'vLocalUv');
      const vTileIdx = varyingProperty('float', 'vTileIdx');
      const vColorType = varyingProperty('float', 'vColorType');
      const vAgeNorm = varyingProperty('float', 'vAgeNorm');
      const vSeed = varyingProperty('float', 'vSeed');
      const vRole = varyingProperty('float', 'vRole');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4');
        const aMeta = attribute('aMeta', 'vec4');

        vLocalUv.assign(uv());
        vTileIdx.assign(aMeta.y);
        vColorType.assign(aMeta.x);
        vSeed.assign(aParams.w);
        vRole.assign(1.0);
        vWorldPos.assign(vec3(0.0));

        const age = u.uAge.sub(aParams.x).toVar();
        const life = max(aParams.y, 0.05);
        const t = age.div(life).toVar();
        vAgeNorm.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThan(0.0).and(t.lessThan(1.0)), () => {
          const travel = float(1.0).sub(exp(age.mul(-2.1))).div(2.1);
          const localCenter = vec3(
            aStart.x.add(aVel.x.mul(travel)).add(sin(age.mul(2.2).add(aParams.w.mul(15.0))).mul(0.08).mul(t)),
            aStart.y.add(aVel.y.mul(travel)).add(age.mul(0.24)),
            aStart.z.add(aVel.z.mul(travel)).add(cos(age.mul(1.9).add(aParams.w.mul(11.0))).mul(0.08).mul(t))
          );

          const worldCenter = modelWorldMatrix.mul(vec4(localCenter, 1.0)).toVar();
          vWorldPos.assign(worldCenter.xyz);
          const mvCenter = cameraViewMatrix.mul(worldCenter).toVar();

          const grow = mix(0.32, 1.0, smoothstep(0.0, 0.28, t)).mul(
            float(1.0).add(smoothstep(0.28, 1.0, t).mul(0.42))
          );
          const sz = aParams.z.mul(u.uScaleMult).mul(grow).toVar();

          const rollSign = select(aParams.w.greaterThan(0.5), float(0.65), float(-0.65));
          const roll = aMeta.z.add(age.mul(rollSign)).toVar();
          const ca = cos(roll).toVar();
          const sa = sin(roll).toVar();
          const flipX = select(aParams.w.greaterThan(0.5), float(-1.0), float(1.0));
          const p = vec2(positionGeometry.x.mul(flipX), positionGeometry.y).mul(sz).toVar();
          mvCenter.xy.addAssign(vec2(p.x.mul(ca).sub(p.y.mul(sa)), p.x.mul(sa).add(p.y.mul(ca))));

          clipPos.assign(cameraProjectionMatrix.mul(mvCenter));
        });

        return clipPos;
      })();

      const outputNode = buildSporeCloudOutputNode(u, {
        vLocalUv,
        vTileIdx,
        vColorType,
        vAgeNorm,
        vSeed,
        vRole,
        vWorldPos
      });

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 10. Peak Violet-Magenta Radial Energy Halo (f14-f17, behind the cap!)      */
/* ========================================================================== */

export function createVioletHaloMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeVioletHalo',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uExpand: 0.0,
      uColorViolet: new Color('#8428ff'),
      uColorMagenta: new Color('#f04eff'),
      uColorCyan: new Color('#44d8ff')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vertexNode = buildBillboardVertexNode(vUv);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const ang = safeAtan2(p.y, p.x).toVar();

        // Broad luminous circular violet-magenta halo framing behind & around the jellyfish cap!
        const ringCenter = mix(0.50, 0.72, u.uExpand).toVar();
        const ringWidth = mix(0.24, 0.20, u.uExpand);
        const dRing = r.sub(ringCenter).div(max(ringWidth, 0.05));
        const ringEnv = exp(sq(dRing).negate());
        const innerCut = smoothstep(ringCenter.sub(0.32), ringCenter.sub(0.06), r);
        const outerCut = float(1.0).sub(smoothstep(0.76, 1.0, r));

        // Silky flowing energy wisps (smoother tangential/radial ribbons, not choppy radial spokes)
        const polar = vec2(cos(ang), sin(ang)).toVar();
        const flow1 = snoise01(vec3(polar.mul(2.8), r.mul(2.4).sub(u.uTime.mul(2.6)))).toVar();
        const flow2 = snoise01(
          vec3(polar.mul(5.6).add(vec2(4.7, 2.3)), r.mul(1.8).sub(u.uTime.mul(3.4)))
        ).toVar();
        const rimWave = smoothstep(0.18, 0.85, flow1.mul(0.64).add(flow2.mul(0.44)));
        const bodyGlow = float(0.44).add(safePow(rimWave, 1.25).mul(0.68));

        // Subtle crisp outer rim shell
        const dShell = r.sub(ringCenter.add(0.12)).div(0.065);
        const shellArc = exp(sq(dShell).negate()).mul(float(0.45).add(flow2.mul(0.55)));

        const mask = ringEnv
          .mul(bodyGlow)
          .add(shellArc.mul(0.48))
          .mul(innerCut)
          .mul(outerCut)
          .toVar();
        Discard(mask.lessThan(0.006));

        const col0 = mix(u.uColorViolet, u.uColorMagenta, smoothstep(0.28, 0.80, flow1).mul(0.82));
        const col1 = mix(col0, u.uColorCyan, smoothstep(0.72, 0.96, flow2).mul(0.20));
        const col = min(
          col1.mul(mask).mul(1.38).mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow),
          vec3(1.52)
        );

        const alpha = clamp(mask.mul(0.82).mul(u.uOpacity), 0.0, 0.85);
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 11. GPU-Analytic Radial Spore Spark Fountain (Thin Long Streaks!)          */
/* ========================================================================== */

export function createSporeSparkMaterial({
  gravity = -0.22,
  drag = 0.62,
  stretch = 0.78
} = {}) {
  return createUniformNodeMaterial(
    {
      name: 'SporeSpark',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: 0.0,
      uGravity: gravity,
      uDrag: drag,
      uStretch: stretch,
      uSizeScale: 1.0,
      uIntensity: 1.0,
      uOpacity: 1.0,
      uColorCyan: new Color('#26ffec'),
      uColorLime: new Color('#62ff82'),
      uColorViolet: new Color('#b44cff'),
      uRetintCyan: new Vector3(0, 1, 1),
      uRetintLime: new Vector3(0, 1, 1),
      uRetintViolet: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vLife = varyingProperty('float', 'vLife');
      const vSeed = varyingProperty('float', 'vSeed');
      const vHue = varyingProperty('float', 'vHue');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4');
        const aHue = attribute('aHue', 'float');

        vUv.assign(uv());
        vSeed.assign(aParams.w);
        vHue.assign(aHue);

        const age = u.uAge.sub(aParams.x).toVar();
        const t = age.div(max(aParams.y, 0.01)).toVar();
        vLife.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = max(u.uDrag, 0.02).toVar();
          const expK = exp(k.negate().mul(age)).toVar();
          const travel = float(1.0).sub(expK).div(k).toVar();

          const flutter = smoothstep(0.32, 1.0, t).mul(0.14).toVar();
          const posX = aStart.x
            .add(aVel.x.mul(travel))
            .add(sin(age.mul(2.1).add(aParams.w.mul(29.0))).mul(flutter));
          const posY = max(aStart.y.add(aVel.y.mul(travel)).add(u.uGravity.mul(0.5).mul(sq(age))), 0.10);
          const posZ = aStart.z
            .add(aVel.z.mul(travel))
            .add(cos(age.mul(1.8).add(aParams.w.mul(21.0))).mul(flutter));
          const instVel = aVel.mul(expK).add(vec3(0.0, u.uGravity.mul(age), 0.0)).toVar();

          const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(posX, posY, posZ, 1.0))).toVar();
          const velView = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(instVel, 0.0))).xyz;
          const dir = safeNorm2(velView.xy.add(vec2(1e-5, 1e-4))).toVar();
          const perp = vec2(dir.y.negate(), dir.x);

          const sizeEnv = smoothstep(0.0, 0.04, t).mul(
            float(1.0).sub(smoothstep(0.62, 1.0, t).mul(0.45))
          );
          const w = aParams.z.mul(u.uSizeScale).mul(sizeEnv).toVar();
          const spd = length(instVel);
          // Slender long luminous streaks at f16 peak, gracefully shortening slightly as they drift in f19-f23!
          const streakFactor = float(2.6).add(
            u.uStretch.mul(min(spd, 6.2)).mul(float(1.28).sub(smoothstep(0.16, 0.72, t).mul(0.54)))
          );
          const len = w.mul(streakFactor);

          const corner = dir.mul(positionGeometry.y.mul(len)).add(perp.mul(positionGeometry.x.mul(w)));
          mvPos.xy.addAssign(corner);
          clipPos.assign(cameraProjectionMatrix.mul(mvPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vLife.lessThan(0.0).or(vLife.greaterThan(1.0)).or(u.uOpacity.lessThanEqual(0.002)));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        // Tapered slender teardrop/needle streak (crisp, bright, clearly readable long streaks!)
        const taper = mix(0.48, 1.0, smoothstep(-1.0, 0.55, c.y));
        const rx = c.x.div(taper.mul(0.33));
        const ry = c.y.div(0.88);
        const r2 = sq(rx).add(sq(ry)).toVar();
        const streak = exp(r2.mul(-1.75)).toVar();
        const core = exp(r2.mul(-5.2));
        Discard(streak.lessThan(0.015));

        const bodyCol = vec3(0.0).toVar();
        const coreK = vec3(0.0, 1.0, 1.0).toVar();
        If(vHue.lessThan(0.44), () => {
          bodyCol.assign(u.uColorCyan);
          coreK.assign(u.uRetintCyan);
        })
          .ElseIf(vHue.lessThan(0.74), () => {
            bodyCol.assign(u.uColorLime);
            coreK.assign(u.uRetintLime);
          })
          .Else(() => {
            bodyCol.assign(u.uColorViolet);
            coreK.assign(u.uRetintViolet);
          });

        const fade = smoothstep(0.0, 0.05, vLife)
          .mul(float(1.0).sub(smoothstep(0.64, 1.0, vLife)))
          .toVar();
        const twinkle = float(0.86).add(sin(u.uTime.mul(11.0).add(vSeed.mul(47.0))).mul(0.14));

        const col0 = mix(
          bodyCol.mul(1.42),
          retint(vec3(0.94, 1.0, 0.98), coreK).mul(1.90),
          core.mul(0.78)
        );
        const col = min(
          col0.mul(streak).mul(fade).mul(twinkle).mul(u.uIntensity).mul(u.uOpacity).mul(u.uGlobalGlow),
          vec3(2.15)
        );

        const alpha = clamp(streak.mul(fade).mul(u.uOpacity), 0.0, 1.0);
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 12. Wide & High Curling Emerald-Mint Fiddlehead Wisps (f18-f29+)           */
/* ========================================================================== */

export function createLimeWispMaterial(seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'SporeLimeWisp',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uSeed: seed,
      uColorCore: new Color('#dcffc8'),
      uColorLime: new Color('#54f57a'),
      uColorEmerald: new Color('#099a62')
    },
    (u) => {
      const vDist = varying(attribute('aDist', 'float'));
      const vSide = varying(attribute('aSide', 'float'));

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const across = abs(vSide).toVar();
        // Crisp glowing vine & bold readable emerald-mint fiddlehead spiral curls
        const core = exp(sq(across.div(0.30)).negate()).toVar();
        const halo = exp(sq(across.div(0.66)).negate()).toVar();

        // Gently dim near the origin stem so overlapping bases never form a bright ring on the dark husk!
        const headBoost = smoothstep(0.28, 0.80, vDist).toVar();
        const tailFade = smoothstep(0.04, 0.30, vDist).toVar();
        const tipRound = float(1.0).sub(smoothstep(0.94, 1.0, vDist)).toVar();
        const flow = float(0.88).add(
          sin(vDist.mul(13.0).sub(u.uTime.mul(4.0)).add(u.uSeed.mul(21.0))).mul(0.12)
        );

        // Cool luminous emerald -> fresh mint-lime -> bright pale-mint fiddlehead curl tip
        const col0 = mix(
          u.uColorEmerald.mul(0.95),
          u.uColorLime.mul(1.24),
          smoothstep(0.14, 0.70, halo)
        );
        const col1 = mix(col0, u.uColorCore.mul(1.44), core.mul(float(0.32).add(headBoost.mul(0.64))));
        const col = min(
          col1
            .mul(halo.mul(0.54).add(core.mul(0.80)))
            .mul(float(0.38).add(headBoost.mul(0.82)))
            .mul(tailFade)
            .mul(tipRound)
            .mul(flow)
            .mul(u.uIntensity)
            .mul(u.uGlobalGlow),
          vec3(1.56)
        );

        const alpha = clamp(
          halo.mul(0.66).add(core.mul(0.44)).mul(tailFade).mul(tipRound).mul(u.uOpacity),
          0.0,
          0.94
        ).toVar();
        Discard(alpha.lessThan(0.004));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 13. Twinkling Wisp Glitter & Ambient Floor Spore Motes                     */
/* ========================================================================== */

export function createSporeGlitterMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'SporeGlitter',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uSizeScale: 1.0,
      uOpacity: 1.0,
      uIntensity: 1.0,
      uRetintWispCore: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vCol = varyingProperty('vec3', 'vCol');
      const vAlpha = varyingProperty('float', 'vAlpha');

      const vertexNode = Fn(() => {
        const aPos = attribute('aPos', 'vec3');
        const aCol = attribute('aCol', 'vec3');
        const aSize = attribute('aSize', 'float');
        const aAlpha = attribute('aAlpha', 'float');

        vUv.assign(uv());
        vCol.assign(aCol);
        vAlpha.assign(aAlpha);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(aAlpha.greaterThan(0.004).and(aSize.greaterThan(0.001)), () => {
          const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(aPos, 1.0))).toVar();
          const s = aSize.mul(u.uSizeScale);
          mvPos.xy.addAssign(positionGeometry.xy.mul(s));
          clipPos.assign(cameraProjectionMatrix.mul(mvPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vAlpha.lessThanEqual(0.004)));

        const p = vUv.sub(0.5).mul(2.0);
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const r2 = sq(r).toVar();
        const dotGlow = exp(r2.mul(-5.4)).toVar();
        const core = exp(r2.mul(-15.0));
        Discard(dotGlow.lessThan(0.01));

        const col0 = mix(
          vCol.mul(1.20),
          retint(vec3(0.92, 1.0, 0.94), u.uRetintWispCore).mul(1.55),
          core.mul(0.62)
        );
        const col = min(
          col0.mul(dotGlow).mul(vAlpha).mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow),
          vec3(1.65)
        );

        return vec4(col, clamp(dotGlow.mul(vAlpha).mul(u.uOpacity), 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}
