import {
  Color,
  DoubleSide,
  MeshBasicNodeMaterial,
  NormalBlending,
  Vector3
} from 'three/webgpu';
import {
  Break,
  Discard,
  Fn,
  If,
  Loop,
  abs,
  asin,
  atan,
  attribute,
  cameraPosition,
  cameraWorldMatrix,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  positionWorld,
  reflect,
  screenUV,
  select,
  sin,
  smoothstep,
  sqrt,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  viewportCoordinate
} from 'three/tsl';
import { frame, sharedUniforms } from '../../gen2-vol2-vfx/core/FrameUniforms.js';
import { safeNorm, safePow } from '../../gen2-vol2-vfx/shaders/tsl/common.js';
import { hash13 } from '../../gen2-vol2-vfx/shaders/tsl/noise.js';
import { settings } from '../../path-casting-vfx/config/settings.js';
import { getColor } from '../../path-casting-vfx/utils/color.js';

const _sunDir = new Vector3();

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

const waterFbm = Fn(([p_in]) => {
  const p = p_in.toVar();
  const v = float(0.0).toVar();
  const a = float(0.5).toVar();
  const norm = float(0.0).toVar();
  Loop({ start: 0, end: 4, type: 'int', name: 'i' }, () => {
    v.addAssign(a.mul(vnoise(p)));
    norm.addAssign(a);
    p.assign(octaveRot(p).mul(2.11).add(vec3(7.7, 13.1, 3.9)));
    a.mulAssign(0.5);
  });
  return v.div(norm);
});

const waterRidge = Fn(([p_in]) => {
  const p = p_in.toVar();
  const v = float(0.0).toVar();
  const a = float(0.5).toVar();
  const norm = float(0.0).toVar();
  Loop({ start: 0, end: 3, type: 'int', name: 'i' }, () => {
    const n = float(1.0).sub(abs(vnoise(p).mul(2.0).sub(1.0)));
    v.addAssign(a.mul(n).mul(n));
    norm.addAssign(a);
    p.assign(octaveRot(p).mul(2.17).add(vec3(3.1, 9.7, 17.3)));
    a.mulAssign(0.5);
  });
  return v.div(norm);
});

const equirectUv = Fn(([dir]) => {
  return vec2(
    atan(dir.z, dir.x).mul(0.15915494).add(0.5),
    asin(clamp(dir.y, -1.0, 1.0)).mul(0.31830989).add(0.5)
  );
});

/**
 * TSL raymarched ocean-water material for Water Surge on the shared renderer.
 */
export function createOceanWaterMaterial() {
  const u = sharedUniforms({
    uEnvMap: frame.uEnvMap,
    /* shape */
    uRadius: uniform(0.62),
    uHeadSize: uniform(2.0),
    uCrest: uniform(1.45),
    uStreamLength: uniform(8.0),
    uArcLength: uniform(9.0),
    uTailPad: uniform(0.3),
    uTailFade: uniform(0.22),
    /* waves */
    uWaveAmplitude: uniform(0.3),
    uWaveFrequency: uniform(1.5),
    uChop: uniform(0.85),
    uFlow: uniform(1.6),
    uNoiseFrequency: uniform(1.9),
    uSwirl: uniform(0.8),
    /* surface */
    uColorDeep: uniform(new Color(0.015, 0.09, 0.2)),
    uColorShallow: uniform(new Color(0.09, 0.62, 0.72)),
    uColorFoam: uniform(new Color(0.92, 0.98, 1.0)),
    uDepthDensity: uniform(0.75),
    uTransparency: uniform(0.72),
    uFresnel: uniform(1.5),
    uEnvIntensity: uniform(0.85),
    uSpecular: uniform(1.4),
    uTranslucency: uniform(1.2),
    uFoam: uniform(1.0),
    uFoamSharpness: uniform(1.6),
    uSunDir: uniform(new Vector3(-0.8, -0.55, -0.2).normalize()),
    uSunColor: uniform(new Color(1, 0.95, 0.86)),
    /* detail & break-up */
    uDetail: uniform(1.0),
    uStreamStretch: uniform(3.2),
    uCrestSharpness: uniform(0.35),
    uShred: uniform(0.8),
    uShredDepth: uniform(0.5),
    uSkyColor: uniform(new Color(0.28, 0.42, 0.62)),
    uSkyIntensity: uniform(0.5),
    /* rendering */
    uGlow: uniform(1.0),
    uOpacity: uniform(1),
    uSteps: uniform(24),
    uSeed: uniform(Math.random() * 20)
  });

  const aDist = attribute('aDist', 'float');
  const aCenter = attribute('aCenter', 'vec3');
  const aTangent = attribute('aTangent', 'vec3');

  const vCenter = varying(aCenter, 'vWaterCenter');
  const vTangent = varying(safeNorm(aTangent), 'vWaterTangent');
  const sVert = aDist.mul(u.uArcLength).sub(u.uTailPad);
  const vS = varying(sVert, 'vWaterS');
  const uVert = clamp(sVert.div(max(u.uStreamLength, float(0.01))), 0.0, 1.0);
  const vRadius = varying(
    u.uRadius.mul(float(0.5).add(safePow(uVert, float(0.6)).mul(0.5)))
      .mul(float(1.0).add(u.uHeadSize.sub(1.0).mul(smoothstep(0.62, 1.0, uVert)))),
    'vWaterRadius'
  );
  const vWorld = varying(positionWorld, 'vWaterWorld');

  const skyFloor = Fn(([dir]) => {
    const h = clamp(dir.y.mul(0.5).add(0.5), 0.0, 1.0);
    return mix(u.uSkyColor.mul(0.25), u.uSkyColor, safePow(h, float(0.65))).mul(u.uSkyIntensity);
  });

  const tubeRadius = Fn(([uCoord]) => {
    const r = u.uRadius.mul(float(0.5).add(safePow(uCoord, float(0.6)).mul(0.5)))
      .mul(float(1.0).add(u.uHeadSize.sub(1.0).mul(smoothstep(0.62, 1.0, uCoord))));
    return r.mul(smoothstep(0.0, max(u.uTailFade, float(0.01)), uCoord));
  });

  const tubeCoord = Fn(([ang, s, scale]) => {
    return vec3(cos(ang), sin(ang), s.div(max(u.uStreamStretch, float(0.05)))).mul(scale);
  });

  // Returns vec4(field, uCoord, ang, wave)
  const waterField = Fn(([p]) => {
    const rel = p.sub(vCenter).toVar();
    const ax = dot(rel, vTangent);
    const perp = rel.sub(vTangent.mul(ax)).toVar();

    const s = vS.add(ax).toVar();
    const uCoord = clamp(s.div(max(u.uStreamLength, float(0.01))), 0.0, 1.0).toVar();
    const radius = tubeRadius(uCoord);

    const shapedY = select(perp.y.greaterThan(0.0), perp.y.div(max(u.uCrest, float(0.05))), perp.y);
    const radSq = dot(vec3(perp.x, shapedY, perp.z), vec3(perp.x, shapedY, perp.z));
    const over = s.sub(clamp(s, 0.0, u.uStreamLength));
    const rad = sqrt(radSq.add(over.mul(over)));

    const nAxis = safeNorm(cross(vTangent, vec3(0.0, 1.0, 0.0)).add(vec3(1e-4)));
    const bAxis = cross(nAxis, vTangent);
    const ang = atan(dot(perp, bAxis), dot(perp, nAxis))
      .add(s.mul(u.uSwirl).mul(0.3))
      .add(u.uTime.mul(u.uFlow).mul(0.25))
      .add(u.uSeed).toVar();

    const phase = s.mul(u.uWaveFrequency).sub(u.uTime.mul(u.uFlow).mul(2.0)).toVar();
    const swell = sin(phase.add(ang.mul(2.0))).mul(0.6)
      .add(sin(phase.mul(1.9).sub(ang.mul(3.0)).add(1.7)).mul(0.28));

    const chop = waterFbm(tubeCoord(ang, s.sub(u.uTime.mul(u.uFlow).mul(0.8)), u.uNoiseFrequency)).mul(2.0).sub(1.0);
    const ripple = waterFbm(tubeCoord(ang, s.sub(u.uTime.mul(u.uFlow).mul(1.5)), u.uNoiseFrequency.mul(2.4))).mul(2.0).sub(1.0);
    const ridge = waterRidge(tubeCoord(ang, s.sub(u.uTime.mul(u.uFlow).mul(1.1)), u.uNoiseFrequency.mul(1.9))).sub(0.45);

    const wave = swell.mul(0.6)
      .add(chop.mul(0.7).add(ripple.mul(0.26)).mul(u.uChop))
      .add(ridge.mul(u.uCrestSharpness)).toVar();

    const scale = max(float(0.34), float(1.0).add(wave.mul(u.uWaveAmplitude)));
    return vec4(radius.mul(scale).sub(rad), uCoord, ang, wave);
  });

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: NormalBlending,
    side: DoubleSide,
    toneMapped: false,
    forceSinglePass: true
  });
  material.name = 'OceanWater (TSL)';
  material.uniforms = u;

  material.fragmentNode = Fn(() => {
    // Sample linear depth prepass unconditionally before Discard for WGSL uniformity.
    const tScene = u.uSceneDepth.sample(screenUV).level(0).r;

    const rd = normalize(cameraWorldMatrix.mul(vec4(0.0, 0.0, -1.0, 0.0)).xyz).toVar();
    const ro = vWorld.sub(rd.mul(dot(vWorld.sub(cameraPosition), rd))).toVar();

    const maxRadius = max(
      vRadius.mul(max(u.uCrest, float(1.0))).mul(float(1.0).add(u.uWaveAmplitude)),
      u.uRadius.mul(0.25)
    );
    const axial = abs(dot(rd, vTangent));
    const halfWindow = maxRadius.mul(float(1.3).add(axial.mul(axial).mul(2.5)));
    const tc = dot(vCenter.sub(ro), rd);
    const t0 = max(tc.sub(halfWindow), float(0.02)).toVar();
    const t1 = min(tc.add(halfWindow), tScene).toVar();
    If(t1.lessThanEqual(t0), () => {
      Discard();
    });

    const steps = clamp(u.uSteps, 8.0, 64.0);
    const stepSize = t1.sub(t0).div(steps);
    const t = t0.add(stepSize.mul(hash13(vec3(viewportCoordinate.xy, fract(u.uTime).mul(64.0))))).toVar();
    const previous = t.toVar();

    const firstSample = waterField(ro.add(rd.mul(t))).toVar();
    const hit = select(firstSample.x.greaterThan(0.0), float(1.0), float(0.0)).toVar();

    Loop({ start: 0, end: 64, type: 'int', name: 'i' }, ({ i }) => {
      If(hit.greaterThan(0.5).or(float(i).greaterThanEqual(steps)), () => {
        Break();
      });
      previous.assign(t);
      t.addAssign(stepSize);
      const sampleRes = waterField(ro.add(rd.mul(t)));
      If(sampleRes.x.greaterThan(0.0), () => {
        const a = previous.toVar();
        const b = t.toVar();
        Loop({ start: 0, end: 4, type: 'int', name: 'k' }, () => {
          const m = a.add(b).mul(0.5);
          If(waterField(ro.add(rd.mul(m))).x.greaterThan(0.0), () => {
            b.assign(m);
          }).Else(() => {
            a.assign(m);
          });
        });
        t.assign(b);
        hit.assign(1.0);
      });
    });

    If(hit.lessThan(0.5), () => {
      Discard();
    });

    const P = ro.add(rd.mul(t)).toVar();
    const hitInfo = waterField(P).toVar();
    const uCoord = hitInfo.y;
    const ang = hitInfo.z;
    const wave = hitInfo.w;
    const s = dot(P.sub(vCenter), vTangent).add(vS).toVar();

    const radius = tubeRadius(uCoord).toVar();
    const eps = max(float(0.006), radius.mul(0.02));
    const k = eps.mul(0.5);
    const kXyy = vec3(k, k.negate(), k.negate());
    const kYyx = vec3(k.negate(), k.negate(), k);
    const kYxy = vec3(k.negate(), k, k.negate());
    const kXxx = vec3(k, k, k);
    const grad = kXyy.mul(waterField(P.add(kXyy)).x)
      .add(kYyx.mul(waterField(P.add(kYyx)).x))
      .add(kYxy.mul(waterField(P.add(kYxy)).x))
      .add(kXxx.mul(waterField(P.add(kXxx)).x));
    const N = safeNorm(grad.negate()).toVar();

    If(u.uDetail.greaterThan(0.001), () => {
      const df = u.uNoiseFrequency.mul(4.5);
      const dts = u.uTime.mul(u.uFlow).mul(2.2);
      const de = float(0.05);
      const n0 = waterFbm(tubeCoord(ang, s.sub(dts), df));
      const na = waterFbm(tubeCoord(ang.add(de), s.sub(dts), df));
      const nb = waterFbm(tubeCoord(ang, s.add(de).sub(dts), df));
      const T = safeNorm(cross(N, vTangent).add(vec3(1e-5)));
      const B = cross(N, T);
      N.assign(safeNorm(N.sub(T.mul(na.sub(n0)).add(B.mul(nb.sub(n0))).mul(u.uDetail).mul(14.0))));
    });

    const V = rd.negate();
    const R = radius.mul(float(1.0).add(wave.mul(u.uWaveAmplitude).mul(0.25)));
    const across = cross(rd, vTangent);
    const sinA = length(across);
    const offAxis = select(
      sinA.greaterThan(1e-4),
      abs(dot(vCenter.sub(ro), across.div(max(sinA, float(1e-4))))),
      length(cross(vCenter.sub(ro), vTangent))
    );
    const chord = sqrt(max(R.mul(R).sub(offAxis.mul(offAxis)), float(0.0))).mul(2.0).div(max(sinA, float(0.2)));

    const ndv = max(dot(N, V), 0.0);
    const fres = clamp(float(0.02).add(safePow(float(1.0).sub(ndv), float(5.0)).mul(0.98)).mul(u.uFresnel), 0.0, 1.0);

    const refl = reflect(V.negate(), N).toVar();
    const envRaw = u.uEnvMap.sample(equirectUv(refl)).level(0).rgb.mul(u.uEnvIntensity);
    const env = max(envRaw, skyFloor(refl));

    const sunDot = max(dot(refl, u.uSunDir.negate()), 0.0);
    const glint = min(safePow(sunDot, float(220.0)).mul(u.uSpecular), float(3.0))
      .add(safePow(sunDot, float(18.0)).mul(u.uSpecular).mul(0.12));

    const depth = float(1.0).sub(exp(chord.negate().mul(u.uDepthDensity)));
    const ndl = dot(N, u.uSunDir.negate());
    const lit = float(0.45).add(clamp(ndl.mul(0.5).add(0.5), 0.0, 1.0).mul(0.55));
    const body = mix(u.uColorShallow, u.uColorDeep, depth).mul(lit)
      .add(u.uColorShallow.mul(0.2).mul(safePow(clamp(N.y, 0.0, 1.0), float(2.0))));

    const through = safePow(clamp(dot(V, safeNorm(u.uSunDir.add(N.mul(0.5))).negate()), 0.0, 1.0), float(3.0));
    const sss = u.uColorShallow.mul(u.uSunColor).mul(through).mul(exp(chord.negate().mul(0.6))).mul(u.uTranslucency);

    const speckle = waterFbm(tubeCoord(ang, s.sub(u.uTime.mul(u.uFlow).mul(1.6)), u.uNoiseFrequency.mul(4.5))).mul(0.72)
      .add(waterFbm(tubeCoord(ang, s.sub(u.uTime.mul(u.uFlow).mul(2.4)), u.uNoiseFrequency.mul(11.0))).mul(0.28));
    const crest = smoothstep(0.1, 0.8, wave).mul(smoothstep(-0.25, 0.55, N.y));
    const lip = smoothstep(0.55, 1.0, uCoord);
    const bias = clamp(crest.mul(0.9).add(lip.mul(0.4)).mul(u.uFoam), 0.0, 1.4);

    const threshold = mix(float(0.96), float(0.4), clamp(bias, 0.0, 1.0));
    const foamRaw = smoothstep(threshold, threshold.add(0.16), speckle);
    const foam = clamp(
      safePow(foamRaw, max(u.uFoamSharpness, float(0.2))).mul(clamp(bias.mul(1.5), 0.0, 1.0)),
      0.0,
      0.94
    );

    const thin = float(1.0).sub(smoothstep(0.0, max(u.uShredDepth, float(0.02)), chord));
    const shred = waterFbm(tubeCoord(ang, s.sub(u.uTime.mul(u.uFlow).mul(1.9)), u.uNoiseFrequency.mul(8.0)));
    const torn = thin.mul(u.uShred).mul(smoothstep(0.34, 0.62, float(1.0).sub(shred)));

    const color = mix(body, env.add(u.uSunColor.mul(glint)), fres)
      .add(sss)
      .toVar();
    color.assign(mix(color, u.uColorFoam.mul(mix(0.55, 1.0, lit)), foam));
    color.mulAssign(u.uGlow.mul(u.uGlobalGlow).mul(mix(0.7, 1.0, u.uShaderIntensity)));

    const contactFade = clamp(min(radius.mul(0.5), float(0.3)), 0.02, 0.3);
    const alpha = clamp(depth.mul(u.uTransparency).add(fres.mul(0.45)).add(foam.mul(0.9)), 0.0, 1.0)
      .mul(u.uOpacity)
      .mul(clamp(float(1.0).sub(torn), 0.0, 1.0))
      .mul(clamp(tScene.sub(t).div(contactFade), 0.0, 1.0));

    If(alpha.lessThan(0.004), () => {
      Discard();
    });

    return vec4(color, alpha);
  })();

  material.sync = () => {
    const c = settings.water;
    const g = settings.global;
    const e = settings.environment;

    u.uRadius.value = c.radius;
    u.uHeadSize.value = c.headSize;
    u.uCrest.value = c.crest;

    u.uWaveAmplitude.value = c.waveAmplitude * g.noiseStrength;
    u.uWaveFrequency.value = c.waveFrequency * g.noiseFrequency;
    u.uChop.value = c.chop * g.turbulence;
    u.uFlow.value = c.flowSpeed * g.noiseSpeed;
    u.uNoiseFrequency.value = c.noiseFrequency * g.noiseFrequency;
    u.uSwirl.value = c.swirl * g.turbulence;

    u.uColorDeep.value.copy(getColor(c.colorDeep));
    u.uColorShallow.value.copy(getColor(c.colorShallow));
    u.uColorFoam.value.copy(getColor(c.colorFoam));
    u.uDepthDensity.value = c.depthDensity;
    u.uTransparency.value = c.transparency;
    u.uFresnel.value = c.fresnel * g.fresnel;
    u.uEnvIntensity.value = c.envIntensity;
    u.uSpecular.value = c.specular;
    u.uTranslucency.value = c.translucency;
    u.uFoam.value = c.foam;
    u.uFoamSharpness.value = c.foamSharpness;

    u.uDetail.value = c.detail * g.noiseStrength;
    u.uStreamStretch.value = c.streamStretch;
    u.uCrestSharpness.value = c.crestSharpness * g.turbulence;
    u.uShred.value = c.shred;
    u.uShredDepth.value = c.shredDepth;
    u.uSkyColor.value.copy(getColor(e.hemiSkyColor));
    u.uSkyIntensity.value = c.skyReflection * e.hemiIntensity * 2.0;

    const cosE = Math.cos(e.sunElevation);
    _sunDir
      .set(-Math.cos(e.sunAzimuth) * cosE, -Math.sin(e.sunElevation), -Math.sin(e.sunAzimuth) * cosE)
      .normalize();
    u.uSunDir.value.copy(_sunDir);
    u.uSunColor.value.copy(getColor(e.sunColor)).multiplyScalar(Math.min(1.6, e.sunIntensity * 0.4));

    u.uGlow.value = c.glow;
    u.uOpacity.value = c.opacity * g.opacity;
    u.uSteps.value = c.volumeSteps;
  };

  return material;
}
