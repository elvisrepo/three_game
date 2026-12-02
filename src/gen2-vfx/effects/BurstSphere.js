import {
  Mesh,
  IcosahedronGeometry,
  AdditiveBlending,
  Color,
  Group,
  DoubleSide
} from 'three/webgpu';
import {
  Fn,
  Discard,
  float,
  vec2,
  vec3,
  vec4,
  clamp,
  max,
  mix,
  smoothstep,
  step,
  varyingProperty,
  positionLocal,
  normalLocal,
  modelWorldMatrix,
  cameraPosition
} from 'three/tsl';
import { fbm4, ridged, voronoi2 } from '../shaders/tsl/noise.js';
import { softFade, fresnel } from '../shaders/tsl/common.js';
import { safeNorm3, safePow } from '../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../materials/nodeShaderHelper.js';
import { LAYER } from '../core/Layers.js';
import { ObjectPool } from '../utils/ObjectPool.js';
import { Easing } from '../utils/math.js';
import { rng } from '../utils/rng.js';

export const BurstMode = Object.freeze({
  FIRE: 0, // billowing fireball
  WATER: 1, // splash dome, fresnel heavy
  AIR: 2, // thin pressure shell
  EARTH: 3, // dense dust ball
  FROST: 4, // shell of freezing vapour tearing into plates
  STORM: 5 // ionised air, filaments racing over a near-invisible shell
});

const MODE_NAMES = ['FIRE', 'WATER', 'AIR', 'EARTH', 'FROST', 'STORM'];

/* ---------------------------------------------------------------------- */
/* TSL Helpers & Per-Mode Node Graph Cache                                */
/* ---------------------------------------------------------------------- */

/** 4-stop gradient sampled by t in 0..1 (core → mid → edge → tail). */
const gradient4 = /*@__PURE__*/ Fn(([c0, c1, c2, c3, t_in]) => {
  const t = clamp(float(t_in), 0.0, 1.0);
  const a = mix(vec3(c0), vec3(c1), smoothstep(0.0, 0.34, t));
  const b = mix(a, vec3(c2), smoothstep(0.30, 0.68, t));
  return mix(b, vec3(c3), smoothstep(0.64, 1.0, t));
});

/** Threshold dissolve with emissive edge term — 1:1 port of common.glsl.js. */
const dissolveMask = /*@__PURE__*/ Fn(([noiseValue, threshold, edgeWidth]) => {
  const n = float(noiseValue);
  const th = float(threshold);
  const ew = max(float(edgeWidth), 1e-4);
  const mask = step(th, n);
  const edge = smoothstep(th, th.add(ew), n).sub(mask);
  return vec2(mask, clamp(edge, 0.0, 1.0));
});

const _burstVariantCache = new Map();

/**
 * Return a cached node-graph builder for a specific `BurstMode` (0..5).
 * Each mode is built via a JS-time branch so unused modes emit zero WGSL.
 */
function getBurstVariantBuilder(mode) {
  let buildNodes = _burstVariantCache.get(mode);
  if (buildNodes) return buildNodes;

  buildNodes = (u) => {
    const vNormalW = varyingProperty('vec3', 'vNormalW');
    const vViewDir = varyingProperty('vec3', 'vViewDir');
    const vWorldPos = varyingProperty('vec3', 'vWorldPos');
    const vDisp = varyingProperty('float', 'vDisp');

    const positionNode = Fn(() => {
      // Billowing surface: several octaves of noise pushed along the normal,
      // scrolling outward as the burst expands.
      const np = normalLocal
        .mul(float(1.6).add(u.uAge.mul(1.4)))
        .add(vec3(u.uSeed.mul(13.0)))
        .sub(vec3(0.0, u.uTime.mul(0.6), 0.0))
        .toVar();
      const n = fbm4(np).mul(0.6).add(ridged(np.mul(1.3), 4).mul(0.4)).toVar();
      vDisp.assign(n);

      const amount = u.uDisplace.mul(float(0.35).add(u.uAge.mul(0.9))).mul(u.uTurbulence);
      const displaced = positionLocal.add(normalLocal.mul(n).mul(amount)).toVar();

      const worldPos = modelWorldMatrix.mul(vec4(displaced, 1.0)).xyz.toVar();
      vWorldPos.assign(worldPos);
      vNormalW.assign(safeNorm3(modelWorldMatrix.mul(vec4(normalLocal, 0.0)).xyz));
      vViewDir.assign(cameraPosition.sub(worldPos));

      return displaced;
    })();

    const outputNode = Fn(() => {
      const N = safeNorm3(vNormalW);
      const V = safeNorm3(vViewDir);
      const fres = clamp(fresnel(N, V, 2.2), 0.0, 4.0).mul(u.uFresnel).toVar();
      const heat = clamp(vDisp.mul(0.5).add(0.5), 0.0, 1.0).toVar();

      // Dissolve the shell away over the burst's life.
      const dis = dissolveMask(heat, u.uAge.mul(1.15).sub(0.15), 0.3).toVar();
      const oneMinusAge = float(1.0).sub(u.uAge);

      let color;
      let alpha;

      if (mode === BurstMode.FIRE) {
        color = gradient4(
          u.uColorA,
          u.uColorB,
          u.uColorC,
          u.uColorC.mul(0.15),
          float(1.0).sub(heat)
        ).add(dis.y.mul(u.uColorA).mul(3.0));
        alpha = u.uOpacity.mul(oneMinusAge).mul(float(0.55).add(fres.mul(0.8))).mul(dis.x);
      } else if (mode === BurstMode.WATER) {
        // Splash dome: vertex billowing noise doubles as foam mask.
        const crestFoam = smoothstep(0.5, 0.95, heat).toVar();
        const bubbleCoord = vNormalW.xy
          .mul(11.0)
          .add(vec2(vNormalW.z.mul(4.0).add(u.uSeed)));
        const bubbles = float(1.0).sub(smoothstep(0.05, 0.55, voronoi2(bubbleCoord).x));
        const base = mix(u.uColorA, u.uColorB, heat.mul(0.85));
        color = mix(base, u.uColorC.mul(float(0.75).add(bubbles.mul(0.5))), crestFoam).add(
          u.uColorC.mul(fres).mul(0.9)
        );
        alpha = u.uOpacity
          .mul(oneMinusAge)
          .mul(float(0.2).add(fres.mul(0.85)).add(crestFoam.mul(0.8)))
          .mul(dis.x);
      } else if (mode === BurstMode.AIR) {
        color = mix(u.uColorA, u.uColorB, fres);
        alpha = u.uOpacity.mul(oneMinusAge).mul(fres).mul(0.85).mul(dis.x);
      } else if (mode === BurstMode.EARTH) {
        color = mix(u.uColorA, u.uColorB, heat.mul(0.8));
        alpha = u.uOpacity.mul(oneMinusAge).mul(float(0.5).add(heat.mul(0.4))).mul(dis.x);
      } else if (mode === BurstMode.FROST) {
        // Freezing vapour tearing into crystallised plates.
        const plates = smoothstep(0.42, 0.95, heat).toVar();
        const rimeCoord = vNormalW.xy
          .mul(9.0)
          .add(vec2(vNormalW.z.mul(3.0).add(u.uSeed)));
        const rime = float(1.0).sub(smoothstep(0.05, 0.55, voronoi2(rimeCoord).x));
        const base = mix(u.uColorA, u.uColorB, heat.mul(0.9));
        color = mix(base, u.uColorC.mul(float(0.7).add(rime.mul(0.6))), plates).add(
          u.uColorC.mul(fres).mul(1.3)
        );
        alpha = u.uOpacity
          .mul(oneMinusAge)
          .mul(float(0.16).add(fres.mul(0.95)).add(plates.mul(0.7)))
          .mul(dis.x);
      } else {
        /* STORM — ionised air filaments + fresnel rim over an empty shell. */
        const filCoord = vNormalW
          .mul(float(5.0).add(u.uAge.mul(7.0)))
          .add(vec3(u.uSeed.mul(9.0)))
          .add(vec3(0.0, u.uTime.mul(3.4), 0.0));
        const fil = ridged(filCoord, 4);
        const arcs = smoothstep(0.80, 0.97, fil).mul(float(1.0).sub(u.uAge.mul(0.6))).toVar();
        const rim = safePow(fres, 1.6).toVar();
        const base = mix(u.uColorA, u.uColorB, heat.mul(0.5));
        color = mix(base, u.uColorC, arcs)
          .add(u.uColorC.mul(rim).mul(1.2))
          .add(u.uColorC.mul(arcs).mul(2.4));
        alpha = u.uOpacity.mul(oneMinusAge).mul(rim.mul(0.55).add(arcs.mul(0.9))).mul(dis.x);
      }

      const finalAlpha = clamp(alpha, 0.0, 1.0).mul(softFade(vWorldPos, 0.6)).toVar();
      Discard(finalAlpha.lessThan(0.004));

      const finalColor = color.mul(
        u.uIntensity.mul(u.uGlobalGlow).mul(mix(0.7, 1.0, u.uShaderIntensity))
      );
      return vec4(finalColor, finalAlpha);
    })();

    return { positionNode, outputNode };
  };

  _burstVariantCache.set(mode, buildNodes);
  return buildNodes;
}

/**
 * Pooled expanding shells used for every element's impact.
 *
 * One shared icosphere geometry, one material per pooled instance (so uniforms
 * stay independent) and six JS-time TSL shader modes.
 */
export class BurstSystem {
  constructor(scene) {
    this.group = new Group();
    this.group.name = 'Bursts';
    scene.add(this.group);

    this.geometry = new IcosahedronGeometry(1, 4);
    this.pools = new Map();
    this.active = [];
  }

  _poolFor(mode) {
    let pool = this.pools.get(mode);
    if (!pool) {
      pool = new ObjectPool(
        () => this._create(mode),
        (burst) => {
          burst.mesh.visible = false;
          this.group.remove(burst.mesh);
        }
      );
      this.pools.set(mode, pool);
    }
    return pool;
  }

  _create(mode) {
    const modeLabel = MODE_NAMES[mode] ?? String(mode);
    const material = createUniformNodeMaterial(
      {
        name: `BurstSphere:${modeLabel}`,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: AdditiveBlending,
        side: DoubleSide,
        toneMapped: false,
        fog: false
      },
      {
        uAge: 0,
        uSeed: rng.random(),
        uDisplace: 0.45,
        uTurbulence: 1,
        uIntensity: 1,
        uFresnel: 1,
        uOpacity: 1,
        uColorA: new Color(1, 0.9, 0.6),
        uColorB: new Color(1, 0.45, 0.1),
        uColorC: new Color(0.4, 0.08, 0.03)
      },
      getBurstVariantBuilder(mode)
    );

    const mesh = new Mesh(this.geometry, material);
    mesh.layers.set(LAYER.VFX);
    mesh.renderOrder = 14;
    mesh.frustumCulled = false;

    return { mesh, material, mode, age: 0, life: 1, radius: 1, endRadius: 2 };
  }

  /**
   * Put one shell of every mode in the scene, visible, for a warm-up render.
   *
   * Each compile-time mode is its own program, built on the first impact that
   * asks for it. See `DecalSystem#prewarm`.
   *
   * @returns {() => void} release
   */
  prewarm() {
    const warmed = Object.values(BurstMode).map((mode) => {
      const burst = this._poolFor(mode).acquire();
      burst.mesh.visible = true;
      this.group.add(burst.mesh);
      return burst;
    });

    return () => {
      for (const burst of warmed) this._poolFor(burst.mode).release(burst);
    };
  }

  /**
   * @param {number} mode BurstMode.*
   * @param {THREE.Vector3} position
   */
  spawn(mode, position, options = {}) {
    const {
      radius = 0.4,
      endRadius = 3,
      life = 0.9,
      intensity = 1,
      opacity = 1,
      fresnel: fresnelScale = 1,
      displace = 0.45,
      turbulence = 1,
      colorA = null,
      colorB = null,
      colorC = null,
      squash = 1
    } = options;

    const burst = this._poolFor(mode).acquire();
    const u = burst.material.uniforms;

    burst.age = 0;
    burst.life = Math.max(0.05, life);
    burst.radius = radius;
    burst.endRadius = endRadius;
    burst.squash = squash;

    u.uAge.value = 0;
    u.uSeed.value = rng.random() * 10;
    u.uIntensity.value = intensity;
    u.uOpacity.value = opacity;
    u.uFresnel.value = fresnelScale;
    u.uDisplace.value = displace;
    u.uTurbulence.value = turbulence;
    if (colorA) u.uColorA.value.copy(colorA);
    if (colorB) u.uColorB.value.copy(colorB);
    if (colorC) u.uColorC.value.copy(colorC);

    burst.mesh.position.copy(position);
    burst.mesh.scale.setScalar(radius);
    burst.mesh.visible = true;
    this.group.add(burst.mesh);
    this.active.push(burst);
    return burst;
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const burst = this.active[i];
      burst.age += dt;
      const t = Math.min(1, burst.age / burst.life);
      burst.material.uniforms.uAge.value = t;

      // Fast expansion that eases out — the classic explosion silhouette.
      const scale = burst.radius + (burst.endRadius - burst.radius) * Easing.outQuint(t);
      burst.mesh.scale.set(scale, scale * burst.squash, scale);

      if (t >= 1) {
        this.active.splice(i, 1);
        this._poolFor(burst.mode).release(burst);
      }
    }
  }

  clear() {
    for (const burst of this.active) this._poolFor(burst.mode).release(burst);
    this.active.length = 0;
  }

  dispose() {
    this.clear();
    for (const pool of this.pools.values()) pool.dispose((burst) => burst.material.dispose());
    this.pools.clear();
    this.geometry.dispose();
    this.group.parent?.remove(this.group);
  }
}
