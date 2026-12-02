import {
  DoubleSide,
  FrontSide,
  NormalBlending,
  AdditiveBlending,
  Color,
  Vector3,
  Vector4,
  DataTexture,
  RGBAFormat
} from 'three/webgpu';
import {
  Fn,
  If,
  Discard,
  float,
  vec2,
  vec3,
  vec4,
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
  modelNormalMatrix,
  cameraPosition
} from 'three/tsl';
import { frame } from '../../../core/FrameUniforms.js';
import { snoise3 } from '../../../shaders/tsl/noise.js';
import { retint } from '../../../shaders/tsl/retint.js';
import { safeNorm3, safePow, safeSqrt, sq } from '../../../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';
import { createMercuryChrome, createPoolBoundaryEvaluator } from './MercuryChrome.js';

let _fallbackTex = null;
function getFallbackTex() {
  if (!_fallbackTex) {
    _fallbackTex = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, RGBAFormat);
    _fallbackTex.needsUpdate = true;
  }
  return _fallbackTex;
}

function chromeUniformSpecs(runeTex, runeExtent = 5.9, extra = {}) {
  return {
    uEnvMap: frame.uEnvMap,
    uRuneMap: runeTex ?? getFallbackTex(),
    uRuneExtent: runeExtent,
    uColorTint: new Color('#bed4ea'),
    uColorShadow: new Color('#081020'),
    uColorGold: new Color('#f0b248'),
    uRetintTint: new Vector3(0, 1, 1),
    uRetintShadow: new Vector3(0, 1, 1),
    uRetintGold: new Vector3(0, 1, 1),
    uChromeBrightness: 1.0,
    uGoldReflection: 1.0,
    uOpacity: 1.0,
    ...extra
  };
}

/* ========================================================================== */
/* 1. Falling Liquid-Chrome Teardrop (f00–f04)                                */
/* ========================================================================== */

export function createDropletMaterial(runeTex, runeExtent) {
  return createUniformNodeMaterial(
    {
      name: 'MercuryDroplet',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      side: FrontSide
    },
    chromeUniformSpecs(runeTex, runeExtent, {
      uShotTime: 0.0
    }),
    (u) => {
      const { shadeLiquidMercury } = createMercuryChrome(u, { allowSoftRefl: false });

      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vLocalY = varyingProperty('float', 'vLocalY');

      const positionNode = Fn(() => {
        vLocalY.assign(positionGeometry.y);

        const wobble = sin(positionGeometry.y.mul(8.5).sub(u.uShotTime.mul(16.0)))
          .mul(0.020)
          .mul(smoothstep(0.0, 0.45, positionGeometry.y));
        const p = vec3(
          positionGeometry.x.mul(float(1.0).add(wobble)),
          positionGeometry.y,
          positionGeometry.z.mul(float(1.0).sub(wobble.mul(0.7)))
        );

        const world = modelWorldMatrix.mul(vec4(p, 1.0));
        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        return p;
      })();

      const outputNode = Fn(() => {
        const N = safeNorm3(vNormalW);
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        const ndv = clamp(dot(N, V), 0.0, 1.0);

        const col = shadeLiquidMercury(vWorldPos, N, V, float(0.014), float(0.96), float(0.30)).toVar();

        const fres = safePow(float(1.0).sub(ndv), 2.5);
        const tailTip = smoothstep(0.55, 1.05, vLocalY).mul(fres.mul(0.58).add(0.42));
        col.addAssign(
          retint(vec3(0.58, 0.76, 0.96), u.uRetintTint).mul(fres.mul(0.42).add(tailTip.mul(0.36)))
        );

        const alpha = clamp(u.uOpacity, 0.0, 1.0);
        Discard(alpha.lessThan(0.005));
        return vec4(col, alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 1b. Subtle Floor Specular Glint beneath the Falling Teardrop (f03–f04)     */
/* ========================================================================== */

export function createDropFloorGlintMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'MercuryDropGlint',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending
    },
    {
      uIntensity: 0.0,
      uRetintTint: new Vector3(0, 1, 1)
    },
    (u) => {
      const vUv = varying(uv(), 'vUv');

      const outputNode = Fn(() => {
        const p = vUv.sub(0.5).mul(2.0);
        const r2 = dot(p, p);
        Discard(r2.greaterThan(1.0));

        const core = exp(r2.mul(-9.0));
        const soft = exp(r2.mul(-2.6)).mul(0.25);
        const col = retint(vec3(0.42, 0.58, 0.78), u.uRetintTint).mul(core.add(soft)).mul(u.uIntensity);
        return vec4(col, 1.0);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. 3D Sculpted Spreading Lobed Chrome Pool (f05–f29 + drain fade)          */
/* ========================================================================== */

export function createPoolMaterial(runeTex, runeExtent) {
  return createUniformNodeMaterial(
    {
      name: 'MercuryPool',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      side: FrontSide
    },
    chromeUniformSpecs(runeTex, runeExtent, {
      uBaseRadius: 1.0,
      uLeftTongue: 0.0,
      uRightSpread: 0.0,
      uBackSpread: 0.0,
      uLobeAmp: 1.0,
      uPoolTime: 0.0,
      uThickness: 0.095,
      uReboundHeight: 0.0,
      uReboundWidth: 0.35,
      uRippleStrength: 1.0,
      uChurnAmount: 0.0,
      uSinkY: 0.0,
      uRipples: [new Vector4(), new Vector4(), new Vector4(), new Vector4()],
      uNeckRoots: [new Vector4(), new Vector4(), new Vector4()]
    }),
    (u) => {
      const { sampleRuneMask, shadeLiquidMercury } = createMercuryChrome(u, { allowSoftRefl: false });
      const evalPoolBoundaryRadius = createPoolBoundaryEvaluator(u);

      const evalPoolHeight = Fn(([xz_immutable, rNorm_immutable, bRad_immutable]) => {
        const xz = vec2(xz_immutable);
        const rNorm = float(rNorm_immutable);
        const bRad = float(bRad_immutable);

        // 1. Thick viscous liquid-mercury rounded meniscus bevel
        const distToEdge = max(0.0, float(1.0).sub(rNorm).mul(bRad));
        const bevelWidth = min(0.28, bRad.mul(0.34));
        const edgeT = clamp(distToEdge.div(max(bevelWidth, 0.01)), 0.0, 1.0);
        const meniscus = safeSqrt(float(1.0).sub(sq(float(1.0).sub(edgeT))));
        const rimBead = sin(edgeT.mul(3.14159265)).mul(0.18).mul(smoothstep(0.0, 0.35, edgeT));
        const h = u.uThickness.mul(meniscus.add(rimBead)).toVar();

        // 2. Central droplet impact rebound mound (f05–f06)
        If(u.uReboundHeight.greaterThan(0.001), () => {
          const r2 = dot(xz, xz).div(max(sq(u.uReboundWidth), 0.02));
          h.addAssign(u.uReboundHeight.mul(exp(r2.mul(-1.4))));
        });

        // 3. Thick flared liquid collars around the roots of the 3 serpent necks
        const interiorMask = smoothstep(0.0, 0.22, edgeT);
        for (let i = 0; i < 3; i++) {
          const nr = u.uNeckRoots.element(i);
          If(nr.w.greaterThan(0.001), () => {
            const d = length(xz.sub(nr.xy)).div(max(nr.z, 0.05));
            h.addAssign(nr.w.mul(exp(sq(d).mul(-1.35))).mul(interiorMask));
          });
        }

        // 4. Organic expanding ripple rings (warped by low-freq noise so never sterile bullseyes!)
        const rippleWarp = snoise3(vec3(xz.mul(0.62), u.uPoolTime.mul(0.40))).mul(0.30);
        const rSum = float(0.0).toVar();
        for (let i = 0; i < 4; i++) {
          const rp = u.uRipples.element(i);
          If(rp.w.greaterThan(0.0005), () => {
            const d = length(xz.sub(rp.xy)).add(rippleWarp);
            const delta = d.sub(rp.z);
            const env = exp(sq(delta).mul(-1.35));
            const wave = cos(delta.mul(7.6)).mul(env);
            const delta2 = d.sub(max(0.0, rp.z.sub(0.82)));
            const wave2 = cos(delta2.mul(10.4)).mul(exp(sq(delta2).mul(-2.0))).mul(0.48);
            rSum.addAssign(wave.add(wave2).mul(rp.w));
          });
        }
        h.addAssign(rSum.mul(u.uRippleStrength).mul(interiorMask));

        // 5. Viscous heavy mercury swells & choppy waves in the central basin (f18–f28)
        If(u.uChurnAmount.greaterThan(0.001), () => {
          const rCenter = length(xz);
          const basinMask = exp(sq(rCenter).mul(-0.13)).mul(interiorMask);
          const n1 = snoise3(vec3(xz.mul(0.72), u.uPoolTime.mul(1.25)));
          const n2 = snoise3(vec3(xz.mul(1.65).add(vec2(3.7, -2.1)), u.uPoolTime.mul(1.80)));
          const swell = n1.mul(0.56).add(n2.mul(0.44)).mul(0.17);
          const radialCrest = sin(rCenter.mul(4.6).sub(u.uPoolTime.mul(4.8)).add(n1.mul(2.2))).mul(0.078);
          h.addAssign(swell.add(radialCrest).mul(u.uChurnAmount).mul(basinMask));
        });

        return max(0.0, h)
          .mul(float(1.0).sub(smoothstep(0.992, 1.0, rNorm)))
          .add(u.uSinkY);
      });

      const evalPoolPos = Fn(([rNorm_immutable, ang_immutable]) => {
        const rNorm = float(rNorm_immutable);
        const ang = float(ang_immutable);
        const bRad = evalPoolBoundaryRadius(ang);
        const r = rNorm.mul(bRad);
        const xz = vec2(cos(ang), sin(ang)).mul(r);
        const y = evalPoolHeight(xz, rNorm, bRad);
        return vec3(xz.x, y, xz.y);
      });

      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vLocalXZ = varyingProperty('vec2', 'vLocalXZ');
      const vRNorm = varyingProperty('float', 'vRNorm');
      const vEdgeDist = varyingProperty('float', 'vEdgeDist');
      const vAO = varyingProperty('float', 'vAO');

      const positionNode = Fn(() => {
        const polar = attribute('aPolar', 'vec2');
        const rNorm = polar.x;
        const ang = polar.y;

        const bRad = evalPoolBoundaryRadius(ang).toVar();
        const p = evalPoolPos(rNorm, ang).toVar();

        const N = vec3(0.0, 1.0, 0.0).toVar();
        If(rNorm.lessThan(0.008), () => {
          const e = float(0.03);
          const hC = evalPoolHeight(vec2(0.0, 0.0), float(0.0), bRad);
          const hX = evalPoolHeight(vec2(e, 0.0), e.div(bRad), bRad);
          const hZ = evalPoolHeight(vec2(0.0, e), e.div(bRad), bRad);
          N.assign(safeNorm3(vec3(hC.sub(hX), e, hC.sub(hZ))));
        }).Else(() => {
          const epsR = float(0.008);
          const epsA = float(0.014);
          const r0 = max(0.0, rNorm.sub(epsR));
          const r1 = min(1.0, rNorm.add(epsR));
          const dR = evalPoolPos(r1, ang).sub(evalPoolPos(r0, ang));
          const dA = evalPoolPos(rNorm, ang.add(epsA)).sub(evalPoolPos(rNorm, ang.sub(epsA)));
          N.assign(safeNorm3(cross(dA, dR)));
          If(N.y.lessThan(-0.15), () => {
            N.assign(N.negate());
          });
        });

        const world = modelWorldMatrix.mul(vec4(p, 1.0));
        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(N, 0.0)).xyz));
        vLocalXZ.assign(p.xz);
        vRNorm.assign(rNorm);
        const edgeDist = max(0.0, float(1.0).sub(rNorm).mul(bRad));
        vEdgeDist.assign(edgeDist);

        const ao = mix(0.55, 1.0, smoothstep(0.0, 0.07, edgeDist)).toVar();
        for (let i = 0; i < 3; i++) {
          const nr = u.uNeckRoots.element(i);
          If(nr.w.greaterThan(0.01), () => {
            const d = length(p.xz.sub(nr.xy)).div(max(nr.z.mul(0.95), 0.1));
            ao.mulAssign(mix(0.62, 1.0, smoothstep(0.12, 1.15, d)));
          });
        }
        vAO.assign(ao);

        return p;
      })();

      const outputNode = Fn(() => {
        const N0 = safeNorm3(vNormalW);
        const V = safeNorm3(cameraPosition.sub(vWorldPos));

        const interior = smoothstep(0.025, 0.24, vEdgeDist);
        const grad = vec2(0.0, 0.0).toVar();

        const rippleWarp = snoise3(vec3(vLocalXZ.mul(0.65), u.uPoolTime.mul(0.40))).mul(0.30);
        for (let i = 0; i < 4; i++) {
          const rp = u.uRipples.element(i);
          If(rp.w.greaterThan(0.0005), () => {
            const diff = vLocalXZ.sub(rp.xy);
            const d = length(diff).add(1e-4);
            const radDir = diff.div(d);
            const delta = d.add(rippleWarp).sub(rp.z);
            const slope1 = sin(delta.mul(9.2)).negate().mul(exp(sq(delta).mul(-1.35))).mul(2.15);
            const delta2 = d.add(rippleWarp).sub(max(0.0, rp.z.sub(0.74)));
            const slope2 = sin(delta2.mul(13.0)).negate().mul(exp(sq(delta2).mul(-2.0))).mul(0.92);
            grad.addAssign(radDir.mul(slope1.add(slope2)).mul(rp.w).mul(2.75).mul(u.uRippleStrength));
          });
        }

        // Energetic choppy multi-scale liquid agitation in the central basin (matches f19..f27!)
        If(u.uChurnAmount.greaterThan(0.001), () => {
          const rCenter = length(vLocalXZ);
          const basin = exp(sq(rCenter).mul(-0.13));
          const e = 0.08;
          const dx = vec3(e, 0.0, 0.0);
          const dy = vec3(0.0, e, 0.0);
          const p0 = vec3(vLocalXZ.mul(1.25), u.uPoolTime.mul(1.35));
          const nx = snoise3(p0.add(dx)).sub(snoise3(p0.sub(dx)));
          const nz = snoise3(p0.add(dy)).sub(snoise3(p0.sub(dy)));
          const p1 = vec3(vLocalXZ.mul(2.55).add(vec2(7.3, -4.1)), u.uPoolTime.mul(1.95));
          const fx = snoise3(p1.add(dx)).sub(snoise3(p1.sub(dx)));
          const fz = snoise3(p1.add(dy)).sub(snoise3(p1.sub(dy)));
          grad.addAssign(
            vec2(nx, nz).mul(0.44).add(vec2(fx, fz).mul(0.24)).mul(u.uChurnAmount).mul(basin)
          );
        });

        // Subtle organic liquid surface undulation
        const microX = snoise3(vec3(vLocalXZ.mul(0.85), u.uPoolTime.mul(0.46)));
        const microZ = snoise3(vec3(vLocalXZ.mul(0.85).add(5.7), u.uPoolTime.mul(0.46)));
        grad.addAssign(vec2(microX, microZ).mul(0.048));

        const N = safeNorm3(N0.sub(vec3(grad.x, 0.0, grad.y).mul(interior))).toVar();

        // Warm gold rune reflection kissing the rounded outer meniscus lip & steep ripple slopes
        const rimMask = float(1.0).sub(smoothstep(0.0, 0.34, vEdgeDist));
        const slopeTilt = clamp(length(N.xz), 0.0, 1.0);
        const goldBoost = float(0.22).add(rimMask.mul(1.45)).add(u.uChurnAmount.mul(0.18));

        // Ultra-sharp dark mirror chrome response (roughness = 0.015!)
        const col = shadeLiquidMercury(vWorldPos, N, V, float(0.015), vAO, goldBoost).toVar();

        // Localized gold rune reflection glinting softly near the floor runes
        const localRune = sampleRuneMask(vWorldPos.xz.add(N.xz.mul(0.55)));
        col.addAssign(
          u.uColorGold
            .mul(localRune)
            .mul(rimMask.mul(0.38).add(slopeTilt.mul(0.14)))
            .mul(0.42)
            .mul(u.uGoldReflection)
            .mul(u.uChromeBrightness)
        );

        // Crisp icy-silver meniscus catchlight along the narrow rounded front lip
        const lipHighlight = smoothstep(0.014, 0.055, vEdgeDist).mul(
          float(1.0).sub(smoothstep(0.055, 0.15, vEdgeDist))
        );
        const frontSlope = smoothstep(0.28, 0.90, N.z);
        col.addAssign(
          retint(vec3(0.42, 0.58, 0.78), u.uRetintTint)
            .mul(lipHighlight)
            .mul(frontSlope)
            .mul(0.30)
            .mul(u.uChromeBrightness)
        );

        // Deep grounded obsidian contact crease where thick liquid mercury rests on the dark stone
        const edgeDark = mix(0.22, 1.0, smoothstep(0.0, 0.036, vEdgeDist));
        col.mulAssign(edgeDark);

        const alpha = clamp(u.uOpacity, 0.0, 1.0);
        Discard(alpha.lessThan(0.005));
        return vec4(col, alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 2b. Grounded Contact-Shadow Skirt under the Lobed Pool                     */
/* ========================================================================== */

export function createPoolShadowMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'MercuryPoolShadow',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending
    },
    {
      uBaseRadius: 1.0,
      uLeftTongue: 0.0,
      uRightSpread: 0.0,
      uBackSpread: 0.0,
      uLobeAmp: 1.0,
      uPoolTime: 0.0,
      uOpacity: 1.0,
      uColorShadow: new Color('#070f20')
    },
    (u) => {
      const evalPoolBoundaryRadius = createPoolBoundaryEvaluator(u);
      const vRNorm = varyingProperty('float', 'vRNorm');

      const positionNode = Fn(() => {
        const polar = attribute('aPolar', 'vec2');
        const rNorm = polar.x;
        const ang = polar.y;
        const bRad = evalPoolBoundaryRadius(ang).add(0.16);
        const r = rNorm.mul(bRad);
        vRNorm.assign(rNorm);
        return vec3(cos(ang).mul(r), 0.0, sin(ang).mul(r));
      })();

      const outputNode = Fn(() => {
        const alpha = float(1.0).sub(smoothstep(0.80, 1.0, vRNorm)).mul(0.86).mul(u.uOpacity);
        Discard(alpha.lessThan(0.004));
        return vec4(u.uColorShadow.mul(1.85), alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Sculpted Thick Liquid-Chrome Serpent Necks (f06–f23)                    */
/* ========================================================================== */

export function createNeckMaterial(runeTex, runeExtent, seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'MercuryNeck',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      side: FrontSide
    },
    chromeUniformSpecs(runeTex, runeExtent, {
      uShotTime: 0.0,
      uBulgeAmp: 1.0,
      uCollapse: 0.0,
      uSeed: seed
    }),
    (u) => {
      const { shadeLiquidMercury } = createMercuryChrome(u, { allowSoftRefl: true });

      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vUv = varyingProperty('vec2', 'vUv');
      const vAO = varyingProperty('float', 'vAO');

      const positionNode = Fn(() => {
        const texUv = uv();
        vUv.assign(texUv);

        // Organic flowing liquid-mercury metaball swells travelling up the thick necks
        const s = texUv.x;
        const baseFade = smoothstep(0.03, 0.16, s).mul(float(1.0).sub(smoothstep(0.88, 1.0, s)));
        const bulge1 = snoise3(
          positionGeometry.mul(1.15).add(vec3(u.uSeed.mul(7.1), u.uShotTime.mul(-1.45), u.uSeed.mul(3.3)))
        ).mul(0.036);
        const bulge2 = snoise3(
          positionGeometry.mul(2.25).add(vec3(u.uSeed.mul(-4.2), u.uShotTime.mul(-2.1), u.uSeed.mul(6.1)))
        ).mul(0.018);
        const chaos = snoise3(
          positionGeometry.mul(2.6).sub(vec3(0.0, u.uShotTime.mul(4.2), u.uSeed.mul(5.0)))
        )
          .mul(0.068)
          .mul(u.uCollapse);
        const displaced = positionGeometry.add(
          normalGeometry.mul(bulge1.add(bulge2).mul(u.uBulgeAmp).add(chaos).mul(baseFade))
        );

        const world = modelWorldMatrix.mul(vec4(displaced, 1.0));
        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        vAO.assign(mix(0.68, 1.0, smoothstep(0.0, 0.18, s)));

        return displaced;
      })();

      const outputNode = Fn(() => {
        const N0 = safeNorm3(vNormalW);
        const V = safeNorm3(cameraPosition.sub(vWorldPos));

        // Subtle fluid liquid-mercury skin ripples along the flowing chrome body
        const np = vWorldPos.mul(1.55).add(vec3(u.uSeed.mul(5.0), u.uShotTime.mul(-1.2), 0.0));
        const n1 = snoise3(np);
        const n2 = snoise3(np.add(vec3(4.3, 1.9, -2.7)));
        const rippleWeight = float(0.034).add(u.uCollapse.mul(0.095)).mul(smoothstep(0.0, 0.12, vUv.x));
        const N = safeNorm3(N0.add(vec3(n1, n2.mul(0.45), n1.mul(-0.55)).mul(rippleWeight))).toVar();

        // Warm golden rune bounce along lower base fillet; high-contrast dark-to-silver mirror above!
        const lowerGold = float(1.0).sub(smoothstep(0.0, 0.24, vUv.x)).mul(1.65).add(0.12);
        const col = shadeLiquidMercury(
          vWorldPos,
          N,
          V,
          float(0.015).add(u.uCollapse.mul(0.022)),
          vAO,
          lowerGold
        ).toVar();

        // Crisp icy-silver dorsal arch & bulbous head brow highlight
        const topArch = smoothstep(0.45, 0.94, N.y);
        const headZone = smoothstep(0.74, 0.90, vUv.x).mul(float(1.0).sub(smoothstep(0.95, 1.0, vUv.x)));
        col.addAssign(
          retint(vec3(0.32, 0.44, 0.60), u.uRetintTint)
            .mul(topArch)
            .mul(float(0.28).add(headZone.mul(0.48)))
            .mul(u.uChromeBrightness)
        );

        const alpha = clamp(u.uOpacity, 0.0, 1.0);
        Discard(alpha.lessThan(0.005));
        return vec4(col, alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Dense Thin-Sheet Liquid-Chrome Splash Crowns (f12–f26)                  */
/*    Sharp multi-finger thin fluid sheets with organic ragged upper tear-off */
/*    so splash crowns read as razor-thin liquid mercury sheets + fingers!    */
/* ========================================================================== */

export function createSplashCrownMaterial(runeTex, runeExtent, seed = 0) {
  return createUniformNodeMaterial(
    {
      name: 'MercurySplashCrown',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      side: DoubleSide
    },
    chromeUniformSpecs(runeTex, runeExtent, {
      uBaseRadius: 1.25,
      uFlareRadius: 0.70,
      uHeight: 0.90,
      uProgress: 0.5,
      uFingerCount: 13.0,
      uSeed: seed,
      uIrregularity: 1.0
    }),
    (u) => {
      const { shadeLiquidMercury } = createMercuryChrome(u, { allowSoftRefl: false });

      // Dense multi-harmonic jagged fluid crown fingers (sharp liquid spikes + irregular heights!)
      const evalRimWave = Fn(([ang_immutable]) => {
        const ang = float(ang_immutable);
        const a1 = ang.mul(u.uFingerCount).add(u.uSeed.mul(6.2831));
        const a2 = ang.mul(u.uFingerCount.mul(1.55).add(1.0)).sub(u.uSeed.mul(4.3)).add(1.1);
        const a3 = ang.mul(u.uFingerCount.mul(0.55)).add(u.uSeed.mul(2.1));
        const macroA = ang.mul(2.0).add(u.uSeed.mul(3.7));
        const macroB = ang.mul(3.0).sub(u.uSeed.mul(2.4));

        // Sharp pointed liquid fingers with deep U-shaped valleys between them
        const f1 = safePow(cos(a1.add(sin(macroB).mul(0.35))).mul(0.5).add(0.5), 3.4);
        const f2 = safePow(cos(a2.add(cos(macroA).mul(0.25))).mul(0.5).add(0.5), 4.0)
          .mul(0.62)
          .mul(u.uIrregularity);
        const f3 = safePow(cos(a3).mul(0.5).add(0.5), 2.4).mul(0.35);
        const macro = float(0.72).add(cos(macroA).mul(0.34)).add(sin(macroB).mul(0.22));
        return clamp(
          float(0.20).add(f1.mul(0.78)).add(f2.mul(0.38)).add(f3.mul(0.22)).mul(macro),
          0.16,
          1.48
        );
      });

      const evalCrownPos = Fn(([u_immutable, v_immutable]) => {
        const uCoord = float(u_immutable);
        const vCoord = float(v_immutable);
        const ang = uCoord.mul(6.2831853);
        const rimH = evalRimWave(ang);

        // Organic lobed footprint
        const baseMod = float(1.0)
          .add(sin(ang.mul(3.0).add(u.uSeed.mul(5.0))).mul(0.12))
          .add(cos(ang.mul(5.0).sub(u.uSeed.mul(3.0))).mul(0.07));
        const rBase = u.uBaseRadius.mul(baseMod);

        // Sweeping concave liquid sheet: flares cleanly out of pool, curls gracefully outward at tall finger tips!
        const lowerFillet = sq(float(1.0).sub(smoothstep(0.0, 0.24, vCoord)))
          .mul(0.32)
          .mul(u.uBaseRadius);
        const waistPinch = sin(vCoord.mul(3.14159)).mul(-0.12).mul(u.uBaseRadius);
        const flareCurve = safePow(vCoord, 1.72)
          .mul(u.uFlareRadius)
          .mul(u.uProgress.mul(0.62).add(0.58));
        const fingerWhip = sq(max(0.0, vCoord.sub(0.48)).div(0.52))
          .mul(0.34)
          .mul(rimH)
          .mul(u.uProgress.mul(0.55).add(0.45));

        const r = rBase.add(lowerFillet).add(waistPinch).add(flareCurve).add(fingerWhip);

        // Tall surging vertical thin sheet; graceful outward-curling crest near top
        const y0 = vCoord.mul(u.uHeight).mul(rimH);
        const tipCurl = safePow(max(0.0, vCoord.sub(0.84)).div(0.16), 2.2)
          .mul(0.05)
          .mul(u.uHeight)
          .mul(rimH);

        return vec3(cos(ang).mul(r), max(-0.02, y0.sub(tipCurl)), sin(ang).mul(r));
      });

      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vNormalW = varyingProperty('vec3', 'vNormalW');
      const vHeightT = varyingProperty('float', 'vHeightT');
      const vAng = varyingProperty('float', 'vAng');
      const vRimH = varyingProperty('float', 'vRimH');
      const vAO = varyingProperty('float', 'vAO');

      const positionNode = Fn(() => {
        const texUv = uv();
        const uCoord = texUv.x;
        const vCoord = texUv.y;

        const ang = uCoord.mul(6.2831853);
        vAng.assign(ang);
        vRimH.assign(evalRimWave(ang));

        const p = evalCrownPos(uCoord, vCoord).toVar();

        const eu = 0.003;
        const ev = 0.012;
        const dU = evalCrownPos(uCoord.add(eu), vCoord).sub(evalCrownPos(uCoord.sub(eu), vCoord));
        const dV = evalCrownPos(uCoord, min(1.0, vCoord.add(ev))).sub(
          evalCrownPos(uCoord, max(0.0, vCoord.sub(ev)))
        );
        const N = safeNorm3(cross(dV, dU));

        const world = modelWorldMatrix.mul(vec4(p, 1.0));
        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(N, 0.0)).xyz));
        vHeightT.assign(vCoord);
        vAO.assign(mix(0.60, 1.0, smoothstep(0.0, 0.32, vCoord)));

        return p;
      })();

      const outputNode = Fn(() => {
        // Compute cutout & hole discard flags BEFORE shading, but defer Discard() until AFTER
        // shadeLiquidMercury() so all uEnvMap/uRuneMap textureSample calls stay in uniform control flow.
        const fineSpike = safePow(
          cos(vAng.mul(u.uFingerCount.mul(2.0).add(3.0)).add(u.uSeed.mul(9.1)))
            .mul(0.5)
            .add(0.5),
          2.2
        );
        const tearNoise = snoise3(
          vec3(
            cos(vAng).mul(3.8),
            sin(vAng).mul(3.8),
            vHeightT.mul(4.2).sub(u.uProgress.mul(2.0)).add(u.uSeed.mul(3.0))
          )
        );
        const rawCut = float(0.58)
          .add(clamp(vRimH.mul(0.72), 0.0, 1.0).mul(0.38))
          .add(fineSpike.mul(0.14))
          .add(tearNoise.mul(0.12));
        const sheetCutThreshold = max(0.46, rawCut);
        const breakupOffset = smoothstep(0.64, 1.0, u.uProgress).mul(0.38);
        const margin = sheetCutThreshold.sub(breakupOffset).sub(vHeightT).toVar();

        const shouldDiscard = margin.lessThan(0.0).toVar();

        // Perforated liquid-sheet tears strictly near the upper rim (vHeightT > 0.58)
        const holeZone = smoothstep(0.56, 0.84, vHeightT).mul(smoothstep(0.32, 0.88, u.uProgress));
        If(holeZone.greaterThan(0.01), () => {
          const holeN = snoise3(
            vWorldPos.mul(3.6).add(vec3(u.uSeed.mul(5.0), u.uProgress.mul(-3.2), 0.0))
          );
          If(holeN.greaterThan(mix(0.96, 0.42, holeZone)), () => {
            shouldDiscard.assign(true);
          });
        });

        const N = safeNorm3(vNormalW).toVar();
        If(frontFacing.not(), () => {
          N.assign(N.negate());
        });
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        // Freeze ndv before perturbing N with shimmer (matches original GLSL evaluation order)
        const ndv = clamp(dot(N, V), 0.0, 1.0).toVar();

        // Dynamic molten liquid-sheet surface ripple
        const shimmer = snoise3(
          vWorldPos.mul(2.8).add(vec3(0.0, u.uProgress.mul(-3.5), u.uSeed))
        ).mul(0.065);
        N.assign(safeNorm3(N.add(vec3(shimmer, shimmer.mul(0.4), shimmer.mul(-0.6)))));

        // Iconic warm gold rune reflection along concave outer splash collar base
        const goldBoost = mix(2.6, 0.16, smoothstep(0.0, 0.52, vHeightT));
        const col = shadeLiquidMercury(vWorldPos, N, V, float(0.018), vAO, goldBoost).toVar();

        // Warm golden floor bounce right at the curved base fillet facing camera/runes
        const baseGold = safePow(float(1.0).sub(smoothstep(0.0, 0.34, vHeightT)), 1.65).mul(
          smoothstep(-0.25, 0.75, N.z)
        );
        col.addAssign(u.uColorGold.mul(baseGold).mul(0.30).mul(u.uGoldReflection).mul(u.uChromeBrightness));

        // Crisp gleaming icy-silver edge bead right along the thin liquid sheet rim!
        const marginPos = max(margin, 0.0);
        const rimBead = float(1.0).sub(smoothstep(0.0, 0.085, marginPos));
        col.addAssign(
          retint(vec3(0.58, 0.74, 0.94), u.uRetintTint)
            .mul(rimBead)
            .mul(float(0.34).add(sq(float(1.0).sub(ndv)).mul(0.56)))
            .mul(u.uChromeBrightness)
        );

        const edgeFeather = smoothstep(0.0, 0.025, marginPos);
        const endFade = float(1.0).sub(
          smoothstep(0.80, 1.0, u.uProgress).mul(smoothstep(0.25, 1.0, vHeightT))
        );
        const alpha = clamp(u.uOpacity.mul(endFade).mul(edgeFeather), 0.0, 1.0);
        Discard(shouldDiscard.or(alpha.lessThan(0.005)));
        return vec4(col, alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Instanced Flying Chrome Droplets, Collapse Blobs & Settling Beads       */
/* ========================================================================== */

export function createFlyingDropletMaterial(runeTex, runeExtent) {
  return createUniformNodeMaterial(
    {
      name: 'MercuryFlyingDroplet',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      side: FrontSide
    },
    chromeUniformSpecs(runeTex, runeExtent),
    (u) => {
      const { shadeLiquidMercury } = createMercuryChrome(u, { allowSoftRefl: false });

      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vNormalW = varyingProperty('vec3', 'vNormalW');

      const positionNode = Fn(() => {
        // On InstancedMesh, NodeMaterial.setupPosition() runs instancedMesh() first,
        // applying instanceMatrix to positionLocal and transpose(inverse(mat3(instanceMatrix)))
        // to normalLocal — exact inverse-scale normal transform for stretched drops & flat puddles.
        const world = modelWorldMatrix.mul(vec4(positionLocal, 1.0));
        vWorldPos.assign(world.xyz);
        vNormalW.assign(safeNorm3(modelNormalMatrix.mul(normalLocal)));
        return positionLocal;
      })();

      const outputNode = Fn(() => {
        const N = safeNorm3(vNormalW);
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        const ndv = clamp(dot(N, V), 0.0, 1.0);

        const col = shadeLiquidMercury(vWorldPos, N, V, float(0.012), float(1.0), float(0.75)).toVar();

        // Crisp icy-silver silhouette rim so fine airborne mercury beads read cleanly against dark sky!
        const fres = safePow(float(1.0).sub(ndv), 2.2);
        col.addAssign(
          retint(vec3(0.52, 0.72, 0.94), u.uRetintTint).mul(fres).mul(0.58).mul(u.uChromeBrightness)
        );

        const alpha = clamp(u.uOpacity, 0.0, 1.0);
        Discard(alpha.lessThan(0.005));
        return vec4(col, alpha);
      })();

      return { positionNode, outputNode };
    }
  );
}
