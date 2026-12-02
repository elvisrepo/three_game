import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Euler,
  Group,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  RenderTarget,
  Scene,
  Sphere,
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
  createTargetLaserMaterial,
  createFloorTargetRingsMaterial,
  createReticleRingMaterial,
  createSkyFlashMaterial,
  createOrbitalBeamMaterial,
  createLightningFilamentMaterial,
  createShockRingMaterial,
  createFootCrownMaterial,
  createDiscShockwaveMaterial,
  createCraterBedMaterial,
  createMoltenCoreMaterial,
  createCraterSlabMaterial,
  createBeamDistortionMaterial,
  createAnalyticSparkMaterial,
  createTargetDotMaterial,
  createDummyArcBoltMaterial
} from '../../materials/shots/orbital/OrbitalMaterials.js';
import {
  createMushroomVolumeMaterial,
  createMushroomCompositeMaterial,
  createSkirtPuffMaterial
} from '../../materials/shots/orbital/MushroomVolumeMaterial.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)                */
/* -------------------------------------------------------------------------- */
const T_LASER_START = 0.03;   // f00 clean; laser hits floor before f01 (0.15)
const T_SKY_FLASH = 1.08;     // f08 (1.20) - f10 (1.50) red-white star + thin streak
const T_BEAM_SLAM = 1.56;     // slams down right before f11 (1.65)
const T_BEAM_LAND = 1.62;     // beam foot hits floor
const T_DISC_START = 1.82;    // f12 (1.80) spiky splash -> f13..f15 (2.25) flat caustic disc
const T_DISC_END = 3.68;      // fades cleanly off arena rim around f24 (3.60)
const T_CRATER_START = 2.22;  // f15 (2.25) orange heat -> f16 (2.40) cracks & stone plates
const T_CLOUD_START = 2.40;   // f18 (2.70) fiery peach bud -> f21 mushroom -> f27 big grey cap
const T_BEAM_COLLAPSE = 2.48; // beam narrows f17..f20
const T_BEAM_OUT = 3.06;      // blinks out before f21 (3.15)
const T_WISP_OUT = 3.44;      // residual upper blue lightning fades after f22 (3.30)
const T_COOL_START = 4.45;    // after f29 (4.35), crater & cloud cool over ~2 s
const TOTAL_DURATION = 6.50;

const LIGHTNING_BOLTS = 4;
const LIGHTNING_SEGMENTS = 72;
const RETICLE_COUNT = 4;
const SLAB_COUNT = 44;
const BLUE_SPARK_COUNT = 128;
const ORANGE_SPARK_COUNT = 128;
const EMBER_COUNT = 78;
const SKIRT_PUFF_COUNT = 26;
const DUMMY_RING_RADIUS = 4.95;
const DUMMY_NAMES = ['back', 'left', 'right'];
const DUMMY_ARC_BOLTS_PER_DUMMY = 2;
const DUMMY_ARC_BOLT_COUNT = DUMMY_ARC_BOLTS_PER_DUMMY * DUMMY_NAMES.length;
const DUMMY_ARC_SEGMENTS = 16;
const DUMMY_BLUE_SPARK_COUNT = 36;
const DUMMY_EMBER_COUNT = 36;

/** Primary radial crack angles matching MOLTEN_CRACKS_FRAG so 3D plates leave glowing crack channels! */
const CRACK_ANGLES = [0.18, 0.94, 1.62, 2.28, 2.96, -2.48, -1.72, -0.82];

const RETICLE_SPECS = [
  [0.18, 1.25, 0.18, 0.76, 0.54,  2.4],
  [0.21, 2.15, 0.38, 0.74, 0.55, -2.1],
  [0.44, 2.25, 0.58, 0.73, 0.56,  2.7],
  [0.72, 2.20, 0.78, 0.70, 0.56, -2.5]
];

/* -------------------------------------------------------------------------- */
/* Reusable scratch objects (zero per-frame allocations)                      */
/* -------------------------------------------------------------------------- */
const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _euler = new Euler();
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightColor1 = new Color();
const _lightColor2 = new Color();
const _runeColor = new Color('#ff1204');
const _zeroMatrix = new Matrix4().makeScale(0, 0, 0);
const _prevClearColor = new Color();
const _drawSize = new Vector2();
const _dummyPos = new Vector3();
const _dummyRimCol = new Color('#3fd8ff');
const _defDummyCyanCol = new Color('#3fd8ff');
const _dummyCyanCol = new Color('#3fd8ff');
const _defDummyRedCol = new Color('#ff2214');
const _dummyRedCol = new Color('#ff2214');
const _defDummyElecCol = new Color('#44ccff');
const _dummyElecCol = new Color('#44ccff');
const _defDummyWarmCol = new Color('#ff6c1e');
const _dummyWarmCol = new Color('#ff6c1e');
const _defDummyBurnCol = new Color('#ff5208');
const _dummyBurnCol = new Color('#ff5208');
const _defLaserCoreCol = new Color('#fff0ea');
const _laserCoreCol = new Color('#fff0ea');
const _defFloorRingCoreCol = new Color('#ffb8a2');
const _floorRingCoreCol = new Color('#ffb8a2');
const _defSkyFlashCoreCol = new Color('#fff4ef');
const _skyFlashCoreCol = new Color('#fff4ef');
const _defLightningCoreCol = new Color('#e8faff');
const _lightningCoreCol = new Color('#e8faff');
const _defShockRingCoreCol = new Color('#dff8ff');
const _shockRingCoreCol = new Color('#dff8ff');
const _defFootCrownCoreCol = new Color('#dff8ff');
const _footCrownCoreCol = new Color('#dff8ff');
const _defFootCrownWarmCol = new Color('#ff6218');
const _footCrownWarmCol = new Color('#ff6218');
const _defCraterBedRedCol = new Color('#b81602');
const _craterBedRedCol = new Color('#b81602');
const _defMoltenCoreRedCol = new Color('#bf1802');
const _moltenCoreRedCol = new Color('#bf1802');
const _defBlueSparkCore = new Color('#dff8ff');
const _blueSparkCore = new Color('#dff8ff');
const _defBlueSparkTail = new Color('#064ee8');
const _blueSparkTail = new Color('#064ee8');
const _defOrangeSparkTail = new Color('#d82002');
const _orangeSparkTail = new Color('#d82002');
const _defEmberTail = new Color('#c41e02');
const _emberTail = new Color('#c41e02');
const _defTargetDotCore = new Color('#ffe4dc');
const _targetDotCore = new Color('#ffe4dc');
const _defDummyArcCore = new Color('#ecfbff');
const _dummyArcCore = new Color('#ecfbff');
const _defDummyBlueSparkCore = new Color('#e8fbff');
const _dummyBlueSparkCore = new Color('#e8fbff');
const _defDummyBlueSparkTail = new Color('#0852ec');
const _dummyBlueSparkTail = new Color('#0852ec');
const _defDummyEmberTail = new Color('#c82204');
const _dummyEmberTail = new Color('#c82204');
const _defFissureEdgeCol = new Color('#a81400');
const _fissureEdgeCol = new Color('#a81400');
const _defFissureHotCol = new Color('#ffaa28');
const _fissureHotCol = new Color('#ffaa28');
const _defHitPreFlash = new Color('#88dcff');
const _hitPreFlash = new Color('#88dcff');
const _defHitDiscFlash = new Color('#b8eeff');
const _hitDiscFlash = new Color('#b8eeff');
const _defSkyFlashLightCol = new Color('#ff1c0a');
const _skyFlashLightCol = new Color('#ff1c0a');
const _kLaser = new Vector3(0, 1, 1);
const _kBeamCore = new Vector3(0, 1, 1);
const _kBeamCyan = new Vector3(0, 1, 1);
const _kBeamDeep = new Vector3(0, 1, 1);
const _kMoltenHot = new Vector3(0, 1, 1);
const _kMoltenOrange = new Vector3(0, 1, 1);

/* -------------------------------------------------------------------------- */
/* Procedural geometry builders                                               */
/* -------------------------------------------------------------------------- */

function buildLightningRibbonGeometry(segments, boltCount) {
  const vertsPerBolt = (segments + 1) * 2;
  const positions = new Float32Array(vertsPerBolt * 3);
  const indices = new Uint16Array(segments * 6);

  for (let i = 0; i <= segments; i++) {
    const h = i / segments;
    const v = i * 2;
    positions[v * 3 + 0] = -1;
    positions[v * 3 + 1] = h;
    positions[v * 3 + 2] = 0;

    positions[(v + 1) * 3 + 0] = 1;
    positions[(v + 1) * 3 + 1] = h;
    positions[(v + 1) * 3 + 2] = 0;

    if (i < segments) {
      const q = i * 6;
      indices[q + 0] = v;
      indices[q + 1] = v + 1;
      indices[q + 2] = v + 2;
      indices[q + 3] = v + 1;
      indices[q + 4] = v + 3;
      indices[q + 5] = v + 2;
    }
  }

  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setIndex(new BufferAttribute(indices, 1));

  const boltIndices = new Float32Array(boltCount);
  const phases = new Float32Array(boltCount);
  for (let b = 0; b < boltCount; b++) {
    boltIndices[b] = b;
    phases[b] = (b / boltCount) * Math.PI * 2 + 0.42;
  }
  geo.setAttribute('aBoltIndex', new InstancedBufferAttribute(boltIndices, 1));
  geo.setAttribute('aPhase', new InstancedBufferAttribute(phases, 1));
  geo.instanceCount = boltCount;
  geo.boundingSphere = new Sphere(new Vector3(0, 5, 0), 20);
  return geo;
}

function buildAnalyticCloudGeometry(count) {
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
  geo.boundingSphere = new Sphere(new Vector3(), 1e4);

  return { geo, start, vel, params };
}

function buildDummyArcBoltGeometry(segments, boltCount) {
  const vertsPerBolt = (segments + 1) * 2;
  const positions = new Float32Array(vertsPerBolt * 3);
  const indices = new Uint16Array(segments * 6);

  for (let i = 0; i <= segments; i++) {
    const h = i / segments;
    const v = i * 2;
    positions[v * 3 + 0] = -1;
    positions[v * 3 + 1] = h;
    positions[v * 3 + 2] = 0;

    positions[(v + 1) * 3 + 0] = 1;
    positions[(v + 1) * 3 + 1] = h;
    positions[(v + 1) * 3 + 2] = 0;

    if (i < segments) {
      const q = i * 6;
      indices[q + 0] = v;
      indices[q + 1] = v + 1;
      indices[q + 2] = v + 2;
      indices[q + 3] = v + 1;
      indices[q + 4] = v + 3;
      indices[q + 5] = v + 2;
    }
  }

  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setIndex(new BufferAttribute(indices, 1));

  const start = new Float32Array(boltCount * 3);
  const end = new Float32Array(boltCount * 3);
  const params = new Float32Array(boltCount * 4);

  const startAttr = new InstancedBufferAttribute(start, 3);
  const endAttr = new InstancedBufferAttribute(end, 3);
  const paramsAttr = new InstancedBufferAttribute(params, 4);
  startAttr.setUsage(DynamicDrawUsage);
  endAttr.setUsage(DynamicDrawUsage);
  paramsAttr.setUsage(DynamicDrawUsage);

  geo.setAttribute('aStart', startAttr);
  geo.setAttribute('aEnd', endAttr);
  geo.setAttribute('aParams', paramsAttr);
  geo.instanceCount = boltCount;
  geo.boundingSphere = new Sphere(new Vector3(0, 1.5, 0), 16);

  return { geo, start, end, params };
}

/**
 * Angular flat-topped broken stone plate geometry (jagged 7-sided basalt slab
 * with faceted vertical fracture walls and flat-shaded planar top!).
 */
function buildCraterPlateGeometry() {
  const rand = createRng('orbital-crater-plate-mesh-v1');
  const sides = 7;
  const base = new CylinderGeometry(0.92, 1.08, 1.0, sides, 2, false);
  const pos = base.attributes.position;

  // Deterministic radial vertex jitter per angular corner for sharp angular fracture profile
  const cornerScale = [];
  for (let s = 0; s < sides; s++) {
    cornerScale.push(0.76 + rand.random() * 0.44);
  }

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.01) {
      const ang = Math.atan2(z, x);
      const norm = ((ang / (Math.PI * 2)) % 1 + 1) % 1;
      const idx = Math.round(norm * sides) % sides;
      const sc = cornerScale[idx];
      // Slight inward bevel at top edge so fractured rim catches orange under-glow
      const bevel = y > 0.2 ? 0.94 : 1.02;
      x *= sc * bevel;
      z *= sc * bevel;
      if (y > 0.2) {
        y += (sc - 0.98) * 0.16;
      }
    } else if (y > 0.2) {
      y += 0.04;
    }
    pos.setXYZ(i, x, y, z);
  }

  const flat = base.index ? base.toNonIndexed() : base;
  if (flat !== base) base.dispose();
  flat.computeVertexNormals();
  return flat;
}

/**
 * Shattered dark obsidian stone plates arranged in 3 concentric crater rings,
 * carefully seated in the sectors BETWEEN the 8 primary radial magma cracks so
 * glowing orange fissures run visibly between dark tilted stone plates!
 */
function buildCraterSlabSpecs() {
  const rand = createRng('orbital-crater-plates-v4');
  const sortedCracks = [...CRACK_ANGLES].sort((a, b) => a - b);
  const sectors = sortedCracks.length;
  const specs = [];

  const pushPlate = (az, radius, width, height, depth, tiltOut, roll, delay) => {
    specs.push({ az, radius, width, height, depth, tiltOut, roll, delay });
  };

  // Ring 1 (inner broken lip around central molten pit, 2 plates per sector = 16)
  for (let s = 0; s < sectors; s++) {
    const a0 = sortedCracks[s];
    const a1 = s + 1 < sectors ? sortedCracks[s + 1] : sortedCracks[0] + Math.PI * 2;
    const span = a1 - a0;
    for (let k = 0; k < 2; k++) {
      const frac = k === 0 ? 0.36 : 0.64;
      const az = a0 + span * (frac + (rand.random() - 0.5) * 0.06);
      const radius = 0.90 + rand.random() * 0.38;
      const width = 0.24 + rand.random() * 0.13;
      const depth = 0.22 + rand.random() * 0.12;
      const height = 0.085 + rand.random() * 0.055;
      const tiltOut = 0.18 + rand.random() * 0.16;
      const roll = (rand.random() - 0.5) * 0.22;
      pushPlate(az, radius, width, height, depth, tiltOut, roll, rand.random() * 0.08);
    }
  }

  // Ring 2 (angular tilted crater crust plates cleanly between crack channels, 16)
  for (let s = 0; s < sectors; s++) {
    const a0 = sortedCracks[s];
    const a1 = s + 1 < sectors ? sortedCracks[s + 1] : sortedCracks[0] + Math.PI * 2;
    const span = a1 - a0;
    for (let k = 0; k < 2; k++) {
      const frac = k === 0 ? 0.34 : 0.66;
      const az = a0 + span * (frac + (rand.random() - 0.5) * 0.07);
      const radius = 1.60 + rand.random() * 0.54;
      const width = 0.34 + rand.random() * 0.16;
      const depth = 0.28 + rand.random() * 0.14;
      const height = 0.10 + rand.random() * 0.065;
      const tiltOut = 0.14 + rand.random() * 0.15;
      const roll = (rand.random() - 0.5) * 0.24;
      pushPlate(az, radius, width, height, depth, tiltOut, roll, 0.04 + rand.random() * 0.12);
    }
  }

  // Ring 3 (outer broken rim plates framing the crater edge, 12 plates)
  for (let i = 0; i < SLAB_COUNT - 32; i++) {
    const s = i % sectors;
    const a0 = sortedCracks[s];
    const a1 = s + 1 < sectors ? sortedCracks[s + 1] : sortedCracks[0] + Math.PI * 2;
    const span = a1 - a0;
    const az = a0 + span * (0.34 + rand.random() * 0.32);
    const radius = 2.34 + rand.random() * 0.64;
    const width = 0.34 + rand.random() * 0.18;
    const depth = 0.26 + rand.random() * 0.14;
    const height = 0.075 + rand.random() * 0.055;
    const tiltOut = 0.10 + rand.random() * 0.14;
    const roll = (rand.random() - 0.5) * 0.20;
    pushPlate(az, radius, width, height, depth, tiltOut, roll, 0.08 + rand.random() * 0.14);
  }

  return specs;
}

/**
 * 09 — Orbital Lance.
 */
export class OrbitalAbility extends ShotAbility {
  constructor(context) {
    super('orbital', context, TOTAL_DURATION);
  }

  createShaders() {
    this.root = new Group();
    this.root.name = 'OrbitalRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- 1. Red Targeting Laser ---- */
    this.laserGeo = new CylinderGeometry(1, 1, 18, 24, 1, true);
    this.laserGeo.translate(0, 9.0, 0);

    this.laserCoreMat = createTargetLaserMaterial(true);
    this.laserGlowMat = createTargetLaserMaterial(false);

    this.laserCoreMesh = new Mesh(this.laserGeo, this.laserCoreMat);
    this.laserCoreMesh.layers.set(LAYER.VFX);
    this.laserCoreMesh.renderOrder = 13;
    this.laserCoreMesh.frustumCulled = false;

    this.laserGlowMesh = new Mesh(this.laserGeo, this.laserGlowMat);
    this.laserGlowMesh.layers.set(LAYER.VFX);
    this.laserGlowMesh.renderOrder = 12;
    this.laserGlowMesh.frustumCulled = false;

    this.root.add(this.laserGlowMesh, this.laserCoreMesh);

    /* ---- 2. Floor Concentric Red Target Rings ---- */
    this.floorRingsGeo = new PlaneGeometry(10.0, 10.0).rotateX(-Math.PI / 2);
    this.floorRingsMat = createFloorTargetRingsMaterial();
    this.floorRingsMesh = new Mesh(this.floorRingsGeo, this.floorRingsMat);
    this.floorRingsMesh.position.y = 0.032;
    this.floorRingsMesh.layers.set(LAYER.VFX);
    this.floorRingsMesh.renderOrder = 8;
    this.floorRingsMesh.frustumCulled = false;
    this.root.add(this.floorRingsMesh);

    /* ---- 3. Descending Holographic Reticle Rings ---- */
    this.reticleGeo = new PlaneGeometry(3.0, 3.0).rotateX(-Math.PI / 2);
    this.reticleMats = [];
    this.reticleGroups = [];
    for (let i = 0; i < RETICLE_COUNT; i++) {
      const mat = createReticleRingMaterial(i * 0.317 + 0.11);
      const grp = new Group();
      grp.layers.set(LAYER.VFX);

      const lower = new Mesh(this.reticleGeo, mat);
      lower.layers.set(LAYER.VFX);
      lower.renderOrder = 11;
      lower.frustumCulled = false;

      const upper = new Mesh(this.reticleGeo, mat);
      upper.position.y = 0.024;
      upper.rotation.y = 0.65;
      upper.layers.set(LAYER.VFX);
      upper.renderOrder = 11;
      upper.frustumCulled = false;

      grp.add(lower, upper);
      this.root.add(grp);
      this.reticleMats.push(mat);
      this.reticleGroups.push(grp);
    }

    /* ---- 4. Sky Flash with Thin Horizontal Anamorphic Streak ---- */
    this.skyFlashGeo = new PlaneGeometry(1, 1);
    this.skyFlashMat = createSkyFlashMaterial();
    this.skyFlashMesh = new Mesh(this.skyFlashGeo, this.skyFlashMat);
    this.skyFlashMesh.layers.set(LAYER.VFX);
    this.skyFlashMesh.renderOrder = 18;
    this.skyFlashMesh.frustumCulled = false;
    this.root.add(this.skyFlashMesh);

    /* ---- 5. Defined Electric-Blue Orbital Beam ---- */
    this.beamGeo = new CylinderGeometry(1, 1, 18, 32, 24, true);
    this.beamGeo.translate(0, 9.0, 0);

    this.beamCoreMat = createOrbitalBeamMaterial(true);
    this.beamSheathMat = createOrbitalBeamMaterial(false);
    this.beamDistortMat = createBeamDistortionMaterial();

    this.beamCoreMesh = new Mesh(this.beamGeo, this.beamCoreMat);
    this.beamCoreMesh.layers.set(LAYER.VFX);
    this.beamCoreMesh.renderOrder = 13;
    this.beamCoreMesh.frustumCulled = false;

    this.beamSheathMesh = new Mesh(this.beamGeo, this.beamSheathMat);
    this.beamSheathMesh.layers.set(LAYER.VFX);
    this.beamSheathMesh.renderOrder = 14;
    this.beamSheathMesh.frustumCulled = false;

    this.beamDistortMesh = new Mesh(this.beamGeo, this.beamDistortMat);
    this.beamDistortMesh.layers.set(LAYER.DISTORTION);
    this.beamDistortMesh.frustumCulled = false;

    this.root.add(this.beamCoreMesh, this.beamSheathMesh, this.beamDistortMesh);

    /* ---- 5b. 3D Helical Jagged Lightning Filaments ---- */
    this.lightningGeo = buildLightningRibbonGeometry(LIGHTNING_SEGMENTS, LIGHTNING_BOLTS);
    this.lightningMat = createLightningFilamentMaterial();
    this.lightningMesh = new Mesh(this.lightningGeo, this.lightningMat);
    this.lightningMesh.layers.set(LAYER.VFX);
    this.lightningMesh.renderOrder = 15;
    this.lightningMesh.frustumCulled = false;
    this.root.add(this.lightningMesh);

    /* ---- 5c. Blue Shock-Diamond / Mach Rings Around the Beam ---- */
    this.shockRingGeo = new PlaneGeometry(7.2, 7.2).rotateX(-Math.PI / 2);
    this.shockRingMats = [
      createShockRingMaterial(0.17),
      createShockRingMaterial(0.53),
      createShockRingMaterial(0.89)
    ];
    this.shockRingMeshes = this.shockRingMats.map((mat) => {
      const m = new Mesh(this.shockRingGeo, mat);
      m.layers.set(LAYER.VFX);
      m.renderOrder = 15;
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    });

    /* ---- 5d. Beam Impact Foot Spiky Splash Crown ---- */
    this.footCrownGeo = new PlaneGeometry(1, 1);
    this.footCrownMat = createFootCrownMaterial();
    this.footCrownMesh = new Mesh(this.footCrownGeo, this.footCrownMat);
    this.footCrownMesh.position.y = 0.04;
    this.footCrownMesh.layers.set(LAYER.VFX);
    this.footCrownMesh.renderOrder = 14;
    this.footCrownMesh.frustumCulled = false;
    this.root.add(this.footCrownMesh);

    /* ---- 6. Crisp Flat Electric-Blue Disc Shockwave ---- */
    this.discShockGeo = new PlaneGeometry(32.0, 32.0).rotateX(-Math.PI / 2);
    this.discShockMat = createDiscShockwaveMaterial();
    this.discShockMesh = new Mesh(this.discShockGeo, this.discShockMat);
    this.discShockMesh.position.y = 0.042;
    this.discShockMesh.layers.set(LAYER.VFX);
    this.discShockMesh.renderOrder = 9;
    this.discShockMesh.frustumCulled = false;
    this.root.add(this.discShockMesh);

    /* ---- 7. Molten Orange Crater Bed + Dark 3D Broken Stone Plates + Cracks ---- */
    this.craterBedGeo = new PlaneGeometry(9.0, 9.0).rotateX(-Math.PI / 2);
    this.craterBedMat = createCraterBedMaterial();
    this.craterBedMesh = new Mesh(this.craterBedGeo, this.craterBedMat);
    this.craterBedMesh.position.y = 0.025;
    this.craterBedMesh.layers.set(LAYER.VFX);
    this.craterBedMesh.renderOrder = 6;
    this.craterBedMesh.frustumCulled = false;
    this.root.add(this.craterBedMesh);

    // 3D angular dark basalt stone plates (depthWrite = true, renderOrder = 7)
    this._slabSpecs = buildCraterSlabSpecs();
    this.slabGeo = buildCraterPlateGeometry();
    this.slabMat = createCraterSlabMaterial();
    this.slabMesh = new InstancedMesh(this.slabGeo, this.slabMat, SLAB_COUNT);
    this.slabMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.slabMesh.layers.set(LAYER.VFX);
    this.slabMesh.renderOrder = 7;
    this.slabMesh.frustumCulled = false;
    this.root.add(this.slabMesh);

    // Glowing molten radial cracks sit at y = 0.044 (BELOW the raised dark plate tops!)
    // so dark 3D broken stone plates physically frame the fiery orange cracks between them!
    this.moltenCoreGeo = new PlaneGeometry(9.6, 9.6).rotateX(-Math.PI / 2);
    this.moltenCoreMat = createMoltenCoreMaterial();
    this.moltenCoreMesh = new Mesh(this.moltenCoreGeo, this.moltenCoreMat);
    this.moltenCoreMesh.position.y = 0.044;
    this.moltenCoreMesh.layers.set(LAYER.VFX);
    this.moltenCoreMesh.renderOrder = 8;
    this.moltenCoreMesh.frustumCulled = false;
    this.root.add(this.moltenCoreMesh);

    /* ---- 9. Raymarched 3D Volumetric Mushroom Cloud + Flanking Skirt Puffs ---- */
    // Unit box [ -0.5..0.5, 0..1, -0.5..0.5 ] dynamically scaled each frame to tight cloud bounds.
    // Raymarch renders into dedicated half-resolution targets (separate main & reflection RTs
    // so neither reallocates during playback) and upsamples cleanly via mushroomCompositeMat.
    this.mushroomGeo = new BoxGeometry(1.0, 1.0, 1.0);
    this.mushroomGeo.translate(0, 0.5, 0);
    this.mushroomMat = createMushroomVolumeMaterial();
    this.mushroomCompositeMat = createMushroomCompositeMaterial();

    const volRtOpts = {
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      samples: 0
    };
    this._volRT = new RenderTarget(2, 2, volRtOpts);
    this._volRT.texture.generateMipmaps = false;
    this._volReflRT = new RenderTarget(2, 2, volRtOpts);
    this._volReflRT.texture.generateMipmaps = false;

    this._volScene = new Scene();
    this._volScene.matrixWorldAutoUpdate = false;
    this._volMesh = new Mesh(this.mushroomGeo, this.mushroomMat);
    this._volMesh.matrixAutoUpdate = false;
    this._volMesh.frustumCulled = false;
    this._volMesh.layers.enableAll();
    this._volScene.add(this._volMesh);

    this.mushroomCompositeMat.uniforms.tVolume.value = this._volRT.texture;
    this.mushroomCompositeMat.uniforms.tVolumeRefl.value = this._volReflRT.texture;

    this.mushroomMesh = new Mesh(this.mushroomGeo, this.mushroomCompositeMat);
    this.mushroomMesh.layers.set(LAYER.VFX);
    this.mushroomMesh.renderOrder = 16;
    this.mushroomMesh.frustumCulled = false;
    this.root.add(this.mushroomMesh);

    this._skirtCloud = buildAnalyticCloudGeometry(SKIRT_PUFF_COUNT);
    this.skirtMat = createSkirtPuffMaterial();
    this.skirtMesh = new Mesh(this._skirtCloud.geo, this.skirtMat);
    this.skirtMesh.layers.set(LAYER.VFX);
    this.skirtMesh.renderOrder = 14;
    this.skirtMesh.frustumCulled = false;
    this.root.add(this.skirtMesh);

    /* ---- 10. GPU-Analytic Spark & Ember Clouds ---- */
    this._blueSparks = buildAnalyticCloudGeometry(BLUE_SPARK_COUNT);
    this.blueSparkMat = createAnalyticSparkMaterial({
      gravity: -2.2,
      drag: 0.36,
      stretch: 0.42,
      riseMode: 0.0,
      colorCore: '#dff8ff',
      colorMid: '#18b4ff',
      colorTail: '#064ee8'
    });
    this.blueSparkMesh = new Mesh(this._blueSparks.geo, this.blueSparkMat);
    this.blueSparkMesh.layers.set(LAYER.VFX);
    this.blueSparkMesh.renderOrder = 15;
    this.blueSparkMesh.frustumCulled = false;
    this.root.add(this.blueSparkMesh);

    this._orangeSparks = buildAnalyticCloudGeometry(ORANGE_SPARK_COUNT);
    this.orangeSparkMat = createAnalyticSparkMaterial({
      gravity: -3.5,
      drag: 0.28,
      stretch: 0.42,
      riseMode: 0.0,
      colorCore: '#ffefb4',
      colorMid: '#ff7410',
      colorTail: '#d82002'
    });
    this.orangeSparkMesh = new Mesh(this._orangeSparks.geo, this.orangeSparkMat);
    this.orangeSparkMesh.layers.set(LAYER.VFX);
    this.orangeSparkMesh.renderOrder = 17;
    this.orangeSparkMesh.frustumCulled = false;
    this.root.add(this.orangeSparkMesh);

    this._embers = buildAnalyticCloudGeometry(EMBER_COUNT);
    this.emberMat = createAnalyticSparkMaterial({
      gravity: 0.26,
      drag: 0.55,
      stretch: 0.14,
      riseMode: 1.0,
      colorCore: '#ffe69c',
      colorMid: '#ff6c10',
      colorTail: '#c41e02'
    });
    this.emberMesh = new Mesh(this._embers.geo, this.emberMat);
    this.emberMesh.layers.set(LAYER.VFX);
    this.emberMesh.renderOrder = 17;
    this.emberMesh.frustumCulled = false;
    this.root.add(this.emberMesh);

    /* ---- 11. Training-Dummy Specific Effects: Lock-On Dots, Arc Bolts & Sparks ---- */
    this.targetDotGeo = new PlaneGeometry(1, 1);
    this.targetDotMats = [];
    this.targetDotMeshes = [];
    for (let i = 0; i < DUMMY_NAMES.length; i++) {
      const mat = createTargetDotMaterial(i * 1.73 + 0.31);
      const mesh = new Mesh(this.targetDotGeo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 15;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.targetDotMats.push(mat);
      this.targetDotMeshes.push(mesh);
    }

    this._dummyArcs = buildDummyArcBoltGeometry(DUMMY_ARC_SEGMENTS, DUMMY_ARC_BOLT_COUNT);
    this.dummyArcMat = createDummyArcBoltMaterial();
    this.dummyArcMesh = new Mesh(this._dummyArcs.geo, this.dummyArcMat);
    this.dummyArcMesh.layers.set(LAYER.VFX);
    this.dummyArcMesh.renderOrder = 16;
    this.dummyArcMesh.frustumCulled = false;
    this.root.add(this.dummyArcMesh);

    this._dummyBlueSparks = buildAnalyticCloudGeometry(DUMMY_BLUE_SPARK_COUNT);
    this.dummyBlueSparkMat = createAnalyticSparkMaterial({
      gravity: -4.2,
      drag: 0.48,
      stretch: 0.36,
      riseMode: 0.0,
      colorCore: '#e8fbff',
      colorMid: '#24b8ff',
      colorTail: '#0852ec'
    });
    this.dummyBlueSparkMesh = new Mesh(this._dummyBlueSparks.geo, this.dummyBlueSparkMat);
    this.dummyBlueSparkMesh.layers.set(LAYER.VFX);
    this.dummyBlueSparkMesh.renderOrder = 16;
    this.dummyBlueSparkMesh.frustumCulled = false;
    this.root.add(this.dummyBlueSparkMesh);

    this._dummyEmbers = buildAnalyticCloudGeometry(DUMMY_EMBER_COUNT);
    this.dummyEmberMat = createAnalyticSparkMaterial({
      gravity: -3.6,
      drag: 0.35,
      stretch: 0.24,
      riseMode: 0.0,
      colorCore: '#ffe8a2',
      colorMid: '#ff6e12',
      colorTail: '#c82204'
    });
    this.dummyEmberMesh = new Mesh(this._dummyEmbers.geo, this.dummyEmberMat);
    this.dummyEmberMesh.layers.set(LAYER.VFX);
    this.dummyEmberMesh.renderOrder = 17;
    this.dummyEmberMesh.frustumCulled = false;
    this.root.add(this.dummyEmberMesh);

    this._dummyHitTimes = { back: 2.085, left: 2.085, right: 2.085 };
    this._discHitTime = 2.085;

    this._resetVisualState();
  }

  get firstCastMeshes() {
    return [this.laserCoreMesh, this.laserGlowMesh, this.floorRingsMesh,
      ...this.reticleGroups[0].children, this.targetDotMeshes[0]];
  }

  get instanceCount() {
    let count = 0;
    if (this.lightningMesh?.visible) count += LIGHTNING_BOLTS;
    if (this.slabMesh?.visible) count += SLAB_COUNT;
    if (this.skirtMesh?.visible) count += SKIRT_PUFF_COUNT;
    if (this.blueSparkMesh?.visible) count += BLUE_SPARK_COUNT;
    if (this.orangeSparkMesh?.visible) count += ORANGE_SPARK_COUNT;
    if (this.emberMesh?.visible) count += EMBER_COUNT;
    if (this.dummyArcMesh?.visible) count += DUMMY_ARC_BOLT_COUNT;
    if (this.dummyBlueSparkMesh?.visible) count += DUMMY_BLUE_SPARK_COUNT;
    if (this.dummyEmberMesh?.visible) count += DUMMY_EMBER_COUNT;
    return count;
  }

  _resetVisualState() {
    this.laserCoreMesh.visible = false;
    this.laserGlowMesh.visible = false;
    this.floorRingsMesh.visible = false;
    for (let i = 0; i < RETICLE_COUNT; i++) this.reticleGroups[i].visible = false;
    this.skyFlashMesh.visible = false;
    this.beamCoreMesh.visible = false;
    this.beamSheathMesh.visible = false;
    this.beamDistortMesh.visible = false;
    this.lightningMesh.visible = false;
    for (let i = 0; i < this.shockRingMeshes.length; i++) this.shockRingMeshes[i].visible = false;
    this.footCrownMesh.visible = false;
    this.discShockMesh.visible = false;
    this.craterBedMesh.visible = false;
    this.moltenCoreMesh.visible = false;
    this.slabMesh.visible = false;
    this.mushroomMesh.visible = false;
    this.skirtMesh.visible = false;
    this.blueSparkMesh.visible = false;
    this.orangeSparkMesh.visible = false;
    this.emberMesh.visible = false;
    for (let i = 0; i < this.targetDotMeshes.length; i++) this.targetDotMeshes[i].visible = false;
    this.dummyArcMesh.visible = false;
    this.dummyBlueSparkMesh.visible = false;
    this.dummyEmberMesh.visible = false;

    for (let i = 0; i < SLAB_COUNT; i++) this.slabMesh.setMatrixAt(i, _zeroMatrix);
    this.slabMesh.instanceMatrix.needsUpdate = true;
  }

  _initTrajectories() {
    /* ---- 1. Sideways Electric-Blue Shockwave Sparks (f13-f18) ---- */
    {
      const { geo, start, vel, params } = this._blueSparks;
      for (let i = 0; i < BLUE_SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        // Strongly bias sparks sideways (left & right arcs skimming across the disc!)
        const side = i % 2 === 0 ? 0.0 : Math.PI;
        const spread = (rng.random() - 0.5) * 1.45;
        const az = rng.random() < 0.78 ? side + spread : rng.random() * Math.PI * 2;
        const elev = 0.06 + Math.pow(rng.random(), 1.35) * 0.40;
        const ce = Math.cos(elev);
        const r0 = 0.55 + rng.random() * 0.95;
        const spd = 5.4 + rng.random() * 7.8;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.14 + rng.random() * 0.42;
        start[i3 + 2] = Math.sin(az) * r0 * 0.72;

        vel[i3 + 0] = Math.cos(az) * ce * spd;
        vel[i3 + 1] = Math.sin(elev) * spd + 0.55;
        vel[i3 + 2] = Math.sin(az) * ce * spd * 0.65;

        params[i4 + 0] = rng.random() * 0.34;
        params[i4 + 1] = 0.54 + rng.random() * 0.50;
        params[i4 + 2] = 0.068 + rng.random() * 0.052; // punchy sideways electric-cyan teardrop sparks!
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 2. Fiery Orange Ballistic Burst Streaks (f16-f29+) ---- */
    {
      const { geo, start, vel, params } = this._orangeSparks;
      for (let i = 0; i < ORANGE_SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = rng.random() * Math.PI * 2;
        const tier = rng.random();
        const elev = tier > 0.32
          ? 0.24 + rng.random() * 0.76
          : 0.68 + rng.random() * 0.46;
        const ce = Math.cos(elev);
        const r0 = 0.30 + rng.random() * 0.68;
        const spd = tier > 0.32
          ? 3.8 + rng.random() * 4.8
          : 5.0 + rng.random() * 4.0;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.14 + rng.random() * 0.34;
        start[i3 + 2] = Math.sin(az) * r0;

        vel[i3 + 0] = Math.cos(az) * ce * spd;
        vel[i3 + 1] = Math.sin(elev) * spd + 0.78;
        vel[i3 + 2] = Math.sin(az) * ce * spd * 0.80;

        params[i4 + 0] = i < 68 ? rng.random() * 0.30 : 0.32 + rng.random() * 1.15;
        params[i4 + 1] = 1.30 + rng.random() * 1.55;
        params[i4 + 2] = 0.056 + rng.random() * 0.046;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 3. Rising Molten Crater Embers (f18-f29+) ---- */
    {
      const { geo, start, vel, params } = this._embers;
      for (let i = 0; i < EMBER_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = rng.random() * Math.PI * 2;
        const r0 = 0.24 + Math.pow(rng.random(), 0.72) * 1.45;
        const outSpd = 0.55 + rng.random() * 1.45;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.08 + rng.random() * 0.35;
        start[i3 + 2] = Math.sin(az) * r0;

        vel[i3 + 0] = Math.cos(az) * outSpd;
        vel[i3 + 1] = 1.35 + rng.random() * 1.95;
        vel[i3 + 2] = Math.sin(az) * outSpd;

        params[i4 + 0] = rng.random() * 1.85;
        params[i4 + 1] = 1.80 + rng.random() * 1.65;
        params[i4 + 2] = 0.038 + rng.random() * 0.040;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 4. Soft Flanking Ground-Skirt Smoke Puffs ---- */
    {
      const { geo, start, vel, params } = this._skirtCloud;
      for (let i = 0; i < SKIRT_PUFF_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const side = i % 3;
        let az;
        if (side === 0) {
          az = -0.35 + rng.random() * 0.65;
        } else if (side === 1) {
          az = Math.PI - 0.30 + rng.random() * 0.65;
        } else {
          az = -Math.PI * 0.5 + (rng.random() - 0.5) * 1.5;
        }
        const r0 = 1.38 + rng.random() * 0.85;
        const outSpd = 0.44 + rng.random() * 0.68;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.45 + rng.random() * 0.48;
        start[i3 + 2] = Math.sin(az) * r0 * 0.85;

        vel[i3 + 0] = Math.cos(az) * outSpd;
        vel[i3 + 1] = 0.12 + rng.random() * 0.24;
        vel[i3 + 2] = Math.sin(az) * outSpd * 0.82;

        params[i4 + 0] = rng.random() * 0.72;
        params[i4 + 1] = 2.8 + rng.random() * 1.5;
        params[i4 + 2] = 1.36 + rng.random() * 0.82;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }
  }

  /** Evaluate the exact electric-blue disc shockwave outer radius at shot time `t`. */
  _evalDiscOuterR(t) {
    if (t < T_DISC_START) return 0;
    const dAge = t - T_DISC_START;
    let outerR;
    if (t < 2.25) {
      outerR = lerp(0.90, 5.65, Easing.outQuad(saturate(dAge / 0.43)));
    } else {
      outerR = lerp(5.65, 15.1, Easing.outCubic(saturate((t - 2.25) / 1.15)));
    }
    return outerR * this.config.shockwaveRadius;
  }

  /** Solve exact shot time `t` when the disc shockwave reaches horizontal distance `radius`. */
  _computeDiscHitTime(radius = DUMMY_RING_RADIUS) {
    const rScale = Math.max(0.25, this.config.shockwaveRadius);
    const rUnscaled = radius / rScale;
    if (rUnscaled <= 0.90) return T_DISC_START;
    if (rUnscaled <= 5.65) {
      const frac = clamp((rUnscaled - 0.90) / (5.65 - 0.90), 0.0, 1.0);
      const u = 1.0 - Math.sqrt(Math.max(0.0, 1.0 - frac)); // exact inverse of Easing.outQuad
      return T_DISC_START + u * 0.43;
    }
    const frac = clamp((rUnscaled - 5.65) / (15.1 - 5.65), 0.0, 1.0);
    const u = 1.0 - Math.cbrt(Math.max(0.0, 1.0 - frac)); // exact inverse of Easing.outCubic
    return 2.25 + u * 1.15;
  }

  /** Populate deterministic blue sparks jumping off electrified dummies + crater embers landing near them. */
  _initDummyParticles() {
    const rand = createRng('orbital-dummy-fx-v1');
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? DUMMY_NAMES;

    /* ---- 1. Blue electric sparks jumping off each dummy on disc contact & electric phase ---- */
    {
      const { geo, start, vel, params } = this._dummyBlueSparks;
      const perDummy = Math.floor(DUMMY_BLUE_SPARK_COUNT / names.length);
      let idx = 0;
      for (let d = 0; d < names.length; d++) {
        const name = names[d];
        const root = dummies?.get(name);
        const dx = (root ? root.position.x : 0) - this.centre.x;
        const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
        const len = Math.hypot(dx, dz) || 1;
        const rx = dx / len;
        const rz = dz / len;
        const tx = -rz;
        const tz = rx;
        const hitDelta = (this._dummyHitTimes[name] ?? this._discHitTime) - this._discHitTime;

        for (let k = 0; k < perDummy && idx < DUMMY_BLUE_SPARK_COUNT; k++, idx++) {
          const i3 = idx * 3;
          const i4 = idx * 4;
          const sideOff = (rand.random() - 0.5) * 0.68;
          const radOff = (rand.random() - 0.5) * 0.36;
          start[i3 + 0] = dx + tx * sideOff + rx * radOff;
          start[i3 + 1] = 0.95 + rand.random() * 1.78;
          start[i3 + 2] = dz + tz * sideOff + rz * radOff;

          const burstSpd = 2.4 + rand.random() * 3.0;
          const latSpd = (rand.random() - 0.5) * 4.0;
          vel[i3 + 0] = rx * burstSpd + tx * latSpd;
          vel[i3 + 1] = 1.4 + rand.random() * 2.6;
          vel[i3 + 2] = rz * burstSpd + tz * latSpd;

          // Half burst immediately on contact, half crackle off during the ~1.0s electric decay
          const isImmediate = k < 6;
          params[i4 + 0] = Math.max(0, hitDelta + (isImmediate ? rand.random() * 0.08 : 0.14 + rand.random() * 0.68));
          params[i4 + 1] = 0.42 + rand.random() * 0.42;
          params[i4 + 2] = 0.072 + rand.random() * 0.048;
          params[i4 + 3] = rand.random();
        }
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 2. Molten orange crater embers arcing out & landing near each dummy after collapse ---- */
    {
      const { geo, start, vel, params } = this._dummyEmbers;
      const perDummy = Math.floor(DUMMY_EMBER_COUNT / names.length);
      const dragK = 0.35;
      const grav = -3.6;
      let idx = 0;
      for (let d = 0; d < names.length; d++) {
        const name = names[d];
        const root = dummies?.get(name);
        const dx = (root ? root.position.x : 0) - this.centre.x;
        const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
        const len = Math.hypot(dx, dz) || 1;
        const rx = dx / len;
        const rz = dz / len;
        const tx = -rz;
        const tz = rx;

        for (let k = 0; k < perDummy && idx < DUMMY_EMBER_COUNT; k++, idx++) {
          const i3 = idx * 3;
          const i4 = idx * 4;
          // Launch from crater rim toward the dummy's sector
          const rLaunch = 1.05 + rand.random() * 0.95;
          const launchLat = (rand.random() - 0.5) * 0.95;
          const sx = rx * rLaunch + tx * launchLat;
          const sy = 0.22 + rand.random() * 0.45;
          const sz = rz * rLaunch + tz * launchLat;

          // Aim landing zone just in front of / around each dummy pedestal so embers skitter past it
          const landDist = Math.max(2.0, len - 0.72 + rand.random() * 0.85);
          const landLat = (rand.random() - 0.5) * 1.45;
          const txPos = rx * landDist + tx * landLat;
          const tzPos = rz * landDist + tz * landLat;

          const tLand = 0.68 + rand.random() * 0.44;
          const travelLand = (1.0 - Math.exp(-dragK * tLand)) / dragK;

          start[i3 + 0] = sx;
          start[i3 + 1] = sy;
          start[i3 + 2] = sz;

          vel[i3 + 0] = (txPos - sx) / travelLand;
          vel[i3 + 1] = (0.06 - sy - 0.5 * grav * tLand * tLand) / travelLand;
          vel[i3 + 2] = (tzPos - sz) / travelLand;

          params[i4 + 0] = rand.random() * 1.35;
          params[i4 + 1] = tLand + 0.72 + rand.random() * 0.75;
          params[i4 + 2] = 0.064 + rand.random() * 0.048;
          params[i4 + 3] = rand.random();
        }
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);
    this.slabMat.uniforms.uCenter.value.copy(this.centre);
    this.mushroomMat.uniforms.uCenter.value.copy(this.centre);

    this._beamImpactTriggered = false;
    this._fissuresSpawned = false;
    this._slabsSettled = false;
    this._lastSlabRadius = -1;

    // Compute exact disc shockwave contact time per dummy from actual outerR(t) curve
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? DUMMY_NAMES;
    const preStaggers = { back: 0.0, left: 0.008, right: 0.014 };
    const discStaggers = { back: -0.006, left: 0.0, right: 0.006 };
    const discTwists = { back: 0.18, left: -0.22, right: 0.22 };

    this._discHitTime = this._computeDiscHitTime(DUMMY_RING_RADIUS);
    let minHit = Infinity;
    for (const name of names) {
      const root = dummies?.get(name);
      const dist = root
        ? Math.hypot(root.position.x - this.centre.x, root.position.z - this.centre.z)
        : DUMMY_RING_RADIUS;
      const tHit = this._computeDiscHitTime(dist) + (discStaggers[name] ?? 0);
      this._dummyHitTimes[name] = tHit;
      if (tHit < minHit) minHit = tHit;
    }
    if (Number.isFinite(minHit)) this._discHitTime = minHit;

    this._initTrajectories();
    this._initDummyParticles();
    this._resetVisualState();
    this._updateRetint();

    // Schedule deterministic hits: f12 beam slam pre-shake + f14 disc shockwave knockback
    if (dummies?.hit) {
      const preFlashHex = '#' + _hitPreFlash.getHexString();
      const discFlashHex = '#' + _hitDiscFlash.getHexString();
      for (const name of names) {
        // 1. Beam slam PEAK f12: tiny pre-shake right as orbital lance strikes center
        dummies.hit(name, {
          strength: 0.22,
          time: T_BEAM_LAND + 0.06 + (preStaggers[name] ?? 0),
          stiffness: 165,
          damping: 0.32,
          twist: (name === 'left' ? -1 : 1) * 0.04,
          flashColor: preFlashHex,
          flashIntensity: 0.22
        });

        // 2. Electric disc shockwave contact at r = 4.95 -> strong knockback + blue-white flash
        dummies.hit(name, {
          strength: 1.15,
          time: this._dummyHitTimes[name] ?? this._discHitTime,
          stiffness: 92,
          damping: 0.25,
          twist: discTwists[name] ?? 0.20,
          flashColor: discFlashHex,
          flashIntensity: 0.78
        });
      }
    }

    this.light = this.ctx.lights.acquire();
    this.upperLight = this.ctx.lights.acquire();

    this._sync(0, 0);
  }

  onUpdate(t, dt) {
    this._sync(t, dt);
  }

  /**
   * Pre-render the reduced-resolution volumetric mushroom cloud for both the
   * main camera (`_volRT`) and mirrored reflection camera (`_volReflRT`) before
   * reflection and main render passes open (avoids nested WebGPU render passes).
   */
  preRender(gl, mainCamera, reflCamera) {
    if (!this.mushroomMesh?.visible) return;
    const opacity = this.mushroomMat.uniforms.uOpacity.value;
    if (opacity <= 0.002) return;

    this.mushroomMesh.updateWorldMatrix(true, false);
    this._volMesh.matrix.copy(this.mushroomMesh.matrixWorld);
    this._volMesh.matrixWorld.copy(this.mushroomMesh.matrixWorld);

    gl.getDrawingBufferSize(_drawSize);
    const mainW = Math.max(2, _drawSize.x);
    const mainH = Math.max(2, _drawSize.y);
    const resScale = Math.max(0.25, Math.min(1.0, this.config.mushroomResScale ?? 0.5));
    const volW = Math.max(4, Math.floor(mainW * resScale));
    const volH = Math.max(4, Math.floor(mainH * resScale));

    // Match PlanarReflection's half-res capped target dimensions, then half again for volume raymarch.
    const pr = gl.getPixelRatio();
    const adaptiveCap = Math.min(1, pr);
    const maxReflW = Math.max(64, Math.floor(480 * adaptiveCap));
    const maxReflH = Math.max(64, Math.floor(270 * adaptiveCap));
    const rawReflW = Math.max(64, Math.floor(mainW * 0.5));
    const rawReflH = Math.max(64, Math.floor(mainH * 0.5));
    const reflFit = Math.min(1, maxReflW / rawReflW, maxReflH / rawReflH);
    const reflTargetW = Math.max(64, Math.floor(rawReflW * reflFit));
    const reflTargetH = Math.max(64, Math.floor(rawReflH * reflFit));
    const reflVolW = Math.max(4, Math.floor(reflTargetW * 0.5));
    const reflVolH = Math.max(4, Math.floor(reflTargetH * 0.5));

    const prevTarget = gl.getRenderTarget();
    const prevAutoClear = gl.autoClear;
    gl.getClearColor(_prevClearColor);
    const prevClearAlpha = gl.getClearAlpha();

    gl.autoClear = true;
    gl.setClearColor(0x000000, 0);

    if (mainCamera) {
      if (this._volRT.width !== volW || this._volRT.height !== volH) {
        this._volRT.setSize(volW, volH);
      }
      this.mushroomMat.uniforms.uRayRes.value.set(volW, volH);
      gl.setRenderTarget(this._volRT);
      gl.render(this._volScene, mainCamera);
    }

    if (reflCamera) {
      if (this._volReflRT.width !== reflVolW || this._volReflRT.height !== reflVolH) {
        this._volReflRT.setSize(reflVolW, reflVolH);
      }
      this.mushroomMat.uniforms.uRayRes.value.set(reflVolW, reflVolH);
      gl.setRenderTarget(this._volReflRT);
      gl.render(this._volScene, reflCamera);
    }

    gl.setClearColor(_prevClearColor, prevClearAlpha);
    gl.autoClear = prevAutoClear;
    gl.setRenderTarget(prevTarget);

    this.mushroomCompositeMat.uniforms.tVolume.value = this._volRT.texture;
    this.mushroomCompositeMat.uniforms.tVolumeRefl.value = this._volReflRT.texture;
    this.mushroomCompositeMat.uniforms.uCompositeRes.value.set(mainW, mainH);
  }

  onDestroy() {
    this._resetVisualState();
    this.ctx.lights.release(this.upperLight);
    this.upperLight = null;
    this.ctx.runes?.reset?.();
    this.ctx.dummies?.resetAll?.();
  }

  _triggerBeamImpact() {
    this._beamImpactTriggered = true;
    const expScale = settings.global.explosionIntensity;
    // Camera tremor on impact; NO global white/blue screen flash so sky & arena stay dark!
    this.ctx.shake.add(0.22 * expScale, 4.4, 26);
  }

  _updateRetint() {
    const cfg = this.config;
    const def = DEFAULT_SETTINGS.orbital;
    retintParams(_kLaser, def.colorLaser, cfg.colorLaser);
    retintParams(_kBeamCore, def.colorBeamCore, cfg.colorBeamCore);
    retintParams(_kBeamCyan, def.colorBeamCyan, cfg.colorBeamCyan);
    retintParams(_kBeamDeep, def.colorBeamDeep, cfg.colorBeamDeep);
    retintParams(_kMoltenHot, def.colorMoltenHot, cfg.colorMoltenHot);
    retintParams(_kMoltenOrange, def.colorMoltenOrange, cfg.colorMoltenOrange);

    retintColor(_dummyCyanCol, _defDummyCyanCol, _kBeamCyan);
    retintColor(_dummyRedCol, _defDummyRedCol, _kLaser);
    retintColor(_dummyElecCol, _defDummyElecCol, _kBeamCyan);
    retintColor(_dummyWarmCol, _defDummyWarmCol, _kMoltenOrange);
    retintColor(_dummyBurnCol, _defDummyBurnCol, _kMoltenOrange);
    retintColor(_laserCoreCol, _defLaserCoreCol, _kLaser);
    retintColor(_floorRingCoreCol, _defFloorRingCoreCol, _kLaser);
    retintColor(_skyFlashCoreCol, _defSkyFlashCoreCol, _kLaser);
    retintColor(_lightningCoreCol, _defLightningCoreCol, _kBeamCore);
    retintColor(_shockRingCoreCol, _defShockRingCoreCol, _kBeamCore);
    retintColor(_footCrownCoreCol, _defFootCrownCoreCol, _kBeamCore);
    retintColor(_footCrownWarmCol, _defFootCrownWarmCol, _kMoltenOrange);
    retintColor(_craterBedRedCol, _defCraterBedRedCol, _kMoltenOrange);
    retintColor(_moltenCoreRedCol, _defMoltenCoreRedCol, _kMoltenOrange);
    retintColor(_blueSparkCore, _defBlueSparkCore, _kBeamCore);
    retintColor(_blueSparkTail, _defBlueSparkTail, _kBeamDeep);
    retintColor(_orangeSparkTail, _defOrangeSparkTail, _kMoltenOrange);
    retintColor(_emberTail, _defEmberTail, _kMoltenOrange);
    retintColor(_targetDotCore, _defTargetDotCore, _kLaser);
    retintColor(_dummyArcCore, _defDummyArcCore, _kBeamCore);
    retintColor(_dummyBlueSparkCore, _defDummyBlueSparkCore, _kBeamCore);
    retintColor(_dummyBlueSparkTail, _defDummyBlueSparkTail, _kBeamDeep);
    retintColor(_dummyEmberTail, _defDummyEmberTail, _kMoltenOrange);
    retintColor(_fissureEdgeCol, _defFissureEdgeCol, _kMoltenOrange);
    retintColor(_fissureHotCol, _defFissureHotCol, _kMoltenHot);
    retintColor(_hitPreFlash, _defHitPreFlash, _kBeamCyan);
    retintColor(_hitDiscFlash, _defHitDiscFlash, _kBeamCyan);
    retintColor(_skyFlashLightCol, _defSkyFlashLightCol, _kLaser);
  }

  _spawnMoltenFissures() {
    this._fissuresSpawned = true;
    const cfg = this.config;
    this.ctx.fissures.spawn(this.centre, {
      radius: 3.15 * cfg.craterRadius,
      life: 4.35,
      height: 0.036,
      arms: 5,
      wander: 1.15,
      color: cfg.colorMoltenOrange,
      colorEdge: '#' + _fissureEdgeCol.getHexString(),
      colorHot: '#' + _fissureHotCol.getHexString(),
      colorSeam: '#0a0503'
    });
  }

  _sync(t, dt) {
    this._updateRetint();
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const lingerFade = 1.0 - smoothstep(T_COOL_START + 0.55, this.duration, t);

    if (t >= T_BEAM_SLAM && !this._beamImpactTriggered) this._triggerBeamImpact();
    if (t >= T_CRATER_START + 0.04 && !this._fissuresSpawned) this._spawnMoltenFissures();

    /* ====================================================================== */
    /* 1. Red Targeting Laser (f01-f10)                                       */
    /* ====================================================================== */
    if (t >= T_LASER_START && t < T_BEAM_LAND) {
      this.laserCoreMesh.visible = true;
      this.laserGlowMesh.visible = true;

      const dropU = saturate((t - T_LASER_START) / 0.09);
      const bottomY = lerp(16.0, 0.0, Easing.outQuad(dropU));
      const charge = smoothstep(0.75, 1.52, t);
      const outFade = 1.0 - smoothstep(T_BEAM_SLAM, T_BEAM_LAND, t);
      const coreR = lerp(0.024, 0.030, charge);
      const glowR = lerp(0.085, 0.115, charge);

      this.laserCoreMesh.scale.set(coreR, 1, coreR);
      this.laserGlowMesh.scale.set(glowR, 1, glowR);

      const redCol = getColor(cfg.colorLaser);
      const uCore = this.laserCoreMat.uniforms;
      uCore.uBottomY.value = bottomY;
      uCore.uCharge.value = charge;
      uCore.uOpacity.value = outFade * gOp;
      uCore.uIntensity.value = cfg.laserIntensity;
      uCore.uColorCore.value.copy(_laserCoreCol);
      uCore.uColorRed.value.copy(redCol);

      const uGlow = this.laserGlowMat.uniforms;
      uGlow.uBottomY.value = bottomY;
      uGlow.uCharge.value = charge;
      uGlow.uOpacity.value = outFade * gOp;
      uGlow.uIntensity.value = cfg.laserIntensity;
      uGlow.uColorCore.value.copy(_laserCoreCol);
      uGlow.uColorRed.value.copy(redCol);
    } else {
      this.laserCoreMesh.visible = false;
      this.laserGlowMesh.visible = false;
    }

    /* ====================================================================== */
    /* 2. Floor Concentric Red Target Rings (f01-f15)                         */
    /* Vivid in f03-f12; fades cleanly away as the blue disc peaks at f15!    */
    /* ====================================================================== */
    if (t >= 0.05 && t < 2.34) {
      this.floorRingsMesh.visible = true;
      const charge = smoothstep(0.60, 1.50, t);
      const postFade = 1.0 - smoothstep(1.94, 2.32, t);
      const rScale = cfg.targetRingScale;

      const a1 = smoothstep(0.06, 0.14, t) * postFade;
      const a2 = smoothstep(0.22, 0.34, t) * postFade;
      const a3 = smoothstep(0.46, 0.62, t) * postFade;

      const r1 = lerp(0.86, 1.15, smoothstep(0.08, 1.25, t)) + smoothstep(1.55, 2.02, t) * 0.22;
      const r2 = lerp(1.55, 2.22, smoothstep(0.24, 1.25, t)) + smoothstep(1.55, 2.02, t) * 0.28;
      const r3 = lerp(2.35, 3.45, smoothstep(0.46, 1.35, t)) + smoothstep(1.55, 2.06, t) * 0.45;

      const u = this.floorRingsMat.uniforms;
      u.uR1.value = r1 * rScale;
      u.uR2.value = r2 * rScale;
      u.uR3.value = r3 * rScale;
      u.uA1.value = a1;
      u.uA2.value = a2;
      u.uA3.value = a3;
      u.uCharge.value = charge;
      u.uOpacity.value = gOp;
      u.uIntensity.value = lerp(0.95, 1.18, charge) * cfg.laserIntensity;
      u.uColorCore.value.copy(_floorRingCoreCol);
      u.uColorRed.value.copy(getColor(cfg.colorLaser));
    } else {
      this.floorRingsMesh.visible = false;
    }

    /* ====================================================================== */
    /* 3. Descending Holographic Reticle Rings (f02-f10)                      */
    /* ====================================================================== */
    if (t >= 0.16 && t < T_BEAM_SLAM + 0.04) {
      const cutFade = 1.0 - smoothstep(T_BEAM_SLAM - 0.04, T_BEAM_SLAM + 0.03, t);
      for (let i = 0; i < RETICLE_COUNT; i++) {
        const spec = RETICLE_SPECS[i];
        const tOn = spec[0];
        const y0 = spec[1];
        const yLock = spec[2];
        const r0 = spec[3];
        const rLock = spec[4];
        const spin = spec[5];
        const grp = this.reticleGroups[i];
        if (t < tOn) {
          grp.visible = false;
          continue;
        }
        grp.visible = true;
        const p = saturate((t - tOn) / (1.48 - tOn));
        const easeP = Easing.inOutQuad(p);
        const y = lerp(y0, yLock, easeP);
        const rad = lerp(r0, rLock, easeP);
        const fadeIn = smoothstep(0.0, 0.09, t - tOn);

        grp.position.set(0, y, 0);
        const u = this.reticleMats[i].uniforms;
        u.uRadius.value = rad;
        u.uThickness.value = lerp(0.95, 0.76, easeP);
        u.uOpacity.value = fadeIn * cutFade * gOp;
        u.uSpin.value = spin;
        u.uIntensity.value = lerp(0.95, 0.72, smoothstep(1.10, 1.50, t));
        u.uRetintLaser.value.copy(_kLaser);
        u.uRetintBeamCore.value.copy(_kBeamCore);
      }
    } else {
      for (let i = 0; i < RETICLE_COUNT; i++) this.reticleGroups[i].visible = false;
    }

    /* ====================================================================== */
    /* 4. Sky Flash with Thin Horizontal Anamorphic Streak (f08-f12)          */
    /* ====================================================================== */
    if (t >= T_SKY_FLASH && t < 1.94) {
      this.skyFlashMesh.visible = true;
      this.skyFlashMesh.position.set(0, cfg.skyFlashHeight, 0);

      const rise = Easing.outCubic(saturate((t - T_SKY_FLASH) / 0.10));
      const starFade = 1.0 - smoothstep(T_BEAM_SLAM - 0.02, T_BEAM_LAND + 0.06, t);
      const streakFade = 1.0 - smoothstep(T_BEAM_SLAM + 0.06, 1.92, t);
      const raySharp = smoothstep(1.18, 1.52, t);

      const u = this.skyFlashMat.uniforms;
      u.uStarIntensity.value = rise * starFade * cfg.skyFlashIntensity * gOp;
      u.uStreakIntensity.value = rise * streakFade * cfg.skyFlashIntensity * gOp;
      u.uRaySharpness.value = raySharp;
      u.uColorCore.value.copy(_skyFlashCoreCol);
      u.uColorRed.value.copy(getColor(cfg.colorLaser));
    } else {
      this.skyFlashMesh.visible = false;
    }

    /* ====================================================================== */
    /* 5 & 8. Defined Electric-Blue Orbital Beam, Lightning & Blue Rings      */
    /* ====================================================================== */
    if (t >= T_BEAM_SLAM && t < T_BEAM_OUT) {
      this.beamCoreMesh.visible = true;
      this.beamSheathMesh.visible = true;
      this.beamDistortMesh.visible = true;

      const slamU = saturate((t - T_BEAM_SLAM) / (T_BEAM_LAND - T_BEAM_SLAM));
      const slamBottom = lerp(14.0, 0.0, Easing.outQuad(slamU));

      // Defined core (~0.5 m wide -> r ~0.29 at f12, 0.21 at f15, 0.11 at f18)
      // inside a ~1.2 m deeply saturated electric-blue sheath!
      let coreR;
      if (t < 1.80) {
        coreR = lerp(0.36, 0.29, (t - T_BEAM_SLAM) / 0.24);
      } else if (t < T_BEAM_COLLAPSE) {
        coreR = lerp(0.29, 0.18, (t - 1.80) / (T_BEAM_COLLAPSE - 1.80));
      } else {
        const colU = saturate((t - T_BEAM_COLLAPSE) / (T_BEAM_OUT - T_BEAM_COLLAPSE));
        coreR = lerp(0.18, 0.022, Math.pow(colU, 0.72));
      }
      coreR *= cfg.beamRadius;
      const sheathR = coreR * 2.35;
      const collapseFade = 1.0 - smoothstep(T_BEAM_OUT - 0.14, T_BEAM_OUT, t);

      this.beamCoreMesh.scale.set(coreR, 1, coreR);
      this.beamSheathMesh.scale.set(sheathR, 1, sheathR);
      this.beamDistortMesh.scale.set(sheathR * 1.25, 1, sheathR * 1.25);

      const coreCol = getColor(cfg.colorBeamCore);
      const cyanCol = getColor(cfg.colorBeamCyan);
      const deepCol = getColor(cfg.colorBeamDeep);

      const uCore = this.beamCoreMat.uniforms;
      uCore.uSlamBottom.value = slamBottom;
      uCore.uOpacity.value = collapseFade * gOp;
      uCore.uIntensity.value = cfg.beamIntensity * lerp(1.0, 0.88, smoothstep(1.8, 2.8, t));
      uCore.uColorCore.value.copy(coreCol);
      uCore.uColorCyan.value.copy(cyanCol);
      uCore.uColorDeep.value.copy(deepCol);

      const uSheath = this.beamSheathMat.uniforms;
      uSheath.uSlamBottom.value = slamBottom;
      uSheath.uOpacity.value = collapseFade * gOp;
      uSheath.uIntensity.value = cfg.beamIntensity * lerp(0.95, 0.68, smoothstep(1.9, 2.9, t));
      uSheath.uColorCore.value.copy(coreCol);
      uSheath.uColorCyan.value.copy(cyanCol);
      uSheath.uColorDeep.value.copy(deepCol);

      this.beamDistortMat.uniforms.uStrength.value =
        0.32 * collapseFade * settings.global.distortion;
    } else {
      this.beamCoreMesh.visible = false;
      this.beamSheathMesh.visible = false;
      this.beamDistortMesh.visible = false;
    }

    /* ---- 5b. 3D Helical Jagged Lightning Filaments ---- */
    if (t >= T_BEAM_SLAM + 0.02 && t < T_WISP_OUT) {
      this.lightningMesh.visible = true;
      const lu = this.lightningMat.uniforms;
      const inResidual = t >= T_BEAM_OUT;

      if (!inResidual) {
        const colU = saturate((t - T_BEAM_COLLAPSE) / (T_BEAM_OUT - T_BEAM_COLLAPSE));
        const rBolt = lerp(0.76, 0.24, Math.pow(colU, 0.82)) * cfg.beamRadius;
        const fadeIn = smoothstep(T_BEAM_SLAM + 0.02, T_BEAM_SLAM + 0.08, t);
        const fadeCol = lerp(1.0, 0.48, colU);

        lu.uRadius.value = rBolt;
        lu.uTopSpread.value = lerp(0.42, 0.28, colU);
        lu.uWidth.value = lerp(0.068, 0.036, colU);
        lu.uJitter.value = lerp(0.36, 0.24, colU);
        lu.uMinY.value = 0.0;
        lu.uActiveCount.value = colU > 0.35 ? 2.0 : 4.0;
        lu.uOpacity.value = fadeIn * fadeCol * gOp;
        lu.uIntensity.value = 0.98 * cfg.lightningIntensity;
      } else {
        const wispU = saturate((t - T_BEAM_OUT) / (T_WISP_OUT - T_BEAM_OUT));
        lu.uRadius.value = 0.24;
        lu.uTopSpread.value = 0.32;
        lu.uWidth.value = lerp(0.048, 0.026, wispU);
        lu.uJitter.value = 0.42;
        lu.uMinY.value = lerp(2.5, 3.8, wispU);
        lu.uActiveCount.value = 1.0;
        lu.uOpacity.value = (1.0 - Easing.inQuad(wispU)) * 0.58 * gOp;
        lu.uIntensity.value = 0.85 * cfg.lightningIntensity;
      }
      lu.uColorCore.value.copy(_lightningCoreCol);
      lu.uColorCyan.value.copy(getColor(cfg.colorBeamCyan));
    } else {
      this.lightningMesh.visible = false;
    }

    /* ---- 5c. Blue Shock-Diamond / Mach Rings Around the Beam ---- */
    // Lower ring: clearly visible mid-column at f15 (y~1.80, r~1.05) and wide/thin at f18 (y~2.05, r~1.72)
    if (t >= 1.92 && t < 2.98) {
      const m = this.shockRingMeshes[0];
      const u = this.shockRingMats[0].uniforms;
      const p = saturate((t - 1.92) / 1.04);
      m.visible = true;
      m.position.set(0, lerp(1.62, 2.15, p), 0);
      u.uRadius.value = lerp(0.76, 1.92, Easing.outQuad(p));
      u.uThickness.value = lerp(0.92, 0.62, p);
      u.uOpacity.value = smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.76, 1.0, p)) * gOp;
      u.uIntensity.value = 1.02 * cfg.beamIntensity;
      u.uColorCore.value.copy(_shockRingCoreCol);
      u.uColorCyan.value.copy(getColor(cfg.colorBeamCyan));
    } else {
      this.shockRingMeshes[0].visible = false;
    }

    // Upper hero ring: cleanly framed in-view at f15 (y~3.10, r~0.68) and bold cyan halo at f18 (y~3.58, r~1.48)!
    if (t >= 2.08 && t < 3.12) {
      const m = this.shockRingMeshes[1];
      const u = this.shockRingMats[1].uniforms;
      const p = saturate((t - 2.08) / 1.02);
      m.visible = true;
      m.position.set(0, lerp(2.92, 3.85, Easing.outCubic(p)), 0);
      u.uRadius.value = lerp(0.56, 1.85, Easing.outQuad(p));
      u.uThickness.value = lerp(1.15, 1.48, smoothstep(0.15, 0.65, p));
      u.uOpacity.value = smoothstep(0.0, 0.10, p) * (1.0 - smoothstep(0.84, 1.0, p)) * gOp;
      u.uIntensity.value = 1.28 * cfg.beamIntensity;
      u.uColorCore.value.copy(_shockRingCoreCol);
      u.uColorCyan.value.copy(getColor(cfg.colorBeamCyan));
    } else {
      this.shockRingMeshes[1].visible = false;
    }

    // Fast descending column pulse ring (f12-f15)
    if (t >= T_BEAM_LAND && t < 2.45) {
      const m = this.shockRingMeshes[2];
      const u = this.shockRingMats[2].uniforms;
      const cycle = ((t - T_BEAM_LAND) * 2.0) % 1.0;
      const env = smoothstep(0.0, 0.15, cycle) * (1.0 - smoothstep(0.75, 1.0, cycle));
      const fadeOut = 1.0 - smoothstep(2.15, 2.45, t);
      m.visible = true;
      m.position.set(0, lerp(4.2, 0.45, cycle), 0);
      u.uRadius.value = lerp(0.58, 0.85, cycle) * cfg.beamRadius;
      u.uThickness.value = 0.64;
      u.uOpacity.value = env * fadeOut * 0.55 * gOp;
      u.uIntensity.value = 0.85 * cfg.beamIntensity;
      u.uColorCore.value.copy(_shockRingCoreCol);
      u.uColorCyan.value.copy(getColor(cfg.colorBeamCyan));
    } else {
      this.shockRingMeshes[2].visible = false;
    }

    /* ---- 5d. Beam Impact Foot Spiky Splash Crown ---- */
    if (t >= T_BEAM_LAND - 0.02 && t < 2.58) {
      this.footCrownMesh.visible = true;
      const fAge = t - T_BEAM_LAND;
      const grow = Easing.outCubic(saturate(fAge / 0.22));
      const fade = 1.0 - smoothstep(2.18, 2.56, t);
      const warmMix = smoothstep(2.15, 2.45, t);

      const u = this.footCrownMat.uniforms;
      u.uSize.value.set(lerp(2.6, 3.9, grow), lerp(1.05, 1.55, grow));
      u.uOpacity.value = smoothstep(0.0, 0.05, fAge) * fade * gOp;
      u.uIntensity.value = 1.12 * cfg.beamIntensity;
      u.uWarmMix.value = warmMix;
      u.uColorCore.value.copy(_footCrownCoreCol);
      u.uColorCyan.value.copy(getColor(cfg.colorBeamCyan));
      u.uColorWarm.value.copy(_footCrownWarmCol);
    } else {
      this.footCrownMesh.visible = false;
    }

    /* ====================================================================== */
    /* 6. Crisp Flat Electric-Blue Disc Shockwave with Caustic Web (f13-f23)  */
    /* ====================================================================== */
    if (t >= T_DISC_START && t < T_DISC_END) {
      this.discShockMesh.visible = true;
      const dAge = t - T_DISC_START;
      const dNorm = saturate(dAge / (T_DISC_END - T_DISC_START));

      // Calibrated to exact arena landmarks:
      //   f12 (1.80): spiky splash crown + unbroken red rings
      //   f15 (2.25): r~5.65m (right at dummy pedestals!)
      //   f18 (2.70): r~12.2m (past circle, inner hole r~4.8m!)
      //   f21 (3.15): r~14.9m, inner hole r~11.5m (thin electric rim ring!)
      const outerR = this._evalDiscOuterR(t);

      const holeAge = saturate((t - 2.30) / 1.25);
      const innerR = (holeAge > 0 ? lerp(0.0, 14.5, Math.pow(holeAge, 0.88)) : 0.0) * cfg.shockwaveRadius;

      const fadeIn = smoothstep(0.0, 0.10, dAge);
      const fadeOut = 1.0 - smoothstep(0.72, 1.0, dNorm);

      const discScale = Math.min(1.0, (outerR + 2.35) / 16.0);
      this.discShockMesh.scale.set(discScale, 1, discScale);

      const u = this.discShockMat.uniforms;
      u.uMeshScale.value = discScale;
      u.uOuterR.value = outerR;
      u.uInnerR.value = innerR;
      u.uOpacity.value = fadeIn * fadeOut * gOp;
      u.uIntensity.value = 1.05 * cfg.shockwaveIntensity;
      u.uColorCore.value.copy(getColor(cfg.colorBeamCore));
      u.uColorCyan.value.copy(getColor(cfg.colorBeamCyan));
      u.uColorDeep.value.copy(getColor(cfg.colorBeamDeep));
      u.uRetintDeep.value.copy(_kBeamDeep);
    } else {
      this.discShockMesh.visible = false;
    }

    /* ====================================================================== */
    /* 7. Molten Orange Crater: Dark Broken Stone Plates & Glowing Cracks     */
    /* ====================================================================== */
    if (t >= T_CRATER_START) {
      const cAge = t - T_CRATER_START;
      const growth = Easing.outCubic(saturate(cAge / 0.50));
      const coolU = saturate((t - T_COOL_START) / (this.duration - T_COOL_START));
      const heat = (1.0 - Easing.inQuad(coolU) * 0.92) * cfg.craterHeat;
      const fade = lingerFade * gOp;

      this.craterBedMesh.visible = true;
      this.craterBedMesh.scale.setScalar(cfg.craterRadius);
      const bu = this.craterBedMat.uniforms;
      bu.uGrowth.value = growth;
      bu.uHeat.value = heat;
      bu.uFade.value = fade;
      bu.uColorHot.value.copy(getColor(cfg.colorMoltenHot));
      bu.uColorOrange.value.copy(getColor(cfg.colorMoltenOrange));
      bu.uColorRed.value.copy(_craterBedRedCol);

      this.moltenCoreMesh.visible = true;
      this.moltenCoreMesh.scale.setScalar(cfg.craterRadius);
      const cu = this.moltenCoreMat.uniforms;
      cu.uGrowth.value = growth;
      cu.uHeat.value = heat;
      cu.uOpacity.value = smoothstep(0.0, 0.16, cAge) * fade;
      cu.uColorHot.value.copy(getColor(cfg.colorMoltenHot));
      cu.uColorOrange.value.copy(getColor(cfg.colorMoltenOrange));
      cu.uColorRed.value.copy(_moltenCoreRedCol);

      this.slabMesh.visible = true;
      const su = this.slabMat.uniforms;
      su.uHeat.value = heat;
      su.uOpacity.value = fade;
      su.uColorOrange.value.copy(getColor(cfg.colorMoltenOrange));
      su.uColorHot.value.copy(getColor(cfg.colorMoltenHot));

      const sink = Easing.inCubic(saturate((t - (this.duration - 0.8)) / 0.8));
      const slabsAnimating = cAge <= 0.52 || sink > 0.0001 || cfg.craterRadius !== this._lastSlabRadius;
      if (slabsAnimating || !this._slabsSettled) {
        let allEmerged = sink <= 0.0001;
        for (let i = 0; i < SLAB_COUNT; i++) {
          const s = this._slabSpecs[i];
          const emerge = saturate((cAge - s.delay) / 0.24);
          if (emerge < 1.0) allEmerged = false;
          if (emerge <= 0.001) {
            this.slabMesh.setMatrixAt(i, _zeroMatrix);
            continue;
          }
          const pop = Easing.outBack(emerge);
          const rad = s.radius * cfg.craterRadius;
          _pos.set(
            Math.cos(s.az) * rad,
            -s.height * 0.25 + pop * s.height * 0.48 - sink * 0.28,
            Math.sin(s.az) * rad
          );
          _euler.set(s.tiltOut, -s.az + Math.PI * 0.5, s.roll, 'YXZ');
          _quat.setFromEuler(_euler);
          _scale.set(s.width * pop, s.height * pop, s.depth * pop);
          _mat4.compose(_pos, _quat, _scale);
          this.slabMesh.setMatrixAt(i, _mat4);
        }
        this.slabMesh.instanceMatrix.needsUpdate = true;
        this._slabsSettled = allEmerged;
        this._lastSlabRadius = cfg.craterRadius;
      }
    } else {
      this.craterBedMesh.visible = false;
      this.moltenCoreMesh.visible = false;
      this.slabMesh.visible = false;
      this._slabsSettled = false;
    }

    /* ====================================================================== */
    /* 9. Raymarched 3D Volumetric Mushroom Cloud + Flanking Skirt (f17-f29+) */
    /* ====================================================================== */
    if (t >= T_CLOUD_START) {
      const mAge = t - T_CLOUD_START;
      const growth = saturate(mAge / 1.95) * 0.96 + saturate((mAge - 1.95) / 2.2) * 0.04;
      // f18 (mAge=0.30): warm peach-orange fireball bud (capCool = 0.0)
      // f21 (mAge=0.75): fiery peach-orange mushroom with early grey crown (capCool ~ 0.16)
      // f24 (mAge=1.20): sculpted grey cap + fiery orange stem (capCool ~ 0.90)
      // f27 (mAge=1.65): BIG velvety cool-grey cauliflower cap + smoky orange stem (capCool = 1.0, stemCool ~ 0.54)
      const capCool = smoothstep(0.76, 1.38, mAge);
      const stemCool = smoothstep(1.05, 2.35, mAge) * 0.58
                     + saturate((t - T_COOL_START) / (this.duration - T_COOL_START)) * 0.42;
      const fadeIn = smoothstep(0.0, 0.16, mAge);
      const cloudFade = 1.0 - smoothstep(T_COOL_START + 0.35, this.duration, t);
      const mOpacity = fadeIn * cloudFade * gOp;

      // Dynamic tight bounding box wrapping the sculpted mushroom SDF + billow displacement
      const capY = lerp(0.88, 3.00, Math.pow(growth, 0.58));
      const capR = lerp(0.62, 2.15, Math.pow(growth, 0.78));
      const stemBaseR = lerp(0.82, 1.08, growth);
      const boundR = Math.min(3.8, Math.max(capR * 1.28 + 0.30, stemBaseR + 0.48));
      const boundY = Math.min(5.4, capY + capR * 0.86 + 0.32);
      const sc = cfg.mushroomScale;

      this.mushroomMesh.visible = true;
      this.mushroomMesh.scale.set(boundR * 2 * sc, boundY * sc, boundR * 2 * sc);
      const mu = this.mushroomMat.uniforms;
      mu.uAge.value = mAge;
      mu.uGrowth.value = growth;
      mu.uCool.value = capCool;
      mu.uStemCool.value = saturate(stemCool);
      mu.uOpacity.value = mOpacity;
      mu.uIntensity.value = cfg.mushroomFireIntensity;
      mu.uBoxMin.value.set(-boundR, 0.0, -boundR);
      mu.uBoxMax.value.set(boundR, boundY, boundR);
      mu.uColorHot.value.copy(getColor(cfg.colorMoltenHot));
      mu.uColorFire.value.copy(getColor(cfg.colorMoltenOrange));
      mu.uRetintFire.value.copy(_kMoltenOrange);
      this.mushroomCompositeMat.uniforms.uOpacity.value = mOpacity;

      this.skirtMesh.visible = true;
      const sku = this.skirtMat.uniforms;
      sku.uAge.value = mAge;
      sku.uSpread.value = cfg.mushroomScale;
      sku.uOpacity.value = mOpacity;
      sku.uFireCool.value = saturate(stemCool);
      sku.uRetintFire.value.copy(_kMoltenOrange);
    } else {
      this.mushroomMesh.visible = false;
      this.mushroomMat.uniforms.uOpacity.value = 0;
      this.mushroomCompositeMat.uniforms.uOpacity.value = 0;
      this.skirtMesh.visible = false;
    }

    /* ====================================================================== */
    /* 10. GPU-Analytic Sparks & Ballistic Embers                             */
    /* ====================================================================== */
    if (t >= 1.76 && t < 2.95) {
      this.blueSparkMesh.visible = true;
      const u = this.blueSparkMat.uniforms;
      u.uAge.value = t - 1.76;
      u.uIntensity.value = 1.08 * cfg.sparkIntensity;
      u.uOpacity.value = gOp;
      u.uColorCore.value.copy(_blueSparkCore);
      u.uColorMid.value.copy(getColor(cfg.colorBeamCyan));
      u.uColorTail.value.copy(_blueSparkTail);
    } else {
      this.blueSparkMesh.visible = false;
    }

    if (t >= 2.34 && t < this.duration) {
      this.orangeSparkMesh.visible = true;
      const u = this.orangeSparkMat.uniforms;
      u.uAge.value = t - 2.34;
      u.uIntensity.value = 1.15 * cfg.sparkIntensity;
      u.uOpacity.value = lingerFade * gOp;
      u.uColorCore.value.copy(getColor(cfg.colorMoltenHot));
      u.uColorMid.value.copy(getColor(cfg.colorMoltenOrange));
      u.uColorTail.value.copy(_orangeSparkTail);
    } else {
      this.orangeSparkMesh.visible = false;
    }

    if (t >= 2.65 && t < this.duration) {
      this.emberMesh.visible = true;
      const u = this.emberMat.uniforms;
      u.uAge.value = t - 2.65;
      u.uIntensity.value = 1.05 * cfg.sparkIntensity;
      u.uOpacity.value = lingerFade * gOp;
      u.uColorCore.value.copy(getColor(cfg.colorMoltenHot));
      u.uColorMid.value.copy(getColor(cfg.colorMoltenOrange));
      u.uColorTail.value.copy(_emberTail);
    } else {
      this.emberMesh.visible = false;
    }

    this._syncDummies(t, lingerFade);
    this._syncLightingAndRunes(t, dt, lingerFade);
  }

  _syncDummies(t, lingerFade) {
    const dummies = this.ctx.dummies;
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const names = dummies?.names ?? DUMMY_NAMES;

    /* ---- 1. Targeting Lock-On (f02-f11), Electric Status (~1.2s) & Crater Burn ---- */
    const targetEnv = smoothstep(0.18, 0.34, t) * (1.0 - smoothstep(T_BEAM_SLAM - 0.04, T_BEAM_SLAM + 0.02, t));
    const charge = smoothstep(0.60, 1.50, t);
    // Exact floor target-ring pulse phase at r = 4.95 m (matches FLOOR_RINGS_FRAG)
    const ringPulse = 0.5 + 0.5 * Math.sin(t * (6.5 + 7.0 * charge) - DUMMY_RING_RADIUS * 2.2);

    const beamCool = 1.0 - Easing.inQuad(saturate((t - T_COOL_START) / (this.duration - T_COOL_START))) * 0.92;
    const burnIn = smoothstep(T_BEAM_COLLAPSE + 0.05, T_BEAM_OUT + 0.15, t);
    const burnProg = burnIn * lingerFade;
    // Faint char growing on the crater-facing side as the heat builds.
    const burnAmt = burnProg > 0.01 ? 0.24 * burnProg : 0.0;
    const burnGlow = burnProg * beamCool * 0.44 * cfg.craterHeat;
    const warmDummies = smoothstep(2.60, 3.05, t) * lingerFade;

    if (dummies?.setStatus) {
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const tHit = this._dummyHitTimes[name] ?? this._discHitTime;
        const eAge = t - tHit;
        const elecAmt = eAge >= -0.015 && eAge < 1.32
          ? smoothstep(-0.015, 0.035, eAge) * (1.0 - smoothstep(0.16, 1.26, eAge)) * 0.95
          : 0.0;

        // Deterministic thin red lock-on tint flicker during targeting phase
        const lockFlicker = 0.65 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(t * 27.0 + i * 2.1), 2.0);
        const redTintAmt = targetEnv * (0.30 + 0.32 * ringPulse * lockFlicker);
        if (redTintAmt > 0.004) {
          dummies.setTint(name, _dummyRedCol, redTintAmt);
        } else {
          dummies.setTint(name, null, 0);
        }

        dummies.setStatus(name, 'electric', elecAmt, { color: _dummyElecCol });
        dummies.setStatus(name, 'burn', burnAmt, {
          glow: burnGlow,
          color: _dummyBurnCol,
          origin: this.centre
        });

        // Rim choreography: red targeting pulse -> electric-blue surge -> soft warm crater glow
        _dummyRimCol.copy(_dummyCyanCol);
        let rimIntensity = 2.05;
        if (targetEnv > 0.004) {
          const redMix = targetEnv * (0.45 + 0.48 * ringPulse);
          _dummyRimCol.lerp(_dummyRedCol, redMix);
          rimIntensity = lerp(2.05, 2.48, targetEnv * ringPulse);
        } else if (elecAmt > 0.01) {
          _dummyRimCol.lerp(_dummyElecCol, elecAmt * 0.85);
          rimIntensity = lerp(1.65, 2.30, elecAmt);
        } else if (warmDummies > 0.004) {
          _dummyRimCol.lerp(_dummyWarmCol, warmDummies * 0.62);
          rimIntensity = lerp(1.65, 0.78, warmDummies);
        }
        dummies.setRim(name, _dummyRimCol, rimIntensity);
      }

      // Sync dummy spring transforms before sampling live getWorldPosition for dots & arc bolts
      dummies.update(t);
    }

    /* ---- 2. Small Red Laser Lock-On Dot on Each Dummy's Chest (f02-f11) ---- */
    const redCol = getColor(cfg.colorLaser);
    for (let i = 0; i < this.targetDotMeshes.length; i++) {
      const dotMesh = this.targetDotMeshes[i];
      const dotMat = this.targetDotMats[i];
      const name = names[i];
      const lockDelay = i * 0.055;
      const dotIn = smoothstep(0.22 + lockDelay, 0.34 + lockDelay, t);
      const dotOut = 1.0 - smoothstep(T_BEAM_SLAM - 0.04, T_BEAM_SLAM + 0.02, t);
      const dotOp = dotIn * dotOut * gOp;

      if (dotOp > 0.004 && dummies?.getWorldPosition) {
        const root = dummies.get(name);
        dummies.getWorldPosition(name, _dummyPos, 1.14);
        const rotY = root ? root.rotation.y : 0;
        // Sit ~2.8 cm proud of front mannequin chest surface (zLocal ~ 0.20 * 1.65 = 0.33 m)
        dotMesh.position.set(
          _dummyPos.x - this.centre.x + Math.sin(rotY) * 0.36,
          _dummyPos.y - this.centre.y,
          _dummyPos.z - this.centre.z + Math.cos(rotY) * 0.36
        );
        dotMesh.visible = true;

        const lockProg = smoothstep(0.26 + lockDelay, 1.38, t);
        const du = dotMat.uniforms;
        du.uSize.value = lerp(0.40, 0.28, lockProg);
        du.uOpacity.value = dotOp;
        du.uPulse.value = 0.84 + 0.30 * ringPulse;
        du.uLock.value = lockProg;
        du.uColorRed.value.copy(redCol);
        du.uColorCore.value.copy(_targetDotCore);
        du.uRetintLaser.value.copy(_kLaser);
      } else {
        dotMesh.visible = false;
      }
    }

    /* ---- 3. 1-2 Short Arc Bolts from Disc Shockwave Edge to Each Dummy at Contact ---- */
    const outerR = this._evalDiscOuterR(t);
    const arcWindow = t >= this._discHitTime - 0.06 && t < this._discHitTime + 0.38;
    if (arcWindow && dummies?.getWorldPosition) {
      const { geo, start, end, params } = this._dummyArcs;
      let anyVisible = false;
      let boltIdx = 0;

      for (let d = 0; d < names.length; d++) {
        const name = names[d];
        const tHit = this._dummyHitTimes[name] ?? this._discHitTime;
        const relT = t - tHit;
        const root = dummies.get(name);
        const dx = (root ? root.position.x : 0) - this.centre.x;
        const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
        const dist = Math.hypot(dx, dz) || DUMMY_RING_RADIUS;
        const rx = dx / dist;
        const rz = dz / dist;
        const tx = -rz;
        const tz = rx;

        for (let b = 0; b < DUMMY_ARC_BOLTS_PER_DUMMY; b++, boltIdx++) {
          const i3 = boltIdx * 3;
          const i4 = boltIdx * 4;
          const bStart = b === 0 ? -0.045 : -0.008;
          const bEnd = b === 0 ? 0.30 : 0.24;
          const env = smoothstep(bStart, bStart + 0.03, relT) * (1.0 - smoothstep(bEnd - 0.09, bEnd, relT));
          const alpha = env * gOp * (b === 0 ? 1.0 : 0.82);

          if (alpha > 0.008) {
            anyVisible = true;
            // Anchor on approaching disc rim, then track caustic floor just inside pedestal as disc sweeps past
            const rEdge = relT < 0.03
              ? clamp(outerR, Math.max(0.8, dist - 1.05), dist - 0.16)
              : clamp(dist - (b === 0 ? 0.58 : 0.34) - relT * 0.55, Math.max(0.8, dist - 1.15), dist - 0.18);
            const latEdge = (b === 0 ? -0.34 : 0.40) * (d === 1 ? -1 : 1);

            start[i3 + 0] = rx * rEdge + tx * latEdge;
            start[i3 + 1] = 0.08 + b * 0.06;
            start[i3 + 2] = rz * rEdge + tz * latEdge;

            const targetLocalY = b === 0 ? 1.28 : 0.96;
            dummies.getWorldPosition(name, _dummyPos, targetLocalY);
            const latHit = (b === 0 ? 0.14 : -0.15) * (d === 2 ? -1 : 1);
            end[i3 + 0] = _dummyPos.x - this.centre.x + tx * latHit;
            end[i3 + 1] = _dummyPos.y - this.centre.y;
            end[i3 + 2] = _dummyPos.z - this.centre.z + tz * latHit;

            params[i4 + 0] = d * 3.17 + b * 7.41 + 0.65;
            params[i4 + 1] = b === 0 ? 0.068 : 0.050;
            params[i4 + 2] = b === 0 ? 0.28 : 0.22;
            params[i4 + 3] = alpha;
          } else {
            params[i4 + 3] = 0;
          }
        }
      }

      this.dummyArcMesh.visible = anyVisible;
      if (anyVisible) {
        geo.attributes.aStart.needsUpdate = true;
        geo.attributes.aEnd.needsUpdate = true;
        geo.attributes.aParams.needsUpdate = true;
        this.dummyArcMat.uniforms.uIntensity.value = 1.05 * cfg.lightningIntensity;
        this.dummyArcMat.uniforms.uColorCore.value.copy(_dummyArcCore);
        this.dummyArcMat.uniforms.uColorCyan.value.copy(getColor(cfg.colorBeamCyan));
        this.dummyArcMat.uniforms.uRetintCyan.value.copy(_kBeamCyan);
      }
    } else {
      this.dummyArcMesh.visible = false;
    }

    /* ---- 4. Blue Sparks Jumping Off Electrified Dummies (Orbital's spark shader) ---- */
    const sparkAge = t - this._discHitTime;
    if (sparkAge >= 0 && sparkAge < 1.55) {
      this.dummyBlueSparkMesh.visible = true;
      const u = this.dummyBlueSparkMat.uniforms;
      u.uAge.value = sparkAge;
      u.uIntensity.value = 1.02 * cfg.sparkIntensity;
      u.uOpacity.value = (1.0 - smoothstep(1.05, 1.50, sparkAge)) * gOp;
      u.uColorCore.value.copy(_dummyBlueSparkCore);
      u.uColorMid.value.copy(getColor(cfg.colorBeamCyan));
      u.uColorTail.value.copy(_dummyBlueSparkTail);
    } else {
      this.dummyBlueSparkMesh.visible = false;
    }

    /* ---- 5. Molten Crater Embers Landing Near Dummies After Beam Collapse ---- */
    const emberStartT = T_BEAM_COLLAPSE - 0.10;
    if (t >= emberStartT && t < this.duration) {
      this.dummyEmberMesh.visible = true;
      const u = this.dummyEmberMat.uniforms;
      u.uAge.value = t - emberStartT;
      u.uIntensity.value = 1.05 * cfg.sparkIntensity;
      u.uOpacity.value = lingerFade * gOp;
      u.uColorCore.value.copy(getColor(cfg.colorMoltenHot));
      u.uColorMid.value.copy(getColor(cfg.colorMoltenOrange));
      u.uColorTail.value.copy(_dummyEmberTail);
    } else {
      this.dummyEmberMesh.visible = false;
    }
  }

  _syncLightingAndRunes(t, dt, lingerFade) {
    const cfg = this.config;
    const lMul = cfg.lightIntensity;

    // Restrained red tint on inlaid arena runes during targeting/impact (keeps antique gold legible!)
    if (this.ctx.runes?.setGlow) {
      if (t >= 0.35 && t < 2.15) {
        const redIn = smoothstep(0.35, 1.15, t);
        const redOut = 1.0 - smoothstep(1.85, 2.15, t);
        const pulse = 0.90 + 0.10 * Math.sin(t * 9.0);
        _runeColor.copy(getColor(cfg.colorLaser));
        this.ctx.runes.setGlow(_runeColor, 0.14 * redIn * redOut * pulse);
      } else {
        this.ctx.runes.setGlow(_runeColor, 0);
      }
    }

    let i1 = 0;
    let d1 = 12;
    let y1 = 1.0;
    let i2 = 0;
    let d2 = 12;
    let y2 = 3.8;

    if (t >= T_LASER_START && t < T_BEAM_SLAM) {
      const charge = smoothstep(0.05, 1.50, t);
      _lightColor1.copy(getColor(cfg.colorLaser));
      i1 = lerp(2.2, 5.2, charge);
      d1 = 10.5;
      y1 = 0.8;

      if (t >= T_SKY_FLASH) {
        const sf = smoothstep(T_SKY_FLASH, T_SKY_FLASH + 0.14, t);
        _lightColor2.copy(_skyFlashLightCol);
        i2 = 3.2 * sf * cfg.skyFlashIntensity;
        y2 = cfg.skyFlashHeight;
        d2 = 12;
      }
    } else if (t >= T_BEAM_SLAM && t < 2.55) {
      // Restrained localized beam lighting so sky, far floor, and side dummies stay DARK & readable!
      const warmTrans = smoothstep(2.24, 2.55, t);
      _lightColor1.copy(getColor(cfg.colorBeamCyan)).lerp(getColor(cfg.colorMoltenOrange), warmTrans);
      i1 = lerp(6.2, 8.5, warmTrans);
      d1 = 11.5;
      y1 = 1.05;

      _lightColor2.copy(getColor(cfg.colorBeamCyan));
      i2 = lerp(2.2, 1.0, warmTrans);
      d2 = 11.0;
      y2 = 3.0;
    } else if (t >= 2.55) {
      const cool = 1.0 - smoothstep(T_COOL_START, this.duration, t) * 0.92;
      const flicker = 0.93 + 0.07 * Math.sin(t * 13.0) * Math.cos(t * 7.3);
      _lightColor1.copy(getColor(cfg.colorMoltenOrange));
      i1 = 11.5 * cool * flicker * lingerFade;
      d1 = 13.5;
      y1 = 1.05;

      const blueFade = 1.0 - smoothstep(2.55, T_BEAM_OUT, t);
      _lightColor2.copy(getColor(cfg.colorMoltenOrange)).lerp(getColor(cfg.colorBeamCyan), blueFade);
      i2 = lerp(2.4 * cool * lingerFade, 2.8, blueFade);
      d2 = 11.5;
      y2 = lerp(2.2, 3.2, blueFade);
    }

    if (this.light) {
      _lightPos1.set(this.centre.x, y1, this.centre.z);
      this.ctx.lights.set(this.light, _lightPos1, _lightColor1, i1 * lMul, d1, dt);
    }
    if (this.upperLight) {
      _lightPos2.set(this.centre.x, y2, this.centre.z);
      this.ctx.lights.set(this.upperLight, _lightPos2, _lightColor2, i2 * lMul, d2, dt);
    }
  }

  dispose() {
    this.laserGeo.dispose();
    this.laserCoreMat.dispose();
    this.laserGlowMat.dispose();

    this.floorRingsGeo.dispose();
    this.floorRingsMat.dispose();

    this.reticleGeo.dispose();
    for (const m of this.reticleMats) m.dispose();

    this.skyFlashGeo.dispose();
    this.skyFlashMat.dispose();

    this.beamGeo.dispose();
    this.beamCoreMat.dispose();
    this.beamSheathMat.dispose();
    this.beamDistortMat.dispose();

    this.lightningGeo.dispose();
    this.lightningMat.dispose();

    this.shockRingGeo.dispose();
    for (const m of this.shockRingMats) m.dispose();

    this.footCrownGeo.dispose();
    this.footCrownMat.dispose();

    this.discShockGeo.dispose();
    this.discShockMat.dispose();

    this.craterBedGeo.dispose();
    this.craterBedMat.dispose();
    this.moltenCoreGeo.dispose();
    this.moltenCoreMat.dispose();
    this.slabGeo.dispose();
    this.slabMat.dispose();
    this.slabMesh.dispose();

    this.mushroomGeo.dispose();
    this.mushroomMat.dispose();
    this.mushroomCompositeMat.dispose();
    this._volRT.dispose();
    this._volReflRT.dispose();
    this._skirtCloud.geo.dispose();
    this.skirtMat.dispose();

    this._blueSparks.geo.dispose();
    this.blueSparkMat.dispose();
    this._orangeSparks.geo.dispose();
    this.orangeSparkMat.dispose();
    this._embers.geo.dispose();
    this.emberMat.dispose();

    this.targetDotGeo.dispose();
    for (const m of this.targetDotMats) m.dispose();
    this._dummyArcs.geo.dispose();
    this.dummyArcMat.dispose();
    this._dummyBlueSparks.geo.dispose();
    this.dummyBlueSparkMat.dispose();
    this._dummyEmbers.geo.dispose();
    this.dummyEmberMat.dispose();

    super.dispose();
  }
}
