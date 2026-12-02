import {
  AdditiveBlending,
  Color,
  DoubleSide,
  FrontSide,
  LessEqualDepth,
  NormalBlending,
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
  cross,
  dot,
  exp,
  floor,
  fract,
  length,
  max,
  min,
  mix,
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
import { safeNorm3, safePow, safeAtan2, sq } from '../../../shaders/tsl/safe.js';
import { hash11, hash21, hash13, snoise01, fbm3 } from '../../../shaders/tsl/noise.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';
import { ARC_PHI_START, ARC_PHI_END } from './AuroraGeometry.js';
import { WHALE_LENGTH } from './WhaleGeometry.js';

/* ========================================================================== */
/* Shared TSL Helpers: HDR Soft Cap + Whale Breach Arc & Frenet Frame         */
/* ========================================================================== */

const capHDR = /*@__PURE__*/ Fn(([col_in, knee_in]) => {
  const col = vec3(col_in);
  const knee = float(knee_in);
  const pk = max(col.r, max(col.g, col.b));
  return col.div(pk.mul(knee).add(1.0));
});

const evalCoreArc = /*@__PURE__*/ Fn(([u_in, archShiftX_in]) => {
  const u = float(u_in);
  const archShiftX = float(archShiftX_in);
  const phi = mix(float(ARC_PHI_START), float(ARC_PHI_END), u).toVar();
  const x = float(0.08)
    .add(cos(phi).mul(2.45))
    .add(sin(phi.mul(2.0)).mul(0.22))
    .add(archShiftX);
  const y = float(1.05).add(sin(phi).mul(2.95));
  const z = float(-0.22).add(sin(u.mul(3.14159265)).mul(0.44)).add(u.mul(0.14));
  return vec3(x, y, z);
});

const evalWhaleArc = /*@__PURE__*/ Fn(([u_in, archShiftX_in]) => {
  const u = float(u_in);
  const archShiftX = float(archShiftX_in);
  const out = vec3(0.0).toVar();
  If(u.lessThan(0.0), () => {
    const p0 = evalCoreArc(0.0, archShiftX).toVar();
    const p1 = evalCoreArc(0.01, archShiftX);
    out.assign(p0.add(p1.sub(p0).mul(100.0).mul(u)));
  })
    .ElseIf(u.greaterThan(1.0), () => {
      const p0 = evalCoreArc(0.99, archShiftX);
      const p1 = evalCoreArc(1.0, archShiftX).toVar();
      out.assign(p1.add(p1.sub(p0).mul(100.0).mul(u.sub(1.0))));
    })
    .Else(() => {
      out.assign(evalCoreArc(u, archShiftX));
    });
  return out;
});

/**
 * Evaluates the whale's spline frame at parameter `u` with horizontal shift
 * `archShiftX` and bank `roll`. Returns `{ pos, side, up, fwd }` frozen as
 * `.toVar()` nodes (replaces GLSL `out` parameters).
 */
function evalWhaleFrame(uNode, archShiftXNode, rollNode) {
  const u = float(uNode).toVar();
  const archShiftX = float(archShiftXNode);
  const roll = float(rollNode).toVar();
  const eps = 0.004;
  const p0 = evalWhaleArc(u.sub(eps), archShiftX);
  const p1 = evalWhaleArc(u.add(eps), archShiftX);
  const pos = evalWhaleArc(u, archShiftX).toVar();
  const fwd = safeNorm3(p1.sub(p0)).toVar();
  const up0 = safeNorm3(cross(fwd, vec3(0.0, 0.0, 1.0))).toVar();
  const side0 = safeNorm3(cross(up0, fwd)).toVar();
  const cr = cos(roll).toVar();
  const sr = sin(roll).toVar();
  const side = side0.mul(cr).add(up0.mul(sr)).toVar();
  const up = side0.negate().mul(sr).add(up0.mul(cr)).toVar();
  return { pos, side, up, fwd };
}

const starLayer = /*@__PURE__*/ Fn(([p_in, scale_in, density_in, tShift_in, uTime_in]) => {
  const p = vec2(p_in);
  const scale = float(scale_in);
  const density = float(density_in);
  const tShift = float(tShift_in);
  const uTime = float(uTime_in);

  const scaled = p.mul(scale).toVar();
  const gv = fract(scaled).sub(0.5);
  const id = floor(scaled);
  const rnd = hash11(dot(id, vec2(127.1, 311.7))).toVar();

  const out = float(0.0).toVar();
  If(rnd.greaterThanEqual(density), () => {
    const jitter = hash21(dot(id, vec2(43.7, 91.3))).sub(0.5).mul(0.68);
    const d = length(gv.sub(jitter));
    const sz = mix(0.022, 0.068, fract(rnd.mul(27.3)));
    const core = float(1.0).sub(smoothstep(0.0, sz, d)).toVar();
    const twinkle = float(0.65).add(
      sin(uTime.mul(float(2.2).add(fract(rnd.mul(13.0)).mul(4.0))).add(rnd.mul(62.8)).add(tShift)).mul(0.35)
    );
    out.assign(sq(core).mul(twinkle).mul(float(0.68).add(fract(rnd.mul(11.7)).mul(1.15))));
  });
  return out;
});

const interiorStars = /*@__PURE__*/ Fn(([p_in, uTime_in]) => {
  const q = vec3(p_in).mul(3.3).toVar();
  const uTime = float(uTime_in);
  const id = floor(q);
  const gv = fract(q).sub(0.5);
  const rnd = hash13(id).toVar();

  const out = float(0.0).toVar();
  If(rnd.greaterThanEqual(0.79), () => {
    const off = vec3(hash11(rnd.mul(31.7)), hash11(rnd.mul(59.3)), hash11(rnd.mul(83.1))).sub(0.5);
    const d = length(gv.sub(off.mul(0.55)));
    const s = float(1.0).sub(smoothstep(0.0, 0.11, d)).toVar();
    const tw = float(0.55).add(
      sin(uTime.mul(float(3.2).add(fract(rnd.mul(17.0)).mul(4.0))).add(rnd.mul(62.8))).mul(0.45)
    );
    out.assign(sq(s).mul(tw));
  });
  return out;
});

/* ========================================================================== */
/* 1. Sky Portal Disc (f02-f29) — Deep velvety cosmic void + pinpoint stars   */
/* ========================================================================== */

export function createSkyPortalMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraSkyPortal',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.0,
      uRadius: 2.74,
      uIntensity: 1.0,
      uWarmRim: 0.0,
      uBreachRipple: 0.0,
      uDiveRipple: 0.0,
      uDiveProgress: 0.0,
      uBreachPos: new Vector3(1.2, 0, -0.1),
      uDivePos: new Vector3(-0.7, 0, 0.2),
      uColorDeep: new Color('#01040f'),
      uColorNebula: new Color('#1448b8'),
      uColorCyan: new Color('#38e8c8'),
      uColorViolet: new Color('#c83eff')
    },
    (u) => {
      const worldPos = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz;
      const vWorldPos = varying(worldPos, 'vWorldPos');
      const vLocalXZ = varying(positionGeometry.xz, 'vLocalXZ');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const r = length(vLocalXZ).div(max(u.uRadius, 0.1)).toVar();
        Discard(r.greaterThan(1.03));

        const edgeMask = float(1.0).sub(smoothstep(0.88, 1.00, r)).toVar();
        Discard(edgeMask.lessThanEqual(0.002));

        const viewDir = safeNorm3(vWorldPos.sub(cameraPosition)).toVar();
        const invY = float(1.0).div(max(0.30, abs(viewDir.y)));
        const parallaxDir = viewDir.xz.mul(invY).toVar();

        // Deep velvety cosmic midnight void
        const col = u.uColorDeep.mul(float(0.38).add(float(1.0).sub(r.mul(0.5)).mul(0.42))).toVar();

        // Irregular wispy cobalt-sapphire nebula clouds
        const nebP1 = vLocalXZ.mul(0.52).add(parallaxDir.mul(1.15)).toVar();
        const n1 = fbm3(vec3(nebP1.mul(1.35), u.uTime.mul(0.06).add(1.3))).mul(0.5).add(0.5).toVar();
        const n2 = fbm3(vec3(nebP1.mul(2.4).sub(vec2(1.4, -0.8)), u.uTime.mul(0.05).add(4.2)))
          .mul(0.5)
          .add(0.5)
          .toVar();
        const wispShape = smoothstep(0.36, 0.86, n1.mul(0.60).add(n2.mul(0.40))).toVar();

        const k1 = vLocalXZ.sub(vec2(0.75, -0.22));
        const knot1 = exp(dot(k1, k1).mul(-1.05));
        const k2 = vLocalXZ.sub(vec2(-0.85, 0.20));
        const knot2 = exp(dot(k2, k2).mul(-0.95));
        const k3 = vLocalXZ.sub(vec2(-0.10, 0.72));
        const knot3 = exp(dot(k3, k3).mul(-1.10));

        col.addAssign(
          u.uColorNebula
            .mul(
              wispShape
                .mul(0.14)
                .add(knot1.mul(0.58).mul(float(0.35).add(wispShape.mul(0.65))))
                .add(knot2.mul(0.50).mul(float(0.35).add(n2.mul(0.65))))
                .add(knot3.mul(0.24).mul(n1))
            )
            .mul(float(1.0).sub(r.mul(0.35)))
        );

        // 3 Crisp parallax starfield depth planes
        const sp1 = vLocalXZ.add(parallaxDir.mul(0.90));
        const sp2 = vLocalXZ.add(parallaxDir.mul(2.25));
        const sp3 = vLocalXZ.add(parallaxDir.mul(4.60));

        const starsNear = starLayer(sp1, 2.6, 0.77, 0.0, u.uTime);
        const starsMid = starLayer(sp2.add(vec2(3.7, -2.1)), 4.2, 0.72, 1.7, u.uTime);
        const starsFar = starLayer(sp3.add(vec2(-5.2, 4.3)), 6.5, 0.66, 3.1, u.uTime);

        col.addAssign(vec3(0.86, 0.95, 1.00).mul(starsNear).mul(1.65));
        col.addAssign(vec3(0.55, 0.82, 1.00).mul(starsMid).mul(1.05));
        col.addAssign(vec3(0.86, 0.85, 1.00).mul(starsFar).mul(0.55));

        // Tiny crisp pinpoint bright stars nestled inside the cobalt nebula clouds
        const dS1 = length(vLocalXZ.sub(vec2(0.74, -0.22)).add(parallaxDir.mul(0.42))).toVar();
        const dS2 = length(vLocalXZ.sub(vec2(-0.84, 0.19)).add(parallaxDir.mul(0.42))).toVar();
        col.addAssign(
          vec3(0.76, 0.92, 1.00).mul(exp(dS1.mul(-22.0)).mul(1.15).add(exp(dS2.mul(-24.0)).mul(0.95)))
        );
        col.addAssign(
          vec3(0.28, 0.58, 1.00).mul(exp(dS1.mul(-5.2)).mul(0.34).add(exp(dS2.mul(-5.6)).mul(0.28)))
        );

        // Subtle warm golden rim reflection during f03-f06
        const rimGlow = smoothstep(0.65, 0.98, r).mul(u.uWarmRim);
        col.addAssign(vec3(0.98, 0.74, 0.32).mul(rimGlow).mul(0.52));

        // Subtle blue-cyan water ripple at breach exit (f08-f16)
        If(u.uBreachRipple.greaterThan(0.005), () => {
          const db = length(vLocalXZ.sub(u.uBreachPos.xz)).toVar();
          const ringB = sin(db.mul(9.5).sub(u.uTime.mul(7.0))).mul(0.5).add(0.5);
          const envB = exp(db.mul(-1.85)).mul(u.uBreachRipple);
          col.addAssign(
            mix(u.uColorNebula.mul(1.5), u.uColorCyan, 0.55)
              .mul(float(0.35).add(ringB.mul(0.65)))
              .mul(envB)
              .mul(0.48)
          );
        });

        // Luminous cyan-white + magenta entry ripple centered on plunging whale (f23-f26)
        If(u.uDiveRipple.greaterThan(0.005), () => {
          const dd = length(vLocalXZ.sub(u.uDivePos.xz)).toVar();
          const ringR = mix(0.42, 2.05, u.uDiveProgress).toVar();
          const diveAng = safeAtan2(vLocalXZ.y.sub(u.uDivePos.z), vLocalXZ.x.sub(u.uDivePos.x));
          const shockRing = exp(sq(dd.sub(ringR).div(0.26)).negate()).mul(
            float(0.65).add(sin(diveAng.mul(7.0).add(u.uTime.mul(5.0))).mul(0.35))
          );
          const innerPool = exp(dd.mul(-1.55)).mul(0.52);
          const diveCol = mix(
            vec3(0.74, 0.98, 1.00),
            u.uColorViolet,
            smoothstep(0.18, 0.78, abs(dd.sub(ringR.mul(0.85))))
          );
          col.addAssign(diveCol.mul(shockRing.mul(0.95).add(innerPool)).mul(u.uDiveRipple));
        });

        const finalCol = capHDR(col.mul(u.uIntensity).mul(u.uGlobalGlow), 0.35);
        const alpha = clamp(edgeMask.mul(u.uOpacity).mul(0.985), 0.0, 1.0);
        return vec4(finalCol, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Warm Gold Rim Flames & Luminous Floor Halo (f03-f08)                    */
/* ========================================================================== */

export function createRimFlamesMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraRimFlames',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.02,
      uColorGoldHot: new Color('#ffe7a8'),
      uColorGoldDeep: new Color('#e89428')
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const positionNode = Fn(() => {
        const texUv = uv();
        const sway = sin(texUv.x.mul(37.699).add(u.uTime.mul(3.2))).mul(0.045).mul(texUv.y);
        const swayZ = cos(texUv.x.mul(31.416).sub(u.uTime.mul(2.7))).mul(0.045).mul(texUv.y);
        return vec3(positionGeometry.x.add(sway), positionGeometry.y, positionGeometry.z.add(swayZ));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const ang = vUv.x.mul(6.2831853).toVar();
        const circleCoord = vec2(cos(ang), sin(ang)).toVar();

        // Silky rising vertical golden light-flames
        const n1 = snoise01(vec3(circleCoord.mul(6.0), vUv.y.mul(1.4).sub(u.uTime.mul(2.2))));
        const n2 = snoise01(vec3(circleCoord.mul(13.5).add(3.1), vUv.y.mul(2.6).sub(u.uTime.mul(3.4)))).toVar();
        const tongue = n1.mul(0.58).add(n2.mul(0.42));

        const maxH = max(0.05, float(0.42).add(tongue.mul(0.58))).toVar();
        const vFade = smoothstep(0.0, 0.10, vUv.y).mul(
          float(1.0).sub(smoothstep(maxH.mul(0.35), maxH, vUv.y))
        );
        const rays = smoothstep(0.22, 0.85, n2).mul(0.65).add(0.35);

        const strength = vFade.mul(rays).mul(u.uOpacity).mul(0.68).toVar();
        Discard(strength.lessThanEqual(0.004));

        const col0 = mix(
          u.uColorGoldDeep,
          u.uColorGoldHot,
          float(1.0).sub(vUv.y).mul(0.58).add(n2.mul(0.22))
        );
        const col = capHDR(col0.mul(strength).mul(u.uIntensity).mul(u.uGlobalGlow), 0.42);
        return vec4(col, clamp(strength, 0.0, 1.0));
      })();

      return { positionNode, outputNode };
    }
  );
}

export function createRimFloorGlowMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraRimFloorGlow',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 0.85,
      uColorGoldHot: new Color('#ffe69e'),
      uColorGoldDeep: new Color('#de8822')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz, 'vLocalXZ');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const r = length(vLocalXZ).toVar();
        const ring1 = exp(sq(r.sub(3.05).div(0.48)).negate()).toVar();
        const ring2 = exp(sq(r.sub(4.45).div(0.44)).negate()).mul(0.35);
        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();
        const flicker = float(0.80).add(
          snoise01(vec3(cos(ang).mul(4.0), sin(ang).mul(4.0), u.uTime.mul(1.8))).mul(0.20)
        );

        const mask = ring1.add(ring2).mul(flicker).mul(u.uOpacity).mul(0.48).toVar();
        Discard(mask.lessThanEqual(0.004));

        const col0 = mix(u.uColorGoldDeep, u.uColorGoldHot, ring1.mul(0.52));
        const col = capHDR(col0.mul(mask).mul(u.uIntensity).mul(u.uGlobalGlow), 0.45);
        return vec4(col, clamp(mask, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Aurora Leviathan Humpback Whale — Ethereal Teal-Aqua + Delicate Violet  */
/* ========================================================================== */

export function createWhaleMaterial(isAdditivePass = false) {
  return createUniformNodeMaterial(
    {
      name: isAdditivePass ? 'AuroraWhaleAdd' : 'AuroraWhaleBase',
      transparent: true,
      depthWrite: !isAdditivePass,
      depthTest: true,
      depthFunc: LessEqualDepth,
      blending: isAdditivePass ? AdditiveBlending : NormalBlending,
      side: FrontSide
    },
    {
      uHeadU: 0.0,
      uArcSpan: 0.72,
      uArchShiftX: 0.0,
      uRollBase: 0.32,
      uWhaleScale: 1.0,
      uTailFlex: 0.11,
      uOpacity: 0.0,
      uIntensity: 0.95,
      uPass: isAdditivePass ? 1.0 : 0.0,
      uMagentaMix: 0.6,
      uClipY: 0.015,
      uColorDeep: new Color('#041f2e'),
      uColorTeal: new Color('#14d8b4'),
      uColorMint: new Color('#76f8d8'),
      uColorMagenta: new Color('#c940ff'),
      uColorRim: new Color('#c0fff6'),
      uFresnelScale: 1.0
    },
    (u) => {
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vLocalPos = varyingProperty('vec3', 'vLocalPos');
      const vWhaleData = varyingProperty('vec4', 'vWhaleData');
      const vUv = varyingProperty('vec2', 'vUv');

      const vertexNode = Fn(() => {
        const aWhaleData = attribute('aWhaleData', 'vec4').toVar();
        vUv.assign(uv());
        vWhaleData.assign(aWhaleData);
        vLocalPos.assign(positionGeometry);

        const s = positionGeometry.z.negate().div(WHALE_LENGTH).toVar();
        const uParam = u.uHeadU.sub(s.mul(u.uArcSpan)).toVar();

        const tailWave = sin(u.uTime.mul(2.9).sub(s.mul(4.0)))
          .mul(u.uTailFlex)
          .mul(smoothstep(0.48, 1.0, s));
        const finFlutter = sin(u.uTime.mul(2.4).add(s.mul(2.8)))
          .mul(0.045)
          .mul(step(0.5, aWhaleData.z))
          .mul(step(aWhaleData.z, 1.5))
          .mul(aWhaleData.w);

        const localRoll = u.uRollBase
          .add(sin(clamp(uParam, 0.0, 1.0).mul(3.14159265)).mul(0.10))
          .sub(s.mul(0.06));

        const { pos: arcP, side, up, fwd } = evalWhaleFrame(uParam, u.uArchShiftX, localRoll);

        const lx = positionGeometry.x.mul(u.uWhaleScale);
        const ly = positionGeometry.y.add(tailWave).add(finFlutter).mul(u.uWhaleScale);

        const localWorld = arcP.add(side.mul(lx)).add(up.mul(ly));
        const wp = modelWorldMatrix.mul(vec4(localWorld, 1.0)).toVar();
        vWorldPos.assign(wp.xyz);

        const nBent = safeNorm3(
          side.mul(normalGeometry.x).add(up.mul(normalGeometry.y)).add(fwd.mul(normalGeometry.z))
        );
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(nBent, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(wp.xyz)));

        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(wp));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vWorldPos.y.lessThan(u.uClipY)));

        const N = safeNorm3(vNormalW).toVar();
        const V = safeNorm3(vViewDir);
        const ndv = clamp(dot(N, V), 0.0, 1.0).toVar();
        const invNdv = float(1.0).sub(ndv).toVar();

        const spineS = vWhaleData.x;
        const bellyMask = vWhaleData.y;
        const partId = vWhaleData.z;
        const edgeDetail = vWhaleData.w;

        const aboveY = max(0.0, vWorldPos.y.sub(u.uClipY)).toVar();
        const entryAlpha = smoothstep(0.0, 0.08, aboveY).toVar();
        const waterlineGlow = exp(aboveY.mul(-6.5));

        // 1. Fine, anatomical pleated ventral throat grooves (~18 uniform crisp parallel ribs)
        const throatGrooves = float(0.0).toVar();
        If(bellyMask.greaterThan(0.01), () => {
          const pleatPhase = vUv.y.sub(0.5).mul(6.2831853 * 18.0);
          const grooveLine = safePow(float(0.5).add(cos(pleatPhase).mul(0.5)), 3.6);
          throatGrooves.assign(grooveLine.mul(bellyMask));
        });

        // 2. Subtle anatomical dark eye indentation
        const eyeD = length(vec2(spineS.sub(0.215).div(0.011), vLocalPos.y.sub(0.04).div(0.055)));
        const onSide = smoothstep(0.48, 0.74, abs(vLocalPos.x)).mul(step(partId, 0.5));
        const eyePupil = exp(sq(eyeD).mul(-2.6)).mul(onSide).toVar();

        // 3. Ethereal vertical & longitudinal aurora curtain streaks rippling across the translucent body
        const flowP = vec3(
          vLocalPos.x.mul(1.6),
          vLocalPos.y.mul(2.2).sub(u.uTime.mul(0.55)),
          spineS.mul(5.8).sub(u.uTime.mul(0.28))
        );
        const fbmA = fbm3(flowP).mul(0.5).add(0.5).toVar();
        const fbmB = snoise01(
          vec3(vWorldPos.x.mul(2.6), vWorldPos.y.mul(0.85).sub(u.uTime.mul(0.65)), vWorldPos.z.mul(2.2))
        );
        const verticalRays = smoothstep(
          0.24,
          0.86,
          sin(vWorldPos.x.mul(6.5).add(fbmA.mul(3.6)).add(u.uTime.mul(0.65))).mul(0.5).add(0.5)
        );
        const streaks = clamp(
          float(0.28).add(fbmA.mul(0.72).mul(float(0.55).add(verticalRays.mul(0.45)))),
          0.0,
          1.0
        ).toVar();

        // 4. Delicate, wispy translucent internal magenta-violet aurora shimmer
        const waveCenter = float(-0.05)
          .add(sin(spineS.mul(5.8).sub(u.uTime.mul(0.85))).mul(0.18))
          .add(fbmA.sub(0.5).mul(0.24));
        const flankRiver = exp(sq(vLocalPos.y.sub(waveCenter).div(0.16)).negate());
        const wispyBreak = smoothstep(0.28, 0.85, fbmB.mul(0.65).add(fbmA.mul(0.45))).toVar();
        const riverMask = smoothstep(0.14, 0.30, spineS)
          .mul(float(1.0).sub(smoothstep(0.74, 0.92, spineS)))
          .mul(step(partId, 0.5));
        const magentaBand = flankRiver.mul(wispyBreak).mul(riverMask).mul(u.uMagentaMix).toVar();
        const dorsalMagenta = smoothstep(0.42, 0.94, N.y)
          .mul(safePow(invNdv, 2.8))
          .mul(wispyBreak)
          .mul(u.uMagentaMix)
          .mul(0.32);

        const fresnelMid = safePow(invNdv, 2.05).mul(u.uFresnelScale).toVar();
        const fresnelRim = safePow(invNdv, 4.2).mul(u.uFresnelScale);
        const isFin = step(0.5, partId);

        const out = vec4(0.0).toVar();

        If(u.uPass.lessThan(0.5), () => {
          // ---- PASS 0: Deep, rich ocean-teal translucent volume ----
          const bodyCol = mix(
            u.uColorDeep,
            u.uColorTeal.mul(0.44),
            float(0.26).add(streaks.mul(0.46)).add(fresnelMid.mul(0.24))
          ).toVar();
          bodyCol.mulAssign(mix(0.76, 1.18, clamp(bellyMask.mul(0.65).add(isFin.mul(0.48)), 0.0, 1.0)));
          bodyCol.assign(mix(bodyCol, u.uColorMint.mul(0.52), throatGrooves.mul(0.48)));
          bodyCol.assign(mix(bodyCol, u.uColorMagenta.mul(0.42), clamp(magentaBand.mul(0.34), 0.0, 0.38)));
          bodyCol.mulAssign(float(1.0).sub(eyePupil.mul(0.55)));
          bodyCol.mulAssign(u.uIntensity.mul(0.80).mul(u.uGlobalGlow));
          bodyCol.assign(capHDR(bodyCol, 0.42));

          const alpha = mix(
            0.48,
            0.88,
            clamp(fresnelMid.mul(0.92).add(isFin.mul(0.28)).add(throatGrooves.mul(0.14)), 0.0, 1.0)
          )
            .mul(entryAlpha)
            .mul(u.uOpacity);
          out.assign(vec4(bodyCol, clamp(alpha, 0.0, 1.0)));
        }).Else(() => {
          // ---- PASS 1: Crisp icy-cyan Fresnel rim + emerald aurora flow + delicate violet shimmer + stars ----
          const addCol = vec3(0.0).toVar();

          // 1. Translucent emerald-aqua aurora shimmer across body
          addCol.addAssign(
            mix(u.uColorTeal, u.uColorMint, streaks.mul(0.72))
              .mul(float(0.10).add(fresnelMid.mul(0.50)))
              .mul(float(0.58).add(streaks.mul(0.42)))
          );

          // 2. Signature razor-crisp glowing icy-cyan/white outline rim
          addCol.addAssign(u.uColorRim.mul(fresnelRim.mul(1.48).add(fresnelMid.mul(0.20))));

          // 3. Fine pleated ventral throat lines
          addCol.addAssign(
            mix(u.uColorTeal, u.uColorMint, 0.70).mul(throatGrooves).mul(float(0.38).add(ndv.mul(0.32)))
          );

          // 4. Sculpted jaw tubercles, brow, scalloped fin leading edge & fluke silhouette
          addCol.addAssign(u.uColorRim.mul(edgeDetail).mul(float(0.20).add(fresnelMid.mul(0.44))));

          // 5. Delicate ethereal internal magenta-violet aurora wisp
          addCol.addAssign(u.uColorMagenta.mul(magentaBand.mul(0.56).add(dorsalMagenta.mul(0.45))));

          // 6. Crisp pinpoint starlight specks suspended inside the translucent whale
          const stars = interiorStars(vLocalPos.add(vec3(0.0, 0.0, u.uTime.mul(0.05))), u.uTime)
            .add(interiorStars(vLocalPos.mul(1.72).add(vec3(4.2, -1.7, 2.3)), u.uTime).mul(0.65))
            .toVar();
          const snoutSpeck = float(1.0).sub(smoothstep(0.0, 0.30, spineS)).mul(stars).mul(1.55);
          addCol.addAssign(
            vec3(0.94, 0.99, 1.00).mul(stars.mul(0.88).add(snoutSpeck)).mul(float(0.35).add(ndv.mul(0.65)))
          );

          // 7. Delicate portal waterline meniscus glow
          addCol.addAssign(mix(u.uColorMint, vec3(0.88, 0.99, 1.00), 0.55).mul(waterlineGlow).mul(0.44));

          addCol.mulAssign(float(1.0).sub(eyePupil.mul(0.55)));
          addCol.mulAssign(entryAlpha.mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow));
          addCol.assign(capHDR(addCol, 0.46));

          out.assign(vec4(addCol, 1.0));
        });

        return out;
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Breach Water Splash Crown (f08-f20) — Organic frothy liquid arcs        */
/* ========================================================================== */

export function createBreachSplashCrownMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraBreachSplashCrown',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uProgress: 0.0,
      uOpacity: 0.0,
      uIntensity: 0.94,
      uColorCore: new Color('#eaf9ff'),
      uColorCyan: new Color('#58b8ff'),
      uColorDeepBlue: new Color('#143c8e')
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');
      const vSeed = varying(attribute('aSeed', 'float'), 'vSeed');

      const positionNode = Fn(() => {
        const swell = float(0.45).add(sin(min(1.0, u.uProgress).mul(2.50)).mul(0.65));
        const xzScale = mix(0.58, 1.16, u.uProgress);
        return vec3(
          positionGeometry.x.mul(xzScale),
          positionGeometry.y.mul(swell),
          positionGeometry.z.mul(xzScale)
        );
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const ang = vUv.x.mul(6.2831853).toVar();
        const ring = vec2(cos(ang), sin(ang)).toVar();

        // Organic foamy liquid splash webs & billowing droplets
        const blob = fbm3(vec3(ring.mul(2.6).add(vSeed.mul(7.0)), vUv.y.mul(2.0).sub(u.uTime.mul(1.8))))
          .mul(0.5)
          .add(0.5)
          .toVar();
        const froth = snoise01(
          vec3(ring.mul(6.5).sub(vSeed.mul(11.0)), vUv.y.mul(4.8).sub(u.uTime.mul(3.0)))
        ).toVar();
        const sprayHeight = max(0.05, float(0.28).add(blob.mul(0.74))).toVar();

        const vMask = smoothstep(0.0, 0.14, vUv.y).mul(
          float(1.0).sub(smoothstep(sprayHeight.mul(0.36), sprayHeight, vUv.y))
        );
        const laceThresh = mix(0.36, 0.70, vUv.y).toVar();
        const lace = smoothstep(laceThresh, laceThresh.add(0.24), blob.mul(0.64).add(froth.mul(0.46))).toVar();

        const foamCollar = exp(vUv.y.mul(-5.8)).mul(smoothstep(0.26, 0.74, froth)).mul(0.58);

        const alpha = clamp(vMask.mul(lace).mul(0.78).add(foamCollar).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThanEqual(0.01));

        const col0 = mix(
          u.uColorDeepBlue,
          u.uColorCyan,
          clamp(vUv.y.mul(0.75).add(froth.mul(0.50)), 0.0, 1.0)
        );
        const col1 = mix(col0, u.uColorCore, smoothstep(0.48, 0.90, lace.mul(0.70).add(froth.mul(0.38))));
        const col = capHDR(col1.mul(u.uIntensity).mul(u.uGlobalGlow), 0.52);

        return vec4(col, alpha.mul(0.86));
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Trailing Aurora Ribbon Veils (f08-f29)                                  */
/* ========================================================================== */

export function createAuroraRibbonMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraRibbon',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uStartU: 0.4,
      uEndU: 0.05,
      uArchShiftX: 0.0,
      uRollBase: 0.2,
      uOffsetLocal: new Vector3(0, 0.35, 0.15),
      uWidth: 0.40,
      uTwist: 0.0,
      uSeed: 0.1,
      uOpacity: 0.0,
      uIntensity: 0.88,
      uVioletMix: 0.65,
      uColorGreen: new Color('#0ef08c'),
      uColorCyan: new Color('#26dce8'),
      uColorViolet: new Color('#b42eff')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vWorldY = varyingProperty('float', 'vWorldY');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        const along = positionGeometry.x.toVar();
        const across = positionGeometry.y;

        const uParam = mix(u.uStartU, u.uEndU, along).toVar();
        const localRoll = u.uRollBase.add(sin(clamp(uParam, 0.0, 1.0).mul(3.14159265)).mul(0.10));

        const { pos: arcP, side, up } = evalWhaleFrame(uParam, u.uArchShiftX, localRoll);

        const wave1 = sin(along.mul(5.2).sub(u.uTime.mul(2.2)).add(u.uSeed.mul(6.283)))
          .mul(0.14)
          .mul(along);
        const wave2 = cos(along.mul(3.5).sub(u.uTime.mul(1.7)).add(u.uSeed.mul(11.0)))
          .mul(0.12)
          .mul(along);

        const radialExpand = u.uOffsetLocal.z.mul(along);
        const center = arcP
          .add(side.mul(u.uOffsetLocal.x.add(wave1)))
          .add(up.mul(u.uOffsetLocal.y.add(radialExpand).add(wave2)));

        const twistAng = u.uTwist.add(along.mul(0.45)).toVar();
        const widthAxis = up.mul(cos(twistAng)).add(side.mul(sin(twistAng)));

        const profile = sin(safePow(clamp(along, 0.0, 1.0), 0.72).mul(3.14159265));
        const halfW = u.uWidth.mul(float(0.20).add(profile.mul(0.80)));

        const worldPosLocal = center.add(widthAxis.mul(across.mul(halfW)));
        const wp = modelWorldMatrix.mul(vec4(worldPosLocal, 1.0)).toVar();
        vWorldY.assign(wp.y);
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(wp));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vWorldY.lessThan(0.02)));

        const edgeDist = abs(vUv.y.sub(0.5)).mul(2.0).toVar();
        const coreLine = exp(sq(edgeDist).mul(-10.5));
        const veilSkirt = float(1.0).sub(smoothstep(0.10, 1.0, edgeDist)).mul(0.44);

        const lenFade = smoothstep(0.0, 0.10, vUv.x).mul(float(1.0).sub(smoothstep(0.55, 1.0, vUv.x)));
        const yFade = smoothstep(0.02, 0.28, vWorldY);

        const silk1 = snoise01(
          vec3(vUv.x.mul(5.5).sub(u.uTime.mul(1.3)), vUv.y.mul(4.5), u.uSeed.mul(9.0))
        ).toVar();
        const silk2 = snoise01(
          vec3(vUv.x.mul(12.0).sub(u.uTime.mul(2.1)), vUv.y.mul(8.0), u.uSeed.mul(15.0).add(3.1))
        );
        const striations = float(0.45).add(silk1.mul(0.65).add(silk2.mul(0.35)).mul(0.55));

        const vGrad = clamp(
          vUv.y.mul(0.85).add(vUv.x.mul(0.25)).add(silk1.sub(0.5).mul(0.22)),
          0.0,
          1.0
        ).toVar();
        const col0 = mix(u.uColorGreen, u.uColorCyan, smoothstep(0.20, 0.55, vGrad).mul(0.40));
        const col1 = mix(col0, u.uColorViolet, smoothstep(0.45, 0.88, vGrad).mul(u.uVioletMix));

        const strength = veilSkirt
          .add(coreLine.mul(0.62))
          .mul(striations)
          .mul(lenFade)
          .mul(yFade)
          .mul(u.uOpacity)
          .mul(0.72)
          .toVar();
        Discard(strength.lessThanEqual(0.004));

        const col = capHDR(col1.mul(strength).mul(u.uIntensity).mul(u.uGlobalGlow), 0.50);
        return vec4(col, clamp(strength, 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 6. Dive Impact — Broad Crystalline Emerald/Cyan/Magenta Light Shards       */
/* ========================================================================== */

export function createImpactShardMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraImpactShard',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 0.92,
      uColorGreen: new Color('#14f294'),
      uColorCyan: new Color('#44eaff'),
      uColorMagenta: new Color('#e428ff'),
      uColorCore: new Color('#ecffff')
    },
    (u) => {
      // Used on InstancedMesh; NodeMaterial.setupPosition() applies instanceMatrix automatically.
      const vUv = varying(uv(), 'vUv');
      const vParams = varying(attribute('aShardParams', 'vec4'), 'vParams');

      const outputNode = Fn(() => {
        const instAlpha = vParams.z.mul(u.uOpacity).toVar();
        Discard(instAlpha.lessThanEqual(0.004));

        const isViolet = vParams.x;
        const hueShift = vParams.y;
        const seed = vParams.w;

        // Dramatic broad crystal light blade
        const across = abs(vUv.x.sub(0.5)).mul(2.0).toVar();
        const spine = exp(sq(across).mul(-6.5)).toVar();
        const blade = float(1.0).sub(smoothstep(0.16, 0.98, across));

        const rootFade = smoothstep(0.0, 0.09, vUv.y);
        const tipFade = float(1.0).sub(smoothstep(0.55, 1.0, vUv.y));
        const coreHot = exp(vUv.y.mul(-3.4)).mul(float(0.45).add(spine.mul(0.55)));

        const streak = float(0.78).add(
          snoise01(vec3(vUv.x.mul(3.0), vUv.y.mul(5.0).sub(u.uTime.mul(3.0)), seed.mul(17.0))).mul(0.22)
        );

        const tealCol = mix(u.uColorGreen, u.uColorCyan, hueShift.mul(0.55));
        const shardCol = mix(tealCol, u.uColorMagenta, isViolet);
        const col0 = mix(
          shardCol,
          u.uColorCore,
          clamp(coreHot.mul(0.52).add(spine.mul(0.16).mul(float(1.0).sub(vUv.y))), 0.0, 0.58)
        );

        const strength = blade
          .mul(0.44)
          .add(spine.mul(0.58))
          .mul(rootFade)
          .mul(tipFade)
          .mul(streak)
          .mul(instAlpha)
          .toVar();
        Discard(strength.lessThanEqual(0.004));

        const col = capHDR(col0.mul(strength).mul(u.uIntensity).mul(u.uGlobalGlow), 0.58);
        return vec4(col, clamp(strength, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7. Dive Impact — Organic Fiery Splash Core + Radial Floor Beams (f23-f29+) */
/* ========================================================================== */

export function createFloorImpactMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraFloorImpact',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.0,
      uProgress: 0.0,
      uRingOnly: 0.0,
      uIntensity: 0.88,
      uColorGreen: new Color('#16f08c'),
      uColorCyan: new Color('#36e4ff'),
      uColorMagenta: new Color('#dd24ff'),
      uColorCore: new Color('#e8ffff')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz, 'vLocalXZ');

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const dist = length(vLocalXZ).toVar();
        const maxR = mix(2.6, 8.8, smoothstep(0.0, 1.0, u.uProgress));
        const rNorm = dist.div(max(maxR, 0.1)).toVar();
        Discard(rNorm.greaterThan(1.05));

        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();

        // 1. Soft organic splash shockwave
        const ray1 = safePow(float(0.5).add(sin(ang.mul(14.0).add(0.4)).mul(0.5)), 3.4);
        const ray2 = safePow(float(0.5).add(sin(ang.mul(22.0).sub(1.2)).mul(0.5)), 4.0);
        const rayNoise = float(0.68)
          .add(
            snoise01(
              vec3(cos(ang).mul(4.5), sin(ang).mul(4.5), dist.mul(0.45).sub(u.uTime.mul(1.4)))
            ).mul(0.32)
          )
          .toVar();
        const radialBeams = ray1.mul(0.76).add(ray2.mul(0.44)).mul(rayNoise);

        const ringCenter = mix(1.00, 4.65, safePow(clamp(u.uProgress, 0.0, 1.0), 0.78));
        const ringWidth = max(0.05, mix(0.28, 0.95, u.uProgress));
        const ringMod = mix(float(0.38).add(rayNoise.mul(0.62)), 1.0, u.uRingOnly);
        const ringGlow = exp(sq(dist.sub(ringCenter).div(ringWidth)).negate())
          .mul(ringMod)
          .mul(float(1.0).sub(u.uProgress.mul(0.55)))
          .toVar();

        // 2. Dramatic radial alternating emerald-green & magenta-violet floor rays
        const beamEnv = smoothstep(0.06, 0.24, rNorm).mul(float(1.0).sub(smoothstep(0.52, 1.0, rNorm)));
        const starburstStrength = radialBeams.mul(beamEnv).mul(float(1.0).sub(u.uRingOnly)).toVar();

        const colorSector = smoothstep(
          -0.15,
          0.22,
          sin(ang.mul(5.0).add(0.65)).add(sin(ang.mul(10.0).sub(0.8)).mul(0.45))
        ).toVar();
        const beamCol = mix(mix(u.uColorGreen, u.uColorCyan, 0.35), u.uColorMagenta, colorSector);

        // 3. Soft bright aqua-white central splash core right where the whale plunges in
        const coreGlow = exp(sq(dist).mul(-0.62))
          .mul(float(0.78).sub(smoothstep(0.40, 1.0, u.uProgress).mul(0.36)))
          .mul(float(0.72).add(rayNoise.mul(0.28)))
          .toVar();

        const col0 = beamCol
          .mul(starburstStrength)
          .mul(0.96)
          .add(mix(u.uColorCyan, u.uColorMagenta, colorSector.mul(0.60)).mul(ringGlow).mul(0.52))
          .add(mix(u.uColorCyan, u.uColorCore, 0.55).mul(coreGlow).mul(0.76));

        const alpha = clamp(
          starburstStrength.add(ringGlow.mul(0.55)).add(coreGlow.mul(0.78)).mul(u.uOpacity),
          0.0,
          1.0
        ).toVar();
        Discard(alpha.lessThanEqual(0.004));

        const col = capHDR(col0.mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow), 0.60);
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Huge Sky Aurora Curtains (f24-f29+ -> 6.4s)                             */
/*    Lush emerald lower half -> electric purple-magenta upper & side drapes  */
/* ========================================================================== */

export function createSkyAuroraCurtainMaterial(layerTint = 0.0) {
  return createUniformNodeMaterial(
    {
      name: 'AuroraSkyCurtain',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.18,
      uGrow: 0.0,
      uWaveSpeed: 1.0,
      uLayerTint: layerTint,
      uColorBottom: new Color('#6cffc2'),
      uColorMidGreen: new Color('#16e484'),
      uColorViolet: new Color('#8622f0'),
      uColorMagenta: new Color('#de2aff')
    },
    (u) => {
      const aSeed = attribute('aSeed', 'float');
      const vUv = varying(uv(), 'vUv');
      const vSeed = varying(aSeed, 'vSeed');

      const positionNode = Fn(() => {
        const texUv = uv();
        const seed = attribute('aSeed', 'float');
        const wave = sin(texUv.x.mul(11.5).add(u.uTime.mul(1.1).mul(u.uWaveSpeed)).add(seed.mul(5.0)))
          .mul(0.22)
          .add(
            cos(texUv.x.mul(19.0).sub(u.uTime.mul(0.8).mul(u.uWaveSpeed)).add(seed.mul(8.0))).mul(0.11)
          );
        const px = positionGeometry.x.add(
          sin(texUv.x.mul(7.5).add(u.uTime.mul(0.65).mul(u.uWaveSpeed)).add(seed)).mul(0.12)
        );
        const py = positionGeometry.y
          .add(
            sin(texUv.x.mul(13.0).sub(u.uTime.mul(1.0).mul(u.uWaveSpeed)).add(seed.mul(4.0)))
              .mul(0.10)
              .mul(float(1.0).sub(texUv.y.mul(0.5)))
          )
          .add(float(1.0).sub(u.uGrow).mul(1.05));
        const pz = positionGeometry.z.add(wave.mul(float(0.45).add(texUv.y.mul(0.55))));
        return vec3(px, py, pz);
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const endFade = smoothstep(0.0, 0.12, vUv.x).mul(float(1.0).sub(smoothstep(0.88, 1.0, vUv.x)));

        // Silky high-contrast vertical northern-lights pillars
        const drift = u.uTime.mul(0.18).toVar();
        const rayFine = snoise01(vec3(vUv.x.mul(44.0).add(drift), vUv.y.mul(0.42), vSeed.mul(7.3)));
        const rayMed = snoise01(
          vec3(vUv.x.mul(15.0).sub(drift.mul(0.60)), vUv.y.mul(0.28), vSeed.mul(3.1).add(4.0))
        ).toVar();
        const rayBroad = snoise01(
          vec3(vUv.x.mul(5.5).add(drift.mul(0.28)), vUv.y.mul(0.18), vSeed.mul(1.9).add(9.2))
        ).toVar();

        const rawRays = clamp(rayFine.mul(0.46).add(rayMed.mul(0.38)).add(rayBroad.mul(0.26)), 0.0, 1.0);
        const rays0 = smoothstep(0.20, 0.88, rawRays);
        const rays = float(0.14).add(safePow(rays0, 1.40).mul(1.02));

        // Smooth bright neon-emerald lower edge feathering softly at bottom
        const bottomHem = smoothstep(0.0, 0.055, vUv.y);
        const bottomBright = exp(vUv.y.mul(-10.5)).mul(1.15);
        const rayHeight = max(0.05, mix(0.50, 1.0, u.uGrow).mul(float(0.74).add(rayMed.mul(0.26)))).toVar();
        const topFade = float(1.0).sub(smoothstep(rayHeight.mul(0.45), rayHeight, vUv.y));

        // Neon-mint lower edge -> lush emerald green lower 35% -> rich electric violet-magenta upper 65%
        const vShift = clamp(
          vUv.y.add(rayBroad.sub(0.5).mul(0.16)).add(u.uLayerTint.mul(0.15)),
          0.0,
          1.0
        ).toVar();
        const col0 = mix(u.uColorBottom, u.uColorMidGreen, smoothstep(0.01, 0.16, vShift));
        const upperCol = mix(u.uColorViolet, u.uColorMagenta, smoothstep(0.28, 0.80, rayMed)).toVar();
        const col1 = mix(col0, upperCol, smoothstep(0.20, 0.46, vShift));

        const sideViolet = smoothstep(0.20, 0.44, abs(vUv.x.sub(0.5))).mul(0.82);
        const col2 = mix(col1, upperCol, sideViolet.mul(smoothstep(0.05, 0.22, vUv.y)));

        const density = bottomHem
          .mul(topFade.mul(0.86).add(bottomBright.mul(0.78)))
          .mul(rays)
          .mul(endFade)
          .mul(u.uOpacity)
          .toVar();
        Discard(density.lessThanEqual(0.004));

        const col = capHDR(col2.mul(density).mul(u.uIntensity).mul(u.uGlobalGlow), 0.38);
        return vec4(col, clamp(density.mul(0.95), 0.0, 1.0));
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. GPU Instanced Starlight Droplets, Impact Sparkles & Drifting Motes      */
/* ========================================================================== */

export function createStarlightParticlesMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'AuroraStarlightParticles',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uShotTime: 0.0,
      uSizeScale: 1.0,
      uLingerFade: 1.0,
      uOpacity: 1.0,
      uIntensity: 1.18,
      uColorWhite: new Color('#f2fcff'),
      uColorCyan: new Color('#5ce4ff'),
      uColorGreen: new Color('#36f5b4'),
      uColorViolet: new Color('#d648ff')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vAlpha = varyingProperty('float', 'vAlpha');
      const vColorSeed = varyingProperty('float', 'vColorSeed');
      const vStyle = varyingProperty('float', 'vStyle');
      const vTwinkle = varyingProperty('float', 'vTwinkle');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4').toVar();
        const aExtra = attribute('aExtra', 'vec4').toVar();

        vUv.assign(uv());
        vColorSeed.assign(aParams.w);
        vStyle.assign(aExtra.w);
        vAlpha.assign(0.0);
        vTwinkle.assign(1.0);

        const age = u.uShotTime.sub(aParams.x).toVar();
        const life = max(aParams.y, 0.05).toVar();

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(
          age.greaterThanEqual(0.0).and(age.lessThanEqual(life)).and(u.uLingerFade.greaterThan(0.002)),
          () => {
            const uAge = clamp(age.div(life), 0.0, 1.0).toVar();
            const drag = max(aExtra.y, 0.05).toVar();
            const dampT = float(1.0).sub(exp(age.negate().mul(drag))).div(drag);

            const worldPos = aStart.add(aVel.mul(dampT)).toVar();
            worldPos.y.subAssign(float(0.5).mul(aExtra.x).mul(age).mul(age));

            If(aExtra.w.greaterThan(0.5).and(aExtra.w.lessThan(1.5)), () => {
              worldPos.x.addAssign(sin(age.mul(1.8).add(aExtra.z)).mul(0.22));
              worldPos.z.addAssign(cos(age.mul(1.4).add(aExtra.z.mul(1.3))).mul(0.22));
            });

            If(worldPos.y.greaterThanEqual(0.02), () => {
              const fadeIn = smoothstep(0.0, 0.07, uAge).toVar();
              const fadeOut = float(1.0).sub(smoothstep(0.45, 1.0, uAge)).toVar();
              vTwinkle.assign(
                float(0.58).add(
                  sin(age.mul(float(7.5).add(aParams.w.mul(6.0))).add(aExtra.z)).mul(0.42)
                )
              );
              vAlpha.assign(fadeIn.mul(fadeOut).mul(u.uLingerFade));

              const sz = aParams.z
                .mul(u.uSizeScale)
                .mul(mix(0.7, 1.12, fadeIn))
                .mul(float(0.55).add(fadeOut.mul(0.45)));

              // World-space camera billboard (centerWorld + (camRight*px + camUp*py)*sz)
              // is algebraically identical to view-space XY offset for rigid camera matrices.
              const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(worldPos, 1.0)));
              const viewPos = vec3(mvPos.xy.add(positionGeometry.xy.mul(sz)), mvPos.z);
              clipPos.assign(cameraProjectionMatrix.mul(vec4(viewPos, 1.0)));
            });
          }
        );

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vAlpha.lessThanEqual(0.004).or(u.uOpacity.lessThanEqual(0.002)));

        const p = vUv.mul(2.0).sub(1.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const shape = float(0.0).toVar();
        const col = vec3(0.0).toVar();

        If(vStyle.lessThan(0.5), () => {
          const core = exp(sq(r).mul(-14.0)).toVar();
          const halo = exp(sq(r).mul(-4.2)).mul(0.36);
          shape.assign(core.add(halo));
          col.assign(mix(u.uColorCyan, u.uColorWhite, clamp(core.mul(0.85).add(0.25), 0.0, 1.0)));
        }).Else(() => {
          const core = exp(sq(r).mul(-15.0)).toVar();
          const starH = exp(abs(p.y).mul(-10.0)).mul(exp(abs(p.x).mul(-2.8)));
          const starV = exp(abs(p.x).mul(-10.0)).mul(exp(abs(p.y).mul(-2.8)));
          const glint = starH.add(starV).mul(0.52);
          const halo = exp(sq(r).mul(-4.0)).mul(0.28);
          shape.assign(core.mul(1.1).add(glint.mul(vTwinkle)).add(halo));

          const tint = select(
            vColorSeed.lessThan(0.46),
            u.uColorWhite,
            select(
              vColorSeed.lessThan(0.80),
              mix(u.uColorCyan, u.uColorGreen, fract(vColorSeed.mul(5.0))),
              u.uColorViolet
            )
          );
          col.assign(mix(tint, u.uColorWhite, clamp(core.mul(0.65), 0.0, 1.0)));
        });

        const alpha = clamp(shape.mul(vAlpha).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThanEqual(0.004));

        const finalCol = capHDR(
          col.mul(shape).mul(vAlpha).mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow),
          0.42
        );
        return vec4(finalCol, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}
