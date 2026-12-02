import {
  BufferAttribute,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  Sphere,
  TubeGeometry,
  Vector2,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { settings, DEFAULT_SETTINGS } from '../../config/settings.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { getColor, retintParams, retintColor } from '../../utils/color.js';
import { createRng, rng } from '../../utils/rng.js';
import {
  createClockDialTexture,
  createClockHandTexture,
  createGearRingTexture,
  createHexMarbleTexture
} from '../../materials/shots/chrono/ChronoTextures.js';
import {
  createBurstSparkMaterial,
  createClockDialMaterial,
  createCyanDrainBeamMaterial,
  createFloorRingPulseMaterial,
  createFreezeBurstMaterial,
  createFreezeDesatVeilMaterial,
  createFreezeStreakWaveMaterial,
  createFrozenDustMaterial,
  createGearRimMaterial,
  createHexSlabMaterial,
  createHoloAfterimageMaterial,
  createHoloDummyCoreMaterial,
  createHourglassFrameMaterial,
  createHourglassGlassMaterial,
  createHourglassSandMaterial,
  createRewindFlareMaterial,
  createRimDustPuffMaterial,
  createSpiralSandMaterial,
  createTimeDistortionMaterial
} from '../../materials/shots/chrono/ChronoMaterials.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)               */
/* -------------------------------------------------------------------------- */
const T_DIALS_IN = 0.18;       // f01.2 -> visible by f02 (0.30), bright at f03 (0.45)
const T_FLOOR_PULSE = 0.66;    // f04.4 -> ring expanding f05 (0.75) .. f12 (1.80)
const T_FREEZE_BURST = 1.44;   // f09.6 -> spiky burst at dummy f10 (1.50), wave f11-f13
const T_DUMMY_LIFT = 1.56;     // f10.4 -> cyan holographic dummy rises + afterimages
const T_TILT_START = 1.66;     // f11.1 -> dials tilt into horizontal stacked gear rings f12-f14
const T_TILT_END = 2.12;       // f14.1 -> fully horizontal gear rings
const T_HEX_LIFT = 1.72;       // f11.5 -> 12 hexagonal marble floor tiles crack & lift
const T_REWIND_START = 3.28;   // f21.9 -> rewind flash builds (dummies scrub in reverse)
const T_REWIND_SNAP = 3.34;    // f22.3 -> dummies unfreeze & snap past upright with inward overshoot peaking at f23!
const T_REWIND_PEAK = 3.45;    // f23.0 -> PEAK gold anamorphic flare + hex tiles slam down!
const T_HOURGLASS_IN = 3.66;   // f24.4 -> golden hourglass sigil crystallizes (f25-f29)
const T_FADE_START = 4.65;     // after f29 (4.35), linger & dissolve smoothly
const TOTAL_DURATION = 6.50;

const DUMMY_RING_RADIUS = 4.95;
const DUMMY_BASE_EDGE_RADIUS = 4.26; // r=4.95 minus dummy pedestal world radius (~0.69 m)
const FLOOR_PULSE_DUR = 1.24;
const FLOOR_PULSE_R0 = 0.85;
const FLOOR_PULSE_R1 = 5.10;
const TIME_WAVE_START = 1.54;
const TIME_WAVE_DUR = 0.64;
const TIME_WAVE_R0 = 1.10;
const TIME_WAVE_R1 = 5.75;
const DUMMY_BASE_PUFF_COUNT = 36; // 12 gold dust puffs per ring dummy on rewind slam
const DUMMY_SAND_COUNT = 64;      // rising gold-sand shimmer grains per ring dummy during hourglass

const HEX_SLAB_COUNT = 12;
const PEBBLE_COUNT = 18;
const FROZEN_DUST_COUNT = 145;
const BURST_SPARK_COUNT = 156;
const SPIRAL_SAND_COUNT = 680;
const RIM_PUFF_COUNT = 34;

/* -------------------------------------------------------------------------- */
/* Reusable scratch objects (zero per-frame allocations)                      */
/* -------------------------------------------------------------------------- */
const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _extraTiltQuat = new Quaternion();
const _tiltAxisLocal = new Vector3();
const _scale = new Vector3();
const _euler = new Euler();
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightCol1 = new Color();
const _lightCol2 = new Color();
const _defFlashCol = new Color('#ffd978');
const _flashCol = new Color('#ffd978');
const _dummyRimCol = new Color();
const _defDummyDefaultRim = new Color('#3fd8ff');
const _dummyDefaultRim = new Color('#3fd8ff');
const _defFreezeBurstCore = new Color('#eef7ff');
const _freezeBurstCore = new Color('#eef7ff');
const _defStreakCore = new Color('#dce6f0');
const _streakCore = new Color('#dce6f0');
const _defStreakTint = new Color('#8ea8bc');
const _streakTint = new Color('#8ea8bc');
const _defDesatSlate = new Color('#242c38');
const _desatSlate = new Color('#242c38');
const _defPebbleEmissive = new Color('#3a2a12');
const _pebbleEmissive = new Color('#3a2a12');
const _defDummyBasePuffCol = new Color('#d4a448');
const _dummyBasePuffCol = new Color('#d4a448');
const _defDummyHoloCol = new Color('#2ef0e4');
const _dummyHoloCol = new Color('#2ef0e4');
const _defDummyDrainCol = new Color('#e8c468');
const _dummyDrainCol = new Color('#e8c468');
const _defHitGold1 = new Color('#ffd978');
const _hitGold1 = new Color('#ffd978');
const _defHitCyan = new Color('#7af4ff');
const _hitCyan = new Color('#7af4ff');
const _defHitGold2 = new Color('#ffe28c');
const _hitGold2 = new Color('#ffe28c');
const _kGold = new Vector3(0, 1, 1);
const _kGoldBright = new Vector3(0, 1, 1);
const _kCyan = new Vector3(0, 1, 1);
const _kCyanHot = new Vector3(0, 1, 1);
const _dummyRevDir = new Vector3();
const _zeroMat = new Matrix4().makeScale(0, 0, 0);

/* -------------------------------------------------------------------------- */
/* Procedural geometry builders                                               */
/* -------------------------------------------------------------------------- */

function buildBillboardCloudGeo(count) {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)
  );
  geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));

  const start = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const params = new Float32Array(count * 4);
  geo.setAttribute('aStart', new InstancedBufferAttribute(start, 3));
  geo.setAttribute('aVel', new InstancedBufferAttribute(vel, 3));
  geo.setAttribute('aParams', new InstancedBufferAttribute(params, 4));
  geo.instanceCount = count;
  geo.boundingSphere = new Sphere(new Vector3(0, 2, 0), 30);
  return { geo, start, vel, params };
}

function buildSpiralSandGeo(count) {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)
  );
  geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));

  const orbital = new Float32Array(count * 4);
  const extra = new Float32Array(count * 4);
  geo.setAttribute('aOrbital', new InstancedBufferAttribute(orbital, 4));
  geo.setAttribute('aExtra', new InstancedBufferAttribute(extra, 4));
  geo.instanceCount = count;
  geo.boundingSphere = new Sphere(new Vector3(0, 3, 0), 15);
  return { geo, orbital, extra };
}

/**
 * Crisp beveled 6-sided hexagonal stone slab prism (unit radius = 1, height = 1, centered at y=0).
 * Flat-shaded side walls + beveled upper lip so golden edge light catches every corner!
 */
function buildHexSlabGeometry() {
  const pts = [
    new Vector2(0.001, -0.50),
    new Vector2(0.95, -0.50),
    new Vector2(1.00, -0.40),
    new Vector2(1.00, 0.36),
    new Vector2(0.93, 0.48),
    new Vector2(0.88, 0.50),
    new Vector2(0.001, 0.50)
  ];
  const base = new LatheGeometry(pts, 6);
  const flat = base.index ? base.toNonIndexed() : base;
  if (flat !== base) base.dispose();
  flat.computeVertexNormals();
  return flat;
}

/**
 * Sculpted mannequin torso + neck + featureless oval head matching `Dummies.js`
 * proportions so the levitating cyan dummy matches the arena's centre dummy!
 */
function buildMannequinTorsoHeadGeo() {
  const pts = [
    new Vector2(0.001, 0.555),
    new Vector2(0.125, 0.562),
    new Vector2(0.195, 0.592),
    new Vector2(0.214, 0.665),
    new Vector2(0.210, 0.745),
    new Vector2(0.186, 0.818),
    new Vector2(0.152, 0.868),
    new Vector2(0.145, 0.892),
    new Vector2(0.156, 0.922),
    new Vector2(0.195, 0.985),
    new Vector2(0.242, 1.080),
    new Vector2(0.265, 1.175),
    new Vector2(0.274, 1.245),
    new Vector2(0.248, 1.300),
    new Vector2(0.182, 1.338),
    new Vector2(0.088, 1.366),
    new Vector2(0.072, 1.404),
    new Vector2(0.070, 1.448),
    new Vector2(0.088, 1.480),
    new Vector2(0.114, 1.530),
    new Vector2(0.128, 1.602),
    new Vector2(0.124, 1.668),
    new Vector2(0.095, 1.724),
    new Vector2(0.044, 1.754),
    new Vector2(0.001, 1.764)
  ];

  const geo = new LatheGeometry(pts, 32);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const isTorso = 1.0 - smoothstep(1.31, 1.39, y);
    const isHead = smoothstep(1.44, 1.50, y);
    const zScale = 0.92 * (1.0 - isTorso) * (1.0 - isHead) + 0.65 * isTorso + 1.12 * isHead;
    const shoulderBoost = smoothstep(0.96, 1.24, y) * (1.0 - smoothstep(1.26, 1.35, y));
    x *= 1.0 + shoulderBoost * 0.08;
    z *= zScale;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Tapered limb geometry (arm or leg) built along Y from 0 to -length. */
function buildLimbGeo(topR, midR, botR, length) {
  const pts = [
    new Vector2(0.001, 0.02),
    new Vector2(topR, 0.0),
    new Vector2(topR * 0.92, -length * 0.25),
    new Vector2(midR, -length * 0.52),
    new Vector2(botR * 1.15, -length * 0.80),
    new Vector2(botR, -length * 0.96),
    new Vector2(0.001, -length)
  ];
  const geo = new LatheGeometry(pts, 16);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Hourglass smooth radius profile r(y) for y in [-1.20, +1.20].
 * Concave pinched waist at y=0 (r=0.072), graceful glass bulbs swelling to r=0.64 at caps.
 */
function hourglassRadiusAt(y) {
  const u = Math.abs(y) / 1.20; // 0 at waist, 1 at top/bottom plate
  // Smooth S-curve bulb profile
  const bulb = Math.pow(u, 1.55) * (1.18 - 0.18 * u);
  return 0.072 + 0.59 * saturate(bulb);
}

/** Build all 3D geometries for the golden hourglass sigil (centered at y = 0, height = 2.44 m). */
function buildHourglassGeometries() {
  // 1. 3D glass bulb LatheGeometry
  const glassPts = [];
  const steps = 44;
  for (let i = 0; i <= steps; i++) {
    const y = lerp(-1.19, 1.19, i / steps);
    glassPts.push(new Vector2(hourglassRadiusAt(y), y));
  }
  const glassGeo = new LatheGeometry(glassPts, 48);
  glassGeo.computeVertexNormals();

  // 2. Crisp glowing golden silhouette outlines (left & right glass curves + top/bottom frames + 4 outer struts)
  const frameParts = [];
  const makeTube = (points, radius = 0.024, tubularSegs = 36, closed = false) => {
    const curve = new CatmullRomCurve3(points, closed, 'catmullrom', 0.2);
    return new TubeGeometry(curve, tubularSegs, radius, 8, closed);
  };

  // Left & right glowing glass silhouette rims (in XY plane so razor-sharp from front camera!)
  for (const s of [-1, 1]) {
    const rimPts = [];
    for (let i = 0; i <= 24; i++) {
      const y = lerp(-1.20, 1.20, i / 24);
      rimPts.push(new Vector3(s * hourglassRadiusAt(y), y, 0));
    }
    frameParts.push(makeTube(rimPts, 0.024, 36, false));
  }

  // Top & bottom double horizontal frame bars (wide flat golden cap bars matching f27-f29!)
  const halfW = 0.80;
  const halfD = 0.28;
  for (const sy of [-1, 1]) {
    const yOuter = sy * 1.24;
    const yInner = sy * 1.17;
    // Outer rectangular/beveled frame loop
    const loopOuter = [
      new Vector3(-halfW, yOuter, halfD),
      new Vector3(halfW, yOuter, halfD),
      new Vector3(halfW, yOuter, -halfD),
      new Vector3(-halfW, yOuter, -halfD)
    ];
    frameParts.push(makeTube(loopOuter, 0.030, 32, true));

    // Inner parallel lip line
    const loopInner = [
      new Vector3(-halfW * 0.90, yInner, halfD * 0.82),
      new Vector3(halfW * 0.90, yInner, halfD * 0.82),
      new Vector3(halfW * 0.90, yInner, -halfD * 0.82),
      new Vector3(-halfW * 0.90, yInner, -halfD * 0.82)
    ];
    frameParts.push(makeTube(loopInner, 0.018, 28, true));
  }

  // 4 slender outer angled frame struts connecting top corners -> slightly pinched waist -> bottom corners
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const strutPts = [
        new Vector3(sx * halfW * 0.95, 1.22, sz * halfD * 0.85),
        new Vector3(sx * halfW * 0.72, 0.62, sz * halfD * 0.68),
        new Vector3(sx * halfW * 0.60, 0.0, sz * halfD * 0.56),
        new Vector3(sx * halfW * 0.72, -0.62, sz * halfD * 0.68),
        new Vector3(sx * halfW * 0.95, -1.22, sz * halfD * 0.85)
      ];
      frameParts.push(makeTube(strutPts, 0.015, 24, false));
    }
  }

  // 3. Lower golden sand mound (conical mound resting on bottom bulb floor y=-1.16)
  const lowSandPts = [
    new Vector2(0.001, -1.16),
    new Vector2(0.56, -1.16),
    new Vector2(0.50, -1.06),
    new Vector2(0.32, -0.88),
    new Vector2(0.14, -0.71),
    new Vector2(0.001, -0.62)
  ];
  const lowSandGeo = new LatheGeometry(lowSandPts, 32);
  lowSandGeo.computeVertexNormals();

  // 4. Upper golden sand reservoir (hugging upper glass bulb y=+0.08..+0.68 with flat top meniscus)
  const highSandPts = [
    new Vector2(0.001, 0.08),
    new Vector2(hourglassRadiusAt(0.16) * 0.90, 0.16),
    new Vector2(hourglassRadiusAt(0.34) * 0.92, 0.34),
    new Vector2(hourglassRadiusAt(0.54) * 0.93, 0.54),
    new Vector2(hourglassRadiusAt(0.68) * 0.92, 0.68),
    new Vector2(0.24, 0.65),
    new Vector2(0.001, 0.62)
  ];
  const highSandGeo = new LatheGeometry(highSandPts, 32);
  highSandGeo.computeVertexNormals();

  // 5. Upward-draining central sand stream through pinch waist
  const streamGeo = new CylinderGeometry(0.042, 0.032, 1.32, 12, 1, true);

  return { glassGeo, frameParts, lowSandGeo, highSandGeo, streamGeo };
}

/** Precompute deterministic layout for the 12 hexagonal slabs & 18 floating pebbles. */
function buildHexSlabSpecs() {
  const rand = createRng('chrono-hex-slabs-v1');
  const specs = [];

  for (let i = 0; i < HEX_SLAB_COUNT; i++) {
    // Index 0 directly in front (+Z, angle = PI/2) matching the iconic front hex slab in f14-f29!
    const az = Math.PI * 0.5 + (i / HEX_SLAB_COUNT) * Math.PI * 2;
    const radius = 3.16 + (rand.random() - 0.5) * 0.14;
    const slabRadius = 0.86 + (rand.random() - 0.5) * 0.08;
    const height = 0.30 + rand.random() * 0.06;
    const liftY = 0.42 + rand.random() * 0.28;
    const tiltX = (rand.random() - 0.5) * 0.20;
    const tiltZ = (rand.random() - 0.5) * 0.20;
    const yaw = az + Math.PI / 6 + (rand.random() - 0.5) * 0.10;
    const delay = (i % 3) * 0.032 + rand.random() * 0.045;
    const bobPhase = rand.random() * Math.PI * 2;
    specs.push({ az, radius, slabRadius, height, liftY, tiltX, tiltZ, yaw, delay, bobPhase });
  }
  return specs;
}

function buildPebbleSpecs() {
  const rand = createRng('chrono-pebbles-v1');
  const specs = [];
  for (let i = 0; i < PEBBLE_COUNT; i++) {
    const az = (i / PEBBLE_COUNT) * Math.PI * 2 + (rand.random() - 0.5) * 0.28;
    const radius = 3.55 + rand.random() * 1.15;
    const liftY = 0.45 + rand.random() * 1.15;
    const sx = 0.07 + rand.random() * 0.11;
    const sy = 0.05 + rand.random() * 0.08;
    const sz = 0.06 + rand.random() * 0.10;
    const rot = new Euler(rand.random() * 6.28, rand.random() * 6.28, rand.random() * 6.28);
    const delay = rand.random() * 0.14;
    specs.push({ az, radius, liftY, sx, sy, sz, rot, delay });
  }
  return specs;
}

/**
 * 04 — Chrono Fracture.
 *
 * 1. 3 counter-rotating golden Roman-numeral clock dials with gear teeth & hands
 * 2. Dials tilting into 2 horizontal stacked golden gear rings around a vertical center gear-clock
 * 3. Expanding gold floor pulse ring + golden rune circle glow
 * 4. Freeze star burst + restrained peripheral radial time-stop streak + brief weak desaturation + distortion ripple
 * 5. 12 fractured dark veined-marble hexagonal floor tiles lifting with gold glowing edges + frozen gold dust & pebbles
 * 6. Levitating cyan-holographic centre dummy with 3 translucent cyan afterimages
 * 7. Rewind flash peak (gold horizontal anamorphic streak + starburst + sparks) + hex tiles slamming down + rim dust puffs
 * 8. Golden hourglass sigil with sand draining UP + spiralling gold sand vortex + cyan dummy dissolving at base
 */
export class ChronoAbility extends ShotAbility {
  constructor(context) {
    super('chrono', context, TOTAL_DURATION);
  }

  createShaders() {
    this.root = new Group();
    this.root.name = 'ChronoRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- Procedural Canvas Textures ---- */
    this.dialTex0 = createClockDialTexture(0);
    this.dialTex1 = createClockDialTexture(1);
    this.dialTex2 = createClockDialTexture(2);
    this.handTex = createClockHandTexture();
    this.gearRingTex = createGearRingTexture();
    this.marbleTex = createHexMarbleTexture();

    /* ---- 1 & 2. Clock Dials + Horizontal Stacked Gear Rings ---- */
    this.dialPlaneGeo = new PlaneGeometry(2.0, 2.0);
    this.handPlaneGeo = new PlaneGeometry(1.55, 1.55);
    this.gearRimGeo = new CylinderGeometry(0.955, 0.955, 0.056, 96, 1, true);

    // 3 clock dials: [0] left -> tilts into UPPER horizontal gear ring,
    //                [1] right -> tilts into LOWER horizontal gear ring,
    //                [2] lower-centre -> rises to become central vertical glowing clock gear
    this.dials = [
      { tex: this.dialTex0, phase: 0.4, hasHands: true },
      { tex: this.dialTex1, phase: 2.1, hasHands: true },
      { tex: this.dialTex2, phase: 4.3, hasHands: true }
    ].map((def, idx) => {
      const grp = new Group();
      grp.layers.set(LAYER.VFX);

      const faceMat = createClockDialMaterial(def.tex, def.phase);
      const faceMesh = new Mesh(this.dialPlaneGeo, faceMat);
      faceMesh.layers.set(LAYER.VFX);
      faceMesh.renderOrder = 14 + idx;
      faceMesh.frustumCulled = false;
      grp.add(faceMesh);

      const hourMat = createClockDialMaterial(this.handTex, def.phase + 0.8);
      const hourMesh = new Mesh(this.handPlaneGeo, hourMat);
      hourMesh.position.z = 0.015;
      hourMesh.scale.setScalar(0.74);
      hourMesh.layers.set(LAYER.VFX);
      hourMesh.renderOrder = 17;
      hourMesh.frustumCulled = false;

      const minMat = createClockDialMaterial(this.handTex, def.phase + 1.6);
      const minMesh = new Mesh(this.handPlaneGeo, minMat);
      minMesh.position.z = 0.025;
      minMesh.scale.setScalar(1.0);
      minMesh.layers.set(LAYER.VFX);
      minMesh.renderOrder = 17;
      minMesh.frustumCulled = false;

      grp.add(hourMesh, minMesh);
      this.root.add(grp);
      return { grp, faceMesh, faceMat, hourMesh, hourMat, minMesh, minMat };
    });

    // Dedicated horizontal stacked gear rings (smoothly cross-faded in as left/right dials tilt flat!)
    // Each has a flat horizontal open-center toothed face + extruded 3D gear-tooth rim wall!
    this.gearRingPlaneGeo = new PlaneGeometry(2.0, 2.0).rotateX(-Math.PI / 2);
    this.gearRings = [0, 1].map((idx) => {
      const grp = new Group();
      grp.layers.set(LAYER.VFX);

      const faceMat = createClockDialMaterial(this.gearRingTex, idx * 2.5 + 0.7);
      const faceMesh = new Mesh(this.gearRingPlaneGeo, faceMat);
      faceMesh.layers.set(LAYER.VFX);
      faceMesh.renderOrder = 15;
      faceMesh.frustumCulled = false;

      const rimMat = createGearRimMaterial(idx === 0 ? 88 : 80);
      const rimMesh = new Mesh(this.gearRimGeo, rimMat);
      rimMesh.layers.set(LAYER.VFX);
      rimMesh.renderOrder = 15;
      rimMesh.frustumCulled = false;

      grp.add(faceMesh, rimMesh);
      this.root.add(grp);
      return { grp, faceMesh, faceMat, rimMesh, rimMat };
    });

    /* ---- 3. Floor Gold Ring Pulse + Under-Tile Golden Cracks ---- */
    this.floorPulseGeo = new PlaneGeometry(11.4, 11.4).rotateX(-Math.PI / 2);
    this.floorPulseMat = createFloorRingPulseMaterial();
    this.floorPulseMesh = new Mesh(this.floorPulseGeo, this.floorPulseMat);
    this.floorPulseMesh.position.y = 0.032;
    this.floorPulseMesh.layers.set(LAYER.VFX);
    this.floorPulseMesh.renderOrder = 6;
    this.floorPulseMesh.frustumCulled = false;
    this.root.add(this.floorPulseMesh);

    /* ---- 4. Freeze Burst + Screen-Space Time-Stop Streaks & Weak Desat + Distortion ---- */
    this.freezeBurstGeo = new PlaneGeometry(1, 1);
    this.freezeBurstMat = createFreezeBurstMaterial();
    this.freezeBurstMesh = new Mesh(this.freezeBurstGeo, this.freezeBurstMat);
    this.freezeBurstMesh.layers.set(LAYER.VFX);
    this.freezeBurstMesh.renderOrder = 18;
    this.freezeBurstMesh.frustumCulled = false;
    this.root.add(this.freezeBurstMesh);

    this.screenQuadGeo = new PlaneGeometry(1, 1);
    this.desatVeilMat = createFreezeDesatVeilMaterial();
    this.desatVeilMesh = new Mesh(this.screenQuadGeo, this.desatVeilMat);
    this.desatVeilMesh.layers.set(LAYER.VFX);
    this.desatVeilMesh.renderOrder = 48;
    this.desatVeilMesh.frustumCulled = false;
    this.root.add(this.desatVeilMesh);

    this.streakWaveMat = createFreezeStreakWaveMaterial();
    this.streakWaveMesh = new Mesh(this.screenQuadGeo, this.streakWaveMat);
    this.streakWaveMesh.layers.set(LAYER.VFX);
    this.streakWaveMesh.renderOrder = 49;
    this.streakWaveMesh.frustumCulled = false;
    this.root.add(this.streakWaveMesh);

    this.distortGeo = new PlaneGeometry(1, 1);
    this.distortMat = createTimeDistortionMaterial();
    this.distortMesh = new Mesh(this.distortGeo, this.distortMat);
    this.distortMesh.layers.set(LAYER.DISTORTION);
    this.distortMesh.frustumCulled = false;
    this.root.add(this.distortMesh);

    /* ---- 5. Fractured Hexagonal Floor Slabs & Suspended Stone Pebbles ---- */
    this._slabSpecs = buildHexSlabSpecs();
    this.hexSlabGeo = buildHexSlabGeometry();
    this.hexSlabMat = createHexSlabMaterial(this.marbleTex);
    this.hexSlabMesh = new InstancedMesh(this.hexSlabGeo, this.hexSlabMat, HEX_SLAB_COUNT);
    this.hexSlabMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.hexSlabMesh.layers.set(LAYER.VFX);
    this.hexSlabMesh.renderOrder = 7;
    this.hexSlabMesh.frustumCulled = false;
    this.root.add(this.hexSlabMesh);

    this._pebbleSpecs = buildPebbleSpecs();
    this.pebbleGeo = new OctahedronGeometry(1.0, 0);
    this.pebbleMat = new MeshStandardMaterial({
      color: 0x161b24,
      roughness: 0.72,
      metalness: 0.15,
      emissive: new Color('#3a2a12'),
      emissiveIntensity: 0.35
    });
    this.pebbleMesh = new InstancedMesh(this.pebbleGeo, this.pebbleMat, PEBBLE_COUNT);
    this.pebbleMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.pebbleMesh.layers.set(LAYER.VFX);
    this.pebbleMesh.renderOrder = 8;
    this.pebbleMesh.frustumCulled = false;
    this.root.add(this.pebbleMesh);

    /* ---- 6. Levitating Cyan-Holographic Dummy + 3 Cyan Afterimages + Drain Column ---- */
    this.torsoHeadGeo = buildMannequinTorsoHeadGeo();
    this.armGeo = buildLimbGeo(0.082, 0.064, 0.044, 0.72);
    this.legGeo = buildLimbGeo(0.112, 0.082, 0.052, 0.78);

    this.holoCoreMat = createHoloDummyCoreMaterial();
    this.holoLimbMat = createHoloAfterimageMaterial(1.15);
    this.afterimageMats = [
      createHoloAfterimageMaterial(1.30),
      createHoloAfterimageMaterial(1.42),
      createHoloAfterimageMaterial(1.55)
    ];

    const buildLimbSet = (mat, order) => {
      const g = new Group();
      g.layers.set(LAYER.VFX);

      const lArm = new Mesh(this.armGeo, mat);
      lArm.position.set(-0.27, 1.24, 0.0);
      lArm.rotation.z = -0.46;
      lArm.layers.set(LAYER.VFX);
      lArm.renderOrder = order;

      const rArm = new Mesh(this.armGeo, mat);
      rArm.position.set(0.27, 1.24, 0.0);
      rArm.rotation.z = 0.46;
      rArm.layers.set(LAYER.VFX);
      rArm.renderOrder = order;

      const lLeg = new Mesh(this.legGeo, mat);
      lLeg.position.set(-0.115, 0.62, 0.0);
      lLeg.rotation.z = -0.09;
      lLeg.layers.set(LAYER.VFX);
      lLeg.renderOrder = order;

      const rLeg = new Mesh(this.legGeo, mat);
      rLeg.position.set(0.115, 0.62, 0.0);
      rLeg.rotation.z = 0.09;
      rLeg.layers.set(LAYER.VFX);
      rLeg.renderOrder = order;

      g.add(lArm, rArm, lLeg, rLeg);
      return { g, lArm, rArm, lLeg, rLeg };
    };

    // Hero levitating dummy group
    this.heroDummyGroup = new Group();
    this.heroDummyGroup.layers.set(LAYER.VFX);
    this.heroTorsoMesh = new Mesh(this.torsoHeadGeo, this.holoCoreMat);
    this.heroTorsoMesh.layers.set(LAYER.VFX);
    this.heroTorsoMesh.renderOrder = 10;
    this.heroTorsoMesh.frustumCulled = false;
    this.heroLimbs = buildLimbSet(this.holoLimbMat, 11);
    this.heroDummyGroup.add(this.heroTorsoMesh, this.heroLimbs.g);
    this.root.add(this.heroDummyGroup);

    // 3 offset translucent cyan holographic afterimage clones
    this.afterimageGroups = this.afterimageMats.map((mat, i) => {
      const grp = new Group();
      grp.layers.set(LAYER.VFX);
      const torso = new Mesh(this.torsoHeadGeo, mat);
      torso.layers.set(LAYER.VFX);
      torso.renderOrder = 11;
      torso.frustumCulled = false;
      const limbs = buildLimbSet(mat, 11);
      grp.add(torso, limbs.g);
      this.root.add(grp);
      return { grp, torso, limbs, idx: i };
    });

    // Vertical wispy cyan vapor column draining up into the hourglass base (f25-f29)
    this.drainColGeo = new CylinderGeometry(0.28, 0.42, 1.45, 24, 1, true);
    this.drainColGeo.translate(0, 0.725, 0);
    this.drainColMat = createCyanDrainBeamMaterial();
    this.drainColMesh = new Mesh(this.drainColGeo, this.drainColMat);
    this.drainColMesh.layers.set(LAYER.VFX);
    this.drainColMesh.renderOrder = 12;
    this.drainColMesh.frustumCulled = false;
    this.root.add(this.drainColMesh);

    /* ---- 7. Rewind Flash Peak — Horizontal Gold Anamorphic Flare & Starburst ---- */
    this.rewindFlareGeo = new PlaneGeometry(1, 1);
    this.rewindFlareMat = createRewindFlareMaterial();
    this.rewindFlareMesh = new Mesh(this.rewindFlareGeo, this.rewindFlareMat);
    this.rewindFlareMesh.layers.set(LAYER.VFX);
    this.rewindFlareMesh.renderOrder = 22;
    this.rewindFlareMesh.frustumCulled = false;
    this.root.add(this.rewindFlareMesh);

    /* ---- 8. Golden Hourglass Sigil (Frame + Glass + Upward-Draining Sand) ---- */
    this.hgGeos = buildHourglassGeometries();
    this.hgFrameMat = createHourglassFrameMaterial();
    this.hgGlassMat = createHourglassGlassMaterial();
    this.hgSandConeMat = createHourglassSandMaterial(false);
    this.hgSandStreamMat = createHourglassSandMaterial(true);

    this.hourglassGroup = new Group();
    this.hourglassGroup.layers.set(LAYER.VFX);

    this.hgGlassMesh = new Mesh(this.hgGeos.glassGeo, this.hgGlassMat);
    this.hgGlassMesh.layers.set(LAYER.VFX);
    this.hgGlassMesh.renderOrder = 16;
    this.hgGlassMesh.frustumCulled = false;
    this.hourglassGroup.add(this.hgGlassMesh);

    this.hgFrameMeshes = this.hgGeos.frameParts.map((geo) => {
      const m = new Mesh(geo, this.hgFrameMat);
      m.layers.set(LAYER.VFX);
      m.renderOrder = 17;
      m.frustumCulled = false;
      this.hourglassGroup.add(m);
      return m;
    });

    this.hgLowSandMesh = new Mesh(this.hgGeos.lowSandGeo, this.hgSandConeMat);
    this.hgLowSandMesh.layers.set(LAYER.VFX);
    this.hgLowSandMesh.renderOrder = 15;
    this.hgLowSandMesh.frustumCulled = false;

    this.hgHighSandMesh = new Mesh(this.hgGeos.highSandGeo, this.hgSandConeMat);
    this.hgHighSandMesh.layers.set(LAYER.VFX);
    this.hgHighSandMesh.renderOrder = 15;
    this.hgHighSandMesh.frustumCulled = false;

    this.hgStreamMesh = new Mesh(this.hgGeos.streamGeo, this.hgSandStreamMat);
    this.hgStreamMesh.layers.set(LAYER.VFX);
    this.hgStreamMesh.renderOrder = 16;
    this.hgStreamMesh.frustumCulled = false;

    this.hourglassGroup.add(this.hgLowSandMesh, this.hgHighSandMesh, this.hgStreamMesh);
    this.root.add(this.hourglassGroup);

    /* ---- 9. GPU-Analytic Particle Clouds ---- */
    this._frozenDust = buildBillboardCloudGeo(FROZEN_DUST_COUNT);
    this.frozenDustMat = createFrozenDustMaterial();
    this.frozenDustMesh = new Mesh(this._frozenDust.geo, this.frozenDustMat);
    this.frozenDustMesh.layers.set(LAYER.VFX);
    this.frozenDustMesh.renderOrder = 13;
    this.frozenDustMesh.frustumCulled = false;
    this.root.add(this.frozenDustMesh);

    this._burstSparks = buildBillboardCloudGeo(BURST_SPARK_COUNT);
    this.burstSparkMat = createBurstSparkMaterial();
    this.burstSparkMesh = new Mesh(this._burstSparks.geo, this.burstSparkMat);
    this.burstSparkMesh.layers.set(LAYER.VFX);
    this.burstSparkMesh.renderOrder = 21;
    this.burstSparkMesh.frustumCulled = false;
    this.root.add(this.burstSparkMesh);

    this._spiralSand = buildSpiralSandGeo(SPIRAL_SAND_COUNT);
    this.spiralSandMat = createSpiralSandMaterial();
    this.spiralSandMesh = new Mesh(this._spiralSand.geo, this.spiralSandMat);
    this.spiralSandMesh.layers.set(LAYER.VFX);
    this.spiralSandMesh.renderOrder = 18;
    this.spiralSandMesh.frustumCulled = false;
    this.root.add(this.spiralSandMesh);

    this._rimPuffs = buildBillboardCloudGeo(RIM_PUFF_COUNT);
    this.rimPuffMat = createRimDustPuffMaterial();
    this.rimPuffMesh = new Mesh(this._rimPuffs.geo, this.rimPuffMat);
    this.rimPuffMesh.layers.set(LAYER.VFX);
    this.rimPuffMesh.renderOrder = 9;
    this.rimPuffMesh.frustumCulled = false;
    this.root.add(this.rimPuffMesh);

    /* ---- 10. Ring-Dummy Reactions: 2 Cyan Afterimages Each + Gold Base Puffs + Feet Sand ---- */
    this.ringAfterimageMats = [
      createHoloAfterimageMaterial(1.36),
      createHoloAfterimageMaterial(1.52)
    ];
    const dummyNames = this.ctx.dummies?.names ?? ['back', 'left', 'right'];
    this.ringAfterimages = dummyNames.map((name) => {
      const copies = this.ringAfterimageMats.map((mat, k) => {
        const root = new Group();
        root.layers.set(LAYER.VFX);
        const pivot = new Group();
        pivot.position.set(0, 0.095, 0);
        pivot.layers.set(LAYER.VFX);
        const rig = new Group();
        rig.position.set(0, -0.095, 0);
        rig.layers.set(LAYER.VFX);
        const mesh = new Mesh(this.torsoHeadGeo, mat);
        mesh.layers.set(LAYER.VFX);
        mesh.renderOrder = 11 + k;
        mesh.frustumCulled = false;
        rig.add(mesh);
        pivot.add(rig);
        root.add(pivot);
        this.root.add(root);
        return { root, pivot, rig, mesh, mat };
      });
      return { name, copies };
    });

    this._dummyBasePuffs = buildBillboardCloudGeo(DUMMY_BASE_PUFF_COUNT);
    this.dummyBasePuffMat = createRimDustPuffMaterial();
    this.dummyBasePuffMat.uniforms.uColorDust.value.set('#d4a448');
    this.dummyBasePuffMesh = new Mesh(this._dummyBasePuffs.geo, this.dummyBasePuffMat);
    this.dummyBasePuffMesh.layers.set(LAYER.VFX);
    this.dummyBasePuffMesh.renderOrder = 10;
    this.dummyBasePuffMesh.frustumCulled = false;
    this.root.add(this.dummyBasePuffMesh);

    this._dummySandGeo = buildSpiralSandGeo(DUMMY_SAND_COUNT);
    this.dummySandMat = createSpiralSandMaterial();
    this.dummySandMat.uniforms.uBaseY.value = 0.05;
    this.dummySandMat.uniforms.uHeight.value = 1.25;
    this.dummySandMeshes = dummyNames.map((name) => {
      const m = new Mesh(this._dummySandGeo.geo, this.dummySandMat);
      m.layers.set(LAYER.VFX);
      m.renderOrder = 16;
      m.frustumCulled = false;
      this.root.add(m);
      return { name, mesh: m };
    });

    this._dummyTiming = {};
    this._resetVisualState();
  }

  get instanceCount() {
    let n = 0;
    if (this.hexSlabMesh?.visible) n += HEX_SLAB_COUNT;
    if (this.pebbleMesh?.visible) n += PEBBLE_COUNT;
    if (this.frozenDustMesh?.visible) n += FROZEN_DUST_COUNT;
    if (this.burstSparkMesh?.visible) n += BURST_SPARK_COUNT;
    if (this.spiralSandMesh?.visible) n += SPIRAL_SAND_COUNT;
    if (this.rimPuffMesh?.visible) n += RIM_PUFF_COUNT;
    if (this.dummyBasePuffMesh?.visible) n += DUMMY_BASE_PUFF_COUNT;
    for (const ds of this.dummySandMeshes ?? []) {
      if (ds.mesh.visible) n += DUMMY_SAND_COUNT;
    }
    return n;
  }

  _resetVisualState() {
    for (const d of this.dials) d.grp.visible = false;
    for (const g of this.gearRings) g.grp.visible = false;
    this.floorPulseMesh.visible = false;
    this.freezeBurstMesh.visible = false;
    this.desatVeilMesh.visible = false;
    this.streakWaveMesh.visible = false;
    this.distortMesh.visible = false;
    this.hexSlabMesh.visible = false;
    this.pebbleMesh.visible = false;
    this.heroDummyGroup.visible = false;
    for (const a of this.afterimageGroups) a.grp.visible = false;
    this.drainColMesh.visible = false;
    this.rewindFlareMesh.visible = false;
    this.hourglassGroup.visible = false;
    this.frozenDustMesh.visible = false;
    this.burstSparkMesh.visible = false;
    this.spiralSandMesh.visible = false;
    this.rimPuffMesh.visible = false;
    for (const ra of this.ringAfterimages ?? []) {
      for (const c of ra.copies) c.root.visible = false;
    }
    if (this.dummyBasePuffMesh) this.dummyBasePuffMesh.visible = false;
    for (const ds of this.dummySandMeshes ?? []) ds.mesh.visible = false;

    for (let i = 0; i < HEX_SLAB_COUNT; i++) this.hexSlabMesh.setMatrixAt(i, _zeroMat);
    this.hexSlabMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < PEBBLE_COUNT; i++) this.pebbleMesh.setMatrixAt(i, _zeroMat);
    this.pebbleMesh.instanceMatrix.needsUpdate = true;
  }

  _initParticleData() {
    /* 1. Frozen golden dust specks suspended around the lifted hex tiles */
    {
      const { geo, start, vel, params } = this._frozenDust;
      for (let i = 0; i < FROZEN_DUST_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = rng.random() * Math.PI * 2;
        const r = 2.45 + Math.pow(rng.random(), 0.72) * 2.55;
        start[i3 + 0] = Math.cos(az) * r;
        start[i3 + 1] = 0.28 + Math.pow(rng.random(), 1.1) * 1.95;
        start[i3 + 2] = Math.sin(az) * r;

        vel[i3 + 0] = 0;
        vel[i3 + 1] = 0;
        vel[i3 + 2] = 0;

        params[i4 + 0] = rng.random() * Math.PI * 2;
        params[i4 + 1] = 0.6 + rng.random() * 1.4;
        params[i4 + 2] = 0.045 + Math.pow(rng.random(), 1.6) * 0.095;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* 2. Radial golden rewind burst sparks bursting out of (0, 3.30, 0) */
    {
      const { geo, start, vel, params } = this._burstSparks;
      for (let i = 0; i < BURST_SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        // Spherical radial directions biased slightly in XY view plane for dramatic starburst silhouette
        const theta = rng.random() * Math.PI * 2;
        const zBias = (rng.random() - 0.5) * 0.85;
        const xyLen = Math.sqrt(Math.max(0.05, 1.0 - zBias * zBias));
        const dx = Math.cos(theta) * xyLen;
        const dy = Math.sin(theta) * xyLen;
        const dz = zBias * 0.65;

        const r0 = 0.12 + rng.random() * 0.35;
        const spd = 2.4 + Math.pow(rng.random(), 0.8) * 5.2;

        start[i3 + 0] = dx * r0;
        start[i3 + 1] = 3.32 + dy * r0;
        start[i3 + 2] = dz * r0;

        vel[i3 + 0] = dx * spd;
        vel[i3 + 1] = dy * spd;
        vel[i3 + 2] = dz * spd;

        params[i4 + 0] = rng.random() * 0.14;
        params[i4 + 1] = 0.85 + rng.random() * 0.78;
        params[i4 + 2] = 0.042 + rng.random() * 0.046;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* 3. Spiralling upward golden sand particles wrapping around the hourglass */
    {
      const { geo, orbital, extra } = this._spiralSand;
      for (let i = 0; i < SPIRAL_SAND_COUNT; i++) {
        const i4 = i * 4;
        const inRibbon = i < Math.floor(SPIRAL_SAND_COUNT * 0.76);
        const ribbonArm = (i % 2) * Math.PI;
        orbital[i4 + 0] = inRibbon
          ? ribbonArm + (rng.random() - 0.5) * 1.30
          : rng.random() * Math.PI * 2;
        orbital[i4 + 1] = inRibbon
          ? 0.76 + rng.random() * 0.52
          : 0.45 + rng.random() * 1.25;
        orbital[i4 + 2] = rng.random();
        orbital[i4 + 3] = 0.24 + rng.random() * 0.28;

        extra[i4 + 0] = inRibbon
          ? 0.036 + rng.random() * 0.046
          : 0.026 + rng.random() * 0.044;
        extra[i4 + 1] = inRibbon ? 7.4 + rng.random() * 2.2 : 4.5 + rng.random() * 3.0;
        extra[i4 + 2] = (rng.random() - 0.5) * 0.20;
        extra[i4 + 3] = rng.random();
      }
      geo.attributes.aOrbital.needsUpdate = true;
      geo.attributes.aExtra.needsUpdate = true;
    }

    /* 4. Rim dust puffs billowing outward on tile slam (f23-f26, clears cleanly by f28) */
    {
      const { geo, start, vel, params } = this._rimPuffs;
      for (let i = 0; i < RIM_PUFF_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = (i / RIM_PUFF_COUNT) * Math.PI * 2 + (rng.random() - 0.5) * 0.25;
        const r0 = 3.85 + rng.random() * 0.90;
        const outSpd = 0.85 + rng.random() * 1.15;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.28 + rng.random() * 0.34;
        start[i3 + 2] = Math.sin(az) * r0;

        vel[i3 + 0] = Math.cos(az) * outSpd;
        vel[i3 + 1] = 0.16 + rng.random() * 0.24;
        vel[i3 + 2] = Math.sin(az) * outSpd;

        params[i4 + 0] = rng.random() * 0.12;
        params[i4 + 1] = 0.62 + rng.random() * 0.36;
        params[i4 + 2] = 1.05 + rng.random() * 0.85;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* 5. Gold dust puffs around the 3 ring dummy bases on rewind slam + feet sand shimmer */
    const dummyRand = createRng('chrono-dummy-fx-v1');
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? ['back', 'left', 'right'];
    {
      const { geo, start, vel, params } = this._dummyBasePuffs;
      const perDummy = Math.floor(DUMMY_BASE_PUFF_COUNT / Math.max(1, names.length));
      for (let i = 0; i < DUMMY_BASE_PUFF_COUNT; i++) {
        const dIdx = Math.min(names.length - 1, Math.floor(i / perDummy));
        const localIdx = i % perDummy;
        const dRoot = dummies?.get(names[dIdx]);
        const bx = dRoot ? dRoot.position.x - this.centre.x : 0;
        const bz = dRoot ? dRoot.position.z - this.centre.z : -DUMMY_RING_RADIUS;
        const az = (localIdx / perDummy) * Math.PI * 2 + (dummyRand.random() - 0.5) * 0.45;
        const r0 = 0.25 + dummyRand.random() * 0.42;
        const spd = 0.65 + dummyRand.random() * 0.95;
        const i3 = i * 3;
        const i4 = i * 4;

        start[i3 + 0] = bx + Math.cos(az) * r0;
        start[i3 + 1] = 0.14 + dummyRand.random() * 0.28;
        start[i3 + 2] = bz + Math.sin(az) * r0;

        vel[i3 + 0] = Math.cos(az) * spd;
        vel[i3 + 1] = 0.24 + dummyRand.random() * 0.34;
        vel[i3 + 2] = Math.sin(az) * spd;

        params[i4 + 0] = dIdx * 0.012 + dummyRand.random() * 0.05;
        params[i4 + 1] = 0.44 + dummyRand.random() * 0.24;
        params[i4 + 2] = 0.82 + dummyRand.random() * 0.52;
        params[i4 + 3] = dummyRand.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    {
      const { geo, orbital, extra } = this._dummySandGeo;
      for (let i = 0; i < DUMMY_SAND_COUNT; i++) {
        const i4 = i * 4;
        orbital[i4 + 0] = (i / DUMMY_SAND_COUNT) * Math.PI * 2 + (dummyRand.random() - 0.5) * 0.4;
        orbital[i4 + 1] = 0.34 + dummyRand.random() * 0.56;
        orbital[i4 + 2] = dummyRand.random();
        orbital[i4 + 3] = 0.24 + dummyRand.random() * 0.26;

        extra[i4 + 0] = 0.044 + dummyRand.random() * 0.048;
        extra[i4 + 1] = 3.8 + dummyRand.random() * 2.4;
        extra[i4 + 2] = (dummyRand.random() - 0.5) * 0.12;
        extra[i4 + 3] = dummyRand.random();
      }
      geo.attributes.aOrbital.needsUpdate = true;
      geo.attributes.aExtra.needsUpdate = true;
    }
  }

  /**
   * Solve exact shot timestamps when Chrono's expanding floor ring pulse and
   * time-stop wave physically reach each r=4.95 dummy.
   */
  _computeDummyTimings() {
    // 1. Gold floor pulse: pulseRadius(u) = lerp(FLOOR_PULSE_R0, FLOOR_PULSE_R1, outQuad(u))
    //    Reaches dummy base rim (r=4.26 m) with leading outer ring (+0.22 m).
    const pulseFrac = clamp(
      (DUMMY_BASE_EDGE_RADIUS - FLOOR_PULSE_R0) / Math.max(0.1, FLOOR_PULSE_R1 - FLOOR_PULSE_R0),
      0.01,
      0.99
    );
    const pulseU = 1.0 - Math.sqrt(1.0 - pulseFrac);
    const tPulseBase = T_FLOOR_PULSE + pulseU * FLOOR_PULSE_DUR;

    // 2. Time-stop wave outer edge: lerp(TIME_WAVE_R0, TIME_WAVE_R1, outQuad(wu)) reaches r=4.95 m
    const waveFrac = clamp(
      (DUMMY_RING_RADIUS - TIME_WAVE_R0) / Math.max(0.1, TIME_WAVE_R1 - TIME_WAVE_R0),
      0.01,
      0.99
    );
    const waveU = 1.0 - Math.sqrt(1.0 - waveFrac);
    const tWaveBase = TIME_WAVE_START + waveU * TIME_WAVE_DUR;

    return { tPulseBase, tWaveBase };
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);
    this.hexSlabMat.uniforms.uCenter.value.copy(this.centre);

    this._freezeTriggered = false;
    this._rewindTriggered = false;

    this._initParticleData();
    this._resetVisualState();
    this._updateRetint();

    // Schedule deterministic dummy hits timed to Chrono's exact floor pulse, time-stop wave & rewind snap
    const { tPulseBase, tWaveBase } = this._computeDummyTimings();
    this._dummyTiming = {};
    const dummies = this.ctx.dummies;
    if (dummies?.hit) {
      const staggers = { back: 0.0, left: 0.014, right: 0.024 };
      const freezeTwists = { back: 0.18, left: -0.20, right: 0.20 };
      const hitGold1Hex = '#' + _hitGold1.getHexString();
      const hitCyanHex = '#' + _hitCyan.getHexString();
      const hitGold2Hex = '#' + _hitGold2.getHexString();

      for (const name of dummies.names) {
        const stag = staggers[name] ?? 0;
        const root = dummies.get(name);
        const dx = (root ? root.position.x : 0) - this.centre.x;
        const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
        const len = Math.hypot(dx, dz) || 1;
        const rx = dx / len;
        const rz = dz / len;

        const tPulse = tPulseBase + stag;
        const tWave = tWaveBase + stag;
        // Hit ~0.135 s before wave passes so dummy reaches peak outward lean (~18 deg) right as time stops!
        const tPreHit = tWave - 0.135;
        const tSnap = T_REWIND_SNAP + stag * 0.6;
        const tw = freezeTwists[name] ?? 0.18;

        this._dummyTiming[name] = {
          tPulse,
          tPreHit,
          tFreeze: tWave,
          tSnap,
          rx,
          rz,
          rotY: root ? root.rotation.y : 0
        };

        // 1. Gold floor ring pulse passes -> small gold flinch
        dummies.hit(name, {
          strength: 0.36,
          time: tPulse,
          stiffness: 145,
          damping: 0.44,
          twist: tw * 0.4,
          flashColor: hitGold1Hex,
          flashIntensity: 0.58
        });

        // 2. Pre-freeze wave impact -> medium hit frozen mid-wobble when time-stop wave passes
        dummies.hit(name, {
          strength: 0.86,
          time: tPreHit,
          stiffness: 88,
          damping: 0.24,
          twist: tw,
          flashColor: hitCyanHex,
          flashIntensity: 0.72
        });

        // 3. Rewind flash peak -> unfreeze & snap past upright in REVERSE (inward overshoot + gold flash)
        _dummyRevDir.set(-rx, 0, -rz);
        dummies.hit(name, {
          strength: 0.82,
          dir: _dummyRevDir,
          time: tSnap,
          stiffness: 112,
          damping: 0.26,
          twist: -tw,
          flashColor: hitGold2Hex,
          flashIntensity: 0.85
        });
      }
    }

    this.light = this.ctx.lights.acquire();
    this.cyanLight = this.ctx.lights.acquire();

    this._sync(0, 0);
  }

  onUpdate(t, dt) {
    this._sync(t, dt);
  }

  onDestroy() {
    this._resetVisualState();
    this.ctx.lights.release(this.cyanLight);
    this.cyanLight = null;
    this.ctx.runes?.reset?.();
    this.ctx.dummies?.resetAll?.();
  }

  _updateRetint() {
    const cfg = this.config;
    const def = DEFAULT_SETTINGS.chrono;
    retintParams(_kGold, def.colorGold, cfg.colorGold);
    retintParams(_kGoldBright, def.colorGoldBright, cfg.colorGoldBright);
    retintParams(_kCyan, def.colorCyan, cfg.colorCyan);
    retintParams(_kCyanHot, def.colorCyanHot, cfg.colorCyanHot);

    retintColor(_flashCol, _defFlashCol, _kGoldBright);
    retintColor(_dummyDefaultRim, _defDummyDefaultRim, _kCyan);
    retintColor(_freezeBurstCore, _defFreezeBurstCore, _kCyanHot);
    retintColor(_streakCore, _defStreakCore, _kCyanHot);
    retintColor(_streakTint, _defStreakTint, _kCyan);
    retintColor(_desatSlate, _defDesatSlate, _kCyan);
    retintColor(_pebbleEmissive, _defPebbleEmissive, _kGold);
    retintColor(_dummyBasePuffCol, _defDummyBasePuffCol, _kGold);
    retintColor(_dummyHoloCol, _defDummyHoloCol, _kCyan);
    retintColor(_dummyDrainCol, _defDummyDrainCol, _kGold);
    retintColor(_hitGold1, _defHitGold1, _kGoldBright);
    retintColor(_hitCyan, _defHitCyan, _kCyanHot);
    retintColor(_hitGold2, _defHitGold2, _kGoldBright);
  }

  _sync(t, dt) {
    this._updateRetint();
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const lingerFade = 1.0 - smoothstep(T_FADE_START, this.duration, t);

    const colGold = getColor(cfg.colorGold);
    const colGoldBright = getColor(cfg.colorGoldBright);
    const colCyan = getColor(cfg.colorCyan);
    const colCyanHot = getColor(cfg.colorCyanHot);

    // One-shot impact impulses (strictly capped ScreenFlash <= 0.02!)
    if (t >= T_FREEZE_BURST + 0.04 && !this._freezeTriggered) {
      this._freezeTriggered = true;
      this.ctx.shake.add(0.08 * settings.global.explosionIntensity, 5.5, 22);
    }
    if (t >= T_REWIND_PEAK - 0.03 && !this._rewindTriggered) {
      this._rewindTriggered = true;
      this.ctx.shake.add(0.16 * settings.global.explosionIntensity, 4.8, 25);
      // Strict constraint: minimal ScreenFlash (<= 0.02)!
      this.ctx.flash?.trigger?.(_flashCol, 0.014, 0.0002);
    }

    // Rune circle golden glow synced to floor pulse -> hex lift -> rewind -> quiet resting gold in f26-f29
    if (this.ctx.runes) {
      const runeIn = smoothstep(T_FLOOR_PULSE, 1.38, t);
      const runeMid = 1.0 - 0.55 * smoothstep(2.35, 3.25, t);
      const runeFlash = 0.42 * Math.exp(-Math.pow((t - T_REWIND_PEAK) / 0.20, 2)) * cfg.flareIntensity;
      const runeOut = 1.0 - smoothstep(3.62, 4.10, t);
      const runeGlow = (runeIn * runeMid * 0.85 + runeFlash) * runeOut * lingerFade;
      if (runeGlow > 0.01) {
        this.ctx.runes.setGlow(colGold, runeGlow);
        this.ctx.runes.setTint(colGoldBright, saturate(runeGlow * 0.28));
      } else {
        this.ctx.runes.reset();
      }
    }

    /* ====================================================================== */
    /* 1. Three Counter-Rotating Golden Clock Dials (f02–f23)                 */
    /*    Left & Right tilt flat into Horizontal Gear Rings at f12–f14;       */
    /*    Centre dial stays vertical between the rings until Rewind Flash!    */
    /* ====================================================================== */
    const dialScale = cfg.dialScale;
    const tiltU = Easing.inOutCubic(saturate((t - T_TILT_START) / (T_TILT_END - T_TILT_START)));
    const rewindSnap = smoothstep(T_REWIND_START, T_REWIND_PEAK + 0.05, t);
    const dialFadeIn = smoothstep(T_DIALS_IN, 0.52, t);
    const dialCharge = smoothstep(0.55, 1.85, t);

    // Dials 0 (left) and 1 (right) cross-fade smoothly into the 3D horizontal gear rings at tiltU > 0.65
    const sideDialOpacity = dialFadeIn * (1.0 - smoothstep(0.62, 0.96, tiltU)) * (1.0 - rewindSnap);
    // Dial 2 (center vertical mechanical clock) is clearly visible in f03, brightens cleanly through f22
    const centerDialOpacity =
      smoothstep(0.22, 0.50, t) *
      (0.66 + 0.34 * smoothstep(0.50, 1.55, t)) *
      (1.0 - smoothstep(T_REWIND_PEAK - 0.08, T_REWIND_PEAK + 0.06, t));

    // Left dial [0] -> slides from (-0.72, 2.98, 0.06) toward (0, 3.92, 0) & tilts flat
    {
      const d = this.dials[0];
      if (sideDialOpacity > 0.004) {
        d.grp.visible = true;
        const x = lerp(-0.72, 0.0, tiltU) * dialScale;
        const y = lerp(2.98, 3.92, tiltU);
        const z = lerp(0.06, 0.0, tiltU);
        const r = lerp(1.16, 1.92, tiltU) * dialScale;
        d.grp.position.set(x, y, z);
        d.grp.rotation.set(tiltU * Math.PI * 0.5, 0, 0);
        d.grp.scale.set(r, r, r);

        d.faceMesh.rotation.z = -t * 0.34;
        d.hourMesh.rotation.z = -0.98 - t * 0.42;
        d.minMesh.rotation.z = -1.20 - t * 1.25;

        const hot = dialCharge * 0.25;
        for (const m of [d.faceMat, d.hourMat, d.minMat]) {
          m.uniforms.uOpacity.value = sideDialOpacity * gOp;
          m.uniforms.uIntensity.value = cfg.dialIntensity * (0.90 + 0.22 * dialCharge);
          m.uniforms.uHotCore.value = hot;
          m.uniforms.uColorGold.value.copy(colGold);
          m.uniforms.uColorBright.value.copy(colGoldBright);
        }
      } else {
        d.grp.visible = false;
      }
    }

    // Right dial [1] -> slides from (+0.72, 2.94, -0.05) toward (0, 2.74, 0) & tilts flat
    {
      const d = this.dials[1];
      if (sideDialOpacity > 0.004) {
        d.grp.visible = true;
        const x = lerp(0.72, 0.0, tiltU) * dialScale;
        const y = lerp(2.94, 2.74, tiltU);
        const z = lerp(-0.05, 0.0, tiltU);
        const r = lerp(1.14, 1.88, tiltU) * dialScale;
        d.grp.position.set(x, y, z);
        d.grp.rotation.set(tiltU * Math.PI * 0.5, 0, 0);
        d.grp.scale.set(r, r, r);

        d.faceMesh.rotation.z = t * 0.38;
        d.hourMesh.rotation.z = 0.45 + t * 0.48;
        d.minMesh.rotation.z = 0.72 + t * 1.45;

        const hot = dialCharge * 0.25;
        for (const m of [d.faceMat, d.hourMat, d.minMat]) {
          m.uniforms.uOpacity.value = sideDialOpacity * gOp;
          m.uniforms.uIntensity.value = cfg.dialIntensity * (0.90 + 0.22 * dialCharge);
          m.uniforms.uHotCore.value = hot;
          m.uniforms.uColorGold.value.copy(colGold);
          m.uniforms.uColorBright.value.copy(colGoldBright);
        }
      } else {
        d.grp.visible = false;
      }
    }

    // Centre dial [2] -> starts nestled lower-centre right above dummy head (0, 2.42, 0.14),
    // rises cleanly to (0, 3.30, 0) between the two horizontal stacked gear rings during f14–f22!
    {
      const d = this.dials[2];
      if (centerDialOpacity > 0.004) {
        d.grp.visible = true;
        const snapShrink = 1.0 - 0.55 * smoothstep(T_REWIND_START, T_REWIND_PEAK, t);
        const y = lerp(2.42, 3.32, tiltU);
        const z = lerp(0.14, 0.0, tiltU);
        const r = lerp(0.84, 0.96, tiltU) * dialScale * snapShrink;
        d.grp.position.set(0, y, z);
        d.grp.rotation.set(0, 0, 0);
        d.grp.scale.set(r, r, r);

        d.faceMesh.rotation.z = -t * 0.62;
        d.hourMesh.rotation.z = 1.15 - t * 0.80;
        d.minMesh.rotation.z = -0.35 + t * 1.95;

        const hot = smoothstep(0.60, 2.10, t) * 0.42 + smoothstep(T_REWIND_START, T_REWIND_PEAK, t) * 0.45;
        for (const m of [d.faceMat, d.hourMat, d.minMat]) {
          m.uniforms.uOpacity.value = centerDialOpacity * gOp;
          m.uniforms.uIntensity.value = cfg.dialIntensity * (0.86 + 0.16 * tiltU);
          m.uniforms.uHotCore.value = hot;
          m.uniforms.uColorGold.value.copy(colGold);
          m.uniforms.uColorBright.value.copy(colGoldBright);
        }
      } else {
        d.grp.visible = false;
      }
    }

    /* ====================================================================== */
    /* 2. Horizontal Stacked Golden Gear Rings (f12–f29+)                     */
    /*    Continue orbiting & framing the golden hourglass in f25–f29!        */
    /* ====================================================================== */
    const ringIn = smoothstep(0.55, 0.95, tiltU);
    const hgTransition = Easing.inOutCubic(smoothstep(T_REWIND_PEAK, T_HOURGLASS_IN + 0.45, t));
    const ringOpacity = ringIn * lingerFade;

    if (ringOpacity > 0.004) {
      const rScale = cfg.gearRingScale;
      const rewindBoost = 0.50 * Math.exp(-Math.pow((t - T_REWIND_PEAK) / 0.18, 2)) * cfg.flareIntensity;

      // Upper horizontal gear ring: widens slightly around top of hourglass in f25-f29!
      {
        const g = this.gearRings[0];
        g.grp.visible = true;
        const rad = lerp(1.98, 2.34, hgTransition) * rScale;
        const y = lerp(3.92, 3.94, hgTransition);
        g.grp.position.set(0, y, 0);
        g.grp.rotation.set(0, -t * 0.52, 0);
        g.grp.scale.set(rad, 1.0, rad);

        g.faceMat.uniforms.uOpacity.value = ringOpacity * gOp;
        g.faceMat.uniforms.uIntensity.value = (1.12 + rewindBoost) * cfg.dialIntensity;
        g.faceMat.uniforms.uHotCore.value = 0.25 + rewindBoost * 0.5;
        g.faceMat.uniforms.uColorGold.value.copy(colGold);
        g.faceMat.uniforms.uColorBright.value.copy(colGoldBright);

        g.rimMat.uniforms.uOpacity.value = ringOpacity * gOp;
        g.rimMat.uniforms.uIntensity.value = (1.18 + rewindBoost) * cfg.dialIntensity;
        g.rimMat.uniforms.uSparkle.value = hgTransition * 0.65;
        g.rimMat.uniforms.uColorGold.value.copy(colGold);
        g.rimMat.uniforms.uColorBright.value.copy(colGoldBright);
      }

      // Lower horizontal gear ring: counter-rotates; contracts & tilts gracefully around hourglass lower bulb in f25-f29!
      {
        const g = this.gearRings[1];
        g.grp.visible = true;
        const rad = lerp(1.92, 1.38, hgTransition) * rScale;
        const y = lerp(2.74, 2.40, hgTransition);
        g.grp.position.set(0, y, 0);
        g.grp.rotation.set(hgTransition * 0.24, t * 0.62, -hgTransition * 0.14);
        g.grp.scale.set(rad, 1.0 + hgTransition * 0.35, rad);

        g.faceMat.uniforms.uOpacity.value = ringOpacity * (1.0 - hgTransition * 0.30) * gOp;
        g.faceMat.uniforms.uIntensity.value = (1.10 + rewindBoost) * cfg.dialIntensity;
        g.faceMat.uniforms.uHotCore.value = 0.25 + rewindBoost * 0.5;
        g.faceMat.uniforms.uColorGold.value.copy(colGold);
        g.faceMat.uniforms.uColorBright.value.copy(colGoldBright);

        g.rimMat.uniforms.uOpacity.value = ringOpacity * gOp;
        g.rimMat.uniforms.uIntensity.value = (1.16 + rewindBoost) * cfg.dialIntensity;
        g.rimMat.uniforms.uSparkle.value = hgTransition * 1.0;
        g.rimMat.uniforms.uColorGold.value.copy(colGold);
        g.rimMat.uniforms.uColorBright.value.copy(colGoldBright);
      }
    } else {
      this.gearRings[0].grp.visible = false;
      this.gearRings[1].grp.visible = false;
    }

    /* ====================================================================== */
    /* 3. Floor Ring Pulse (f05–f12) + Under-Tile Golden Fracture Glow        */
    /* ====================================================================== */
    const pulseU = saturate((t - T_FLOOR_PULSE) / FLOOR_PULSE_DUR);
    const pulseActive = t >= T_FLOOR_PULSE && t < 1.98;
    const pulseOpacity = pulseActive
      ? smoothstep(0.0, 0.08, pulseU) * (1.0 - smoothstep(0.78, 1.0, pulseU))
      : 0.0;
    const pulseRadius = lerp(FLOOR_PULSE_R0, FLOOR_PULSE_R1, Easing.outQuad(pulseU));

    // Under-tile golden fracture glow peaks brightly in f13–f16, dims gently in f17–f22, snuffs on tile slam at f23!
    const crackIn = smoothstep(T_HEX_LIFT, 2.02, t);
    const crackPeak = 1.0 - 0.52 * smoothstep(2.42, 3.25, t);
    const crackSlamOut = 1.0 - smoothstep(T_REWIND_PEAK - 0.12, T_REWIND_PEAK + 0.12, t);
    const crackOpacity = crackIn * crackPeak * crackSlamOut;

    if (pulseOpacity > 0.004 || crackOpacity > 0.004) {
      this.floorPulseMesh.visible = true;
      const u = this.floorPulseMat.uniforms;
      u.uPulseRadius.value = pulseRadius;
      u.uPulseOpacity.value = pulseOpacity * gOp;
      u.uCrackOpacity.value = crackOpacity * gOp;
      u.uIntensity.value = cfg.floorPulseIntensity;
      u.uColorGold.value.copy(colGold);
      u.uColorBright.value.copy(colGoldBright);
    } else {
      this.floorPulseMesh.visible = false;
    }

    /* ====================================================================== */
    /* 4. Freeze Star Burst (f10–f11) + Restrained Radial Wave + Weak Desat   */
    /* ====================================================================== */
    // 4a. World-space white-cyan radial spiky star burst right around the centre dummy at f10 (1.50 s)
    if (t >= T_FREEZE_BURST && t < 1.84) {
      this.freezeBurstMesh.visible = true;
      const bu = saturate((t - T_FREEZE_BURST) / 0.38);
      const sz = lerp(3.4, 6.8, Easing.outQuad(bu));
      const op = smoothstep(0.0, 0.12, bu) * (1.0 - smoothstep(0.45, 1.0, bu));
      this.freezeBurstMesh.position.set(0, 1.05, -0.05);
      const u = this.freezeBurstMat.uniforms;
      u.uSize.value.set(sz, sz);
      u.uProgress.value = bu;
      u.uOpacity.value = op * cfg.flareIntensity * gOp;
      u.uColorCore.value.copy(_freezeBurstCore);
      u.uColorCyan.value.copy(colCyanHot);
    } else {
      this.freezeBurstMesh.visible = false;
    }

    // 4b. Screen-space restrained radial time-stop streak wave (f11-f13) & brief weak desaturation (~0.35 s)
    if (t >= 1.54 && t < 2.20) {
      const wu = saturate((t - 1.54) / 0.64);
      const innerR = lerp(0.16, 0.72, Easing.outCubic(wu));
      const outerR = lerp(0.62, 1.38, Easing.outQuad(wu));
      // Brief weak streak wave: clearly visible around periphery at f13 (t=1.95 -> wu=0.64), never whiteout!
      const streakEnv = smoothstep(0.0, 0.14, wu) * (1.0 - smoothstep(0.62, 1.0, wu));
      const streakOp = streakEnv * cfg.freezeStreakIntensity * gOp;

      if (streakOp > 0.004) {
        this.streakWaveMesh.visible = true;
        this.streakWaveMat.uniforms.uInnerR.value = innerR;
        this.streakWaveMat.uniforms.uOuterR.value = outerR;
        this.streakWaveMat.uniforms.uOpacity.value = streakOp;
        this.streakWaveMat.uniforms.uColorCore.value.copy(_streakCore);
        this.streakWaveMat.uniforms.uColorTint.value.copy(_streakTint);
      } else {
        this.streakWaveMesh.visible = false;
      }

      // Brief ~0.35 s cool-slate desaturation veil (peaks across f11.5..f13, never washes white!)
      const desatEnv = smoothstep(1.60, 1.74, t) * (1.0 - smoothstep(1.98, 2.16, t));
      const desatOp = desatEnv * cfg.freezeDesatAmount * gOp;
      if (desatOp > 0.003) {
        this.desatVeilMesh.visible = true;
        this.desatVeilMat.uniforms.uOpacity.value = desatOp;
        this.desatVeilMat.uniforms.uColorSlate.value.copy(_desatSlate);
      } else {
        this.desatVeilMesh.visible = false;
      }

      // Expanding LAYER.DISTORTION space-time refraction ring
      const distEnv = smoothstep(0.0, 0.18, wu) * (1.0 - smoothstep(0.50, 1.0, wu));
      if (distEnv > 0.01) {
        this.distortMesh.visible = true;
        const ds = lerp(2.2, 11.5, Easing.outQuad(wu));
        this.distortMesh.position.set(0, 1.35, 0.25);
        this.distortMesh.scale.set(ds, ds, 1);
        this.distortMat.uniforms.uStrength.value = distEnv * 0.72 * settings.global.distortion;
      } else {
        this.distortMesh.visible = false;
      }
    } else {
      this.streakWaveMesh.visible = false;
      this.desatVeilMesh.visible = false;
      this.distortMesh.visible = false;
    }

    /* ====================================================================== */
    /* 5. 12 Fractured Hexagonal Floor Tiles + Suspended Stone Pebbles        */
    /* ====================================================================== */
    if (t >= T_HEX_LIFT && lingerFade > 0.004) {
      this.hexSlabMesh.visible = true;

      // Slam down sharply across Rewind Peak f23 (3.45 s) -> settled flat on floor by f24 (3.60 s)
      const slamU = Easing.inCubic(saturate((t - (T_REWIND_PEAK - 0.14)) / 0.28));
      const settled = 1.0 - slamU;

      // Gold edge & under-glow fade cleanly when tiles slam back down
      const goldEdge = smoothstep(T_HEX_LIFT, 2.02, t) * (0.28 + 0.72 * settled) * (1.0 - smoothstep(3.80, 4.45, t));
      const underGlow = smoothstep(T_HEX_LIFT, 2.05, t) * settled * (1.0 - 0.35 * smoothstep(2.50, 3.25, t));
      const overheadLight = 0.75 + 0.85 * Math.exp(-Math.pow((t - T_REWIND_PEAK) / 0.28, 2)) * cfg.flareIntensity;

      this.hexSlabMat.uniforms.uGoldEdge.value = goldEdge * cfg.hexGoldEdge;
      this.hexSlabMat.uniforms.uUnderGlow.value = underGlow;
      this.hexSlabMat.uniforms.uOverheadLight.value = overheadLight;
      this.hexSlabMat.uniforms.uOpacity.value = smoothstep(T_HEX_LIFT, T_HEX_LIFT + 0.12, t) * lingerFade * gOp;
      this.hexSlabMat.uniforms.uColorGold.value.copy(colGold);
      this.hexSlabMat.uniforms.uColorBright.value.copy(colGoldBright);
      this.hexSlabMat.uniforms.uRetintCyan.value.copy(_kCyan);
      this.pebbleMat.emissive.copy(_pebbleEmissive);

      for (let i = 0; i < HEX_SLAB_COUNT; i++) {
        const s = this._slabSpecs[i];
        const liftU = Easing.outCubic(saturate((t - (T_HEX_LIFT + s.delay)) / 0.34));
        const hoverBob = Math.sin(t * 1.15 + s.bobPhase) * 0.025 * settled;

        // Lifted height when frozen -> slams cleanly to y = 0.055 (settled dark stone ring on floor, f25-f29!)
        const activeLift = s.liftY * cfg.hexLiftScale * liftU * settled + hoverBob;
        const sinkEnd = (1.0 - lingerFade) * 0.16;
        const y = lerp(-0.10, 0.055, liftU) + activeLift - sinkEnd;

        const tiltAmt = liftU * settled;
        _pos.set(Math.cos(s.az) * s.radius, y, Math.sin(s.az) * s.radius);
        _euler.set(s.tiltX * tiltAmt, s.yaw, s.tiltZ * tiltAmt);
        _quat.setFromEuler(_euler);
        _scale.set(s.slabRadius, s.height, s.slabRadius);
        _mat4.compose(_pos, _quat, _scale);
        this.hexSlabMesh.setMatrixAt(i, _mat4);
      }
      this.hexSlabMesh.instanceMatrix.needsUpdate = true;

      // Suspended dark fractured rock chips/pebbles around the outer rim (drop at rewind slam!)
      const pebbleOp = smoothstep(T_HEX_LIFT + 0.10, 2.15, t) * (1.0 - smoothstep(3.52, 3.88, t));
      if (pebbleOp > 0.01) {
        this.pebbleMesh.visible = true;
        for (let i = 0; i < PEBBLE_COUNT; i++) {
          const p = this._pebbleSpecs[i];
          const lu = Easing.outCubic(saturate((t - (T_HEX_LIFT + 0.08 + p.delay)) / 0.36));
          const drop = Easing.inQuad(saturate((t - (T_REWIND_PEAK - 0.02)) / 0.32));
          const y = Math.max(0.05, p.liftY * lu * (1.0 - drop) + Math.sin(t * 0.7 + i) * 0.03 * (1.0 - drop));
          _pos.set(Math.cos(p.az) * p.radius, y, Math.sin(p.az) * p.radius);
          _euler.set(p.rot.x + t * 0.15, p.rot.y + t * 0.22, p.rot.z);
          _quat.setFromEuler(_euler);
          const sc = lu * (1.0 - drop * 0.7);
          _scale.set(p.sx * sc, p.sy * sc, p.sz * sc);
          _mat4.compose(_pos, _quat, _scale);
          this.pebbleMesh.setMatrixAt(i, _mat4);
        }
        this.pebbleMesh.instanceMatrix.needsUpdate = true;
      } else {
        this.pebbleMesh.visible = false;
      }
    } else {
      this.hexSlabMesh.visible = false;
      this.pebbleMesh.visible = false;
    }

    /* ====================================================================== */
    /* 6. Levitating Cyan-Holographic Centre Dummy + 3 Cyan Afterimages       */
    /*    f11-f24: levitates ~0.92 m with cyan Fresnel rim & 3 ghost echoes;  */
    /*    f25-f29: sinks & melts into glowing cyan wisps under hourglass!     */
    /* ====================================================================== */
    if (t >= T_DUMMY_LIFT && lingerFade > 0.004) {
      this.heroDummyGroup.visible = true;

      const riseU = Easing.outCubic(saturate((t - T_DUMMY_LIFT) / 0.34));
      // Dissolve/melt phase begins right as hourglass appears (f25 = 3.75 s -> f29 = 4.35 s)
      const meltU = Easing.inOutQuad(saturate((t - 3.62) / 0.90));
      const finalFade = 1.0 - smoothstep(4.65, 5.95, t);

      const hover = Math.sin(t * 1.9) * 0.032 * (1.0 - meltU);
      const baseLift = cfg.dummyLiftHeight * riseU * (1.0 - meltU * 0.92) + hover;
      // During melt (f26-f29), dummy sinks smoothly onto the inner rune circle with curved splayed cyan arms!
      const posY = lerp(0.0, 0.16, riseU) + baseLift - meltU * 0.20;
      const scaleY = lerp(1.0, 0.62, meltU);
      const scaleXZ = lerp(1.0, 1.18, meltU);

      this.heroDummyGroup.position.set(0, Math.max(-0.04, posY), 0);
      this.heroDummyGroup.scale.set(scaleXZ, scaleY, scaleXZ);

      // Angle arms gently downward/outward as dummy melts onto the floor (matches f27-f29!)
      const armSpread = lerp(0.46, 0.78, meltU);
      this.heroLimbs.lArm.rotation.z = -armSpread;
      this.heroLimbs.rArm.rotation.z = armSpread;
      this.heroLimbs.lLeg.rotation.z = -lerp(0.10, 0.24, meltU);
      this.heroLimbs.rLeg.rotation.z = lerp(0.10, 0.24, meltU);

      // Core material: sculpted silver torso + vivid cyan rim in f11-f24 -> full glowing cyan holo in f25-f29!
      this.holoCoreMat.uniforms.uOpacity.value = finalFade * lingerFade * gOp;
      this.holoCoreMat.uniforms.uHoloBlend.value = smoothstep(3.55, 4.02, t);
      this.holoCoreMat.uniforms.uDissolve.value = saturate((t - 4.18) / 1.55);
      this.holoCoreMat.uniforms.uRimBoost.value = 1.35 + 0.35 * riseU;
      this.holoCoreMat.uniforms.uColorCyan.value.copy(colCyan);
      this.holoCoreMat.uniforms.uColorHot.value.copy(colCyanHot);
      this.holoCoreMat.uniforms.uRetintCyan.value.copy(_kCyan);

      this.holoLimbMat.uniforms.uOpacity.value = (0.98 * riseU) * finalFade * lingerFade * gOp;
      this.holoLimbMat.uniforms.uDissolve.value = saturate((t - 4.25) / 1.55);
      this.holoLimbMat.uniforms.uColorCyan.value.copy(colCyan);
      this.holoLimbMat.uniforms.uColorHot.value.copy(colCyanHot);

      // 3 prominent translucent cyan afterimage echo copies staggered around the levitating dummy (f11-f25)
      const ghostFade = riseU * (1.0 - smoothstep(3.72, 4.22, t)) * cfg.afterimageOpacity;
      const ghostOffsets = [
        { x: -0.22, y: -0.14, z: -0.08, armExtra: 0.24, op: 0.82 },
        { x: 0.22, y: -0.18, z: -0.10, armExtra: -0.14, op: 0.78 },
        { x: 0.0, y: -0.34, z: -0.18, armExtra: 0.34, op: 0.62 }
      ];

      for (let i = 0; i < this.afterimageGroups.length; i++) {
        const a = this.afterimageGroups[i];
        const o = ghostOffsets[i];
        const op = ghostFade * o.op * gOp;
        if (op > 0.005) {
          a.grp.visible = true;
          const jitter = Math.sin(t * 2.2 + i * 2.1) * 0.018;
          a.grp.position.set(
            o.x * riseU + jitter,
            this.heroDummyGroup.position.y + o.y * riseU,
            o.z * riseU
          );
          a.grp.scale.copy(this.heroDummyGroup.scale);
          a.limbs.lArm.rotation.z = -(armSpread + o.armExtra);
          a.limbs.rArm.rotation.z = armSpread + o.armExtra;
          a.limbs.lLeg.rotation.z = -0.14;
          a.limbs.rLeg.rotation.z = 0.14;

          const m = this.afterimageMats[i];
          m.uniforms.uOpacity.value = op;
          m.uniforms.uDissolve.value = saturate((t - 3.80) / 0.65);
          m.uniforms.uColorCyan.value.copy(colCyan);
          m.uniforms.uColorHot.value.copy(colCyanHot);
        } else {
          a.grp.visible = false;
        }
      }

      // Vertical glowing cyan vapor column streaming UP from melting dummy into hourglass base (f25-f29+)
      const drainOp = smoothstep(3.68, 4.02, t) * (1.0 - smoothstep(4.65, 5.85, t));
      if (drainOp > 0.005) {
        this.drainColMesh.visible = true;
        this.drainColMesh.position.set(0, 0.44, 0);
        this.drainColMat.uniforms.uOpacity.value = drainOp * 0.92 * gOp;
        this.drainColMat.uniforms.uColorCyan.value.copy(colCyan);
        this.drainColMat.uniforms.uColorHot.value.copy(colCyanHot);
      } else {
        this.drainColMesh.visible = false;
      }
    } else {
      this.heroDummyGroup.visible = false;
      for (const a of this.afterimageGroups) a.grp.visible = false;
      this.drainColMesh.visible = false;
    }

    /* ====================================================================== */
    /* 7. Rewind Flash Peak — Anamorphic Gold Horizontal Flare (f22–f25)      */
    /* ====================================================================== */
    if (t >= T_REWIND_START && t < 3.96) {
      this.rewindFlareMesh.visible = true;
      this.rewindFlareMesh.position.set(0, 3.34, 0.12);

      // Sharp rise to peak at f23 (3.45 s), crisp lingering horizontal streak in f24-f25
      const coreEnv =
        smoothstep(T_REWIND_START, T_REWIND_PEAK, t) *
        (1.0 - smoothstep(T_REWIND_PEAK + 0.04, 3.86, t));
      const streakEnv =
        smoothstep(T_REWIND_START + 0.02, T_REWIND_PEAK, t) *
        (1.0 - smoothstep(T_REWIND_PEAK + 0.12, 3.92, t));
      const burstEnv =
        smoothstep(T_REWIND_START + 0.03, T_REWIND_PEAK, t) *
        (1.0 - smoothstep(T_REWIND_PEAK + 0.05, 3.68, t));

      const u = this.rewindFlareMat.uniforms;
      u.uCoreIntensity.value = coreEnv * 1.15 * cfg.flareIntensity * gOp;
      u.uStreakIntensity.value = streakEnv * 1.18 * cfg.flareIntensity * gOp;
      u.uBurstIntensity.value = burstEnv * 1.12 * cfg.flareIntensity * gOp;
      u.uColorCore.value.copy(colGoldBright);
      u.uColorGold.value.copy(colGold);
    } else {
      this.rewindFlareMesh.visible = false;
    }

    /* ====================================================================== */
    /* 8. Golden Hourglass Sigil + Upward-Draining Sand (f25–f29+)            */
    /* ====================================================================== */
    if (t >= T_HOURGLASS_IN && lingerFade > 0.004) {
      this.hourglassGroup.visible = true;
      const hgIn = Easing.outCubic(saturate((t - T_HOURGLASS_IN) / 0.34));
      const hgOp = hgIn * lingerFade * gOp;

      const s = cfg.hourglassScale * lerp(0.84, 1.0, hgIn);
      this.hourglassGroup.position.set(0, 3.20, 0);
      this.hourglassGroup.scale.setScalar(s);
      // Very gentle monumental poise rotation so front frame stays razor-crisp
      this.hourglassGroup.rotation.y = Math.sin((t - T_HOURGLASS_IN) * 0.55) * 0.08;

      // Animate sand draining UP from bottom bulb to top bulb across f25..f29+
      const drainFrac = saturate((t - T_HOURGLASS_IN) / 1.45);
      const lowScaleY = lerp(1.05, 0.72, drainFrac);
      this.hgLowSandMesh.scale.set(lerp(1.0, 0.88, drainFrac), lowScaleY, lerp(1.0, 0.88, drainFrac));
      this.hgLowSandMesh.position.y = -1.16 * (1.0 - lowScaleY);

      const highScaleY = lerp(0.58, 1.08, drainFrac);
      this.hgHighSandMesh.scale.set(lerp(0.84, 1.02, drainFrac), highScaleY, lerp(0.84, 1.02, drainFrac));
      this.hgHighSandMesh.position.y = 0.08 * (1.0 - highScaleY);

      for (const m of [this.hgFrameMat, this.hgGlassMat]) {
        m.uniforms.uOpacity.value = hgOp;
        m.uniforms.uIntensity.value = cfg.hourglassIntensity;
        m.uniforms.uColorGold.value.copy(colGold);
        m.uniforms.uColorBright.value.copy(colGoldBright);
      }
      for (const m of [this.hgSandConeMat, this.hgSandStreamMat]) {
        m.uniforms.uOpacity.value = hgOp;
        m.uniforms.uIntensity.value = cfg.sandIntensity;
        m.uniforms.uColorSand.value.copy(colGold);
        m.uniforms.uColorBright.value.copy(colGoldBright);
      }
    } else {
      this.hourglassGroup.visible = false;
    }

    /* ====================================================================== */
    /* 9. GPU-Analytic Particles                                              */
    /* ====================================================================== */
    // 9a. Frozen golden dust specks suspended around lifted hex slabs (f13-f25)
    if (t >= T_HEX_LIFT + 0.08 && t < 4.15) {
      this.frozenDustMesh.visible = true;
      const inOp = smoothstep(T_HEX_LIFT + 0.08, 2.12, t);
      const outOp = 1.0 - smoothstep(3.55, 4.10, t);
      const drop = Easing.inQuad(saturate((t - T_REWIND_PEAK) / 0.45));
      const u = this.frozenDustMat.uniforms;
      u.uAge.value = t - T_HEX_LIFT;
      u.uFreezeFactor.value = 1.0 - drop;
      u.uDropAmount.value = drop;
      u.uSizeScale.value = settings.global.particleSize;
      u.uOpacity.value = inOp * outOp * gOp;
      u.uColorGold.value.copy(colGold);
      u.uColorBright.value.copy(colGoldBright);
    } else {
      this.frozenDustMesh.visible = false;
    }

    // 9b. Golden radial burst sparks shooting from Rewind Flash peak (f23-f28)
    const sparkStart = T_REWIND_PEAK - 0.14;
    if (t >= sparkStart && t < sparkStart + 1.80) {
      this.burstSparkMesh.visible = true;
      const u = this.burstSparkMat.uniforms;
      u.uAge.value = t - sparkStart;
      u.uSizeScale.value = settings.global.particleSize;
      u.uOpacity.value = lingerFade * gOp;
      u.uIntensity.value = 1.12 * cfg.flareIntensity;
      u.uColorCore.value.copy(colGoldBright);
      u.uColorGold.value.copy(colGold);
    } else {
      this.burstSparkMesh.visible = false;
    }

    // 9c. Spiralling upward golden sand vortex hugging the hourglass (f25-f29+)
    if (t >= T_HOURGLASS_IN - 0.05 && lingerFade > 0.004) {
      this.spiralSandMesh.visible = true;
      const sandIn = smoothstep(T_HOURGLASS_IN - 0.05, T_HOURGLASS_IN + 0.35, t);
      const u = this.spiralSandMat.uniforms;
      u.uAge.value = t - T_HOURGLASS_IN;
      u.uSizeScale.value = settings.global.particleSize;
      u.uOpacity.value = sandIn * lingerFade * gOp;
      u.uIntensity.value = 1.24 * cfg.sandIntensity;
      u.uColorGold.value.copy(colGold);
      u.uColorBright.value.copy(colGoldBright);
    } else {
      this.spiralSandMesh.visible = false;
    }

    // 9d. Soft rim dust puffs billowing outward on tile slam (f23-f26, clears cleanly before f29!)
    const puffStart = T_REWIND_PEAK - 0.16;
    if (t >= puffStart && t < puffStart + 1.05) {
      this.rimPuffMesh.visible = true;
      this.rimPuffMat.uniforms.uAge.value = t - puffStart;
      this.rimPuffMat.uniforms.uSizeScale.value = settings.global.particleSize;
      this.rimPuffMat.uniforms.uOpacity.value = lingerFade * gOp;
    } else {
      this.rimPuffMesh.visible = false;
    }

    /* ====================================================================== */
    /* 10. Dynamic Point Lights (Golden Overhead Clock/Hourglass + Cyan Core) */
    /* ====================================================================== */
    if (this.light) {
      const goldBase = smoothstep(0.15, 0.75, t) * lingerFade;
      const flashSpike = 12.0 * Math.exp(-Math.pow((t - T_REWIND_PEAK) / 0.16, 2)) * cfg.flareIntensity;
      const goldInt = (goldBase * 8.5 + flashSpike) * cfg.lightIntensity;
      _lightPos1.set(this.centre.x, 3.25, this.centre.z + 0.25);
      _lightCol1.copy(colGold).lerp(colGoldBright, 0.25);
      this.ctx.lights.set(this.light, _lightPos1, _lightCol1, goldInt, 16, dt);
    }

    if (this.cyanLight) {
      const cyanEnv = smoothstep(1.42, 1.75, t) * (1.0 - smoothstep(4.45, 5.85, t));
      const cyanInt = cyanEnv * 1.8 * cfg.lightIntensity;
      _lightPos2.set(this.centre.x, lerp(1.55, 0.85, smoothstep(3.6, 4.35, t)), this.centre.z);
      _lightCol2.copy(colCyan);
      this.ctx.lights.set(this.cyanLight, _lightPos2, _lightCol2, cyanInt, 7.0, dt);
    }

    /* ====================================================================== */
    /* 11. Training Dummy Reactions: Pulse Flinch -> Time-Stop Holo + Echoes  */
    /*     -> Subtle Hex Lift -> Reverse Rewind Snap -> Gold Sand Dissolve    */
    /* ====================================================================== */
    const dummies = this.ctx.dummies;
    if (dummies?.setStatus && dummies?.setFreeze) {
      const slamU = Easing.inCubic(saturate((t - (T_REWIND_PEAK - 0.14)) / 0.28));
      const hexSettled = 1.0 - slamU;
      const rewindFlashEnv = Math.exp(-Math.pow((t - T_REWIND_PEAK) / 0.18, 2)) * cfg.flareIntensity;
      const drainAmt =
        smoothstep(T_HOURGLASS_IN - 0.08, T_HOURGLASS_IN + 0.35, t) * 0.36 * lingerFade;
      const goldPulseRim =
        pulseOpacity * smoothstep(2.8, 4.95, pulseRadius) * 0.72;

      for (let d = 0; d < dummies.names.length; d++) {
        const name = dummies.names[d];
        const info = this._dummyTiming[name];
        const dRoot = dummies.get(name);
        if (!info || !dRoot) continue;

        // Time-stop mid-wobble across [tFreeze .. T_REWIND_START], scrub IN REVERSE across [T_REWIND_START .. tSnap],
        // then unfreeze at tSnap so the inward reverse-overshoot hit snaps them back past upright!
        if (t >= info.tFreeze && t < T_REWIND_START) {
          dummies.setFreeze(name, 1.0, info.tFreeze);
        } else if (t >= T_REWIND_START && t < info.tSnap) {
          const revU = Easing.inQuad(
            saturate((t - T_REWIND_START) / Math.max(0.01, info.tSnap - T_REWIND_START))
          );
          dummies.setFreeze(name, 1.0, lerp(info.tFreeze, info.tPreHit, revU));
        } else {
          dummies.setFreeze(name, 0.0);
        }

        // Subtle ~0.22 m lift synced to the lifting hexagonal marble floor slabs (f13-f23)
        const liftU = Easing.outCubic(saturate((t - (T_HEX_LIFT + 0.04 + d * 0.03)) / 0.38));
        const hoverBob = Math.sin(t * 1.15 + d * 2.1) * 0.015 * hexSettled;
        const liftY = Math.max(0, (0.22 * hexSettled + hoverBob) * liftU);
        dRoot.position.y = liftY;

        // Cyan-teal holographic overlay during time-stop, fading cleanly by rewind flash peak
        const holoIn = smoothstep(info.tFreeze - 0.05, info.tFreeze + 0.08, t);
        const holoOut = 1.0 - smoothstep(T_REWIND_START, T_REWIND_PEAK + 0.02, t);
        const holoAmt = holoIn * holoOut * 0.82;

        dummies.setStatus(name, 'holo', holoAmt, { color: _dummyHoloCol });
        dummies.setStatus(name, 'drain', drainAmt, { color: _dummyDrainCol });

        // Rim colour follows phase: gold on floor pulse -> restrained cyan during holo (prevents rim wash)
        // -> gold pop on rewind -> warm antique gold shimmer during hourglass
        const warmWeight = saturate(goldPulseRim + rewindFlashEnv * 0.85 + drainAmt * 1.45);
        _dummyRimCol.copy(_dummyDefaultRim).lerp(colGoldBright, warmWeight * 0.82);
        const rimInt = lerp(2.15, 1.15, holoAmt) + rewindFlashEnv * 0.45 - drainAmt * 0.35;
        dummies.setRim(name, _dummyRimCol, Math.max(0.85, rimInt));
      }

      // Evaluate dummy physics now (idempotent) so afterimages read exact current pivot tilt even on cold seek
      dummies.update(t);

      // Update 2 translucent cyan afterimages per ring dummy, offset along each dummy's tilt direction
      const rewindCollapse = 1.0 - Easing.inCubic(
        saturate((t - T_REWIND_START) / Math.max(0.01, T_REWIND_PEAK - T_REWIND_START))
      );
      const copySpec = [
        { dist: -0.26, yOff: 0.02, slerpFactor: 0.48, extraTilt: 0.0, opScale: 0.58 },
        { dist: 0.28, yOff: 0.07, slerpFactor: 1.0, extraTilt: 0.10, opScale: 0.44 }
      ];

      for (let d = 0; d < this.ringAfterimages.length; d++) {
        const entry = this.ringAfterimages[d];
        const info = this._dummyTiming[entry.name];
        const dRoot = dummies.get(entry.name);
        const dPivot = dRoot?.getObjectByName(`DummyPivot_${entry.name}`);
        if (!info || !dRoot || !dPivot) {
          for (const c of entry.copies) c.root.visible = false;
          continue;
        }

        const ghostIn = smoothstep(info.tFreeze - 0.02, info.tFreeze + 0.10, t);
        const ghostOut = 1.0 - smoothstep(T_REWIND_START + 0.02, T_REWIND_PEAK + 0.04, t);
        const ghostVis = ghostIn * ghostOut * cfg.afterimageOpacity * gOp;
        const sep = ghostIn * rewindCollapse;

        const cosR = Math.cos(info.rotY);
        const sinR = Math.sin(info.rotY);
        const lx = info.rx * cosR - info.rz * sinR;
        const lz = info.rx * sinR + info.rz * cosR;
        const lLen = Math.hypot(lx, lz) || 1;
        _tiltAxisLocal.set(lz / lLen, 0, -lx / lLen);

        for (let k = 0; k < entry.copies.length; k++) {
          const copy = entry.copies[k];
          const cs = copySpec[k];
          const op = ghostVis * cs.opScale;
          if (op > 0.006) {
            copy.root.visible = true;
            copy.root.position.set(
              dRoot.position.x - this.centre.x + info.rx * cs.dist * sep,
              dRoot.position.y + cs.yOff * sep,
              dRoot.position.z - this.centre.z + info.rz * cs.dist * sep
            );
            copy.root.rotation.copy(dRoot.rotation);
            copy.root.scale.copy(dRoot.scale);

            if (cs.slerpFactor < 0.999) {
              copy.pivot.quaternion.identity().slerp(dPivot.quaternion, cs.slerpFactor);
            } else {
              _extraTiltQuat.setFromAxisAngle(_tiltAxisLocal, cs.extraTilt * sep);
              copy.pivot.quaternion.copy(_extraTiltQuat).multiply(dPivot.quaternion);
            }
            copy.pivot.scale.copy(dPivot.scale);

            copy.mat.uniforms.uOpacity.value = op;
            copy.mat.uniforms.uDissolve.value = (1.0 - rewindCollapse) * 0.55;
            copy.mat.uniforms.uColorCyan.value.copy(colCyan);
            copy.mat.uniforms.uColorHot.value.copy(colCyanHot);
          } else {
            copy.root.visible = false;
          }
        }
      }

      // Gold dust puffs erupting around the 3 ring dummy bases at rewind snap (f22.5-f26, clears before hourglass)
      const dPuffStart = T_REWIND_SNAP - 0.02;
      if (t >= dPuffStart && t < dPuffStart + 0.80) {
        this.dummyBasePuffMesh.visible = true;
        this.dummyBasePuffMat.uniforms.uAge.value = t - dPuffStart;
        this.dummyBasePuffMat.uniforms.uSizeScale.value = settings.global.particleSize;
        this.dummyBasePuffMat.uniforms.uOpacity.value = 0.96 * lingerFade * gOp;
        this.dummyBasePuffMat.uniforms.uColorDust.value.copy(_dummyBasePuffCol);
      } else {
        this.dummyBasePuffMesh.visible = false;
      }

      // Subtle rising gold-sand dissolve shimmer around each dummy's feet during hourglass phase (f25-f29+)
      const dSandOp = smoothstep(T_HOURGLASS_IN - 0.06, T_HOURGLASS_IN + 0.30, t) * 0.84 * lingerFade * gOp;
      if (dSandOp > 0.006) {
        this.dummySandMat.uniforms.uAge.value = Math.max(0, t - T_HOURGLASS_IN);
        this.dummySandMat.uniforms.uSizeScale.value = settings.global.particleSize;
        this.dummySandMat.uniforms.uOpacity.value = dSandOp;
        this.dummySandMat.uniforms.uIntensity.value = 1.12 * cfg.sandIntensity;
        this.dummySandMat.uniforms.uColorGold.value.copy(colGold);
        this.dummySandMat.uniforms.uColorBright.value.copy(colGoldBright);
        for (const ds of this.dummySandMeshes) {
          const dRoot = dummies.get(ds.name);
          if (dRoot) {
            ds.mesh.visible = true;
            ds.mesh.position.set(
              dRoot.position.x - this.centre.x,
              0,
              dRoot.position.z - this.centre.z
            );
          } else {
            ds.mesh.visible = false;
          }
        }
      } else {
        for (const ds of this.dummySandMeshes) ds.mesh.visible = false;
      }
    }
  }

  dispose() {
    this.dialTex0?.dispose();
    this.dialTex1?.dispose();
    this.dialTex2?.dispose();
    this.handTex?.dispose();
    this.gearRingTex?.dispose();
    this.marbleTex?.dispose();

    this.dialPlaneGeo?.dispose();
    this.handPlaneGeo?.dispose();
    this.gearRimGeo?.dispose();
    this.gearRingPlaneGeo?.dispose();
    this.floorPulseGeo?.dispose();
    this.freezeBurstGeo?.dispose();
    this.screenQuadGeo?.dispose();
    this.distortGeo?.dispose();
    this.hexSlabGeo?.dispose();
    this.pebbleGeo?.dispose();
    this.torsoHeadGeo?.dispose();
    this.armGeo?.dispose();
    this.legGeo?.dispose();
    this.drainColGeo?.dispose();
    this.rewindFlareGeo?.dispose();

    if (this.hgGeos) {
      this.hgGeos.glassGeo.dispose();
      for (const g of this.hgGeos.frameParts) g.dispose();
      this.hgGeos.lowSandGeo.dispose();
      this.hgGeos.highSandGeo.dispose();
      this.hgGeos.streamGeo.dispose();
    }

    this._frozenDust?.geo.dispose();
    this._burstSparks?.geo.dispose();
    this._spiralSand?.geo.dispose();
    this._rimPuffs?.geo.dispose();
    this._dummyBasePuffs?.geo.dispose();
    this._dummySandGeo?.geo.dispose();

    for (const d of this.dials ?? []) {
      d.faceMat.dispose();
      d.hourMat.dispose();
      d.minMat.dispose();
    }
    for (const g of this.gearRings ?? []) {
      g.faceMat.dispose();
      g.rimMat.dispose();
    }
    this.floorPulseMat?.dispose();
    this.freezeBurstMat?.dispose();
    this.desatVeilMat?.dispose();
    this.streakWaveMat?.dispose();
    this.distortMat?.dispose();
    this.hexSlabMat?.dispose();
    this.pebbleMat?.dispose();
    this.holoCoreMat?.dispose();
    this.holoLimbMat?.dispose();
    for (const m of this.afterimageMats ?? []) m.dispose();
    for (const m of this.ringAfterimageMats ?? []) m.dispose();
    this.drainColMat?.dispose();
    this.rewindFlareMat?.dispose();
    this.hgFrameMat?.dispose();
    this.hgGlassMat?.dispose();
    this.hgSandConeMat?.dispose();
    this.hgSandStreamMat?.dispose();
    this.frozenDustMat?.dispose();
    this.burstSparkMat?.dispose();
    this.spiralSandMat?.dispose();
    this.rimPuffMat?.dispose();
    this.dummyBasePuffMat?.dispose();
    this.dummySandMat?.dispose();

    super.dispose();
  }
}
