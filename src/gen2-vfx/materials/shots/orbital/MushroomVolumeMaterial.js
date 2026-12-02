import {
  CustomBlending,
  NoBlending,
  AddEquation,
  OneFactor,
  OneMinusSrcAlphaFactor,
  NormalBlending,
  BackSide,
  DoubleSide,
  Color,
  Vector2,
  Vector3,
  Data3DTexture,
  RGBAFormat,
  UnsignedByteType,
  LinearFilter,
  RepeatWrapping
} from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  Break,
  Continue,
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
  fract,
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
  screenUV,
  viewportCoordinate,
  positionGeometry,
  modelWorldMatrix,
  cameraViewMatrix,
  cameraProjectionMatrix,
  cameraPosition,
  orthographicDepthToViewZ
} from 'three/tsl';
import { frame } from '../../../core/FrameUniforms.js';
import { fbm3 } from '../../../shaders/tsl/noise.js';
import { rot2, softFade } from '../../../shaders/tsl/common.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { safeAtan2, safeNorm3, safePow } from '../../../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

/* ========================================================================== */
/* Precomputed Tileable 3D Cumulus Noise Volume (32^3 RGBA, singleton)        */
/*                                                                            */
/* Replaces hundreds of per-step Ashima 3D simplex evaluations with a single  */
/* hardware trilinear 3D texture fetch. Deterministic (independent of rng).   */
/*   R: smooth 1-octave noise in [0, 1] (shadow & macro modulation)           */
/*   G: 3-octave velvety cumulus billow matching original velvetyBillow()     */
/* ========================================================================== */

let _cachedNoise3D = null;

function _hashGrad3(ix, iy, iz, seed) {
  let n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  const idx = n & 15;
  switch (idx) {
    case 0: return [1, 1, 0];
    case 1: return [-1, 1, 0];
    case 2: return [1, -1, 0];
    case 3: return [-1, -1, 0];
    case 4: return [1, 0, 1];
    case 5: return [-1, 0, 1];
    case 6: return [1, 0, -1];
    case 7: return [-1, 0, -1];
    case 8: return [0, 1, 1];
    case 9: return [0, -1, 1];
    case 10: return [0, 1, -1];
    case 11: return [0, -1, -1];
    case 12: return [1, 1, 0];
    case 13: return [-1, 1, 0];
    case 14: return [0, -1, 1];
    default: return [0, -1, -1];
  }
}

function _fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function _smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function _periodicPerlin3(x, y, z, period, seed) {
  const fx = x * period;
  const fy = y * period;
  const fz = z * period;

  const ix0 = Math.floor(fx);
  const iy0 = Math.floor(fy);
  const iz0 = Math.floor(fz);

  const tx = fx - ix0;
  const ty = fy - iy0;
  const tz = fz - iz0;

  const u = _fade(tx);
  const v = _fade(ty);
  const w = _fade(tz);

  const x0 = ((ix0 % period) + period) % period;
  const y0 = ((iy0 % period) + period) % period;
  const z0 = ((iz0 % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const z1 = (z0 + 1) % period;

  const g000 = _hashGrad3(x0, y0, z0, seed);
  const g100 = _hashGrad3(x1, y0, z0, seed);
  const g010 = _hashGrad3(x0, y1, z0, seed);
  const g110 = _hashGrad3(x1, y1, z0, seed);
  const g001 = _hashGrad3(x0, y0, z1, seed);
  const g101 = _hashGrad3(x1, y0, z1, seed);
  const g011 = _hashGrad3(x0, y1, z1, seed);
  const g111 = _hashGrad3(x1, y1, z1, seed);

  const n000 = g000[0] * tx + g000[1] * ty + g000[2] * tz;
  const n100 = g100[0] * (tx - 1) + g100[1] * ty + g100[2] * tz;
  const n010 = g010[0] * tx + g010[1] * (ty - 1) + g010[2] * tz;
  const n110 = g110[0] * (tx - 1) + g110[1] * (ty - 1) + g110[2] * tz;
  const n001 = g001[0] * tx + g001[1] * ty + g001[2] * (tz - 1);
  const n101 = g101[0] * (tx - 1) + g101[1] * ty + g101[2] * (tz - 1);
  const n011 = g011[0] * tx + g011[1] * (ty - 1) + g011[2] * (tz - 1);
  const n111 = g111[0] * (tx - 1) + g111[1] * (ty - 1) + g111[2] * (tz - 1);

  const nx00 = n000 + u * (n100 - n000);
  const nx10 = n010 + u * (n110 - n010);
  const nx01 = n001 + u * (n101 - n001);
  const nx11 = n011 + u * (n111 - n011);

  const nxy0 = nx00 + v * (nx10 - nx00);
  const nxy1 = nx01 + v * (nx11 - nx01);

  return Math.max(-1, Math.min(1, (nxy0 + w * (nxy1 - nxy0)) * 1.18));
}

function getNoise3DTexture() {
  if (_cachedNoise3D) return _cachedNoise3D;

  const size = 32;
  const data = new Uint8Array(size * size * size * 4);
  let ptr = 0;

  for (let z = 0; z < size; z++) {
    const wz = z / size;
    for (let y = 0; y < size; y++) {
      const wy = y / size;
      for (let x = 0; x < size; x++) {
        const wx = x / size;

        const s1 = _periodicPerlin3(wx, wy, wz, 4, 11);
        const s2 = _periodicPerlin3(wx, wy, wz, 8, 37);

        const n1 = s1 * 0.5 + 0.5;
        const n2 = 1.0 - Math.abs(s2);
        const n2s = _smoothstep(0.08, 0.94, n2);
        const n2raw = s2 * 0.5 + 0.5;

        data[ptr++] = Math.max(0, Math.min(255, Math.round(n1 * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round(n2s * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round(n2raw * 255)));
        data[ptr++] = 255;
      }
    }
  }

  const tex = new Data3DTexture(data, size, size, size);
  tex.format = RGBAFormat;
  tex.type = UnsignedByteType;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.wrapR = RepeatWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  _cachedNoise3D = tex;
  return tex;
}

/* ========================================================================== */
/* Volumetric 3D Raymarched Mushroom Cloud (f18-f29+)                         */
/* ========================================================================== */

const gradient4 = /*@__PURE__*/ Fn(([c0, c1, c2, c3, t_in]) => {
  const t = clamp(float(t_in), 0.0, 1.0).toVar();
  const a = mix(vec3(c0), vec3(c1), smoothstep(0.0, 0.34, t));
  const b = mix(a, vec3(c2), smoothstep(0.30, 0.68, t));
  return mix(b, vec3(c3), smoothstep(0.64, 1.0, t));
});

const smin = /*@__PURE__*/ Fn(([a, b, k]) => {
  const h = clamp(
    float(0.5).add(float(0.5).mul(b.sub(a)).div(max(k, 1e-4))),
    0.0,
    1.0
  ).toVar();
  return mix(b, a, h).sub(k.mul(h).mul(float(1.0).sub(h)));
});

const intersectBox = /*@__PURE__*/ Fn(([ro, rd, bmin, bmax]) => {
  const safeRd = select(abs(rd).lessThan(1e-6), vec3(1e-6), rd);
  const invD = vec3(1.0).div(safeRd).toVar();
  const t0s = bmin.sub(ro).mul(invD).toVar();
  const t1s = bmax.sub(ro).mul(invD).toVar();
  const tsmaller = min(t0s, t1s).toVar();
  const tbigger = max(t0s, t1s).toVar();
  const tNear = max(max(tsmaller.x, tsmaller.y), tsmaller.z);
  const tFar = min(min(tbigger.x, tbigger.y), tbigger.z);
  return vec2(max(tNear, 0.0), tFar);
});

const mushroomShape = /*@__PURE__*/ Fn(([p_in, capY, capR, stemBaseR, stemTopR]) => {
  const p = vec3(p_in);
  const rXZ = length(p.xz).toVar();
  const cp = p.sub(vec3(0.0, capY, 0.0)).toVar();

  const dCapBound = length(cp).sub(capR.mul(1.22)).toVar();
  const dCap = dCapBound.toVar();

  If(dCapBound.lessThan(0.36), () => {
    const domeY = select(cp.y.greaterThan(0.0), float(0.54), float(0.36));
    const ep = vec3(
      cp.x.div(max(capR.mul(0.96), 0.15)),
      cp.y.div(max(capR.mul(domeY), 0.15)),
      cp.z.div(max(capR.mul(0.96), 0.15))
    );
    const dDome = length(ep).sub(1.0).mul(capR).mul(0.48);

    const ang = safeAtan2(cp.z, cp.x).toVar();
    const rimBulge = sin(ang.mul(6.0).add(0.4))
      .mul(0.11)
      .add(cos(ang.mul(4.0).sub(0.8)).mul(0.075));
    const rimYWave = sin(ang.mul(5.0).sub(0.5)).mul(0.06).mul(capR);
    const torQ = vec2(
      rXZ.sub(capR.mul(rimBulge.add(0.62))),
      cp.y.add(capR.mul(0.09)).add(rimYWave).mul(1.18)
    );
    const dTorus = length(torQ).sub(capR.mul(0.36));

    const dTop1 = length(cp.sub(vec3(capR.mul(-0.34), capR.mul(0.22), capR.mul(0.14)))).sub(
      capR.mul(0.42)
    );
    const dTop2 = length(cp.sub(vec3(capR.mul(0.36), capR.mul(0.20), capR.mul(-0.06)))).sub(
      capR.mul(0.41)
    );
    const dTop3 = length(cp.sub(vec3(float(0.0), capR.mul(0.32), capR.mul(-0.14)))).sub(
      capR.mul(0.39)
    );
    const dFront = length(cp.sub(vec3(capR.mul(-0.08), capR.mul(0.06), capR.mul(0.52)))).sub(
      capR.mul(0.37)
    );
    const dSideL = length(cp.sub(vec3(capR.mul(-0.70), capR.mul(-0.04), capR.mul(0.18)))).sub(
      capR.mul(0.37)
    );
    const dSideR = length(cp.sub(vec3(capR.mul(0.72), capR.mul(-0.02), capR.mul(0.12)))).sub(
      capR.mul(0.36)
    );

    dCap.assign(smin(dDome, dTorus, capR.mul(0.18)));
    dCap.assign(smin(dCap, dTop1, capR.mul(0.16)));
    dCap.assign(smin(dCap, dTop2, capR.mul(0.16)));
    dCap.assign(smin(dCap, dTop3, capR.mul(0.16)));
    dCap.assign(smin(dCap, dFront, capR.mul(0.16)));
    dCap.assign(smin(dCap, dSideL, capR.mul(0.15)));
    dCap.assign(smin(dCap, dSideR, capR.mul(0.15)));
  });

  const stemTop = capY.sub(capR.mul(0.06)).toVar();
  const hNorm = clamp(p.y.div(max(stemTop, 0.25)), 0.0, 1.0).toVar();
  const flare = safePow(float(1.0).sub(hNorm), 2.25);
  const neckFlare = smoothstep(0.76, 1.0, hNorm).mul(0.18).mul(capR);
  const stemR = mix(stemTopR, stemBaseR, flare).add(neckFlare);
  const dStem = max(rXZ.sub(stemR), max(p.y.negate().add(0.06), p.y.sub(stemTop)));

  return vec2(dCap, dStem);
});

export function createMushroomVolumeMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalMushroomVolume',
      transparent: false,
      depthWrite: false,
      depthTest: false,
      blending: NoBlending,
      side: BackSide
    },
    {
      uAge: 0,
      uGrowth: 0,
      uCool: 0,
      uStemCool: 0,
      uOpacity: 0,
      uIntensity: 1.0,
      uBoxMin: new Vector3(-3.8, 0.0, -3.8),
      uBoxMax: new Vector3(3.8, 5.4, 3.8),
      uCenter: new Vector3(0, 0, 0),
      uRayRes: new Vector2(480, 270),
      uNoise3D: getNoise3DTexture(),
      uColorHot: new Color('#ffeaad'),
      uColorFire: new Color('#e84a08'),
      uRetintFire: new Vector3(0, 1, 1),
      uColorSmokeLit: new Color('#626874'),
      uColorSmokeMid: new Color('#363943'),
      uColorSmokeDark: new Color('#191b22')
    },
    (u) => {
      const vWorldPos = varying(modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).xyz);

      // Explicit LOD 0 on 3D texture lookups so WGSL allows them inside divergent Loop/If branches.
      const velvetyBillow = Fn(([p_in]) => {
        const p = vec3(p_in);
        const t1 = u.uNoise3D.sample(p.mul(0.30)).level(0).rg;
        const n3 = u.uNoise3D.sample(p.mul(0.56).add(vec3(0.31, 0.17, 0.43))).level(0).b;
        return t1.x.mul(0.52).add(t1.y.mul(0.34)).add(n3.mul(0.14));
      });

      const sampleShadow = Fn(([p_in, capY, capR, stemBaseR, stemTopR, age]) => {
        const p = vec3(p_in);
        const out = float(0.0).toVar();

        If(p.y.greaterThanEqual(0.05).and(p.y.lessThanEqual(u.uBoxMax.y)), () => {
          const baseD = mushroomShape(p, capY, capR, stemBaseR, stemTopR).toVar();
          If(baseD.x.lessThanEqual(0.32).or(baseD.y.lessThanEqual(0.36)), () => {
            const n = u.uNoise3D
              .sample(p.mul(0.95).sub(vec3(0.0, age.mul(0.22), 0.0)).mul(0.30))
              .level(0).r;
            const capD = float(1.0).sub(
              smoothstep(-0.18, 0.14, baseD.x.sub(n.sub(0.48).mul(0.22)))
            );
            const stemD = float(1.0).sub(
              smoothstep(-0.20, 0.22, baseD.y.sub(n.sub(0.48).mul(0.18)))
            );
            out.assign(max(capD, stemD.mul(0.35)));
          });
        });

        return out;
      });

      const outputNode = Fn(() => {
        // Sample hardware DepthTexture unconditionally in uniform control flow ahead of Discard/If.
        const rawDepth = frame.uSceneDepth.sample(screenUV).toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));

        const ro = cameraPosition.sub(u.uCenter).toVar();
        const rd = safeNorm3(vWorldPos.sub(cameraPosition), vec3(0.0, 0.0, -1.0)).toVar();

        const bounds = intersectBox(ro, rd, u.uBoxMin, u.uBoxMax).toVar();
        const tNear = bounds.x.toVar();
        const tFar = bounds.y.toVar();
        Discard(tFar.lessThanEqual(tNear));

        const isMainPass = cameraPosition.y.greaterThan(0.0);
        If(isMainPass, () => {
          const sceneViewZ = orthographicDepthToViewZ(
            rawDepth,
            frame.uCameraNear,
            frame.uCameraFar
          );
          // -row2(viewMatrix) . rd == -(viewMatrix * vec4(rd, 0)).z
          const rdViewZ = cameraViewMatrix.mul(vec4(rd, 0.0)).z;
          const cosAng = max(rdViewZ.negate(), 0.08);
          const sceneDist = sceneViewZ.negate().div(cosAng);
          tFar.assign(min(tFar, sceneDist));
        });
        Discard(tFar.lessThanEqual(tNear));

        const g = clamp(u.uGrowth, 0.0, 1.0).toVar();
        const capY = mix(0.88, 3.00, safePow(g, 0.58)).toVar();
        const capR = mix(0.62, 2.15, safePow(g, 0.78)).toVar();
        const stemBaseR = mix(0.82, 1.08, g).toVar();
        const stemTopR = mix(0.32, 0.42, g).toVar();
        const stemTop = capY.sub(capR.mul(0.06)).toVar();

        const targetSteps = select(isMainPass, float(34.0), float(14.0));
        const maxItersF = select(isMainPass, float(42.0), float(16.0)).toVar();
        const marchLen = tFar.sub(tNear);
        const stepSize = marchLen.div(targetSteps).toVar();
        const ign = fract(
          float(52.9829189).mul(
            fract(dot(viewportCoordinate.xy, vec2(0.06711056, 0.00583715)))
          )
        );
        const t = tNear.add(stepSize.mul(ign)).toVar();

        const skyLightDir = safeNorm3(vec3(-0.32, 0.88, 0.35)).toVar();
        const craterPos = vec3(0.0, 0.16, 0.0);

        const capSigma = mix(3.8, 6.8, u.uCool).toVar();
        const stemSigma = mix(1.30, 2.35, u.uStemCool).toVar();
        const earlyCapFireBase = safePow(float(1.0).sub(u.uCool), 1.15).toVar();
        const stemFireCoolMul = float(1.0)
          .sub(smoothstep(0.70, 1.0, u.uStemCool).mul(0.82))
          .toVar();
        const hFireLo = mix(0.62, 0.08, u.uStemCool).toVar();
        const hFireHi = mix(1.08, 0.78, u.uStemCool).toVar();
        const hFireAmt = mix(0.20, 0.78, u.uStemCool).toVar();
        const craterBounceStrength = mix(1.05, 0.52, u.uCool)
          .mul(float(1.0).sub(smoothstep(0.72, 1.0, u.uStemCool).mul(0.78)))
          .toVar();
        const peachTint = mix(
          vec3(1.0),
          retint(
            vec3(1.08, 0.76, 0.64),
            vec3(u.uRetintFire.x, min(u.uRetintFire.y, 1.0), 1.0)
          ),
          float(1.0).sub(u.uCool).mul(0.65)
        ).toVar();
        const underLightTint = retint(vec3(0.98, 0.32, 0.08), u.uRetintFire).toVar();
        const fireStop0 = retint(vec3(0.48, 0.07, 0.02), u.uRetintFire).toVar();
        const fireStop2 = retint(vec3(1.25, 0.54, 0.14), u.uRetintFire).toVar();
        const stemEmitScale = mix(1.28, 0.78, u.uStemCool).toVar();

        const accumLight = vec3(0.0).toVar();
        const transmittance = float(1.0).toVar();

        Loop({ start: 0, end: 42, type: 'int', condition: '<', name: 'i' }, ({ i }) => {
          If(float(i).greaterThanEqual(maxItersF).or(t.greaterThanEqual(tFar)), () => {
            Break();
          });

          const p = ro.add(rd.mul(t)).toVar();
          const baseD = mushroomShape(p, capY, capR, stemBaseR, stemTopR).toVar();
          const dCap = baseD.x.toVar();
          const dStem = baseD.y.toVar();

          // Empty-space skipping: strictly conservative SDF jump, zero noise lookups
          const dMin = min(dCap, dStem);
          If(dCap.greaterThan(0.28).and(dStem.greaterThan(0.38).or(p.y.lessThan(0.03))), () => {
            t.addAssign(max(stepSize, dMin.sub(0.30).mul(0.62)));
            Continue();
          });

          const rXZ = length(p.xz).toVar();
          const capDens = float(0.0).toVar();
          const capBillow = float(0.5).toVar();
          If(dCap.lessThan(0.28), () => {
            const radialDir = select(
              rXZ.greaterThan(1e-4),
              p.xz.div(max(rXZ, 1e-4)),
              vec2(1.0, 0.0)
            );
            const capNP = p
              .mul(0.95)
              .sub(vec3(radialDir.x.mul(u.uAge).mul(0.14), u.uAge.mul(0.22), radialDir.y.mul(u.uAge).mul(0.14)));
            capBillow.assign(velvetyBillow(capNP.add(vec3(1.9, 2.4, 0.8))));
            const dCapDisp = dCap.sub(capBillow.sub(0.48).mul(capR.mul(0.10).add(0.14)));
            capDens.assign(float(1.0).sub(smoothstep(-0.12, 0.09, dCapDisp)));
          });

          const stemDens = float(0.0).toVar();
          const stemBillow = float(0.5).toVar();
          const hNorm = float(0.0).toVar();
          const flare = float(0.0).toVar();
          If(dStem.lessThan(0.38).and(p.y.greaterThan(0.03)), () => {
            hNorm.assign(clamp(p.y.div(max(stemTop, 0.25)), 0.0, 1.0));
            flare.assign(safePow(float(1.0).sub(hNorm), 2.25));
            const stemNP = vec3(p.x.mul(1.45), p.y.mul(0.95).sub(u.uAge.mul(2.15)), p.z.mul(1.45));
            stemBillow.assign(velvetyBillow(stemNP.add(vec3(5.2, 0.0, 8.7))));
            const dStemDisp = dStem.sub(stemBillow.sub(0.48).mul(flare.mul(0.16).add(0.20)));
            stemDens.assign(
              float(1.0)
                .sub(smoothstep(-0.18, 0.20, dStemDisp))
                .mul(smoothstep(0.03, 0.18, p.y))
            );
          });

          const dens = max(capDens, stemDens.mul(0.90)).toVar();

          If(dens.greaterThan(0.01), () => {
            const capM = clamp(
              capDens.div(max(capDens.add(stemDens.mul(0.42)).add(1e-4), 1e-4)),
              0.0,
              1.0
            ).toVar();
            const billow = mix(stemBillow, capBillow, capM);

            const earlyCapFire = float(0.0).toVar();
            If(capDens.greaterThan(0.001).and(earlyCapFireBase.greaterThan(0.002)), () => {
              const capUnderMask = float(1.0).sub(
                smoothstep(capY.sub(capR.mul(0.45)), capY.add(capR.mul(0.15)), p.y)
              );
              earlyCapFire.assign(
                earlyCapFireBase.mul(capDens).mul(capUnderMask.mul(0.36).add(0.76))
              );
            });

            const stemFire = float(0.0).toVar();
            If(stemDens.greaterThan(0.001), () => {
              const stemR = mix(stemTopR, stemBaseR, flare);
              const stemRadial = float(1.0).sub(
                smoothstep(0.0, max(stemR.mul(1.28), 1e-4), rXZ)
              );
              const flameRibbons = smoothstep(0.30, 0.82, stemBillow);
              const heightFireFade = float(1.0).sub(
                smoothstep(hFireLo, hFireHi, hNorm).mul(hFireAmt)
              );
              stemFire.assign(
                stemDens
                  .mul(flameRibbons.mul(0.56).add(0.36))
                  .mul(stemRadial.mul(0.52).add(0.48))
                  .mul(heightFireFade)
                  .mul(stemFireCoolMul)
              );
            });

            const fireW = clamp(max(earlyCapFire, stemFire), 0.0, 1.10).toVar();
            const sigmaT = mix(stemSigma, capSigma, capM).mul(u.uOpacity);

            const heightFrac = smoothstep(
              capY.sub(capR.mul(0.55)),
              capY.add(capR.mul(0.50)),
              p.y
            ).toVar();
            const underRegion = float(1.0).sub(
              smoothstep(capY.sub(capR.mul(0.54)), capY.sub(capR.mul(0.02)), p.y)
            );
            const bounceMask = mix(underRegion, float(1.0), float(1.0).sub(capM).mul(0.55));
            const bounceFactor = bounceMask.mul(craterBounceStrength).toVar();

            const Tsky = float(1.0).toVar();
            const underLight = vec3(0.0).toVar();

            If(isMainPass, () => {
              const occSky = sampleShadow(
                p.add(skyLightDir.mul(0.28)),
                capY,
                capR,
                stemBaseR,
                stemTopR,
                u.uAge
              )
                .mul(1.18)
                .add(
                  sampleShadow(
                    p.add(skyLightDir.mul(0.86)),
                    capY,
                    capR,
                    stemBaseR,
                    stemTopR,
                    u.uAge
                  ).mul(1.08)
                );
              Tsky.assign(exp(occSky.mul(-1.65)));

              If(bounceFactor.greaterThan(0.008), () => {
                const toCrater = craterPos.sub(p).toVar();
                const distCrater = length(toCrater).toVar();
                const dirCrater = toCrater.div(max(distCrater, 0.12));
                const occCrater = sampleShadow(
                  p.add(dirCrater.mul(0.40)),
                  capY,
                  capR,
                  stemBaseR,
                  stemTopR,
                  u.uAge
                ).mul(1.95);
                const Tcrater = exp(occCrater.mul(-2.35));
                const craterAtten = float(1.0).div(
                  distCrater.mul(distCrater).mul(0.34).add(1.15)
                );
                underLight.assign(
                  underLightTint.mul(Tcrater).mul(craterAtten).mul(bounceFactor)
                );
              });
            }).Else(() => {
              Tsky.assign(heightFrac.mul(0.78).add(0.22));
              If(bounceFactor.greaterThan(0.008), () => {
                const distCrater = length(craterPos.sub(p)).toVar();
                const craterAtten = float(1.0).div(
                  distCrater.mul(distCrater).mul(0.34).add(1.15)
                );
                underLight.assign(
                  underLightTint.mul(0.55).mul(craterAtten).mul(bounceFactor)
                );
              });
            });

            const creviceAO = mix(0.46, 1.0, smoothstep(0.18, 0.84, billow));
            const litFactor = clamp(
              Tsky.mul(creviceAO).mul(heightFrac.mul(0.64).add(0.36)),
              0.0,
              1.0
            ).toVar();
            const smokeCol0 = mix(
              u.uColorSmokeDark,
              u.uColorSmokeMid,
              smoothstep(0.0, 0.52, litFactor)
            );
            const smokeCol = mix(
              smokeCol0,
              u.uColorSmokeLit,
              smoothstep(0.42, 1.0, litFactor)
            ).add(vec3(0.055, 0.068, 0.095).mul(safePow(Tsky, 1.35)).mul(heightFrac).mul(u.uCool));

            const fireCol = gradient4(
              fireStop0,
              u.uColorFire,
              fireStop2,
              u.uColorHot,
              clamp(fireW, 0.0, 1.0)
            ).mul(peachTint);

            const fireEmit = smoothstep(0.10, 0.90, fireW)
              .mul(mix(stemEmitScale, float(0.96), capM))
              .mul(u.uIntensity);

            const litSmoke = smokeCol.add(underLight);
            const stepExt = dens.mul(sigmaT).mul(stepSize);
            const stepTrans = exp(stepExt.negate()).toVar();

            accumLight.addAssign(transmittance.mul(litSmoke).mul(float(1.0).sub(stepTrans)));
            accumLight.addAssign(
              transmittance
                .mul(fireCol)
                .mul(fireEmit)
                .mul(dens)
                .mul(stepSize)
                .mul(0.78)
                .mul(u.uOpacity)
            );

            transmittance.mulAssign(stepTrans);
            If(transmittance.lessThan(0.015), () => {
              transmittance.assign(0.0);
              Break();
            });
          });

          t.addAssign(stepSize);
        });

        const alpha = clamp(float(1.0).sub(transmittance), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.004).and(dot(accumLight, accumLight).lessThan(0.000016)));

        return vec4(accumLight.mul(u.uGlobalGlow), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* Upsample Composite Material for Reduced-Resolution Mushroom Volume         */
/* ========================================================================== */

export function createMushroomCompositeMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalMushroomComposite',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      side: BackSide
    },
    {
      tVolume: null,
      tVolumeRefl: null,
      uCompositeRes: new Vector2(960, 540),
      uOpacity: 0
    },
    (u) => {
      const outputNode = Fn(() => {
        // Sample both volume targets unconditionally before Discard for WGSL uniformity.
        // WebGPU screenUV is top-left [0, 1], matching both offscreen volume RenderTargets 1:1.
        const volMain = u.tVolume.sample(screenUV).toVar();
        const volRefl = u.tVolumeRefl.sample(screenUV).toVar();

        Discard(u.uOpacity.lessThanEqual(0.002));
        const vol = select(cameraPosition.y.greaterThanEqual(0.0), volMain, volRefl).toVar();
        Discard(vol.a.lessThan(0.004).and(dot(vol.rgb, vol.rgb).lessThan(0.000016)));
        return vol;
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* Soft Flanking Ground-Skirt Smoke Puffs                                     */
/* ========================================================================== */

export function createSkirtPuffMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'OrbitalSkirtPuff',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: 0,
      uSpread: 1.0,
      uOpacity: 0,
      uFireCool: 0,
      uRetintFire: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vLife = varyingProperty('float', 'vLife');
      const vSeed = varyingProperty('float', 'vSeed');
      const vDistCenter = varyingProperty('float', 'vDistCenter');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4').toVar();

        vUv.assign(uv());
        vSeed.assign(aParams.w);

        const age = u.uAge.sub(aParams.x).toVar();
        const t = age.div(max(aParams.y, 0.01)).toVar();
        vLife.assign(t);
        vDistCenter.assign(0.0);
        vWorldPos.assign(vec3(0.0));

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = float(0.95);
          const travel = float(1.0).sub(exp(k.negate().mul(age))).div(k);
          const pos = aStart.add(aVel.mul(travel.mul(u.uSpread))).toVar();
          pos.y.addAssign(sin(age.mul(1.3).add(aParams.w.mul(12.0))).mul(0.12).mul(t));
          vDistCenter.assign(length(pos.xz));

          const worldCenter = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
          vWorldPos.assign(worldCenter.xyz);

          const mvPos = cameraViewMatrix.mul(worldCenter).toVar();
          const size = aParams.z.mul(mix(0.68, 1.48, safePow(t, 0.65)));
          const spinDir = select(aParams.w.greaterThan(0.5), float(0.26), float(-0.26));
          const ang = aParams.w.mul(6.2831).add(age.mul(spinDir));
          const corner = rot2(ang).mul(positionGeometry.xy.mul(size));
          mvPos.xy.addAssign(corner);
          clipPos.assign(cameraProjectionMatrix.mul(mvPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        // Evaluate softFade unconditionally before Discard/If for WGSL uniform control flow.
        const depthFade = softFade(vWorldPos, 0.55).toVar();

        Discard(vLife.lessThan(0.0).or(vLife.greaterThan(1.0)).or(u.uOpacity.lessThanEqual(0.002)));

        const c = vUv.sub(0.5).mul(2.0).toVar();
        const d = length(c).toVar();
        Discard(d.greaterThan(1.0));

        const n = fbm3(vec3(c.mul(1.85), vSeed.mul(19.0).add(u.uTime.mul(0.20))));
        const puff = float(1.0).sub(smoothstep(0.16, 0.95, d.add(n.mul(0.34)))).toVar();

        const env = smoothstep(0.0, 0.14, vLife).mul(
          float(1.0).sub(smoothstep(0.58, 1.0, vLife))
        );
        const alpha = puff.mul(env).mul(0.25).mul(u.uOpacity).toVar();

        If(cameraPosition.y.greaterThan(0.0), () => {
          alpha.mulAssign(depthFade);
        });
        Discard(alpha.lessThan(0.004));

        const warmMask = float(1.0)
          .sub(smoothstep(1.0, 3.2, vDistCenter))
          .mul(float(1.0).sub(u.uFireCool.mul(0.68)));
        const innerLit = float(1.0).sub(smoothstep(-0.55, 0.75, c.y)).mul(warmMask);
        const grey = mix(
          vec3(0.15, 0.15, 0.19),
          vec3(0.35, 0.34, 0.39),
          puff.mul(c.y.negate().mul(0.55).add(0.45))
        );
        const warm = retint(vec3(0.68, 0.28, 0.12), u.uRetintFire);
        const col = mix(grey, warm, clamp(innerLit.mul(0.62), 0.0, 0.70));

        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}
