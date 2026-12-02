import {
  Mesh,
  PlaneGeometry,
  AdditiveBlending,
  NormalBlending,
  Color,
  Group
} from 'three/webgpu';
import {
  Fn,
  Discard,
  float,
  vec2,
  vec3,
  vec4,
  abs,
  clamp,
  cos,
  dot,
  floor,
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
  modelWorldMatrix
} from 'three/tsl';
import { fbm3, ridged, snoise3, snoise01, voronoi2 } from '../shaders/tsl/noise.js';
import { safeAtan2, safeNorm3, safePow, safeSqrt, sq } from '../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../materials/nodeShaderHelper.js';
import { LAYER } from '../core/Layers.js';
import { ObjectPool } from '../utils/ObjectPool.js';
import { rng } from '../utils/rng.js';

/**
 * SCORCH, SHOCKWAVE, FROST and ARC are used by the live abilities; the rest are
 * generic ground marks kept for whatever gets built next, and cost nothing until
 * one is spawned (three compiles a program per decal type, on first use).
 */
export const DecalType = Object.freeze({
  SCORCH: 0, // burnt ground with cooling embers  (fire / thunder)
  RIPPLE: 1, // expanding water ring              (water)
  CRACK: 2, // radial fractures with hot glow     (earth)
  SHOCKWAVE: 3, // thin expanding ring            (all impacts)
  DUSTRING: 4, // soft ground-hugging dust puff   (earth / wind)
  FOAM: 5, // spreading sea foam over wet stone   (water)
  FROST: 6, // rime creeping outward in plates    (ice)
  ARC: 7 // branching electric burn               (thunder)
});

const DECAL_NAMES = ['SCORCH', 'RIPPLE', 'CRACK', 'SHOCKWAVE', 'DUSTRING', 'FOAM', 'FROST', 'ARC'];

/**
 * Depth of settled snow at q (metres from the centre of the patch), ~0..1.
 *
 * Three scales, because that is what makes powder read as powder rather than
 * as a texture: banked drifts you can see the shape of, the shouldered slabs
 * where the crust has packed and cracked, and a fine grain on top for the
 * light to catch. It is a *height* field — the FROST decal differentiates it
 * for a normal, which is the whole reason the patch stops looking flat.
 */
const snowDepth = /*@__PURE__*/ Fn(([q_in, seed_in, sharpness_in]) => {
  const q = vec2(q_in);
  const seed = float(seed_in);
  const sharpness = float(sharpness_in);
  const drift = fbm3(vec3(q.mul(0.85), seed)).mul(0.5).add(0.5);
  const cell = voronoi2(q.mul(sharpness.mul(0.9).add(1.4)).add(seed.mul(7.0)));
  const slabs = smoothstep(0.0, 0.55, cell.x).mul(0.30).add(cell.y.mul(0.12));
  const grain = snoise01(vec3(q.mul(sharpness.mul(5.0).add(7.0)), seed.mul(3.0))).mul(0.15);
  return drift.mul(0.60).add(slabs).add(grain);
});

const _decalVariantCache = new Map();

/**
 * Return a cached node-graph builder for a specific `DecalType` (0..7).
 * Each variant is built via a JS-time branch so unused modes emit zero WGSL.
 */
function getDecalVariantBuilder(type) {
  let buildNodes = _decalVariantCache.get(type);
  if (buildNodes) return buildNodes;

  buildNodes = (u) => {
    // Only FROST uses vLight (key light rotated into the yawed quad's frame so
    // snow relief stays consistent with the scene sun regardless of decal yaw).
    let vLight = null;
    if (type === DecalType.FROST) {
      const ax = safeNorm3(modelWorldMatrix.mul(vec4(1.0, 0.0, 0.0, 0.0)).xyz, vec3(1.0, 0.0, 0.0));
      const ay = safeNorm3(modelWorldMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz, vec3(0.0, 1.0, 0.0));
      const az = safeNorm3(modelWorldMatrix.mul(vec4(0.0, 0.0, 1.0, 0.0)).xyz, vec3(0.0, 0.0, 1.0));
      vLight = varying(
        safeNorm3(vec3(dot(u.uLightDir, ax), dot(u.uLightDir, ay), dot(u.uLightDir, az).negate()))
      );
    }

    const outputNode = Fn(() => {
      const c = uv().sub(0.5).mul(2.0).toVar();
      const d = length(c).toVar();
      Discard(d.greaterThan(1.0));

      const fadeOut = float(1.0).sub(smoothstep(0.55, 1.0, u.uAge)).toVar();
      const alpha = float(0.0).toVar();
      const color = vec3(u.uColorA).toVar();

      if (type === DecalType.SCORCH) {
        const n = fbm3(vec3(c.mul(2.4), u.uSeed.mul(13.0)));
        const burn = float(1.0).sub(smoothstep(0.15, 1.0, d.add(n.mul(0.45))));
        const e0 = max(0.0, snoise3(vec3(c.mul(6.0), u.uSeed.mul(9.0).add(u.uTime.mul(0.35)))));
        const embers = sq(sq(e0)).toVar();

        alpha.assign(burn.mul(fadeOut.mul(0.85)));
        const base = mix(u.uColorA, u.uColorB, embers.mul(float(1.0).sub(u.uAge)));
        const glow = embers
          .mul(u.uColorB)
          .mul(2.5)
          .mul(float(1.0).sub(smoothstep(0.0, 0.6, u.uAge)));
        color.assign(base.add(glow));
      } else if (type === DecalType.RIPPLE) {
        const radius = mix(0.05, 1.0, safeSqrt(u.uAge)).toVar();
        const ring = float(1.0)
          .sub(smoothstep(0.0, max(u.uWidth, 1e-5), abs(d.sub(radius))))
          .mul(step(1e-5, u.uWidth))
          .toVar();
        const inner = float(1.0).sub(smoothstep(radius.sub(0.35), radius, d)).mul(0.22);
        const wobble = snoise3(vec3(c.mul(5.0), u.uSeed.mul(4.0).add(u.uTime)))
          .mul(0.25)
          .add(0.75);

        alpha.assign(ring.mul(wobble).add(inner).mul(fadeOut));
        color.assign(mix(u.uColorA, u.uColorB, ring));
      } else if (type === DecalType.CRACK) {
        const ang = safeAtan2(c.y, c.x);
        const branch = ridged(vec3(cos(ang), sin(ang), u.uSeed.mul(5.0)).mul(2.6), 4);
        const spread = smoothstep(0.0, 0.45, u.uAge).toVar();
        const radialLo = spread.mul(0.35);
        const radialHi = max(spread, radialLo.add(1e-5));
        const radial = float(1.0).sub(smoothstep(radialLo, radialHi, d)).mul(step(1e-5, spread));
        const crackLo = min(float(0.55).sub(u.uWidth.mul(0.35)), 0.849);
        const crack = smoothstep(crackLo, 0.85, branch).mul(radial).toVar();
        const glow = crack.mul(float(1.0).sub(smoothstep(0.1, 0.8, u.uAge))).toVar();

        alpha.assign(clamp(crack.mul(0.95).mul(fadeOut), 0.0, 1.0));
        color.assign(mix(u.uColorA, u.uColorB, glow).add(u.uColorB.mul(glow).mul(1.8)));
      } else if (type === DecalType.SHOCKWAVE) {
        const agePow = select(u.uAge.greaterThan(0.0), safePow(u.uAge, 0.55), float(0.0));
        const radius = mix(0.0, 1.0, agePow);
        const ring = float(1.0)
          .sub(smoothstep(0.0, max(u.uWidth, 1e-5), abs(d.sub(radius))))
          .mul(step(1e-5, u.uWidth))
          .toVar();

        alpha.assign(ring.mul(float(1.0).sub(u.uAge)).mul(0.9));
        color.assign(mix(u.uColorA, u.uColorB, ring));
      } else if (type === DecalType.DUSTRING) {
        const agePow = select(u.uAge.greaterThan(0.0), safePow(u.uAge, 0.4), float(0.0));
        const radius = mix(0.1, 1.0, agePow).toVar();
        const n = fbm3(vec3(c.mul(3.1), u.uSeed.mul(7.0).add(u.uTime.mul(0.2)))).toVar();
        const puff = float(1.0)
          .sub(smoothstep(radius.mul(0.35), radius, d))
          .mul(n.mul(0.5).add(0.6));

        alpha.assign(puff.mul(float(1.0).sub(u.uAge)).mul(0.7));
        color.assign(mix(u.uColorA, u.uColorB, n.mul(0.5).add(0.5)));
      } else if (type === DecalType.FOAM) {
        // A sheet of foam thrown outward by the impact, which then drains from
        // the middle and dries back into a ring, over wet stone that darkens and
        // slowly evaporates.
        const agePow = select(u.uAge.greaterThan(0.0), safePow(u.uAge, 0.42), float(0.0));
        const front = mix(0.12, 1.0, agePow);
        const n = fbm3(vec3(c.mul(2.6), u.uSeed.mul(17.0).add(u.uTime.mul(0.12)))).toVar();
        const ang = safeAtan2(c.y, c.x);
        const fingers = snoise3(vec3(cos(ang), sin(ang), u.uSeed.mul(3.0)).mul(3.5))
          .mul(0.32)
          .add(0.68);
        const edge = d.add(n.mul(0.26)).toVar();
        const reach = front.mul(fingers).toVar();

        const sheet = float(1.0).sub(smoothstep(reach.sub(0.3), reach, edge)).toVar();
        const drain = smoothstep(
          reach.mul(u.uAge).mul(0.9).sub(0.05),
          reach.mul(u.uAge).add(0.3),
          edge.add(n.mul(0.12))
        );
        const foam = sheet.mul(mix(1.0, drain, smoothstep(0.12, 0.85, u.uAge)));

        const cell = voronoi2(c.mul(9.0).add(u.uSeed.mul(30.0)));
        const bubbles = float(1.0).sub(smoothstep(0.04, 0.55, cell.x));
        const rim = float(1.0)
          .sub(smoothstep(0.0, 0.09, abs(edge.sub(reach))))
          .mul(float(1.0).sub(u.uAge));

        const wet = sheet.mul(float(1.0).sub(smoothstep(0.3, 1.0, u.uAge)));
        const mask = clamp(foam.mul(bubbles.mul(0.65).add(0.5)).add(rim.mul(0.9)), 0.0, 1.0).toVar();
        alpha.assign(clamp(wet.mul(0.5).add(mask), 0.0, 1.0).mul(fadeOut));
        color.assign(mix(u.uColorA, u.uColorB, clamp(mask.mul(1.3), 0.0, 1.0)));
      } else if (type === DecalType.FROST) {
        // Snow driven into the ground where the cold went through it.
        const seed = u.uSeed.mul(37.0).toVar();
        const sharp = clamp(u.uWidth, 0.05, 4.0).toVar();
        const q = c.mul(max(0.35, u.uRadius)).toVar();

        /* ---- the drift: a ragged reach, never a disc ---- */
        const warp = vec2(
          fbm3(vec3(q.mul(0.55), seed)),
          fbm3(vec3(q.mul(0.55), seed.add(5.7)))
        ).mul(0.45);
        const lobes = fbm3(vec3(q.mul(0.8).add(warp), seed.add(13.0)));
        const grow = select(u.uAge.greaterThan(0.0), safePow(u.uAge, 0.30), float(0.0)).toVar();
        const reach = d.mul(float(1.0).sub(lobes.mul(0.40))).toVar();
        const cover = float(1.0).sub(smoothstep(grow.sub(0.38), grow, reach)).toVar();
        Discard(cover.lessThan(0.004));

        /* ---- relief ---- */
        const e = 0.16;
        const h = snowDepth(q, seed, sharp).toVar();
        const hx = snowDepth(q.add(vec2(e, 0.0)), seed, sharp);
        const hy = snowDepth(q.add(vec2(0.0, e)), seed, sharp);
        const nrm = safeNorm3(vec3(h.sub(hx).div(e).mul(0.30), 1.0, h.sub(hy).div(e).mul(0.30)));

        const lambert = clamp(dot(nrm, safeNorm3(vLight)), 0.0, 1.0).toVar();
        const shade = safePow(lambert, 0.8).mul(0.64).add(0.36);

        /* ---- how thickly it lies ---- */
        const lie = smoothstep(0.10, 0.52, cover.mul(h.mul(0.78).add(0.34)));

        const baseAlpha = lie.mul(fadeOut).mul(0.95);
        const baseCol = mix(u.uColorB.mul(0.55), mix(u.uColorA, vec3(1.0), 0.45), shade);

        const glint = smoothstep(
          0.90,
          1.0,
          snoise01(vec3(q.mul(9.0), floor(u.uTime.mul(7.0)).mul(0.37).add(seed)))
        );
        const glinted = baseCol.add(
          glint.mul(sq(lambert)).mul(1.5).mul(float(1.0).sub(smoothstep(0.0, 0.7, u.uAge)))
        );

        const lip = float(1.0)
          .sub(smoothstep(0.0, 0.10, abs(reach.sub(grow))))
          .mul(float(1.0).sub(smoothstep(0.0, 0.5, u.uAge)))
          .toVar();
        color.assign(mix(glinted, mix(u.uColorB, vec3(1.0), 0.6), lip.mul(0.55)));
        alpha.assign(clamp(baseAlpha.add(lip.mul(cover).mul(0.25).mul(fadeOut)), 0.0, 1.0));
      } else {
        /* ARC */
        const warp = fbm3(vec3(c.mul(1.7), u.uSeed.mul(3.0))).mul(0.5);
        const fil = ridged(vec3(c.mul(u.uWidth.mul(4.0).add(2.4)).add(warp), u.uSeed.mul(11.0)), 4);
        const veins = smoothstep(0.70, 0.96, fil).toVar();

        const grow = select(u.uAge.greaterThan(0.0), safePow(u.uAge, 0.35), float(0.0)).toVar();
        const edge = d.add(fbm3(vec3(c.mul(2.2), u.uSeed.mul(5.0))).mul(0.25));
        const frontLo = grow.mul(0.15);
        const frontHi = max(grow, frontLo.add(1e-5));
        const front = float(1.0).sub(smoothstep(frontLo, frontHi, edge)).mul(step(1e-5, grow)).toVar();
        const hot = veins.mul(front).mul(float(1.0).sub(smoothstep(0.0, 0.45, u.uAge)));

        alpha.assign(clamp(veins.mul(front).mul(1.1), 0.0, 1.0).mul(fadeOut));
        color.assign(
          mix(u.uColorA, u.uColorB, clamp(veins.mul(1.4), 0.0, 1.0)).add(u.uColorB.mul(hot).mul(1.8))
        );
      }

      alpha.mulAssign(u.uIntensity);
      Discard(alpha.lessThan(0.004));

      return vec4(color.mul(u.uGlobalGlow), alpha);
    })();

    return { outputNode };
  };

  _decalVariantCache.set(type, buildNodes);
  return buildNodes;
}

/**
 * Pooled ground decals: scorch marks, ripples, cracks, shockwaves and foam.
 *
 * Each decal is a single quad lying on the ground with a fully procedural
 * fragment shader, so there are no decal textures and no projection cost. One
 * material instance per decal keeps the uniforms independent while WebGPU's
 * pipeline cache shares the compiled shader per decal type.
 */
export class DecalSystem {
  constructor(scene) {
    this.group = new Group();
    this.group.name = 'GroundDecals';
    scene.add(this.group);

    this.geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.active = [];

    // One pool per type so each decal variant keeps its own compiled TSL graph.
    this.pools = new Map();
  }

  _poolFor(type) {
    let pool = this.pools.get(type);
    if (!pool) {
      pool = new ObjectPool(() => this._createDecal(type), (decal) => {
        decal.mesh.visible = false;
        this.group.remove(decal.mesh);
      });
      this.pools.set(type, pool);
    }
    return pool;
  }

  _createDecal(type) {
    const additive =
      type === DecalType.RIPPLE || type === DecalType.SHOCKWAVE || type === DecalType.ARC;
    const material = createUniformNodeMaterial(
      {
        name: `GroundDecal_${DECAL_NAMES[type] ?? type}`,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: additive ? AdditiveBlending : NormalBlending
      },
      {
        uAge: 0,
        // Set by spawn(); drawing from rng here would shift every later random
        // value on a cold pool and break deterministic seeks.
        uSeed: 0,
        uIntensity: 1,
        uWidth: 0.12,
        uRadius: 1,
        uColorA: new Color(0.1, 0.06, 0.05),
        uColorB: new Color(1, 0.5, 0.15)
      },
      getDecalVariantBuilder(type)
    );

    const mesh = new Mesh(this.geometry, material);
    mesh.layers.set(LAYER.VFX);
    mesh.renderOrder = additive ? 8 : 6;
    mesh.frustumCulled = false;

    return { mesh, material, type, age: 0, life: 1, radius: 1, growth: 0 };
  }

  /**
   * Put one decal of every type in the scene, visible, for a warm-up render.
   *
   * A decal's material is built on the first spawn of its type, so without this
   * the first *impact* of a cast — not even the cast itself — compiles a shader
   * mid-frame. `App#_precompile` reveals these for one draw and then calls the
   * returned function to hand them back to their pools.
   *
   * @returns {() => void} release
   */
  prewarm() {
    const warmed = Object.values(DecalType).map((type) => {
      const decal = this._poolFor(type).acquire();
      decal.mesh.visible = true;
      this.group.add(decal.mesh);
      return decal;
    });

    return () => {
      for (const decal of warmed) this._poolFor(decal.type).release(decal);
    };
  }

  /**
   * @param {number} type   DecalType.*
   * @param {THREE.Vector3} position
   * @param {object} options
   */
  spawn(type, position, options = {}) {
    const {
      radius = 2,
      life = 2,
      colorA = null,
      colorB = null,
      intensity = 1,
      width = 0.12,
      growth = 0,
      height = 0.02
    } = options;

    const decal = this._poolFor(type).acquire();
    const u = decal.material.uniforms;

    decal.age = 0;
    decal.life = Math.max(0.05, life);
    decal.radius = radius;
    decal.growth = growth;

    u.uAge.value = 0;
    u.uSeed.value = rng.random();
    u.uIntensity.value = intensity;
    u.uWidth.value = width;
    u.uRadius.value = radius;
    if (colorA) u.uColorA.value.copy(colorA);
    if (colorB) u.uColorB.value.copy(colorB);

    decal.mesh.position.set(position.x, height, position.z);
    decal.mesh.rotation.y = rng.random() * Math.PI * 2;
    decal.mesh.scale.setScalar(radius * 2);
    decal.mesh.visible = true;

    this.group.add(decal.mesh);
    this.active.push(decal);
    return decal;
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const decal = this.active[i];
      decal.age += dt;
      const t = decal.age / decal.life;
      decal.material.uniforms.uAge.value = t;

      if (decal.growth !== 0) {
        decal.mesh.scale.setScalar(decal.radius * 2 * (1 + decal.growth * t));
      }

      if (t >= 1) {
        this.active.splice(i, 1);
        this._poolFor(decal.type).release(decal);
      }
    }
  }

  clear() {
    for (const decal of this.active) this._poolFor(decal.type).release(decal);
    this.active.length = 0;
  }

  dispose() {
    this.clear();
    for (const pool of this.pools.values()) pool.dispose((decal) => decal.material.dispose());
    this.pools.clear();
    this.geometry.dispose();
    this.group.parent?.remove(this.group);
  }
}
