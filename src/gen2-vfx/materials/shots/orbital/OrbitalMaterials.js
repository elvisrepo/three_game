import {
  AdditiveBlending,
  NormalBlending,
  DoubleSide,
  FrontSide,
  Color,
  Vector2,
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
  fract,
  instanceIndex,
  length,
  max,
  min,
  mix,
  mod,
  select,
  sign,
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
import {
  safeAtan2,
  safeNorm2,
  safeNorm3,
  safePow,
  safeSqrt,
  sq
} from '../../../shaders/tsl/safe.js';
import {
  fbm3,
  hash11,
  hash21,
  ridged,
  snoise3,
  voronoiEdge
} from '../../../shaders/tsl/noise.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

/* ========================================================================== */
/* Shared Voronoi Edge + Cell ID (F2 - F1, cellId) TSL helper                 */
/* ========================================================================== */
const voronoiEdgeCell = /*@__PURE__*/ Fn(([p_in]) => {
  const p = vec2(p_in);
  const n = floor(p);
  const f = fract(p);
  const d1 = float(8.0).toVar();
  const d2 = float(8.0).toVar();
  const cellId = float(0.0).toVar();

  Loop(
    { start: -1, end: 2, type: 'int', condition: '<', name: 'j' },
    { start: -1, end: 2, type: 'int', condition: '<', name: 'i' },
    ({ i, j }) => {
      const g = vec2(float(i), float(j));
      const ng = n.add(g);
      const o = hash21(dot(ng, vec2(17.13, 113.17)));
      const r = g.add(o).sub(f);
      const d = dot(r, r).toVar();
      If(d.lessThan(d1), () => {
        d2.assign(d1);
        d1.assign(d);
        cellId.assign(hash11(dot(ng, vec2(37.7, 59.3))));
      }).ElseIf(d.lessThan(d2), () => {
        d2.assign(d);
      });
    }
  );

  return vec2(safeSqrt(d2).sub(safeSqrt(d1)), cellId);
});

/* ========================================================================== */
/* 1. Red Targeting Laser Column (f01-f10)                                    */
/* FrontSide razor-thin white-hot needle core inside a tight crimson sheath   */
/* ========================================================================== */

export function createTargetLaserMaterial(isCore = true) {
  return createUniformNodeMaterial(
    {
      name: isCore ? 'OrbitalLaserCore' : 'OrbitalLaserGlow',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: isCore ? NormalBlending : AdditiveBlending,
      side: FrontSide
    },
    {
      uIntensity: 1.0,
      uOpacity: 0.0,
      uBottomY: 0.0,
      uCharge: 0.0,
      uIsCore: isCore ? 1.0 : 0.0,
      uColorCore: new Color('#fff0ea'),
      uColorRed: new Color('#ff0c04')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vWorldY = varyingProperty('float', 'vWorldY');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        const world = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
        vWorldY.assign(world.y);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(world.xyz), vec3(0.0, 0.0, 1.0)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vWorldY.lessThan(u.uBottomY)));

        const ndv = clamp(abs(dot(safeNorm3(vNormalW), safeNorm3(vViewDir))), 0.0, 1.0).toVar();
        const scan = sin(vWorldY.mul(5.2).add(u.uTime.mul(22.0)))
          .mul(0.08)
          .add(0.92);
        const shimmer = snoise3(
          vec3(vUv.x.mul(6.0), vWorldY.mul(1.4).add(u.uTime.mul(9.0)), 2.1)
        )
          .mul(0.06)
          .add(0.94);

        const col = vec3(0.0).toVar();
        const alpha = float(0.0).toVar();

        If(u.uIsCore.greaterThan(0.5), () => {
          const core = safePow(ndv, 1.2);
          const edge = smoothstep(0.05, 0.55, ndv);
          col.assign(
            mix(u.uColorRed.mul(1.35), u.uColorCore.mul(1.65), smoothstep(0.58, 0.94, core))
              .mul(u.uCharge.mul(0.16).add(1.0))
              .mul(scan)
              .mul(shimmer)
          );
          alpha.assign(edge.mul(u.uOpacity));
        }).Else(() => {
          const halo = safePow(ndv, 3.2).toVar();
          const footBoost = exp(vWorldY.mul(-2.4)).mul(0.35);
          col.assign(
            u.uColorRed
              .mul(u.uCharge.mul(0.28).add(1.15))
              .mul(halo)
              .mul(scan)
              .mul(shimmer)
              .add(u.uColorRed.mul(footBoost).mul(halo))
          );
          alpha.assign(halo.mul(0.55).mul(u.uOpacity));
        });

        const tipFeather = smoothstep(u.uBottomY, u.uBottomY.add(0.22), vWorldY);
        alpha.mulAssign(tipFeather);
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Floor Concentric Red Target Rings (f01-f14)                             */
/* ========================================================================== */

export function createFloorTargetRingsMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalFloorTargetRings',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uIntensity: 1.0,
      uOpacity: 0.0,
      uR1: 1.0,
      uR2: 2.0,
      uR3: 3.3,
      uA1: 0.0,
      uA2: 0.0,
      uA3: 0.0,
      uCharge: 0.0,
      uColorCore: new Color('#ffb8a2'),
      uColorRed: new Color('#ff0e04')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const evalTargetRing = Fn(([r, radius, alpha, widthScale, ang]) => {
        const out = vec3(0.0).toVar();
        If(alpha.greaterThan(0.002).and(radius.greaterThan(0.05)), () => {
          const dr = abs(r.sub(radius)).toVar();
          const ws = max(widthScale, 1e-4);
          const core = exp(sq(dr.div(ws.mul(0.020))).negate());
          const body = exp(sq(dr.div(ws.mul(0.072))).negate());
          const halo = exp(sq(dr.div(ws.mul(0.20))).negate());
          const techShimmer = sin(ang.mul(12.0).add(u.uTime.mul(3.5)))
            .mul(0.08)
            .add(0.92);
          const c = u.uColorRed
            .mul(body.mul(1.45).add(halo.mul(0.22)))
            .add(u.uColorCore.mul(core.mul(0.68)));
          out.assign(c.mul(alpha).mul(techShimmer));
        });
        return out;
      });

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const r = length(vLocalXZ).toVar();
        Discard(r.greaterThan(4.8));
        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();

        const pulse = sin(
          u.uTime.mul(u.uCharge.mul(7.0).add(6.5)).sub(r.mul(2.2))
        )
          .mul(u.uCharge.mul(0.08).add(0.06))
          .add(1.0);

        const col = vec3(0.0).toVar();
        col.addAssign(evalTargetRing(r, u.uR1, u.uA1, float(0.88), ang));
        col.addAssign(evalTargetRing(r, u.uR2, u.uA2, float(1.02), ang));
        col.addAssign(evalTargetRing(r, u.uR3, u.uA3, float(1.18), ang));

        const sub1 = exp(sq(abs(r.sub(u.uR1.add(u.uR2).mul(0.5))).div(0.015)).negate())
          .mul(u.uA2)
          .mul(0.16);
        const sub2 = exp(sq(abs(r.sub(u.uR2.add(u.uR3).mul(0.5))).div(0.016)).negate())
          .mul(u.uA3)
          .mul(0.18);
        col.addAssign(u.uColorRed.mul(sub1.add(sub2)));

        const maxR = max(u.uR1.mul(u.uA1), max(u.uR2.mul(u.uA2), u.uR3.mul(u.uA3)));
        const poolEdge = max(maxR.add(0.25), 1e-4);
        const pool = float(1.0)
          .sub(smoothstep(0.0, poolEdge, r))
          .mul(u.uCharge.mul(0.035).add(0.035))
          .mul(max(u.uA1, max(u.uA2, u.uA3)));
        col.addAssign(u.uColorRed.mul(pool));

        const centerHot = exp(sq(r.div(0.09)).negate()).mul(u.uA1);
        col.addAssign(
          u.uColorCore
            .mul(0.95)
            .add(u.uColorRed.mul(1.25))
            .mul(centerHot)
            .mul(u.uCharge.mul(0.25).add(0.8))
        );

        const lum = max(col.r, max(col.g, col.b)).toVar();
        Discard(lum.lessThan(0.004));

        return vec4(
          col.mul(pulse).mul(u.uIntensity).mul(u.uOpacity).mul(u.uGlobalGlow),
          clamp(lum, 0.0, 1.0)
        );
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Descending Holographic White Reticle Rings (f02-f10)                    */
/* ========================================================================== */

export function createReticleRingMaterial(seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalReticleRing',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uRadius: 0.76,
      uThickness: 1.0,
      uOpacity: 0.0,
      uSeed: seed,
      uSpin: 2.2,
      uIntensity: 1.0,
      uRetintLaser: new Vector3(0, 1, 1),
      uRetintBeamCore: new Vector3(0, 1, 1)
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const r = length(vLocalXZ).toVar();
        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();

        const spinA = ang.add(u.uTime.mul(u.uSpin)).add(u.uSeed.mul(6.2831)).toVar();
        const spinB = ang.sub(u.uTime.mul(u.uSpin.mul(1.25))).add(u.uSeed.mul(11.4)).toVar();

        const w1 = sin(spinA.mul(2.0)).mul(0.010).add(sin(spinB.mul(3.0)).mul(0.005)).toVar();
        const w2 = cos(spinA.mul(3.0).add(1.4)).mul(0.012);

        const dr1 = abs(r.sub(u.uRadius.add(w1)));
        const dr2 = abs(r.sub(u.uRadius.mul(0.945).add(w2)));
        const dr3 = abs(r.sub(u.uRadius.mul(1.040).sub(w1.mul(0.7))));

        const th = max(u.uThickness, 1e-4).toVar();
        const strand1 = exp(sq(dr1.div(th.mul(0.024))).negate());
        const strand2 = exp(sq(dr2.div(th.mul(0.018))).negate()).mul(
          sin(spinB.mul(2.0).add(0.8)).mul(0.35).add(0.65)
        );
        const strand3 = exp(sq(dr3.div(th.mul(0.017))).negate()).mul(
          cos(spinA.mul(2.0).sub(0.5)).mul(0.45).add(0.55)
        );
        const halo = exp(sq(abs(r.sub(u.uRadius)).div(th.mul(0.064))).negate()).mul(0.16);

        const sweep = sin(spinA.mul(2.0)).mul(0.12).add(0.88);
        const energy = strand1
          .mul(0.92)
          .add(strand2.mul(0.46))
          .add(strand3.mul(0.36))
          .mul(sweep)
          .add(halo)
          .toVar();
        Discard(energy.lessThan(0.01));

        const coreCol = retint(vec3(1.18, 1.22, 1.32), u.uRetintBeamCore);
        const rimCol = retint(vec3(0.75, 0.44, 0.48), u.uRetintLaser);
        const col = mix(rimCol, coreCol, smoothstep(0.16, 0.68, energy));

        const alpha = clamp(energy.mul(u.uOpacity), 0.0, 1.0);
        return vec4(col.mul(u.uOpacity).mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Sky Flash with Starburst & Thin Horizontal Anamorphic Streak (f08-f12)  */
/* ========================================================================== */

const spikeRay = /*@__PURE__*/ Fn(([ang, r, targetAng, len, width]) => {
  const diff = ang.sub(targetAng);
  const da = abs(safeAtan2(sin(diff), cos(diff)));
  const t = clamp(r.div(max(len, 0.01)), 0.0, 1.0).toVar();
  const halfW = width.mul(safePow(max(float(1.0).sub(t), 1e-5), 1.65)).add(0.0018).toVar();
  const angMask = float(1.0).sub(smoothstep(halfW.mul(0.06), halfW, da));
  const lenMask = float(1.0).sub(smoothstep(0.10, 1.0, t));
  return angMask.mul(exp(t.mul(-2.8))).mul(lenMask);
});

export function createSkyFlashMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalSkyFlash',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uSize: new Vector2(18.0, 4.4),
      uStarIntensity: 0.0,
      uStreakIntensity: 0.0,
      uRaySharpness: 0.0,
      uColorCore: new Color('#fff4ef'),
      uColorRed: new Color('#ff0e04')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        const mvCenter = cameraViewMatrix
          .mul(modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)))
          .toVar();
        mvCenter.xy.addAssign(positionGeometry.xy.mul(u.uSize));
        return cameraProjectionMatrix.mul(mvCenter);
      })();

      const outputNode = Fn(() => {
        Discard(
          u.uStarIntensity.lessThanEqual(0.002).and(u.uStreakIntensity.lessThanEqual(0.002))
        );

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const pr = vec2(p.x.mul(4.09), p.y).toVar();
        const r = length(pr).toVar();
        const ang = safeAtan2(pr.y, pr.x).toVar();

        const col = vec3(0.0).toVar();

        /* ---- 1. Long Razor-Thin Horizontal Red-White Anamorphic Streak ---- */
        If(u.uStreakIntensity.greaterThan(0.002), () => {
          const yNeedle = exp(sq(p.y.div(0.0052)).negate());
          const yRed = exp(sq(p.y.div(0.017)).negate());
          const yHalo = exp(sq(p.y.div(0.044)).negate());
          const ax = abs(p.x).toVar();
          const xCore = exp(ax.mul(-3.8));
          const xWing = exp(ax.mul(-1.15)).mul(float(1.0).sub(smoothstep(0.86, 1.0, ax)));

          const streak = u.uColorCore
            .mul(yNeedle.mul(1.55).mul(xCore).add(yNeedle.mul(0.22).mul(xWing)))
            .add(u.uColorRed.mul(yRed.mul(1.45).mul(xWing).add(yHalo.mul(0.18).mul(xWing))));
          col.addAssign(streak.mul(u.uStreakIntensity));
        });

        /* ---- 2. Compact Blazing Red-White Star + Crisp Downward Spikes ---- */
        If(u.uStarIntensity.greaterThan(0.002), () => {
          const coreHot = exp(r.mul(-11.5)).mul(1.75);
          const coreMid = exp(r.mul(-4.6)).mul(1.25);
          const haloTight = exp(r.mul(-2.1)).mul(0.22);

          const wBase = mix(0.068, 0.026, u.uRaySharpness).toVar();
          const rays = float(0.0).toVar();
          rays.addAssign(spikeRay(ang, r, float(-0.34), float(1.08), wBase.mul(0.90)).mul(0.95));
          rays.addAssign(spikeRay(ang, r, float(-0.64), float(1.18), wBase.mul(1.12)).mul(1.25));
          rays.addAssign(spikeRay(ang, r, float(-0.98), float(1.02), wBase.mul(1.05)).mul(0.95));
          rays.addAssign(spikeRay(ang, r, float(-1.30), float(0.86), wBase.mul(0.95)).mul(0.72));
          rays.addAssign(spikeRay(ang, r, float(-1.84), float(0.86), wBase.mul(0.95)).mul(0.72));
          rays.addAssign(spikeRay(ang, r, float(-2.16), float(1.02), wBase.mul(1.05)).mul(0.95));
          rays.addAssign(spikeRay(ang, r, float(-2.50), float(1.18), wBase.mul(1.12)).mul(1.25));
          rays.addAssign(spikeRay(ang, r, float(-2.80), float(1.08), wBase.mul(0.90)).mul(0.95));
          rays.addAssign(spikeRay(ang, r, float(0.46), float(0.45), wBase.mul(0.85)).mul(0.40));
          rays.addAssign(spikeRay(ang, r, float(2.68), float(0.45), wBase.mul(0.85)).mul(0.40));

          const star = u.uColorCore
            .mul(coreHot.add(rays.mul(0.48)))
            .add(u.uColorRed.mul(coreMid.add(haloTight).add(rays.mul(1.45))));
          col.addAssign(star.mul(u.uStarIntensity));
        });

        const lum = max(col.r, max(col.g, col.b)).toVar();
        Discard(lum.lessThan(0.004));

        return vec4(col.mul(u.uGlobalGlow), clamp(lum, 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Defined Electric-Blue Orbital Beam Core & Plasma Sheath (f11-f20)       */
/* ========================================================================== */

export function createOrbitalBeamMaterial(isCore = true) {
  return createUniformNodeMaterial(
    {
      name: isCore ? 'OrbitalBeamCore' : 'OrbitalBeamSheath',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: isCore ? NormalBlending : AdditiveBlending,
      side: FrontSide
    },
    {
      uIntensity: 1.0,
      uOpacity: 0.0,
      uSlamBottom: 0.0,
      uTopFlare: isCore ? 0.04 : 0.16,
      uTurbulence: isCore ? 0.02 : 0.08,
      uIsCore: isCore ? 1.0 : 0.0,
      uColorCore: new Color('#eaf9ff'),
      uColorCyan: new Color('#14a4ff'),
      uColorDeep: new Color('#0538d8')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vLocalY = varyingProperty('float', 'vLocalY');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        vLocalY.assign(positionGeometry.y);

        const heightFrac = clamp(positionGeometry.y.div(6.5), 0.0, 1.4);
        const flare = float(1.0).add(u.uTopFlare.mul(safePow(heightFrac, 1.3)));
        const ripple = snoise3(
          vec3(
            positionGeometry.x.mul(2.0),
            positionGeometry.y.mul(0.85).add(u.uTime.mul(11.0)),
            positionGeometry.z.mul(2.0)
          )
        ).mul(u.uTurbulence);

        const scaleXZ = max(0.2, flare.add(ripple));
        const pos = vec3(
          positionGeometry.x.mul(scaleXZ),
          positionGeometry.y,
          positionGeometry.z.mul(scaleXZ)
        );

        const world = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(world.xyz), vec3(0.0, 0.0, 1.0)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vLocalY.lessThan(u.uSlamBottom)));

        const ndv = clamp(abs(dot(safeNorm3(vNormalW), safeNorm3(vViewDir))), 0.0, 1.0).toVar();

        const flowY = vLocalY.mul(0.75).add(u.uTime.mul(11.5));
        const ang = vUv.x.mul(6.283185);
        const np = vec3(cos(ang).mul(1.5), flowY, sin(ang).mul(1.5)).toVar();
        const streakNoise = fbm3(np).mul(0.5).add(0.5).toVar();
        const veins = smoothstep(
          0.72,
          0.95,
          ridged(np.mul(1.45).add(vec3(0.0, u.uTime.mul(4.5), 0.0)), 4)
        ).toVar();
        const shockNodes = safePow(
          sin(vLocalY.mul(2.9).add(u.uTime.mul(14.0))).mul(0.5).add(0.5),
          3.0
        ).toVar();

        const col = vec3(0.0).toVar();
        const alpha = float(0.0).toVar();

        If(u.uIsCore.greaterThan(0.5), () => {
          const edgeMask = smoothstep(0.06, 0.48, ndv);
          const whiteBand = smoothstep(0.36, 0.78, ndv);
          const rimCol = mix(
            u.uColorDeep.mul(1.05),
            u.uColorCyan.mul(1.18),
            streakNoise.mul(0.60).add(0.40)
          );
          const hotCol = u.uColorCore.mul(
            float(1.36).add(shockNodes.mul(0.12)).add(exp(vLocalY.mul(-2.6)).mul(0.18))
          );
          col.assign(mix(rimCol, hotCol, whiteBand));
          alpha.assign(edgeMask.mul(u.uOpacity));
        }).Else(() => {
          const outerFade = smoothstep(0.02, 0.40, ndv);
          const centerSuppress = float(1.0).sub(smoothstep(0.46, 0.90, ndv).mul(0.80));
          const limb = outerFade.mul(centerSuppress).toVar();
          const rimHighlight = safePow(float(1.0).sub(ndv), 1.45)
            .mul(smoothstep(0.02, 0.30, ndv))
            .toVar();

          col.assign(
            mix(
              u.uColorDeep.mul(1.05),
              u.uColorCyan.mul(0.72),
              streakNoise.mul(0.45).add(shockNodes.mul(0.18))
            )
              .mul(limb)
              .add(u.uColorCyan.mul(veins).mul(limb.mul(0.85).add(rimHighlight.mul(0.62))))
              .add(u.uColorDeep.mul(rimHighlight).mul(0.82))
          );
          alpha.assign(clamp(limb.mul(0.64).add(veins.mul(0.32)).mul(u.uOpacity), 0.0, 1.0));
        });

        const tipFade = smoothstep(u.uSlamBottom, u.uSlamBottom.add(0.30), vLocalY);
        alpha.mulAssign(tipFade);
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5b. 3D Helical Jagged Lightning Filaments Wrapped Around Beam (f11-f22)    */
/* ========================================================================== */

export function createLightningFilamentMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalLightningFilament',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uRadius: 0.78,
      uTopSpread: 0.42,
      uWidth: 0.068,
      uJitter: 0.36,
      uHeight: 9.0,
      uMinY: 0.0,
      uActiveCount: 4.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorCore: new Color('#e8faff'),
      uColorCyan: new Color('#14aaff')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vBoltIdx = varyingProperty('float', 'vBoltIdx');
      const vHeightY = varyingProperty('float', 'vHeightY');

      const boltSpine = Fn(([hNorm, boltIdx, phase, stepT]) => {
        const y = hNorm.mul(u.uHeight);
        const twist = phase
          .add(hNorm.mul(boltIdx.mul(0.75).add(3.4)))
          .sub(u.uTime.mul(mod(boltIdx, 2.0).mul(0.65).add(1.8)));
        const envR = mix(0.55, 1.0, smoothstep(0.0, 0.22, hNorm)).add(
          u.uTopSpread.mul(safePow(hNorm, 1.15))
        );
        const r = u.uRadius.mul(envR).toVar();

        const s1 = snoise3(vec3(hNorm.mul(6.5).add(boltIdx.mul(7.3)), stepT.mul(1.9), phase));
        const s2 = snoise3(
          vec3(hNorm.mul(16.0).add(boltIdx.mul(3.1)), stepT.mul(3.7).add(11.0), phase.add(4.2))
        ).toVar();
        const s3 = snoise3(
          vec3(hNorm.mul(34.0).add(boltIdx.mul(9.7)), stepT.mul(5.3).add(23.0), phase.add(9.1))
        );
        const kink = sign(s2).mul(safePow(abs(s2), 0.72));
        const jagR = s1.mul(0.48).add(kink.mul(0.34)).add(s3.mul(0.18)).mul(u.uJitter);
        const jagT = snoise3(
          vec3(hNorm.mul(10.5).add(19.0), stepT.mul(2.5), boltIdx.mul(5.1))
        )
          .mul(u.uJitter)
          .mul(0.75);

        const ang = twist.add(jagT.div(max(r, 0.25))).toVar();
        const rad = max(0.14, r.add(jagR)).toVar();
        return vec3(cos(ang).mul(rad), y, sin(ang).mul(rad));
      });

      const vertexNode = Fn(() => {
        const aBoltIndex = attribute('aBoltIndex', 'float').toVar();
        const aPhase = attribute('aPhase', 'float').toVar();
        const across = positionGeometry.x;
        const hNorm = positionGeometry.y;
        vUv.assign(vec2(across, hNorm));
        vBoltIdx.assign(aBoltIndex);

        const stepT = floor(u.uTime.mul(20.0)).mul(0.37).add(aBoltIndex.mul(13.7)).toVar();
        const p0 = boltSpine(hNorm, aBoltIndex, aPhase, stepT).toVar();
        const p1 = boltSpine(min(1.0, hNorm.add(0.012)), aBoltIndex, aPhase, stepT);
        vHeightY.assign(p0.y);

        const tangent = safeNorm3(p1.sub(p0).add(vec3(0.0, 1e-4, 0.0)));
        const worldP = modelWorldMatrix.mul(vec4(p0, 1.0)).toVar();
        const viewDir = safeNorm3(cameraPosition.sub(worldP.xyz), vec3(0.0, 0.0, 1.0));
        const side = safeNorm3(
          cross(tangent, viewDir).add(vec3(1e-4, 0.0, 0.0)),
          vec3(1.0, 0.0, 0.0)
        );

        const wMod = mix(0.75, 1.12, sin(hNorm.mul(3.14159)));
        const finalWorld = worldP.xyz.add(side.mul(across.mul(u.uWidth).mul(wMod)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(finalWorld, 1.0)));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vBoltIdx.greaterThanEqual(u.uActiveCount)));

        const d = abs(vUv.x).toVar();
        const core = exp(sq(d.div(0.20)).negate()).toVar();
        const halo = exp(sq(d.div(0.62)).negate()).toVar();

        const yFade = smoothstep(u.uMinY, u.uMinY.add(0.75), vHeightY)
          .mul(smoothstep(0.0, 0.03, vUv.y))
          .toVar();
        const col = u.uColorCyan.mul(halo.mul(1.12)).add(u.uColorCore.mul(core.mul(1.25)));

        const alpha = clamp(core.add(halo.mul(0.58)).mul(yFade).mul(u.uOpacity), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(yFade).mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5c. Blue Shock-Diamond / Mach Rings Around the Beam (f11-f20)              */
/* ========================================================================== */

export function createShockRingMaterial(seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalShockRing',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uRadius: 1.2,
      uThickness: 1.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uSeed: seed,
      uColorCore: new Color('#dff8ff'),
      uColorCyan: new Color('#14aeff')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const r = length(vLocalXZ).toVar();
        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();
        const ca = cos(ang).toVar();
        const sa = sin(ang).toVar();

        const th = max(u.uThickness, 1e-4).toVar();
        const wob = snoise3(vec3(ca.mul(2.2), sa.mul(2.2), u.uTime.mul(4.5).add(u.uSeed.mul(9.0))))
          .mul(0.020)
          .mul(th);
        const dr = abs(r.sub(u.uRadius.add(wob))).toVar();

        const core = exp(sq(dr.div(th.mul(0.036))).negate()).toVar();
        const body = exp(sq(dr.div(th.mul(0.105))).negate()).toVar();
        const halo = exp(sq(dr.div(th.mul(0.22))).negate()).toVar();

        const crackle = snoise3(vec3(ca.mul(5.0), sa.mul(5.0), u.uTime.mul(7.0).add(u.uSeed)))
          .mul(0.12)
          .add(0.88);
        const col = u.uColorCyan
          .mul(body.mul(1.32).add(halo.mul(0.30)))
          .add(u.uColorCore.mul(core.mul(0.92)))
          .mul(crackle);

        const alpha = clamp(
          core.add(body.mul(0.82)).add(halo.mul(0.24)).mul(u.uOpacity),
          0.0,
          1.0
        ).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 5d. Beam Impact Foot Spiky Splash Crown (f11-f16)                          */
/* ========================================================================== */

export function createFootCrownMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalFootCrown',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uSize: new Vector2(3.2, 1.4),
      uOpacity: 0.0,
      uIntensity: 1.0,
      uWarmMix: 0.0,
      uColorCore: new Color('#dff8ff'),
      uColorCyan: new Color('#14aeff'),
      uColorWarm: new Color('#ff6218')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        const mvOrigin = cameraViewMatrix
          .mul(modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)))
          .toVar();
        mvOrigin.x.addAssign(positionGeometry.x.mul(u.uSize.x));
        mvOrigin.y.addAssign(positionGeometry.y.add(0.5).mul(u.uSize.y));
        return cameraProjectionMatrix.mul(mvOrigin);
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const p = vec2(vUv.x.sub(0.5).mul(2.0), vUv.y.mul(1.15).sub(0.08)).toVar();
        Discard(p.y.lessThan(-0.08));

        const r = length(p).toVar();
        Discard(r.greaterThan(1.05));
        const ang = safeAtan2(p.y, p.x).toVar();

        const nSpikes1 = snoise3(vec3(ang.mul(13.5), u.uTime.mul(4.5), 1.7))
          .mul(0.5)
          .add(0.5)
          .toVar();
        const nSpikes2 = snoise3(vec3(ang.mul(26.0), u.uTime.mul(-7.0), 4.3))
          .mul(0.5)
          .add(0.5)
          .toVar();
        const spikeLen = float(0.32)
          .add(safePow(nSpikes1, 1.45).mul(0.62))
          .add(nSpikes2.mul(0.16))
          .toVar();

        const sideFan = smoothstep(0.04, 0.20, abs(p.x))
          .mul(smoothstep(-0.04, 0.05, p.y))
          .toVar();
        const blade = float(1.0)
          .sub(smoothstep(spikeLen.mul(0.12), spikeLen, r))
          .mul(smoothstep(0.42, 0.86, nSpikes1.mul(0.72).add(nSpikes2.mul(0.38))))
          .toVar();

        const coreBall = exp(
          sq(length(vec2(p.x.mul(1.6), p.y.sub(0.08).mul(2.8))).div(0.18)).negate()
        ).toVar();

        const tint = mix(u.uColorCyan, u.uColorWarm, u.uWarmMix);
        const col = tint
          .mul(blade.mul(sideFan).mul(1.45).add(coreBall.mul(0.42)))
          .add(
            u.uColorCore.mul(
              blade
                .mul(sideFan)
                .mul(0.92)
                .mul(smoothstep(0.52, 0.88, nSpikes1))
                .add(coreBall.mul(0.55))
            )
          );

        const alpha = clamp(
          blade.mul(sideFan).add(coreBall.mul(0.65)).mul(u.uOpacity),
          0.0,
          1.0
        ).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col.mul(u.uIntensity).mul(u.uOpacity).mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 6. Crisp Flat Electric-Blue Disc Shockwave with Caustic Vein Web (f12-f23) */
/* ========================================================================== */

export function createDiscShockwaveMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalDiscShockwave',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uMeshScale: 1.0,
      uOuterR: 0.5,
      uInnerR: 0.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorCore: new Color('#e4f9ff'),
      uColorCyan: new Color('#18b6ff'),
      uColorDeep: new Color('#0540d8'),
      uRetintDeep: new Vector3(0, 1, 1)
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz.mul(u.uMeshScale));

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(u.uOuterR.lessThanEqual(0.1)));

        const r = length(vLocalXZ).toVar();
        Discard(r.greaterThan(u.uOuterR.add(2.2)));
        Discard(
          u.uInnerR
            .greaterThan(0.20)
            .and(r.lessThan(u.uInnerR.sub(0.20)))
            .and(r.lessThan(u.uOuterR.sub(0.90)))
        );

        const dir = select(r.greaterThan(1e-4), vLocalXZ.div(max(r, 1e-4)), vec2(1.0, 0.0)).toVar();
        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();

        const outerEdge = float(1.0).sub(
          smoothstep(u.uOuterR.sub(0.10), u.uOuterR.add(0.12), r)
        );
        const innerFadeWidth = max(0.55, u.uOuterR.sub(u.uInnerR).mul(0.22));
        const innerEdge = select(
          u.uInnerR.greaterThan(0.05),
          smoothstep(u.uInnerR.sub(0.18), u.uInnerR.add(innerFadeWidth), r),
          float(1.0)
        );
        const discMask = outerEdge.mul(innerEdge).toVar();

        const webPrimary = float(0.0).toVar();
        const webCore = float(0.0).toVar();
        const webSec = float(0.0).toVar();
        const radialSpoke = float(0.0).toVar();

        If(discMask.greaterThan(0.001), () => {
          const rStretch = safePow(max(r, 0.08), 0.78).mul(0.56);
          const radialCoord = dir.mul(rStretch).sub(dir.mul(u.uTime.mul(0.28)));
          const warp = vec2(
            fbm3(vec3(vLocalXZ.mul(0.34), u.uTime.mul(0.35).add(1.3))),
            fbm3(vec3(vLocalXZ.mul(0.34), u.uTime.mul(0.35).add(7.9)))
          )
            .mul(0.42)
            .toVar();

          const e1 = voronoiEdge(radialCoord.mul(1.82).add(warp)).toVar();
          const e2 = voronoiEdge(
            vLocalXZ
              .mul(0.70)
              .sub(dir.mul(u.uTime.mul(0.32)))
              .sub(warp.mul(0.65))
              .add(vec2(4.7, 9.2))
          ).toVar();

          webPrimary.assign(safePow(float(1.0).sub(smoothstep(0.0, 0.20, e1)), 2.35));
          webCore.assign(float(1.0).sub(smoothstep(0.005, 0.055, e1)));
          webSec.assign(safePow(float(1.0).sub(smoothstep(0.0, 0.13, e2)), 2.6).mul(0.48));

          const spokeNoise = snoise3(
            vec3(cos(ang).mul(5.2), sin(ang).mul(5.2), r.mul(0.18).sub(u.uTime.mul(1.6)))
          );
          radialSpoke.assign(safePow(max(0.0, float(1.0).sub(abs(spokeNoise))), 4.2).mul(0.55));
        });

        const drRim = abs(r.sub(u.uOuterR)).toVar();
        const rimCore = exp(sq(drRim.div(0.075)).negate());
        const rimGlow = exp(sq(drRim.div(0.28)).negate()).toVar();

        const beyondMask = smoothstep(u.uOuterR.sub(0.08), u.uOuterR.add(0.12), r)
          .mul(float(1.0).sub(smoothstep(u.uOuterR, u.uOuterR.add(2.05), r)))
          .toVar();
        const bleed = float(0.0).toVar();
        If(beyondMask.greaterThan(0.001), () => {
          const outerRays = safePow(
            snoise3(vec3(cos(ang).mul(9.5), sin(ang).mul(9.5), u.uTime.mul(1.2)))
              .mul(0.5)
              .add(0.5),
            2.4
          );
          bleed.assign(
            beyondMask
              .mul(outerRays.mul(0.82).add(0.18))
              .mul(float(1.0).sub(smoothstep(4.5, 13.5, u.uOuterR)))
          );
        });

        const veinEnergy = clamp(
          webPrimary.mul(0.95).add(webSec).add(radialSpoke.mul(0.55)),
          0.0,
          1.35
        )
          .mul(discMask)
          .toVar();
        const whiteCrest = clamp(
          webCore.mul(0.72).mul(discMask).add(rimCore.mul(0.95)),
          0.0,
          1.15
        );

        const deepFill = mix(
          retint(vec3(0.014, 0.10, 0.36), u.uRetintDeep),
          u.uColorDeep.mul(0.62),
          radialSpoke.mul(0.45).add(0.35)
        );
        const arenaClamp = float(1.0).sub(smoothstep(13.6, 15.1, r)).toVar();
        const col = deepFill
          .mul(discMask)
          .add(u.uColorDeep.mul(bleed.mul(0.68)))
          .add(u.uColorCyan.mul(veinEnergy.mul(0.88).add(rimGlow.mul(0.82)).add(bleed.mul(0.38))))
          .add(u.uColorCore.mul(whiteCrest.mul(0.72)))
          .mul(arenaClamp)
          .mul(u.uIntensity)
          .mul(u.uGlobalGlow);

        const alpha = clamp(
          discMask
            .mul(0.64)
            .add(veinEnergy.mul(0.34))
            .add(rimGlow.mul(0.72))
            .add(bleed.mul(0.62))
            .mul(arenaClamp)
            .mul(u.uOpacity),
          0.0,
          0.96
        ).toVar();
        Discard(alpha.lessThan(0.004));

        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7a. Molten Orange Crater Floor Bed — Deep Charred Shattered Obsidian Bowl  */
/* ========================================================================== */

export function createCraterBedMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalCraterBed',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uGrowth: 0.0,
      uHeat: 1.0,
      uFade: 0.0,
      uColorHot: new Color('#ffec9c'),
      uColorOrange: new Color('#ff5406'),
      uColorRed: new Color('#b81602'),
      uColorChar: new Color('#0a0809')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uFade.lessThanEqual(0.002).or(u.uGrowth.lessThanEqual(0.005)));

        const r = length(vLocalXZ).toVar();
        const maxR = u.uGrowth.mul(3.55).toVar();
        Discard(r.greaterThan(maxR.add(0.55)));

        const ragged = fbm3(vec3(vLocalXZ.mul(0.90), 3.7)).mul(0.44).toVar();
        const craterMask = float(1.0)
          .sub(smoothstep(maxR.mul(0.52), maxR.add(0.25), r.add(ragged)))
          .toVar();
        Discard(craterMask.lessThan(0.005));

        const warp = vec2(
          fbm3(vec3(vLocalXZ.mul(1.10), 1.9)),
          fbm3(vec3(vLocalXZ.mul(1.10), 8.4))
        ).mul(0.34);
        const cell = voronoiEdgeCell(vLocalXZ.mul(1.12).add(warp)).toVar();

        const seamHi = maxR.mul(0.96);
        const seamRadial = select(
          seamHi.greaterThan(0.30),
          float(1.0).sub(smoothstep(0.30, max(seamHi, 0.301), r)),
          step(r, 0.30)
        );
        const seam = float(1.0)
          .sub(smoothstep(0.014, 0.11, cell.x))
          .mul(seamRadial)
          .toVar();

        const grain = fbm3(vec3(vLocalXZ.mul(4.8), cell.y.mul(17.0)))
          .mul(0.5)
          .add(0.5);
        const rimCatch = float(1.0)
          .sub(smoothstep(0.025, 0.16, cell.x))
          .mul(float(1.0).sub(smoothstep(0.35, 3.0, r)));
        const plateCol = u.uColorChar
          .mul(grain.mul(0.62).add(0.28))
          .add(u.uColorRed.mul(rimCatch).mul(0.32).mul(u.uHeat));

        const pulse = sin(u.uTime.mul(4.2).sub(r.mul(3.0)).add(cell.y.mul(9.0)))
          .mul(0.08)
          .add(0.92);
        const centerPool = float(1.0)
          .sub(smoothstep(0.08, 0.82, r.add(ragged.mul(0.22))))
          .toVar();
        const lavaTemp = clamp(
          seam.mul(0.85).add(centerPool.mul(0.95)).mul(u.uHeat).mul(pulse),
          0.0,
          1.15
        ).toVar();
        const lavaCol0 = mix(
          u.uColorRed.mul(1.10),
          u.uColorOrange.mul(1.48),
          smoothstep(0.14, 0.68, lavaTemp)
        );
        const lavaCol = mix(lavaCol0, u.uColorHot.mul(1.70), smoothstep(0.72, 1.14, lavaTemp));

        const finalCol = mix(
          plateCol,
          lavaCol.mul(u.uGlobalGlow),
          clamp(seam.mul(0.90).add(centerPool.mul(0.90)), 0.0, 1.0)
        );
        return vec4(finalCol, craterMask.mul(0.97).mul(u.uFade));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7b. Glowing Molten Orange Cracks Between Broken Stone Plates               */
/* ========================================================================== */

const evalCrackArm = /*@__PURE__*/ Fn(([p_in, a0, maxLen, seed]) => {
  const p = vec2(p_in);
  const c = cos(a0);
  const s = sin(a0);
  const q = vec2(p.x.mul(c).add(p.y.mul(s)), p.x.negate().mul(s).add(p.y.mul(c))).toVar();
  const out = float(0.0).toVar();

  If(
    q.x.greaterThanEqual(0.0).and(q.x.lessThanEqual(maxLen)).and(abs(q.y).lessThanEqual(0.65)),
    () => {
      const t = q.x.div(max(maxLen, 0.01)).toVar();
      const k1 = snoise3(vec3(q.x.mul(1.25), seed.mul(7.3), 1.2)).mul(0.16);
      const k2 = snoise3(vec3(q.x.mul(3.60), seed.mul(13.7), 4.8)).mul(0.08);
      const offset = k1.add(k2).mul(smoothstep(0.0, 0.22, t));
      const d = abs(q.y.sub(offset));
      const width = mix(0.125, 0.028, safePow(t, 0.66));
      const body = exp(sq(d.div(width)).negate());
      const tip = float(1.0).sub(smoothstep(0.78, 1.0, t));
      out.assign(body.mul(tip));
    }
  );

  return out;
});

export function createMoltenCoreMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalMoltenCore',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uGrowth: 1.0,
      uHeat: 1.0,
      uOpacity: 0.0,
      uColorHot: new Color('#ffea98'),
      uColorOrange: new Color('#ff5406'),
      uColorRed: new Color('#bf1802')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(
          u.uOpacity
            .lessThanEqual(0.002)
            .or(u.uHeat.lessThanEqual(0.01))
            .or(u.uGrowth.lessThanEqual(0.005))
        );

        const r = length(vLocalXZ).toVar();
        const maxR = u.uGrowth.mul(4.35).toVar();
        Discard(r.greaterThan(maxR.add(0.35)));

        const arm = float(0.0).toVar();
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(0.18), maxR.mul(0.96), float(1.1))));
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(0.94), maxR.mul(0.88), float(2.3))));
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(1.62), maxR.mul(0.86), float(3.7))));
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(2.28), maxR.mul(0.94), float(4.9))));
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(2.96), maxR.mul(0.96), float(6.1))));
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(-2.48), maxR.mul(0.90), float(7.4))));
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(-1.72), maxR.mul(0.84), float(8.6))));
        arm.assign(max(arm, evalCrackArm(vLocalXZ, float(-0.82), maxR.mul(0.92), float(9.8))));

        const web = float(0.0).toVar();
        If(r.lessThan(u.uGrowth.mul(3.18)), () => {
          const warp = vec2(
            fbm3(vec3(vLocalXZ.mul(1.1), 2.1)),
            fbm3(vec3(vLocalXZ.mul(1.1), 8.7))
          ).mul(0.28);
          const vEdge = voronoiEdge(vLocalXZ.mul(1.15).add(warp));
          const webHi = u.uGrowth.mul(3.15);
          const webRadial = select(
            webHi.greaterThan(0.35),
            float(1.0).sub(smoothstep(0.35, max(webHi, 0.351), r)),
            step(r, 0.35)
          );
          web.assign(float(1.0).sub(smoothstep(0.010, 0.088, vEdge)).mul(webRadial).mul(0.78));
        });

        const crack = clamp(max(arm, web), 0.0, 1.0).toVar();
        const crackHot = safePow(crack, 2.5);

        const starCore = exp(sq(r.div(0.36)).negate());
        const starMid = exp(sq(r.div(0.88)).negate());
        const starRays = float(0.0).toVar();
        If(r.lessThan(3.2), () => {
          const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x);
          starRays.assign(
            safePow(
              snoise3(vec3(cos(ang).mul(4.5), sin(ang).mul(4.5), u.uTime.mul(0.7).add(2.3)))
                .mul(0.45)
                .add(0.55),
              2.5
            ).mul(exp(r.mul(-1.55)))
          );
        });

        const pulse = sin(u.uTime.mul(5.0).sub(r.mul(2.8)))
          .mul(0.07)
          .add(0.93);
        const centerHeatBoost = float(1.0).sub(smoothstep(0.2, 2.6, r));
        const col = u.uColorRed
          .mul(crack.mul(1.30))
          .add(u.uColorOrange.mul(crack.mul(1.85).add(starMid.mul(1.08)).add(starRays.mul(0.85))))
          .add(
            u.uColorHot.mul(
              crackHot
                .mul(centerHeatBoost.mul(0.85).add(0.95))
                .add(starCore.mul(1.85))
                .add(starRays.mul(0.58))
            )
          )
          .mul(u.uHeat)
          .mul(pulse)
          .mul(u.uOpacity)
          .toVar();

        const lum = max(col.r, max(col.g, col.b)).toVar();
        Discard(lum.lessThan(0.004));

        return vec4(col.mul(u.uGlobalGlow), clamp(lum, 0.0, 1.0));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7c. 3D Dark Broken Stone Crater Plates (InstancedMesh)                     */
/* ========================================================================== */

export function createCraterSlabMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalCraterSlab',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uHeat: 1.0,
      uOpacity: 0.0,
      uCenter: new Vector3(0, 0, 0),
      uColorChar: new Color('#0c0a0d'),
      uColorOrange: new Color('#ff5206'),
      uColorHot: new Color('#ffd068')
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vLocalPos = varyingProperty('vec3', 'vLocalPos');

      // Custom vertexNode so vLocalPos is pre-instance geometry position and
      // normals match GLSL `mat3(modelMatrix) * mat3(instanceMatrix) * normal` 1:1.
      const vertexNode = Fn((_, builder) => {
        const obj = builder.object;
        const isInstanced = Boolean(
          obj &&
            obj.isInstancedMesh &&
            obj.instanceMatrix &&
            obj.instanceMatrix.isInstancedBufferAttribute
        );

        vLocalPos.assign(positionGeometry);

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
        vNormalW.assign(safeNorm3(wn));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW).toVar();
        const toCenter = u.uCenter.add(vec3(0.0, 0.08, 0.0)).sub(vWorldPos).toVar();
        const dist = length(toCenter).toVar();
        const Lcore = toCenter.div(max(dist, 0.05));
        const Lsky = safeNorm3(vec3(-0.35, 0.85, 0.42));

        const grain1 = fbm3(vLocalPos.mul(4.2).add(vWorldPos.mul(2.6)))
          .mul(0.5)
          .add(0.5);
        const grain2 = snoise3(vWorldPos.mul(8.5).add(vLocalPos.mul(3.0)))
          .mul(0.5)
          .add(0.5);
        const rockRelief = safePow(
          clamp(grain1.mul(0.70).add(grain2.mul(0.30)), 0.0, 1.0),
          1.35
        ).toVar();
        const charDark = float(1.0).sub(smoothstep(0.7, 2.8, dist));
        const albedo = u.uColorChar
          .mul(mix(0.22, 1.15, rockRelief))
          .mul(mix(1.0, 0.70, charDark));

        const skyDiff = max(dot(N, Lsky), 0.0).toVar();
        const topMask = smoothstep(0.35, 0.78, N.y).toVar();
        const col = albedo
          .mul(skyDiff.mul(0.58).add(0.22))
          .add(vec3(0.022, 0.026, 0.038).mul(skyDiff).mul(rockRelief).mul(topMask))
          .toVar();

        const sideMask = float(1.0).sub(smoothstep(0.22, 0.70, N.y)).toVar();
        const coreFacing = max(dot(N, Lcore), 0.0).toVar();
        const bottomLip = float(1.0)
          .sub(smoothstep(0.015, 0.09, vWorldPos.y))
          .mul(float(1.0).sub(smoothstep(0.4, 3.3, dist)));
        const atten = float(1.0).div(sq(dist).mul(0.52).add(1.0)).toVar();

        col.addAssign(
          u.uColorOrange
            .mul(coreFacing.mul(sideMask).mul(1.55).mul(atten).add(bottomLip.mul(sideMask).mul(1.25)))
            .mul(u.uHeat)
            .mul(u.uGlobalGlow)
        );
        col.addAssign(
          u.uColorHot
            .mul(safePow(coreFacing, 3.2))
            .mul(sideMask)
            .mul(atten)
            .mul(0.62)
            .mul(u.uHeat)
            .mul(u.uGlobalGlow)
        );
        col.addAssign(
          u.uColorOrange
            .mul(topMask)
            .mul(float(1.0).sub(smoothstep(0.55, 1.15, dist)))
            .mul(0.14)
            .mul(u.uHeat)
        );

        return vec4(col, u.uOpacity);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Heat / Energy Shimmer Distortion Proxy (LAYER.DISTORTION)               */
/* ========================================================================== */

export function createBeamDistortionMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalBeamDistortion',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uStrength: 0.0
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vViewDir = varyingProperty('vec3', 'vViewDir');
      const vLocalPos = varyingProperty('vec3', 'vLocalPos');

      const vertexNode = Fn(() => {
        vLocalPos.assign(positionGeometry);
        const world = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vViewDir.assign(safeNorm3(cameraPosition.sub(world.xyz), vec3(0.0, 0.0, 1.0)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        Discard(u.uStrength.lessThanEqual(0.002));

        const ndv = clamp(abs(dot(safeNorm3(vNormalW), safeNorm3(vViewDir))), 0.0, 1.0).toVar();
        const env = smoothstep(0.05, 0.55, ndv).mul(float(1.0).sub(smoothstep(0.7, 1.0, ndv)));
        const p = vLocalPos.mul(1.6).add(vec3(0.0, u.uTime.mul(7.5), 0.0)).toVar();
        const off = vec2(snoise3(p), snoise3(p.add(vec3(19.3, 7.1, 11.7))))
          .mul(0.45)
          .add(0.5);
        const alpha = clamp(env.mul(u.uStrength), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.005));

        return vec4(off, u.uStrength, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. GPU-Analytic Velocity-Stretched Sparks & Ballistic Embers               */
/* ========================================================================== */

export function createAnalyticSparkMaterial({
  gravity = -3.4,
  drag = 0.35,
  stretch = 0.45,
  riseMode = 0.0,
  colorCore = '#fff4cc',
  colorMid = '#ff7a14',
  colorTail = '#e62404'
} = {}) {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalAnalyticSpark',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: 0,
      uGravity: gravity,
      uDrag: drag,
      uStretch: stretch,
      uSizeScale: 1.0,
      uRiseMode: riseMode,
      uIntensity: 1.0,
      uOpacity: 1.0,
      uColorCore: new Color(colorCore),
      uColorMid: new Color(colorMid),
      uColorTail: new Color(colorTail)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vLife = varyingProperty('float', 'vLife');
      const vSeed = varyingProperty('float', 'vSeed');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4').toVar();

        vUv.assign(uv());
        vSeed.assign(aParams.w);

        const age = u.uAge.sub(aParams.x).toVar();
        const t = age.div(max(aParams.y, 0.01)).toVar();
        vLife.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = max(u.uDrag, 0.01).toVar();
          const expK = exp(k.negate().mul(age)).toVar();
          const travel = float(1.0).sub(expK).div(k);

          const pos = aStart
            .add(aVel.mul(travel))
            .add(vec3(0.0, u.uGravity.mul(0.5).mul(sq(age)), 0.0))
            .toVar();
          const instVel = aVel
            .mul(expK)
            .add(vec3(0.0, u.uGravity.mul(age), 0.0))
            .toVar();

          If(u.uRiseMode.greaterThan(0.5), () => {
            const swirlAng = age
              .mul(aParams.w.mul(1.4).add(1.2))
              .add(aParams.w.mul(6.2831))
              .toVar();
            const flutter = age.mul(0.22);
            pos.x.addAssign(cos(swirlAng).mul(flutter));
            pos.z.addAssign(sin(swirlAng).mul(flutter));
          }).Else(() => {
            If(pos.y.lessThan(0.06), () => {
              pos.y.assign(0.06);
              instVel.y.assign(abs(instVel.y).mul(0.25));
            });
          });

          const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0))).toVar();
          const velView = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(instVel, 0.0))).xyz;
          const dir = safeNorm2(velView.xy.add(vec2(1e-5, 1e-4)), vec2(0.0, 1.0)).toVar();
          const perp = vec2(dir.y.negate(), dir.x);

          const sizeEnv = smoothstep(0.0, 0.06, t).mul(
            float(1.0).sub(smoothstep(0.55, 1.0, t).mul(0.52))
          );
          const w = aParams.z.mul(u.uSizeScale).mul(sizeEnv).toVar();
          const spd = length(instVel);
          const len = w.mul(float(1.35).add(u.uStretch.mul(spd)));

          const corner = dir
            .mul(positionGeometry.y.mul(len))
            .add(perp.mul(positionGeometry.x.mul(w)));
          mvPos.xy.addAssign(corner);
          clipPos.assign(cameraProjectionMatrix.mul(mvPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vLife.lessThan(0.0).or(vLife.greaterThan(1.0)).or(u.uOpacity.lessThanEqual(0.002)));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const across = exp(sq(abs(c.x).div(0.34)).negate());
        const along = float(1.0).sub(smoothstep(0.0, 1.0, abs(c.y)));
        const head = exp(sq(c.y.sub(0.15).div(0.52)).negate()).toVar();
        const shape = across.mul(along.mul(0.70).add(head.mul(0.52))).toVar();
        Discard(shape.lessThan(0.01));

        const fade = smoothstep(0.0, 0.06, vLife)
          .mul(float(1.0).sub(smoothstep(0.55, 1.0, vLife)))
          .toVar();
        const flicker = sin(u.uTime.mul(19.0).add(vSeed.mul(53.0)))
          .mul(0.14)
          .add(0.86);

        const col0 = mix(u.uColorTail, u.uColorMid, smoothstep(0.08, 0.55, shape));
        const col = mix(
          col0,
          u.uColorCore,
          smoothstep(0.66, 0.98, shape).mul(float(1.0).sub(vLife.mul(0.50)))
        )
          .mul(head.mul(0.68).add(1.02))
          .mul(fade)
          .mul(flicker)
          .mul(u.uIntensity)
          .mul(u.uOpacity);

        const alpha = clamp(shape.mul(fade).mul(u.uOpacity), 0.0, 1.0);
        return vec4(col.mul(u.uGlobalGlow), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 10. Dummy Chest Red Laser Lock-On Dot + Tightening Micro-Reticle (f02-f11) */
/* ========================================================================== */

export function createTargetDotMaterial(seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalTargetDot',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uSize: 0.30,
      uOpacity: 0.0,
      uPulse: 1.0,
      uLock: 0.0,
      uSeed: seed,
      uColorRed: new Color('#ff180a'),
      uColorCore: new Color('#ffe4dc'),
      uRetintLaser: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');

      const vertexNode = Fn(() => {
        vUv.assign(uv());
        const mvCenter = cameraViewMatrix
          .mul(modelWorldMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0)))
          .toVar();
        mvCenter.xy.addAssign(positionGeometry.xy.mul(u.uSize));
        return cameraProjectionMatrix.mul(mvCenter);
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const p = vUv.sub(0.5).mul(2.0).toVar();
        const r = length(p).toVar();
        Discard(r.greaterThan(1.0));

        const ang = safeAtan2(p.y, p.x);

        const core = exp(sq(r.div(0.13)).negate()).toVar();
        const halo = exp(sq(r.div(0.34)).negate()).toVar();

        const ringR = mix(0.76, 0.44, clamp(u.uLock, 0.0, 1.0)).toVar();
        const dr = abs(r.sub(ringR));
        const ring = exp(sq(dr.div(0.055)).negate());
        const seg = smoothstep(
          0.18,
          0.45,
          abs(sin(ang.add(u.uTime.mul(2.2)).add(u.uSeed).mul(2.0)))
        );
        const reticle = ring.mul(seg).mul(u.uLock.mul(0.48).add(0.42)).toVar();

        const ax = abs(p.x).toVar();
        const tick = exp(sq(abs(p.y).div(0.04)).negate())
          .mul(smoothstep(ringR.sub(0.10), ringR, ax))
          .mul(float(1.0).sub(smoothstep(ringR.add(0.04), ringR.add(0.20), ax)))
          .mul(0.55)
          .toVar();

        const flicker = sin(u.uTime.mul(31.0).add(u.uSeed.mul(11.3)))
          .mul(0.20)
          .add(0.80)
          .toVar();
        const energy = core
          .mul(1.15)
          .add(halo.mul(0.48))
          .add(reticle.mul(0.65))
          .add(tick.mul(0.45))
          .mul(flicker)
          .mul(u.uPulse)
          .toVar();
        Discard(energy.lessThan(0.015));

        const col0 = u.uColorRed
          .mul(halo.mul(0.92).add(reticle.mul(1.05)).add(tick.mul(0.90)))
          .add(u.uColorCore.mul(core.mul(1.18).add(reticle.mul(0.18))))
          .mul(flicker)
          .mul(u.uPulse)
          .mul(u.uGlobalGlow);
        const capCol = retint(
          vec3(1.48, 0.56, 0.46),
          vec3(u.uRetintLaser.x, min(u.uRetintLaser.y, 1.0), 1.0)
        );
        const col = min(col0, capCol);

        const alpha = clamp(energy.mul(u.uOpacity), 0.0, 0.95);
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 11. Short Electric Arc Bolts: Disc Shockwave Edge -> Hit Dummies           */
/* ========================================================================== */

const arcPoint = /*@__PURE__*/ Fn(([t, s, e, sideA, sideB, seed, jitter, stepT]) => {
  const p = mix(s, e, t).toVar();
  const env = sin(t.mul(3.14159265)).toVar();
  p.y.addAssign(env.mul(0.22));

  const n1 = snoise3(vec3(t.mul(6.5).add(seed.mul(7.3)), stepT.mul(2.1), seed.mul(3.1)));
  const n2 = snoise3(
    vec3(t.mul(15.0).add(seed.mul(2.9)), stepT.mul(3.9).add(5.7), seed.mul(8.3))
  ).toVar();
  const n3 = snoise3(vec3(t.mul(8.2).add(11.4), stepT.mul(2.7), seed.mul(5.9)));
  const kink = sign(n2).mul(safePow(max(abs(n2), 1e-5), 0.72));
  const dispA = n1.mul(0.56).add(kink.mul(0.44)).mul(jitter).mul(env);
  const dispB = n3.mul(jitter).mul(0.72).mul(env);
  return p.add(sideA.mul(dispA)).add(sideB.mul(dispB));
});

export function createDummyArcBoltMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalDummyArcBolt',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uIntensity: 1.0,
      uColorCore: new Color('#ecfbff'),
      uColorCyan: new Color('#24b8ff'),
      uRetintCyan: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vAlpha = varyingProperty('float', 'vAlpha');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3').toVar();
        const aEnd = attribute('aEnd', 'vec3').toVar();
        const aParams = attribute('aParams', 'vec4').toVar();

        const across = positionGeometry.x;
        const hNorm = positionGeometry.y;
        vUv.assign(vec2(across, hNorm));
        vAlpha.assign(aParams.w);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(aParams.w.greaterThan(0.002), () => {
          const span = aEnd.sub(aStart);
          const fwd = safeNorm3(span, vec3(0.0, 1.0, 0.0)).toVar();
          const upRef = select(
            abs(fwd.y).lessThan(0.9),
            vec3(0.0, 1.0, 0.0),
            vec3(1.0, 0.0, 0.0)
          );
          const sideA = safeNorm3(cross(fwd, upRef), vec3(1.0, 0.0, 0.0)).toVar();
          const sideB = safeNorm3(cross(sideA, fwd), vec3(0.0, 0.0, 1.0)).toVar();

          const seed = aParams.x;
          const width = aParams.y;
          const jitter = aParams.z;
          const stepT = floor(u.uTime.mul(22.0)).mul(0.41).add(seed.mul(13.7)).toVar();

          const p0 = arcPoint(hNorm, aStart, aEnd, sideA, sideB, seed, jitter, stepT).toVar();
          const p1 = arcPoint(
            min(1.0, hNorm.add(0.05)),
            aStart,
            aEnd,
            sideA,
            sideB,
            seed,
            jitter,
            stepT
          );

          const tangent = safeNorm3(p1.sub(p0), fwd);
          const worldP = modelWorldMatrix.mul(vec4(p0, 1.0)).toVar();
          const viewDir = safeNorm3(cameraPosition.sub(worldP.xyz), vec3(0.0, 0.0, 1.0));
          const billSide = safeNorm3(cross(tangent, viewDir), sideA);

          const taper = mix(0.65, 1.15, sin(hNorm.mul(3.14159265)));
          const finalWorld = worldP.xyz.add(billSide.mul(across.mul(width).mul(taper)));
          clipPos.assign(cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(finalWorld, 1.0))));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vAlpha.lessThanEqual(0.002));

        const d = abs(vUv.x).toVar();
        const core = exp(sq(d.div(0.22)).negate()).toVar();
        const halo = exp(sq(d.div(0.65)).negate()).toVar();
        const ends = smoothstep(0.0, 0.08, vUv.y)
          .mul(float(1.0).sub(smoothstep(0.90, 1.0, vUv.y)))
          .toVar();

        const col0 = u.uColorCyan
          .mul(halo.mul(1.12))
          .add(u.uColorCore.mul(core.mul(1.28)))
          .mul(u.uIntensity)
          .mul(u.uGlobalGlow);
        const capCol = retint(
          vec3(1.55, 1.72, 1.90),
          vec3(u.uRetintCyan.x, min(u.uRetintCyan.y, 1.0), 1.0)
        );
        const col = min(col0, capCol);

        const alpha = clamp(core.add(halo.mul(0.56)).mul(ends).mul(vAlpha), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.006));

        return vec4(col.mul(ends).mul(vAlpha), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}
