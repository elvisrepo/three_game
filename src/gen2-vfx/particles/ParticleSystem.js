import {
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  BufferAttribute,
  Mesh,
  AdditiveBlending,
  NormalBlending,
  Color,
  Vector3,
  Sphere,
  DoubleSide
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
  dot,
  exp,
  length,
  max,
  mix,
  sin,
  smoothstep,
  step,
  uv,
  varyingProperty,
  positionGeometry,
  modelWorldMatrix,
  modelViewMatrix,
  cameraViewMatrix,
  cameraProjectionMatrix
} from 'three/tsl';
import { fbm3, curlNoise } from '../shaders/tsl/noise.js';
import { softFade, rot2 } from '../shaders/tsl/common.js';
import { safeNorm2, safeNorm3, safeAtan2 } from '../shaders/tsl/safe.js';
import { createUniformNodeMaterial } from '../materials/nodeShaderHelper.js';
import { frame } from '../core/FrameUniforms.js';
import { LAYER } from '../core/Layers.js';
import { rng } from '../utils/rng.js';

/** Fragment silhouettes. Everything is procedural — no sprite textures. */
export const ParticleShape = Object.freeze({
  SOFT: 0, // round, feathered — embers, droplets, dust
  SMOKE: 1, // fbm-eroded puff
  STREAK: 2, // velocity aligned spark
  LEAF: 3, // tapered leaf silhouette
  CHIP: 4, // angular rock fragment
  RING: 5 // thin expanding ring — shockwaves
});

/**
 * Interleaved per-instance layout (17 floats = 68 bytes per particle).
 * Packing all 9 per-instance attributes into one InstancedInterleavedBuffer
 * keeps the vertex buffer slot count at 3 (position, uv, instance data),
 * safely under WebGPU's default maxVertexBuffers = 8 limit, and reduces
 * flush() to a single contiguous buffer upload per emission range.
 */
const STRIDE = 17;
const OFF_START = 0; // vec3 (0..2)
const OFF_ORIGIN = 3; // vec3 (3..5)
const OFF_VELOCITY = 6; // vec3 (6..8)
const OFF_COLOR = 9; // vec3 (9..11)
const OFF_SPAWN = 12; // float
const OFF_LIFE = 13; // float
const OFF_SIZE = 14; // float
const OFF_SEED = 15; // float
const OFF_SPIN = 16; // float

const INSTANCE_LAYOUT = [
  ['start', 'aStart', 3, OFF_START],
  ['origin', 'aOrigin', 3, OFF_ORIGIN],
  ['velocity', 'aVelocity', 3, OFF_VELOCITY],
  ['color', 'aColor', 3, OFF_COLOR],
  ['spawn', 'aSpawn', 1, OFF_SPAWN],
  ['life', 'aLife', 1, OFF_LIFE],
  ['size', 'aSize', 1, OFF_SIZE],
  ['seed', 'aSeed', 1, OFF_SEED],
  ['spin', 'aSpin', 1, OFF_SPIN]
];

const _tmpVec = new Vector3();

/* ---------------------------------------------------------------------- */
/* TSL Helpers & Per-Variant Node Graph Cache                             */
/* ---------------------------------------------------------------------- */

/** 4-stop lifetime colour gradient (core → mid → edge → tail). */
const gradient4 = /*@__PURE__*/ Fn(([c0, c1, c2, c3, t_in]) => {
  const t = clamp(float(t_in), 0.0, 1.0);
  const a = mix(vec3(c0), vec3(c1), smoothstep(0.0, 0.34, t));
  const b = mix(a, vec3(c2), smoothstep(0.30, 0.68, t));
  return mix(b, vec3(c3), smoothstep(0.64, 1.0, t));
});

const _shapeMaskCache = new Map();

/** Cached procedural shape mask Fn per ParticleShape (JS-time branch, WGSL-safe smoothsteps). */
function getShapeMaskFn(shape) {
  let fn = _shapeMaskCache.get(shape);
  if (fn) return fn;

  switch (shape) {
    case ParticleShape.SOFT:
      fn = Fn(([pUv]) => {
        const c = vec2(pUv).sub(0.5).mul(2.0);
        const d = length(c);
        return float(1.0).sub(smoothstep(0.0, 1.0, d));
      });
      break;

    case ParticleShape.SMOKE:
      fn = Fn(([pUv, seed, time]) => {
        const c = vec2(pUv).sub(0.5).mul(2.0);
        const d = length(c);
        const n = fbm3(vec3(c.mul(1.6), float(seed).mul(21.0).add(float(time).mul(0.25))));
        return float(1.0).sub(smoothstep(0.05, 1.0, d.add(n.mul(0.42)))).mul(0.9);
      });
      break;

    case ParticleShape.STREAK:
      fn = Fn(([pUv]) => {
        const c = vec2(pUv).sub(0.5).mul(2.0);
        const core = float(1.0).sub(smoothstep(0.0, 1.0, abs(c.x).mul(3.4)));
        const len = float(1.0).sub(smoothstep(0.0, 1.0, abs(c.y)));
        return core.mul(len);
      });
      break;

    case ParticleShape.LEAF:
      fn = Fn(([pUv]) => {
        const c = vec2(pUv).sub(0.5).mul(2.0);
        const ax = abs(c.x);
        const w = max(float(0.0), float(1.0).sub(c.y.mul(c.y))).toVar();
        const lo = w.mul(0.30).toVar();
        const hi = max(w.mul(0.62), lo.add(1e-5));
        const body = float(1.0).sub(smoothstep(lo, hi, ax)).mul(step(1e-5, w));
        const vein = float(1.0).sub(smoothstep(0.0, 0.06, ax)).mul(0.35);
        return clamp(body.sub(vein.mul(0.4)), 0.0, 1.0);
      });
      break;

    case ParticleShape.CHIP:
      fn = Fn(([pUv, seed]) => {
        const c = vec2(pUv).sub(0.5).mul(2.0);
        const d = length(c);
        const ang = safeAtan2(c.y, c.x);
        const s = float(seed);
        const r = float(0.62)
          .add(sin(ang.mul(5.0).add(s.mul(30.0))).mul(0.24))
          .add(sin(ang.mul(9.0).sub(s.mul(11.0))).mul(0.1))
          .toVar();
        return float(1.0).sub(smoothstep(r.sub(0.14), r, d));
      });
      break;

    default: // ParticleShape.RING
      fn = Fn(([pUv]) => {
        const c = vec2(pUv).sub(0.5).mul(2.0);
        const d = length(c);
        return float(1.0).sub(smoothstep(0.0, 0.14, abs(d.sub(0.82))));
      });
      break;
  }

  _shapeMaskCache.set(shape, fn);
  return fn;
}

const _variantBuilderCache = new Map();

/**
 * Return a cached node-graph builder for a specific compile-time variant
 * `(shape, curl, stretch, swirl, lit)`. All `#define` flags are resolved as
 * JS-time branches so unused features emit zero WGSL instructions.
 */
function getParticleVariantBuilder(shape, curl, stretch, swirl, lit) {
  const variantKey = `s${shape}_c${curl ? 1 : 0}_t${stretch ? 1 : 0}_w${swirl ? 1 : 0}_l${lit ? 1 : 0}`;
  let entry = _variantBuilderCache.get(variantKey);
  if (entry) return entry;

  const shapeMaskFn = getShapeMaskFn(shape);

  const buildNodes = (u) => {
    const vUv = varyingProperty('vec2', 'vUv');
    const vT = varyingProperty('float', 'vT');
    const vSeed = varyingProperty('float', 'vSeed');
    const vTint = varyingProperty('vec3', 'vTint');
    const vWorldPos = varyingProperty('vec3', 'vWorldPos');
    const vNormalish = lit ? varyingProperty('vec3', 'vNormalish') : null;

    const vertexNode = Fn(() => {
      const aStart = attribute('aStart', 'vec3');
      const aOrigin = swirl ? attribute('aOrigin', 'vec3') : null;
      const aVelocity = attribute('aVelocity', 'vec3');
      const aColor = attribute('aColor', 'vec3');
      const aSpawn = attribute('aSpawn', 'float');
      const aLife = attribute('aLife', 'float');
      const aSize = attribute('aSize', 'float');
      const aSeed = attribute('aSeed', 'float');
      const aSpin = !stretch ? attribute('aSpin', 'float') : null;

      vUv.assign(uv());
      vSeed.assign(aSeed);
      vTint.assign(aColor);

      const life = aLife.mul(u.uLifeScale);
      const age = u.uTime.sub(aSpawn).toVar();
      const t = age.div(max(life, 1e-4)).toVar();
      vT.assign(t);
      vWorldPos.assign(vec3(0.0));
      if (lit) vNormalish.assign(vec3(0.0, 0.0, 1.0));

      // Dead particles are pushed outside the clip volume; the GPU discards the
      // whole triangle before rasterisation.
      const clipPos = vec4(2.0, 2.0, 2.0, 1.0).toVar();

      If(age.greaterThanEqual(0.0).and(t.lessThanEqual(1.0)), () => {
        const vel = aVelocity.mul(u.uSpeedScale).toVar();

        // Analytic exponential drag — exact, and independent of frame rate.
        const k = max(u.uDrag, 1e-3).toVar();
        const travel = float(1.0).sub(exp(k.negate().mul(age))).div(k).toVar();
        const ageSqHalf = float(0.5).mul(age).mul(age);

        const pos = vec3(0.0).toVar();
        if (swirl) {
          // Orbit a travelling anchor: the anchor drifts with the emitter velocity
          // while the particle's offset rotates and expands around it.
          const anchor = aOrigin.add(vel.mul(travel));
          const rel = aStart.sub(aOrigin);
          const ang = u.uSwirl.mul(age).add(aSeed.mul(6.2831)).toVar();
          const c = cos(ang);
          const s = sin(ang);
          const rotated = vec3(
            rel.x.mul(c).sub(rel.z.mul(s)),
            rel.y,
            rel.x.mul(s).add(rel.z.mul(c))
          ).mul(float(1.0).add(u.uSwirlExpand.mul(t)));
          pos.assign(anchor.add(rotated).add(vec3(0.0, u.uGravity.y.mul(ageSqHalf), 0.0)));
        } else {
          pos.assign(aStart.add(vel.mul(travel)).add(u.uGravity.mul(ageSqHalf)));
        }

        // Turbulence: a cheap deterministic wobble, optionally upgraded to real
        // curl noise for the heavier smoke/flame systems.
        if (curl) {
          const curlCoord = aStart
            .mul(u.uTurbFrequency)
            .add(vec3(0.0, u.uTime.mul(u.uTurbSpeed), 0.0))
            .add(vec3(aSeed.mul(4.0)));
          pos.addAssign(curlNoise(curlCoord).mul(u.uTurbulence).mul(age));
        } else {
          const wobble = vec3(
            sin(age.mul(3.1).add(aSeed.mul(41.0))),
            cos(age.mul(2.3).add(aSeed.mul(17.0))),
            sin(age.mul(2.7).add(aSeed.mul(73.0)))
          );
          pos.addAssign(wobble.mul(u.uTurbulence).mul(age).mul(0.55));
        }

        const worldCenter = modelWorldMatrix.mul(vec4(pos, 1.0));
        vWorldPos.assign(worldCenter.xyz);
        const mvPosition = cameraViewMatrix.mul(worldCenter).toVar();

        // Size over lifetime.
        const grow = smoothstep(0.0, max(u.uSizeIn, 1e-3), t);
        const size = aSize.mul(u.uSizeScale).mul(mix(1.0, u.uEndSize, t)).mul(grow).toVar();

        if (stretch) {
          const velView = modelViewMatrix.mul(vec4(vel, 0.0)).xyz;
          const dir = safeNorm2(velView.xy.add(vec2(1e-5)), vec2(0.0, 1.0)).toVar();
          const perp = vec2(dir.y.negate(), dir.x);
          const stretchFactor = float(1.0).add(u.uStretch.mul(length(vel)));
          const corner = dir
            .mul(positionGeometry.y.mul(size).mul(stretchFactor))
            .add(perp.mul(positionGeometry.x.mul(size)));
          if (lit) vNormalish.assign(vec3(dir, 0.0));
          mvPosition.xy.addAssign(corner);
        } else {
          const rot = aSpin.mul(age).add(aSeed.mul(6.2831));
          const corner = rot2(rot).mul(positionGeometry.xy.mul(size));
          if (lit) vNormalish.assign(safeNorm3(vec3(positionGeometry.xy, 0.75)));
          mvPosition.xy.addAssign(corner);
        }

        clipPos.assign(cameraProjectionMatrix.mul(mvPosition));
      });

      return clipPos;
    })();

    const outputNode = Fn(() => {
      Discard(vT.lessThan(0.0).or(vT.greaterThan(1.0)));

      let maskExpr;
      if (shape === ParticleShape.SMOKE) {
        maskExpr = shapeMaskFn(vUv, vSeed, u.uTime);
      } else if (shape === ParticleShape.CHIP) {
        maskExpr = shapeMaskFn(vUv, vSeed);
      } else {
        maskExpr = shapeMaskFn(vUv);
      }
      const mask = maskExpr.toVar();
      Discard(mask.lessThanEqual(0.004));

      // Alpha over lifetime.
      const fade = smoothstep(0.0, max(u.uFadeIn, 1e-3), vT).mul(
        float(1.0).sub(smoothstep(clamp(u.uFadeOut, 0.0, 0.999), 1.0, vT))
      );

      // Soft particles: fade out where the quad intersects opaque geometry.
      const alpha = mask
        .mul(fade)
        .mul(u.uOpacity)
        .mul(softFade(vWorldPos, u.uSoftFade))
        .toVar();
      Discard(alpha.lessThan(0.004));

      const color = gradient4(u.uColor0, u.uColor1, u.uColor2, u.uColor3, vT)
        .mul(vTint)
        .toVar();

      if (lit) {
        // Cheap wrapped diffuse so opaque debris does not read as flat silhouettes.
        const ndl = dot(safeNorm3(vNormalish), u.uLightDir).mul(0.5).add(0.5);
        color.mulAssign(mix(0.45, 1.25, ndl));
      }

      color.mulAssign(u.uGlow.mul(u.uGlobalGlow));

      // Non-premultiplied: three's Additive/Normal blend modes both multiply by
      // the source alpha themselves.
      return vec4(color, alpha);
    })();

    return { vertexNode, outputNode };
  };

  entry = { variantKey, buildNodes };
  _variantBuilderCache.set(variantKey, entry);
  return entry;
}

/**
 * A pooled, GPU-simulated particle system.
 *
 * Every particle's motion (velocity, gravity, drag, turbulence, swirl), its
 * size curve, colour gradient and alpha fade are evaluated in the vertex/
 * fragment shader from a handful of per-instance attributes. The CPU only ever
 * *writes spawn data*; nothing is simulated per frame on the main thread and no
 * memory is allocated after construction.
 *
 * Particles live in a ring buffer: emitting past the capacity recycles the
 * oldest slots, which is exactly the pooling behaviour we want for a sandbox
 * where the user can spam abilities.
 */
export class ParticleSystem {
  /**
   * @param {object} options
   * @param {string} options.name
   * @param {number} options.capacity              max simultaneous particles
   * @param {number} options.shape                 ParticleShape.*
   * @param {boolean} [options.additive]           additive vs normal blending
   * @param {boolean} [options.curl]               enable curl-noise turbulence
   * @param {boolean} [options.stretch]            velocity-aligned stretching
   * @param {boolean} [options.swirl]              orbit around a travelling anchor
   * @param {boolean} [options.lit]                cheap directional shading (debris/leaves)
   */
  constructor({
    name,
    capacity = 2000,
    shape = ParticleShape.SOFT,
    additive = true,
    curl = false,
    stretch = false,
    swirl = false,
    lit = false,
    softFade: softFadeDist = 0.6
  }) {
    this.name = name;
    this.capacity = capacity;
    this.cursor = 0;

    /* ---------------- geometry ---------------- */
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)
    );
    geometry.setAttribute(
      'uv',
      new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)
    );
    geometry.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));

    const raw = new Float32Array(capacity * STRIDE);
    // Everything starts dead (spawn time far in the past, zero life).
    for (let i = 0; i < capacity; i++) {
      raw[i * STRIDE + OFF_SPAWN] = -1e4;
      raw[i * STRIDE + OFF_LIFE] = 0;
    }

    this._raw = raw;
    this._interleaved = new InstancedInterleavedBuffer(raw, STRIDE, 1);
    this.attributes = {};
    for (const [key, attrName, itemSize, offset] of INSTANCE_LAYOUT) {
      const attribute = new InterleavedBufferAttribute(this._interleaved, itemSize, offset);
      this.attributes[key] = attribute;
      geometry.setAttribute(attrName, attribute);
    }

    geometry.instanceCount = capacity;
    geometry.boundingSphere = new Sphere(new Vector3(), 1e4);
    this.geometry = geometry;

    /* ---------------- material ---------------- */
    const { variantKey, buildNodes } = getParticleVariantBuilder(
      shape,
      Boolean(curl),
      Boolean(stretch),
      Boolean(swirl),
      Boolean(lit)
    );

    this.material = createUniformNodeMaterial(
      {
        name: `Particle:${variantKey}`,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: additive ? AdditiveBlending : NormalBlending,
        side: DoubleSide,
        toneMapped: false,
        fog: false
      },
      {
        uGravity: new Vector3(0, -4.5, 0),
        uDrag: 0.9,
        uTurbulence: 0.6,
        uTurbFrequency: 0.45,
        uTurbSpeed: 0.35,
        uSwirl: 0,
        uSwirlExpand: 0.4,
        uSpeedScale: 1,
        uSizeScale: 1,
        uLifeScale: 1,
        uEndSize: 0.4,
        uSizeIn: 0.08,
        uFadeIn: 0.08,
        uFadeOut: 0.55,
        uOpacity: 1,
        uGlow: 1,
        uStretch: 0.15,
        uSoftFade: softFadeDist,
        uColor0: new Color(1, 1, 1),
        uColor1: new Color(1, 0.7, 0.3),
        uColor2: new Color(0.6, 0.15, 0.05),
        uColor3: new Color(0.08, 0.06, 0.06),
        uLightDir: new Vector3(0.4, 0.8, 0.35).normalize(),
        uSoftness: 1
      },
      buildNodes
    );

    this.mesh = new Mesh(geometry, this.material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.set(LAYER.VFX);
    this.mesh.renderOrder = additive ? 12 : 10;
    this.mesh.name = `Particles:${name}`;

    this._ranges = [];
    this._dirty = false;
  }

  get object3D() {
    return this.mesh;
  }

  get uniforms() {
    return this.material.uniforms;
  }

  /**
   * Spawn `count` particles.
   *
   * `params` is read, never retained — callers are expected to reuse one scratch
   * object per emitter to keep the frame allocation-free.
   *
   * @param {number} count
   * @param {object} p
   * @param {Vector3} p.position           emission point
   * @param {number}  [p.radius]           random offset radius around it
   * @param {Vector3} [p.direction]        base velocity direction (normalised)
   * @param {number}  [p.speed]            base speed along `direction`
   * @param {number}  [p.speedVariance]    0..1 randomisation of speed
   * @param {number}  [p.spread]           0..1 cone widening (1 = sphere)
   * @param {Vector3} [p.inherit]          velocity added to every particle
   * @param {Vector3} [p.anchor]           swirl anchor (defaults to `position`)
   * @param {number}  [p.size]             base size
   * @param {number}  [p.sizeVariance]
   * @param {number}  [p.life]             lifetime in seconds
   * @param {number}  [p.lifeVariance]
   * @param {number}  [p.spin]             radians/second
   * @param {Color}   [p.tint]             per-particle multiplier
   * @param {number}  [p.time]             current simulation time (required)
   */
  emit(count, p) {
    if (count <= 0) return;
    this.mesh.visible = true;
    count = Math.min(count, this.capacity);

    const {
      position,
      radius = 0,
      direction = null,
      speed = 1,
      speedVariance = 0.35,
      spread = 0.5,
      inherit = null,
      anchor = null,
      size = 0.2,
      sizeVariance = 0.4,
      life = 1,
      lifeVariance = 0.3,
      spin = 0,
      tint = null,
      time = frame.uTime.value
    } = p;

    const raw = this._raw;

    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      this._markDirty(i);

      const base = i * STRIDE;

      // --- position -------------------------------------------------
      let ox = 0;
      let oy = 0;
      let oz = 0;
      if (radius > 0) {
        // Uniform-ish point in a ball.
        const u = rng.random();
        const r = radius * Math.cbrt(u);
        const theta = rng.random() * Math.PI * 2;
        const phi = Math.acos(2 * rng.random() - 1);
        const s = Math.sin(phi);
        ox = r * s * Math.cos(theta);
        oy = r * Math.cos(phi);
        oz = r * s * Math.sin(theta);
      }
      raw[base + OFF_START + 0] = position.x + ox;
      raw[base + OFF_START + 1] = position.y + oy;
      raw[base + OFF_START + 2] = position.z + oz;

      const a = anchor ?? position;
      raw[base + OFF_ORIGIN + 0] = a.x;
      raw[base + OFF_ORIGIN + 1] = a.y;
      raw[base + OFF_ORIGIN + 2] = a.z;

      // --- velocity -------------------------------------------------
      if (direction) {
        _tmpVec.copy(direction);
      } else {
        _tmpVec.set(0, 1, 0);
      }
      if (spread > 0) {
        _tmpVec.x += (rng.random() - 0.5) * 2 * spread;
        _tmpVec.y += (rng.random() - 0.5) * 2 * spread;
        _tmpVec.z += (rng.random() - 0.5) * 2 * spread;
      }
      _tmpVec.normalize().multiplyScalar(speed * (1 + (rng.random() - 0.5) * 2 * speedVariance));
      if (inherit) _tmpVec.add(inherit);

      raw[base + OFF_VELOCITY + 0] = _tmpVec.x;
      raw[base + OFF_VELOCITY + 1] = _tmpVec.y;
      raw[base + OFF_VELOCITY + 2] = _tmpVec.z;

      // --- scalars --------------------------------------------------
      raw[base + OFF_SPAWN] = time;
      raw[base + OFF_LIFE] = Math.max(0.05, life * (1 + (rng.random() - 0.5) * 2 * lifeVariance));
      raw[base + OFF_SIZE] = Math.max(0.001, size * (1 + (rng.random() - 0.5) * 2 * sizeVariance));
      raw[base + OFF_SEED] = rng.random();
      raw[base + OFF_SPIN] = (rng.random() - 0.5) * 2 * spin;

      // --- tint -----------------------------------------------------
      if (tint) {
        raw[base + OFF_COLOR + 0] = tint.r;
        raw[base + OFF_COLOR + 1] = tint.g;
        raw[base + OFF_COLOR + 2] = tint.b;
      } else {
        raw[base + OFF_COLOR + 0] = 1;
        raw[base + OFF_COLOR + 1] = 1;
        raw[base + OFF_COLOR + 2] = 1;
      }
    }
  }

  /**
   * Exact number of particles still alive.
   *
   * Only used for the HUD readout, so it is called on the stats interval rather
   * than every frame — the simulation itself never needs this.
   */
  countLive(time) {
    const raw = this._raw;
    const lifeScale = this.uniforms.uLifeScale.value;
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      const base = i * STRIDE;
      const age = time - raw[base + OFF_SPAWN];
      if (age >= 0 && age <= raw[base + OFF_LIFE] * lifeScale) live++;
    }
    return live;
  }

  _markDirty(index) {
    this._dirty = true;
    const ranges = this._ranges;
    // Emissions are contiguous, so merging into the last range is almost always
    // a single comparison.
    const last = ranges[ranges.length - 1];
    if (last && index === last[0] + last[1]) {
      last[1]++;
    } else {
      ranges.push([index, 1]);
    }
  }

  /** Upload only the slots that changed since the last GPU sync. */
  flush() {
    if (!this._dirty) return;
    const ib = this._interleaved;
    const totalFloats = this.capacity * STRIDE;
    const existing = ib.updateRanges;
    const hasFullRange =
      existing.length === 1 && existing[0].start === 0 && existing[0].count === totalFloats;

    if (!hasFullRange) {
      for (let r = 0; r < this._ranges.length; r++) {
        const [start, count] = this._ranges[r];
        const fStart = start * STRIDE;
        const fCount = count * STRIDE;
        const prev = existing[existing.length - 1];
        if (prev && fStart === prev.start + prev.count) {
          prev.count += fCount;
        } else {
          ib.addUpdateRange(fStart, fCount);
        }
      }
      // Coalesce if many substeps accumulated before a render (e.g. seekTo).
      if (existing.length > 8) {
        ib.clearUpdateRanges();
        ib.addUpdateRange(0, totalFloats);
      }
    }
    ib.needsUpdate = true;
    this._ranges.length = 0;
    this._dirty = false;
  }

  /** Convenience for setting the 4-stop lifetime gradient from hex strings. */
  setGradient(c0, c1, c2, c3) {
    const u = this.uniforms;
    u.uColor0.value.copy(c0);
    u.uColor1.value.copy(c1);
    u.uColor2.value.copy(c2);
    u.uColor3.value.copy(c3 ?? c2);
  }

  reset() {
    if (!this.mesh.visible) return;
    this.mesh.visible = false;
    const raw = this._raw;
    for (let i = 0; i < this.capacity; i++) {
      const base = i * STRIDE;
      raw[base + OFF_SPAWN] = -1e4;
      raw[base + OFF_LIFE] = 0;
    }
    this._interleaved.clearUpdateRanges();
    this._interleaved.addUpdateRange(0, this.capacity * STRIDE);
    this._interleaved.needsUpdate = true;
    this._ranges.length = 0;
    this._dirty = false;
    this.cursor = 0;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
