import {
  AddEquation,
  Color,
  CustomBlending,
  DoubleSide,
  MeshBasicNodeMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor
} from 'three/webgpu';
import {
  Break,
  Discard,
  Fn,
  If,
  Loop,
  abs,
  attribute,
  cameraPosition,
  cameraWorldMatrix,
  clamp,
  cross,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  log,
  max,
  min,
  mix,
  normalize,
  positionWorld,
  screenUV,
  select,
  sin,
  smoothstep,
  sqrt,
  step,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  viewportCoordinate
} from 'three/tsl';
import { sharedUniforms } from '../../gen2-vol2-vfx/core/FrameUniforms.js';
import { gradient4, safeNorm, safePow } from '../../gen2-vol2-vfx/shaders/tsl/common.js';
import { hash13, rot2 } from '../../gen2-vol2-vfx/shaders/tsl/noise.js';
import { settings } from '../../path-casting-vfx/config/settings.js';
import { getColor } from '../../path-casting-vfx/utils/color.js';

const REACH_LO = 1.15;
const REACH_HI = 1.55;

const vnoise = Fn(([p]) => {
  const i = floor(p).toVar();
  const fRaw = fract(p).toVar();
  const f = fRaw.mul(fRaw).mul(float(3.0).sub(fRaw.mul(2.0))).toVar();

  const a = hash13(i);
  const b = hash13(i.add(vec3(1.0, 0.0, 0.0)));
  const c = hash13(i.add(vec3(0.0, 1.0, 0.0)));
  const d = hash13(i.add(vec3(1.0, 1.0, 0.0)));
  const e = hash13(i.add(vec3(0.0, 0.0, 1.0)));
  const g = hash13(i.add(vec3(1.0, 0.0, 1.0)));
  const h = hash13(i.add(vec3(0.0, 1.0, 1.0)));
  const k = hash13(i.add(vec3(1.0, 1.0, 1.0)));

  return mix(
    mix(mix(a, b, f.x), mix(c, d, f.x), f.y),
    mix(mix(e, g, f.x), mix(h, k, f.x), f.y),
    f.z
  );
});

const octaveRot = Fn(([v]) => {
  return vec3(0.0, 0.8, 0.6).mul(v.x)
    .add(vec3(-0.8, 0.36, -0.48).mul(v.y))
    .add(vec3(-0.6, -0.48, 0.64).mul(v.z));
});

const flameProfile = Fn(([u, wakeSpread]) => {
  return float(0.34).add(safePow(u, float(0.55)).mul(0.66))
    .mul(float(1.0).add(wakeSpread.mul(safePow(float(1.0).sub(u), float(1.8)))));
});

const blackbody = Fn(([kelvin]) => {
  const t = clamp(kelvin, 1000.0, 12000.0).mul(0.01).toVar();
  const lowG = float(0.3900816).mul(log(max(t, float(1e-4)))).sub(0.6318414);
  const lowB = select(
    t.lessThanEqual(19.0),
    float(0.0),
    float(0.5432068).mul(log(max(t.sub(10.0), float(1e-4)))).sub(1.1962540)
  );
  const highR = float(1.2929362).mul(safePow(max(t.sub(60.0), float(1e-4)), float(-0.1332047)));
  const highG = float(1.1298909).mul(safePow(max(t.sub(60.0), float(1e-4)), float(-0.0755148)));

  const c = clamp(
    select(t.lessThanEqual(66.0), vec3(1.0, lowG, lowB), vec3(highR, highG, 1.0)),
    0.0,
    1.0
  ).toVar();
  return c.mul(c).mul(float(0.6).add(c.mul(0.4)));
});

/**
 * TSL raymarched black-body volumetric fire material for Fire Trail on the shared renderer.
 */
export function createVolumetricFireMaterial() {
  const u = sharedUniforms({
    /* shape */
    uRadius: uniform(0.95),
    uHeadSize: uniform(2.1),
    uPlume: uniform(1.8),
    uWakeSpread: uniform(1.1),
    uStreamLength: uniform(6.0),
    uArcLength: uniform(7.0),
    uTailPad: uniform(0.3),
    uDetachment: uniform(0.5),
    uSoftness: uniform(0.45),
    uShred: uniform(1.35),
    uBulge: uniform(0.28),
    uBulgeScale: uniform(0.5),
    /* motion */
    uFlow: uniform(2.4),
    uBuoyancy: uniform(2.6),
    uSwirl: uniform(0.45),
    uSwirlSpeed: uniform(0.9),
    uVortex: uniform(1.15),
    uRingFreq: uniform(0.55),
    uRingSpeed: uniform(1.6),
    uNoiseFrequency: uniform(3.2),
    uNoiseStrength: uniform(0.9),
    uWarp: uniform(0.2),
    uTongue: uniform(0.5),
    uStreamStretch: uniform(0.3),
    uWisp: uniform(0.0),
    uFlicker: uniform(0.45),
    uLick: uniform(3.2),
    uOctaves: uniform(5),
    /* temperature & radiance */
    uTempCore: uniform(3500),
    uTempEdge: uniform(1550),
    uEmissionCurve: uniform(2.6),
    uHeatFocus: uniform(1.0),
    uHeatFalloff: uniform(1.15),
    uHeatFollow: uniform(0.2),
    uTailHeat: uniform(0.5),
    uPalette: uniform(0.0),
    uScatter: uniform(0.9),
    uScatterFalloff: uniform(2.2),
    /* rendering */
    uDensity: uniform(1.35),
    uSoot: uniform(1.5),
    uCoreClarity: uniform(0.62),
    uEmission: uniform(6.5),
    uOpacity: uniform(1),
    uSteps: uniform(44),
    uSeed: uniform(Math.random() * 20),
    uHeadFade: uniform(0),
    uTailFade: uniform(0.1),
    uColorCore: uniform(new Color(1, 0.96, 0.82)),
    uColorMid: uniform(new Color(1, 0.69, 0.18)),
    uColorEdge: uniform(new Color(1, 0.24, 0.06)),
    uColorSmoke: uniform(new Color(0.14, 0.1, 0.09))
  });

  const aDist = attribute('aDist', 'float');
  const aCenter = attribute('aCenter', 'vec3');
  const aTangent = attribute('aTangent', 'vec3');

  const vCenter = varying(aCenter, 'vFireCenter');
  const vTangent = varying(safeNorm(aTangent), 'vFireTangent');
  const sVert = aDist.mul(u.uArcLength).sub(u.uTailPad);
  const vS = varying(sVert, 'vFireS');
  const uVert = clamp(sVert.div(max(u.uStreamLength, float(0.01))), 0.0, 1.0);
  const vRadius = varying(
    u.uRadius.mul(flameProfile(uVert, u.uWakeSpread))
      .mul(float(1.0).add(u.uHeadSize.sub(1.0).mul(smoothstep(0.62, 1.0, uVert)))),
    'vFireRadius'
  );
  const vWorld = varying(positionWorld, 'vFireWorld');

  const flameFbm = Fn(([p_in, rise]) => {
    const p = p_in.toVar();
    const v = float(0.0).toVar();
    const a = float(0.5).toVar();
    const norm = float(0.0).toVar();
    const scale = float(1.0).toVar();
    const ridge = float(0.0).toVar();
    const coarse = float(0.5).toVar();

    Loop({ start: 0, end: 5, type: 'int', name: 'i' }, ({ i }) => {
      If(float(i).greaterThanEqual(u.uOctaves), () => {
        Break();
      });
      const n = vnoise(p).toVar();
      v.addAssign(a.mul(n));
      norm.addAssign(a);
      If(float(i).equal(1), () => {
        coarse.assign(v.div(max(norm, float(1e-4))));
      });
      If(float(i).greaterThanEqual(3), () => {
        ridge.assign(max(ridge, float(1.0).sub(abs(n.mul(2.0).sub(1.0)))));
      });
      p.assign(octaveRot(p).mul(2.17).add(n.sub(0.5).mul(u.uWarp).mul(vec3(1.7, 0.9, 1.3))));
      scale.mulAssign(2.17);
      p.y.subAssign(rise.mul(scale).mul(float(1.0).add(float(i).mul(0.6))));
      a.mulAssign(0.55);
    });

    return vec3(v.div(max(norm, float(1e-4))), ridge, coarse);
  });

  const flameSample = Fn(([p]) => {
    const result = vec3(0.0).toVar();
    const rel = p.sub(vCenter).toVar();
    const ax = dot(rel, vTangent);
    const perp = rel.sub(vTangent.mul(ax)).toVar();

    const s = vS.add(ax).toVar();
    const uCoord = clamp(s.div(max(u.uStreamLength, float(0.01))), 0.0, 1.0).toVar();
    const age = float(1.0).sub(uCoord).toVar();

    const radius = u.uRadius.mul(flameProfile(uCoord, u.uWakeSpread))
      .mul(float(1.0).add(u.uHeadSize.sub(1.0).mul(smoothstep(0.62, 1.0, uCoord)))).toVar();

    const upRaw = vec3(0.0, 1.0, 0.0).sub(vTangent.mul(vTangent.y)).toVar();
    const upLen = length(upRaw);
    const upAxis = select(upLen.greaterThan(1e-3), upRaw.div(max(upLen, float(1e-4))), vec3(1.0, 0.0, 0.0)).toVar();
    const sideAxis = cross(vTangent, upAxis);

    const py = dot(perp, upAxis).toVar();
    const px = dot(perp, sideAxis).toVar();

    const plume = max(u.uPlume, float(0.05));
    const shapedY = select(py.greaterThan(0.0), py.div(plume), py.div(float(1.0).add(plume.sub(1.0).mul(0.25))));
    const radSq = dot(vec2(px, shapedY), vec2(px, shapedY));
    const over = s.sub(clamp(s, 0.0, u.uStreamLength));
    const rad = sqrt(radSq.add(over.mul(over))).toVar();

    const qNominal = rad.div(max(radius, float(1e-3)));
    If(qNominal.lessThanEqual(float(REACH_HI).mul(float(1.0).add(u.uBulge))), () => {
      const sFlow = s.sub(u.uTime.mul(u.uFlow)).toVar();
      const lobe = vnoise(
        vec3(px, py.mul(0.8), sFlow.mul(0.7)).mul(u.uBulgeScale).add(vec3(u.uSeed, u.uTime.mul(0.25), 0.0))
      ).mul(2.0).sub(1.0);
      radius.mulAssign(float(1.0).add(u.uBulge.mul(lobe)));

      const q = rad.div(max(radius, float(1e-3))).toVar();
      const edge = float(1.0).sub(q).toVar();
      If(edge.greaterThanEqual(-1.2), () => {
        const rp = rot2(s.mul(u.uSwirl).mul(0.3).add(u.uTime.mul(u.uSwirlSpeed)).add(u.uSeed))
          .mul(vec2(px, py)).toVar();
        const phase = s.mul(u.uRingFreq).sub(u.uTime.mul(u.uRingSpeed)).add(u.uSeed);
        const roll = u.uVortex.mul(sin(phase.mul(6.2831853)))
          .mul(smoothstep(0.0, 0.32, age))
          .mul(exp(q.mul(q).negate().mul(0.7)));
        const rolled = rot2(roll).mul(vec2(sFlow.mul(u.uStreamStretch), rp.y.mul(u.uTongue))).toVar();

        const np = vec3(rp.x, rolled.y, rolled.x).mul(u.uNoiseFrequency).toVar();
        np.y.subAssign(u.uTime.mul(u.uBuoyancy));
        np.y.subAssign(u.uLick.mul(q).mul(q));
        np.z.addAssign(u.uLick.mul(0.45).mul(q).mul(q));

        const fbmRes = flameFbm(np, u.uTime.mul(u.uBuoyancy).mul(0.06)).toVar();
        const n = fbmRes.x.mul(2.0).sub(1.0);
        const ridge = fbmRes.y;
        const coarse = fbmRes.z.mul(2.0).sub(1.0);

        const fringe = smoothstep(0.3, 1.05, q);
        const turbulent = n.mul(0.75).add(float(0.5).sub(ridge).mul(u.uWisp).mul(fringe));

        const shred = mix(mix(float(0.26), float(1.0), age), u.uShred.mul(1.8), smoothstep(0.06, 1.05, q))
          .mul(float(1.0).sub(smoothstep(REACH_LO, REACH_HI, q))).toVar();
        const erosion = u.uNoiseStrength.mul(shred).mul(float(1.0).add(age.mul(1.3)));
        const field = edge.add(turbulent.mul(erosion)).sub(u.uDetachment.mul(age).mul(0.55));
        const heatField = edge.add(coarse.mul(u.uHeatFollow).mul(u.uNoiseStrength).mul(shred))
          .sub(u.uDetachment.mul(age).mul(0.55));

        const d = smoothstep(0.0, clamp(u.uSoftness, 0.05, 1.0), field).toVar();
        If(d.greaterThan(0.0), () => {
          d.mulAssign(smoothstep(0.0, max(u.uTailFade, float(0.01)), uCoord));
          d.mulAssign(float(1.0).sub(smoothstep(float(1.0).sub(u.uHeadFade), 1.0, uCoord).mul(step(0.001, u.uHeadFade))));

          const interior = clamp(heatField.mul(u.uHeatFocus), 0.0, 1.0).toVar();
          interior.assign(mix(interior, float(0.55), age.mul(age).mul(0.65)));
          const cool = mix(u.uTailHeat, float(1.0), safePow(uCoord, float(0.55)));
          const heat = clamp(safePow(interior, max(u.uHeatFalloff, float(0.05))).mul(cool), 0.0, 1.0);
          const bath = exp(max(q.sub(0.5), float(0.0)).negate().mul(u.uScatterFalloff)).mul(float(1.0).sub(heat));

          result.assign(vec3(d.mul(u.uDensity), heat, bath));
        });
      });
    });

    return result;
  });

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    side: DoubleSide,
    toneMapped: false,
    forceSinglePass: true
  });
  material.name = 'VolumetricFire (TSL)';
  material.uniforms = u;

  material.fragmentNode = Fn(() => {
    // Sample linear depth prepass unconditionally before Discard for WGSL uniformity.
    const tScene = u.uSceneDepth.sample(screenUV).level(0).r;

    const rd = normalize(cameraWorldMatrix.mul(vec4(0.0, 0.0, -1.0, 0.0)).xyz).toVar();
    const ro = vWorld.sub(rd.mul(dot(vWorld.sub(cameraPosition), rd))).toVar();

    const reach = float(REACH_HI).mul(float(1.0).add(u.uBulge));
    const upRaw = vec3(0.0, 1.0, 0.0).sub(vTangent.mul(vTangent.y)).toVar();
    const upLen = length(upRaw);
    const up = select(upLen.greaterThan(1e-3), upRaw.div(max(upLen, float(1e-4))), vec3(1.0, 0.0, 0.0)).toVar();
    const side = cross(vTangent, up);

    const rPerp = max(vRadius.mul(reach), u.uRadius.mul(0.2)).toVar();
    const rUp = rPerp.mul(max(u.uPlume, float(1.0))).toVar();
    const rDown = rPerp.mul(float(1.0).add(max(u.uPlume, float(1.0)).sub(1.0).mul(0.25))).toVar();
    const rVert = rUp.add(rDown).mul(0.5);
    const origin = vCenter.add(up.mul(rUp.sub(rDown).mul(0.5)));
    const axial = abs(dot(rd, vTangent));
    const rLong = mix(rPerp, max(u.uStreamLength.mul(0.6), rPerp), axial.mul(axial));

    const o = ro.sub(origin);
    const eo = vec3(dot(o, side).div(rPerp), dot(o, up).div(rVert), dot(o, vTangent).div(rLong));
    const ed = vec3(dot(rd, side).div(rPerp), dot(rd, up).div(rVert), dot(rd, vTangent).div(rLong));
    const ea = dot(ed, ed);
    const eb = dot(eo, ed);
    const ec = dot(eo, eo).sub(1.0);
    const disc = eb.mul(eb).sub(ea.mul(ec)).toVar();
    If(disc.lessThanEqual(0.0), () => {
      Discard();
    });

    const esq = sqrt(max(disc, float(0.0)));
    const t0 = max(eb.negate().sub(esq).div(ea), float(0.02)).toVar();
    const t1 = min(eb.negate().add(esq).div(ea), tScene).toVar();
    If(t1.lessThanEqual(t0), () => {
      Discard();
    });

    const steps = clamp(u.uSteps, 6.0, 72.0);
    const baseStep = t1.sub(t0).div(steps);
    const t = t0.add(baseStep.mul(hash13(vec3(viewportCoordinate.xy, fract(u.uTime).mul(64.0))))).toVar();

    const flickN = vnoise(vec3(u.uTime.mul(5.3), u.uSeed, 0.0)).mul(0.7)
      .add(vnoise(vec3(u.uTime.mul(13.1), u.uSeed.mul(2.0), 5.0)).mul(0.3));
    const flick = clamp(float(1.0).add(u.uFlicker.mul(0.6).mul(flickN.mul(2.0).sub(1.0))), 0.4, 1.7);

    const acc = vec3(0.0).toVar();
    const transmittance = float(1.0).toVar();
    const stride = float(1.0).toVar();

    Loop({ start: 0, end: 72, type: 'int', name: 'i' }, () => {
      If(t.greaterThanEqual(t1).or(transmittance.lessThan(0.012)), () => {
        Break();
      });

      const sampleRes = flameSample(ro.add(rd.mul(t))).toVar();
      const d = sampleRes.x.toVar();
      const heat = sampleRes.y;
      const bath = sampleRes.z;
      const stepSize = baseStep.mul(stride).toVar();

      If(d.greaterThan(0.002), () => {
        stride.assign(1.0);
        stepSize.assign(baseStep);
        d.mulAssign(clamp(tScene.sub(t).div(max(rPerp.mul(0.6), float(1e-3))), 0.0, 1.0));

        const kelvin = mix(u.uTempEdge, u.uTempCore, heat);
        const artistic = gradient4(
          u.uColorCore,
          u.uColorMid,
          u.uColorEdge,
          u.uColorSmoke,
          safePow(float(1.0).sub(heat), float(0.85))
        );
        const tint = mix(blackbody(kelvin), artistic, clamp(u.uPalette, 0.0, 1.0));
        const power = safePow(kelvin.div(max(u.uTempCore, float(1.0))), u.uEmissionCurve);
        const emission = tint.mul(power)
          .add(mix(u.uColorEdge, u.uColorMid, bath).mul(u.uScatter).mul(bath).mul(bath).mul(0.06));

        acc.addAssign(emission.mul(u.uEmission).mul(flick).mul(d).mul(transmittance).mul(stepSize));
        transmittance.mulAssign(
          exp(d.negate().mul(u.uSoot).mul(mix(float(1.0), u.uCoreClarity, heat.mul(heat))).mul(stepSize))
        );
      }).Else(() => {
        stride.assign(min(stride.mul(1.6), float(2.2)));
      });

      t.addAssign(stepSize);
    });

    const alpha = clamp(float(1.0).sub(transmittance).mul(u.uOpacity), 0.0, 1.0);
    const color = acc.mul(u.uOpacity).mul(u.uGlobalGlow).mul(mix(0.65, 1.0, u.uShaderIntensity));
    If(alpha.lessThan(0.002).and(max(color.r, max(color.g, color.b)).lessThan(0.002)), () => {
      Discard();
    });

    return vec4(color, alpha);
  })();

  material.sync = () => {
    const c = settings.fire;
    const g = settings.global;

    u.uRadius.value = c.flameWidth;
    u.uHeadSize.value = c.headSize;
    u.uPlume.value = c.flameHeight;
    u.uWakeSpread.value = c.wakeSpread;
    u.uDetachment.value = c.detachment;
    u.uSoftness.value = c.softness;
    u.uShred.value = c.shred;
    u.uBulge.value = c.bulge;
    u.uBulgeScale.value = c.bulgeScale;

    u.uFlow.value = c.flameSpeed * g.noiseSpeed;
    u.uBuoyancy.value = c.buoyancy * g.noiseSpeed;
    u.uSwirl.value = c.flameCurl * g.turbulence;
    u.uSwirlSpeed.value = c.flameSpeed * 0.35 * g.noiseSpeed;
    u.uVortex.value = c.vortex * g.turbulence;
    u.uRingFreq.value = c.ringFrequency;
    u.uRingSpeed.value = c.ringSpeed * g.noiseSpeed;
    u.uNoiseFrequency.value = c.noiseFrequency * g.noiseFrequency;
    u.uNoiseStrength.value = 0.28 * c.flameTurbulence * c.noiseStrength * g.turbulence * g.noiseStrength;
    u.uWarp.value = c.flameWarp * g.turbulence;
    u.uTongue.value = c.tongueStretch;
    u.uStreamStretch.value = c.streamStretch;
    u.uWisp.value = c.wisps;
    u.uFlicker.value = c.flicker;
    u.uLick.value = c.lick;
    u.uOctaves.value = c.detailOctaves;

    u.uTempCore.value = c.tempCore;
    u.uTempEdge.value = c.tempEdge;
    u.uEmissionCurve.value = c.emissionCurve;
    u.uHeatFocus.value = c.heatFocus;
    u.uHeatFalloff.value = c.heatFalloff;
    u.uHeatFollow.value = c.heatFollow;
    u.uTailHeat.value = c.tailHeat;
    u.uPalette.value = c.paletteBlend;
    u.uScatter.value = c.scatter;
    u.uScatterFalloff.value = c.scatterFalloff;

    u.uDensity.value = c.volumeDensity;
    u.uSoot.value = c.soot;
    u.uCoreClarity.value = c.coreClarity;
    u.uEmission.value = c.glow * 2.4;
    u.uOpacity.value = c.opacity * g.opacity;
    u.uSteps.value = c.volumeSteps;

    u.uColorCore.value.copy(getColor(c.colorCore));
    u.uColorMid.value.copy(getColor(c.colorMid));
    u.uColorEdge.value.copy(getColor(c.colorEdge));
    u.uColorSmoke.value.copy(getColor(c.colorSmoke));
  };

  return material;
}
