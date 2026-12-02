import {
  AdditiveBlending,
  Color,
  DoubleSide,
  FrontSide,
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
  frontFacing,
  length,
  max,
  min,
  mix,
  mod,
  select,
  sign,
  sin,
  smoothstep,
  sqrt,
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
import { fbm3, snoise3, snoise01 } from '../../../shaders/tsl/noise.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { safeAtan2, safeNorm2, safeNorm3, safePow, safeSqrt, sq } from '../../../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

function isDefaultRetint(k) {
  return k.x.equal(0.0).and(k.y.equal(1.0)).and(k.z.equal(1.0));
}

/* ========================================================================== */
/* 1. Lush Multi-Tongued Soul-Fire Shader (NormalBlending -> crisp & rich!)   */
/* ========================================================================== */

export function createSoulFireMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'BansheeSoulFire',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uRingRadius: 3.1,
      uHeightScale: 1.0,
      uWidthScale: 1.0,
      uSway: 1.0,
      uThinOut: 0.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uBlueShift: 0.0,
      uColorCore: new Color('#ecffff'),
      uColorTeal: new Color('#0ef5dc'),
      uColorDeep: new Color('#045c6e'),
      uColorBlue: new Color('#1492ff'),
      uSatTeal: new Color('#0ef5dc'),
      uSatDeep: new Color('#045c6e'),
      uSatBlue: new Color('#1492ff'),
      uRetintTeal: new Vector3(0, 1, 1),
      uRetintDeep: new Vector3(0, 1, 1),
      uRetintBlue: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vSeed = varyingProperty('float', 'vSeed');
      const vSpeed = varyingProperty('float', 'vSpeed');
      const vHero = varyingProperty('float', 'vHero');
      const vKeep = varyingProperty('float', 'vKeep');

      const vertexNode = Fn(() => {
        const aFlamePos = attribute('aFlamePos', 'vec4');
        const aFlameSeed = attribute('aFlameSeed', 'vec4');
        const uvIn = uv();

        const seed = aFlameSeed.x;
        const speed = aFlameSeed.y;
        const hero = aFlameSeed.w;
        const survive = mix(1.0, hero, u.uThinOut).toVar();

        vUv.assign(uvIn);
        vSeed.assign(seed);
        vSpeed.assign(speed);
        vHero.assign(hero);
        vKeep.assign(survive);

        const ang = aFlamePos.x;
        const r = max(0.08, u.uRingRadius.add(aFlamePos.y.mul(min(1.0, u.uRingRadius.mul(0.42)))));
        const center = vec3(cos(ang).mul(r), 0.012, sin(ang).mul(r));

        const rot = ang.add(aFlameSeed.z);
        const c = cos(rot);
        const s = sin(rot);

        const h = aFlamePos.z.mul(u.uHeightScale).mul(hero.mul(0.18).add(1.0)).mul(survive).toVar();
        const w = aFlamePos.w.mul(u.uWidthScale).mul(mix(1.0, 0.72, u.uThinOut));

        const pos = positionGeometry;
        const local = vec3(pos.x.mul(w), pos.y.mul(h), pos.z.mul(w)).toVar();

        const y2 = sq(uvIn.y);
        const waveX = sin(u.uTime.mul(speed.mul(4.8)).add(seed).add(uvIn.y.mul(4.2))).mul(0.22).mul(u.uSway);
        const waveZ = cos(u.uTime.mul(speed.mul(4.1)).add(seed.mul(1.7)).add(uvIn.y.mul(3.6))).mul(0.22).mul(u.uSway);

        const swayMul = y2.mul(h);
        const rotated = vec3(
          local.x.mul(c).sub(local.z.mul(s)).add(waveX.mul(swayMul)),
          local.y,
          local.x.mul(s).add(local.z.mul(c)).add(waveZ.mul(swayMul))
        );

        const worldPos = center.add(rotated);
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(worldPos, 1.0))));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(vKeep.lessThan(0.05)));

        const x = vUv.x.sub(0.5).mul(2.0).toVar();
        const y = vUv.y.toVar();
        const t = u.uTime.mul(vSpeed.mul(2.5)).toVar();

        const p1 = vec3(x.mul(1.95).add(vSeed.mul(0.27)), y.mul(2.25).sub(t.mul(1.55)), vSeed.mul(0.13));
        const p2 = vec3(x.mul(4.2).sub(vSeed.mul(0.19)), y.mul(5.2).sub(t.mul(2.95)), vSeed.mul(0.37).add(5.2));
        const n1 = fbm3(p1).toVar();
        const n2 = snoise3(p2).toVar();

        const sway = n1.mul(0.54).add(n2.mul(0.30)).mul(smoothstep(0.06, 0.88, y));
        const dx = abs(x.add(sway)).toVar();

        const baseRound = float(1.0).sub(smoothstep(0.0, 0.24, y));
        const basePinch = sq(baseRound).mul(0.34);
        const baseW = mix(0.76, 0.62, u.uBlueShift).sub(basePinch);
        const halfWidth = mix(baseW, 0.05, safePow(y, 0.72)).toVar();
        const sideMask = float(1.0).sub(smoothstep(halfWidth.mul(0.18), halfWidth.add(0.06), dx));

        const seedSign = sign(sin(vSeed)).toVar();
        const lick1X = abs(x.sub(seedSign.mul(0.32)).add(n1.mul(0.44)).add(n2.mul(0.16)));
        const lick1Hi = max(float(0.051), float(0.34).mul(float(1.0).sub(y.mul(0.78))));
        const lick1 = float(1.0)
          .sub(smoothstep(0.05, lick1Hi, lick1X))
          .mul(smoothstep(0.05, 0.18, y))
          .mul(float(1.0).sub(smoothstep(0.32, 0.74, y.add(n2.mul(0.22)))));

        const lick2X = abs(x.add(seedSign.mul(0.28)).add(n1.mul(0.38)).sub(n2.mul(0.18)));
        const lick2Hi = max(float(0.051), float(0.28).mul(float(1.0).sub(y.mul(0.80))));
        const lick2 = float(1.0)
          .sub(smoothstep(0.05, lick2Hi, lick2X))
          .mul(smoothstep(0.08, 0.24, y))
          .mul(float(1.0).sub(smoothstep(0.26, 0.62, y.sub(n1.mul(0.20)))));

        const ridge = float(1.0).sub(abs(n2)).toVar();
        const forks = float(0.44).add(n1.mul(0.66)).add(ridge.mul(0.48));
        const baseIn = smoothstep(0.0, 0.15, y.add(float(1.0).sub(abs(x)).mul(0.07)).add(n1.mul(0.06)));
        const topOut = float(1.0).sub(
          smoothstep(0.12, 1.0, y.add(n1.mul(0.44)).add(float(1.0).sub(ridge).mul(0.20)))
        );
        const mask = clamp(
          sideMask.mul(forks).add(lick1.mul(0.65)).add(lick2.mul(0.50)).mul(baseIn).mul(topOut).mul(1.46),
          0.0,
          1.0
        ).toVar();

        const alpha = smoothstep(0.22, 0.64, mask).toVar();
        Discard(alpha.lessThan(0.02));

        const coreHeat = smoothstep(0.82, 0.99, mask)
          .mul(exp(sq(dx).mul(-16.0)))
          .mul(smoothstep(0.04, 0.14, y))
          .mul(float(1.0).sub(smoothstep(0.10, 0.32, y)))
          .toVar();
        const midHeat = smoothstep(0.24, 0.68, mask);

        const satTeal = select(
          isDefaultRetint(u.uRetintTeal),
          vec3(0.0, u.uColorTeal.g.mul(1.02), u.uColorTeal.b.mul(1.12)),
          u.uSatTeal
        );
        const satDeep = select(
          isDefaultRetint(u.uRetintDeep),
          vec3(0.0, u.uColorDeep.g.mul(1.15), u.uColorDeep.b.mul(1.35)),
          u.uSatDeep
        );
        const satBlue = select(
          isDefaultRetint(u.uRetintBlue),
          vec3(0.0, u.uColorBlue.g.mul(0.92), u.uColorBlue.b.mul(1.15)),
          u.uSatBlue
        ).toVar();

        const mainHue = mix(satTeal, satBlue, u.uBlueShift);
        const edgeHue = mix(satDeep, satBlue.mul(0.22), u.uBlueShift);
        const coreHue = mix(u.uColorCore, retint(vec3(0.22, 0.86, 1.0), u.uRetintBlue), u.uBlueShift.mul(0.72));

        const col = mix(mix(edgeHue, mainHue, midHeat), coreHue, coreHeat.mul(0.92));

        const flicker = float(0.90).add(sin(u.uTime.mul(13.0).mul(vSpeed).add(vSeed.mul(2.9))).mul(0.10));
        const bodyHdr = mix(0.80, 0.96, u.uBlueShift);
        const hdr = mix(bodyHdr, 1.48, coreHeat).mul(flicker).mul(u.uIntensity);
        const capTeal = retint(vec3(0.80, 1.38, 1.34), vec3(u.uRetintTeal.x, min(u.uRetintTeal.y, 1.0), 1.0));
        const capBlue = retint(vec3(0.42, 1.10, 1.48), vec3(u.uRetintBlue.x, min(u.uRetintBlue.y, 1.0), 1.0));
        const cap = mix(capTeal, capBlue, u.uBlueShift);
        const finalCol = min(col.mul(hdr), cap);

        return vec4(finalCol, clamp(alpha.mul(u.uOpacity).mul(0.92), 0.0, 0.94));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Hooded Wraith Cloth Shader (sculpted gothic drapery + dark hood void)   */
/* ========================================================================== */

export function createWraithMaterial(seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'BansheeWraith',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uSeed: seed,
      uFlutter: 1.0,
      uTrailBend: 0.65,
      uTrailTwist: 0.2,
      uSideSwoop: 0.0,
      uHunch: 0.0,
      uArmReach: 0.0,
      uArmRaise: 0.0,
      uTrailVec: new Vector3(),
      uCurveVec: new Vector3(),
      uTrailDrop: 0.0,
      uOpacity: 0.0,
      uDissolve: 0.0,
      uFireGlow: 1.0,
      uVioletBoost: 1.0,
      uColorCloth: new Color('#7b98a4'),
      uColorRim: new Color('#2ae8d8'),
      uColorViolet: new Color('#7c1cf5'),
      uColorDark: new Color('#0c0218'),
      uSatRim: new Color('#2ae8d8'),
      uRetintCloth: new Vector3(0, 1, 1),
      uRetintRim: new Vector3(0, 1, 1)
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vMeta = varyingProperty('vec4', 'vMeta');
      const vLocalY = varyingProperty('float', 'vLocalY');

      const vertexNode = Fn(() => {
        const aMeta = attribute('aMeta', 'vec4');
        vMeta.assign(aMeta);

        const p = positionGeometry.toVar();
        const n = normalGeometry.toVar();

        const partId = aMeta.x;
        const clothW = aMeta.y;
        const phase = aMeta.z;
        const sideRaw = aMeta.w;
        const armW = abs(sideRaw).toVar();

        // 1. Expressive sleeve & hand articulation (hands & cuffs rotate identically -> zero detachment!)
        If(
          armW.greaterThan(0.02).and(
            abs(u.uArmReach).greaterThan(0.001).or(abs(u.uArmRaise).greaterThan(0.001))
          ),
          () => {
            const armSide = select(sideRaw.greaterThanEqual(0.0), float(1.0), float(-1.0)).toVar();
            const shPivot = vec3(armSide.mul(0.25), -0.04, 0.02).toVar();
            const rel = p.sub(shPivot).toVar();

            const pitchUp = u.uArmReach.mul(0.30).add(u.uArmRaise.mul(0.44)).mul(armW).toVar();
            const cp = cos(pitchUp).toVar();
            const sp = sin(pitchUp).toVar();
            const ry = rel.y.mul(cp).add(rel.z.mul(sp)).toVar();
            const rz = rel.y.negate().mul(sp).add(rel.z.mul(cp)).toVar();
            rel.y.assign(ry);
            rel.z.assign(rz);
            const ny = n.y.mul(cp).add(n.z.mul(sp)).toVar();
            const nz = n.y.negate().mul(sp).add(n.z.mul(cp)).toVar();
            n.y.assign(ny);
            n.z.assign(nz);

            const yawIn = u.uArmReach.mul(0.14).sub(u.uArmRaise.mul(0.08)).mul(armSide).mul(armW).toVar();
            const cy = cos(yawIn).toVar();
            const sy = sin(yawIn).toVar();
            const rx = rel.x.mul(cy).sub(rel.z.mul(sy)).toVar();
            const rz2 = rel.x.mul(sy).add(rel.z.mul(cy)).toVar();
            rel.x.assign(rx);
            rel.z.assign(rz2);
            const nx = n.x.mul(cy).sub(n.z.mul(sy)).toVar();
            const nz2 = n.x.mul(sy).add(n.z.mul(cy)).toVar();
            n.x.assign(nx);
            n.z.assign(nz2);

            rel.z.addAssign(armW.mul(u.uArmReach).mul(0.14));
            rel.y.addAssign(armW.mul(u.uArmRaise).mul(0.08));
            If(partId.lessThan(0.5).and(clothW.greaterThan(0.18)), () => {
              rel.y.subAssign(clothW.sub(0.18).mul(0.42).mul(u.uArmRaise));
            });

            p.assign(shPivot.add(rel));
          }
        );

        // 2. Forward hunch of hood & upper mantle during dive
        If(p.y.greaterThan(-0.18).and(abs(u.uHunch).greaterThan(0.001)), () => {
          const hMask = smoothstep(-0.18, 0.42, p.y);
          const ang = u.uHunch.mul(hMask).toVar();
          const ca = cos(ang).toVar();
          const sa = sin(ang).toVar();
          const py = p.y.mul(ca).sub(p.z.mul(sa)).toVar();
          const pz = p.y.mul(sa).add(p.z.mul(ca)).toVar();
          p.y.assign(py);
          p.z.assign(pz);
          const ny = n.y.mul(ca).sub(n.z.mul(sa)).toVar();
          const nz = n.y.mul(sa).add(n.z.mul(ca)).toVar();
          n.y.assign(ny);
          n.z.assign(nz);
        });

        // 3. Local cloak backward sweep & twist
        const isArmMask = smoothstep(0.18, 0.45, armW);
        const cloakW = mix(clothW, max(0.0, clothW.sub(0.16)).mul(0.45), isArmMask).toVar();
        const trailAmt = sq(cloakW).toVar();
        p.z.subAssign(trailAmt.mul(u.uTrailBend).mul(0.55));
        p.x.addAssign(
          trailAmt
            .mul(u.uSideSwoop)
            .mul(0.72)
            .add(sin(cloakW.mul(2.4).add(u.uTrailTwist)).mul(trailAmt).mul(u.uTrailTwist).mul(0.24))
        );

        // 4. Organic wind flutter
        If(clothW.greaterThan(0.16).and(partId.lessThan(0.5)), () => {
          const f1 = sin(
            u.uTime.mul(6.8).add(p.y.mul(4.2)).add(u.uSeed.mul(6.28)).add(phase.mul(3.14))
          ).toVar();
          const f2 = cos(
            u.uTime.mul(9.6).add(p.x.mul(4.8)).sub(p.y.mul(5.4)).add(u.uSeed.mul(4.1))
          ).toVar();
          const amp = max(0.0, clothW.sub(0.16))
            .mul(float(0.055).add(clothW.mul(0.105)))
            .mul(u.uFlutter)
            .toVar();
          p.x.addAssign(f1.mul(0.65).add(f2.mul(0.35)).mul(amp));
          p.z.addAssign(f2.mul(0.72).sub(f1.mul(0.28)).mul(amp));
          p.y.addAssign(f1.mul(amp).mul(0.26));
        });

        // 5. Upward wispy billow distortion as wraiths unravel & disperse into wisps
        If(u.uDissolve.greaterThan(0.01), () => {
          const d2 = sq(u.uDissolve).toVar();
          const swirl = sin(u.uTime.mul(6.5).add(p.y.mul(3.5)).add(u.uSeed.mul(9.0))).mul(0.38).mul(d2);
          p.x.addAssign(swirl);
          p.y.addAssign(d2.mul(float(0.30).add(clothW.mul(0.48))));
          p.z.addAssign(cos(u.uTime.mul(5.8).add(p.x.mul(3.2)).add(u.uSeed.mul(5.0))).mul(0.28).mul(d2));
        });

        vLocalY.assign(p.y);
        const world = modelWorldMatrix.mul(vec4(p, 1.0)).toVar();

        // 6. Strong WORLD-SPACE trailing cloth stretch along velocity + orbital vortex curve
        If(cloakW.greaterThan(0.01).and(partId.lessThan(0.5)), () => {
          const stripVar = float(0.84).add(phase.mul(0.34));
          const sPow = safePow(cloakW, 1.22);
          const cPow = trailAmt.mul(cloakW);
          const stretch = u.uTrailVec.mul(sPow).add(u.uCurveVec.mul(cPow)).mul(stripVar).toVar();
          stretch.y.addAssign(u.uTrailDrop.mul(trailAmt));

          const trailLen2 = dot(u.uTrailVec, u.uTrailVec).toVar();
          If(trailLen2.greaterThan(1e-4), () => {
            const tDir = u.uTrailVec.div(sqrt(max(trailLen2, 1e-4)));
            const wakeSide = safeNorm3(cross(tDir, vec3(0.0, 1.0, 0.0)));
            const wake = sin(
              u.uTime.mul(8.4).sub(cloakW.mul(5.4)).add(u.uSeed.mul(6.28)).add(phase.mul(4.5))
            );
            stretch.addAssign(wakeSide.mul(wake).mul(trailAmt).mul(0.20).mul(u.uFlutter));
          });

          world.xyz.addAssign(stretch);
        });

        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(n, 0.0)).xyz));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const partId = vMeta.x;
        const clothW = vMeta.y;
        const tatter = vMeta.z;

        const nCoord = vec3(
          vWorldPos.x.mul(2.4),
          vWorldPos.y.mul(0.85).sub(u.uTime.mul(1.1)),
          vWorldPos.z.mul(2.4)
        ).add(u.uSeed.mul(3.7));
        const n = fbm3(nCoord).mul(0.5).add(0.5).toVar();
        const fineN = snoise01(
          vec3(
            vWorldPos.x.mul(5.2),
            vWorldPos.y.mul(2.8).sub(u.uTime.mul(1.8)),
            vWorldPos.z.mul(5.2)
          ).add(u.uSeed)
        ).toVar();

        const dissolveField = n.mul(0.68).add(fineN.mul(0.32)).sub(clothW.mul(0.30)).toVar();
        const dCenter = u.uDissolve.mul(1.12).toVar();
        const dissolveMask = smoothstep(dCenter.sub(0.22), dCenter.add(0.14), dissolveField).toVar();
        Discard(u.uDissolve.greaterThan(0.005).and(dissolveMask.lessThan(0.02)));

        const dissolveEdge = select(
          u.uDissolve.greaterThan(0.01),
          float(1.0).sub(smoothstep(dCenter.sub(0.05), dCenter.add(0.22), dissolveField)).mul(dissolveMask),
          float(0.0)
        );

        const outCol = vec4(0.0).toVar();

        // Part 1: Pitch-black empty hood interior (pure abyss!)
        If(partId.greaterThan(0.5).and(partId.lessThan(1.5)), () => {
          outCol.assign(vec4(0.002, 0.003, 0.006, clamp(u.uOpacity.mul(dissolveMask), 0.0, 0.99)));
        }).Else(() => {
          const hemMask = float(1.0).toVar();
          If(clothW.greaterThan(0.60).and(partId.lessThan(0.5)), () => {
            const hp = smoothstep(0.60, 1.0, clothW).toVar();
            const shred = tatter.mul(0.55).add(n.mul(0.65));
            hemMask.assign(smoothstep(hp.mul(0.84).sub(0.14), hp.mul(0.84).add(0.12), shred));
            Discard(hemMask.lessThan(0.03));
          });

          const N = safeNorm3(select(frontFacing, vNormalW, vNormalW.negate())).toVar();
          const V = safeNorm3(cameraPosition.sub(vWorldPos));
          const ndv = clamp(dot(N, V), 0.0, 1.0);
          const fres = safePow(float(1.0).sub(ndv), 2.45).toVar();

          const keyDir = safeNorm3(vec3(0.18, 0.85, 0.48));
          const keyNdotL = clamp(dot(N, keyDir), 0.0, 1.0);
          const foldContrast = smoothstep(0.08, 0.84, keyNdotL);

          const fireDir = safeNorm3(vec3(vWorldPos.x.mul(-0.25), -1.0, vWorldPos.z.mul(-0.25)));
          const fireBounce = clamp(dot(N, fireDir), 0.0, 1.0).mul(exp(max(vWorldPos.y, 0.0).mul(-0.42)));

          const shadowCol = retint(vec3(0.015, 0.028, 0.042), u.uRetintCloth);
          const litCol = u.uColorCloth.mul(0.78);
          const baseCloth = mix(shadowCol, litCol, foldContrast.mul(float(0.82).add(fineN.mul(0.24)))).toVar();

          If(partId.greaterThan(1.5), () => {
            baseCloth.assign(mix(baseCloth, u.uColorRim.mul(0.48), 0.36));
          });

          const isBelowSleeves = float(1.0).sub(smoothstep(-0.78, -0.24, vLocalY)).toVar();
          const isArm = abs(vMeta.w).toVar();
          const innerHoodDark = select(
            frontFacing.not().and(vLocalY.greaterThan(-0.15)),
            float(0.88),
            float(0.0)
          ).toVar();
          const innerArmDark = select(
            frontFacing.not().and(isArm.greaterThan(0.5)),
            float(0.72),
            float(0.0)
          ).toVar();
          baseCloth.mulAssign(
            float(1.0).sub(innerHoodDark.mul(0.90)).mul(float(1.0).sub(innerArmDark.mul(0.62)))
          );

          const innerLower = select(frontFacing.not(), float(0.88), float(0.0))
            .mul(isBelowSleeves)
            .mul(float(1.0).sub(isArm))
            .toVar();
          const lowerHemViolet = smoothstep(0.42, 0.92, clothW)
            .mul(0.90)
            .mul(isBelowSleeves)
            .mul(float(1.0).sub(isArm))
            .toVar();
          const violetFactor = clamp(innerLower.add(lowerHemViolet).mul(u.uVioletBoost), 0.0, 0.95);
          const violetShade = mix(
            u.uColorDark,
            u.uColorViolet.mul(0.56),
            float(0.12).add(fres.mul(0.52)).add(n.mul(0.20))
          );
          const col = mix(baseCloth, violetShade, violetFactor).toVar();

          const satRim = select(
            isDefaultRetint(u.uRetintRim),
            vec3(0.0, u.uColorRim.g, u.uColorRim.b),
            u.uSatRim
          ).toVar();
          const bounceAtten = float(1.0).sub(innerHoodDark).mul(float(1.0).sub(innerArmDark.mul(0.78))).toVar();
          col.addAssign(satRim.mul(fireBounce).mul(0.36).mul(u.uFireGlow).mul(bounceAtten));
          col.addAssign(
            mix(
              satRim.mul(0.42),
              u.uColorViolet.mul(0.65),
              clamp(innerLower.mul(0.65).add(lowerHemViolet.mul(0.45)), 0.0, 1.0)
            )
              .mul(fres)
              .mul(float(0.28).add(u.uFireGlow.mul(0.18)))
              .mul(bounceAtten)
          );
          col.addAssign(mix(u.uColorViolet.mul(0.48), satRim.mul(0.36), 0.36).mul(dissolveEdge).mul(0.42));

          const tipAlpha = mix(0.97, 0.66, smoothstep(0.62, 1.0, clothW));
          const alpha = clamp(tipAlpha.mul(hemMask).mul(dissolveMask).mul(u.uOpacity), 0.0, 0.98);

          const wraithCap = retint(
            vec3(0.64, 0.76, 0.82),
            vec3(u.uRetintCloth.x, min(u.uRetintCloth.y, 1.0), 1.0)
          );
          outCol.assign(vec4(min(col, wraithCap), alpha));
        });

        return outCol;
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Bold Deep Violet-Black Cloth Ribbons (RibbonGeometry)                   */
/* ========================================================================== */

export function createVioletRibbonMaterial(seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'BansheeVioletRibbon',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uSeed: seed,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uDissolve: 0.0,
      uColorViolet: new Color('#7c1cf5'),
      uColorDark: new Color('#0c0218'),
      uColorTeal: new Color('#26e8d4'),
      uRetintViolet: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varying(uv());

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const across = abs(vUv.y.sub(0.5)).mul(2.0).toVar();
        const flow = vUv.x.mul(3.8).sub(u.uTime.mul(2.0)).add(u.uSeed.mul(5.3)).toVar();
        const n1 = fbm3(vec3(flow, vUv.y.mul(2.2), u.uSeed.mul(1.9))).mul(0.5).add(0.5).toVar();
        const n2 = snoise01(vec3(flow.mul(2.2), vUv.y.mul(4.5), u.uSeed.add(3.1))).toVar();

        const edgeLimit = mix(0.94, 0.20, safePow(vUv.x, 1.15))
          .sub(float(1.0).sub(n1).mul(0.16).mul(vUv.x))
          .toVar();
        const widthMask = float(1.0).sub(smoothstep(edgeLimit.sub(0.14), edgeLimit.add(0.02), across));
        const headFade = smoothstep(0.0, 0.05, vUv.x);
        const tailFade = float(1.0).sub(smoothstep(0.62, 1.0, vUv.x.add(float(1.0).sub(n1).mul(0.20))));

        const dissolveMask = smoothstep(
          u.uDissolve.sub(0.16),
          u.uDissolve.add(0.12),
          n1.mul(0.72).add(n2.mul(0.28))
        );
        const alpha = widthMask.mul(headFade).mul(tailFade).mul(dissolveMask).mul(u.uOpacity).toVar();
        Discard(alpha.lessThan(0.015));

        const outerRim = smoothstep(0.50, 0.88, across).mul(float(0.68).add(n2.mul(0.32)));
        const silkStreak = safePow(
          float(0.5).add(sin(vUv.y.mul(14.0).add(n1.mul(3.6)).add(u.uSeed.mul(6.0))).mul(0.5)),
          3.0
        ).mul(0.28);
        const deepCore = mix(u.uColorDark, u.uColorViolet.mul(0.16), float(0.18).add(n1.mul(0.22)));
        const rimViolet = u.uColorViolet.mul(float(0.78).add(n2.mul(0.28)));
        const col0 = mix(deepCore, rimViolet, clamp(outerRim.mul(0.88).add(silkStreak), 0.0, 0.92)).mul(
          float(0.85).add(u.uIntensity.mul(0.24))
        );
        const col = mix(col0, u.uColorTeal.mul(0.14), float(1.0).sub(smoothstep(0.0, 0.10, vUv.x)).mul(0.14));

        const ribCap = retint(
          vec3(0.46, 0.10, 0.78),
          vec3(u.uRetintViolet.x, min(u.uRetintViolet.y, 1.0), 1.0)
        );
        return vec4(min(col, ribCap), clamp(alpha.mul(0.94), 0.0, 0.96));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Sonic Floor Shockwave Ring + Distortion Proxy (f15-f23)                 */
/* ========================================================================== */

export function createFloorShockwaveMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'BansheeFloorShockwave',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uRadius: 0.1,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uProgress: 0.0,
      uColorCore: new Color('#e4faff'),
      uColorTeal: new Color('#1fd0cc'),
      uRetintCore: new Vector3(0, 1, 1),
      uRetintTeal: new Vector3(0, 1, 1)
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002).or(u.uRadius.lessThanEqual(0.05)));

        const r = length(vLocalXZ).toVar();
        const normR = r.div(max(u.uRadius, 0.05)).toVar();
        Discard(normR.greaterThan(1.22));

        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x).toVar();
        const warp = snoise3(vec3(cos(ang).mul(2.2), sin(ang).mul(2.2), u.uTime.mul(1.1))).mul(0.012);
        const nr = normR.add(warp).toVar();

        const rimWidth = mix(0.036, 0.017, u.uProgress);
        const outerRim = exp(sq(abs(nr.sub(1.0)).div(max(rimWidth, 0.008))).negate()).toVar();
        const innerEcho = exp(sq(abs(nr.sub(0.942)).div(0.018)).negate()).mul(0.18);

        const dir = vLocalXZ.div(max(r, 1e-4));
        const waveWarp = fbm3(vec3(dir.mul(2.4), r.mul(0.24).sub(u.uTime.mul(1.35)))).toVar();
        const rayAng = ang.add(waveWarp.mul(0.32)).toVar();
        const c1 = float(1.0).sub(abs(sin(rayAng.mul(8.0).add(waveWarp.mul(2.1)))));
        const c2 = float(1.0).sub(abs(sin(rayAng.mul(14.0).sub(waveWarp.mul(2.4)).add(0.9))));
        const caustics = safePow(c1, 6.2).mul(0.68).add(safePow(c2, 8.6).mul(0.32));
        const radialRipple = float(0.76).add(
          sin(nr.mul(18.0).sub(u.uTime.mul(3.8)).add(waveWarp.mul(2.0))).mul(0.24)
        );
        const wakeBand = smoothstep(0.26, 0.54, nr).mul(float(1.0).sub(smoothstep(0.97, 1.03, nr)));
        const causticMask = caustics.mul(wakeBand).mul(radialRipple).toVar();

        const sheenStrength = mix(0.11, 0.022, smoothstep(0.16, 0.54, u.uProgress));
        const discSheen = smoothstep(0.24, 0.94, nr)
          .mul(float(1.0).sub(smoothstep(0.98, 1.03, nr)))
          .mul(sheenStrength);

        const shape = outerRim.mul(0.98).add(innerEcho).add(causticMask.mul(0.86)).add(discSheen).toVar();
        Discard(shape.lessThan(0.005));

        const translucentTeal = retint(vec3(0.08, 0.58, 0.60), u.uRetintTeal);
        const rimTint = retint(vec3(0.38, 0.82, 0.84), u.uRetintCore);
        const rimMix = clamp(outerRim.mul(0.84).add(causticMask.mul(0.36)), 0.0, 1.0);
        const stageGain = mix(0.96, 0.62, smoothstep(0.20, 0.56, u.uProgress));
        const col0 = mix(translucentTeal, rimTint, rimMix).mul(shape).mul(u.uIntensity).mul(stageGain);

        const shockCap = retint(
          vec3(0.38, 0.74, 0.76),
          vec3(u.uRetintTeal.x, min(u.uRetintTeal.y, 1.0), 1.0)
        );
        const col = min(col0, shockCap);
        const alphaScale = mix(0.64, 0.46, smoothstep(0.20, 0.56, u.uProgress));
        const alpha = clamp(shape.mul(u.uOpacity).mul(alphaScale), 0.0, 0.58);
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

export function createFloorDistortionMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'BansheeFloorDistortion',
      // WebGLRenderer (default premultipliedAlpha=true) clears distortionTarget to (0, 0, 0, 0)
      // when given setClearColor((0.5, 0.5, 0), 0), so NormalBlending writes
      // (offset * alpha, strength * alpha, alpha). WebGPURenderer (alpha=false) preserves
      // (0.5, 0.5, 0, 0), which adds +0.5 * (1 - alpha) to RG and shifts the whole disc.
      // Writing the premultiplied result without blending matches WebGL 1:1.
      transparent: false,
      depthWrite: false,
      depthTest: true,
      side: DoubleSide
    },
    {
      uRadius: 0.1,
      uStrength: 0.0
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uStrength.lessThanEqual(0.002).or(u.uRadius.lessThanEqual(0.05)));

        const r = length(vLocalXZ);
        const nr = r.div(max(u.uRadius, 0.05)).toVar();
        // Preserve GLSL `exp(-safePow((nr - 0.97) / 0.13, 2.0))` where negative inner values clamp to 1e-6 (band ~= 1).
        const band = exp(safePow(nr.sub(0.97).div(0.13), 2.0).negate()).toVar();
        Discard(band.lessThan(0.01));

        const radDir = safeNorm2(vLocalXZ);
        const ripple = sin(nr.mul(16.0).sub(u.uTime.mul(11.0))).mul(0.35).add(0.65);
        const offset = clamp(radDir.mul(ripple).mul(0.42).add(0.5), vec2(0.0), vec2(1.0));
        const strength = clamp(u.uStrength, 0.0, 1.0);
        const alpha = clamp(band.mul(u.uStrength), 0.0, 1.0).toVar();
        return vec4(offset.mul(alpha), strength.mul(alpha), alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Vertical Teal Soul Column (tether to feet + fluted aurora curtains)     */
/* ========================================================================== */

export function createSoulColumnMaterial(isCore = false) {
  return createUniformNodeMaterial(
    {
      name: isCore ? 'BansheeSoulColumnCore' : 'BansheeSoulColumnCurtain',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: FrontSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uIsCore: isCore ? 1.0 : 0.0,
      uTopHeight: 12.0,
      uColorCore: new Color('#e6ffff'),
      uColorTeal: new Color('#14e6d2'),
      uRetintTeal: new Vector3(0, 1, 1)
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
        vViewDir.assign(safeNorm3(cameraPosition.sub(world.xyz)));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const ndv = clamp(abs(dot(safeNorm3(vNormalW), safeNorm3(vViewDir))), 0.0, 1.0).toVar();
        const ang = vUv.x.mul(6.2831853).toVar();

        const n1 = snoise01(vec3(cos(ang).mul(2.4), sin(ang).mul(2.4), vWorldY.mul(0.45).sub(u.uTime.mul(2.6)))).toVar();
        const n2 = snoise01(vec3(cos(ang).mul(5.0), sin(ang).mul(5.0), vWorldY.mul(0.9).sub(u.uTime.mul(4.0))));

        const footFade = smoothstep(0.0, 0.20, vWorldY).toVar();
        const topH = max(u.uTopHeight, 0.01).toVar();
        const topFade = float(1.0).sub(smoothstep(topH.mul(0.72), topH, vWorldY)).toVar();

        const col = vec3(0.0).toVar();
        const alpha = float(0.0).toVar();

        If(u.uIsCore.greaterThan(0.5), () => {
          const core = safePow(ndv, 1.75).toVar();
          const streak = float(0.80).add(n1.mul(0.30));
          const baseCol = mix(u.uColorTeal.mul(0.92), u.uColorCore, smoothstep(0.32, 0.86, core));
          const baseHot = exp(vWorldY.mul(-0.85)).mul(0.38);
          col.assign(baseCol.mul(float(0.94).add(baseHot)).mul(streak).mul(u.uIntensity));
          alpha.assign(core.mul(footFade).mul(topFade).mul(u.uOpacity).mul(0.94));
        }).Else(() => {
          const flutes = safePow(float(0.5).add(sin(ang.mul(7.0).add(n1.mul(1.4))).mul(0.5)), 1.8)
            .mul(0.78)
            .add(safePow(float(0.5).add(sin(ang.mul(13.0).sub(n2.mul(1.7))).mul(0.5)), 2.4).mul(0.50));
          const edgeSoft = safePow(ndv, 1.25);
          const curtain = edgeSoft.mul(float(0.22).add(flutes.mul(0.92))).mul(float(0.76).add(n1.mul(0.32))).toVar();
          col.assign(
            mix(u.uColorTeal.mul(0.68), u.uColorCore.mul(0.82), smoothstep(0.68, 1.0, curtain).mul(0.38))
              .mul(u.uIntensity)
              .mul(0.78)
          );
          alpha.assign(clamp(curtain.mul(0.54).mul(footFade).mul(topFade).mul(u.uOpacity), 0.0, 0.72));
        });

        Discard(alpha.lessThan(0.005));
        const colCap = retint(
          vec3(1.18, 1.44, 1.44),
          vec3(u.uRetintTeal.x, min(u.uRetintTeal.y, 1.0), 1.0)
        );
        return vec4(min(col, colCap), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 6. Ascending Glowing Spirit Shader (luminous translucent ghost silhouette) */
/* ========================================================================== */

export function createSpiritMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'BansheeSpirit',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uArmSpread: 0.0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uDissolve: 0.0,
      uColorCore: new Color('#e2fffc'),
      uColorRim: new Color('#2af8e4'),
      uRetintRim: new Vector3(0, 1, 1)
    },
    (u) => {
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vLocalY = varyingProperty('float', 'vLocalY');

      const vertexNode = Fn(() => {
        const aMeta = attribute('aMeta', 'vec4');
        const p = positionGeometry.toVar();
        const n = normalGeometry.toVar();

        const side = aMeta.x;
        const weight = aMeta.y;

        If(abs(side).greaterThan(0.5).and(weight.greaterThan(0.001)), () => {
          const pivot = aMeta.zw.toVar();
          const spreadAngle = u.uArmSpread.mul(1.06).mul(weight);
          const a = side.mul(spreadAngle).toVar();
          const ca = cos(a).toVar();
          const sa = sin(a).toVar();
          const rel = p.xy.sub(pivot).toVar();
          const px = pivot.x.add(rel.x.mul(ca).sub(rel.y.mul(sa))).toVar();
          const py = pivot.y.add(rel.x.mul(sa).add(rel.y.mul(ca))).toVar();
          p.x.assign(px);
          p.y.assign(py);
          const nx = n.x.mul(ca).sub(n.y.mul(sa)).toVar();
          const ny = n.x.mul(sa).add(n.y.mul(ca)).toVar();
          n.x.assign(nx);
          n.y.assign(ny);
        });

        p.x.addAssign(sin(u.uTime.mul(3.0).add(p.y.mul(3.6))).mul(0.006));

        vLocalY.assign(p.y);
        const world = modelWorldMatrix.mul(vec4(p, 1.0)).toVar();
        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(n, 0.0)).xyz));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(world));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const N = safeNorm3(vNormalW);
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        const ndv = clamp(abs(dot(N, V)), 0.0, 1.0).toVar();

        const rim = safePow(float(1.0).sub(ndv), 1.65).toVar();
        const body = safePow(ndv, 0.75);

        const wisp = fbm3(
          vec3(vWorldPos.x.mul(2.5), vWorldPos.y.mul(2.2).sub(u.uTime.mul(2.2)), vWorldPos.z.mul(2.5))
        )
          .mul(0.5)
          .add(0.5)
          .toVar();
        const heightBias = clamp(vLocalY.div(1.78), 0.0, 1.0);

        const dissolveField = wisp.mul(0.58).add(heightBias.mul(0.36)).add(rim.mul(0.38));
        const dCenter = u.uDissolve.mul(1.18).toVar();
        const dMask = smoothstep(dCenter.sub(0.14), dCenter.add(0.08), dissolveField).toVar();
        Discard(u.uDissolve.greaterThan(0.01).and(dMask.lessThan(0.02)));

        const innerCol = mix(
          u.uColorRim.mul(0.76),
          u.uColorCore.mul(1.05),
          float(0.65).mul(float(1.0).sub(u.uDissolve.mul(0.80)))
        );
        const rimCol = mix(u.uColorCore.mul(1.55), u.uColorRim.mul(1.22), u.uDissolve.mul(0.72));
        const col = mix(innerCol, rimCol, clamp(rim.mul(0.95), 0.0, 1.0))
          .mul(float(0.90).add(wisp.mul(0.20)))
          .mul(u.uIntensity);

        const alpha = clamp(body.mul(0.44).add(rim.mul(0.94)).mul(dMask).mul(u.uOpacity), 0.0, 0.96);
        const spCap = retint(
          vec3(1.52, 1.72, 1.72),
          vec3(u.uRetintRim.x, min(u.uRetintRim.y, 1.0), 1.0)
        );
        return vec4(min(col, spCap), alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 7. Floor Reflection Pool + Cold Blue Grave Embers Ring (f01-f29+)          */
/* ========================================================================== */

export function createFloorGlowAndEmbersMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'BansheeFloorGlowAndEmbers',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uRingRadius: 3.1,
      uFirePool: 0.0,
      uCorePool: 0.0,
      uEmberAmount: 0.0,
      uOpacity: 1.0,
      uColorTeal: new Color('#0ef5dc'),
      uColorCore: new Color('#dffeff'),
      uColorBlue: new Color('#1492ff'),
      uSatTeal: new Color('#0ef5dc'),
      uSatBlue: new Color('#1492ff'),
      uRetintTeal: new Vector3(0, 1, 1),
      uRetintBlue: new Vector3(0, 1, 1)
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const r = length(vLocalXZ).toVar();
        const col = vec3(0.0).toVar();
        const alpha = float(0.0).toVar();

        const satTeal = select(
          isDefaultRetint(u.uRetintTeal),
          vec3(u.uColorTeal.r.mul(0.18), u.uColorTeal.g, u.uColorTeal.b),
          u.uSatTeal
        ).toVar();
        const satBlue = select(
          isDefaultRetint(u.uRetintBlue),
          vec3(u.uColorBlue.r.mul(0.24), u.uColorBlue.g, u.uColorBlue.b),
          u.uSatBlue
        ).toVar();

        If(u.uFirePool.greaterThan(0.002), () => {
          const ringR = max(u.uRingRadius, 0.0).toVar();
          const dr = abs(r.sub(u.uRingRadius));
          const ringBand = exp(sq(dr.div(0.85)).negate());
          const innerWash = float(1.0).sub(smoothstep(ringR.mul(0.55), ringR.add(1.35), r)).mul(0.30);
          const n = snoise01(vec3(vLocalXZ.mul(1.15), u.uTime.mul(1.8)));
          const pool = ringBand.mul(float(0.68).add(n.mul(0.42))).add(innerWash).mul(u.uFirePool).toVar();
          col.addAssign(satTeal.mul(pool).mul(0.62));
          alpha.addAssign(pool.mul(0.44));
        });

        If(u.uCorePool.greaterThan(0.002), () => {
          const coreGlow = exp(sq(r.div(1.45)).negate()).mul(u.uCorePool).toVar();
          const coreHot = exp(sq(r.div(0.50)).negate()).mul(u.uCorePool);
          col.addAssign(satTeal.mul(coreGlow).mul(0.56).add(u.uColorCore.mul(coreHot).mul(0.16)));
          alpha.addAssign(coreGlow.mul(0.48));
        });

        If(u.uEmberAmount.greaterThan(0.002), () => {
          const dr = abs(r.sub(u.uRingRadius));
          const band = exp(sq(dr.div(0.52)).negate()).toVar();
          const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x);
          const n1 = fbm3(vec3(vLocalXZ.mul(1.55), u.uTime.mul(0.35))).mul(0.5).add(0.5).toVar();
          const n2 = snoise01(vec3(vLocalXZ.mul(3.8), u.uTime.mul(1.1).add(9.2)));
          const patches = smoothstep(0.44, 0.78, n1).mul(band);
          const coals = safePow(n2, 4.4).mul(band).mul(1.45);
          const pulse = float(0.84).add(sin(u.uTime.mul(4.2).add(ang.mul(3.0)).add(n1.mul(5.0))).mul(0.16));

          const eVal = patches.mul(0.84).add(coals.mul(0.88)).mul(pulse).mul(u.uEmberAmount).toVar();
          const eCol = mix(
            satBlue.mul(0.90),
            retint(vec3(0.14, 0.82, 1.0), u.uRetintBlue),
            smoothstep(0.48, 1.05, eVal)
          );
          col.addAssign(eCol.mul(eVal).mul(0.82));
          alpha.addAssign(eVal.mul(0.68));
        });

        Discard(alpha.lessThan(0.004));
        const capF = retint(
          vec3(0.28, 0.86, 1.02),
          vec3(u.uRetintTeal.x, min(u.uRetintTeal.y, 1.0), 1.0)
        );
        const capE = retint(
          vec3(0.28, 0.86, 1.02),
          vec3(u.uRetintBlue.x, min(u.uRetintBlue.y, 1.0), 1.0)
        );
        const capMix = clamp(
          u.uEmberAmount.div(max(u.uFirePool.add(u.uCorePool).add(u.uEmberAmount), 1e-4)),
          0.0,
          1.0
        );
        return vec4(min(col, mix(capF, capE, capMix)), clamp(alpha.mul(u.uOpacity), 0.0, 0.82));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Curved Cyan Spirit Energy Tendrils (open sweeping crescent wisps)       */
/* ========================================================================== */

export function createSpiritTendrilMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'BansheeSpiritTendril',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uOpacity: 0.0,
      uColorCore: new Color('#e6ffff'),
      uColorTeal: new Color('#1df0d8'),
      uRetintTeal: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varying(uv());

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.002));

        const across = abs(vUv.y.sub(0.5)).mul(2.0);
        const core = exp(sq(across).mul(-7.0)).toVar();
        const ends = smoothstep(0.0, 0.14, vUv.x).mul(float(1.0).sub(smoothstep(0.65, 1.0, vUv.x)));
        const pulse = float(0.86).add(sin(vUv.x.mul(8.0).sub(u.uTime.mul(6.0))).mul(0.14));
        const a = core.mul(ends).mul(pulse).mul(u.uOpacity).toVar();
        Discard(a.lessThan(0.01));

        const col = mix(u.uColorTeal.mul(0.9), u.uColorCore, smoothstep(0.45, 0.95, core));
        const tCap = retint(
          vec3(1.15, 1.36, 1.36),
          vec3(u.uRetintTeal.x, min(u.uRetintTeal.y, 1.0), 1.0)
        );
        return vec4(min(col.mul(1.12), tCap), clamp(a, 0.0, 0.88));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. GPU-Analytic Rising Soul Motes, Grave Embers & Violet Smoke Puffs       */
/* ========================================================================== */

export function createMoteCloudMaterial({
  gravity = 0.18,
  drag = 0.42,
  swirl = 0.24,
  loop = 0.0,
  softSmoke = 0.0,
  colorCore = '#e6ffff',
  colorMid = '#1cb8ff'
} = {}) {
  return createUniformNodeMaterial(
    {
      name: softSmoke > 0.5 ? 'BansheeVioletSmoke' : 'BansheeMoteCloud',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: softSmoke > 0.5 ? NormalBlending : AdditiveBlending,
      side: DoubleSide,
      forceSinglePass: true
    },
    {
      uAge: 0,
      uGravity: gravity,
      uDrag: drag,
      uSwirl: swirl,
      uSizeScale: 1.0,
      uLoop: loop,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uSoftSmoke: softSmoke,
      uColorCore: new Color(colorCore),
      uColorMid: new Color(colorMid),
      uRetintMid: new Vector3(0, 1, 1)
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
        const seed = aParams.w.toVar();
        vSeed.assign(seed);

        const lifeDur = max(aParams.y, 0.05).toVar();
        const age = u.uAge.sub(aParams.x).toVar();
        If(u.uLoop.greaterThan(0.5).and(age.greaterThanEqual(0.0)), () => {
          age.assign(mod(age, lifeDur));
        });

        const t = age.div(lifeDur).toVar();
        vLife.assign(t);

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
          const k = max(u.uDrag, 0.01).toVar();
          const travel = float(1.0).sub(exp(k.negate().mul(age))).div(k);
          const pos = aStart
            .add(aVel.mul(travel))
            .add(vec3(0.0, u.uGravity.mul(0.5).mul(sq(age)), 0.0))
            .toVar();

          const ang = age.mul(float(1.1).add(seed.mul(1.4))).add(seed.mul(6.2831)).toVar();
          const drift = u.uSwirl.mul(age).toVar();
          pos.x.addAssign(cos(ang).mul(drift));
          pos.z.addAssign(sin(ang).mul(drift));

          const mvPos = cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(pos, 1.0))).toVar();
          const sizeEnv = smoothstep(0.0, 0.14, t).mul(float(1.0).sub(smoothstep(0.62, 1.0, t).mul(0.65)));
          const sz = aParams.z.mul(u.uSizeScale).mul(sizeEnv);
          mvPos.xy.addAssign(positionGeometry.xy.mul(sz));
          clipPos.assign(cameraProjectionMatrix.mul(mvPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vLife.lessThan(0.0).or(vLife.greaterThan(1.0)).or(u.uOpacity.lessThanEqual(0.002)));

        const c = vUv.sub(0.5).mul(2.0);
        const d2 = dot(c, c).toVar();
        Discard(d2.greaterThan(1.0));

        const fade = smoothstep(0.0, 0.14, vLife).mul(float(1.0).sub(smoothstep(0.55, 1.0, vLife))).toVar();
        const outCol = vec4(0.0).toVar();

        If(u.uSoftSmoke.greaterThan(0.5), () => {
          const n = fbm3(vec3(vUv.mul(2.8).add(vSeed.mul(5.7)), u.uTime.mul(0.7).add(vSeed)))
            .mul(0.5)
            .add(0.5);
          const puff = float(1.0)
            .sub(smoothstep(0.08, 1.0, safeSqrt(d2)))
            .mul(smoothstep(0.28, 0.82, n))
            .toVar();
          const a = puff.mul(fade).mul(u.uOpacity).mul(0.64).toVar();
          Discard(a.lessThan(0.006));
          const col = mix(u.uColorMid, u.uColorCore.mul(0.82), puff.mul(0.65)).mul(u.uIntensity);
          const smokeCap = retint(
            vec3(0.75, 0.35, 0.98),
            vec3(u.uRetintMid.x, min(u.uRetintMid.y, 1.0), 1.0)
          );
          outCol.assign(vec4(min(col, smokeCap), clamp(a, 0.0, 0.75)));
        }).Else(() => {
          const glow = exp(d2.mul(-5.5)).toVar();
          const core = exp(d2.mul(-16.5)).toVar();
          const twinkle = float(0.78).add(sin(u.uTime.mul(11.0).add(vSeed.mul(41.0))).mul(0.22));
          const col = mix(u.uColorMid, u.uColorCore, core)
            .mul(glow.mul(1.05).add(core.mul(0.85)))
            .mul(twinkle)
            .mul(u.uIntensity);
          const a = clamp(glow.mul(fade).mul(u.uOpacity), 0.0, 1.0).toVar();
          Discard(a.lessThan(0.008));
          const moteCap = retint(
            vec3(1.30, 1.52, 1.62),
            vec3(u.uRetintMid.x, min(u.uRetintMid.y, 1.0), 1.0)
          );
          outCol.assign(vec4(min(col, moteCap), a));
        });

        return outCol;
      })();

      return { vertexNode, outputNode };
    }
  );
}
