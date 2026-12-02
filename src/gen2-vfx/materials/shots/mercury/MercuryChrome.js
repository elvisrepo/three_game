/**
 * Shared physically-inspired Liquid Chrome TSL library for 02 — Mercury Hydra.
 *
 * Calibrated in LINEAR HDR (pre-ACES renderOutput):
 *   - Deep cold midnight-navy / steel-slate mirror reflections of the night sky
 *     (never pale beige-grey, and never pitch-black oil!)
 *   - Crisp bright icy-silver / white moonlight reflection ribbons & tight
 *     specular highlights along curved serpent arches, ripple crests, and crowns
 *   - Localized warm gold rune reflections on concave splash bases, lower neck
 *     flares, and curved outer pool rims (fading cleanly with height so upper
 *     necks remain cold steel-blue chrome!)
 *   - Tight pinpoint warm candle sparks
 *
 * All texture lookups (`uEnvMap`, `uRuneMap`) are unconditional so WGSL uniform
 * control flow holds everywhere while preserving mipmaps & anisotropy.
 */
import {
  Fn,
  float,
  vec2,
  vec3,
  abs,
  asin,
  clamp,
  cos,
  dot,
  exp,
  length,
  max,
  min,
  mix,
  reflect,
  select,
  sin,
  smoothstep
} from 'three/tsl';
import { safeAtan2, safeDiv, safeNorm3, safePow, sq } from '../../../shaders/tsl/safe.js';
import { retint } from '../../../shaders/tsl/retint.js';

const INV_TWO_PI = 1.0 / (2.0 * Math.PI);
const INV_PI = 1.0 / Math.PI;

function normVec3(x, y, z) {
  const len = Math.hypot(x, y, z);
  return vec3(x / len, y / len, z / len);
}

const KEY_DIR_1 = normVec3(-0.35, 0.82, 0.45);
const KEY_DIR_2 = normVec3(0.56, 0.68, 0.46);
const KEY_DIR_3 = normVec3(-0.06, 0.94, -0.34);
const FRONT_FILL = normVec3(-0.18, 0.16, 0.97);
const SIDE_RIM_L = normVec3(-0.90, 0.26, 0.34);
const SIDE_RIM_R = normVec3(0.90, 0.24, 0.35);

const SPEC_L1 = normVec3(-0.34, 0.84, 0.42);
const SPEC_L2 = normVec3(0.50, 0.74, -0.45);
const SPEC_L3 = normVec3(-0.08, 0.92, 0.38);

const CANDLE_SPECS = [
  [vec3(-5.1, 2.5, -7.8), 0.95],
  [vec3(-2.0, 3.3, -10.4), 0.80],
  [vec3(1.15, 2.5, -11.4), 0.75],
  [vec3(5.7, 3.6, -5.9), 1.05],
  [vec3(5.4, 2.1, -9.8), 0.85],
  [vec3(-10.4, 2.8, -4.2), 0.65],
  [vec3(10.4, 2.6, -3.8), 0.70]
];

/**
 * Equirectangular UV lookup for `frame.uEnvMap` (loaded via `HDRLoader` as a `DataTexture`
 * with `flipY = true`, flipped on upload by `WebGPUTextureUtils._copyBufferToTexture`).
 * Matches WebGL `mercuryEquirectUv` and Three.js `equirectUV` 1:1.
 */
export const mercuryEquirectUv = /*@__PURE__*/ Fn(([dir_immutable]) => {
  const dir = vec3(dir_immutable);
  const uCoord = safeAtan2(dir.z, dir.x).mul(INV_TWO_PI).add(0.5);
  const vCoord = asin(clamp(dir.y, -1.0, 1.0)).mul(INV_PI).add(0.5);
  return vec2(uCoord, vCoord);
});

/**
 * Create per-material Liquid Chrome TSL helpers bound to the material's uniform map `u`.
 *
 * @param {object} u Uniform node map from `createUniformNodeMaterial`
 * @param {{ allowSoftRefl?: boolean }} [opts] Enable dual-roughness reflection blend (used by Neck when collapsing)
 */
export function createMercuryChrome(u, { allowSoftRefl = false } = {}) {
  /**
   * Sample the inlaid gold rune circle at a world XZ coordinate.
   * Matches Ground.js / RuneCircle.js UV convention exactly.
   * Samples unconditionally and masks by `(0.005, 0.995)^2` for WGSL uniform control flow.
   */
  const sampleRuneMask = Fn(([worldXZ_immutable]) => {
    const worldXZ = vec2(worldXZ_immutable);
    const runeUv = vec2(
      safeDiv(worldXZ.x, u.uRuneExtent).mul(0.5).add(0.5),
      float(0.5).sub(safeDiv(worldXZ.y, u.uRuneExtent).mul(0.5))
    );
    const inBounds = runeUv.x
      .greaterThan(0.005)
      .and(runeUv.x.lessThan(0.995))
      .and(runeUv.y.greaterThan(0.005))
      .and(runeUv.y.lessThan(0.995));
    const sampleA = u.uRuneMap.sample(runeUv).a;
    return select(inBounds, sampleA, float(0.0));
  });

  /**
   * Evaluate the high-contrast cold-steel dark-sanctuary mirror environment.
   */
  const sampleArenaChromeEnv = Fn(([R_immutable, worldPos_immutable, roughness_immutable]) => {
    const R = vec3(R_immutable);
    const worldPos = vec3(worldPos_immutable);
    const roughness = float(roughness_immutable);

    const dir = safeNorm3(R, vec3(0.0, 1.0, 0.0)).toVar();
    const y = dir.y;
    const az = safeAtan2(dir.z, dir.x);

    // 1. Deep cold midnight-navy night sky & cool steel-slate horizon cloud band
    const zenithCol = u.uColorShadow.mul(1.90).add(u.uColorTint.mul(0.002));
    const upperSky = u.uColorShadow.mul(3.20).add(u.uColorTint.mul(0.016));
    const cloudBand = u.uColorShadow.mul(3.20).add(u.uColorTint.mul(0.080));
    const rimHaze = u.uColorShadow.mul(1.80).add(u.uColorTint.mul(0.220));
    const floorDark = u.uColorShadow.mul(1.90).add(u.uColorTint.mul(0.003));

    const cloudWave = sin(az.mul(3.0).add(0.5))
      .mul(0.044)
      .add(cos(az.mul(6.0).sub(1.2)).mul(0.028))
      .add(sin(az.mul(11.0).add(2.3)).mul(0.015));
    const dCloud = y.sub(cloudWave.add(0.10)).div(max(roughness.mul(0.08).add(0.085), 1e-4));
    const dHoriz = y.sub(0.015).div(max(roughness.mul(0.05).add(0.048), 1e-4));
    const cloudMask = exp(sq(dCloud).negate());
    const horizonSheen = exp(sq(dHoriz).negate());

    const sky0 = mix(upperSky, zenithCol, smoothstep(0.18, 0.62, y));
    const sky1 = mix(sky0, cloudBand, cloudMask.mul(0.82));
    const sky2 = mix(sky1, rimHaze, horizonSheen.mul(0.55));

    // Cool liquid-steel azimuthal sheen across curved vertical necks
    const tintRot = vec3(u.uRetintTint.x, min(u.uRetintTint.y, 1.0), 1.0);
    const bandWave = safePow(cos(az.mul(2.0).sub(0.55)).mul(0.5).add(0.5), 2.2);
    const sky = sky2.add(
      u.uColorTint
        .mul(retint(vec3(0.032, 0.048, 0.072), tintRot))
        .mul(bandWave)
        .mul(smoothstep(-0.08, 0.55, y))
    );

    // 2. Crisp overhead moonlight reflection ribbons
    const kd1 = max(dot(dir, KEY_DIR_1), 0.0);
    const strip1 = smoothstep(float(0.885).sub(roughness.mul(0.10)), 0.978, kd1);
    const halo1 = safePow(kd1, mix(34.0, 12.0, roughness));

    const kd2 = max(dot(dir, KEY_DIR_2), 0.0);
    const strip2 = smoothstep(float(0.880).sub(roughness.mul(0.10)), 0.976, kd2);
    const halo2 = safePow(kd2, mix(30.0, 10.0, roughness));

    const kd3 = max(dot(dir, KEY_DIR_3), 0.0);
    const strip3 = smoothstep(float(0.90).sub(roughness.mul(0.09)), 0.985, kd3);
    const halo3 = safePow(kd3, mix(38.0, 12.0, roughness));

    const frontDot = max(dot(dir, FRONT_FILL), 0.0);
    const frontRibbon = smoothstep(0.88, 0.982, frontDot)
      .mul(0.68)
      .add(safePow(frontDot, 16.0).mul(0.24));

    const sideSharp = smoothstep(0.88, 0.982, max(dot(dir, SIDE_RIM_L), 0.0))
      .mul(0.56)
      .add(smoothstep(0.88, 0.982, max(dot(dir, SIDE_RIM_R), 0.0)).mul(0.50));

    const chromeSky = sky.toVar();
    chromeSky.addAssign(retint(vec3(0.22, 0.34, 0.52), u.uRetintTint).mul(halo1).mul(0.60));
    chromeSky.addAssign(retint(vec3(0.92, 1.04, 1.18), u.uRetintTint).mul(strip1).mul(0.94));
    chromeSky.addAssign(retint(vec3(0.18, 0.30, 0.46), u.uRetintTint).mul(halo2).mul(0.48));
    chromeSky.addAssign(retint(vec3(0.82, 0.96, 1.12), u.uRetintTint).mul(strip2).mul(0.78));
    chromeSky.addAssign(retint(vec3(0.18, 0.29, 0.44), u.uRetintTint).mul(halo3).mul(0.44));
    chromeSky.addAssign(retint(vec3(0.86, 1.00, 1.15), u.uRetintTint).mul(strip3).mul(0.74));
    chromeSky.addAssign(u.uColorTint.mul(frontRibbon).mul(0.68));
    chromeSky.addAssign(retint(vec3(0.68, 0.85, 1.05), u.uRetintTint).mul(sideSharp));

    // 3. Subtle cool micro-detail from scene equirect HDRI
    const envRaw = u.uEnvMap.sample(mercuryEquirectUv(dir)).rgb;
    const envLum = dot(envRaw, vec3(0.2126, 0.7152, 0.0722));
    chromeSky.mulAssign(mix(0.86, 1.16, clamp(envLum.mul(0.35), 0.0, 1.0)));

    // 4. Lower hemisphere: dark obsidian floor + soft localized warm gold rune reflections
    //    Sampled unconditionally (no divergent branch around uRuneMap), blended by downWeight.
    const downWeight = float(1.0).sub(smoothstep(-0.11, 0.02, y));
    const heightFade = float(1.0).sub(smoothstep(0.0, 2.15, worldPos.y));
    const rayLen = clamp(worldPos.y.add(0.06).div(max(y.negate(), 0.22)), 0.0, 4.4);
    const hitXZ = worldPos.xz.add(dir.xz.mul(rayLen)).toVar();
    const rMaskSoft = sampleRuneMask(hitXZ)
      .mul(0.28)
      .add(sampleRuneMask(hitXZ.add(vec2(0.14, 0.0))).mul(0.18))
      .add(sampleRuneMask(hitXZ.sub(vec2(0.14, 0.0))).mul(0.18))
      .add(sampleRuneMask(hitXZ.add(vec2(0.0, 0.14))).mul(0.18))
      .add(sampleRuneMask(hitXZ.sub(vec2(0.0, 0.14))).mul(0.18));

    const distFade = float(1.0).sub(smoothstep(1.0, 7.0, length(hitXZ)));
    const groundCol = floorDark
      .add(retint(vec3(0.010, 0.018, 0.036), u.uRetintShadow).mul(distFade))
      .add(u.uColorGold.mul(rMaskSoft).mul(0.44).mul(heightFade).mul(u.uGoldReflection));

    const col = mix(chromeSky, groundCol, downWeight).toVar();

    // 5. Floating candle flame tight pinpoint warm specular sparks
    const cPow = mix(560.0, 160.0, roughness);
    const candleSpec = float(0.0).toVar();
    for (let i = 0; i < CANDLE_SPECS.length; i++) {
      const [cPos, cWeight] = CANDLE_SPECS[i];
      candleSpec.addAssign(
        safePow(max(dot(dir, safeNorm3(cPos.sub(worldPos))), 0.0), cPow).mul(cWeight)
      );
    }
    col.addAssign(
      retint(vec3(1.25, 0.82, 0.30), u.uRetintGold).mul(candleSpec).mul(0.78).mul(u.uGoldReflection)
    );

    return col;
  });

  /**
   * Full polished liquid-mercury surface shading.
   */
  const shadeLiquidMercury = Fn(
    ([
      worldPos_immutable,
      N_immutable,
      V_immutable,
      roughness_immutable,
      ao_immutable,
      goldEdgeBoost_immutable
    ]) => {
      const worldPos = vec3(worldPos_immutable);
      const n = safeNorm3(N_immutable).toVar();
      const v = safeNorm3(V_immutable).toVar();
      const roughness = float(roughness_immutable);
      const ao = float(ao_immutable);
      const goldEdgeBoost = float(goldEdgeBoost_immutable);

      const ndv = clamp(dot(n, v), 0.0, 1.0).toVar();
      const R = reflect(v.negate(), n).toVar();

      // Polished cool-steel liquid-mercury Fresnel
      const tintRot = vec3(u.uRetintTint.x, min(u.uRetintTint.y, 1.0), 1.0);
      const F0 = retint(vec3(0.60, 0.70, 0.82), tintRot);
      const oneMinusNdv = float(1.0).sub(ndv);
      const fresnelTerm = F0.add(vec3(1.0).sub(F0).mul(sq(sq(oneMinusNdv))));

      // Mirror-sharp reflection (+ optional soft blend when roughness can exceed 0.03)
      const reflSharp = sampleArenaChromeEnv(R, worldPos, roughness);
      const refl = reflSharp.toVar();
      if (allowSoftRefl) {
        const reflSoft = sampleArenaChromeEnv(
          safeNorm3(mix(R, n, 0.14)),
          worldPos,
          min(1.0, roughness.add(0.18))
        );
        const softMix = clamp(roughness.sub(0.03).mul(1.5), 0.0, 0.22);
        refl.assign(mix(reflSharp, reflSoft, softMix));
      }

      // Warm golden rune bounce kissing curved low liquid rims & concave splash bases
      // Sampled unconditionally for WGSL uniform control flow, scaled by goldEdgeBoost.
      const rimRune = sampleRuneMask(worldPos.xz.add(n.xz.mul(0.36)))
        .mul(0.56)
        .add(sampleRuneMask(worldPos.xz.add(n.xz.mul(0.82))).mul(0.44));
      const lowMask = float(1.0)
        .sub(smoothstep(0.0, 0.82, worldPos.y))
        .mul(float(1.0).sub(smoothstep(0.08, 0.88, abs(n.y))));
      refl.addAssign(
        u.uColorGold.mul(rimRune).mul(lowMask).mul(goldEdgeBoost).mul(0.54).mul(u.uGoldReflection)
      );

      // Razor-sharp cool moonlight specular highlights
      const H1 = safeNorm3(SPEC_L1.add(v));
      const H2 = safeNorm3(SPEC_L2.add(v));
      const H3 = safeNorm3(SPEC_L3.add(v));
      const nh1 = max(dot(n, H1), 0.0);
      const specTight1 = safePow(nh1, mix(300.0, 62.0, roughness));
      const specMid1 = safePow(nh1, mix(52.0, 18.0, roughness));
      const specTight2 = safePow(max(dot(n, H2), 0.0), mix(250.0, 52.0, roughness));
      const specTight3 = safePow(max(dot(n, H3), 0.0), mix(220.0, 46.0, roughness));

      const col = refl.mul(fresnelTerm).mul(ao).toVar();
      col.addAssign(u.uColorTint.mul(specMid1).mul(0.16).mul(ao));
      col.mulAssign(u.uChromeBrightness);

      // Crisp bright icy-white specular glints
      const glints = retint(vec3(0.92, 1.02, 1.14), u.uRetintTint)
        .mul(specTight1.mul(0.88).add(specTight2.mul(0.52)).add(specTight3.mul(0.48)))
        .mul(ao)
        .mul(u.uChromeBrightness);
      col.addAssign(glints);

      // Cool steel-blue silhouette rim
      const edgeSheen = safePow(oneMinusNdv, 4.8).mul(smoothstep(-0.1, 0.55, n.y));
      col.addAssign(
        u.uColorTint
          .mul(retint(vec3(0.20, 0.32, 0.48), tintRot))
          .mul(edgeSheen)
          .mul(0.36)
          .mul(ao)
          .mul(u.uChromeBrightness)
      );

      return max(col, vec3(0.0));
    }
  );

  return { sampleRuneMask, sampleArenaChromeEnv, shadeLiquidMercury };
}

/**
 * Shared lobed mercury pool boundary TSL evaluator used identically by the 3D pool
 * vertex shader and its grounded contact-shadow skirt shader.
 */
export function createPoolBoundaryEvaluator(u) {
  return Fn(([ang_immutable]) => {
    const ang = float(ang_immutable);
    const l1 = cos(ang.mul(3.0).sub(0.55)).mul(0.095);
    const l2 = cos(ang.mul(5.0).add(1.15)).mul(0.092);
    const l3 = cos(ang.mul(7.0).sub(0.85).add(u.uPoolTime.mul(0.14))).mul(0.072);
    const l4 = cos(ang.mul(9.0).add(2.05).sub(u.uPoolTime.mul(0.10))).mul(0.042);
    const organic = float(1.0).add(l1.add(l2).add(l3).add(l4).mul(u.uLobeAmp));

    const wrapDiff = (target) => {
      const d = ang.sub(target);
      return safeAtan2(sin(d), cos(d));
    };

    // Iconic asymmetric left lobe extending toward left dummy (-X, slight +Z: ang ~ 2.94 rad)
    const dLeft = wrapDiff(2.94);
    const leftBulge = exp(sq(dLeft).mul(-4.0)).mul(u.uLeftTongue);

    // Distinct scalloped front mercury fingers facing camera (+Z: ang ~ 1.57)
    const dFront1 = wrapDiff(1.62);
    const dFront2 = wrapDiff(2.24);
    const dFront3 = wrapDiff(1.02);
    const frontFingers = exp(sq(dFront1).mul(-20.0))
      .mul(0.24)
      .add(exp(sq(dFront2).mul(-24.0)).mul(0.16))
      .add(exp(sq(dFront3).mul(-18.0)).mul(0.18))
      .mul(u.uLobeAmp);

    // Right-side spread catching up during strike & collapse
    const dRight = wrapDiff(0.16);
    const rightBulge = exp(sq(dRight).mul(-2.5)).mul(u.uRightSpread);

    // Rear mercury lobe extending to lap around the back dummy's pedestal base (z = -4.95)
    const dBack = wrapDiff(-1.5708);
    const backBulge = exp(sq(dBack).mul(-3.0)).mul(u.uBackSpread);
    const dFront = wrapDiff(1.5708);
    const frontTuck = float(1.0).sub(exp(sq(dFront).mul(-2.2)).mul(0.14));

    return max(
      0.05,
      u.uBaseRadius
        .mul(organic)
        .mul(frontTuck)
        .add(leftBulge)
        .add(rightBulge)
        .add(backBulge)
        .add(u.uBaseRadius.mul(frontFingers))
    );
  });
}
