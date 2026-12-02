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
  buffer,
  clamp,
  cos,
  dot,
  exp,
  frontFacing,
  instanceIndex,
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
  positionGeometry,
  normalGeometry,
  modelWorldMatrix,
  cameraViewMatrix,
  cameraProjectionMatrix,
  cameraPosition
} from 'three/tsl';
import { fbm3, snoise3, snoise01, voronoiEdge } from '../../../shaders/tsl/noise.js';
import { softFade } from '../../../shaders/tsl/common.js';
import { safeAtan2, safeNorm3, safePow, safeSqrt, sq } from '../../../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../../nodeShaderHelper.js';

/* ========================================================================== */
/* 1. Sand Djinn Body Material — Dark charcoal-brown granular sand with       */
/*    crisp moonlit muscle relief, warm amber rim, razor-thin glowing gold    */
/*    under-pec cracks, controlled impact under-glow, and dark sand crumble!  */
/* ========================================================================== */
export function createDjinnBodyMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnBody',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uEmerge: 0,
      uCrumble: 0,
      uCrackIntensity: 1.0,
      uUnderGlow: 0.35,
      uRimIntensity: 1.0,
      uOpacity: 1.0,
      uCenter: new Vector3(),
      uColorSandDark: new Color('#130e0b'),
      uColorSandMid: new Color('#4c4138'),
      uColorSandLit: new Color('#968879'),
      uColorGold: new Color('#f5b23a'),
      uColorGoldHot: new Color('#fff3c4'),
      uColorAmber: new Color('#d97a1a')
    },
    (u) => {
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vWorldNormal = varyingProperty('vec3', 'vWorldNormal');
      const vRestPos = varyingProperty('vec3', 'vRestPos');
      const vMeta = varyingProperty('vec4', 'vMeta');
      const vUv = varyingProperty('vec2', 'vUv');

      const vertexNode = Fn(() => {
        const aBodyMeta = attribute('aBodyMeta', 'vec4');
        const aRestPos = attribute('aRestPos', 'vec3');

        vUv.assign(uv());
        vMeta.assign(aBodyMeta);
        vRestPos.assign(aRestPos);

        const pos = positionGeometry.toVar();
        const partId = aBodyMeta.x;
        const funnelW = float(1.0).sub(smoothstep(0.0, 0.55, aBodyMeta.w));
        const swirlDisp = snoise3(
          vec3(aRestPos.x.mul(2.2), aRestPos.y.mul(2.0).sub(u.uLocalTime.mul(3.6)), aRestPos.z.mul(2.2))
        ).mul(0.028);
        pos.addAssign(normalGeometry.mul(swirlDisp).mul(float(0.24).add(funnelW.mul(0.76))));

        If(u.uCrumble.greaterThan(0.001), () => {
          const slumpNoise = snoise01(
            vec3(aRestPos.x.mul(2.8), aRestPos.y.mul(1.4), aRestPos.z.mul(2.8))
          );
          const slumpPartW = mix(1.0, 0.35, smoothstep(1.15, 1.85, partId));
          const melt = u.uCrumble.mul(float(0.16).add(slumpNoise.mul(0.36))).mul(slumpPartW);
          pos.y.subAssign(melt.mul(0.24));
        });

        const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vWorldPos.assign(worldPos.xyz);
        vWorldNormal.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const localW = vWorldPos.sub(u.uCenter).toVar();
        const partId = vMeta.x; // 0=funnel, 1=torso, 2=head, 3=arm
        const creviceAO = vMeta.y;
        const crackAttr = vMeta.z;

        const flowSign = mix(1.0, -1.6, smoothstep(0.0, 0.35, u.uCrumble)).toVar();
        const flowP = vec3(
          vRestPos.x.mul(3.4),
          vRestPos.y.mul(2.1).sub(u.uLocalTime.mul(1.5).mul(flowSign)),
          vRestPos.z.mul(3.4)
        );
        const streakNoise = fbm3(flowP).mul(0.5).add(0.5).toVar();
        const fineGrain = snoise01(
          vRestPos.mul(15.0).add(vec3(0.0, u.uLocalTime.mul(-2.0).mul(flowSign), 0.0))
        ).toVar();
        const ridgeFlow = float(1.0)
          .sub(
            abs(
              snoise3(
                vec3(
                  vRestPos.x.mul(4.5),
                  vRestPos.y.mul(1.4).sub(u.uLocalTime.mul(2.0).mul(flowSign)),
                  vRestPos.z.mul(4.5)
                )
              )
            )
          )
          .toVar();

        // 1. Bottom-up emerge dissolve (f06-f09.5) — restrained warm amber edge (NO white blowout!)
        const worldH = clamp(localW.y.div(4.25), 0.0, 1.0).toVar();
        const emergeHeight = u.uEmerge.mul(1.38).sub(0.14);
        const emergeMaskVal = emergeHeight.sub(worldH).add(streakNoise.sub(0.5).mul(0.22)).toVar();
        Discard(u.uEmerge.lessThan(0.995).and(emergeMaskVal.lessThan(0.0)));
        const emergeEdge = select(
          u.uEmerge.lessThan(0.995),
          float(1.0).sub(smoothstep(0.0, 0.10, emergeMaskVal)).mul(smoothstep(0.0, 0.06, u.uEmerge)),
          float(0.0)
        );

        // 2. Dark streaky vertical crumble erosion (f22-f29) — NO bright yellow static noise!
        const crumbleEdge = float(0.0).toVar();
        If(u.uCrumble.greaterThan(0.001), () => {
          const vertStreak = fbm3(
            vec3(localW.x.mul(4.2), localW.y.mul(0.45).add(u.uLocalTime.mul(2.4)), localW.z.mul(4.2))
          )
            .mul(0.5)
            .add(0.5);
          const regionDelay = float(-0.08).toVar();
          If(partId.greaterThan(2.5), () => {
            regionDelay.assign(0.32); // arms & fists stay solid cleanly through f26-f27!
          })
            .ElseIf(partId.greaterThan(1.5), () => {
              regionDelay.assign(0.40); // head & glowing eyes stay longest (f23-f28)!
            })
            .ElseIf(partId.greaterThan(0.5), () => {
              regionDelay.assign(0.04); // chest erodes smoothly behind dark pouring sand curtains
            });

          const cProg = clamp(
            u.uCrumble.sub(regionDelay).div(max(float(1.0).sub(regionDelay), 0.25)),
            0.0,
            1.0
          ).toVar();
          const erodeThresh = cProg.mul(1.15).sub(float(1.0).sub(worldH).mul(0.22));
          const survive = vertStreak.sub(erodeThresh).toVar();
          Discard(survive.lessThan(0.0));
          // Only a tiny subtle darkening/faint amber speck at dissolve lip (dark sand crumble)
          crumbleEdge.assign(
            float(1.0).sub(smoothstep(0.0, 0.08, survive)).mul(smoothstep(0.0, 0.12, cProg))
          );
        });

        const N = safeNorm3(vWorldNormal).toVar();
        const V = safeNorm3(cameraPosition.sub(vWorldPos)).toVar();
        const ndv = clamp(dot(N, V), 0.0, 1.0).toVar();

        // Sculptural top-front moonlight key (gives rich cool-taupe muscle tops + deep dark brown shadows!)
        const keyDir = safeNorm3(vec3(-0.18, 0.84, 0.50));
        const keyDiff = clamp(dot(N, keyDir), 0.0, 1.0);
        const topDir = safeNorm3(vec3(0.08, 0.95, 0.28));
        const topLight = clamp(dot(N, topDir), 0.0, 1.0).toVar();

        // Controlled warm golden under-bounce from impact/cracks (lights abs & underside of arms without washing out!)
        const floorLightPos = u.uCenter.add(vec3(0.0, 0.22, 0.85));
        const toFloor = floorLightPos.sub(vWorldPos).toVar();
        const floorDist = max(length(toFloor), 0.55).toVar();
        const floorDir = toFloor.div(floorDist);
        const underDiff = clamp(
          dot(N, floorDir).mul(0.62).add(max(N.y.negate(), 0.0).mul(0.38)),
          0.0,
          1.0
        );
        const floorAtten = float(1.0).div(float(1.0).add(sq(floorDist).mul(0.36)));

        // Dark brown-black sand albedo with subtle sandy taupe upper highlights
        const sandVar = streakNoise.mul(0.58).add(fineGrain.mul(0.24)).add(ridgeFlow.mul(0.18));
        const albedo0 = mix(u.uColorSandDark, u.uColorSandMid, smoothstep(0.22, 0.88, sandVar));
        const upperHighlight = smoothstep(0.36, 0.86, worldH).mul(smoothstep(0.22, 0.86, topLight));
        const albedo1 = mix(albedo0, u.uColorSandLit, upperHighlight.mul(0.52));

        // Deep dramatic muscle crevice contrast + lower funnel dark blend
        const ao = float(1.0).sub(creviceAO.mul(0.74));
        const baseDark = smoothstep(0.04, 0.34, worldH);
        const albedo = albedo1.mul(ao).mul(float(0.36).add(baseDark.mul(0.64)));

        // Keep dark shadows genuinely dark charcoal-brown!
        const col = albedo
          .mul(float(0.09).add(keyDiff.mul(0.62)).add(safePow(topLight, 1.55).mul(0.34)))
          .toVar();

        // Crisp warm golden under-bounce (capped so muscles stay dark & sculptural even during f16-f19!)
        const underStrength = min(u.uUnderGlow, 1.15)
          .mul(underDiff)
          .mul(floorAtten)
          .mul(float(0.68).add(float(1.0).sub(creviceAO.mul(0.4)).mul(0.42)));
        col.addAssign(mix(u.uColorAmber, u.uColorGold, 0.45).mul(underStrength).mul(0.76));

        // Warm amber-gold silhouette Fresnel rim light (clean & crisp, never overpowering the dark torso!)
        const fres = safePow(float(1.0).sub(ndv), 2.75).toVar();
        const rimMask = smoothstep(0.18, 0.82, fres).mul(float(0.65).add(ridgeFlow.mul(0.35)));
        // Suppress rim inside neck/jaw intersection to prevent bright neck ring!
        const neckSuppress = select(partId.greaterThan(1.5), smoothstep(0.08, 0.28, vUv.y), float(1.0));
        const rimCol = mix(u.uColorAmber, u.uColorGold, smoothstep(0.40, 0.90, fres));
        col.addAssign(
          rimCol
            .mul(rimMask)
            .mul(neckSuppress)
            .mul(float(0.58).add(min(u.uUnderGlow, 1.0).mul(0.32)))
            .mul(u.uRimIntensity)
        );

        // Razor-thin glowing gold under-pec cracks (exact iconic look of f10-f14!)
        const crackNoise = float(1.0).sub(
          abs(snoise3(vRestPos.mul(6.8).add(vec3(0.0, u.uLocalTime.mul(0.35), 0.0))))
        );
        const crackSharp = safePow(clamp(crackNoise, 0.0, 1.0), 5.0);
        const chestCrack = safePow(crackAttr, 1.35)
          .mul(float(0.55).add(crackSharp.mul(0.95)))
          .mul(u.uCrackIntensity);
        const totalCrack = clamp(chestCrack, 0.0, 1.5).toVar();
        const crackCol = mix(u.uColorGold, u.uColorGoldHot, smoothstep(0.65, 1.35, totalCrack));
        col.addAssign(crackCol.mul(totalCrack).mul(1.45));

        // Sparse fine glittering gold sand grains
        const speck = safePow(
          snoise01(vRestPos.mul(28.0).add(vec3(0.0, u.uLocalTime.mul(-2.5), 0.0))),
          19.0
        );
        col.addAssign(u.uColorGoldHot.mul(speck).mul(float(0.25).add(u.uCrumble.mul(0.55))));

        // Restrained warm amber emerge/crumble lip
        col.addAssign(u.uColorAmber.mul(emergeEdge.mul(0.52).add(crumbleEdge.mul(0.16))));

        const bottomFeather = smoothstep(0.01, 0.16, localW.y);
        const alpha = clamp(u.uOpacity.mul(bottomFeather), 0.0, 1.0).toVar();
        Discard(alpha.lessThan(0.01));

        // Darken interior backfaces exposed through crumble erosion so torso melts into DARK sand, not bright orange!
        If(frontFacing.not(), () => {
          col.assign(u.uColorSandDark.mul(0.45));
        });

        // Tight HDR cap keeps dark sand rich and never blooms out the torso!
        const finalCol = min(col.mul(float(0.94).add(u.uGlobalGlow.mul(0.06))), vec3(1.85));
        return vec4(finalCol, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 2. Glowing Gold Eye Slits Material (f08-f28)                               */
/* ========================================================================== */
export function createEyeSlitMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnEyeSlit',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uIntensity: 1.0,
      uOpacity: 0.0,
      uColorGold: new Color('#f5b23a'),
      uColorHot: new Color('#fff6d2')
    },
    (u) => {
      const vUv = varying(uv());

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));
        const p = vUv.mul(2.0).sub(1.0);
        const d = length(vec2(p.x.mul(0.90), p.y.mul(1.12))).toVar();
        const core = float(1.0).sub(smoothstep(0.16, 0.98, d)).toVar();
        const hot = float(1.0).sub(smoothstep(0.0, 0.68, d));
        const col = min(
          mix(u.uColorGold.mul(1.75), u.uColorHot.mul(2.95), hot)
            .mul(core)
            .mul(u.uIntensity)
            .mul(u.uGlobalGlow),
          vec3(3.2)
        );
        const alpha = smoothstep(0.02, 0.32, core).mul(u.uOpacity).toVar();
        Discard(alpha.lessThan(0.01));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 3. Swirling Dark Charcoal-Brown Sand Dust Devil Funnel (f00-f13)           */
/* ========================================================================== */
export function createFunnelMaterial({ layerSeed = 0.0, swirlSpeed = 4.6, twistSpeed = 2.4, darkness = 0.65 } = {}) {
  return createUniformNodeMaterial(
    {
      name: 'DjinnFunnel',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.0,
      uGoldEdge: 1.0,
      uDarkness: darkness,
      uLayerSeed: layerSeed,
      uSwirlSpeed: swirlSpeed,
      uTwistSpeed: twistSpeed,
      uColorSandDark: new Color('#120d0a'),
      uColorSandMid: new Color('#4c4138'),
      uColorSandLit: new Color('#8c7f70'),
      uColorGold: new Color('#f5b23a'),
      uColorAmber: new Color('#d97a1a')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vWorldNormal = varyingProperty('vec3', 'vWorldNormal');

      const vertexNode = Fn(() => {
        const texUv = uv();
        vUv.assign(texUv);
        const h = texUv.y;

        const ang = u.uLocalTime.mul(u.uTwistSpeed).add(h.mul(4.2)).add(u.uLayerSeed.mul(2.1)).toVar();
        const wobble = sin(h.mul(5.6).sub(u.uLocalTime.mul(4.2)).add(u.uLayerSeed)).mul(0.09).mul(h).toVar();
        const pos = vec3(
          positionGeometry.x.add(wobble.mul(cos(ang.mul(0.25)))),
          positionGeometry.y,
          positionGeometry.z.add(wobble.mul(sin(ang.mul(0.25))))
        );

        const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vWorldPos.assign(worldPos.xyz);
        vWorldNormal.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const a = vUv.x.mul(6.2831853);
        const h = vUv.y;
        const spin = a.add(h.mul(5.2)).sub(u.uLocalTime.mul(u.uSwirlSpeed)).toVar();
        const sp = vec3(
          cos(spin).mul(1.55),
          h.mul(3.8).sub(u.uLocalTime.mul(1.4)),
          sin(spin).mul(1.55)
        )
          .add(vec3(u.uLayerSeed.mul(7.3)))
          .toVar();

        const n1 = fbm3(sp).mul(0.5).add(0.5).toVar();
        const n2 = fbm3(sp.mul(2.3).add(vec3(3.1, u.uLocalTime.mul(-2.4), 5.7)))
          .mul(0.5)
          .add(0.5)
          .toVar();
        const bands = sin(
          h.mul(20.0).add(n1.mul(6.0)).sub(u.uLocalTime.mul(4.5)).add(u.uLayerSeed.mul(3.1))
        )
          .mul(0.5)
          .add(0.5)
          .toVar();
        const streaks = smoothstep(0.18, 0.85, n1.mul(0.62).add(n2.mul(0.38))).toVar();

        const N = safeNorm3(vWorldNormal);
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        const ndv = abs(dot(N, V)).toVar();
        const fres = safePow(float(1.0).sub(ndv), 2.3);

        // Organic wispy top & bottom feathering (solid dark funnel body, soft smoky crown!)
        const topNoise = n1.sub(0.5).mul(0.24).add(n2.sub(0.5).mul(0.12)).toVar();
        const topLo = float(0.68).add(topNoise).toVar();
        const topHi = max(float(1.00).add(topNoise.mul(0.3)), topLo.add(1e-4));
        const topFade = float(1.0).sub(smoothstep(topLo, topHi, h));
        const botFade = smoothstep(0.0, 0.12, h);
        const edgeSoft = smoothstep(0.02, 0.36, ndv.add(0.12));

        const density = topFade
          .mul(botFade)
          .mul(edgeSoft)
          .mul(float(0.62).add(streaks.mul(0.38)))
          .mul(float(0.68).add(bands.mul(0.32)));
        const alpha = clamp(density.mul(u.uOpacity), 0.0, 0.98).toVar();
        Discard(alpha.lessThan(0.01));

        // Rich DARK BROWN-BLACK sand funnel with smoky dusty-taupe swirling upper clouds!
        const darkSand = mix(u.uColorSandDark.mul(0.42), u.uColorSandMid.mul(0.65), streaks.mul(0.52));
        const topDust = mix(
          darkSand,
          u.uColorSandLit.mul(0.52),
          smoothstep(0.56, 0.98, h).mul(float(0.30).add(n2.mul(0.58)))
        );
        const col0 = mix(
          topDust,
          u.uColorSandDark.mul(0.35),
          u.uDarkness.mul(float(1.0).sub(bands.mul(0.52)))
        );

        // Restrained warm golden streaks ONLY along the lower/mid vortex edge (NOT washing the funnel orange!)
        const goldThread = smoothstep(0.76, 0.96, bands.mul(n2)).mul(
          float(1.0).sub(smoothstep(0.42, 0.82, h))
        );
        const floorBounce = float(1.0).sub(smoothstep(0.0, 0.36, h)).mul(0.38);
        const col1 = col0.add(
          mix(u.uColorAmber, u.uColorGold, 0.55)
            .mul(
              fres
                .mul(0.32)
                .mul(float(1.0).sub(h.mul(0.55)))
                .add(goldThread.mul(0.85))
                .add(floorBounce.mul(0.42))
            )
            .mul(u.uGoldEdge)
        );

        const col = min(col1, vec3(1.45));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 4. Additive Gold Swirl Spiral Ribbon Material (f00-f14)                    */
/* ========================================================================== */
export function createGoldRibbonMaterial(seed = 0.0) {
  return createUniformNodeMaterial(
    {
      name: 'DjinnGoldRibbon',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uSeed: seed,
      uColorGold: new Color('#f5b23a'),
      uColorHot: new Color('#fff4c8'),
      uColorAmber: new Color('#d97a1a')
    },
    (u) => {
      const vUv = varying(uv());

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const across = abs(vUv.y.mul(2.0).sub(1.0));
        const acrossSq = sq(across).toVar();
        // Broader luminous silky gold band with crisp glowing spine (matches f03/f06/f08!)
        const core = exp(acrossSq.mul(-11.0)).toVar();
        const aura = exp(acrossSq.mul(-2.6)).toVar();

        const ends = smoothstep(0.0, 0.16, vUv.x).mul(float(1.0).sub(smoothstep(0.80, 1.0, vUv.x)));
        const flow = vUv.x.mul(5.0).sub(u.uLocalTime.mul(3.4)).add(u.uSeed.mul(6.0));
        const nPulse = snoise3(
          vec3(vUv.x.mul(10.0).sub(u.uLocalTime.mul(4.0)), vUv.y.mul(3.0), u.uSeed.mul(4.0))
        );
        const pulse = float(0.62)
          .add(sin(flow.mul(2.2)).mul(float(0.65).add(nPulse.mul(0.35))).mul(0.38))
          .toVar();
        const sparkle = safePow(
          snoise01(
            vec3(vUv.x.mul(36.0).sub(u.uLocalTime.mul(6.0)), vUv.y.mul(8.0), u.uSeed.mul(11.0))
          ),
          7.5
        );

        const col0 = mix(u.uColorAmber, u.uColorGold, aura)
          .mul(aura)
          .mul(0.72)
          .add(mix(u.uColorGold, u.uColorHot, 0.68).mul(core).mul(1.15))
          .add(u.uColorHot.mul(sparkle).mul(aura).mul(0.95));

        const alpha = core.mul(0.85).add(aura.mul(0.45)).mul(ends).mul(pulse).mul(u.uOpacity).toVar();
        Discard(alpha.lessThan(0.006));

        const col = min(col0.mul(pulse).mul(u.uIntensity).mul(u.uGlobalGlow), vec3(2.1));
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 5. Floor Golden Glow & Impact Flash Pool Material (tightly capped HDR!)    */
/* ========================================================================== */
export function createFloorGlowMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnFloorGlow',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uRadius: 2.2,
      uIntensity: 1.0,
      uOpacity: 0.0,
      uFlash: 0.0,
      uSwirlRing: 1.0,
      uColorGold: new Color('#f5b23a'),
      uColorHot: new Color('#fff5cc'),
      uColorAmber: new Color('#c96a12')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));
        const r = length(vLocalXZ).toVar();
        const rn = r.div(max(u.uRadius, 0.25)).toVar();
        Discard(rn.greaterThan(1.35));

        const ang = safeAtan2(vLocalXZ.y, vLocalXZ.x);

        // Subtle warm golden floor pool under vortex (stretched gently toward +Z)
        const specP = vec2(vLocalXZ.x.mul(1.15), vLocalXZ.y.sub(0.55).mul(0.72));
        const rSpec = length(specP).div(max(u.uRadius.mul(0.85), 0.25));
        const pool = exp(sq(rSpec).mul(-2.8)).mul(0.52).toVar();

        const swirl = float(0.0).toVar();
        If(u.uSwirlRing.greaterThan(0.001), () => {
          const spiral = sin(r.mul(7.2).sub(ang.mul(2.0)).sub(u.uLocalTime.mul(6.2)))
            .mul(0.5)
            .add(0.5);
          const ringEnv = smoothstep(0.14, 0.45, rn).mul(
            float(1.0).sub(smoothstep(0.58, 1.05, rn))
          );
          swirl.assign(safePow(spiral, 2.2).mul(ringEnv).mul(u.uSwirlRing).mul(0.85));
        });

        // Localized impact glow right between the two slammed fists (NEVER floods the whole arena!)
        const rImp = length(vLocalXZ.sub(vec2(0.0, 0.72))).div(max(u.uRadius.mul(0.78), 0.25));
        const rImpSq = sq(rImp).toVar();
        const impCore = exp(rImpSq.mul(-4.5)).mul(u.uFlash).mul(0.92).toVar();
        const impHalo = exp(rImpSq.mul(-1.9)).mul(u.uFlash).mul(0.28).toVar();

        const col0 = mix(u.uColorAmber, u.uColorGold, clamp(pool.add(swirl), 0.0, 1.0))
          .mul(pool.mul(0.65).add(swirl.mul(0.92)).add(impHalo.mul(0.78)))
          .add(mix(u.uColorGold, u.uColorHot, 0.70).mul(impCore).mul(1.15));

        const alpha = clamp(
          pool
            .mul(0.55)
            .add(swirl.mul(0.72))
            .add(impCore.mul(0.85))
            .add(impHalo.mul(0.42))
            .mul(u.uOpacity),
          0.0,
          0.90
        ).toVar();
        Discard(alpha.lessThan(0.005));

        // Strictly capped so floor reflection NEVER blooms into a white blotch!
        const col = min(
          col0.mul(u.uIntensity).mul(float(0.92).add(u.uGlobalGlow.mul(0.08))),
          vec3(1.55)
        );
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 6. Crisp Luminous Gold Shockwave Ring with Soft Radial Rays (f16-f22)      */
/*    Strictly capped & hollow interior so floor & runes stay dark & crisp!   */
/* ========================================================================== */
export function createShockwaveRingMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnShockwaveRing',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uRadius: 1.0,
      uMaxRadius: 7.4,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uColorGold: new Color('#f5b23a'),
      uColorHot: new Color('#fff5cc'),
      uColorAmber: new Color('#cf781a')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004).or(u.uRadius.lessThanEqual(0.05)));
        const p = vLocalXZ.sub(vec2(0.0, 0.35)).toVar();
        const r = length(p).toVar();
        const ang = safeAtan2(p.y, p.x).toVar();

        // Narrow crisp luminous ring lip + short fading inner rim (keeps interior dark)
        const ringW = mix(0.28, 0.46, clamp(u.uRadius.div(max(u.uMaxRadius, 1.0)), 0.0, 1.0)).toVar();
        const dr = r.sub(u.uRadius).toVar();
        const posDr = max(dr, 0.0);
        const negDr = max(dr.negate(), 0.0);
        const outerLip = exp(sq(posDr.div(ringW.mul(0.44))).negate());
        const innerTail = exp(sq(negDr.div(ringW.mul(1.35))).negate());
        const ring = select(dr.greaterThanEqual(0.0), outerLip, innerTail).toVar();
        const crest = exp(sq(abs(dr).div(ringW.mul(0.28))).negate()).toVar();

        // Crisp radial golden streaks fanning right around the expanding ring front (matches f16-f21!)
        const ca = cos(ang).toVar();
        const sa = sin(ang).toVar();
        const rayA = snoise01(vec3(ca.mul(9.0), sa.mul(9.0), u.uLocalTime.mul(0.6)));
        const rayB = snoise01(vec3(ca.mul(19.0), sa.mul(19.0), 2.4));
        const rays = smoothstep(0.30, 0.88, rayA.mul(0.60).add(rayB.mul(0.40))).toVar();

        // Subtle radial streaks matching GLSL `exp(-safePow((r - (uRadius - ringW * 0.55)) / ..., 2.0))`
        // where GLSL `safePow(x, 2)` clamped negative `x` to 0 (`bandFade = 1` inside the band center).
        const bandArg = r.sub(u.uRadius.sub(ringW.mul(0.55))).div(max(ringW.mul(2.2), 0.45));
        const bandFade = exp(sq(max(bandArg, 0.0)).negate());
        const streakGlow = rays.mul(bandFade).mul(0.48).toVar();

        const col0 = mix(u.uColorAmber, u.uColorGold, clamp(ring.add(rays.mul(0.35)), 0.0, 1.0))
          .mul(ring.mul(0.72).add(streakGlow))
          .add(mix(u.uColorGold, u.uColorHot, 0.75).mul(crest).mul(1.15));

        const alpha = clamp(
          crest.mul(0.82).add(ring.mul(0.48)).add(streakGlow.mul(0.52)).mul(u.uOpacity),
          0.0,
          0.90
        ).toVar();
        Discard(alpha.lessThan(0.005));

        const col = min(
          col0.mul(u.uIntensity).mul(float(0.92).add(u.uGlobalGlow.mul(0.08))),
          vec3(1.85)
        );
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 7. Upward Impact Splash Spike Burst Material (f16-f18)                     */
/* ========================================================================== */
export function createImpactSplashMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnImpactSplash',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uOpacity: 0.0,
      uIntensity: 1.0,
      uProgress: 0.0,
      uColorGold: new Color('#f5b23a'),
      uColorHot: new Color('#fff7d6')
    },
    (u) => {
      const vUv = varying(uv());

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));
        const across = abs(vUv.x.mul(2.0).sub(1.0));
        const core = exp(sq(across).mul(-12.0)).toVar();
        const lenFade = smoothstep(0.0, 0.12, vUv.y).mul(
          float(1.0).sub(smoothstep(0.45, 1.0, vUv.y))
        );
        const reach = float(1.0).sub(
          smoothstep(u.uProgress.mul(1.15).sub(0.18), u.uProgress.mul(1.15).add(0.05), vUv.y)
        );
        const mask = core.mul(lenFade).mul(reach).toVar();
        Discard(mask.mul(u.uOpacity).lessThan(0.008));

        const col = min(
          mix(u.uColorGold, u.uColorHot, core.mul(float(1.0).sub(vUv.y.mul(0.45))))
            .mul(float(0.95).add(core.mul(0.72)))
            .mul(u.uIntensity)
            .mul(u.uGlobalGlow),
          vec3(1.95)
        );
        return vec4(col, clamp(mask.mul(u.uOpacity), 0.0, 0.92));
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 8. Razor-Sharp Branching Gold Floor Cracks Network Material (f16-f29+)     */
/*    Crisp sparse lightning-thin stone fracture web (NO hazy bloom wash!)    */
/* ========================================================================== */
export function createFloorCracksMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnFloorCracks',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uGrown: 0.0,
      uRadius: 5.5,
      uHeat: 1.0,
      uOpacity: 0.0,
      uColorGold: new Color('#f5b23a'),
      uColorHot: new Color('#fff7d4'),
      uColorAmber: new Color('#cc6e12')
    },
    (u) => {
      const vLocalXZ = varying(positionGeometry.xz);

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004).or(u.uGrown.lessThanEqual(0.01)));

        const p = vLocalXZ.sub(vec2(0.0, 0.35)).toVar();
        const r = length(p).toVar();
        const maxR = max(u.uRadius, 0.5);
        const rn = r.div(maxR).toVar();
        Discard(rn.greaterThan(1.12));

        // Jagged polygonal fracture warp
        const warp = vec2(
          snoise3(vec3(p.mul(1.25), 1.3)),
          snoise3(vec3(p.mul(1.25), 7.9))
        ).mul(0.28);
        const wp = p.add(warp).toVar();

        // Larger bold Voronoi stone plates (clean angular cracks)
        const v1x = voronoiEdge(wp.mul(0.48).add(vec2(1.4, -0.8)));

        // 6 crisp radial main cracks radiating toward foreground & sides
        const ang = safeAtan2(wp.y, wp.x).toVar();
        const radialSpoke = abs(
          sin(ang.mul(3.0).add(0.55).add(snoise3(vec3(p.mul(0.75), 4.1)).mul(0.62)))
        );
        const radialDist = radialSpoke.mul(float(0.24).add(rn.mul(0.60)));

        const widthTap = mix(1.05, 0.38, smoothstep(0.18, 1.0, rn)).toVar();
        const dPrimary = min(v1x, radialDist.mul(0.96)).toVar();

        // Razor-thin bright core + minimal tight golden halo so dark floor stone stays dark!
        const coreLine = float(1.0).sub(
          smoothstep(widthTap.mul(0.006), widthTap.mul(0.026), dPrimary)
        );
        const glowLine = float(1.0).sub(
          smoothstep(widthTap.mul(0.012), widthTap.mul(0.075), dPrimary)
        );

        const edgeJit = snoise3(vec3(cos(ang).mul(2.0), sin(ang).mul(2.0), 9.2)).mul(0.16).toVar();
        const reach = float(1.0).sub(
          smoothstep(u.uGrown.sub(0.10).add(edgeJit), u.uGrown.add(0.04).add(edgeJit), rn)
        );
        const outerFade = float(1.0).sub(
          smoothstep(float(0.78).add(edgeJit), float(1.06).add(edgeJit), rn)
        );
        const pulse = sin(r.mul(4.2).sub(u.uLocalTime.mul(4.5))).mul(0.12).add(0.88);

        const coreMask = coreLine.mul(reach).mul(outerFade).toVar();
        const haloMask = glowLine.mul(reach).mul(outerFade).toVar();

        const col0 = u.uColorAmber
          .mul(haloMask)
          .mul(0.28)
          .mul(u.uHeat)
          .add(u.uColorGold.mul(haloMask.mul(0.22).add(coreMask.mul(0.92))).mul(u.uHeat))
          .add(u.uColorHot.mul(coreMask).mul(1.05).mul(safePow(u.uHeat, 0.85)));

        const alpha = clamp(
          coreMask.mul(0.92).add(haloMask.mul(0.26)).mul(u.uOpacity),
          0.0,
          0.95
        ).toVar();
        Discard(alpha.lessThan(0.006));

        const col = min(
          col0.mul(pulse).mul(float(0.92).add(u.uGlobalGlow.mul(0.08))),
          vec3(1.85)
        );
        return vec4(col, alpha);
      })();

      return { outputNode };
    }
  );
}

/* ========================================================================== */
/* 9. Falling DARK Brown-Black Sand Curtain Streams (crumble f22-f29!)        */
/* ========================================================================== */
export function createSandStreamMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnSandStream',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.0,
      uPourProgress: 0.0,
      uTopDrop: 0.0,
      uColorSandDark: new Color('#110d0a'),
      uColorSandMid: new Color('#473c32'),
      uColorGold: new Color('#f5b23a'),
      uColorGoldHot: new Color('#fff3c4'),
      uColorAmber: new Color('#c96a12')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vSeed = varyingProperty('float', 'vSeed');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vWorldNormal = varyingProperty('vec3', 'vWorldNormal');

      const vertexNode = Fn(() => {
        const texUv = uv();
        const aSeed = attribute('aSeed', 'float');
        vUv.assign(texUv);
        vSeed.assign(aSeed);

        const sway = sin(texUv.y.mul(4.2).add(u.uLocalTime.mul(4.5)).add(aSeed.mul(3.1)))
          .mul(0.04)
          .mul(float(1.0).sub(texUv.y));
        const pos = vec3(positionGeometry.x.add(sway), positionGeometry.y, positionGeometry.z);

        const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).toVar();
        vWorldPos.assign(worldPos.xyz);
        vWorldNormal.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));

        const a = vUv.x.mul(6.2831853);
        const h = vUv.y;

        const maxH = mix(1.0, 0.36, u.uTopDrop).toVar();
        Discard(h.greaterThan(maxH.add(0.08)));

        // Rapid downward cascading vertical DARK sand ribbons (matches f23, f26, f29!)
        const np = vec3(
          cos(a).mul(2.8),
          h.mul(1.9).add(u.uLocalTime.mul(3.4)),
          sin(a).mul(2.8)
        )
          .add(vec3(vSeed.mul(4.1)))
          .toVar();
        const strands = fbm3(np).mul(0.5).add(0.5).toVar();
        const fine = snoise01(np.mul(3.2).add(vec3(0.0, u.uLocalTime.mul(4.8), 0.0)));

        const topFeather = float(1.0).sub(smoothstep(maxH.sub(0.16), maxH.add(0.04), h));
        const botReach = smoothstep(
          float(1.0).sub(u.uPourProgress).sub(0.14),
          float(1.0).sub(u.uPourProgress).add(0.08),
          h
        );
        const botFeather = smoothstep(0.0, 0.10, h);

        const N = safeNorm3(vWorldNormal);
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        const ndv = abs(dot(N, V)).toVar();
        const fres = safePow(float(1.0).sub(ndv), 2.2);

        const strandMask = smoothstep(0.20, 0.72, strands.mul(0.75).add(fine.mul(0.25)));
        const alpha = strandMask
          .mul(topFeather)
          .mul(botReach)
          .mul(botFeather)
          .mul(smoothstep(0.04, 0.32, ndv))
          .mul(u.uOpacity)
          .toVar();
        Discard(alpha.lessThan(0.012));

        // Rich DARK brown-black sand curtains pouring down chest/face (matches f23, f26!)
        const col0 = mix(u.uColorSandDark.mul(0.38), u.uColorSandMid.mul(0.48), strands.mul(0.48));
        const underGlow = float(1.0).sub(smoothstep(0.0, 0.36, h)).mul(0.26);
        const sparkle = safePow(
          snoise01(
            vec3(
              vWorldPos.x.mul(16.0),
              vWorldPos.y.mul(8.0).add(u.uLocalTime.mul(8.5)),
              vWorldPos.z.mul(16.0)
            )
          ),
          14.5
        );
        const col1 = col0
          .add(mix(u.uColorAmber, u.uColorGold, 0.45).mul(fres.mul(0.18).add(underGlow.mul(0.38))))
          .add(u.uColorGoldHot.mul(sparkle).mul(1.25).mul(u.uGlobalGlow));

        const col = min(col1, vec3(1.40));
        return vec4(col, clamp(alpha, 0.0, 0.96));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 10. Central Collapsing DARK Sand Heap / Dune Material (f26-f29+)           */
/* ========================================================================== */
export function createSandHeapMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnSandHeap',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uLocalTime: 0,
      uOpacity: 0.0,
      uHeat: 1.0,
      uColorSandDark: new Color('#130f0c'),
      uColorSandMid: new Color('#4d4137'),
      uColorSandLit: new Color('#8f8072'),
      uColorGold: new Color('#f5b23a'),
      uColorGoldHot: new Color('#fff3c4'),
      uColorAmber: new Color('#c96a12')
    },
    (u) => {
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vWorldNormal = varyingProperty('vec3', 'vWorldNormal');
      const vH = varyingProperty('float', 'vH');

      const vertexNode = Fn(() => {
        vH.assign(attribute('aBodyMeta', 'vec4').w);
        const worldPos = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
        vWorldPos.assign(worldPos.xyz);
        vWorldNormal.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(worldPos));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.004));
        const N = safeNorm3(vWorldNormal).toVar();
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        const ndv = clamp(dot(N, V), 0.0, 1.0);
        const fres = safePow(float(1.0).sub(ndv), 2.4);

        // Streaky vertical dark sand flowing down the collapsing heap!
        const flow = fbm3(
          vec3(
            vWorldPos.x.mul(3.6),
            vWorldPos.y.mul(1.8).add(u.uLocalTime.mul(2.6)),
            vWorldPos.z.mul(3.6)
          )
        )
          .mul(0.5)
          .add(0.5)
          .toVar();
        const grain = snoise01(vWorldPos.mul(14.0).add(vec3(0.0, u.uLocalTime.mul(3.2), 0.0)));
        const topDiff = clamp(dot(N, safeNorm3(vec3(-0.2, 0.88, 0.44))), 0.0, 1.0).toVar();

        // Rich DARK smoky charcoal-brown sand mound (central dune)
        const col0 = mix(
          u.uColorSandDark.mul(0.45),
          u.uColorSandMid.mul(0.56),
          flow.mul(0.62).add(grain.mul(0.38))
        );
        const col1 = mix(col0, u.uColorSandLit.mul(0.44), topDiff.mul(0.30)).mul(
          float(0.26).add(topDiff.mul(0.66))
        );

        const baseGlow = float(1.0).sub(smoothstep(0.0, 0.34, vH)).mul(u.uHeat);
        const sparkle = safePow(
          snoise01(vWorldPos.mul(18.0).add(vec3(0.0, u.uLocalTime.mul(6.0), 0.0))),
          13.5
        );
        const col2 = col1
          .add(mix(u.uColorAmber, u.uColorGold, 0.45).mul(fres.mul(0.24).add(baseGlow.mul(0.32))))
          .add(u.uColorGoldHot.mul(sparkle).mul(1.55).mul(u.uHeat).mul(u.uGlobalGlow));

        const edgeFade = smoothstep(0.0, 0.16, vH).mul(
          float(1.0).sub(smoothstep(0.76, 1.0, vH).mul(0.55))
        );
        const alpha = clamp(
          edgeFade.mul(float(0.76).add(flow.mul(0.24))).mul(u.uOpacity),
          0.0,
          0.96
        ).toVar();
        Discard(alpha.lessThan(0.01));

        const col = min(col2, vec3(1.55));
        return vec4(col, alpha);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 11. Billowing Warm-Taupe / Smoky-Brown Dust Cloud Material                 */
/* ========================================================================== */
export function createDustCloudMaterial({ darkWeight = 0.0, swirlRate = 0.0 } = {}) {
  return createUniformNodeMaterial(
    {
      name: 'DjinnDustCloud',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: NormalBlending,
      side: DoubleSide
    },
    {
      uAge: 0,
      uOpacity: 0.0,
      uUnderGlow: 0.65,
      uDarkWeight: darkWeight,
      uSizeScale: 1.0,
      uSpreadScale: 1.0,
      uSwirlRate: swirlRate,
      uColorDust: new Color('#645c54'),
      uColorDustDark: new Color('#191512'),
      uColorDustLit: new Color('#9e958a'),
      uColorGold: new Color('#f5b23a'),
      uColorAmber: new Color('#c96a12')
    },
    (u) => {
      const vUv = varyingProperty('vec2', 'vUv');
      const vLife = varyingProperty('float', 'vLife');
      const vSeed = varyingProperty('float', 'vSeed');
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vRadial = varyingProperty('float', 'vRadial');

      const vertexNode = Fn(() => {
        const aStart = attribute('aStart', 'vec3');
        const aVel = attribute('aVel', 'vec3');
        const aParams = attribute('aParams', 'vec4');

        vUv.assign(uv());
        vSeed.assign(aParams.w);
        vLife.assign(-1.0);
        vWorldPos.assign(vec3(0.0));
        vRadial.assign(0.0);

        const t = u.uAge.sub(aParams.x).toVar();
        const life = max(aParams.y, 0.01);
        const uLife = t.div(life).toVar();

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(t.greaterThan(0.0).and(uLife.lessThan(1.0)), () => {
          vLife.assign(uLife);

          const drag = 0.65;
          const moveFactor = float(1.0).sub(exp(t.mul(-drag))).div(drag).toVar();
          const localPos = aStart
            .add(
              vec3(
                aVel.x.mul(moveFactor).mul(u.uSpreadScale),
                aVel.y.mul(moveFactor).add(t.mul(0.10)),
                aVel.z.mul(moveFactor).mul(u.uSpreadScale)
              )
            )
            .toVar();

          If(abs(u.uSwirlRate).greaterThan(0.01), () => {
            const ang = u.uSwirlRate.mul(t).toVar();
            const cs = cos(ang).toVar();
            const sn = sin(ang).toVar();
            const lx = localPos.x.toVar();
            const lz = localPos.z.toVar();
            localPos.x.assign(lx.mul(cs).sub(lz.mul(sn)));
            localPos.z.assign(lx.mul(sn).add(lz.mul(cs)));
          });

          localPos.y.assign(max(localPos.y, 0.22));
          vRadial.assign(length(localPos.xz));

          const grow = float(0.58).add(safePow(clamp(uLife, 0.0, 1.0), 0.62).mul(0.82));
          const sz = aParams.z.mul(grow).mul(u.uSizeScale).toVar();

          const rot = aParams.w
            .sub(0.5)
            .mul(6.283)
            .add(uLife.mul(select(aParams.w.greaterThan(0.5), float(1.05), float(-1.05))))
            .toVar();
          const c = cos(rot);
          const s = sin(rot);
          const rPos = vec2(
            positionGeometry.x.mul(c).sub(positionGeometry.y.mul(s)),
            positionGeometry.x.mul(s).add(positionGeometry.y.mul(c))
          ).mul(sz);

          // View-space billboard expansion is algebraically identical to world-space
          // `worldCenter + camRight * rPos.x + camUp * rPos.y` and preserves `mvPos.z` for `softFade`.
          const worldCenter = modelWorldMatrix.mul(vec4(localPos, 1.0));
          vWorldPos.assign(worldCenter.xyz);
          const mvCenter = cameraViewMatrix.mul(worldCenter);
          const viewPos = vec4(mvCenter.xy.add(rPos), mvCenter.z, 1.0);
          clipPos.assign(cameraProjectionMatrix.mul(viewPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        // Sample scene depth unconditionally ahead of Discard for WGSL uniform control flow.
        const depthFade = softFade(vWorldPos, 0.65).toVar();

        Discard(vLife.lessThan(0.0).or(u.uOpacity.lessThanEqual(0.004)));

        const p = vUv.mul(2.0).sub(1.0).toVar();
        const d2 = dot(p, p).toVar();
        Discard(d2.greaterThanEqual(1.0));

        const np = vec3(p.mul(1.95), vSeed.mul(13.7).add(vLife.mul(0.52))).toVar();
        const n1 = fbm3(np).mul(0.5).add(0.5).toVar();
        const n2 = snoise01(np.mul(2.1).add(vec3(4.3, 1.7, 2.9))).toVar();
        const radial = float(1.0).sub(d2);
        const billow = radial.mul(
          float(0.48).add(smoothstep(0.18, 0.86, n1.mul(0.7).add(n2.mul(0.3))).mul(0.52))
        );

        const lifeFade = smoothstep(0.0, 0.14, vLife).mul(
          float(1.0).sub(smoothstep(0.62, 1.0, vLife))
        );
        const alpha = smoothstep(0.08, 0.78, billow)
          .mul(lifeFade)
          .mul(u.uOpacity)
          .mul(mix(0.38, 1.0, depthFade))
          .toVar();
        Discard(alpha.lessThan(0.008));

        const nz = safeSqrt(float(1.0).sub(d2));
        const fakeN = safeNorm3(
          vec3(p.x.add(n1.sub(0.5).mul(0.5)), p.y.add(n2.sub(0.5).mul(0.5)), nz)
        ).toVar();
        const topLit = clamp(fakeN.y.mul(0.55).add(0.45), 0.0, 1.0).toVar();
        const botMask = clamp(fakeN.y.negate().mul(0.65).add(0.42), 0.0, 1.0);

        // Smoky warm-grey / taupe dust billows (less bright orange-brown!)
        const baseCol0 = mix(u.uColorDustDark, u.uColorDust, topLit.mul(0.65).add(n1.mul(0.35)));
        const baseCol1 = mix(
          baseCol0,
          u.uColorDustLit,
          smoothstep(0.45, 0.95, topLit).mul(float(1.0).sub(u.uDarkWeight)).mul(0.50)
        );
        const baseCol = mix(baseCol1, u.uColorDustDark.mul(0.45), u.uDarkWeight.mul(0.78));

        const centerProx = exp(sq(vRadial).mul(-0.14));
        const glowCol = mix(u.uColorAmber, u.uColorGold, 0.45)
          .mul(botMask)
          .mul(centerProx)
          .mul(min(u.uUnderGlow, 1.0))
          .mul(0.48);

        const col = min(baseCol.add(glowCol), vec3(0.95));
        return vec4(col, clamp(alpha, 0.0, 0.86));
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 12. Dark Silhouetted Flying Rock Debris Material (f16-f29)                 */
/* ========================================================================== */
export function createRockDebrisMaterial() {
  return createUniformNodeMaterial(
    {
      name: 'DjinnRockDebris',
      transparent: true,
      depthWrite: true,
      depthTest: true,
      blending: NormalBlending,
      side: FrontSide
    },
    {
      uUnderGlow: 0.8,
      uOpacity: 1.0,
      uCenter: new Vector3(),
      uColorRock: new Color('#0e0c0b'),
      uColorAmber: new Color('#d97a1a')
    },
    (u) => {
      const vWorldPos = varyingProperty('vec3', 'vWorldPos');
      const vWorldNormal = varyingProperty('vec3', 'vWorldNormal');

      // Custom vertexNode preserves exact `mat3(modelMatrix) * mat3(instanceMatrix) * normal`
      // on non-uniformly scaled flying debris instances, matching GLSL ROCK_VERT 1:1.
      const vertexNode = Fn((_, builder) => {
        const obj = builder.object;
        const isInstanced = Boolean(
          obj && obj.isInstancedMesh && obj.instanceMatrix && obj.instanceMatrix.isInstancedBufferAttribute
        );

        let wp;
        let wn;
        if (isInstanced) {
          const matrices = obj.instanceMatrix;
          const instMat = buffer(matrices.array, 'mat4', Math.max(matrices.count, 1)).element(
            instanceIndex
          );
          const instPos = instMat.mul(vec4(positionGeometry, 1.0));
          wp = modelWorldMatrix.mul(instPos).toVar();
          const instNorm = instMat.mul(vec4(normalGeometry, 0.0)).xyz;
          wn = modelWorldMatrix.mul(vec4(instNorm, 0.0)).xyz;
        } else {
          wp = modelWorldMatrix.mul(vec4(positionGeometry, 1.0)).toVar();
          wn = modelWorldMatrix.mul(vec4(normalGeometry, 0.0)).xyz;
        }

        vWorldPos.assign(wp.xyz);
        vWorldNormal.assign(safeNorm3(wn));
        return cameraProjectionMatrix.mul(cameraViewMatrix.mul(wp));
      })();

      const outputNode = Fn(() => {
        Discard(u.uOpacity.lessThanEqual(0.01));
        const N = safeNorm3(vWorldNormal).toVar();
        const V = safeNorm3(cameraPosition.sub(vWorldPos));
        const topDiff = clamp(dot(N, safeNorm3(vec3(-0.2, 0.85, 0.45))), 0.0, 1.0);

        const toCenter = u.uCenter.add(vec3(0.0, 0.2, 0.4)).sub(vWorldPos).toVar();
        const dist = max(length(toCenter), 0.4).toVar();
        const botGlow = clamp(
          dot(N, toCenter.div(dist)).mul(0.55).add(max(N.y.negate(), 0.0).mul(0.45)),
          0.0,
          1.0
        ).div(float(1.0).add(sq(dist).mul(0.22)));
        const fres = safePow(float(1.0).sub(clamp(dot(N, V), 0.0, 1.0)), 3.0);

        // Crisp near-black obsidian/basalt rock silhouettes popping cleanly against dust & gold glow!
        const col = u.uColorRock
          .mul(float(0.28).add(topDiff.mul(0.62)))
          .add(
            u.uColorAmber
              .mul(botGlow.mul(0.28).add(fres.mul(0.12)))
              .mul(min(u.uUnderGlow, 1.0))
          );
        return vec4(min(col, vec3(0.55)), u.uOpacity);
      })();

      return { vertexNode, outputNode };
    }
  );
}

/* ========================================================================== */
/* 13. Analytic GPU Golden Sparks, Motion-Trail Arcs & Starry Embers          */
/* ========================================================================== */
export function createSparkCloudMaterial({
  gravity = -2.2,
  drag = 0.45,
  stretch = 0.35,
  riseMode = 0.0,
  swirlRate = 0.0,
  colorCore = '#fff8dc',
  colorMid = '#f5b63b',
  colorTail = '#c46810'
} = {}) {
  return createUniformNodeMaterial(
    {
      name: 'DjinnSparkCloud',
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: AdditiveBlending,
      side: DoubleSide
    },
    {
      uAge: 0,
      uOpacity: 0.0,
      uIntensity: 1.0,
      uGravity: gravity,
      uDrag: drag,
      uStretch: stretch,
      uRiseMode: riseMode,
      uSwirlRate: swirlRate,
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
        const aParams = attribute('aParams', 'vec4');

        vUv.assign(uv());
        vSeed.assign(aParams.w);
        vLife.assign(-1.0);

        const t = u.uAge.sub(aParams.x).toVar();
        const life = max(aParams.y, 0.01);
        const uLife = t.div(life).toVar();

        const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

        If(t.greaterThan(0.0).and(uLife.lessThan(1.0)), () => {
          vLife.assign(uLife);

          const localPos = vec3(0.0).toVar();
          const curVel = vec3(0.0).toVar();

          If(u.uRiseMode.greaterThan(1.5), () => {
            const drift = t.mul(0.42);
            const jitter = sin(t.mul(5.0).add(aParams.w.mul(28.0))).mul(0.07).mul(t).toVar();
            localPos.assign(
              aStart
                .add(aVel.mul(drift))
                .add(vec3(jitter, sq(t).mul(-0.14).add(t.mul(0.14)), jitter.mul(0.5)))
            );
            curVel.assign(aVel);
          })
            .ElseIf(u.uRiseMode.greaterThan(0.5), () => {
              const d = max(u.uDrag, 0.05).toVar();
              const expDt = exp(d.negate().mul(t)).toVar();
              const ef = float(1.0).sub(expDt).div(d);
              localPos.assign(
                aStart.add(aVel.mul(ef)).add(vec3(0.0, u.uGravity.mul(0.5).mul(sq(t)), 0.0))
              );
              If(abs(u.uSwirlRate).greaterThan(0.01), () => {
                const ang = u.uSwirlRate.mul(t).add(aParams.w.mul(1.2)).toVar();
                const c = cos(ang).toVar();
                const s = sin(ang).toVar();
                const lx = localPos.x.toVar();
                const lz = localPos.z.toVar();
                localPos.x.assign(lx.mul(c).sub(lz.mul(s)));
                localPos.z.assign(lx.mul(s).add(lz.mul(c)));
              });
              localPos.x.addAssign(sin(t.mul(2.8).add(aParams.w.mul(19.0))).mul(0.18).mul(uLife));
              localPos.z.addAssign(cos(t.mul(2.4).add(aParams.w.mul(13.0))).mul(0.18).mul(uLife));
              curVel.assign(aVel.mul(expDt).add(vec3(0.0, u.uGravity.mul(t), 0.0)));
            })
            .Else(() => {
              const d = max(u.uDrag, 0.05).toVar();
              const expDt = exp(d.negate().mul(t)).toVar();
              const ef = float(1.0).sub(expDt).div(d);
              localPos.assign(
                aStart.add(aVel.mul(ef)).add(vec3(0.0, u.uGravity.mul(0.5).mul(sq(t)), 0.0))
              );
              localPos.y.assign(max(localPos.y, 0.04));
              curVel.assign(aVel.mul(expDt).add(vec3(0.0, u.uGravity.mul(t), 0.0)));
            });

          const worldCenter = modelWorldMatrix.mul(vec4(localPos, 1.0));
          const mvCenter = cameraViewMatrix.mul(worldCenter);

          const sz = aParams.z.mul(float(1.0).sub(uLife.mul(0.50))).toVar();
          const worldVel = modelWorldMatrix.mul(vec4(curVel, 0.0)).xyz;
          const screenDir = cameraViewMatrix.mul(vec4(worldVel, 0.0)).xy.toVar();
          const speed2D = length(screenDir).toVar();
          const axis = select(
            speed2D.greaterThan(0.04),
            screenDir.div(max(speed2D, 0.04)),
            vec2(0.0, 1.0)
          ).toVar();
          const perp = vec2(axis.y.negate(), axis.x);

          const elongation = float(1.0).add(clamp(speed2D.mul(u.uStretch), 0.0, 7.0));
          const quad = axis
            .mul(positionGeometry.y.mul(sz).mul(elongation))
            .add(perp.mul(positionGeometry.x.mul(sz)));

          const viewPos = vec4(mvCenter.xy.add(quad), mvCenter.z, 1.0);
          clipPos.assign(cameraProjectionMatrix.mul(viewPos));
        });

        return clipPos;
      })();

      const outputNode = Fn(() => {
        Discard(vLife.lessThan(0.0).or(u.uOpacity.lessThanEqual(0.004)));
        const p = vUv.mul(2.0).sub(1.0);
        const d2 = dot(p, p).toVar();
        Discard(d2.greaterThanEqual(1.0));

        const core = exp(d2.mul(-9.5)).toVar();
        const glow = exp(d2.mul(-2.6)).toVar();
        const twinkle = sin(vLife.mul(22.0).add(vSeed.mul(41.0))).mul(0.26).add(0.74).toVar();
        const lifeFade = smoothstep(0.0, 0.08, vLife).mul(
          float(1.0).sub(smoothstep(0.55, 1.0, vLife))
        );

        const col0 = mix(u.uColorTail, u.uColorMid, glow)
          .mul(glow)
          .mul(0.85)
          .add(u.uColorCore.mul(core).mul(1.65));
        const alpha = core
          .mul(0.88)
          .add(glow.mul(0.52))
          .mul(lifeFade)
          .mul(twinkle)
          .mul(u.uOpacity)
          .toVar();
        Discard(alpha.lessThan(0.008));

        const col = min(col0.mul(twinkle).mul(u.uIntensity).mul(u.uGlobalGlow), vec3(2.4));
        return vec4(col, clamp(alpha, 0.0, 1.0));
      })();

      return { vertexNode, outputNode };
    }
  );
}
