import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Sphere,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { settings, DEFAULT_SETTINGS } from '../../config/settings.js';
import { ParticleShape } from '../../particles/ParticleSystem.js';
import { RateEmitter } from '../../particles/ParticleEngine.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { getColor, retintParams, retintColor } from '../../utils/color.js';
import { createRng, rng } from '../../utils/rng.js';
import {
  createSeedMaterial,
  createSeedGlowMaterial,
  createSeedTrailMaterial,
  createPetalMaterial,
  createSunMaterial,
  createCoronaMaterial,
  createFlareShellMaterial,
  createProminenceMaterial,
  createFlamePlumeMaterial,
  createShockwaveMaterial,
  createScorchFloorMaterial,
  createCracksFloorMaterial,
  createFloorEmberDashMaterial,
  createShockMistMaterial
} from '../../materials/shots/solar/SolarMaterials.js';

/* ========================================================================== */
/* Timeline Constants (frame f -> real-time t = f * 0.15 s)               */
/* ========================================================================== */
const TOTAL_DURATION = 6.5;

const T_SEED_HIT = 0.28; // just before f02 (0.30s)
const T_LOTUS_START = 0.18; // compact bud ignites early so f03 is already full & blazing
const T_SUN_START = 1.05; // f08 (1.20s) sun emerges inside chalice cup
const T_PROM_START = 1.88; // f13 (1.95s) magenta prominence loops emerge
const T_FLARE_START = 2.58; // f17.2 -> peaks f18..f19 (2.70..2.85s)
const T_FLARE_FLINCH = 2.66; // f17.7 -> sharp coronal flare flinch right at f18!
const T_FLARE_PEAK = 2.83; // right on f19 (2.85s)
const T_SHOCK_START = 2.52; // f17..f25 ring shockwave racing across floor (inside circle f19, past dummies f21)
const T_DASH_START = 2.96; // f20..f29+ radial floor ember dashes
const T_CHAR_START = 3.08; // f21..f29 petals darken from outer tier & tips to cinders
const T_SUN_SHRINK = 3.60; // f24..f29 sun shrinks to crisp glowing ember ring
const T_LINGER_FADE = 4.95; // clean cool-out through 6.5s
const DUMMY_RING_RADIUS = 4.95;

const TAU = Math.PI * 2;
const SEED_TRAIL_COUNT = 110;
const FLOOR_DASH_COUNT = 210;

/* ========================================================================== */
/* 3-Tier Broad Cupped Lotus Petals (6 inner + 6 middle + 6 outer = 18)       */
/* Each petal is a plump, wide almond bowl curving smoothly from a rounded    */
/* receptacle base up into a graceful cupped lotus contour — NEVER spiky.     */
/* ========================================================================== */
const TIER_SPECS = [
  // Tier 0: Inner upright chalice (6 broad deeply cupped petals cradling the sun)
  {
    name: 'inner',
    count: 6,
    azimuthOffset: Math.PI / 6, // 30, 90, 150, 210, 270, 330 -> symmetric saddle cradling front of sun!
    baseRadius: 0.14,
    baseY: 0.045,
    length: 1.84,
    halfWidth: 0.74,
    cupDepth: 0.28,
    alphaBase: 1.44, // ~82 deg outward at base -> smooth hemispherical bowl bottom
    alphaTip: -0.02, // gracefully upright around the sun -> smooth chalice silhouette without blunt dome!
    curvePow: 0.82,
    pitchClosed: -0.26, // compact cupped bud at f03
    pitchOpen: 0.0,
    pitchCharCurl: -0.18, // curls gracefully inward at f27
    delay: 0.14,
    unfoldDur: 1.55,
    shingleR: 0.026,
    shinglePitch: 0.015,
    charOffset: 0.34,
    charCap: 0.50
  },
  // Tier 1: Middle cupped crown (6 big broad almond petals staggered 30 deg from inner & outer)
  {
    name: 'middle',
    count: 6,
    azimuthOffset: 0, // 0, 60, 120, 180, 240, 300 -> lush front bowl + clean left/right upward arcs
    baseRadius: 0.19,
    baseY: 0.04,
    length: 2.24,
    halfWidth: 0.86,
    cupDepth: 0.26,
    alphaBase: 1.50, // smooth horizontal underside
    alphaTip: 0.24, // curves gracefully upward at ~14 deg from vertical
    curvePow: 1.04,
    pitchClosed: -0.45,
    pitchOpen: 0.0,
    pitchCharCurl: -0.16,
    delay: 0.07,
    unfoldDur: 1.65,
    shingleR: 0.030,
    shinglePitch: 0.016,
    charOffset: 0.16,
    charCap: 0.78
  },
  // Tier 2: Outer wide sweeping floor petals (6 huge broad cupped boat-petals resting on rune circle)
  {
    name: 'outer',
    count: 6,
    azimuthOffset: Math.PI / 6, // 30, 90, 150, 210, 270, 330 -> broad L/R wings + clean front-center V-gap!
    baseRadius: 0.23,
    baseY: 0.045,
    length: 2.74,
    halfWidth: 0.94,
    cupDepth: 0.21,
    alphaBase: 1.55, // hugs floor smoothly across lower belly (cos(1.55) > 0, never clips floor)
    alphaTip: 0.78, // gentle crescent upturned lotus tip
    curvePow: 1.62,
    pitchClosed: -0.60, // cupped up at f03, partially raised at f09, low & open at f15-16!
    pitchOpen: 0.0,
    pitchCharCurl: -0.10,
    delay: 0.0,
    unfoldDur: 1.75,
    shingleR: 0.032,
    shinglePitch: 0.014,
    charOffset: 0.0,
    charCap: 1.0
  }
];

/* ========================================================================== */
/* Reusable scratch objects (zero per-frame heap allocations)                 */
/* ========================================================================== */
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightColor1 = new Color();
const _lightColor2 = new Color();
const _runeColor = new Color('#ff7c14');
const _runeTint = new Color('#ff6c0e');
const _emberPos = new Vector3();
const _emberDir = new Vector3(0, 1, 0);
const _emberTint = new Color();
const _cGrad0 = new Color('#fff2a6');
const _cGrad1 = new Color('#ff9214');
const _cGrad2 = new Color('#ff3a04');
const _cGrad3 = new Color('#440502');
const _emberGrad0 = new Color('#fff2a6');
const _emberGrad1 = new Color('#ff9214');
const _emberGrad2 = new Color('#ff3a04');
const _emberGrad3 = new Color('#440502');
const _smokeGrad0 = new Color('#85685a');
const _smokeGrad0Out = new Color('#85685a');
const _smokeGrad1 = new Color('#625d6b');
const _smokeGrad2 = new Color('#44485a');
const _smokeGrad3 = new Color('#262a38');
const _dummyRimCol = new Color('#3fd8ff');
const _defaultRimCol = new Color('#3fd8ff');
const _warmRimCol = new Color('#ff7d1e');
const _emberRimCol = new Color('#d4440c');
const _warmTintCol = new Color('#ff821e');
const _burnCol = new Color('#ff5210');
const _hitFlashCol1 = new Color('#ffba48');
const _hitFlashCol2 = new Color('#ff8a24');
const _defWarmRim = new Color('#ff7d1e');
const _defEmberRim = new Color('#d4440c');
const _defWarmTint = new Color('#ff821e');
const _defBurnCol = new Color('#ff5210');
const _defHitFlash1 = new Color('#ffba48');
const _defHitFlash2 = new Color('#ff8a24');
const _defBurstEmberTint = new Color('#ffba52');
const _defSideCore = new Color('#ffd8ee');
const _defSideOuter = new Color('#9a0244');
const _defCradleCore = new Color('#ffe4f2');
const _defCradleOuter = new Color('#a8064c');
const _defScorchChar = new Color('#040203');
const _defScorchEmber = new Color('#361004');
const _kCore = new Vector3(0, 1, 1);
const _kGold = new Vector3(0, 1, 1);
const _kGoldTint = new Vector3(0, 1, 1);
const _kOrange = new Vector3(0, 1, 1);
const _kCrimson = new Vector3(0, 1, 1);
const _kProm = new Vector3(0, 1, 1);
const _kAsh = new Vector3(0, 1, 1);
const _dummyFxPos = new Vector3();
const _dummyFxDir = new Vector3(0, 1, 0);
const _dummyFxTint = new Color();
const _matPetal = new Matrix4();
const _matHinge = new Matrix4();
const _matScale = new Matrix4();

/* ========================================================================== */
/* Procedural Geometry Builders (called once per pooled SolarAbility)         */
/* ========================================================================== */

function buildSeedGeometry() {
  const pts = [];
  const segs = 28;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * 0.84;
    const sinPi = Math.sin(t * Math.PI);
    const r = Math.pow(sinPi, 0.68) * Math.pow(1.0 - t * 0.58, 0.72) * 0.21;
    pts.push(new Vector2(Math.max(0.001, r), y));
  }
  const geo = new LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted broad almond 3D lotus petal geometry.
 *
 * Integrates an arc-length spine curve from `alphaBase` (outward bowl underside)
 * up to `alphaTip` (upright/angled/upturned lotus tip), then sweeps a broad
 * convex almond cross-section whose edges cup gently inward/upward (`-N_out`)
 * so the petal keel never dips below the floor.
 */
function buildLotusPetalGeometry({
  length,
  halfWidth,
  cupDepth,
  alphaBase,
  alphaTip,
  curvePow = 1.0
}) {
  const segU = 14;
  const segV = 22;
  const cols = segU + 1;
  const rows = segV + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const metrics = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(segU * segV * 6);

  // Pre-integrate spine (y, z) and outward normal N_out = (0, -sin(a), cos(a))
  const spineY = new Float32Array(rows);
  const spineZ = new Float32Array(rows);
  const normY = new Float32Array(rows);
  const normZ = new Float32Array(rows);

  const ds = length / segV;
  let curY = 0;
  let curZ = 0;
  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const alpha = lerp(alphaBase, alphaTip, Math.pow(v, curvePow));
    spineY[iv] = curY;
    spineZ[iv] = curZ;
    normY[iv] = -Math.sin(alpha);
    normZ[iv] = Math.cos(alpha);

    if (iv < segV) {
      const vMid = (iv + 0.5) / segV;
      const aMid = lerp(alphaBase, alphaTip, Math.pow(vMid, curvePow));
      curY += Math.cos(aMid) * ds;
      curZ += Math.sin(aMid) * ds;
    }
  }

  let pIdx = 0;
  let uvIdx = 0;
  let mIdx = 0;

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;

    // Plump broad almond lotus contour: full rounded convex shoulders staying broad up to v ~ 0.76,
    // then curving smoothly into a graceful lotus almond apex (neither spiky blade nor blunt oval!).
    const s = Math.sin(Math.pow(v, 0.84) * Math.PI);
    const plump = Math.pow(Math.max(0.0, s), 0.74);
    const baseHold = 0.28 * Math.pow(1.0 - smoothstep(0.0, 0.34, v), 1.55);
    const tipGrace = 1.0 - 0.16 * smoothstep(0.80, 1.0, v);
    const widthFactor =
      v >= 0.999 ? 0.0 : clamp((baseHold + plump * (1.0 - baseHold * 0.42)) * tipGrace, 0.0, 1.0);
    const w = Math.max(0.002, halfWidth * widthFactor);

    // Deep smooth spoon cupping from lower belly through shoulders, softening cleanly into tip
    const cupEnvelope = Math.pow(Math.max(0.0, Math.sin(v * Math.PI)), 0.72) * (1.0 - 0.16 * v);
    const sy = spineY[iv];
    const sz = spineZ[iv];
    const ny = normY[iv];
    const nz = normZ[iv];

    for (let iu = 0; iu <= segU; iu++) {
      const uNorm = iu / segU;
      const u = uNorm * 2.0 - 1.0;

      const x = u * w;
      // Smooth bowl cupping lifts edges inward/upward along -N_out while preserving convex rounded underside
      const edgeLift = cupDepth * Math.pow(Math.abs(u), 1.85) * cupEnvelope;
      const keel = 0.022 * Math.exp(-u * u * 8.0) * cupEnvelope;
      const normalShift = -edgeLift + keel;

      const xPos = x;
      const yPos = sy + ny * normalShift;
      const zPos = sz + nz * normalShift;

      positions[pIdx++] = xPos;
      positions[pIdx++] = yPos;
      positions[pIdx++] = zPos;

      uvs[uvIdx++] = uNorm;
      uvs[uvIdx++] = v;

      // True arc-length metric coordinates for uniform, unstretched granulation cells
      metrics[mIdx++] = x;
      metrics[mIdx++] = v * length;
    }
  }

  let idx = 0;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices[idx++] = a;
      indices[idx++] = b;
      indices[idx++] = c;
      indices[idx++] = b;
      indices[idx++] = d;
      indices[idx++] = c;
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setAttribute('aMetric', new BufferAttribute(metrics, 2));
  geo.setIndex(new BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/** Instanced vertical sparkle column trailing above the falling seed. */
function buildSeedTrailGeometry() {
  const rand = createRng('solar-seed-trail-v1');
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)
  );
  geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));

  const offsets = new Float32Array(SEED_TRAIL_COUNT * 3);
  const params = new Float32Array(SEED_TRAIL_COUNT * 3);

  for (let i = 0; i < SEED_TRAIL_COUNT; i++) {
    const hFrac = Math.pow(rand.random(), 1.35);
    const height = hFrac * 4.6;
    const radius = Math.pow(rand.random(), 0.75) * 0.22;
    const angle = rand.random() * TAU;

    offsets[i * 3 + 0] = radius;
    offsets[i * 3 + 1] = height;
    offsets[i * 3 + 2] = angle;

    params[i * 3 + 0] = rand.range(0.032, 0.105) * (1.0 - hFrac * 0.35);
    params[i * 3 + 1] = rand.range(0.4, 1.3);
    params[i * 3 + 2] = rand.random();
  }

  geo.setAttribute('aOffset', new InstancedBufferAttribute(offsets, 3));
  geo.setAttribute('aParams', new InstancedBufferAttribute(params, 3));
  geo.instanceCount = SEED_TRAIL_COUNT;
  geo.boundingSphere = new Sphere(new Vector3(0, 3, 0), 10);
  return geo;
}

/** Instanced radial floor-skimming golden spark dashes (f22..f29+). */
function buildFloorDashGeometry() {
  const rand = createRng('solar-floor-dashes-v4');
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)
  );
  geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));

  const dash0 = new Float32Array(FLOOR_DASH_COUNT * 4);
  const dash1 = new Float32Array(FLOOR_DASH_COUNT * 4);

  for (let i = 0; i < FLOOR_DASH_COUNT; i++) {
    // 3 staggered waves so rich small floor embers fill the rune circle at f24..f29!
    const frac = i / FLOOR_DASH_COUNT;
    const wave = frac < 0.38 ? 0 : frac < 0.72 ? 1 : 2;
    const baseAngle = frac * TAU * 3.0 + rand.range(-0.14, 0.14);
    const startR =
      wave === 0
        ? rand.range(2.05, 3.05)
        : wave === 1
          ? rand.range(2.20, 3.55)
          : rand.range(2.45, 4.25);
    const speed =
      wave === 0
        ? rand.range(2.6, 4.4)
        : wave === 1
          ? rand.range(1.8, 3.3)
          : rand.range(1.2, 2.5);
    const delay =
      wave === 0
        ? rand.range(0.0, 0.25)
        : wave === 1
          ? rand.range(0.32, 0.78)
          : rand.range(0.75, 1.25);

    dash0[i * 4 + 0] = baseAngle;
    dash0[i * 4 + 1] = startR;
    dash0[i * 4 + 2] = speed;
    dash0[i * 4 + 3] = delay;

    dash1[i * 4 + 0] = rand.range(0.28, 0.56);
    dash1[i * 4 + 1] = rand.range(0.055, 0.105);
    dash1[i * 4 + 2] = rand.range(1.55, 2.55);
    dash1[i * 4 + 3] = rand.range(0.85, 1.38);
  }

  geo.setAttribute('aDash0', new InstancedBufferAttribute(dash0, 4));
  geo.setAttribute('aDash1', new InstancedBufferAttribute(dash1, 4));
  geo.instanceCount = FLOOR_DASH_COUNT;
  geo.boundingSphere = new Sphere(new Vector3(0, 0, 0), 14);
  return geo;
}

/** Build a smooth Catmull-Rom prominence tube from control points. */
function buildArcTube(points, radius = 0.06, tubularSegments = 52, radialSegments = 12) {
  const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
  return new TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
}

/**
 * Build a tapering, gently twisted flame ribbon for the tall crimson flame wisp rising at f25..f29.
 */
function buildFlameRibbonGeometry(points, maxHalfWidth = 0.24, twistTurns = 0.35, segs = 48) {
  const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
  const sampled = curve.getPoints(segs);
  const vertCount = (segs + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(segs * 6);

  const tan = new Vector3();
  const side = new Vector3();
  const normal = new Vector3();
  const twisted = new Vector3();
  const camNormal = new Vector3(0, 0, 1);

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const pt = sampled[i];
    if (i === 0) tan.subVectors(sampled[1], sampled[0]);
    else if (i === segs) tan.subVectors(sampled[segs], sampled[segs - 1]);
    else tan.subVectors(sampled[i + 1], sampled[i - 1]);
    tan.normalize();

    side.crossVectors(tan, camNormal);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    normal.crossVectors(side, tan).normalize();

    const twistAngle = t * TAU * twistTurns;
    const ct = Math.cos(twistAngle);
    const st = Math.sin(twistAngle);
    twisted.copy(side).multiplyScalar(ct).addScaledVector(normal, st * 0.55).normalize();

    // Swells along the fiery tongue, tapers cleanly at base and tip
    const w = maxHalfWidth * Math.pow(Math.sin(t * Math.PI), 0.58) * (1.0 - 0.25 * t);

    const i2 = i * 2;
    positions[i2 * 3 + 0] = pt.x - twisted.x * w;
    positions[i2 * 3 + 1] = pt.y - twisted.y * w;
    positions[i2 * 3 + 2] = pt.z - twisted.z * w;

    positions[(i2 + 1) * 3 + 0] = pt.x + twisted.x * w;
    positions[(i2 + 1) * 3 + 1] = pt.y + twisted.y * w;
    positions[(i2 + 1) * 3 + 2] = pt.z + twisted.z * w;

    uvs[i2 * 2 + 0] = t;
    uvs[i2 * 2 + 1] = 0;
    uvs[(i2 + 1) * 2 + 0] = t;
    uvs[(i2 + 1) * 2 + 1] = 1;
  }

  for (let s = 0; s < segs; s++) {
    const a = s * 2;
    indices.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], s * 6);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setIndex(new BufferAttribute(indices, 1));
  return geo;
}

/* ========================================================================== */
/* SolarAbility                                                               */
/* ========================================================================== */

export class SolarAbility extends ShotAbility {
  constructor(context) {
    super('solar', context, TOTAL_DURATION);
    this._emberEmitter = new RateEmitter(64);
    this._dummyEmberEmitter = new RateEmitter(34);
    this._dummySmokeEmitter = new RateEmitter(16);
    this._dummyFxRng = createRng('solar-dummy-fx-v1');
    this._shockHitTime = 2.88;
    this._didFlare = false;
    this._didShockBurst = false;
    this._didDummyEmberBurst = false;
    this._lightCore = null;
    this._lightSun = null;
  }

  createShaders() {
    this._disposables = [];

    this.root = new Group();
    this.root.name = 'SolarLotusRoot';
    this.group.add(this.root);

    /* ---- 1. Falling Seed + Glow + Sparkle Trail ---- */
    this.seedGroup = new Group();
    this.root.add(this.seedGroup);

    const seedGeo = buildSeedGeometry();
    this.seedMat = createSeedMaterial();
    this.seedMesh = new Mesh(seedGeo, this.seedMat);
    this.seedMesh.layers.set(LAYER.VFX);
    this.seedMesh.renderOrder = 16;
    this.seedMesh.frustumCulled = false;
    this.seedGroup.add(this.seedMesh);
    this._disposables.push(seedGeo, this.seedMat);

    const glowQuadGeo = new PlaneGeometry(1, 1);
    this.seedGlowMat = createSeedGlowMaterial();
    this.seedGlowMesh = new Mesh(glowQuadGeo, this.seedGlowMat);
    this.seedGlowMesh.layers.set(LAYER.VFX);
    this.seedGlowMesh.renderOrder = 17;
    this.seedGlowMesh.frustumCulled = false;
    this.seedGroup.add(this.seedGlowMesh);
    this._disposables.push(glowQuadGeo, this.seedGlowMat);

    // Early fiery heart glow inside the igniting bud (f02..f07)
    this.budCoreMat = createSeedGlowMaterial();
    this.budCoreMesh = new Mesh(glowQuadGeo, this.budCoreMat);
    this.budCoreMesh.layers.set(LAYER.VFX);
    this.budCoreMesh.renderOrder = 17;
    this.budCoreMesh.frustumCulled = false;
    this.root.add(this.budCoreMesh);
    this._disposables.push(this.budCoreMat);

    const trailGeo = buildSeedTrailGeometry();
    this.seedTrailMat = createSeedTrailMaterial();
    this.seedTrailMesh = new Mesh(trailGeo, this.seedTrailMat);
    this.seedTrailMesh.layers.set(LAYER.VFX);
    this.seedTrailMesh.renderOrder = 18;
    this.seedTrailMesh.frustumCulled = false;
    this.root.add(this.seedTrailMesh);
    this._disposables.push(trailGeo, this.seedTrailMat);

    /* ---- 2. 3-Tier Instanced Broad Almond Lotus Petals (3 draw calls instead of 18!) ---- */
    const petalRng = createRng('solar-lotus-broad-petals-v4');
    this.lotusGroup = new Group();
    this.root.add(this.lotusGroup);

    this.petalTiers = [];
    for (let tIdx = 0; tIdx < TIER_SPECS.length; tIdx++) {
      const spec = TIER_SPECS[tIdx];
      const geo = buildLotusPetalGeometry(spec);
      const seeds = new Float32Array(spec.count);
      const tierPetals = [];

      for (let i = 0; i < spec.count; i++) {
        const azimuth = spec.azimuthOffset + (i / spec.count) * TAU;
        const shingleSign = i % 2 === 0 ? -0.5 : 0.5;
        const rJitter = petalRng.range(-0.008, 0.008) + shingleSign * spec.shingleR;
        const lenScale = petalRng.range(0.985, 1.015);
        const widScale = petalRng.range(0.985, 1.015);
        const pitchJitter = petalRng.range(-0.010, 0.010) + shingleSign * spec.shinglePitch;
        const seed = petalRng.random();
        const phase = petalRng.random() * TAU;

        seeds[i] = seed;

        // Precompute static RotY(azimuth) * Trans(0, baseY, baseRadius + rJitter)
        const baseMat = new Matrix4().makeRotationY(azimuth);
        _matHinge.makeTranslation(0, spec.baseY, spec.baseRadius + rJitter);
        baseMat.multiply(_matHinge);

        tierPetals.push({
          baseMat,
          widScale,
          lenScale,
          pitchJitter,
          phase
        });
      }

      geo.setAttribute('aPetalSeed', new InstancedBufferAttribute(seeds, 1));
      const mat = createPetalMaterial(tIdx, 0);
      const instMesh = new InstancedMesh(geo, mat, spec.count);
      instMesh.instanceMatrix.setUsage(DynamicDrawUsage);
      instMesh.layers.set(LAYER.VFX);
      instMesh.renderOrder = 8 + (2 - tIdx);
      instMesh.frustumCulled = false;

      // Initialize valid rest matrices so _warmDraw renders the petals cleanly behind the loading veil
      for (let i = 0; i < tierPetals.length; i++) {
        const p = tierPetals[i];
        _matHinge.makeRotationX(spec.pitchOpen + p.pitchJitter);
        _matScale.makeScale(p.widScale, p.lenScale, 1.0);
        _matPetal.multiplyMatrices(p.baseMat, _matHinge).multiply(_matScale);
        instMesh.setMatrixAt(i, _matPetal);
      }
      instMesh.instanceMatrix.needsUpdate = true;

      this.lotusGroup.add(instMesh);
      this._disposables.push(geo, mat);
      this.petalTiers.push({ spec, mat, instMesh, petals: tierPetals });
    }

    /* ---- 3. Rising Mini Sun + Soft Corona + Coronal Ejection Crown ---- */
    const sunGeo = new SphereGeometry(1, 32, 24);
    this.sunMat = createSunMaterial();
    this.sunMesh = new Mesh(sunGeo, this.sunMat);
    this.sunMesh.layers.set(LAYER.VFX);
    this.sunMesh.renderOrder = 14;
    this.sunMesh.frustumCulled = false;
    this.root.add(this.sunMesh);
    this._disposables.push(sunGeo, this.sunMat);

    const coronaGeo = new CircleGeometry(0.5, 36);
    this.coronaMat = createCoronaMaterial();
    this.coronaMesh = new Mesh(coronaGeo, this.coronaMat);
    this.coronaMesh.layers.set(LAYER.VFX);
    this.coronaMesh.renderOrder = 19;
    this.coronaMesh.frustumCulled = false;
    this.root.add(this.coronaMesh);
    this._disposables.push(coronaGeo, this.coronaMat);

    const flareShellGeo = new CircleGeometry(0.5, 36);
    this.flareShellMat = createFlareShellMaterial();
    this.flareShellMesh = new Mesh(flareShellGeo, this.flareShellMat);
    this.flareShellMesh.layers.set(LAYER.VFX);
    this.flareShellMesh.renderOrder = 20;
    this.flareShellMesh.frustumCulled = false;
    this.root.add(this.flareShellMesh);
    this._disposables.push(flareShellGeo, this.flareShellMat);

    /* ---- 4. Thick Glowing Magenta-Pink Prominence Loops & Red Flame Wisps ---- */
    this.promGroup = new Group();
    this.root.add(this.promGroup);

    // A) Side Thick Vivid Magenta-Pink Dipole Arcs (f13.5..f26) anchored snugly around sunY ~ 1.76
    const sideLoopSpecs = [
      // Right outer lush saturated magenta sheath (low coreWeight keeps it vivid magenta, not white!)
      {
        pts: [
          [0.54, 1.92, 0.06],
          [1.14, 2.22, 0.16],
          [1.68, 1.94, 0.20],
          [1.58, 1.40, 0.14],
          [1.16, 0.96, 0.06]
        ],
        radius: 0.11,
        seed: 0.13,
        wobble: 0.04,
        coreWeight: 0.28,
        opacityScale: 0.56
      },
      // Right hot inner pink-white core filament
      {
        pts: [
          [0.54, 1.92, 0.08],
          [1.13, 2.21, 0.18],
          [1.66, 1.93, 0.22],
          [1.56, 1.40, 0.16],
          [1.15, 0.97, 0.08]
        ],
        radius: 0.042,
        seed: 0.29,
        wobble: 0.036,
        coreWeight: 1.05,
        opacityScale: 0.88
      },
      // Right secondary tighter inner magenta strand
      {
        pts: [
          [0.56, 1.84, -0.02],
          [1.04, 2.08, 0.06],
          [1.46, 1.82, 0.08],
          [1.36, 1.34, 0.04],
          [1.02, 0.96, 0.0]
        ],
        radius: 0.058,
        seed: 0.47,
        wobble: 0.032,
        coreWeight: 0.52,
        opacityScale: 0.68
      },
      // Left outer lush saturated magenta sheath
      {
        pts: [
          [-0.54, 1.88, 0.06],
          [-1.12, 2.16, 0.16],
          [-1.66, 1.88, 0.18],
          [-1.56, 1.34, 0.12],
          [-1.14, 0.92, 0.05]
        ],
        radius: 0.108,
        seed: 0.67,
        wobble: 0.04,
        coreWeight: 0.28,
        opacityScale: 0.56
      },
      // Left hot inner pink-white core filament
      {
        pts: [
          [-0.54, 1.88, 0.08],
          [-1.11, 2.15, 0.18],
          [-1.64, 1.87, 0.20],
          [-1.54, 1.34, 0.14],
          [-1.13, 0.93, 0.07]
        ],
        radius: 0.041,
        seed: 0.79,
        wobble: 0.036,
        coreWeight: 1.05,
        opacityScale: 0.88
      },
      // Left secondary tighter inner magenta strand
      {
        pts: [
          [-0.56, 1.80, -0.02],
          [-1.02, 2.02, 0.05],
          [-1.44, 1.76, 0.07],
          [-1.34, 1.28, 0.04],
          [-1.00, 0.92, 0.0]
        ],
        radius: 0.056,
        seed: 0.93,
        wobble: 0.032,
        coreWeight: 0.52,
        opacityScale: 0.68
      },
      // Lower chalice connecting arcs (f18..f25)
      {
        pts: [
          [0.44, 1.42, 0.24],
          [0.86, 1.18, 0.40],
          [0.72, 0.80, 0.34],
          [0.24, 0.64, 0.22]
        ],
        radius: 0.052,
        seed: 1.23,
        wobble: 0.028,
        coreWeight: 0.95,
        opacityScale: 0.85,
        isLower: true
      },
      {
        pts: [
          [-0.44, 1.42, 0.24],
          [-0.86, 1.16, 0.40],
          [-0.70, 0.78, 0.34],
          [-0.24, 0.64, 0.22]
        ],
        radius: 0.052,
        seed: 1.57,
        wobble: 0.028,
        coreWeight: 0.95,
        opacityScale: 0.85,
        isLower: true
      }
    ];

    this.sideLoops = sideLoopSpecs.map((spec) => {
      const geo = buildArcTube(spec.pts, spec.radius, 36, 8);
      const mat = createProminenceMaterial({
        colorCore: '#ffd8ee',
        colorEdge: '#ff0e74',
        colorOuter: '#9a0244',
        seed: spec.seed,
        wobble: spec.wobble,
        flowSpeed: 2.7,
        strandCount: 2.5,
        coreWeight: spec.coreWeight
      });
      const mesh = new Mesh(geo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 16;
      mesh.frustumCulled = false;
      this.promGroup.add(mesh);
      this._disposables.push(geo, mat);
      return { mesh, mat, isLower: Boolean(spec.isLower), opacityScale: spec.opacityScale };
    });

    // B) Late-stage vivid glowing rose-white inner cradle ring visible inside chalice (f25..f29)
    const cradleLoopSpecs = [
      {
        pts: [
          [0.06, 1.92, 0.34],
          [0.64, 1.58, 0.56],
          [0.70, 1.08, 0.60],
          [0.26, 0.74, 0.50],
          [-0.28, 0.78, 0.46],
          [-0.64, 1.20, 0.48],
          [-0.36, 1.68, 0.38],
          [-0.04, 1.90, 0.30]
        ],
        radius: 0.068,
        seed: 2.15,
        coreWeight: 1.05
      },
      {
        pts: [
          [0.04, 1.88, 0.26],
          [0.52, 1.54, 0.46],
          [0.58, 1.06, 0.48],
          [0.18, 0.80, 0.40],
          [-0.20, 0.84, 0.36],
          [-0.52, 1.22, 0.38],
          [-0.26, 1.64, 0.30],
          [-0.02, 1.86, 0.24]
        ],
        radius: 0.036,
        seed: 2.71,
        coreWeight: 1.25
      }
    ];

    this.cradleLoops = cradleLoopSpecs.map((spec) => {
      const geo = buildArcTube(spec.pts, spec.radius, 40, 8);
      const mat = createProminenceMaterial({
        colorCore: '#ffe4f2',
        colorEdge: '#ff1676',
        colorOuter: '#a8064c',
        seed: spec.seed,
        wobble: 0.028,
        flowSpeed: 2.8,
        strandCount: 3.0,
        coreWeight: spec.coreWeight
      });
      const mesh = new Mesh(geo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 18;
      mesh.frustumCulled = false;
      this.promGroup.add(mesh);
      this._disposables.push(geo, mat);
      return { mesh, mat };
    });

    // C) Late-stage twin billowing crimson-red flame loops rising from the centre ember (f25..f29)
    // Sized in promGroup local space so after ~1.34x scale they sit cleanly inside the top of frame!
    const upperPlumeSpecs = [
      // Left sweeping crimson-orange flame wing
      {
        pts: [
          [-0.04, 1.88, 0.05],
          [-0.24, 2.34, 0.12],
          [-0.42, 2.82, 0.06],
          [-0.26, 2.98, -0.02],
          [-0.06, 2.66, -0.06],
          [0.04, 2.26, -0.03],
          [0.02, 1.90, 0.03]
        ],
        width: 0.25,
        twist: 0.45,
        seed: 3.31
      },
      // Right billowing fiery flame loop arching gracefully up-right
      {
        pts: [
          [0.06, 1.90, 0.06],
          [0.34, 2.32, 0.12],
          [0.68, 2.74, 0.05],
          [0.64, 2.42, -0.04],
          [0.38, 2.12, -0.02],
          [0.10, 1.88, 0.04]
        ],
        width: 0.24,
        twist: -0.40,
        seed: 3.87
      }
    ];

    this.upperFlameLoops = upperPlumeSpecs.map((spec) => {
      const geo = buildFlameRibbonGeometry(spec.pts, spec.width, spec.twist, 32);
      const mat = createFlamePlumeMaterial(spec.seed);
      const mesh = new Mesh(geo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 15;
      mesh.frustumCulled = false;
      this.promGroup.add(mesh);
      this._disposables.push(geo, mat);
      return { mesh, mat };
    });

    /* ---- 5. Floor Effects: Scorch, Glowing Cracks, Shockwave, Mist Lip, Radial Dashes ---- */
    const floorPlaneGeo = new CircleGeometry(0.5, 48);
    floorPlaneGeo.rotateX(-Math.PI / 2);
    this._disposables.push(floorPlaneGeo);

    this.scorchMat = createScorchFloorMaterial();
    this.scorchMesh = new Mesh(floorPlaneGeo, this.scorchMat);
    this.scorchMesh.position.y = 0.014;
    this.scorchMesh.scale.setScalar(13.4);
    this.scorchMesh.layers.set(LAYER.VFX);
    this.scorchMesh.renderOrder = 3;
    this.scorchMesh.frustumCulled = false;
    this.root.add(this.scorchMesh);
    this._disposables.push(this.scorchMat);

    this.cracksMat = createCracksFloorMaterial();
    this.cracksMesh = new Mesh(floorPlaneGeo, this.cracksMat);
    this.cracksMesh.position.y = 0.021;
    this.cracksMesh.scale.setScalar(10.8);
    this.cracksMesh.layers.set(LAYER.VFX);
    this.cracksMesh.renderOrder = 5;
    this.cracksMesh.frustumCulled = false;
    this.root.add(this.cracksMesh);
    this._disposables.push(this.cracksMat);

    this.shockMat = createShockwaveMaterial();
    this.shockMesh = new Mesh(floorPlaneGeo, this.shockMat);
    this.shockMesh.position.y = 0.028;
    this.shockMesh.layers.set(LAYER.VFX);
    this.shockMesh.renderOrder = 6;
    this.shockMesh.frustumCulled = false;
    this.root.add(this.shockMesh);
    this._disposables.push(this.shockMat);

    const mistGeo = new CylinderGeometry(1.04, 0.97, 0.55, 36, 1, true);
    mistGeo.translate(0, 0.275, 0);
    this.shockMistMat = createShockMistMaterial();
    this.shockMistMesh = new Mesh(mistGeo, this.shockMistMat);
    this.shockMistMesh.position.y = 0.02;
    this.shockMistMesh.layers.set(LAYER.VFX);
    this.shockMistMesh.renderOrder = 7;
    this.shockMistMesh.frustumCulled = false;
    this.root.add(this.shockMistMesh);
    this._disposables.push(mistGeo, this.shockMistMat);

    const dashGeo = buildFloorDashGeometry();
    this.floorDashMat = createFloorEmberDashMaterial();
    this.floorDashMesh = new Mesh(dashGeo, this.floorDashMat);
    this.floorDashMesh.layers.set(LAYER.VFX);
    this.floorDashMesh.renderOrder = 11;
    this.floorDashMesh.frustumCulled = false;
    this.root.add(this.floorDashMesh);
    this._disposables.push(dashGeo, this.floorDashMat);

    this._emberParams = {
      position: _emberPos,
      radius: 0.9,
      direction: _emberDir,
      speed: 1.2,
      speedVariance: 0.45,
      spread: 0.65,
      size: 0.075,
      sizeVariance: 0.48,
      life: 1.65,
      lifeVariance: 0.35,
      spin: 2.0,
      tint: _emberTint
    };
  }

  createParticles() {
    this.emberSystem = this.ctx.particles.get('solar-embers', {
      capacity: 950,
      shape: ParticleShape.SOFT,
      additive: true,
      curl: true,
      softFade: 0.35
    });
    const u = this.emberSystem.uniforms;
    u.uGravity.value.set(0, 0.72, 0);
    u.uDrag.value = 0.78;
    u.uTurbulence.value = 0.68;
    u.uTurbFrequency.value = 0.65;
    u.uTurbSpeed.value = 0.55;
    u.uEndSize.value = 0.18;
    u.uSizeIn.value = 0.1;
    u.uFadeIn.value = 0.08;
    u.uFadeOut.value = 0.55;
    u.uGlow.value = 1.45;
    this.emberSystem.setGradient(_cGrad0, _cGrad1, _cGrad2, _cGrad3);

    this.dummySmokeSystem = this.ctx.particles.get('solar-dummy-smoke', {
      capacity: 220,
      shape: ParticleShape.SMOKE,
      additive: false,
      curl: true,
      softFade: 0.14
    });
    const su = this.dummySmokeSystem.uniforms;
    su.uGravity.value.set(0, 0.34, 0);
    su.uDrag.value = 0.58;
    su.uTurbulence.value = 0.44;
    su.uTurbFrequency.value = 0.72;
    su.uTurbSpeed.value = 0.42;
    su.uEndSize.value = 2.35;
    su.uSizeIn.value = 0.14;
    su.uFadeIn.value = 0.14;
    su.uFadeOut.value = 0.62;
    su.uOpacity.value = 0.36;
    su.uGlow.value = 0.95;
    this.dummySmokeSystem.setGradient(_smokeGrad0, _smokeGrad1, _smokeGrad2, _smokeGrad3);

    this._dummyFxParams = {
      position: _dummyFxPos,
      radius: 0.14,
      direction: _dummyFxDir,
      speed: 0.55,
      speedVariance: 0.4,
      spread: 0.35,
      size: 0.06,
      sizeVariance: 0.42,
      life: 1.35,
      lifeVariance: 0.35,
      spin: 1.2,
      tint: _dummyFxTint
    };
  }

  /**
   * Solve the exact shot time when Solar's expanding floor shockwave ring
   * (`lerp(1.3, cfg.shockwaveRadius, Math.pow(shockU, 1.02))`) crosses `r = 4.95 m`.
   */
  _computeShockHitTime() {
    const maxR = Math.max(5.5, settings.solar.shockwaveRadius);
    const frac = clamp((DUMMY_RING_RADIUS - 1.3) / (maxR - 1.3), 0.01, 0.99);
    const shockU = Math.pow(frac, 1.0 / 1.02);
    return T_SHOCK_START + shockU * 1.44;
  }

  _updateRetint() {
    const cfg = settings.solar;
    const def = DEFAULT_SETTINGS.solar;
    retintParams(_kCore, def.colorCore, cfg.colorCore);
    retintParams(_kGold, def.colorGold, cfg.colorGold);
    _kGoldTint.set(_kGold.x, Math.min(_kGold.y, 1.0), 1.0);
    retintParams(_kOrange, def.colorOrange, cfg.colorOrange);
    retintParams(_kCrimson, def.colorCrimson, cfg.colorCrimson);
    retintParams(_kProm, def.colorProminence, cfg.colorProminence);
    retintParams(_kAsh, def.colorAsh, cfg.colorAsh);
  }

  onSpawn() {
    this.root.position.copy(this.centre);
    this.group.updateMatrix();
    this.root.updateMatrixWorld(true);

    this._emberEmitter.reset();
    this._dummyEmberEmitter.reset();
    this._dummySmokeEmitter.reset();
    this._dummyFxRng = createRng('solar-dummy-fx-v1');
    this._didFlare = false;
    this._didShockBurst = false;
    this._didDummyEmberBurst = false;
    this._shockHitTime = this._computeShockHitTime();
    this._updateRetint();

    // Schedule deterministic dummy hits:
    //  1. Coronal flare flinch (f18-f20: small hit away from sun)
    //  2. Ring shockwave strong knockback exactly when the ring passes r = 4.95!
    const dummies = this.ctx.dummies;
    if (dummies?.hit) {
      const flinchStaggers = { back: 0.0, left: 0.012, right: 0.018 };
      const shockStaggers = { back: 0.0, left: 0.008, right: 0.014 };
      const shockTwists = { back: 0.20, left: -0.24, right: 0.24 };
      retintColor(_hitFlashCol1, _defHitFlash1, _kGold);
      retintColor(_hitFlashCol2, _defHitFlash2, _kOrange);

      for (const name of dummies.names) {
        dummies.hit(name, {
          strength: 0.26,
          time: T_FLARE_FLINCH + (flinchStaggers[name] ?? 0),
          stiffness: 138,
          damping: 0.38,
          twist: name === 'left' ? -0.08 : 0.08,
          flashColor: _hitFlashCol1,
          flashIntensity: 0.42
        });

        dummies.hit(name, {
          strength: 1.16,
          time: this._shockHitTime + (shockStaggers[name] ?? 0),
          stiffness: 74,
          damping: 0.23,
          twist: shockTwists[name] ?? 0.20,
          flashColor: _hitFlashCol2,
          flashIntensity: 0.94
        });
      }
    }

    this._lightCore = this.ctx.lights.acquire();
    this._lightSun = this.ctx.lights.acquire();

    this._sync(0, 0);
  }

  onUpdate(t, dt) {
    this._sync(t, dt);
    this._emitParticles(t, dt);
  }

  onDestroy() {
    this.ctx.lights.release(this._lightCore);
    this.ctx.lights.release(this._lightSun);
    this._lightCore = null;
    this._lightSun = null;
    this.ctx.runes?.reset?.();
    this.ctx.dummies?.resetAll?.();
  }

  _sync(t, dt) {
    const cfg = settings.solar;
    const gOp = settings.global.opacity;
    this._updateRetint();

    const cCore = getColor(cfg.colorCore);
    const cGold = getColor(cfg.colorGold);
    const cOrange = getColor(cfg.colorOrange);
    const cCrimson = getColor(cfg.colorCrimson);
    const cProm = getColor(cfg.colorProminence);
    const cAsh = getColor(cfg.colorAsh);

    if (this.emberSystem) {
      retintColor(_emberGrad0, _cGrad0, _kCore);
      retintColor(_emberGrad1, _cGrad1, _kGold);
      retintColor(_emberGrad2, _cGrad2, _kOrange);
      retintColor(_emberGrad3, _cGrad3, _kCrimson);
      this.emberSystem.setGradient(_emberGrad0, _emberGrad1, _emberGrad2, _emberGrad3);
    }
    if (this.dummySmokeSystem) {
      retintColor(_smokeGrad0Out, _smokeGrad0, _kAsh);
      this.dummySmokeSystem.setGradient(_smokeGrad0Out, _smokeGrad1, _smokeGrad2, _smokeGrad3);
    }

    const lingerFade = 1.0 - smoothstep(T_LINGER_FADE, TOTAL_DURATION - 0.15, t);
    const camPos = this.ctx.camera.position;

    /* ====================================================================== */
    /* 1. Falling Golden Seed + Sparkle Trail (f00..f03)                      */
    /* ====================================================================== */
    const seedFallU = saturate(t / T_SEED_HIT);
    const seedY = lerp(1.62, 0.04, Easing.inQuad(seedFallU));
    const seedOpacity = (1.0 - smoothstep(T_SEED_HIT - 0.02, T_SEED_HIT + 0.10, t)) * gOp;

    this.seedGroup.visible = seedOpacity > 0.002;
    if (this.seedGroup.visible) {
      this.seedGroup.position.set(0, seedY, 0);
      const impactSquash = smoothstep(T_SEED_HIT - 0.05, T_SEED_HIT + 0.06, t);
      const sx = lerp(1.0, 1.5, impactSquash);
      const sy = lerp(1.0 + 0.20 * seedFallU, 0.42, impactSquash);
      this.seedMesh.scale.set(sx, sy, sx);

      this.seedMat.uniforms.uOpacity.value = seedOpacity;
      this.seedMat.uniforms.uColorCore.value.copy(cCore);
      this.seedMat.uniforms.uColorGold.value.copy(cGold);
      this.seedMat.uniforms.uColorOrange.value.copy(cOrange);

      this.seedGlowMesh.position.set(0, 0.34 * sy, 0);
      this.seedGlowMesh.scale.set(1.12 * sx, 1.50 * sy, 1);
      this.seedGlowMesh.lookAt(camPos);
      this.seedGlowMat.uniforms.uOpacity.value = seedOpacity * 0.82;
      this.seedGlowMat.uniforms.uColorCore.value.copy(cCore);
      this.seedGlowMat.uniforms.uColorGold.value.copy(cGold);
      this.seedGlowMat.uniforms.uColorOrange.value.copy(cOrange);
    }

    const trailOpacity = (1.0 - smoothstep(0.28, 0.56, t)) * gOp;
    this.seedTrailMesh.visible = trailOpacity > 0.002;
    if (this.seedTrailMesh.visible) {
      this.seedTrailMat.uniforms.uLocalTime.value = t;
      this.seedTrailMat.uniforms.uSeedY.value = seedY + 0.42;
      this.seedTrailMat.uniforms.uOpacity.value = trailOpacity;
      this.seedTrailMat.uniforms.uSizeScale.value = settings.global.particleSize;
      this.seedTrailMat.uniforms.uColorCore.value.copy(cCore);
      this.seedTrailMat.uniforms.uColorGold.value.copy(cGold);
      this.seedTrailMat.uniforms.uColorOrange.value.copy(cOrange);
    }

    /* ====================================================================== */
    /* 2. Coronal Flare Envelope (f18..f20 PEAK — NO full-screen washout!)    */
    /* ====================================================================== */
    const flareIn = smoothstep(T_FLARE_START, T_FLARE_PEAK, t);
    const flareOut = 1.0 - smoothstep(T_FLARE_PEAK + 0.05, 3.22, t);
    const flarePeak = flareIn * flareOut;

    if (!this._didFlare && t >= T_FLARE_PEAK - 0.04) {
      this._didFlare = true;
      // Deliberately omit full-screen ScreenFlash so sky, candles & dummies stay crisp!
      this.ctx.shake.add(0.18 * cfg.flareIntensity, 2.4, 22);
    }

    /* ====================================================================== */
    /* 3. 3-Tier Broad Sculpted Lotus Petals (f02..f29+)                      */
    /* ====================================================================== */
    const promScale = cfg.lotusScale / 1.06;
    this.promGroup.scale.setScalar(promScale);

    const lotusAge = t - T_LOTUS_START;
    const lotusOpacity = smoothstep(0.0, 0.14, lotusAge) * lingerFade * gOp;
    const budGlow = smoothstep(0.16, 0.34, t) * (1.0 - smoothstep(0.56, 1.12, t));
    this.lotusGroup.visible = lotusOpacity > 0.002;

    let totalScale = cfg.lotusScale;
    if (this.lotusGroup.visible) {
      // Larger blazing fire cup at f03 (0.45s -> ~0.55 * 1.42), lush mid-bloom at f09, full bloom f15 (1.42)
      const budRise = Easing.outCubic(saturate(lotusAge / 1.60));
      const baseScale = lerp(0.20, 1.0, budRise);
      const flareRecoil = 1.0 + flarePeak * 0.025;
      totalScale = baseScale * flareRecoil * cfg.lotusScale;
      this.lotusGroup.scale.setScalar(totalScale);

      const petalDissolve = smoothstep(TOTAL_DURATION - 1.35, TOTAL_DURATION - 0.08, t);
      const globalChar = saturate((t - T_CHAR_START) / 1.05);

      for (let tIdx = 0; tIdx < this.petalTiers.length; tIdx++) {
        const { spec, mat, instMesh, petals } = this.petalTiers[tIdx];
        const tierU = Easing.outCubic(saturate((lotusAge - spec.delay) / spec.unfoldDur));

        // Outer tier chars earliest & darkest (f27 blackened with glowing red cracks!)
        const rawChar = saturate((globalChar - spec.charOffset) / (1.0 - spec.charOffset * 0.40));
        const lateExtraChar = smoothstep(4.45, 5.8, t) * (1.0 - spec.charCap);
        const tierChar = clamp(rawChar * spec.charCap + lateExtraChar, 0.0, 1.0);
        const cinderCurl = smoothstep(0.10, 0.92, tierChar);

        // Positive rotation.x tilts outward; negative rotation.x cups upright / curls inward!
        const pitch =
          lerp(spec.pitchClosed, spec.pitchOpen, tierU) +
          flarePeak * (tIdx === 2 ? 0.035 : 0.015) +
          cinderCurl * spec.pitchCharCurl;

        const u = mat.uniforms;
        u.uLocalTime.value = t;
        u.uOpacity.value = lotusOpacity;
        u.uIntensity.value = cfg.petalIntensity;
        u.uCellScale.value = cfg.petalCellScale;
        u.uChar.value = tierChar;
        u.uFlash.value = flarePeak * cfg.flareIntensity;
        u.uBudGlow.value = budGlow;
        u.uDissolve.value = petalDissolve;
        u.uTipCurlExtra.value = cinderCurl * (tIdx === 2 ? 0.24 : 0.34);
        u.uFlutter.value = 1.0 - tierChar * 0.78;
        u.uColorCore.value.copy(cCore);
        u.uColorGold.value.copy(cGold);
        u.uColorOrange.value.copy(cOrange);
        u.uColorCrimson.value.copy(cCrimson);
        u.uColorAsh.value.copy(cAsh);
        u.uRetintCore.value.copy(_kCore);
        u.uRetintGold.value.copy(_kGold);
        u.uRetintOrange.value.copy(_kOrange);
        u.uRetintCrimson.value.copy(_kCrimson);

        for (let i = 0; i < petals.length; i++) {
          const p = petals[i];
          const breath = Math.sin(t * 2.2 + p.phase) * 0.010 * (1.0 - tierChar * 0.7);
          _matHinge.makeRotationX(pitch + p.pitchJitter + breath);
          _matScale.makeScale(p.widScale, p.lenScale, 1.0);
          _matPetal.multiplyMatrices(p.baseMat, _matHinge).multiply(_matScale);
          instMesh.setMatrixAt(i, _matPetal);
        }
        instMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Warm golden heart glow nestled inside the lotus bud at f02..f07 (bright, never white-clipped!)
    const budCoreOp = budGlow * gOp;
    this.budCoreMesh.visible = budCoreOp > 0.002;
    if (this.budCoreMesh.visible) {
      this.budCoreMesh.position.set(0, 0.46 * totalScale + 0.14, 0.08);
      this.budCoreMesh.scale.set(1.55 * totalScale, 1.15 * totalScale, 1);
      this.budCoreMesh.lookAt(camPos);
      this.budCoreMat.uniforms.uOpacity.value = budCoreOp * 0.42;
      this.budCoreMat.uniforms.uIntensity.value = 0.72;
      this.budCoreMat.uniforms.uColorCore.value.copy(cCore);
      this.budCoreMat.uniforms.uColorGold.value.copy(cGold);
      this.budCoreMat.uniforms.uColorOrange.value.copy(cOrange);
    }

    /* ====================================================================== */
    /* 4. Rising Mini Sun + Soft Corona + Coronal Ejection Crown (f08..f29+)  */
    /* ====================================================================== */
    const sunAge = t - T_SUN_START;
    const sunRiseU = Easing.outCubic(saturate(sunAge / 1.15));
    const sunShrinkU = smoothstep(T_SUN_SHRINK, 4.35, t);
    const sunLingerFade = 1.0 - smoothstep(4.95, 6.25, t);
    const sunOpacity = smoothstep(0.0, 0.24, sunAge) * sunLingerFade * gOp;

    // Nestled low inside scaled cup at f09, rising cleanly above the rune circle's back edge at f15 (~2.36m)
    const sunY = lerp(0.74 * promScale, cfg.sunHeight, sunRiseU) + sunShrinkU * 0.14;
    const sunR =
      cfg.sunRadius *
      lerp(0.64, 1.0, sunRiseU) *
      (1.0 + flarePeak * 0.04) *
      lerp(1.0, 0.31, sunShrinkU);

    this.sunMesh.visible = sunOpacity > 0.002;
    if (this.sunMesh.visible) {
      this.sunMesh.position.set(0, sunY, 0);
      this.sunMesh.scale.setScalar(Math.max(0.01, sunR));

      const su = this.sunMat.uniforms;
      su.uLocalTime.value = t;
      su.uOpacity.value = sunOpacity;
      su.uIntensity.value = cfg.sunIntensity;
      su.uBoil.value = 1.0 + flarePeak * 0.45;
      su.uFlare.value = flarePeak * cfg.flareIntensity;
      su.uEmberCool.value = sunShrinkU;
      su.uColorCore.value.copy(cCore);
      su.uColorCrimson.value.copy(cCrimson);
      su.uRetintCore.value.copy(_kCore);
      su.uRetintGold.value.copy(_kGold);
      su.uRetintOrange.value.copy(_kOrange);
      su.uRetintCrimson.value.copy(_kCrimson);
    }

    // Tight fiery corona tufts + sharp spiky orange flame-tongue ring at flare peak (f18..f20)
    const coronaIn = smoothstep(1.22, 1.80, t);
    const coronaOpacity = coronaIn * sunLingerFade * gOp;
    this.coronaMesh.visible = coronaOpacity > 0.002;
    if (this.coronaMesh.visible) {
      const coronaSize = sunR * lerp(2.55, 5.75, flarePeak);
      this.coronaMesh.position.set(0, sunY, 0);
      this.coronaMesh.scale.set(coronaSize, coronaSize, 1);
      this.coronaMesh.lookAt(camPos);

      const cu = this.coronaMat.uniforms;
      cu.uLocalTime.value = t;
      cu.uOpacity.value = coronaOpacity * lerp(0.86, 1.0, flarePeak);
      cu.uIntensity.value = cfg.coronaIntensity * (1.0 + flarePeak * 0.14 * cfg.flareIntensity);
      cu.uFlare.value = flarePeak * cfg.flareIntensity;
      cu.uSunRadiusNorm.value = clamp((sunR * 2.0) / Math.max(0.1, coronaSize), 0.12, 0.80);
      cu.uColorPink.value.copy(cProm);
      cu.uColorCore.value.copy(cCore);
      cu.uColorCrimson.value.copy(cCrimson);
      cu.uRetintCore.value.copy(_kCore);
      cu.uRetintGold.value.copy(_kGold);
      cu.uRetintOrange.value.copy(_kOrange);
      cu.uRetintCrimson.value.copy(_kCrimson);
      cu.uRetintProm.value.copy(_kProm);
    }

    // Tight Coronal Flame-Ring Crown (f18..f22: 2.58..3.48 s) — tight blazing orange flames at f19, crimson shreds at f21!
    const shellU = saturate((t - 2.58) / 0.90);
    const shellOp =
      smoothstep(0.0, 0.14, shellU) * (1.0 - smoothstep(0.68, 1.0, shellU)) * gOp;
    this.flareShellMesh.visible = shellOp > 0.002;
    if (this.flareShellMesh.visible) {
      const shellSize = cfg.sunRadius * lerp(2.90, 6.20, Easing.outQuad(shellU));
      this.flareShellMesh.position.set(0, sunY + 0.14 * shellU, 0.08);
      this.flareShellMesh.scale.set(shellSize, shellSize * 1.03, 1);
      this.flareShellMesh.lookAt(camPos);

      const fu = this.flareShellMat.uniforms;
      fu.uLocalTime.value = t;
      fu.uProgress.value = shellU;
      fu.uOpacity.value = shellOp;
      fu.uIntensity.value = cfg.flareIntensity * cfg.coronaIntensity;
      fu.uSunRadiusNorm.value = clamp((sunR * 2.0) / Math.max(0.1, shellSize), 0.12, 0.52);
      fu.uColorCore.value.copy(cCore);
      fu.uColorCrimson.value.copy(cCrimson);
      fu.uRetintCore.value.copy(_kCore);
      fu.uRetintGold.value.copy(_kGold);
      fu.uRetintOrange.value.copy(_kOrange);
      fu.uRetintCrimson.value.copy(_kCrimson);
    }

    /* ====================================================================== */
    /* 5. Thick Magenta-Pink Prominence Loops, Cradle Ring & Red Flame Wisp   */
    /* ====================================================================== */
    const sideIn = smoothstep(T_PROM_START, 2.30, t);
    const sideOut = 1.0 - smoothstep(3.52, 3.95, t);
    const sideAlpha = sideIn * sideOut * gOp;
    const sideReveal = Easing.outQuad(saturate((t - T_PROM_START) / 0.45));

    const lowerIn = smoothstep(2.68, 3.04, t);
    const lowerAlpha = lowerIn * (1.0 - smoothstep(3.58, 3.98, t)) * gOp;

    for (let i = 0; i < this.sideLoops.length; i++) {
      const item = this.sideLoops[i];
      const op = (item.isLower ? lowerAlpha : sideAlpha) * item.opacityScale;
      item.mesh.visible = op > 0.002;
      if (item.mesh.visible) {
        const u = item.mat.uniforms;
        u.uLocalTime.value = t;
        u.uOpacity.value = op * (0.92 + 0.10 * flarePeak);
        u.uIntensity.value = cfg.prominenceIntensity * (1.0 + flarePeak * 0.10);
        u.uReveal.value = item.isLower ? 1.0 : sideReveal;
        retintColor(u.uColorCore.value, _defSideCore, _kProm);
        u.uColorEdge.value.copy(cProm);
        retintColor(u.uColorOuter.value, _defSideOuter, _kProm);
        const s = 1.0 + flarePeak * 0.04;
        item.mesh.scale.set(s, s, s);
      }
    }

    // B) Late inner glowing rose-white cradle ring under shrinking ember sun (f24.5..f29+)
    const cradleIn = smoothstep(3.50, 3.88, t);
    const cradleOut = 1.0 - smoothstep(4.70, 5.75, t);
    const cradleAlpha = cradleIn * cradleOut * gOp;
    for (let i = 0; i < this.cradleLoops.length; i++) {
      const item = this.cradleLoops[i];
      item.mesh.visible = cradleAlpha > 0.002;
      if (item.mesh.visible) {
        const u = item.mat.uniforms;
        u.uLocalTime.value = t;
        u.uOpacity.value = cradleAlpha * 0.90;
        u.uIntensity.value = cfg.prominenceIntensity * 0.98;
        u.uReveal.value = Easing.outCubic(saturate((t - 3.45) / 0.52));
        retintColor(u.uColorCore.value, _defCradleCore, _kProm);
        u.uColorEdge.value.copy(cProm);
        retintColor(u.uColorOuter.value, _defCradleOuter, _kProm);
      }
    }

    // C) Late tall twisted red flame wisp rising from centre ember (f25..f29+)
    const upperIn = smoothstep(3.52, 3.92, t);
    const upperOut = 1.0 - smoothstep(4.75, 5.90, t);
    const upperAlpha = upperIn * upperOut * gOp;
    const upperGrow = Easing.outQuad(saturate((t - 3.48) / 0.68));
    for (let i = 0; i < this.upperFlameLoops.length; i++) {
      const item = this.upperFlameLoops[i];
      item.mesh.visible = upperAlpha > 0.002;
      if (item.mesh.visible) {
        const u = item.mat.uniforms;
        u.uLocalTime.value = t;
        u.uOpacity.value = upperAlpha * 0.92;
        u.uIntensity.value = cfg.prominenceIntensity * 0.94;
        u.uColorCrimson.value.copy(cCrimson);
        u.uRetintCrimson.value.copy(_kCrimson);
        u.uRetintOrange.value.copy(_kOrange);
        const sy = lerp(0.55, 1.08, upperGrow);
        item.mesh.position.set(0, (1.0 - sy) * 1.90, 0);
        item.mesh.scale.set(lerp(0.86, 1.04, upperGrow), sy, 1.0);
      }
    }

    /* ====================================================================== */
    /* 6. Floor Shockwave + Low Mist Lip + Scorch + Cracks + Floor Embers     */
    /* ====================================================================== */
    const shockU = saturate((t - T_SHOCK_START) / 1.44);
    // f19 (0.23) -> r ~ 4.7 m (inside rune circle); f21 (0.44) -> r ~ 8.1 m (past dummies); f24 fading outer ring; gone f27!
    const shockR = lerp(1.3, cfg.shockwaveRadius, Math.pow(shockU, 1.02));
    const shockOp =
      smoothstep(0.0, 0.07, shockU) * (1.0 - smoothstep(0.56, 0.97, shockU)) * gOp;

    this.shockMesh.visible = shockOp > 0.002;
    if (this.shockMesh.visible) {
      const maxDiscR = cfg.shockwaveRadius + 1.8;
      this.shockMesh.scale.setScalar(maxDiscR * 2.0);

      const shu = this.shockMat.uniforms;
      shu.uLocalTime.value = t;
      shu.uRadiusNorm.value = clamp(shockR / maxDiscR, 0.02, 0.96);
      shu.uDiscScale.value = clamp((shockR + 3.2) / maxDiscR, 0.25, 1.0);
      shu.uOpacity.value = shockOp;
      shu.uIntensity.value = cfg.shockwaveIntensity;
      shu.uColorCore.value.copy(cCore);
      shu.uRetintCore.value.copy(_kCore);
      shu.uRetintGold.value.copy(_kGold);
      shu.uRetintOrange.value.copy(_kOrange);
    }

    // Subtle low golden plasma mist curling right along the floor shockwave edge (never fogs sky/dummies/floor)
    const mistOp =
      smoothstep(0.10, 0.24, shockU) * (1.0 - smoothstep(0.50, 0.82, shockU)) * 0.09 * gOp;
    this.shockMistMesh.visible = mistOp > 0.002;
    if (this.shockMistMesh.visible) {
      const mistH = lerp(0.18, 0.30, shockU);
      this.shockMistMesh.scale.set(shockR * 0.98, mistH, shockR * 0.98);
      const smu = this.shockMistMat.uniforms;
      smu.uLocalTime.value = t;
      smu.uOpacity.value = mistOp;
      smu.uIntensity.value = cfg.shockwaveIntensity * 0.55;
      smu.uRetintGold.value.copy(_kGold);
      smu.uRetintOrange.value.copy(_kOrange);
    }

    // Radial charred dark scorch decal
    const scorchGrow = Easing.outCubic(saturate((t - 2.72) / 0.85));
    const scorchOp =
      smoothstep(2.70, 3.08, t) *
      (1.0 - smoothstep(5.35, TOTAL_DURATION - 0.1, t)) *
      cfg.scorchIntensity *
      gOp;
    this.scorchMesh.visible = scorchOp > 0.002;
    if (this.scorchMesh.visible) {
      const scu = this.scorchMat.uniforms;
      scu.uOpacity.value = scorchOp;
      scu.uRadiusGrow.value = scorchGrow;
      retintColor(scu.uColorChar.value, _defScorchChar, _kAsh);
      retintColor(scu.uColorEmber.value, _defScorchEmber, _kCrimson);
    }

    // Branching molten magma floor cracks at base of lotus (f21..f29+)
    const crackGrow = Easing.outQuad(saturate((t - 2.86) / 0.65));
    const crackHeat = 1.0 - smoothstep(4.35, TOTAL_DURATION - 0.25, t) * 0.82;
    const crackOp =
      smoothstep(2.84, 3.18, t) * (1.0 - smoothstep(5.20, TOTAL_DURATION - 0.1, t)) * gOp;
    this.cracksMesh.visible = crackOp > 0.002;
    if (this.cracksMesh.visible) {
      const cu = this.cracksMat.uniforms;
      cu.uLocalTime.value = t;
      cu.uOpacity.value = crackOp;
      cu.uGrow.value = crackGrow * 0.95;
      cu.uHeat.value = crackHeat;
      cu.uIntensity.value = cfg.crackIntensity;
      cu.uColorCore.value.copy(cCore);
      cu.uColorCrimson.value.copy(cCrimson);
      cu.uRetintCore.value.copy(_kCore);
      cu.uRetintGold.value.copy(_kGold);
      cu.uRetintOrange.value.copy(_kOrange);
      cu.uRetintCrimson.value.copy(_kCrimson);
    }

    // Radial floor-skimming golden ember dashes (f22..f29+)
    const dashAge = t - T_DASH_START;
    const dashOp =
      smoothstep(0.0, 0.12, dashAge) * (1.0 - smoothstep(2.55, 3.25, dashAge)) * gOp;
    this.floorDashMesh.visible = dashOp > 0.002;
    if (this.floorDashMesh.visible) {
      const du = this.floorDashMat.uniforms;
      du.uAge.value = Math.max(0, dashAge);
      du.uOpacity.value = dashOp;
      du.uIntensity.value = cfg.emberIntensity;
      du.uColorCore.value.copy(cCore);
      du.uRetintCore.value.copy(_kCore);
      du.uRetintGold.value.copy(_kGold);
      du.uRetintOrange.value.copy(_kOrange);
    }

    /* ====================================================================== */
    /* 7. Controlled Rune Circle Heat-up & Localized Dynamic Lights           */
    /* ====================================================================== */
    // Warm orange already noticeable at f03 (t=0.45s), intensifying through f09..f19!
    const runeUp = smoothstep(0.14, 0.48, t) * 0.55 + smoothstep(0.45, 1.35, t) * 0.45;
    const runeCool = 1.0 - smoothstep(3.05, 4.05, t);
    const runeGlow = (runeUp * 1.50 + flarePeak * 0.35) * runeCool * cfg.runeIntensity;
    if (this.ctx.runes?.setGlow) {
      _runeColor.copy(cOrange).lerp(cGold, 0.34 + flarePeak * 0.14);
      this.ctx.runes.setGlow(_runeColor, Math.max(0, runeGlow));
    }
    if (this.ctx.runes?.setTint) {
      _runeTint.copy(cOrange).lerp(cGold, 0.28);
      this.ctx.runes.setTint(_runeTint, saturate(runeUp * runeCool * 0.88));
    }

    const lMult = cfg.lightIntensity;
    if (this._lightCore) {
      const seedLight = (1.0 - smoothstep(0.26, 0.42, t)) * 5.0;
      const lotusLight =
        smoothstep(0.18, 0.55, t) *
        lerp(11.5, 4.2, saturate((t - 3.25) / 1.3)) *
        lingerFade;
      const shockBoost = flarePeak * 1.4 + shockOp * 0.85;

      _lightPos1.set(
        this.centre.x,
        t < T_SEED_HIT ? Math.max(0.45, seedY) : 1.05,
        this.centre.z + 0.35
      );
      _lightColor1.copy(cOrange).lerp(cGold, 0.32 + flarePeak * 0.16);
      this.ctx.lights.set(
        this._lightCore,
        _lightPos1,
        _lightColor1,
        (seedLight + lotusLight + shockBoost) * lMult,
        11.5 + shockOp * 3.5,
        dt
      );
    }

    if (this._lightSun) {
      const sunLight =
        smoothstep(1.10, 1.80, t) *
        (11.5 + flarePeak * 6.0) *
        lerp(1.0, 0.24, sunShrinkU) *
        sunLingerFade;
      _lightPos2.set(this.centre.x, sunY, this.centre.z);
      _lightColor2.copy(cGold).lerp(cOrange, 0.48);
      this.ctx.lights.set(
        this._lightSun,
        _lightPos2,
        _lightColor2,
        sunLight * lMult,
        14.2 + flarePeak * 2.5,
        dt
      );
    }

    /* ====================================================================== */
    /* 8. Training Dummy Reactions: Heat-Up Orange Glow -> Shockwave Burn     */
    /* ====================================================================== */
    const dummies = this.ctx.dummies;
    if (dummies?.setStatus && dummies?.setTint && dummies?.setRim) {
      const shockHitT = this._shockHitTime;

      // Rune heat-up (f02..f19): warm orange glow on the sun-facing side, growing smoothly until shockwave hits
      const heatRaw = smoothstep(0.28, shockHitT - 0.04, t);
      const heatBuild = Math.pow(heatRaw, 0.76);
      const preShockMask = 1.0 - smoothstep(shockHitT - 0.02, shockHitT + 0.18, t);
      const warmTintAmt = clamp((heatBuild * 0.88 + flarePeak * 0.14) * preShockMask, 0.0, 0.96);

      retintColor(_warmTintCol, _defWarmTint, _kOrange);
      retintColor(_burnCol, _defBurnCol, _kOrange);
      retintColor(_warmRimCol, _defWarmRim, _kOrange);
      retintColor(_emberRimCol, _defEmberRim, _kOrange);

      if (warmTintAmt > 0.005) {
        dummies.setTint('all', _warmTintCol, warmTintAmt);
      } else {
        dummies.setTint('all', null, 0);
      }

      // Ring shockwave -> 'burn' status: soot-black char from sun-facing side + glowing orange ember cracks
      // cooling to dark over ~2 s.
      const burnIn = smoothstep(shockHitT - 0.015, shockHitT + 0.14, t);
      const burnOut = 1.0 - smoothstep(TOTAL_DURATION - 0.65, TOTAL_DURATION - 0.05, t);
      const burnAmt = burnIn * burnOut * 0.62;

      const glowIn = smoothstep(shockHitT - 0.01, shockHitT + 0.08, t);
      const glowCool = 1.0 - smoothstep(shockHitT + 0.16, shockHitT + 2.22, t);
      const glowHot = 0.78 + 0.22 * Math.exp(-Math.max(0, t - shockHitT) * 2.2);
      const burnGlow = clamp(glowIn * glowCool * glowHot, 0.0, 1.0);

      dummies.setStatus('all', 'burn', burnAmt, {
        glow: burnGlow,
        color: _burnCol,
        origin: this.centre
      });

      // Rim transitions: cyan -> hot orange during heat-up -> smoldering dim ember on charred bodies -> back to cyan
      const charredMask = burnIn * burnOut;
      if (charredMask > 0.01) {
        _dummyRimCol.copy(_defaultRimCol).lerp(_emberRimCol, clamp(0.45 + burnGlow * 0.55, 0, 1));
        const rimInt = lerp(2.15, 0.85 + burnGlow * 1.10, charredMask);
        dummies.setRim('all', _dummyRimCol, rimInt);
      } else {
        const warmMix = clamp(heatBuild * 0.85 + flarePeak * 0.15, 0, 1);
        _dummyRimCol.copy(_defaultRimCol).lerp(_warmRimCol, warmMix);
        dummies.setRim('all', _dummyRimCol, 2.15 + heatBuild * 0.45 + flarePeak * 0.22);
      }
    }

    // On deterministic seek (`dt === 0`), flush full particle ring buffers so every particle
    // emitted during stepped seek is uploaded to the GPU before the single frozen render.
    if (dt === 0 && t >= this._shockHitTime) {
      for (const sys of [this.emberSystem, this.dummySmokeSystem]) {
        if (!sys?.attributes) continue;
        for (const attr of Object.values(sys.attributes)) {
          attr.clearUpdateRanges?.();
          attr.needsUpdate = true;
        }
      }
    }
  }

  _emitParticles(t, dt) {
    if (dt <= 0) return;
    const cfg = settings.solar;
    const pMult = settings.global.particleCount * cfg.emberIntensity;
    if (pMult <= 0.001) return;

    if (!this._didShockBurst && t >= T_FLARE_PEAK) {
      this._didShockBurst = true;
      const burstCount = Math.round(36 * pMult);
      _emberPos.set(this.centre.x, cfg.sunHeight, this.centre.z);
      _emberDir.set(0, 0.65, 0).normalize();
      retintColor(_emberTint, _defBurstEmberTint, _kGoldTint);
      const bp = this._emberParams;
      bp.position = _emberPos;
      bp.radius = 0.72;
      bp.direction = _emberDir;
      bp.speed = 3.1;
      bp.speedVariance = 0.5;
      bp.spread = 1.0;
      bp.size = 0.08;
      bp.sizeVariance = 0.45;
      bp.life = 1.45;
      bp.lifeVariance = 0.38;
      bp.spin = 2.5;
      bp.tint = _emberTint;
      this.emberSystem.emit(burstCount, bp);
    }

    if (t >= 2.95 && t <= 5.45) {
      const rateEnv =
        smoothstep(2.95, 3.40, t) * (1.0 - smoothstep(4.65, 5.45, t));
      const count = this._emberEmitter.tick(dt, 62 * rateEnv * pMult);
      for (let i = 0; i < count; i++) {
        const ang = rng.random() * TAU;
        const rad = Math.sqrt(rng.random()) * 4.6;
        _emberPos.set(
          this.centre.x + Math.cos(ang) * rad,
          0.14 + rng.random() * 1.15,
          this.centre.z + Math.sin(ang) * rad
        );
        _emberDir.set(
          (rng.random() - 0.5) * 0.35,
          1.0,
          (rng.random() - 0.5) * 0.35
        ).normalize();
        _emberTint.setRGB(1.0, 0.46 + rng.random() * 0.38, 0.05 + rng.random() * 0.16);
        retintColor(_emberTint, _emberTint, _kGoldTint);

        const p = this._emberParams;
        p.position = _emberPos;
        p.radius = 0.08;
        p.direction = _emberDir;
        p.speed = 0.95 + rng.random() * 1.25;
        p.spread = 0.34;
        p.size = 0.055 + rng.random() * 0.048;
        p.life = 1.25 + rng.random() * 1.15;
        p.tint = _emberTint;
        this.emberSystem.emit(1, p);
      }
    }

    // Small rising embers + faint smoke curling off each charred dummy after shockwave impact!
    const dummies = this.ctx.dummies;
    const shockHitT = this._shockHitTime;
    if (dummies?.getWorldPosition && t >= shockHitT && t <= 5.95) {
      const names = dummies.names;
      const fxRng = this._dummyFxRng;
      const p = this._dummyFxParams;

      if (!this._didDummyEmberBurst && t >= shockHitT + 0.02) {
        this._didDummyEmberBurst = true;
        for (let d = 0; d < names.length; d++) {
          const name = names[d];
          for (let k = 0; k < 12; k++) {
            const localY = 0.85 + fxRng.random() * 0.82;
            dummies.getWorldPosition(name, _dummyFxPos, localY);
            const ang = fxRng.random() * TAU;
            const rOff = 0.24 + fxRng.random() * 0.26;
            _dummyFxPos.x += Math.cos(ang) * rOff;
            _dummyFxPos.z += Math.sin(ang) * rOff;
            _dummyFxDir.set(Math.cos(ang) * 0.35, 1.0, Math.sin(ang) * 0.35).normalize();
            _dummyFxTint.setRGB(1.0, 0.56 + fxRng.random() * 0.32, 0.08 + fxRng.random() * 0.14);
            retintColor(_dummyFxTint, _dummyFxTint, _kGoldTint);

            p.position = _dummyFxPos;
            p.radius = 0.05;
            p.direction = _dummyFxDir;
            p.speed = 0.85 + fxRng.random() * 1.15;
            p.spread = 0.35;
            p.size = 0.11 + fxRng.random() * 0.07;
            p.life = 1.15 + fxRng.random() * 0.85;
            p.spin = 2.2;
            p.tint = _dummyFxTint;
            this.emberSystem.emit(1, p);
          }
        }
      }

      const emberEnv =
        smoothstep(shockHitT, shockHitT + 0.14, t) *
        (1.0 - smoothstep(shockHitT + 1.65, shockHitT + 2.75, t));
      const dEmberCount = emberEnv > 0.01 ? this._dummyEmberEmitter.tick(dt, 56 * emberEnv * pMult) : 0;
      for (let i = 0; i < dEmberCount; i++) {
        const name = names[Math.floor(fxRng.random() * names.length)];
        const localY = 0.85 + fxRng.random() * 0.84;
        dummies.getWorldPosition(name, _dummyFxPos, localY);
        const ang = fxRng.random() * TAU;
        const rOff = 0.26 + fxRng.random() * 0.24;
        _dummyFxPos.x += Math.cos(ang) * rOff;
        _dummyFxPos.z += Math.sin(ang) * rOff;

        _dummyFxDir.set(
          (fxRng.random() - 0.5) * 0.30,
          1.0,
          (fxRng.random() - 0.5) * 0.30
        ).normalize();
        _dummyFxTint.setRGB(1.0, 0.50 + fxRng.random() * 0.36, 0.06 + fxRng.random() * 0.14);
        retintColor(_dummyFxTint, _dummyFxTint, _kGoldTint);

        p.position = _dummyFxPos;
        p.radius = 0.05;
        p.direction = _dummyFxDir;
        p.speed = 0.72 + fxRng.random() * 0.90;
        p.spread = 0.28;
        p.size = 0.095 + fxRng.random() * 0.065;
        p.life = 1.20 + fxRng.random() * 0.90;
        p.spin = 2.0;
        p.tint = _dummyFxTint;
        this.emberSystem.emit(1, p);
      }

      const smokeEnv =
        smoothstep(shockHitT + 0.04, shockHitT + 0.26, t) *
        (1.0 - smoothstep(4.95, 5.95, t));
      const dSmokeCount = smokeEnv > 0.01 ? this._dummySmokeEmitter.tick(dt, 28 * smokeEnv * pMult) : 0;
      for (let i = 0; i < dSmokeCount; i++) {
        const name = names[Math.floor(fxRng.random() * names.length)];
        const localY = 1.12 + fxRng.random() * 0.58;
        dummies.getWorldPosition(name, _dummyFxPos, localY);
        const ang = fxRng.random() * TAU;
        const rOff = 0.22 + fxRng.random() * 0.22;
        _dummyFxPos.x += Math.cos(ang) * rOff;
        _dummyFxPos.y += 0.18;
        _dummyFxPos.z += Math.sin(ang) * rOff;

        _dummyFxDir.set(
          (fxRng.random() - 0.5) * 0.24,
          1.0,
          (fxRng.random() - 0.5) * 0.24
        ).normalize();
        const shade = 0.78 + fxRng.random() * 0.22;
        _dummyFxTint.setRGB(shade, shade * 0.94, shade * 0.92);

        p.position = _dummyFxPos;
        p.radius = 0.08;
        p.direction = _dummyFxDir;
        p.speed = 0.42 + fxRng.random() * 0.44;
        p.spread = 0.26;
        p.size = 0.44 + fxRng.random() * 0.28;
        p.life = 1.35 + fxRng.random() * 0.90;
        p.spin = 0.65;
        p.tint = _dummyFxTint;
        this.dummySmokeSystem.emit(1, p);
      }
    }
  }

  dispose() {
    for (const item of this._disposables) {
      item.dispose();
    }
    this._disposables.length = 0;
    super.dispose();
  }
}
