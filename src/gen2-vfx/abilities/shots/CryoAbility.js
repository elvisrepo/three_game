import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Sphere,
  SphereGeometry,
  Vector2,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { settings, DEFAULT_SETTINGS } from '../../config/settings.js';
import { createCrystalGeometry } from '../../assets/ProceduralGeometry.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { getColor, retintParams, retintColor } from '../../utils/color.js';
import { createRng, rng } from '../../utils/rng.js';
import { acquireCryoTextures, releaseCryoTextures } from '../../materials/shots/cryo/CryoTextures.js';
import {
  createSeedMaterial,
  createImpactStarMaterial,
  createDendriteFloorMaterial,
  createIceSpikeMaterial,
  createUprightFernMaterial,
  createIceDomeMaterial,
  createDomeDistortionMaterial,
  createNovaOrbMaterial,
  createNovaCoreMaterial,
  createShatterShockMaterial,
  createShatterBurstMaterial,
  createIceShardMaterial,
  createSnowCloudMaterial,
  createStreakCloudMaterial,
  createGlitterMaterial,
  createGlowDiscMaterial
} from '../../materials/shots/cryo/CryoMaterials.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)                */
/* -------------------------------------------------------------------------- */
const T_IMPACT = 0.37; // between f02 (0.30) and f03 (0.45)
const T_STAR_END = 0.96; // starburst fades cleanly after f06 (0.90)
const T_FOUNTAIN_START = 0.62; // rising ice-spark fountain (f05..f11)
const T_SPIKE_START = 0.66; // f05-f06 compact ice spikes bud around rim
const T_SPIKE_FULL = 1.32; // f09 spikes reach full sculpted height
const T_DOME_START = 1.00; // f07 ice dome emerges
const T_DOME_FULL = 1.78; // f12 (1.80) full dome radius (~4.05 m)
const T_FERN_START = 1.30; // f09-f10 frost ferns climb dome walls
const T_FERN_FULL = 1.82; // f12-f13 ferns traced around dome flanks
const T_CORE_START = 1.84; // f12-f13 volumetric nova core ignites
const T_CRACK_START = 1.88; // f13-f14 3D dome cracks begin
const T_SHATTER = 3.04; // between f20 (3.00) and f21 (3.15) — PEAK!
const T_FADE_START = 4.55; // linger starts fading smoothly over ~2 s
const TOTAL_DURATION = 6.55;

const T_DUMMY_FROST_START = 0.48; // f04 (0.60): dendrite frost reaches the rim -> climbs dummies
const T_DUMMY_FROST_FULL = 2.98; // full frost crust by dome peak (f20)
const T_DUMMY_FROST_FADE_START = 3.48; // f24 (3.60): frost begins fading over ~2 s with the floor
const T_DUMMY_FROST_FADE_END = 5.55;
const DUMMY_RING_RADIUS = 4.95;
const DUMMY_CHIPS_PER_DUMMY = 14;
const DUMMY_CHIP_COUNT = DUMMY_CHIPS_PER_DUMMY * 3;

const CORE_HEIGHT = 1.48;
const SPIKE_CLUSTER_COUNT = 6;
const SPIKES_PER_CLUSTER = 8;
const SPIKE_COUNT = SPIKE_CLUSTER_COUNT * SPIKES_PER_CLUSTER; // 48 translucent crystals in 6 symmetric rim clusters
const SPIKE_RING_RADIUS = 4.68; // outside 4.05 m dome rim; 60° intervals clear all 3 dummies at 30°/150°/270°
const SHARD_COUNT = 260;
const FOUNTAIN_STREAK_COUNT = 64;
const SHATTER_STREAK_COUNT = 125;
const SNOW_PUFF_COUNT = 84;
const GLITTER_COUNT = 220;

/* -------------------------------------------------------------------------- */
/* Reusable scratch objects (zero per-frame heap allocations)                  */
/* -------------------------------------------------------------------------- */
const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _quat2 = new Quaternion();
const _scale = new Vector3();
const _euler = new Euler();
const _upAxis = new Vector3(0, 1, 0);
const _leanAxis = new Vector3();
const _lightPos = new Vector3();
const _lightColor = new Color();
const _flashColor = new Color('#b8f4ff');
const _runeColor = new Color('#36c8f5');
const _dummyHitFlashCol = new Color();
const _dummyFrostCol = new Color();
const _dummyCrackCol = new Color();
const _dummyRimCol = new Color();
const _kCore = new Vector3(0, 1, 1);
const _kIce = new Vector3(0, 1, 1);
const _kDeep = new Vector3(0, 1, 1);

const _defImpactFlash = new Color('#6ce6ff');
const _defShatterFlash = new Color('#8ae8ff');
const _defDummyHitFlash = new Color('#b8eeff');
const _defStarRay = new Color('#1fd8f8');
const _defStarOuter = new Color('#0570b8');
const _defPoolCore = new Color('#58d8ff');
const _defPoolEdge = new Color('#0a5890');
const _defSpikeRim = new Color('#7ce0ff');
const _defUprightCore = new Color('#dff8ff');
const _defUprightIce = new Color('#36aee8');
const _defDomeRim = new Color('#92e0ff');
const _defDomeFern = new Color('#8cd8ff');
const _defDomeCrack = new Color('#2cd8ff');
const _defOrbRing = new Color('#36d8ff');
const _defOrbHalo = new Color('#0956be');
const _defHaloOuter = new Color('#0854ba');
const _defShockRay = new Color('#1fd0f8');
const _defShockOuter = new Color('#0558a8');
const _defBurstRay = new Color('#18c8f2');
const _defShardBody = new Color('#2278be');
const _defShardFrost = new Color('#72c6f2');
const _defShardRim = new Color('#e2f8ff');
const _defStreakCore = new Color('#e8fcff');
const _defStreakEdge = new Color('#1ec6f5');
const _defSnowLight = new Color('#c2e4fa');
const _defSnowMid = new Color('#70acd6');
const _defSnowShadow = new Color('#244a72');
const _defGlitterCore = new Color('#ecfcff');
const _defGlitterEdge = new Color('#36c8f8');
const _defDummyFrost = new Color('#78d4ff');
const _defDummyCrack = new Color('#cef4ff');
const _defDummyRim = new Color('#62dcff');
const _defRuneColor = new Color('#36c8f5');
const _zeroMatrix = new Matrix4().makeScale(0, 0, 0);

/* -------------------------------------------------------------------------- */
/* Procedural geometry builders (called once per pooled instance)              */
/* -------------------------------------------------------------------------- */

/**
 * Smooth plump waterdrop/teardrop crystal matching f00-f02.
 */
function buildTeardropGeometry() {
  const pts = [];
  const segs = 36;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * 1.28;
    const sinPi = Math.sin(t * Math.PI);
    const r = Math.pow(Math.max(0, sinPi), 0.72) * Math.pow(Math.max(0, 1.0 - t * 0.56), 0.78) * 0.44;
    pts.push(new Vector2(Math.max(0.001, r), y));
  }
  const geo = new LatheGeometry(pts, 32);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Organic faceted frosted ice dome chunk (10-sided beveled ice chip).
 */
function buildIceChunkGeometry() {
  const rand = createRng('cryo-chunk-geo-v4');
  const sides = 10;
  const topRing = [];
  const botRing = [];
  const thick = 0.24;

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + (rand.random() - 0.5) * 0.16;
    const rx = 0.80 + rand.random() * 0.28;
    const rz = 0.58 + rand.random() * 0.26;
    const x = Math.cos(a) * rx;
    const z = Math.sin(a) * rz;
    const yOff = (rand.random() - 0.5) * 0.05;
    topRing.push([x * 0.78, thick * 0.5 + yOff, z * 0.78]);
    botRing.push([x, -thick * 0.5 + yOff, z]);
  }

  const topCenter = [0, thick * 0.74, 0];
  const botCenter = [0, -thick * 0.62, 0];
  const positions = [];
  const push = (v) => positions.push(v[0], v[1], v[2]);

  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    push(topCenter); push(topRing[i]); push(topRing[j]);
    push(botCenter); push(botRing[j]); push(botRing[i]);
    push(botRing[i]); push(botRing[j]); push(topRing[i]);
    push(botRing[j]); push(topRing[j]); push(topRing[i]);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a reusable instanced billboard cloud geometry with per-instance
 * `aStart`, `aVel`, and `aParams (delay, life, size, seed)` attributes.
 * Evaluated 100% analytically on the GPU so deterministic seeking is rock-solid.
 */
function createAnalyticCloudGeometry(count) {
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

/**
 * Deterministic 360° symmetric layout for 6 translucent ice-crystal clusters
 * (8 crystals each = 48 total) spaced every 60° around the outer dome rim
 * (0°, 60°, 120°, 180°, 240°, 300° — cleanly between the 3 rim dummies at 30°/150°/270°).
 */
function buildSpikeLayout() {
  const rand = createRng('cryo-spike-layout-v8');
  const specs = [];
  const centers = [];

  for (let c = 0; c < SPIKE_CLUSTER_COUNT; c++) {
    const clusterAngle = (c / SPIKE_CLUSTER_COUNT) * Math.PI * 2; // 0°, 60°, 120°, 180°, 240°, 300°
    const cx = Math.cos(clusterAngle) * SPIKE_RING_RADIUS;
    const cz = Math.sin(clusterAngle) * SPIKE_RING_RADIUS;
    centers.push({ x: cx, z: cz });

    // Side clusters (0° and 180°) stay slightly taller to anchor the classic silhouette;
    // front/back clusters stay cohesive & sculptural without obstructing the dome core.
    const isFlank = c === 0 || c === 3;
    const heightScale = isFlank ? 1.0 : 0.88;

    for (let i = 0; i < SPIKES_PER_CLUSTER; i++) {
      const isOuter = i >= Math.floor(SPIKES_PER_CLUSTER * 0.45);
      const frac = i / SPIKES_PER_CLUSTER;
      const az = frac * Math.PI * 2 + (rand.random() - 0.5) * 0.28;
      const r = isOuter
        ? lerp(0.14, 0.34, 0.25 + rand.random() * 0.75)
        : lerp(0.04, 0.16, rand.random());
      const x = cx + Math.cos(az) * r;
      const z = cz + Math.sin(az) * r;

      const lean = isOuter
        ? lerp(0.32, 0.64, rand.random())
        : lerp(0.14, 0.32, rand.random());

      const height =
        (isOuter ? lerp(0.86, 1.24, rand.random()) : lerp(1.14, 1.52, rand.random())) * heightScale;
      const width = lerp(0.18, 0.27, rand.random()) * (isOuter ? 0.88 : 1.0);

      specs.push({
        x,
        y: -0.05,
        z,
        az,
        lean,
        yaw: rand.random() * Math.PI * 2,
        width,
        height,
        delay: rand.random() * 0.12
      });
    }
  }

  return { specs, centers };
}

/**
 * 07 — Cryo Dendrite Nova.
 */
export class CryoAbility extends ShotAbility {
  constructor(context) {
    super('cryo', context, TOTAL_DURATION);
  }

  createShaders() {
    this._textures = acquireCryoTextures();

    this.root = new Group();
    this.root.name = 'CryoRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- 1. Frozen Seed (f00-f02) ---- */
    this.seedGeo = buildTeardropGeometry();
    this.seedMat = createSeedMaterial();
    this.seedMesh = new Mesh(this.seedGeo, this.seedMat);
    this.seedMesh.layers.set(LAYER.VFX);
    this.seedMesh.renderOrder = 14;
    this.seedMesh.frustumCulled = false;
    this.root.add(this.seedMesh);

    /* ---- 2. Impact Starburst (f03-f06) — 360° floor star + 3D crossed crown cards ---- */
    this.starGeo = new PlaneGeometry(1, 1);
    this.starCrownGeo = new PlaneGeometry(1, 1);
    this.starCrownGeo.translate(0, 0.5, 0);
    this.starMats = [
      createImpactStarMaterial(0.28, false),
      createImpactStarMaterial(1.55, true)
    ];
    this.starGroup = new Group();
    this.starGroup.layers.set(LAYER.VFX);

    this.starFloor = new Mesh(this.starGeo, this.starMats[0]);
    this.starFloor.rotation.x = -Math.PI * 0.5;
    this.starFloor.position.y = 0.055;
    this.starFloor.layers.set(LAYER.VFX);
    this.starFloor.renderOrder = 11;
    this.starGroup.add(this.starFloor);

    // 3 crossed vertical star-fan cards (60° apart) so the impact flare is true 3D from every angle & above
    this.starCrownGroup = new Group();
    this.starCrownGroup.position.y = 0.04;
    this.starCrownGroup.layers.set(LAYER.VFX);
    for (let i = 0; i < 3; i++) {
      const card = new Mesh(this.starCrownGeo, this.starMats[1]);
      card.rotation.y = (i * Math.PI) / 3;
      card.layers.set(LAYER.VFX);
      card.renderOrder = 13;
      this.starCrownGroup.add(card);
    }
    this.starGroup.add(this.starCrownGroup);
    this.root.add(this.starGroup);

    /* ---- 3. Floor Dendrite Snowflake (f03-f29+) — 360° symmetric 10-arm frost ---- */
    this.dendriteGeo = new PlaneGeometry(12.0, 12.0).rotateX(-Math.PI * 0.5);
    this.dendriteMat = createDendriteFloorMaterial(
      this._textures.dendriteMap,
      this._textures.dendriteHaloMap
    );
    this.dendriteMesh = new Mesh(this.dendriteGeo, this.dendriteMat);
    this.dendriteMesh.position.y = 0.022;
    this.dendriteMesh.layers.set(LAYER.VFX);
    this.dendriteMesh.renderOrder = 7;
    this.dendriteMesh.frustumCulled = false;
    this.root.add(this.dendriteMesh);

    /* ---- Subtle floor pools under centre & all 6 symmetric spike bouquets ---- */
    this.poolGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5);
    this.centerPoolMat = createGlowDiscMaterial();
    this.centerPool = new Mesh(this.poolGeo, this.centerPoolMat);
    this.centerPool.position.y = 0.015;
    this.centerPool.layers.set(LAYER.VFX);
    this.centerPool.renderOrder = 6;
    this.root.add(this.centerPool);

    const { specs, centers } = buildSpikeLayout();
    this._spikeSpecs = specs;

    this.spikePoolMat = createGlowDiscMaterial();
    this.spikePools = [];
    for (const c of centers) {
      const pool = new Mesh(this.poolGeo, this.spikePoolMat);
      pool.position.set(c.x, 0.016, c.z);
      pool.scale.setScalar(2.1);
      pool.layers.set(LAYER.VFX);
      pool.renderOrder = 6;
      this.root.add(pool);
      this.spikePools.push(pool);
    }

    /* ---- 4. Instanced Faceted Ice Spikes in 6 Symmetric Rim Clusters (f05-f29+) ---- */
    this.spikeGeo = createCrystalGeometry({
      seed: 17,
      sides: 6,
      taper: 0.015,
      roughness: 0.24,
      bend: 0.04
    });
    this.spikeMat = createIceSpikeMaterial();
    this.spikeMesh = new InstancedMesh(this.spikeGeo, this.spikeMat, SPIKE_COUNT);
    this.spikeMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.spikeMesh.layers.set(LAYER.VFX);
    this.spikeMesh.renderOrder = 9;
    this.spikeMesh.frustumCulled = false;
    this.root.add(this.spikeMesh);

    /* ---- 4b. Tapered Upright Centre Frost Fern Plume (3 crossed cards centred at origin) ---- */
    this.uprightFernGeo = new PlaneGeometry(1.50, 2.05);
    this.uprightFernGeo.translate(0, 1.00, 0);
    this.uprightFernMat = createUprightFernMaterial(this._textures.uprightFernMap);
    this.uprightFernGroup = new Group();
    this.uprightFernGroup.position.set(0, 0.02, 0);
    this.uprightFernGroup.layers.set(LAYER.VFX);
    for (let i = 0; i < 3; i++) {
      const card = new Mesh(this.uprightFernGeo, this.uprightFernMat);
      card.rotation.y = (i * Math.PI) / 3;
      card.layers.set(LAYER.VFX);
      card.renderOrder = 10;
      this.uprightFernGroup.add(card);
    }
    this.root.add(this.uprightFernGroup);

    /* ---- 5. Clear-Glass Ice Dome (f08-f20) ---- */
    this.domeGeo = new SphereGeometry(1.0, 72, 48, 0, Math.PI * 2, 0, Math.PI * 0.53);
    this.domeBackMat = createIceDomeMaterial(this._textures.domeFernMap, true);
    this.domeFrontMat = createIceDomeMaterial(this._textures.domeFernMap, false);
    this.domeDistortMat = createDomeDistortionMaterial();

    this.domeGroup = new Group();
    this.domeGroup.layers.set(LAYER.VFX);

    this.domeBack = new Mesh(this.domeGeo, this.domeBackMat);
    this.domeBack.layers.set(LAYER.VFX);
    this.domeBack.renderOrder = 11;
    this.domeBack.frustumCulled = false;

    this.domeFront = new Mesh(this.domeGeo, this.domeFrontMat);
    this.domeFront.layers.set(LAYER.VFX);
    this.domeFront.renderOrder = 14;
    this.domeFront.frustumCulled = false;

    this.domeDistort = new Mesh(this.domeGeo, this.domeDistortMat);
    this.domeDistort.layers.set(LAYER.DISTORTION);
    this.domeDistort.frustumCulled = false;

    this.domeGroup.add(this.domeBack, this.domeFront, this.domeDistort);
    this.root.add(this.domeGroup);

    /* ---- 6. Volumetric 3D Nova Core Orb + Subtle Camera-Facing Halo (f13-f20) ---- */
    this.novaOrbGeo = new SphereGeometry(1.0, 40, 28);
    this.novaOrbMat = createNovaOrbMaterial();
    this.novaOrbMesh = new Mesh(this.novaOrbGeo, this.novaOrbMat);
    this.novaOrbMesh.position.set(0, CORE_HEIGHT, 0);
    this.novaOrbMesh.layers.set(LAYER.VFX);
    this.novaOrbMesh.renderOrder = 12;
    this.novaOrbMesh.frustumCulled = false;
    this.root.add(this.novaOrbMesh);

    this.novaGeo = new PlaneGeometry(1, 1);
    this.novaMat = createNovaCoreMaterial();
    this.novaMesh = new Mesh(this.novaGeo, this.novaMat);
    this.novaMesh.position.set(0, CORE_HEIGHT, 0);
    this.novaMesh.layers.set(LAYER.VFX);
    this.novaMesh.renderOrder = 13;
    this.novaMesh.frustumCulled = false;
    this.root.add(this.novaMesh);

    /* ---- 7. Volumetric 3D Shatter Shock + Saturated Cyan God-Rays (f21-f24) ---- */
    this.shockMat = createShatterShockMaterial();
    this.shockMesh = new Mesh(this.novaOrbGeo, this.shockMat);
    this.shockMesh.position.set(0, CORE_HEIGHT, 0);
    this.shockMesh.layers.set(LAYER.VFX);
    this.shockMesh.renderOrder = 15;
    this.shockMesh.frustumCulled = false;
    this.root.add(this.shockMesh);

    this.burstGeo = new PlaneGeometry(1, 1);
    this.burstMat = createShatterBurstMaterial(true);
    this.burstMesh = new Mesh(this.burstGeo, this.burstMat);
    this.burstMesh.position.set(0, CORE_HEIGHT + 0.08, 0);
    this.burstMesh.layers.set(LAYER.VFX);
    this.burstMesh.renderOrder = 16;
    this.burstMesh.frustumCulled = false;
    this.root.add(this.burstMesh);

    this.burstFloorMat = createShatterBurstMaterial(false);
    this.burstFloorMesh = new Mesh(this.burstGeo, this.burstFloorMat);
    this.burstFloorMesh.rotation.x = -Math.PI * 0.5;
    this.burstFloorMesh.position.set(0, 0.06, 0);
    this.burstFloorMesh.layers.set(LAYER.VFX);
    this.burstFloorMesh.renderOrder = 12;
    this.burstFloorMesh.frustumCulled = false;
    this.root.add(this.burstFloorMesh);

    /* ---- 8a. Tumbling 3D Ice Shards (InstancedMesh, f21-f29+) ---- */
    this.shardGeo = buildIceChunkGeometry();
    const shardSeeds = new Float32Array(SHARD_COUNT);
    for (let i = 0; i < SHARD_COUNT; i++) shardSeeds[i] = i * 0.6180339;
    this.shardGeo.setAttribute('aSeed', new InstancedBufferAttribute(shardSeeds, 1));

    this.shardMat = createIceShardMaterial();
    this.shardMesh = new InstancedMesh(this.shardGeo, this.shardMat, SHARD_COUNT);
    this.shardMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shardMesh.layers.set(LAYER.VFX);
    this.shardMesh.renderOrder = 15;
    this.shardMesh.frustumCulled = false;
    this.root.add(this.shardMesh);

    this._shards = Array.from({ length: SHARD_COUNT }, () => ({
      sx: 0, sy: 0, sz: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      wx: 0, wy: 0, wz: 0,
      scaleX: 0.2, scaleY: 0.2, scaleZ: 0.2,
      drag: 0.45,
      gravity: 2.0,
      life: 2.8
    }));

    /* ---- 8a-ii. Ice Chips Flying Off Each Hit Dummy (own uniform instance of shardMat) ---- */
    this.dummyChipMat = createIceShardMaterial();
    this.dummyChipMesh = new InstancedMesh(this.shardGeo, this.dummyChipMat, DUMMY_CHIP_COUNT);
    this.dummyChipMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.dummyChipMesh.layers.set(LAYER.VFX);
    this.dummyChipMesh.renderOrder = 15;
    this.dummyChipMesh.frustumCulled = false;
    this.root.add(this.dummyChipMesh);

    this._dummyChips = Array.from({ length: DUMMY_CHIP_COUNT }, () => ({
      sx: 0, sy: 0, sz: 0,
      vx: 0, vy: 0, vz: 0,
      rx: 0, ry: 0, rz: 0,
      wx: 0, wy: 0, wz: 0,
      scaleX: 0.1, scaleY: 0.08, scaleZ: 0.1,
      hitOffset: 0,
      drag: 0.4,
      gravity: 5.8,
      life: 1.5
    }));

    /* ---- 8b. GPU-Analytic Impact Fountain Streaks (f05-f11) ---- */
    this._fountainCloud = createAnalyticCloudGeometry(FOUNTAIN_STREAK_COUNT);
    this.fountainMat = createStreakCloudMaterial();
    this.fountainMat.uniforms.uGravity.value = -3.8;
    this.fountainMat.uniforms.uDrag.value = 0.52;
    this.fountainMat.uniforms.uStretch.value = 0.34;
    this.fountainMesh = new Mesh(this._fountainCloud.geo, this.fountainMat);
    this.fountainMesh.layers.set(LAYER.VFX);
    this.fountainMesh.renderOrder = 13;
    this.fountainMesh.frustumCulled = false;
    this.root.add(this.fountainMesh);

    /* ---- 8c. GPU-Analytic Shatter Radial Needle Streaks (f21-f26) ---- */
    this._shatterStreaks = createAnalyticCloudGeometry(SHATTER_STREAK_COUNT);
    this.shatterStreakMat = createStreakCloudMaterial();
    this.shatterStreakMat.uniforms.uGravity.value = -1.6;
    this.shatterStreakMat.uniforms.uDrag.value = 0.36;
    this.shatterStreakMat.uniforms.uStretch.value = 0.48;
    this.shatterStreakMesh = new Mesh(this._shatterStreaks.geo, this.shatterStreakMat);
    this.shatterStreakMesh.layers.set(LAYER.VFX);
    this.shatterStreakMesh.renderOrder = 16;
    this.shatterStreakMesh.frustumCulled = false;
    this.root.add(this.shatterStreakMesh);

    /* ---- 8d. GPU-Analytic Low Puffy Broken Snow Cloud (f22-f29+) ---- */
    this._snowCloud = createAnalyticCloudGeometry(SNOW_PUFF_COUNT);
    this.snowMat = createSnowCloudMaterial();
    this.snowMesh = new Mesh(this._snowCloud.geo, this.snowMat);
    this.snowMesh.layers.set(LAYER.VFX);
    this.snowMesh.renderOrder = 11;
    this.snowMesh.frustumCulled = false;
    this.root.add(this.snowMesh);

    /* ---- 8e. GPU-Analytic Diamond-Dust Glitter Cloud (f22-f29+) ---- */
    this._glitterCloud = createAnalyticCloudGeometry(GLITTER_COUNT);
    this.glitterMat = createGlitterMaterial();
    this.glitterMesh = new Mesh(this._glitterCloud.geo, this.glitterMat);
    this.glitterMesh.layers.set(LAYER.VFX);
    this.glitterMesh.renderOrder = 15;
    this.glitterMesh.frustumCulled = false;
    this.root.add(this.glitterMesh);

    this._resetVisualState();
  }

  get instanceCount() {
    let count = 0;
    if (this.spikeMesh?.visible) count += SPIKE_COUNT;
    if (this.shardMesh?.visible) count += SHARD_COUNT;
    if (this.dummyChipMesh?.visible) count += DUMMY_CHIP_COUNT;
    if (this.snowMesh?.visible) count += SNOW_PUFF_COUNT;
    if (this.glitterMesh?.visible) count += GLITTER_COUNT;
    return count;
  }

  _resetVisualState() {
    this.seedMesh.visible = false;
    this.starGroup.visible = false;
    this.dendriteMesh.visible = false;
    this.centerPool.visible = false;
    for (const pool of this.spikePools) pool.visible = false;
    this.spikeMesh.visible = false;
    this.uprightFernGroup.visible = false;
    this.domeGroup.visible = false;
    this.novaOrbMesh.visible = false;
    this.novaMesh.visible = false;
    this.shockMesh.visible = false;
    this.burstMesh.visible = false;
    this.burstFloorMesh.visible = false;
    this.shardMesh.visible = false;
    this.dummyChipMesh.visible = false;
    this.fountainMesh.visible = false;
    this.shatterStreakMesh.visible = false;
    this.snowMesh.visible = false;
    this.glitterMesh.visible = false;

    for (let i = 0; i < SPIKE_COUNT; i++) this.spikeMesh.setMatrixAt(i, _zeroMatrix);
    this.spikeMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < SHARD_COUNT; i++) this.shardMesh.setMatrixAt(i, _zeroMatrix);
    this.shardMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < DUMMY_CHIP_COUNT; i++) this.dummyChipMesh.setMatrixAt(i, _zeroMatrix);
    this.dummyChipMesh.instanceMatrix.needsUpdate = true;
  }

  /** Populate all deterministic 360°-isotropic GPU/CPU shatter & fountain trajectories once at cast spawn. */
  _initTrajectories() {
    const cfg = this.config;
    const domeR = cfg.domeRadius;
    const domeScale = domeR / 3.65;
    const speedMul = cfg.shardSpeed;

    /* ---- 1. 260 Distinct Tumbling 3D Frosted Ice Shards (360° isotropic!) ---- */
    for (let i = 0; i < SHARD_COUNT; i++) {
      const s = this._shards[i];
      const az = ((i + rng.random() * 0.85) / SHARD_COUNT) * Math.PI * 2;
      const elev = Math.pow(rng.random(), 0.78) * Math.PI * 0.46;
      const shellR = domeR * (0.38 + 0.56 * Math.pow(rng.random(), 0.62));
      const cosE = Math.cos(elev);
      const nx = Math.cos(az) * cosE;
      const ny = Math.sin(elev);
      const nz = Math.sin(az) * cosE;

      s.sx = nx * shellR * 0.66;
      s.sy = Math.max(0.35, CORE_HEIGHT * 0.46 + ny * shellR * 0.72);
      s.sz = nz * shellR * 0.66;

      const tier = rng.random();
      const spdScale = lerp(1.0, domeScale, 0.72) * speedMul;
      const baseSpd = (tier > 0.50 ? 4.4 + rng.random() * 4.4 : 2.0 + rng.random() * 2.8) * spdScale;
      const upBoost = (0.28 + rng.random() * 1.50) * lerp(1.0, domeScale, 0.65);

      s.vx = (nx + (rng.random() - 0.5) * 0.22) * baseSpd;
      s.vy = ny * baseSpd * 0.72 + upBoost;
      s.vz = (nz + (rng.random() - 0.5) * 0.22) * baseSpd;

      s.rx = rng.random() * Math.PI * 2;
      s.ry = rng.random() * Math.PI * 2;
      s.rz = rng.random() * Math.PI * 2;
      s.wx = (rng.random() - 0.5) * 6.0;
      s.wy = (rng.random() - 0.5) * 6.0;
      s.wz = (rng.random() - 0.5) * 6.0;

      const sizeScale = lerp(1.0, domeScale, 0.62);
      const baseSize = (tier > 0.74 ? 0.15 + rng.random() * 0.12 : 0.08 + rng.random() * 0.09) * sizeScale;
      s.scaleX = baseSize * (0.86 + rng.random() * 0.40);
      s.scaleY = baseSize * (0.34 + rng.random() * 0.32);
      s.scaleZ = baseSize * (0.72 + rng.random() * 0.40);

      s.drag = 0.48 + rng.random() * 0.34;
      s.gravity = 1.80 + rng.random() * 1.25;
      s.life = 2.8 + rng.random() * 1.1;
    }

    /* ---- 2. 64 Impact Fountain Cyan Ice Sparks (f05-f11) ---- */
    {
      const { geo, start, vel, params } = this._fountainCloud;
      for (let i = 0; i < FOUNTAIN_STREAK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = rng.random() * Math.PI * 2;
        const elev = 0.36 + rng.random() * 0.96;
        const ce = Math.cos(elev);
        const r0 = 0.3 + rng.random() * 0.8;
        const spd = 4.0 + rng.random() * 4.2;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.22 + rng.random() * 0.55;
        start[i3 + 2] = Math.sin(az) * r0;

        vel[i3 + 0] = Math.cos(az) * ce * spd;
        vel[i3 + 1] = Math.sin(elev) * spd + 0.9;
        vel[i3 + 2] = Math.sin(az) * ce * spd;

        params[i4 + 0] = rng.random() * 0.48;
        params[i4 + 1] = 0.62 + rng.random() * 0.48;
        params[i4 + 2] = 0.10 + rng.random() * 0.08;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 3. 125 Shatter Radial Ice-Needle Streaks (360° isotropic!) ---- */
    {
      const { geo, start, vel, params } = this._shatterStreaks;
      for (let i = 0; i < SHATTER_STREAK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = rng.random() * Math.PI * 2;
        const elev = -0.04 + rng.random() * 1.28;
        const ce = Math.cos(elev);
        const r0 = (1.15 + rng.random() * 1.45) * domeScale;
        const spd = (7.6 + rng.random() * 9.8) * lerp(1.0, domeScale, 0.55);

        start[i3 + 0] = Math.cos(az) * ce * r0;
        start[i3 + 1] = Math.max(0.24, CORE_HEIGHT + Math.sin(elev) * r0 * 0.64);
        start[i3 + 2] = Math.sin(az) * ce * r0;

        vel[i3 + 0] = Math.cos(az) * ce * spd;
        vel[i3 + 1] = Math.max(-0.2, Math.sin(elev) * spd);
        vel[i3 + 2] = Math.sin(az) * ce * spd;

        params[i4 + 0] = rng.random() * 0.20;
        params[i4 + 1] = 0.34 + rng.random() * 0.54;
        params[i4 + 2] = (0.10 + rng.random() * 0.10) * lerp(1.0, domeScale, 0.45);
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 4. 84 Puffy Low Snow Powder Cloud Clusters (8 symmetric pockets around 360°!) ---- */
    {
      const { geo, start, vel, params } = this._snowCloud;
      const clusterCount = 8;
      for (let i = 0; i < SNOW_PUFF_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const clusterAz = ((i % clusterCount) / clusterCount) * Math.PI * 2 + 0.22;
        const az = clusterAz + (rng.random() - 0.5) * 0.46;
        const r0 = (1.65 + rng.random() * 2.25) * domeScale;
        const spd = (0.85 + rng.random() * 1.20) * domeScale;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = (0.30 + rng.random() * 0.64) * domeScale;
        start[i3 + 2] = Math.sin(az) * r0;

        vel[i3 + 0] = Math.cos(az) * spd;
        vel[i3 + 1] = (0.04 + rng.random() * 0.12) * domeScale;
        vel[i3 + 2] = Math.sin(az) * spd;

        params[i4 + 0] = rng.random() * 0.42;
        params[i4 + 1] = 2.4 + rng.random() * 1.4;
        params[i4 + 2] = (1.36 + rng.random() * 1.05) * domeScale;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 5. 220 Twinkling Frost Diamond-Dust Sparkles (360° isotropic!) ---- */
    {
      const { geo, start, vel, params } = this._glitterCloud;
      for (let i = 0; i < GLITTER_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = rng.random() * Math.PI * 2;
        const elev = 0.15 + rng.random() * Math.PI * 0.42;
        const ce = Math.cos(elev);
        const r0 = Math.pow(rng.random(), 0.75) * 1.8 * domeScale;
        const spd = (0.70 + rng.random() * 2.45) * domeScale;

        start[i3 + 0] = Math.cos(az) * ce * r0;
        start[i3 + 1] = (0.48 + rng.random() * 1.55) * domeScale;
        start[i3 + 2] = Math.sin(az) * ce * r0;

        vel[i3 + 0] = Math.cos(az) * ce * spd;
        vel[i3 + 1] = Math.sin(elev) * spd * 1.15 + 0.35;
        vel[i3 + 2] = Math.sin(az) * ce * spd;

        params[i4 + 0] = rng.random() * 0.65;
        params[i4 + 1] = 1.9 + rng.random() * 1.6;
        params[i4 + 2] = (0.11 + rng.random() * 0.14) * lerp(1.0, domeScale, 0.50);
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }
  }

  /** Compute exact shot time when the dome shatter front / leading shards hit the r=4.95 dummies. */
  _computeDummyHitTime() {
    const domeR = this.config.domeRadius;
    const speedMul = Math.max(0.4, this.config.shardSpeed);
    const gap = Math.max(0.25, DUMMY_RING_RADIUS - domeR);
    // Dome shell shatters outward from r = domeR (~4.05 m) across ~0.90 m gap at ~11.5 m/s
    const travel = clamp(gap / (11.5 * speedMul), 0.04, 0.24);
    return T_SHATTER + travel;
  }

  /** Populate deterministic ice-chip bursts peeling off each frozen dummy upon shatter impact. */
  _initDummyChipTrajectories() {
    const rand = createRng('cryo-dummy-chips-v1');
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? ['back', 'left', 'right'];
    const staggers = [0.0, 0.012, 0.018];

    let idx = 0;
    for (let d = 0; d < names.length; d++) {
      const dummyRoot = dummies?.get(names[d]);
      const dx = dummyRoot ? dummyRoot.position.x - this.centre.x : 0;
      const dz = dummyRoot ? dummyRoot.position.z - this.centre.z : -DUMMY_RING_RADIUS;
      const len = Math.hypot(dx, dz) || 1;
      const rx = dx / len;
      const rz = dz / len;
      const tx = -rz;
      const tz = rx;

      for (let c = 0; c < DUMMY_CHIPS_PER_DUMMY; c++) {
        const ch = this._dummyChips[idx++];
        const sideSpread = (rand.random() - 0.5) * 0.72;
        const depthOff = (rand.random() - 0.35) * 0.36;
        // Spawn across dummy torso, shoulders, and head (world y ~ 1.05 .. 2.75 m)
        ch.sx = dx + tx * sideSpread + rx * depthOff;
        ch.sy = 1.05 + rand.random() * 1.72;
        ch.sz = dz + tz * sideSpread + rz * depthOff;

        const outSpd = 2.6 + rand.random() * 3.4;
        const latSpd = (rand.random() - 0.5) * 2.6;
        ch.vx = rx * outSpd + tx * latSpd;
        ch.vy = 1.35 + rand.random() * 2.55;
        ch.vz = rz * outSpd + tz * latSpd;

        ch.rx = rand.random() * Math.PI * 2;
        ch.ry = rand.random() * Math.PI * 2;
        ch.rz = rand.random() * Math.PI * 2;
        ch.wx = (rand.random() - 0.5) * 11.0;
        ch.wy = (rand.random() - 0.5) * 11.0;
        ch.wz = (rand.random() - 0.5) * 11.0;

        const sz = 0.095 + rand.random() * 0.11;
        ch.scaleX = sz * (0.85 + rand.random() * 0.45);
        ch.scaleY = sz * (0.45 + rand.random() * 0.38);
        ch.scaleZ = sz * (0.72 + rand.random() * 0.45);
        ch.hitOffset = staggers[d] + rand.random() * 0.04;
        ch.drag = 0.35 + rand.random() * 0.25;
        ch.gravity = 5.4 + rand.random() * 1.8;
        ch.life = 1.25 + rand.random() * 0.75;
      }
    }
  }

  _updateRetint() {
    const cfg = this.config;
    const def = DEFAULT_SETTINGS.cryo;
    retintParams(_kCore, def.colorCore, cfg.colorCore);
    retintParams(_kIce, def.colorIce, cfg.colorIce);
    retintParams(_kDeep, def.colorDeep, cfg.colorDeep);
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);
    this.spikeMat.uniforms.uSpellCenter.value.copy(this.centre);

    this._impactTriggered = false;
    this._shatterTriggered = false;
    this._dummyHitTime = this._computeDummyHitTime();
    this._updateRetint();

    this._initTrajectories();
    this._initDummyChipTrajectories();
    this._resetVisualState();

    // Schedule deterministic shatter hits on all 3 frozen dummies (high-damping rigid frozen wobble)
    const dummies = this.ctx.dummies;
    if (dummies?.hit) {
      const staggers = { back: 0.0, left: 0.012, right: 0.018 };
      retintColor(_dummyHitFlashCol, _defDummyHitFlash, _kCore);
      for (const name of dummies.names) {
        dummies.hit(name, {
          strength: 0.92,
          time: this._dummyHitTime + (staggers[name] ?? 0),
          stiffness: 135,
          damping: 0.46,
          flashColor: _dummyHitFlashCol,
          flashIntensity: 0.85
        });
      }
    }

    this.light = this.ctx.lights.acquire();

    this._sync(0, 0);
  }

  onUpdate(t, dt) {
    this._sync(t, dt);
  }

  onDestroy() {
    this._resetVisualState();
    this.ctx.runes?.reset?.();
    this.ctx.dummies?.resetAll?.();
  }

  _triggerImpact() {
    this._impactTriggered = true;
    const expScale = settings.global.explosionIntensity;
    this.ctx.shake.add(0.16 * expScale, 4.0, 24);
    retintColor(_flashColor, _defImpactFlash, _kIce);
    this.ctx.flash.trigger(_flashColor, 0.010 * expScale, 0.0001);
  }

  _triggerShatter() {
    this._shatterTriggered = true;
    const expScale = settings.global.explosionIntensity;
    this.ctx.shake.add(0.24 * expScale, 5.0, 24);
    retintColor(_flashColor, _defShatterFlash, _kIce);
    // Subtle localized flash <= 0.02 — never washes the arena white
    this.ctx.flash.trigger(_flashColor, 0.012 * expScale, 0.00008);
  }

  _sync(t, dt) {
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const camPos = this.ctx.camera.position;
    this._updateRetint();

    const lingerFade = 1.0 - smoothstep(T_FADE_START, this.duration, t);

    if (t >= T_IMPACT && !this._impactTriggered) this._triggerImpact();
    if (t >= T_SHATTER && !this._shatterTriggered) this._triggerShatter();

    /* ====================================================================== */
    /* 1. Frozen Seed (f00-f02, t = 0.00..0.37s)                              */
    /* ====================================================================== */
    if (t < T_IMPACT) {
      this.seedMesh.visible = true;
      const uDrop = saturate(t / T_IMPACT);
      const dropY = lerp(cfg.seedStartHeight, 0.10, Math.pow(uDrop, 1.78));
      const stretchY = 1.0 + uDrop * 0.14;
      const scaleXZ = 1.0 - uDrop * 0.05;

      this.seedMesh.position.set(0, dropY, 0);
      this.seedMesh.scale.set(cfg.seedScale * scaleXZ, cfg.seedScale * stretchY, cfg.seedScale * scaleXZ);
      this.seedMesh.rotation.y = t * 1.5;

      this.seedMat.uniforms.uOpacity.value = gOp;
      this.seedMat.uniforms.uIntensity.value = (0.96 + uDrop * 0.36) * cfg.glowIntensity;
      this.seedMat.uniforms.uColorCore.value.copy(getColor(cfg.colorCore));
      this.seedMat.uniforms.uColorRim.value.copy(getColor(cfg.colorIce));
      this.seedMat.uniforms.uColorDeep.value.copy(getColor(cfg.colorDeep));
    } else {
      this.seedMesh.visible = false;
    }

    /* ====================================================================== */
    /* 2. Impact Starburst (f03-f06) — 360° floor star + 3D crossed crown     */
    /* ====================================================================== */
    if (t >= T_IMPACT && t < T_STAR_END) {
      this.starGroup.visible = true;
      const starAge = saturate((t - T_IMPACT) / (T_STAR_END - T_IMPACT));
      const grow = Easing.outCubic(saturate(starAge / 0.30));

      // Circular isotropic 360° starburst hugging the floor
      const floorSize = lerp(5.6, 10.6, grow);
      this.starFloor.scale.set(floorSize, floorSize, 1);
      this.starFloor.rotation.z = starAge * 0.04;

      // Crossed 3D upright star fan (visible from every azimuth and cleanly grounded from above)
      const crownW = lerp(5.2, 9.6, grow);
      const crownH = lerp(1.6, 2.7, grow);
      this.starCrownGroup.scale.set(crownW, crownH, crownW);

      for (let i = 0; i < this.starMats.length; i++) {
        const u = this.starMats[i].uniforms;
        u.uAge.value = starAge;
        u.uIntensity.value = (i === 0 ? 0.78 : 0.44) * cfg.glowIntensity * gOp;
        u.uColorCore.value.copy(getColor(cfg.colorCore));
        retintColor(u.uColorRay.value, _defStarRay, _kIce);
        retintColor(u.uColorOuter.value, _defStarOuter, _kDeep);
      }
    } else {
      this.starGroup.visible = false;
    }

    /* ---- 2b. Rising Cyan Ice-Spark Fountain (f05..f11) ---- */
    if (t >= T_FOUNTAIN_START && t < T_FOUNTAIN_START + 1.65) {
      this.fountainMesh.visible = true;
      const fu = this.fountainMat.uniforms;
      fu.uAge.value = t - T_FOUNTAIN_START;
      fu.uIntensity.value = 0.82 * cfg.glowIntensity * gOp;
      retintColor(fu.uColorCore.value, _defStreakCore, _kCore);
      retintColor(fu.uColorEdge.value, _defStreakEdge, _kIce);
    } else {
      this.fountainMesh.visible = false;
    }

    /* ====================================================================== */
    /* 3. Floor Dendrite Frost Snowflake (f03-f29+, 360° 10-arm symmetry)     */
    /* ====================================================================== */
    if (t >= T_IMPACT) {
      this.dendriteMesh.visible = true;
      const dAge = t - T_IMPACT;
      const growth = lerp(0.18, 1.24, Easing.outCubic(saturate(dAge / 0.90)));
      const heartRamp = smoothstep(0.06, 0.28, dAge);
      const centerGlow =
        heartRamp * (
          0.56 +
          0.32 * (1.0 - smoothstep(0.12, 0.95, dAge)) +
          0.22 * smoothstep(T_CORE_START, T_SHATTER, t) * (t < T_SHATTER ? 1.0 : 0.0) +
          0.32 * Math.exp(-Math.max(0, t - T_SHATTER) * 2.4) * (t >= T_SHATTER ? 1.0 : 0.0)
        ) + (1.0 - heartRamp) * 0.28;

      const du = this.dendriteMat.uniforms;
      du.uGrowth.value = growth;
      du.uFade.value = lingerFade * gOp;
      du.uCenterGlow.value = centerGlow;
      du.uIntensity.value = cfg.dendriteIntensity * cfg.glowIntensity;
      du.uColorCore.value.copy(getColor(cfg.colorCore));
      du.uColorIce.value.copy(getColor(cfg.colorIce));
      du.uColorDeep.value.copy(getColor(cfg.colorDeep));
      du.uRetintIce.value.copy(_kIce);

      const scaleMul = cfg.dendriteRadius / 6.0;
      this.dendriteMesh.scale.set(scaleMul, 1, scaleMul);

      this.centerPool.visible = true;
      const poolRadius = lerp(2.0, 4.6, Easing.outQuad(saturate(dAge / 0.65)));
      this.centerPool.scale.setScalar(poolRadius);
      this.centerPoolMat.uniforms.uIntensity.value =
        (0.03 + centerGlow * 0.035) * lingerFade * cfg.glowIntensity * gOp;
      this.centerPoolMat.uniforms.uColorCore.value.copy(getColor(cfg.colorIce));
      this.centerPoolMat.uniforms.uColorEdge.value.copy(getColor(cfg.colorDeep));
    } else {
      this.centerPool.visible = true;
      const uDrop = saturate(t / T_IMPACT);
      this.centerPool.scale.setScalar(lerp(1.4, 2.2, uDrop));
      this.centerPoolMat.uniforms.uIntensity.value = (0.03 + uDrop * 0.045) * gOp;
      retintColor(this.centerPoolMat.uniforms.uColorCore.value, _defPoolCore, _kIce);
      retintColor(this.centerPoolMat.uniforms.uColorEdge.value, _defPoolEdge, _kDeep);
    }

    /* ====================================================================== */
    /* 4. 6 Symmetric Translucent Ice Spike Clusters + Centred Upright Fern   */
    /* ====================================================================== */
    if (t >= T_SPIKE_START) {
      this.spikeMesh.visible = true;
      const sAge = t - T_SPIKE_START;
      const coreBoost =
        t >= T_CORE_START && t < T_SHATTER
          ? smoothstep(T_CORE_START, T_SHATTER, t) * 0.36
          : t >= T_SHATTER
            ? Math.exp(-(t - T_SHATTER) * 2.2) * 0.40 + 0.10
            : 0.16;

      const su = this.spikeMat.uniforms;
      su.uFade.value = lingerFade * gOp;
      su.uIntensity.value = cfg.spikeIntensity * cfg.glowIntensity;
      su.uCenterLight.value = coreBoost;
      su.uColorDeep.value.copy(getColor(cfg.colorDeep));
      su.uColorMid.value.copy(getColor(cfg.colorIce));
      retintColor(su.uColorRim.value, _defSpikeRim, _kIce);
      su.uColorCore.value.copy(getColor(cfg.colorCore));
      su.uRetintIce.value.copy(_kIce);

      const spScale = cfg.spikeScale;
      for (let i = 0; i < SPIKE_COUNT; i++) {
        const sp = this._spikeSpecs[i];
        const localT = saturate((sAge - sp.delay) / (T_SPIKE_FULL - T_SPIKE_START));
        if (localT <= 0.001) {
          this.spikeMesh.setMatrixAt(i, _zeroMatrix);
          continue;
        }
        const grow = Easing.outCubic(localT);
        _leanAxis.set(Math.sin(sp.az), 0, -Math.cos(sp.az));
        _quat.setFromAxisAngle(_leanAxis, sp.lean);
        _quat2.setFromAxisAngle(_upAxis, sp.yaw);
        _quat.multiply(_quat2);

        _pos.set(sp.x, sp.y, sp.z);
        _scale.set(
          sp.width * spScale * clamp(grow, 0.001, 1.0),
          sp.height * spScale * Math.max(0.001, grow),
          sp.width * spScale * clamp(grow, 0.001, 1.0)
        );
        _mat4.compose(_pos, _quat, _scale);
        this.spikeMesh.setMatrixAt(i, _mat4);
      }
      this.spikeMesh.instanceMatrix.needsUpdate = true;

      const bouquetGrow = Easing.outCubic(saturate(sAge / 0.50));
      for (const pool of this.spikePools) pool.visible = true;
      this.spikePoolMat.uniforms.uIntensity.value =
        0.038 * bouquetGrow * lingerFade * cfg.glowIntensity * gOp;
      retintColor(this.spikePoolMat.uniforms.uColorCore.value, _defPoolCore, _kIce);
      retintColor(this.spikePoolMat.uniforms.uColorEdge.value, _defPoolEdge, _kDeep);

      if (t >= 0.85) {
        const coreDim =
          t >= T_CORE_START && t < T_SHATTER
            ? 1.0 - 0.82 * smoothstep(T_CORE_START, T_CORE_START + 0.32, t)
            : t >= T_SHATTER
              ? lerp(0.25, 0.90, smoothstep(T_SHATTER + 0.15, T_SHATTER + 0.65, t))
              : 1.0;
        this.uprightFernGroup.visible = coreDim > 0.02;
        if (this.uprightFernGroup.visible) {
          const fernGrow = Easing.outCubic(saturate((t - 0.85) / 0.48));
          this.uprightFernGroup.scale.setScalar(lerp(0.35, 1.04, fernGrow));
          const ufu = this.uprightFernMat.uniforms;
          ufu.uGrow.value = fernGrow * 1.15;
          ufu.uFade.value = lingerFade * coreDim * gOp;
          ufu.uIntensity.value = 0.74 * cfg.glowIntensity;
          retintColor(ufu.uColorCore.value, _defUprightCore, _kCore);
          retintColor(ufu.uColorIce.value, _defUprightIce, _kIce);
        }
      }
    }

    /* ====================================================================== */
    /* 5. Clear-Glass Ice Dome (f08-f20, 360° ferns & world-space 3D cracks)  */
    /* ====================================================================== */
    if (t >= T_DOME_START && t < T_SHATTER) {
      this.domeGroup.visible = true;
      const uDome = saturate((t - T_DOME_START) / (T_DOME_FULL - T_DOME_START));
      const domeGrow = lerp(uDome, Easing.outQuad(uDome), 0.60);
      const preTremble =
        t > 2.65
          ? 1.0 + Math.sin(t * 78.0) * 0.006 * smoothstep(2.65, T_SHATTER, t)
          : 1.0;

      const curR = Math.max(0.05, cfg.domeRadius * domeGrow * preTremble);
      const liftY = 0.08 * domeGrow;

      this.domeGroup.position.set(0, liftY, 0);
      this.domeGroup.scale.setScalar(curR);

      const fernReveal = smoothstep(T_FERN_START, T_FERN_FULL, t);
      const crackProg = smoothstep(T_CRACK_START, T_SHATTER - 0.24, t);
      const crackInt =
        smoothstep(T_CRACK_START, T_CRACK_START + 0.16, t) *
        lerp(0.74, 1.06, smoothstep(T_CRACK_START, T_SHATTER, t)) *
        cfg.glowIntensity;
      const coreHeat = smoothstep(T_CORE_START, T_SHATTER, t);
      const domeOp = smoothstep(T_DOME_START, T_DOME_START + 0.10, t) * cfg.domeOpacity * gOp;

      for (const mat of [this.domeBackMat, this.domeFrontMat]) {
        const u = mat.uniforms;
        u.uOpacity.value = domeOp;
        u.uFernReveal.value = fernReveal;
        u.uCrackProgress.value = crackProg;
        u.uCrackIntensity.value = crackInt;
        u.uCoreHeat.value = coreHeat;
        u.uDomeRadius.value = curR;
        u.uDomeLift.value = liftY;
        retintColor(u.uColorRim.value, _defDomeRim, _kIce);
        u.uColorGlass.value.copy(getColor(cfg.colorIce));
        retintColor(u.uColorFern.value, _defDomeFern, _kIce);
        retintColor(u.uColorCrack.value, _defDomeCrack, _kIce);
        u.uRetintCore.value.copy(_kCore);
        u.uRetintIce.value.copy(_kIce);
      }

      this.domeDistortMat.uniforms.uStrength.value =
        domeOp * 0.14 * settings.global.distortion;
    } else {
      this.domeGroup.visible = false;
      this.domeDistortMat.uniforms.uStrength.value = 0;
    }

    /* ====================================================================== */
    /* 6. Volumetric 3D Nova Core Orb + Subtle Aura (f13-f20, centred origin) */
    /* ====================================================================== */
    if (t >= T_CORE_START && t < T_SHATTER) {
      this.novaOrbMesh.visible = true;
      this.novaMesh.visible = true;

      const uCore = saturate((t - T_CORE_START) / (T_SHATTER - T_CORE_START));
      const pulse = 1.0 + Math.sin(t * 24.0) * 0.022 * uCore;
      const orbRadius = lerp(0.52, 1.14, uCore) * pulse * cfg.coreScale;

      this.novaOrbMesh.scale.setScalar(orbRadius);
      this.novaOrbMesh.rotation.y = t * 0.75;

      const ou = this.novaOrbMat.uniforms;
      ou.uProgress.value = uCore;
      ou.uIntensity.value =
        smoothstep(0.0, 0.10, uCore) * lerp(0.84, 1.08, uCore) * cfg.glowIntensity * gOp;
      ou.uColorCore.value.copy(getColor(cfg.colorCore));
      retintColor(ou.uColorRing.value, _defOrbRing, _kIce);
      retintColor(ou.uColorHalo.value, _defOrbHalo, _kDeep);

      // Subtle view-space halo billboard (vertex shader aligns to active camera + world-Y floor fade)
      const haloDiameter = orbRadius * 2.35;
      this.novaMesh.scale.set(haloDiameter, haloDiameter, 1);

      const nu = this.novaMat.uniforms;
      nu.uProgress.value = uCore;
      nu.uIntensity.value =
        smoothstep(0.0, 0.10, uCore) * lerp(0.32, 0.48, uCore) * cfg.glowIntensity * gOp;
      nu.uColorCore.value.copy(getColor(cfg.colorCore));
      retintColor(nu.uColorRing.value, _defOrbRing, _kIce);
      retintColor(nu.uColorHalo.value, _defHaloOuter, _kDeep);
    } else {
      this.novaOrbMesh.visible = false;
      this.novaMesh.visible = false;
    }

    /* ====================================================================== */
    /* 7. Volumetric 3D Shatter Shock + Saturated Cyan God-Rays (f21-f24)     */
    /* ====================================================================== */
    if (t >= T_SHATTER && t < T_SHATTER + 0.88) {
      const bAge = saturate((t - T_SHATTER) / 0.88);
      const domeBurstScale = lerp(1.0, cfg.domeRadius / 3.65, 0.70);

      // 7a. 3D Expanding Shatter Shock Shell
      const shockAge = saturate((t - T_SHATTER) / 0.56);
      this.shockMesh.visible = shockAge < 1.0;
      if (this.shockMesh.visible) {
        const shockR = lerp(1.15, 4.65, Easing.outCubic(shockAge)) * domeBurstScale;
        this.shockMesh.scale.setScalar(shockR);
        this.shockMesh.rotation.y = shockAge * 0.6;
        const shu = this.shockMat.uniforms;
        shu.uAge.value = shockAge;
        shu.uIntensity.value = 0.64 * cfg.shatterIntensity * cfg.glowIntensity * gOp;
        shu.uColorCore.value.copy(getColor(cfg.colorCore));
        retintColor(shu.uColorRay.value, _defShockRay, _kIce);
        retintColor(shu.uColorOuter.value, _defShockOuter, _kDeep);
      }

      // 7b. View-space camera-facing god-rays (floor-faded, controlled HDR, zero bloom wash)
      this.burstMesh.visible = true;
      const bSize = lerp(9.4, 14.2, Easing.outCubic(bAge)) * domeBurstScale;
      this.burstMesh.scale.set(bSize, bSize * 0.86, 1);

      const bu = this.burstMat.uniforms;
      bu.uAge.value = bAge;
      bu.uIntensity.value = cfg.shatterIntensity * cfg.glowIntensity * gOp;
      bu.uColorCore.value.copy(getColor(cfg.colorCore));
      retintColor(bu.uColorRay.value, _defBurstRay, _kIce);
      retintColor(bu.uColorOuter.value, _defShockOuter, _kDeep);

      // 7c. Horizontal floor-level radial god-rays (visible cleanly from above at el 60!)
      this.burstFloorMesh.visible = true;
      const floorSize = lerp(7.2, 12.2, Easing.outCubic(bAge)) * domeBurstScale;
      this.burstFloorMesh.scale.set(floorSize, floorSize, 1);
      const bfu = this.burstFloorMat.uniforms;
      bfu.uAge.value = bAge;
      bfu.uIntensity.value = 0.42 * cfg.shatterIntensity * cfg.glowIntensity * gOp;
      bfu.uColorCore.value.copy(getColor(cfg.colorCore));
      retintColor(bfu.uColorRay.value, _defBurstRay, _kIce);
      retintColor(bfu.uColorOuter.value, _defShockOuter, _kDeep);
    } else {
      this.shockMesh.visible = false;
      this.burstMesh.visible = false;
      this.burstFloorMesh.visible = false;
    }

    /* ====================================================================== */
    /* 8. Shards + Shatter Streaks + 360° Low Snow Cloud + Diamond Glitter    */
    /* ====================================================================== */
    if (t >= T_SHATTER) {
      const shAge = t - T_SHATTER;

      /* ---- 8a. 260 Distinct Tumbling Frosted Ice Shards (camera-distance culled) ---- */
      this.shardMesh.visible = shAge < 3.4;
      if (this.shardMesh.visible) {
        const shardFade =
          smoothstep(0.08, 0.30, shAge) *
          (1.0 - smoothstep(2.00, 3.30, shAge)) *
          lingerFade *
          gOp;
        const emergeScale = lerp(0.45, 1.0, Easing.outCubic(saturate(shAge / 0.32)));

        const shmu = this.shardMat.uniforms;
        shmu.uFade.value = shardFade;
        shmu.uIntensity.value = 0.76 * cfg.glowIntensity;
        retintColor(shmu.uColorBody.value, _defShardBody, _kDeep);
        retintColor(shmu.uColorFrost.value, _defShardFrost, _kIce);
        retintColor(shmu.uColorRim.value, _defShardRim, _kCore);

        const cx = this.centre.x;
        const cz = this.centre.z;
        const camX = camPos.x;
        const camY = camPos.y;
        const camZ = camPos.z;

        for (let i = 0; i < SHARD_COUNT; i++) {
          const s = this._shards[i];
          if (shAge > s.life) {
            this.shardMesh.setMatrixAt(i, _zeroMatrix);
            continue;
          }
          const k = s.drag;
          const travel = (1.0 - Math.exp(-k * shAge)) / k;
          const x = s.sx + s.vx * travel;
          let y = s.sy + s.vy * travel - 0.5 * s.gravity * shAge * shAge;
          const z = s.sz + s.vz * travel;

          // Camera-distance fade/cull works identically from every orbit azimuth & elevation
          const dx = cx + x - camX;
          const dy = y - camY;
          const dz = cz + z - camZ;
          const camDistSq = dx * dx + dy * dy + dz * dz;
          if (camDistSq < 3.6 * 3.6) {
            this.shardMesh.setMatrixAt(i, _zeroMatrix);
            continue;
          }
          const camFade = smoothstep(3.6, 5.4, Math.sqrt(camDistSq));

          let szMul = emergeScale * camFade;
          if (y < 0.08) {
            y = 0.08;
            szMul *= smoothstep(0.0, 0.35, s.life - shAge);
          } else {
            szMul *= 1.0 - smoothstep(s.life * 0.72, s.life, shAge);
          }

          _pos.set(x, y, z);
          _euler.set(s.rx + s.wx * shAge, s.ry + s.wy * shAge, s.rz + s.wz * shAge);
          _quat.setFromEuler(_euler);
          _scale.set(s.scaleX * szMul, s.scaleY * szMul, s.scaleZ * szMul);
          _mat4.compose(_pos, _quat, _scale);
          this.shardMesh.setMatrixAt(i, _mat4);
        }
        this.shardMesh.instanceMatrix.needsUpdate = true;
      }

      /* ---- 8a-ii. Ice Chips Peeling Off Each Dummy Upon Shatter Impact ---- */
      const chipBaseAge = t - this._dummyHitTime;
      this.dummyChipMesh.visible = chipBaseAge >= 0 && chipBaseAge < 2.25;
      if (this.dummyChipMesh.visible) {
        const dcmu = this.dummyChipMat.uniforms;
        dcmu.uFade.value =
          smoothstep(0.0, 0.035, chipBaseAge) * (1.0 - smoothstep(1.5, 2.2, chipBaseAge)) * lingerFade * gOp;
        dcmu.uIntensity.value = 0.86 * cfg.glowIntensity;
        retintColor(dcmu.uColorBody.value, _defShardBody, _kDeep);
        retintColor(dcmu.uColorFrost.value, _defShardFrost, _kIce);
        retintColor(dcmu.uColorRim.value, _defShardRim, _kCore);
        for (let i = 0; i < DUMMY_CHIP_COUNT; i++) {
          const ch = this._dummyChips[i];
          const age = chipBaseAge - ch.hitOffset;
          if (age <= 0 || age > ch.life) {
            this.dummyChipMesh.setMatrixAt(i, _zeroMatrix);
            continue;
          }
          const k = ch.drag;
          const travel = (1.0 - Math.exp(-k * age)) / k;
          const x = ch.sx + ch.vx * travel;
          let y = ch.sy + ch.vy * travel - 0.5 * ch.gravity * age * age;
          const z = ch.sz + ch.vz * travel;

          let szMul = smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(ch.life * 0.68, ch.life, age));
          if (y < 0.06) {
            y = 0.06;
            szMul *= smoothstep(0.0, 0.25, ch.life - age);
          }

          _pos.set(x, y, z);
          _euler.set(ch.rx + ch.wx * age, ch.ry + ch.wy * age, ch.rz + ch.wz * age);
          _quat.setFromEuler(_euler);
          _scale.set(ch.scaleX * szMul, ch.scaleY * szMul, ch.scaleZ * szMul);
          _mat4.compose(_pos, _quat, _scale);
          this.dummyChipMesh.setMatrixAt(i, _mat4);
        }
        this.dummyChipMesh.instanceMatrix.needsUpdate = true;
      }

      /* ---- 8b. Shatter Radial Ice-Needle Streaks (f21-f26) ---- */
      if (shAge < 1.15) {
        this.shatterStreakMesh.visible = true;
        const ssu = this.shatterStreakMat.uniforms;
        ssu.uAge.value = shAge;
        ssu.uIntensity.value = 0.78 * cfg.glowIntensity * gOp;
        retintColor(ssu.uColorCore.value, _defStreakCore, _kCore);
        retintColor(ssu.uColorEdge.value, _defStreakEdge, _kIce);
      } else {
        this.shatterStreakMesh.visible = false;
      }

      /* ---- 8c. Puffy Broken Low Snow Powder Cloud (f22-f29+) ---- */
      if (shAge < 3.6) {
        this.snowMesh.visible = true;
        const snu = this.snowMat.uniforms;
        snu.uAge.value = shAge;
        snu.uFade.value = lingerFade * gOp;
        snu.uOpacity.value = 0.24 * cfg.snowOpacity;
        snu.uSizeScale.value = settings.global.particleSize;
        snu.uSpeedScale.value = settings.global.particleSpeed;
        retintColor(snu.uColorLight.value, _defSnowLight, _kCore);
        retintColor(snu.uColorMid.value, _defSnowMid, _kIce);
        retintColor(snu.uColorShadow.value, _defSnowShadow, _kDeep);
      } else {
        this.snowMesh.visible = false;
      }

      /* ---- 8d. Sparkling Diamond-Dust Glitter Cloud (f22-f29+) ---- */
      if (shAge < 3.6) {
        this.glitterMesh.visible = true;
        const glu = this.glitterMat.uniforms;
        glu.uAge.value = shAge;
        glu.uFade.value = lingerFade * gOp;
        glu.uIntensity.value = 0.88 * cfg.glowIntensity;
        retintColor(glu.uColorCore.value, _defGlitterCore, _kCore);
        retintColor(glu.uColorEdge.value, _defGlitterEdge, _kIce);
      } else {
        this.glitterMesh.visible = false;
      }
    } else {
      this.shardMesh.visible = false;
      this.dummyChipMesh.visible = false;
      this.shatterStreakMesh.visible = false;
      this.snowMesh.visible = false;
      this.glitterMesh.visible = false;
    }

    /* ====================================================================== */
    /* 9. Training Dummy Reactions: Frost Climb -> Stiffen -> Shatter Cracks  */
    /* ====================================================================== */
    const dummies = this.ctx.dummies;
    if (dummies?.setStatus) {
      // Frost creeps up from the base (f04 -> f20), full crust by dome peak, then melts over ~2 s after f24
      // f06 (~0.30 -> hips/waist), f14 (~0.66 -> upper chest/shoulders, head still dark), f20 (1.0 -> full crown)
      const uFrostIn = saturate((t - T_DUMMY_FROST_START) / (T_DUMMY_FROST_FULL - T_DUMMY_FROST_START));
      const frostBuild = lerp(uFrostIn, Math.sqrt(uFrostIn), 0.14);
      const uThaw = saturate((t - T_DUMMY_FROST_FADE_START) / (T_DUMMY_FROST_FADE_END - T_DUMMY_FROST_FADE_START));
      const frostThaw = 1.0 - lerp(uThaw, smoothstep(0.0, 1.0, uThaw), 0.35);
      const frostAmt = frostBuild * frostThaw;

      // Partial freeze stiffens dummies as ice encases them, thawing with the frost
      const freezeAmt = frostAmt * 0.52;

      // Ice-white damage cracks appear right as the shatter hits r=4.95 and fade with the frost
      const crackIn = smoothstep(this._dummyHitTime - 0.015, this._dummyHitTime + 0.045, t);
      const crackFade = 1.0 - smoothstep(T_DUMMY_FROST_FADE_START, T_DUMMY_FROST_FADE_END - 0.55, t);
      const crackAmt = crackIn * crackFade;
      const crackGlow = lerp(0.75, 1.10, Math.exp(-Math.max(0, t - this._dummyHitTime) * 2.4));

      retintColor(_dummyFrostCol, _defDummyFrost, _kIce);
      retintColor(_dummyCrackCol, _defDummyCrack, _kCore);
      retintColor(_dummyRimCol, _defDummyRim, _kIce);
      dummies.setStatus('all', 'frost', frostAmt, { color: _dummyFrostCol });
      dummies.setFreeze('all', freezeAmt);
      dummies.setStatus('all', 'crack', crackAmt, { color: _dummyCrackCol, glow: crackGlow, scale: 5.8 });
      // Keep silhouette rim crisp without double-blooming over the bright frosted surface
      dummies.setRim('all', _dummyRimCol, lerp(2.15, 1.45, frostAmt) + crackAmt * 0.25);
    }

    /* ====================================================================== */
    /* Controlled Dynamic Lighting (tamed to prevent white floor bloom streak) */
    /* ====================================================================== */
    let lightY = 1.3;
    let lightInt = 0;
    let lightDist = 13;
    let runeGlow = 0;

    if (t < T_IMPACT) {
      const uDrop = saturate(t / T_IMPACT);
      lightY = lerp(cfg.seedStartHeight, 0.50, Math.pow(uDrop, 1.78));
      lightInt = lerp(1.2, 2.2, uDrop);
      lightDist = 9;
      runeGlow = uDrop * 0.03;
    } else if (t < T_DOME_START) {
      const u = saturate((t - T_IMPACT) / (T_DOME_START - T_IMPACT));
      lightY = 0.85;
      lightInt = lerp(3.2, 2.0, Easing.outQuad(u));
      lightDist = 12;
      runeGlow = lerp(0.09, 0.06, u);
    } else if (t < T_SHATTER) {
      const uCore = saturate((t - T_CORE_START) / (T_SHATTER - T_CORE_START));
      lightY = CORE_HEIGHT;
      lightInt = lerp(1.8, 4.0, uCore * uCore);
      lightDist = lerp(12, 15, uCore);
      runeGlow = lerp(0.06, 0.14, uCore);
    } else {
      const shAge = t - T_SHATTER;
      lightY = lerp(CORE_HEIGHT, 1.0, saturate(shAge / 1.2));
      lightInt = (4.4 * Math.exp(-shAge * 3.0) + 1.4) * lingerFade;
      lightDist = lerp(15, 12, saturate(shAge / 1.4));
      runeGlow = (0.14 * Math.exp(-shAge * 2.4) + 0.05) * lingerFade;
    }

    if (this.light) {
      _lightPos.set(this.centre.x, lightY, this.centre.z);
      _lightColor.copy(getColor(cfg.colorIce)).lerp(getColor(cfg.colorCore), 0.12);
      this.ctx.lights.set(
        this.light,
        _lightPos,
        _lightColor,
        lightInt * cfg.lightIntensity,
        lightDist,
        Math.max(dt, 1 / 60)
      );
    }

    retintColor(_runeColor, _defRuneColor, _kIce);
    this.ctx.runes?.setGlow?.(_runeColor, runeGlow * cfg.glowIntensity);
  }

  dispose() {
    this.seedGeo.dispose();
    this.seedMat.dispose();
    this.starGeo.dispose();
    this.starCrownGeo.dispose();
    for (const m of this.starMats) m.dispose();
    this.dendriteGeo.dispose();
    this.dendriteMat.dispose();
    this.poolGeo.dispose();
    this.centerPoolMat.dispose();
    this.spikePoolMat.dispose();
    this.spikeGeo.dispose();
    this.spikeMat.dispose();
    this.uprightFernGeo.dispose();
    this.uprightFernMat.dispose();
    this.domeGeo.dispose();
    this.domeBackMat.dispose();
    this.domeFrontMat.dispose();
    this.domeDistortMat.dispose();
    this.novaOrbGeo.dispose();
    this.novaOrbMat.dispose();
    this.novaGeo.dispose();
    this.novaMat.dispose();
    this.shockMat.dispose();
    this.burstGeo.dispose();
    this.burstMat.dispose();
    this.burstFloorMat.dispose();
    this.shardGeo.dispose();
    this.shardMat.dispose();
    this.shardMesh.dispose();
    this.dummyChipMat.dispose();
    this.dummyChipMesh.dispose();
    this._fountainCloud.geo.dispose();
    this.fountainMat.dispose();
    this._shatterStreaks.geo.dispose();
    this.shatterStreakMat.dispose();
    this._snowCloud.geo.dispose();
    this.snowMat.dispose();
    this._glitterCloud.geo.dispose();
    this.glitterMat.dispose();
    releaseCryoTextures();
    super.dispose();
  }
}
