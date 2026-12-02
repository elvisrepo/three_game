import {
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DynamicDrawUsage,
  Euler,
  FloatType,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  NearestFilter,
  Quaternion,
  RGBAFormat,
  RingGeometry,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { DEFAULT_SETTINGS, settings } from '../../config/settings.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { getColor } from '../../utils/color.js';
import { createRng, rng } from '../../utils/rng.js';
import { getModel } from '../../loaders/ModelCache.js';
import {
  createSkyBeamMaterial,
  createPrismCrystalMaterial,
  createSpectrumFanMaterial,
  createGlassShardMaterial,
  createCathedralFrameMaterial,
  createRoseTraceryMaterial,
  createStainedGlassMaterial,
  createRoseWindowMaterial,
  createFloorPoolMaterial,
  createFloorCausticsMaterial,
  createRoseFlareMaterial,
  createGodRaysMaterial,
  createRainbowDustMaterial
} from '../../materials/shots/prism/PrismMaterials.js';
import {
  ROSE_CENTER,
  buildPrismCrystalGeometry,
  buildGlassShardGeometry,
  buildMergedCathedralData,
  buildSpectrumFanGeometry,
  buildGlassShardSpecs,
  buildRainbowDustGeometry
} from '../../materials/shots/prism/CathedralGeometry.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)               */
/* -------------------------------------------------------------------------- */
const T_BEAM_START = 0.24;     // f02 (0.30) clean/starting -> drops down by f03 (0.45)
const T_BEAM_FULL = 0.42;      // full beam + hovering prism at f03 (0.45)
const T_FAN_START = 0.52;      // f04 (0.60) rainbow fan & shards bloom out
const T_BUILD_START = 1.02;    // f07 (1.05) cathedral begins assembling bottom-up
const T_BUILD_END = 1.92;      // f13 (1.95) cathedral 100% assembled
const T_BEAM_OUT = 1.80;       // f11-f12 sky beam & hovering prism fade into spire
const T_FAN_OUT = 2.16;        // f14-f15 spectrum fan fades cleanly behind completed spire
const T_IGNITE_START = 2.38;   // f17 (2.55) rose window begins igniting -> crisp star by f19 (2.85)
const T_IGNITE_PEAK = 3.16;    // f21 (3.15) - f22 (3.30) peak flare + god rays
const T_SHATTER = 3.28;        // f22 (3.30) slow-motion shatter begins!
const T_LINGER_START = 4.45;   // f29 (4.35) still dramatic -> cools/fades over ~2 s
const TOTAL_DURATION = 6.50;

const ORBIT_SHARD_COUNT = 84;
const EXTRA_SHATTER_COUNT = 82;
const TOTAL_SHARD_COUNT = ORBIT_SHARD_COUNT + EXTRA_SHATTER_COUNT;
const DUST_COUNT = 320;
const DUMMY_RING_RADIUS = 4.95;
const DUMMY_STICK_COUNT_PER = 5;
const DUMMY_BOUNCE_COUNT_PER = 10;
const DUMMY_SHARD_COUNT_PER = DUMMY_STICK_COUNT_PER + DUMMY_BOUNCE_COUNT_PER;
const TOTAL_DUMMY_SHARD_COUNT = DUMMY_SHARD_COUNT_PER * 3;
const DUMMY_SHARD_COLORS = [
  new Color('#10d8ff'),
  new Color('#4a86ff'),
  new Color('#8e36ff'),
  new Color('#d838e8'),
  new Color('#26f0d2')
];

/* -------------------------------------------------------------------------- */
/* Scratch math objects (zero per-frame allocations)                          */
/* -------------------------------------------------------------------------- */
const _mat4 = new Matrix4();
const _mat4B = new Matrix4();
const _pos = new Vector3();
const _rel = new Vector3();
const _nickDir = new Vector3();
const _dummyWPos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _euler = new Euler();
const _zeroMatrix = new Matrix4().makeScale(0, 0, 0);
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightCol1 = new Color();
const _lightCol2 = new Color();
const _lightColWarm = new Color('#ffe8ff');
const _flashCol = new Color('#fff5ff');
const _goldRuneCol = new Color('#ffcb5a');
const _iceRuneCol = new Color('#86dcff');
const _dummyTintCol = new Color();
const _dummyRimCol = new Color();
const _dummyCrackCol = new Color();
const _defaultRimCol = new Color('#3fd8ff');
const _cyanCrackCol = new Color('#42e8ff');
const _violetCrackCol = new Color('#b458ff');
const _baseBeamCore = new Color('#ffffff');
const _baseBeamHalo = new Color('#7fd4ff');
const _baseLightCol1 = new Color('#6cd8ff');
const _baseLightCol2 = new Color('#b8ecff');
const _baseLightColWarm = new Color('#ffe8ff');
const _baseGoldRuneCol = new Color('#ffcb5a');
const _baseIceRuneCol = new Color('#86dcff');
const _baseCyanCrackCol = new Color('#42e8ff');
const _baseVioletCrackCol = new Color('#b458ff');
const _tBeam = new Vector3(1, 1, 1);
const _tCyan = new Vector3(1, 1, 1);
const _tViolet = new Vector3(1, 1, 1);
const _tPink = new Vector3(1, 1, 1);
const _tTeal = new Vector3(1, 1, 1);
const _tGold = new Vector3(1, 1, 1);
const _warmMatrix = new Matrix4().makeScale(0.05, 0.05, 0.05);
const PIECE_TEX_WIDTH = 256;

function computeTintRatio(out, currentHex, defaultHex) {
  if (currentHex === defaultHex) return out.set(1, 1, 1);
  const cur = getColor(currentHex);
  const def = getColor(defaultHex);
  return out.set(
    cur.r / Math.max(def.r, 1e-3),
    cur.g / Math.max(def.g, 1e-3),
    cur.b / Math.max(def.b, 1e-3)
  );
}

function applyTintColor(out, base, tint) {
  return out.setRGB(base.r * tint.x, base.g * tint.y, base.b * tint.z);
}

/**
 * 01 — Prism Cathedral.
 *
 * Full procedural AAA Prism Cathedral spell:
 *   1. Vertical sky beam descending from top onto hovering diamond prism (f02-f12)
 *   2. Spinning refractive octahedral prism crystal (f03-f11)
 *   3. Full-spectrum V-shaped rainbow prism fan shooting up & out (f04-f15)
 *   4. Counter-rotating rings of glowing cyan/violet stained-glass shards spiraling inward (f04-f13)
 *   5. Procedural 3D Gothic cathedral assembling bottom-up around centre dummy (f07-f22)
 *   6. Radiating rainbow floor caustic streaks + glowing gold rune circle (f09-f29+)
 *   7. Rose window ignition starburst + prismatic volumetric god rays (f17-f29+)
 *   8. Slow-motion cathedral shatter into tumbling shards + floating rose window + rainbow bokeh dust (f22-f29+)
 *   9. Smooth lingering fade & rune cooldown (f29+ -> 6.5s)
 */
export class PrismAbility extends ShotAbility {
  constructor(context) {
    super('prism', context, TOTAL_DURATION);
  }

  createShaders() {
    this.root = new Group();
    this.root.name = 'PrismCathedralRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- 1. Sky Beam (f02-f12) ---- */
    this.beamGeo = new CylinderGeometry(1, 1, 14, 24, 1, true);
    this.beamGeo.translate(0, 7.0, 0);
    this.beamCoreMat = createSkyBeamMaterial(true);
    this.beamHaloMat = createSkyBeamMaterial(false);

    this.beamCoreMesh = new Mesh(this.beamGeo, this.beamCoreMat);
    this.beamCoreMesh.layers.set(LAYER.VFX);
    this.beamCoreMesh.renderOrder = 14;
    this.beamCoreMesh.frustumCulled = false;

    this.beamHaloMesh = new Mesh(this.beamGeo, this.beamHaloMat);
    this.beamHaloMesh.layers.set(LAYER.VFX);
    this.beamHaloMesh.renderOrder = 13;
    this.beamHaloMesh.frustumCulled = false;
    this.root.add(this.beamHaloMesh, this.beamCoreMesh);

    /* ---- 2. Hovering Prism Crystal (f03-f11) ---- */
    this.prismGeo = buildPrismCrystalGeometry();
    this.prismMat = createPrismCrystalMaterial();
    this.prismMesh = new Mesh(this.prismGeo, this.prismMat);
    this.prismMesh.layers.set(LAYER.VFX);
    this.prismMesh.renderOrder = 15;
    this.prismMesh.frustumCulled = false;
    this.root.add(this.prismMesh);

    /* ---- 3. Rainbow Spectrum Fan (f04-f15) ---- */
    // Tight semi-elliptical fan matching PlaneGeometry(19.5, 9.8) UV space (trims ~47% discarded corners!)
    this.fanGeo = buildSpectrumFanGeometry(19.5, 9.8, 24);
    this.fanMat = createSpectrumFanMaterial();
    this.fanMesh = new Mesh(this.fanGeo, this.fanMat);
    this.fanMesh.layers.set(LAYER.VFX);
    this.fanMesh.renderOrder = 10;
    this.fanMesh.frustumCulled = false;
    this.root.add(this.fanMesh);

    /* ---- 4. Floor Glow Pool + Radiating Rainbow Caustics ---- */
    this.floorPoolGeo = new CircleGeometry(2.9, 32).rotateX(-Math.PI / 2);
    this.floorPoolMat = createFloorPoolMaterial();
    this.floorPoolMesh = new Mesh(this.floorPoolGeo, this.floorPoolMat);
    this.floorPoolMesh.position.y = 0.028;
    this.floorPoolMesh.layers.set(LAYER.VFX);
    this.floorPoolMesh.renderOrder = 5;
    this.floorPoolMesh.frustumCulled = false;
    this.root.add(this.floorPoolMesh);

    this.causticsGeo = new RingGeometry(2.0, 9.6, 48, 1).rotateX(-Math.PI / 2);
    this.causticsMat = createFloorCausticsMaterial();
    this.causticsMesh = new Mesh(this.causticsGeo, this.causticsMat);
    this.causticsMesh.position.y = 0.036;
    this.causticsMesh.layers.set(LAYER.VFX);
    this.causticsMesh.renderOrder = 6;
    this.causticsMesh.frustumCulled = false;
    this.root.add(this.causticsMesh);

    /* ---- 5. Merged 3D Gothic Cathedral (198 pieces -> 4 draw calls!) ---- */
    this.cathedralGroup = new Group();
    this.cathedralGroup.layers.set(LAYER.VFX);
    this.root.add(this.cathedralGroup);

    const gltf = getModel('prism/cathedral');
    const merged = buildMergedCathedralData(gltf);
    this._pieces = merged.pieces;
    this._allAssembledT = merged.allAssembledT;

    // 256x2 RGBA Float DataTexture: row 0 = (pos.xyz, scale), row 1 = quat.xyzw
    this._pieceXformData = new Float32Array(PIECE_TEX_WIDTH * 2 * 4);
    this._pieceXformTex = new DataTexture(
      this._pieceXformData,
      PIECE_TEX_WIDTH,
      2,
      RGBAFormat,
      FloatType
    );
    this._pieceXformTex.minFilter = NearestFilter;
    this._pieceXformTex.magFilter = NearestFilter;
    this._pieceXformTex.generateMipmaps = false;
    this._pieceXformTex.flipY = false;
    this._pieceState = '';
    this._writeRestPieceTransforms();

    this.frameMat = createCathedralFrameMaterial(this._pieceXformTex);
    this.roseTraceryMat = createRoseTraceryMaterial(this._pieceXformTex);
    this.stainedMat = createStainedGlassMaterial(this._pieceXformTex);
    this.roseMat = createRoseWindowMaterial(this._pieceXformTex);

    const addMerged = (geo, mat, renderOrder) => {
      if (!geo) return null;
      const m = new Mesh(geo, mat);
      m.layers.set(LAYER.VFX);
      m.renderOrder = renderOrder;
      m.frustumCulled = false;
      this.cathedralGroup.add(m);
      return m;
    };
    this._frameMesh = addMerged(merged.geometries.frame, this.frameMat, 11);
    this._stainedMesh = addMerged(merged.geometries.stained, this.stainedMat, 12);
    this._roseMesh = addMerged(merged.geometries.rose, this.roseMat, 12);
    this._roseTraceryMesh = addMerged(merged.geometries.roseTracery, this.roseTraceryMat, 13);

    /* ---- 6. Instanced Stained-Glass Shards (Orbit -> Spire -> Shatter!) ---- */
    this._shardSpecs = buildGlassShardSpecs(ORBIT_SHARD_COUNT, EXTRA_SHATTER_COUNT, this._pieces);
    this.shardGeo = buildGlassShardGeometry();

    const shardColors = new Float32Array(TOTAL_SHARD_COUNT * 3);
    const shardParams = new Float32Array(TOTAL_SHARD_COUNT * 4);
    for (let i = 0; i < TOTAL_SHARD_COUNT; i++) {
      const sp = this._shardSpecs[i];
      shardColors[i * 3 + 0] = sp.color.r;
      shardColors[i * 3 + 1] = sp.color.g;
      shardColors[i * 3 + 2] = sp.color.b;
      shardParams[i * 4 + 0] = sp.seed;
      shardParams[i * 4 + 1] = 0.0;
      shardParams[i * 4 + 2] = i === 0 ? 0.02 : 0.0; // warm 1 shard for _warmDraw
      shardParams[i * 4 + 3] = sp.colorIdx ?? 0;
    }
    this._shardParamsArr = shardParams;
    this._shardParamsAttr = new InstancedBufferAttribute(shardParams, 4);
    this._shardParamsAttr.setUsage(DynamicDrawUsage);
    this.shardGeo.setAttribute('aColor', new InstancedBufferAttribute(shardColors, 3));
    this.shardGeo.setAttribute('aParams', this._shardParamsAttr);

    this.shardMat = createGlassShardMaterial();
    this.shardMesh = new InstancedMesh(this.shardGeo, this.shardMat, TOTAL_SHARD_COUNT);
    this.shardMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shardMesh.layers.set(LAYER.VFX);
    this.shardMesh.renderOrder = 14;
    this.shardMesh.frustumCulled = false;
    this.root.add(this.shardMesh);

    /* ---- 6b. Shatter Glass Fragments that Stick / Bounce Off Each Dummy ---- */
    this.dummyShardGeo = buildGlassShardGeometry();
    const dummyShardColors = new Float32Array(TOTAL_DUMMY_SHARD_COUNT * 3);
    const dummyShardParams = new Float32Array(TOTAL_DUMMY_SHARD_COUNT * 4);
    for (let i = 0; i < TOTAL_DUMMY_SHARD_COUNT; i++) {
      const col = DUMMY_SHARD_COLORS[i % DUMMY_SHARD_COLORS.length];
      dummyShardColors[i * 3 + 0] = col.r;
      dummyShardColors[i * 3 + 1] = col.g;
      dummyShardColors[i * 3 + 2] = col.b;
      dummyShardParams[i * 4 + 0] = (i * 0.6180339) % 1;
      dummyShardParams[i * 4 + 1] = 0.0;
      dummyShardParams[i * 4 + 2] = i === 0 ? 0.02 : 0.0;
      dummyShardParams[i * 4 + 3] = [0, 1, 2, 4, 5][i % 5];
    }
    this._dummyShardColorArr = dummyShardColors;
    this._dummyShardColorAttr = new InstancedBufferAttribute(dummyShardColors, 3);
    this._dummyShardParamsArr = dummyShardParams;
    this._dummyShardParamsAttr = new InstancedBufferAttribute(dummyShardParams, 4);
    this._dummyShardParamsAttr.setUsage(DynamicDrawUsage);
    this.dummyShardGeo.setAttribute('aColor', this._dummyShardColorAttr);
    this.dummyShardGeo.setAttribute('aParams', this._dummyShardParamsAttr);

    this.dummyShardMat = createGlassShardMaterial();
    this.dummyShardMesh = new InstancedMesh(this.dummyShardGeo, this.dummyShardMat, TOTAL_DUMMY_SHARD_COUNT);
    this.dummyShardMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.dummyShardMesh.layers.set(LAYER.VFX);
    this.dummyShardMesh.renderOrder = 15;
    this.dummyShardMesh.frustumCulled = false;
    this.root.add(this.dummyShardMesh);
    this._dummyShards = [];
    this._peakHitTimes = { back: 3.01, left: 2.99, right: 2.99 };
    this._shatterHitTimes = { back: 3.84, left: 3.76, right: 3.80 };

    /* ---- 7. Volumetric Prismatic God Rays + Rose Window Starburst Flare ---- */
    this.godRaysGeo = new CircleGeometry(1, 32);
    this.godRaysGeo.scale(4.1, 3.6, 1);
    this.godRaysMat = createGodRaysMaterial();
    this.godRaysMesh = new Mesh(this.godRaysGeo, this.godRaysMat);
    this.godRaysMesh.layers.set(LAYER.VFX);
    this.godRaysMesh.renderOrder = 12;
    this.godRaysMesh.frustumCulled = false;
    this.root.add(this.godRaysMesh);

    this.roseFlareGeo = new CircleGeometry(1.9, 32);
    this.roseFlareMat = createRoseFlareMaterial();
    this.roseFlareMesh = new Mesh(this.roseFlareGeo, this.roseFlareMat);
    this.roseFlareMesh.layers.set(LAYER.VFX);
    this.roseFlareMesh.renderOrder = 18;
    this.roseFlareMesh.frustumCulled = false;
    this.root.add(this.roseFlareMesh);

    /* ---- 8. Rainbow Sparkle & Bokeh Dust Cloud (f22-f29+) ---- */
    this._dust = buildRainbowDustGeometry(DUST_COUNT);
    // Warm 1 dust quad for _warmDraw without touching global rng (onSpawn re-initializes all 320)
    this._dust.start[1] = 2.0;
    this._dust.params[1] = 2.0;
    this._dust.params[2] = 0.08;
    this._dust.geo.attributes.aStart.needsUpdate = true;
    this._dust.geo.attributes.aParams.needsUpdate = true;

    this.dustMat = createRainbowDustMaterial();
    this.dustMesh = new Mesh(this._dust.geo, this.dustMat);
    this.dustMesh.layers.set(LAYER.VFX);
    this.dustMesh.renderOrder = 15;
    this.dustMesh.frustumCulled = false;
    this.root.add(this.dustMesh);

    // Hide meshes for idle state while keeping warm matrices/uniforms for _warmDraw
    this._hideAllMeshes();
    for (let i = 0; i < TOTAL_SHARD_COUNT; i++) {
      this.shardMesh.setMatrixAt(i, i === 0 ? _warmMatrix : _zeroMatrix);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < TOTAL_DUMMY_SHARD_COUNT; i++) {
      this.dummyShardMesh.setMatrixAt(i, i === 0 ? _warmMatrix : _zeroMatrix);
    }
    this.dummyShardMesh.instanceMatrix.needsUpdate = true;
  }

  get firstCastMeshes() {
    return [this.beamCoreMesh, this.beamHaloMesh, this.prismMesh, this.shardMesh,
      this.floorPoolMesh, this.fanMesh];
  }

  get instanceCount() {
    let count = 0;
    if (this.shardMesh?.visible) count += TOTAL_SHARD_COUNT;
    if (this.dummyShardMesh?.visible) count += TOTAL_DUMMY_SHARD_COUNT;
    if (this.dustMesh?.visible) count += DUST_COUNT;
    return count;
  }

  _hideAllMeshes() {
    this.beamCoreMesh.visible = false;
    this.beamHaloMesh.visible = false;
    this.prismMesh.visible = false;
    this.fanMesh.visible = false;
    this.floorPoolMesh.visible = false;
    this.causticsMesh.visible = false;
    this.cathedralGroup.visible = false;
    this.shardMesh.visible = false;
    this.dummyShardMesh.visible = false;
    this.godRaysMesh.visible = false;
    this.roseFlareMesh.visible = false;
    this.dustMesh.visible = false;
  }

  _resetVisualState() {
    this._hideAllMeshes();
    for (let i = 0; i < TOTAL_SHARD_COUNT; i++) {
      this.shardMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < TOTAL_DUMMY_SHARD_COUNT; i++) {
      this.dummyShardMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.dummyShardMesh.instanceMatrix.needsUpdate = true;
  }

  _writePieceTransform(i, px, py, pz, scale, qx, qy, qz, qw) {
    const data = this._pieceXformData;
    const o0 = i * 4;
    const o1 = (PIECE_TEX_WIDTH + i) * 4;
    data[o0 + 0] = px;
    data[o0 + 1] = py;
    data[o0 + 2] = pz;
    data[o0 + 3] = scale;
    data[o1 + 0] = qx;
    data[o1 + 1] = qy;
    data[o1 + 2] = qz;
    data[o1 + 3] = qw;
  }

  _writeRestPieceTransforms() {
    const pieces = this._pieces;
    for (let i = 0; i < pieces.length; i++) {
      const sp = pieces[i];
      if (sp.restRot.x !== 0 || sp.restRot.y !== 0 || sp.restRot.z !== 0) {
        _euler.set(sp.restRot.x, sp.restRot.y, sp.restRot.z);
        _quat.setFromEuler(_euler);
        this._writePieceTransform(i, sp.restPos.x, sp.restPos.y, sp.restPos.z, 1.0, _quat.x, _quat.y, _quat.z, _quat.w);
      } else {
        this._writePieceTransform(i, sp.restPos.x, sp.restPos.y, sp.restPos.z, 1.0, 0, 0, 0, 1);
      }
    }
    this._pieceXformTex.needsUpdate = true;
    this._pieceState = 'rest';
  }

  _initDustTrajectories() {
    const { geo, start, vel, params } = this._dust;
    for (let i = 0; i < DUST_COUNT; i++) {
      const i3 = i * 3;
      const i4 = i * 4;

      const az = rng.random() * Math.PI * 2;
      const elev = (rng.random() - 0.36) * Math.PI * 0.85;
      const ce = Math.cos(elev);
      const r0 = 0.25 + Math.pow(rng.random(), 0.72) * 1.25;
      const spd = 1.05 + rng.random() * 3.40;

      start[i3 + 0] = ROSE_CENTER.x + Math.cos(az) * ce * r0;
      start[i3 + 1] = ROSE_CENTER.y + Math.sin(elev) * r0 * 0.85;
      start[i3 + 2] = ROSE_CENTER.z - 0.25 + Math.sin(az) * ce * r0 * 0.65;

      vel[i3 + 0] = Math.cos(az) * ce * spd * 1.20;
      vel[i3 + 1] = Math.sin(elev) * spd * 0.92 + 0.26;
      vel[i3 + 2] = Math.sin(az) * ce * spd * 0.55;

      params[i4 + 0] = rng.random() * 0.36;               // staggered burst delay
      params[i4 + 1] = 1.85 + rng.random() * 1.30;       // lingers gracefully through f29+
      params[i4 + 2] = 0.050 + Math.pow(rng.random(), 1.75) * 0.135; // crisp pinprick glints & jewel bokeh!
      params[i4 + 3] = rng.random();                      // full rainbow spectrum hue
    }
    geo.attributes.aStart.needsUpdate = true;
    geo.attributes.aVel.needsUpdate = true;
    geo.attributes.aParams.needsUpdate = true;
  }

  /**
   * Compute exact dummy hit timings from the actual shard orbit rings, rose window
   * ignition peak, and shattering spire panel / fragment trajectories, then schedule
   * deterministic hits on all 3 dummies.
   */
  _scheduleDummyHits() {
    const dummies = this.ctx.dummies;
    if (!dummies?.hit) return;

    const cfg = this.config;
    const catScale = cfg.cathedralScale;
    const shSpd = Math.max(0.35, cfg.shatterSpeed);
    const names = dummies.names ?? ['back', 'left', 'right'];
    const roseY = ROSE_CENTER.y * catScale;
    const roseZ = ROSE_CENTER.z * catScale;

    for (let dIdx = 0; dIdx < names.length; dIdx++) {
      const name = names[dIdx];
      const root = dummies.get(name);
      const dx = (root ? root.position.x : 0) - this.centre.x;
      const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
      const distXZ = Math.hypot(dx, dz) || DUMMY_RING_RADIUS;
      const radX = dx / distXZ;
      const radZ = dz / distXZ;
      const dummyAng = Math.atan2(dz, dx);

      /* ---- 1. Orbiting glass shard grazes (f05-f12: t = 0.74..1.76 s) ---- */
      // Sample actual orbiting/spiraling shard positions to find real passes near this dummy
      const grazes = [];
      let lastNickT = -1;
      for (let sampleT = 0.74; sampleT <= 1.78 && grazes.length < 5; sampleT += 0.015) {
        if (lastNickT >= 0 && sampleT - lastNickT < 0.21) continue;
        let bestDistSq = 0.78 * 0.78;
        let bestShard = null;
        let bestAng = 0;
        for (let i = 0; i < ORBIT_SHARD_COUNT; i++) {
          const sp = this._shardSpecs[i];
          if (sampleT >= sp.arriveStart + sp.arriveDur * 0.35) continue;
          let sx, sz, ang;
          if (sampleT < sp.arriveStart) {
            ang = sp.orbitAngle + sampleT * sp.orbitSpeed;
            const lift = smoothstep(0.85, sp.arriveStart, sampleT);
            const r = sp.orbitRadius * lerp(1.06, 0.88, lift);
            sx = Math.cos(ang) * r;
            sz = Math.sin(ang) * r;
          } else {
            const u = saturate((sampleT - sp.arriveStart) / sp.arriveDur);
            const eu = Easing.inOutCubic(u);
            ang = sp.orbitAngle + sampleT * sp.orbitSpeed + eu * 1.45 * Math.sign(sp.orbitSpeed);
            const startR = sp.orbitRadius * 0.88;
            sx = lerp(Math.cos(ang) * startR, sp.slotPos.x * catScale, eu);
            sz = lerp(Math.sin(ang) * startR, sp.slotPos.z * catScale, eu);
          }
          const ddx = sx - dx;
          const ddz = sz - dz;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestShard = sp;
            bestAng = ang;
          }
        }
        if (bestShard) {
          grazes.push({
            time: sampleT,
            spinSign: bestShard.orbitSpeed >= 0 ? 1 : -1,
            ang: bestAng
          });
          lastNickT = sampleT;
        }
      }

      // Schedule alternating small nick hits with crisp white-cyan flashes
      for (let k = 0; k < grazes.length; k++) {
        const g = grazes[k];
        const altSign = k % 2 === 0 ? g.spinSign : -g.spinSign;
        const tanX = -Math.sin(g.ang) * altSign;
        const tanZ = Math.cos(g.ang) * altSign;
        _nickDir.set(tanX * 0.88 + radX * 0.34, 0, tanZ * 0.88 + radZ * 0.34).normalize();
        dummies.hit(name, {
          strength: 0.17 + (k % 3) * 0.035,
          dir: _nickDir,
          time: g.time,
          stiffness: 150,
          damping: 0.36,
          twist: altSign * (0.11 + (k % 2) * 0.04),
          flashColor: k % 2 === 0 ? '#e6fcff' : '#96ebff',
          flashIntensity: 0.24 + (k % 2) * 0.06
        });
      }

      /* ---- 2. Rose Window PEAK knockback (f17-f21 -> hits ~f20, tilt peaks at f21!) ---- */
      const distFromRose = Math.hypot(dx, 1.80 - roseY, dz - roseZ);
      // Flare reaches full intensity at T_IGNITE_PEAK - 0.24 (2.92 s); shock pulse reaches rim shortly after
      const peakHitT = (T_IGNITE_PEAK - 0.24) + distFromRose / 72.0;
      this._peakHitTimes[name] = peakHitT;

      dummies.hit(name, {
        strength: 0.98,
        time: peakHitT,
        stiffness: 86,
        damping: 0.25,
        twist: name === 'left' ? -0.22 : name === 'right' ? 0.22 : 0.18,
        flashColor: '#f8fcff',
        flashIntensity: 0.60
      });

      /* ---- 3. Shatter flying panels/fragments second impact (f22-f29 -> ~f25-f26) ---- */
      // Find earliest wave of shatter shards crossing this dummy's radius in its sector
      const arrivalTimes = [];
      for (let i = 0; i < TOTAL_SHARD_COUNT; i++) {
        const sp = this._shardSpecs[i];
        const vx = sp.shatterVel.x;
        const vz = sp.shatterVel.z;
        const vRad = vx * radX + vz * radZ;
        if (vRad <= 1.2) continue;
        const startR = sp.slotPos.x * catScale * radX + sp.slotPos.z * catScale * radZ;
        const dirAng = Math.atan2(vz, vx);
        let dAng = Math.abs(dirAng - dummyAng);
        if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
        if (dAng > 0.95) continue;
        const dampK = sp.isExtraShatter ? 0.78 : 0.85;
        const needDampT = (distXZ - 0.25 - startR) / vRad;
        if (needDampT <= 0.05 || needDampT >= 0.95 / dampK) continue;
        const st = -Math.log(1.0 - needDampT * dampK) / dampK;
        const arriveT = T_SHATTER + sp.shatterDelay + st / shSpd;
        if (arriveT >= T_SHATTER + 0.30 && arriveT <= T_SHATTER + 1.05) {
          arrivalTimes.push(arriveT);
        }
      }
      arrivalTimes.sort((a, b) => a - b);
      const hit2T = arrivalTimes.length > 0
        ? clamp(arrivalTimes[Math.min(2, arrivalTimes.length - 1)], T_SHATTER + 0.42 / shSpd, T_SHATTER + 0.66 / shSpd)
        : T_SHATTER + (0.48 + dIdx * 0.03) / shSpd;
      this._shatterHitTimes[name] = hit2T;

      const tangSign = name === 'left' ? 1 : name === 'right' ? -1 : 1;
      _nickDir.set(radX * 0.92 - radZ * 0.22 * tangSign, 0, radZ * 0.92 + radX * 0.22 * tangSign).normalize();
      dummies.hit(name, {
        strength: 0.56,
        dir: _nickDir,
        time: hit2T,
        stiffness: 110,
        damping: 0.28,
        twist: -tangSign * 0.22,
        flashColor: '#b4e8ff',
        flashIntensity: 0.44
      });
    }
  }

  /**
   * Build deterministic specs for 15 glass fragments per dummy (5 sticking + 10 bouncing)
   * that fly out of the shattering cathedral spire and strike each dummy at `_shatterHitTimes`.
   */
  _initDummyShardSpecs() {
    const rand = createRng('prism-dummy-shards-v1');
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? ['back', 'left', 'right'];
    const catScale = this.config.cathedralScale;
    const specs = [];

    // Pre-placed anatomical chest/shoulder/head stick slots (dummy-local Y and side bias)
    const stickSlots = [
      { y: 1.22, lat: -0.10, rx: 0.25, rz: 0.17 }, // upper chest / shoulder
      { y: 1.06, lat: 0.11,  rx: 0.23, rz: 0.16 }, // mid torso
      { y: 1.32, lat: 0.06,  rx: 0.21, rz: 0.15 }, // collarbone / upper shoulder
      { y: 0.94, lat: -0.07, rx: 0.18, rz: 0.14 }, // lower rib / waist
      { y: 1.56, lat: 0.04,  rx: 0.12, rz: 0.13 }  // cheek / temple
    ];

    let idx = 0;
    for (let dIdx = 0; dIdx < names.length; dIdx++) {
      const name = names[dIdx];
      const root = dummies?.get(name);
      const dx = (root ? root.position.x : 0) - this.centre.x;
      const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
      const rotY = root ? root.rotation.y : 0;
      const distXZ = Math.hypot(dx, dz) || DUMMY_RING_RADIUS;
      const radX = dx / distXZ;
      const radZ = dz / distXZ;
      const tangX = -radZ;
      const tangZ = radX;

      // Cathedral-facing unit vector in dummy-rig local XZ space
      const toCatX = -radX;
      const toCatZ = -radZ;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const inLocalX = toCatX * cosR - toCatZ * sinR;
      const inLocalZ = toCatX * sinR + toCatZ * cosR;
      const latLocalX = -inLocalZ;
      const latLocalZ = inLocalX;

      const baseHitT = this._shatterHitTimes[name] ?? (T_SHATTER + 0.50);

      for (let j = 0; j < DUMMY_SHARD_COUNT_PER; j++, idx++) {
        const isStick = j < DUMMY_STICK_COUNT_PER;
        const cSlot = (dIdx * 2 + j) % DUMMY_SHARD_COLORS.length;
        const col = DUMMY_SHARD_COLORS[cSlot];
        this._dummyShardColorArr[idx * 3 + 0] = col.r;
        this._dummyShardColorArr[idx * 3 + 1] = col.g;
        this._dummyShardColorArr[idx * 3 + 2] = col.b;
        this._dummyShardParamsArr[idx * 4 + 3] = [0, 1, 2, 4, 5][cSlot];

        const launchT = T_SHATTER + rand.random() * 0.12;
        const hitT = baseHitT + (isStick ? (j - 2) * 0.018 : (rand.random() - 0.35) * 0.08);
        const startR = (0.95 + rand.random() * 1.15) * catScale;
        const startLat = (rand.random() - 0.5) * 1.35 * catScale;
        const sx = radX * startR + tangX * startLat;
        const sy = (1.65 + rand.random() * 2.15) * catScale;
        const sz = radZ * startR + tangZ * startLat;

        if (isStick) {
          const slot = stickSlots[j];
          const lx = inLocalX * slot.rx * 1.08 + latLocalX * slot.lat;
          const ly = slot.y + (rand.random() - 0.5) * 0.04;
          const lz = inLocalZ * slot.rz * 1.08 + latLocalZ * slot.lat;

          // Orient the shard blade (+Y axis of shardGeo) sticking out toward the incoming cathedral vector
          const outPitch = 0.72 + (rand.random() - 0.5) * 0.34;
          const outYaw = Math.atan2(inLocalX, inLocalZ) + (rand.random() - 0.5) * 0.36;
          const outRoll = (rand.random() - 0.5) * 0.55;
          const scBase = 0.36 + rand.random() * 0.16;

          specs.push({
            dummyName: name,
            isStick: true,
            seed: rand.random(),
            launchT,
            hitT,
            sx, sy, sz,
            lx, ly, lz,
            rotX: outPitch,
            rotY: outYaw,
            rotZ: outRoll,
            scaleX: scBase * 0.72,
            scaleY: scBase * 1.35,
            scaleZ: scBase * 0.85,
            spinX: (rand.random() - 0.5) * 8.0,
            spinY: (rand.random() - 0.5) * 8.0,
            spinZ: (rand.random() - 0.5) * 8.0
          });
        } else {
          const hitLocalY = 0.76 + rand.random() * 0.84;
          const sideSpread = (rand.random() - 0.5) * 0.62;
          const hx = dx - radX * 0.24 + tangX * sideSpread;
          const hy = hitLocalY * 1.65;
          const hz = dz - radZ * 0.24 + tangZ * sideSpread;

          // Ricochet off the dummy: sideways + slight outward/back bounce + upward pop
          const sideSign = sideSpread >= 0 ? 1 : -1;
          const bOut = 0.65 + rand.random() * 2.25;
          const bSide = sideSign * (1.55 + rand.random() * 2.45);
          const scBase = 0.22 + rand.random() * 0.18;

          specs.push({
            dummyName: name,
            isStick: false,
            seed: rand.random(),
            launchT,
            hitT,
            sx, sy, sz,
            hx, hy, hz,
            bvx: radX * bOut + tangX * bSide,
            bvy: 1.25 + rand.random() * 2.45,
            bvz: radZ * bOut + tangZ * bSide,
            gravity: 6.2 + rand.random() * 1.8,
            drag: 0.32 + rand.random() * 0.20,
            life: 1.55 + rand.random() * 0.75,
            scaleX: scBase * 0.82,
            scaleY: scBase * 1.25,
            scaleZ: scBase * 0.85,
            spinX: (rand.random() - 0.5) * 12.0,
            spinY: (rand.random() - 0.5) * 12.0,
            spinZ: (rand.random() - 0.5) * 12.0
          });
        }
      }
    }

    this._dummyShards = specs;
    this._dummyShardColorAttr.needsUpdate = true;
    this._dummyShardParamsAttr.needsUpdate = true;
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);

    this._shatterTriggered = false;
    this._igniteFlashTriggered = false;
    this._initDustTrajectories();
    this._resetVisualState();
    this._scheduleDummyHits();
    this._initDummyShardSpecs();

    this.light = this.ctx.lights.acquire();
    this.upperLight = this.ctx.lights.acquire();

    this._sync(0, 0);
  }

  onUpdate(t, dt) {
    this._sync(t, dt);
  }

  onDestroy() {
    this._resetVisualState();
    this.ctx.lights.release(this.upperLight);
    this.upperLight = null;
    this.ctx.runes?.reset?.();
    this.ctx.dummies?.resetAll?.();
  }

  _sync(t, dt) {
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const catScale = cfg.cathedralScale;
    const prismY = cfg.prismHeight;
    const lingerFade = 1.0 - smoothstep(T_LINGER_START + 0.35, this.duration, t);

    const def = DEFAULT_SETTINGS.prism;
    computeTintRatio(_tBeam, cfg.colorBeam, def.colorBeam);
    computeTintRatio(_tCyan, cfg.colorCyan, def.colorCyan);
    computeTintRatio(_tViolet, cfg.colorViolet, def.colorViolet);
    computeTintRatio(_tPink, cfg.colorPink, def.colorPink);
    computeTintRatio(_tTeal, cfg.colorTeal, def.colorTeal);
    computeTintRatio(_tGold, cfg.colorGold, def.colorGold);

    // Sync relative palette tint multipliers every frame (exact identity (1,1,1) at default settings!)
    applyTintColor(this.beamCoreMat.uniforms.uColorCore.value, _baseBeamCore, _tBeam);
    applyTintColor(this.beamCoreMat.uniforms.uColorHalo.value, _baseBeamHalo, _tBeam);
    applyTintColor(this.beamHaloMat.uniforms.uColorCore.value, _baseBeamCore, _tBeam);
    applyTintColor(this.beamHaloMat.uniforms.uColorHalo.value, _baseBeamHalo, _tBeam);

    for (const mat of [this.prismMat, this.fanMat, this.frameMat, this.godRaysMat, this.roseFlareMat, this.dustMat]) {
      const u = mat.uniforms;
      u.uTintBeam.value.copy(_tBeam);
      u.uTintCyan.value.copy(_tCyan);
      u.uTintViolet.value.copy(_tViolet);
      u.uTintPink.value.copy(_tPink);
      u.uTintTeal.value.copy(_tTeal);
      u.uTintGold.value.copy(_tGold);
    }
    for (const mat of [this.stainedMat, this.shardMat, this.dummyShardMat]) {
      const u = mat.uniforms;
      u.uTintBeam.value.copy(_tBeam);
      u.uTintCyan.value.copy(_tCyan);
      u.uTintViolet.value.copy(_tViolet);
      u.uTintPink.value.copy(_tPink);
      u.uTintTeal.value.copy(_tTeal);
    }
    this.roseMat.uniforms.uTintBeam.value.copy(_tBeam);
    this.roseMat.uniforms.uTintPink.value.copy(_tPink);
    this.roseMat.uniforms.uTintViolet.value.copy(_tViolet);

    this.floorPoolMat.uniforms.uTintBeam.value.copy(_tBeam);
    this.floorPoolMat.uniforms.uTintCyan.value.copy(_tCyan);
    this.floorPoolMat.uniforms.uTintGold.value.copy(_tGold);

    this.causticsMat.uniforms.uTintCyan.value.copy(_tCyan);
    this.causticsMat.uniforms.uTintViolet.value.copy(_tViolet);
    this.causticsMat.uniforms.uTintPink.value.copy(_tPink);
    this.causticsMat.uniforms.uTintTeal.value.copy(_tTeal);
    this.causticsMat.uniforms.uTintGold.value.copy(_tGold);

    applyTintColor(_goldRuneCol, _baseGoldRuneCol, _tGold);
    applyTintColor(_iceRuneCol, _baseIceRuneCol, _tCyan);
    applyTintColor(_lightColWarm, _baseLightColWarm, _tBeam);
    applyTintColor(_cyanCrackCol, _baseCyanCrackCol, _tCyan);
    applyTintColor(_violetCrackCol, _baseVioletCrackCol, _tViolet);

    // Subtle localized camera impulse & ultra-tiny screen flash (<=0.02) using THREE.Color!
    if (t >= T_IGNITE_PEAK && !this._igniteFlashTriggered) {
      this._igniteFlashTriggered = true;
      this.ctx.flash?.trigger?.(_flashCol, 0.012, 0.001);
    }
    if (t >= T_SHATTER && !this._shatterTriggered) {
      this._shatterTriggered = true;
      this.ctx.shake?.add?.(0.11 * settings.global.explosionIntensity, 5.2, 22);
    }

    const roseWorldY = ROSE_CENTER.y * catScale;
    const roseWorldZ = ROSE_CENTER.z * catScale;

    /* ====================================================================== */
    /* 1. Sky Beam (f02-f12)                                                  */
    /* ====================================================================== */
    if (t >= T_BEAM_START && t < T_BEAM_OUT) {
      this.beamCoreMesh.visible = true;
      this.beamHaloMesh.visible = true;

      const dropU = saturate((t - T_BEAM_START) / (T_BEAM_FULL - T_BEAM_START));
      const bottomY = lerp(8.5, prismY - 0.16, Easing.outCubic(dropU));
      const appear = smoothstep(T_BEAM_START, T_BEAM_START + 0.08, t);
      const fadeOut = 1.0 - smoothstep(1.38, T_BEAM_OUT, t);
      // Beam tightens into a razor needle as the cathedral spire rises around it (f10-f11)
      const narrow = 1.0 - 0.62 * smoothstep(1.15, 1.65, t);

      const coreR = 0.12 * narrow;
      const haloR = 0.36 * narrow;
      this.beamCoreMesh.scale.set(coreR, 1, coreR);
      this.beamHaloMesh.scale.set(haloR, 1, haloR);

      const beamOp = appear * fadeOut * gOp;
      this.beamCoreMat.uniforms.uBottomY.value = bottomY;
      this.beamCoreMat.uniforms.uOpacity.value = beamOp;
      this.beamCoreMat.uniforms.uIntensity.value = cfg.beamIntensity;
      this.beamHaloMat.uniforms.uBottomY.value = bottomY;
      this.beamHaloMat.uniforms.uOpacity.value = beamOp;
      this.beamHaloMat.uniforms.uIntensity.value = cfg.beamIntensity;
    } else {
      this.beamCoreMesh.visible = false;
      this.beamHaloMesh.visible = false;
    }

    /* ====================================================================== */
    /* 2. Hovering Prism Crystal (f02-f12)                                    */
    /* ====================================================================== */
    if (t >= T_BEAM_START + 0.08 && t < T_BEAM_OUT) {
      this.prismMesh.visible = true;
      const appear = smoothstep(T_BEAM_START + 0.08, T_BEAM_FULL + 0.03, t);
      const fadeOut = 1.0 - smoothstep(1.42, T_BEAM_OUT, t);
      const bob = Math.sin(t * 3.8) * 0.04;
      const sc = cfg.prismScale * lerp(0.35, 1.0, Easing.outBack(appear)) * (0.65 + 0.35 * fadeOut);

      this.prismMesh.position.set(0, prismY + bob, 0);
      this.prismMesh.rotation.set(0.08 * Math.sin(t * 2.1), t * 1.45, 0.05 * Math.cos(t * 1.7));
      this.prismMesh.scale.setScalar(Math.max(0.001, sc));
      this.prismMat.uniforms.uOpacity.value = appear * fadeOut * gOp;
      this.prismMat.uniforms.uIntensity.value = 1.25 * cfg.beamIntensity;
    } else {
      this.prismMesh.visible = false;
    }

    /* ====================================================================== */
    /* 3. Rainbow Spectrum Fan (f04-f15)                                      */
    /* ====================================================================== */
    if (t >= T_FAN_START && t < T_FAN_OUT) {
      this.fanMesh.visible = true;
      // Compact semicircular fan in f06 (reach ~0.46) -> huge full-sky fan f08-f10!
      const growU = saturate((t - T_FAN_START) / 0.96);
      const reach = lerp(0.14, 1.0, Easing.inOutQuad(growU));
      const fadeIn = smoothstep(T_FAN_START, T_FAN_START + 0.12, t);
      const fadeOut = 1.0 - smoothstep(1.56, T_FAN_OUT, t);

      this.fanMesh.position.set(0, prismY - 0.14, -0.10);
      this.fanMat.uniforms.uReach.value = reach;
      this.fanMat.uniforms.uHalfAngle.value = 1.05 * cfg.fanSpread;
      this.fanMat.uniforms.uOpacity.value = fadeIn * fadeOut * gOp;
      this.fanMat.uniforms.uIntensity.value = cfg.fanIntensity;
    } else {
      this.fanMesh.visible = false;
    }

    /* ====================================================================== */
    /* 4. Floor Pool + Radiating Rainbow Caustics + Gold Rune Glow            */
    /* ====================================================================== */
    const poolIn = smoothstep(0.48, 0.78, t);
    const goldMix = smoothstep(1.62, 2.15, t);
    const poolAlpha = poolIn * lingerFade;

    if (poolAlpha > 0.004) {
      this.floorPoolMesh.visible = true;
      const igniteBoost = smoothstep(T_IGNITE_START, T_IGNITE_PEAK, t) * (1.0 - smoothstep(3.85, 5.2, t));
      this.floorPoolMat.uniforms.uOpacity.value = poolAlpha * (0.76 + 0.24 * igniteBoost) * gOp;
      this.floorPoolMat.uniforms.uGoldMix.value = goldMix;
      this.floorPoolMat.uniforms.uRadius.value = lerp(2.22, 2.58, goldMix);
      this.floorPoolMat.uniforms.uIntensity.value = cfg.causticIntensity;
    } else {
      this.floorPoolMesh.visible = false;
    }

    // Radiating rainbow floor caustics (f09-f29+)
    const causticIn = smoothstep(1.24, 1.88, t);
    const causticOut = 1.0 - smoothstep(3.65, 5.85, t);
    const causticAlpha = causticIn * causticOut;
    if (causticAlpha > 0.004) {
      this.causticsMesh.visible = true;
      const radScale = lerp(0.72, 1.0, Easing.outCubic(causticIn));
      this.causticsMat.uniforms.uOpacity.value = causticAlpha * gOp;
      this.causticsMat.uniforms.uRadius.value = cfg.causticRadius * radScale;
      this.causticsMat.uniforms.uIntensity.value = cfg.causticIntensity;
    } else {
      this.causticsMesh.visible = false;
    }

    // Gold rune circle glow (subtle early -> crisp radiant warm gold f13..f29 -> cools to rest)
    if (this.ctx.runes?.setGlow) {
      const earlyGlow = smoothstep(0.55, 1.05, t) * (1.0 - goldMix) * 0.16;
      const goldGlow = smoothstep(1.55, 2.25, t) * (1.0 - smoothstep(4.35, 6.25, t));
      const peakPulse = smoothstep(T_IGNITE_START, T_IGNITE_PEAK, t) * (1.0 - smoothstep(3.85, 5.0, t)) * 0.34;
      if (goldGlow > 0.01) {
        this.ctx.runes.setGlow(_goldRuneCol, (0.62 + peakPulse) * goldGlow * cfg.runeIntensity);
      } else if (earlyGlow > 0.01) {
        this.ctx.runes.setGlow(_iceRuneCol, earlyGlow * cfg.runeIntensity);
      } else {
        this.ctx.runes.setGlow(_goldRuneCol, 0);
      }
    }

    /* ====================================================================== */
    /* 5. Procedural 3D Gothic Cathedral (Assembles f07-f13, Shatters f22-f29)*/
    /* ====================================================================== */
    const igniteEnv = smoothstep(T_IGNITE_START, T_IGNITE_PEAK, t) * (1.0 - smoothstep(3.48, 4.15, t));

    if (t >= T_BUILD_START && lingerFade > 0.004) {
      this.cathedralGroup.visible = true;
      this.cathedralGroup.scale.setScalar(catScale);

      const buildU = saturate((t - T_BUILD_START) / (T_BUILD_END - T_BUILD_START));
      // Smooth bottom-up sweep from floor y=0 to finial cross y=5.1 m
      const buildY = buildU >= 0.999 ? 8.0 : lerp(0.02, 5.40, Easing.inOutCubic(buildU));
      const catAppear = smoothstep(T_BUILD_START, T_BUILD_START + 0.14, t);
      const shatterFade = 1.0 - smoothstep(4.30, 5.75, t);

      // Update shared cathedral material uniforms
      this.frameMat.uniforms.uBuildY.value = buildY;
      this.frameMat.uniforms.uOpacity.value = catAppear * shatterFade * gOp;
      this.frameMat.uniforms.uIgnite.value = igniteEnv;
      this.frameMat.uniforms.uIntensity.value = cfg.cathedralGlow;
      this.frameMat.uniforms.uRoseCenter.value.set(this.centre.x, roseWorldY, this.centre.z + roseWorldZ);

      this.stainedMat.uniforms.uBuildY.value = buildY;
      this.stainedMat.uniforms.uOpacity.value = catAppear * shatterFade * gOp;
      this.stainedMat.uniforms.uIgnite.value = igniteEnv;
      this.stainedMat.uniforms.uIntensity.value = cfg.stainedGlassIntensity;
      this.stainedMat.uniforms.uRoseCenter.value.set(this.centre.x, roseWorldY, this.centre.z + roseWorldZ);

      this.roseMat.uniforms.uBuildY.value = buildY;
      this.roseMat.uniforms.uOpacity.value = catAppear * (1.0 - smoothstep(4.45, 5.85, t)) * gOp;
      this.roseMat.uniforms.uIgnite.value = igniteEnv;
      this.roseMat.uniforms.uIntensity.value = cfg.roseWindowIntensity;

      this.roseTraceryMat.uniforms.uBuildY.value = buildY;
      this.roseTraceryMat.uniforms.uOpacity.value = catAppear * (1.0 - smoothstep(4.45, 5.85, t)) * gOp;
      this.roseTraceryMat.uniforms.uIgnite.value = igniteEnv;
      this.roseTraceryMat.uniforms.uIntensity.value = cfg.cathedralGlow;

      // Animate every discrete cathedral piece into the 256x2 GPU transform texture!
      // When fully assembled and not yet shattering (t in [allAssembledT, T_SHATTER)), skip work completely.
      if (t < T_SHATTER && t >= this._allAssembledT) {
        if (this._pieceState !== 'rest') {
          this._writeRestPieceTransforms();
        }
      } else {
        const shSpd = cfg.shatterSpeed;
        const pieces = this._pieces;
        for (let i = 0; i < pieces.length; i++) {
          const sp = pieces[i];

          if (t < T_SHATTER) {
            if (sp.flyStartPos && t < sp.assembleStart + sp.assembleDur) {
              if (t < sp.assembleStart) {
                this._writePieceTransform(i, 0, 0, 0, 0, 0, 0, 0, 1);
              } else {
                const u = saturate((t - sp.assembleStart) / sp.assembleDur);
                const eu = Easing.outCubic(u);
                _euler.set(
                  lerp(sp.flyStartRot.x, sp.restRot.x, eu),
                  lerp(sp.flyStartRot.y, sp.restRot.y, eu),
                  lerp(sp.flyStartRot.z, sp.restRot.z, eu)
                );
                _quat.setFromEuler(_euler);
                this._writePieceTransform(
                  i,
                  lerp(sp.flyStartPos.x, sp.restPos.x, eu),
                  lerp(sp.flyStartPos.y, sp.restPos.y, eu) + Math.sin(u * Math.PI) * 0.12,
                  lerp(sp.flyStartPos.z, sp.restPos.z, eu),
                  lerp(0.32, 1.0, eu),
                  _quat.x, _quat.y, _quat.z, _quat.w
                );
              }
            } else {
              if (sp.restRot.x !== 0 || sp.restRot.y !== 0 || sp.restRot.z !== 0) {
                _euler.set(sp.restRot.x, sp.restRot.y, sp.restRot.z);
                _quat.setFromEuler(_euler);
                this._writePieceTransform(i, sp.restPos.x, sp.restPos.y, sp.restPos.z, 1.0, _quat.x, _quat.y, _quat.z, _quat.w);
              } else {
                this._writePieceTransform(i, sp.restPos.x, sp.restPos.y, sp.restPos.z, 1.0, 0, 0, 0, 1);
              }
            }
          } else {
            const st = Math.max(0, t - T_SHATTER - sp.shatterDelay) * shSpd;
            if (st <= 0) {
              if (sp.restRot.x !== 0 || sp.restRot.y !== 0 || sp.restRot.z !== 0) {
                _euler.set(sp.restRot.x, sp.restRot.y, sp.restRot.z);
                _quat.setFromEuler(_euler);
                this._writePieceTransform(i, sp.restPos.x, sp.restPos.y, sp.restPos.z, 1.0, _quat.x, _quat.y, _quat.z, _quat.w);
              } else {
                this._writePieceTransform(i, sp.restPos.x, sp.restPos.y, sp.restPos.z, 1.0, 0, 0, 0, 1);
              }
            } else if (sp.shatterGroup === 'rose') {
              // Hero 3D Rose Window floats & tilts coherently around ROSE_CENTER through f23-f29!
              const drift = 1.0 - Math.exp(-st * 1.1);
              const sFade = 1.0 - smoothstep(1.35, 2.35, st);
              if (sFade <= 0.002) {
                this._writePieceTransform(i, 0, 0, 0, 0, 0, 0, 0, 1);
              } else if (sp.pivotPos) {
                _euler.set(
                  sp.restRot.x + sp.shatterAngVel.x * st,
                  sp.restRot.y + sp.shatterAngVel.y * st,
                  sp.restRot.z + sp.shatterAngVel.z * st
                );
                _quat.setFromEuler(_euler);
                _rel.subVectors(sp.restPos, sp.pivotPos).multiplyScalar(sFade).applyQuaternion(_quat);
                this._writePieceTransform(
                  i,
                  sp.pivotPos.x + _rel.x + (sp.fracturePush ? sp.fracturePush.x * drift : 0),
                  sp.pivotPos.y + _rel.y + sp.shatterVel.y * drift * 0.9 + (sp.fracturePush ? sp.fracturePush.y * drift : 0),
                  sp.pivotPos.z + _rel.z + sp.shatterVel.z * drift,
                  Math.max(0.001, sFade),
                  _quat.x, _quat.y, _quat.z, _quat.w
                );
              } else {
                _euler.set(
                  sp.restRot.x + sp.shatterAngVel.x * st,
                  sp.restRot.y + sp.shatterAngVel.y * st,
                  sp.restRot.z + sp.shatterAngVel.z * st
                );
                _quat.setFromEuler(_euler);
                this._writePieceTransform(
                  i,
                  sp.restPos.x,
                  sp.restPos.y + sp.shatterVel.y * drift * 0.9,
                  sp.restPos.z + sp.shatterVel.z * drift,
                  Math.max(0.001, sFade),
                  _quat.x, _quat.y, _quat.z, _quat.w
                );
              }
            } else if (sp.shatterGroup === 'outer_base' || sp.shatterGroup === 'outer_top') {
              // Outer buttress pinnacles & flying buttresses tilt outward like opening petals (f25-f29!)
              const easeOut = 1.0 - Math.exp(-st * 1.35);
              const drop = sp.shatterGroup === 'outer_top' ? -0.32 * st * st : -0.18 * st * st;
              const rollAngle = -sp.tiltDir * sp.tiltSpeed * Math.min(st, 1.45);
              const sFade = 1.0 - smoothstep(1.15, 2.15, st);
              if (sFade <= 0.002) {
                this._writePieceTransform(i, 0, 0, 0, 0, 0, 0, 0, 1);
              } else if (sp.pivotPos) {
                _euler.set(sp.restRot.x + 0.14 * st, sp.restRot.y, sp.restRot.z + rollAngle);
                _quat.setFromEuler(_euler);
                _rel.subVectors(sp.restPos, sp.pivotPos).multiplyScalar(sFade).applyQuaternion(_quat);
                const fx = sp.fracturePush ? sp.fracturePush.x * easeOut : 0;
                const fy = sp.fracturePush ? sp.fracturePush.y * easeOut : 0;
                const fz = sp.fracturePush ? sp.fracturePush.z * easeOut : 0;
                this._writePieceTransform(
                  i,
                  sp.pivotPos.x + _rel.x + sp.shatterVel.x * easeOut * 1.25 + fx,
                  Math.max(-0.2, sp.pivotPos.y + _rel.y + sp.shatterVel.y * easeOut + drop + fy),
                  sp.pivotPos.z + _rel.z + sp.shatterVel.z * easeOut + fz,
                  Math.max(0.001, sFade),
                  _quat.x, _quat.y, _quat.z, _quat.w
                );
              } else {
                _euler.set(sp.restRot.x + 0.14 * st, sp.restRot.y, sp.restRot.z + rollAngle);
                _quat.setFromEuler(_euler);
                this._writePieceTransform(
                  i,
                  sp.restPos.x + sp.shatterVel.x * easeOut * 1.25,
                  Math.max(-0.2, sp.restPos.y + sp.shatterVel.y * easeOut + drop),
                  sp.restPos.z + sp.shatterVel.z * easeOut,
                  Math.max(0.001, sFade),
                  _quat.x, _quat.y, _quat.z, _quat.w
                );
              }
            } else if (sp.shatterGroup === 'upper') {
              // Upper gable & spire tops burst outward & break apart into flying crystal shards quickly!
              const sFade = 1.0 - smoothstep(0.12, 0.56, st);
              if (sFade <= 0.005) {
                this._writePieceTransform(i, 0, 0, 0, 0, 0, 0, 0, 1);
              } else {
                const dampT = (1.0 - Math.exp(-st * 1.6)) / 1.6;
                _euler.set(
                  sp.restRot.x + sp.shatterAngVel.x * st,
                  sp.restRot.y + sp.shatterAngVel.y * st,
                  sp.restRot.z + sp.shatterAngVel.z * st
                );
                _quat.setFromEuler(_euler);
                this._writePieceTransform(
                  i,
                  sp.restPos.x + sp.shatterVel.x * dampT,
                  sp.restPos.y + sp.shatterVel.y * dampT,
                  sp.restPos.z + sp.shatterVel.z * dampT,
                  Math.max(0.001, sFade),
                  _quat.x, _quat.y, _quat.z, _quat.w
                );
              }
            } else {
              // Lower arches & piers collapse outward/forward late (f27-f29+)
              const sFade = 1.0 - smoothstep(0.85, 1.85, st);
              if (sFade <= 0.005) {
                this._writePieceTransform(i, 0, 0, 0, 0, 0, 0, 0, 1);
              } else {
                const dampT = (1.0 - Math.exp(-st * 1.4)) / 1.4;
                _euler.set(
                  sp.restRot.x + sp.shatterAngVel.x * st,
                  sp.restRot.y + sp.shatterAngVel.y * st,
                  sp.restRot.z + sp.shatterAngVel.z * st
                );
                _quat.setFromEuler(_euler);
                this._writePieceTransform(
                  i,
                  sp.restPos.x + sp.shatterVel.x * dampT,
                  Math.max(-0.1, sp.restPos.y + sp.shatterVel.y * dampT - 0.35 * st * st),
                  sp.restPos.z + sp.shatterVel.z * dampT,
                  Math.max(0.001, sFade),
                  _quat.x, _quat.y, _quat.z, _quat.w
                );
              }
            }
          }
        }
        this._pieceXformTex.needsUpdate = true;
        this._pieceState = 'dynamic';
      }
    } else {
      this.cathedralGroup.visible = false;
    }

    /* ====================================================================== */
    /* 6. Instanced Glass Shards (Orbit f04-f12 -> Spire -> Shatter f22-f29+) */
    /* ====================================================================== */
    const shardsActive = t >= 0.48 && lingerFade > 0.004;
    this.shardMesh.visible = shardsActive;

    if (shardsActive) {
      this.shardMat.uniforms.uOpacity.value = gOp;
      this.shardMat.uniforms.uIntensity.value = 1.18 * cfg.shardIntensity;
      this.shardMat.uniforms.uIgnite.value = igniteEnv;

      const orbitIn = smoothstep(0.48, 0.72, t);
      const shSpd = cfg.shatterSpeed;

      for (let i = 0; i < TOTAL_SHARD_COUNT; i++) {
        const sp = this._shardSpecs[i];
        const pIdx = i * 4;

        if (sp.isExtraShatter) {
          // Hero shatter glass fragments erupt radially from upper cathedral at f22..f29+!
          if (t < T_SHATTER + sp.shatterDelay) {
            this.shardMesh.setMatrixAt(i, _zeroMatrix);
            this._shardParamsArr[pIdx + 2] = 0.0;
            continue;
          }
          const st = (t - T_SHATTER - sp.shatterDelay) * shSpd;
          const fadeIn = smoothstep(0.0, 0.08, st);
          const fadeOut = 1.0 - smoothstep(1.35, 2.55, st);
          const alpha = fadeIn * fadeOut * lingerFade;
          if (alpha <= 0.004) {
            this.shardMesh.setMatrixAt(i, _zeroMatrix);
            this._shardParamsArr[pIdx + 2] = 0.0;
            continue;
          }

          // Slow-motion damped expansion + subtle gravity arc
          const dampT = (1.0 - Math.exp(-st * 0.78)) / 0.78;
          _pos.set(
            sp.slotPos.x * catScale + sp.shatterVel.x * dampT,
            Math.max(0.06, sp.slotPos.y * catScale + sp.shatterVel.y * dampT - 0.18 * st * st),
            sp.slotPos.z * catScale + sp.shatterVel.z * dampT
          );
          _euler.set(
            sp.seed * 6.28 + sp.shatterAngVel.x * st,
            sp.seed * 11.4 + sp.shatterAngVel.y * st,
            sp.seed * 4.7 + sp.shatterAngVel.z * st
          );
          _quat.setFromEuler(_euler);
          const sc = sp.shatterScale * lerp(0.55, 1.0, fadeIn) * (0.72 + 0.28 * fadeOut);
          _scale.set(sc * 0.85, sc * 1.15, sc);
          _mat4.compose(_pos, _quat, _scale);
          this.shardMesh.setMatrixAt(i, _mat4);

          this._shardParamsArr[pIdx + 1] = 0.85 * (1.0 - smoothstep(0.0, 0.45, st));
          this._shardParamsArr[pIdx + 2] = alpha;
          continue;
        }

        // Group A: Orbiting -> Spiraling inward -> Locking into spire -> Shattering out!
        if (t < sp.arriveStart) {
          // Pure flat orbiting vortex ring around the rune circle (f04-f09)
          const ang = sp.orbitAngle + t * sp.orbitSpeed;
          const lift = smoothstep(0.85, sp.arriveStart, t);
          const r = sp.orbitRadius * lerp(1.06, 0.88, lift);
          const y = sp.orbitY + lift * 0.45 + Math.sin(t * 2.8 + sp.seed * 12.0) * 0.08;

          _pos.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
          // Flat / slightly banked orientation along the swirling ring tangent (matches f06!)
          _euler.set(
            lerp(Math.PI * 0.44, 0.45, lift) + sp.orbitTilt * 0.5,
            -ang + Math.PI * 0.5,
            sp.orbitTilt + Math.sin(t * 2.2 + sp.seed * 9.0) * 0.16
          );
          _quat.setFromEuler(_euler);
          const scPop = lerp(0.01, 1.0, Easing.outCubic(orbitIn));
          _scale.set(sp.orbitScaleX * scPop, sp.orbitScaleY * scPop, 0.85 * scPop);
          _mat4.compose(_pos, _quat, _scale);
          this.shardMesh.setMatrixAt(i, _mat4);

          this._shardParamsArr[pIdx + 1] = 0.95; // crisp luminous glow on dark floor
          this._shardParamsArr[pIdx + 2] = orbitIn;
        } else if (t < sp.arriveStart + sp.arriveDur) {
          // Spiraling inward & upward into the cathedral target slot (f08-f13!)
          const u = saturate((t - sp.arriveStart) / sp.arriveDur);
          const eu = Easing.inOutCubic(u);
          const ang = sp.orbitAngle + t * sp.orbitSpeed + eu * 1.45 * Math.sign(sp.orbitSpeed);
          const startR = sp.orbitRadius * 0.88;
          const ox = Math.cos(ang) * startR;
          const oz = Math.sin(ang) * startR;
          const oy = sp.orbitY + 0.45;

          const tx = sp.slotPos.x * catScale;
          const ty = sp.slotPos.y * catScale;
          const tz = sp.slotPos.z * catScale;

          _pos.set(
            lerp(ox, tx, eu),
            lerp(oy, ty, eu) + Math.sin(u * Math.PI) * 0.42,
            lerp(oz, tz, eu)
          );
          // Dynamic swirling inward bank tilt (not rigid picket-fence sticks!)
          _euler.set(
            lerp(0.55, 0.12, eu) + Math.sin(u * Math.PI) * 0.35,
            lerp(-ang + Math.PI * 0.5, sp.slotYaw, eu),
            lerp(sp.orbitTilt + 0.48 * Math.sign(sp.orbitSpeed), 0.0, eu)
          );
          _quat.setFromEuler(_euler);
          const sx = lerp(sp.orbitScaleX, 0.24, eu);
          const sy = lerp(sp.orbitScaleY, 0.34, eu);
          _scale.set(sx, sy, 0.65);
          _mat4.compose(_pos, _quat, _scale);
          this.shardMesh.setMatrixAt(i, _mat4);

          this._shardParamsArr[pIdx + 1] = lerp(1.05, 0.20, eu);
          this._shardParamsArr[pIdx + 2] = lerp(1.0, 0.0, smoothstep(0.75, 1.0, u));
        } else if (t < T_SHATTER + sp.shatterDelay) {
          // Seated seamlessly inside cathedral (hidden while solid stained-glass walls hold)
          this.shardMesh.setMatrixAt(i, _zeroMatrix);
          this._shardParamsArr[pIdx + 2] = 0.0;
        } else {
          // Slow-motion shatter flight outward & upward!
          const st = (t - T_SHATTER - sp.shatterDelay) * shSpd;
          const fadeIn = smoothstep(0.0, 0.08, st);
          const fadeOut = 1.0 - smoothstep(1.25, 2.35, st);
          const alpha = fadeIn * fadeOut * lingerFade;
          if (alpha <= 0.004) {
            this.shardMesh.setMatrixAt(i, _zeroMatrix);
            this._shardParamsArr[pIdx + 2] = 0.0;
            continue;
          }

          const dampT = (1.0 - Math.exp(-st * 0.85)) / 0.85;
          _pos.set(
            sp.slotPos.x * catScale + sp.shatterVel.x * dampT,
            Math.max(0.06, sp.slotPos.y * catScale + sp.shatterVel.y * dampT - 0.22 * st * st),
            sp.slotPos.z * catScale + sp.shatterVel.z * dampT
          );
          _euler.set(
            sp.seed * 6.28 + sp.shatterAngVel.x * st,
            sp.slotYaw + sp.shatterAngVel.y * st,
            sp.shatterAngVel.z * st
          );
          _quat.setFromEuler(_euler);
          const sc = sp.shatterScale * (0.75 + 0.25 * fadeOut);
          _scale.set(sc, sc * 1.32, sc * 0.85);
          _mat4.compose(_pos, _quat, _scale);
          this.shardMesh.setMatrixAt(i, _mat4);

          this._shardParamsArr[pIdx + 1] = 0.65 * (1.0 - smoothstep(0.0, 0.5, st));
          this._shardParamsArr[pIdx + 2] = alpha;
        }
      }
      this.shardMesh.instanceMatrix.needsUpdate = true;
      this._shardParamsAttr.needsUpdate = true;
    }

    /* ====================================================================== */
    /* 6b. Shatter Glass Shards Sticking Into & Bouncing Off Each Dummy       */
    /* ====================================================================== */
    const dummyShardsActive =
      t >= T_SHATTER && lingerFade > 0.004 && this._dummyShards.length === TOTAL_DUMMY_SHARD_COUNT;
    this.dummyShardMesh.visible = dummyShardsActive;

    if (dummyShardsActive) {
      const dummies = this.ctx.dummies;
      dummies?.update?.(t);

      this.dummyShardMat.uniforms.uOpacity.value = gOp;
      this.dummyShardMat.uniforms.uIntensity.value = 1.24 * cfg.shardIntensity;
      this.dummyShardMat.uniforms.uIgnite.value = igniteEnv;

      // Cache per-dummy rig world matrices once per frame (zero heap allocations)
      const rigByName = {};
      if (dummies?.names) {
        for (const dName of dummies.names) {
          const dRoot = dummies.get(dName);
          if (dRoot) {
            dRoot.updateMatrixWorld(true);
            rigByName[dName] = dRoot.getObjectByName(`DummyRig_${dName}`) ?? dRoot;
          }
        }
      }

      for (let i = 0; i < TOTAL_DUMMY_SHARD_COUNT; i++) {
        const sp = this._dummyShards[i];
        const pIdx = i * 4;

        if (t < sp.launchT) {
          this.dummyShardMesh.setMatrixAt(i, _zeroMatrix);
          this._dummyShardParamsArr[pIdx + 2] = 0.0;
          continue;
        }

        const rig = rigByName[sp.dummyName];

        if (sp.isStick) {
          // Embedded shard target world pos (in PrismRoot local space)
          if (rig) {
            _mat4B.copy(rig.matrixWorld);
            _mat4B.elements[12] -= this.centre.x;
            _mat4B.elements[13] -= this.centre.y;
            _mat4B.elements[14] -= this.centre.z;
          } else {
            _mat4B.identity();
          }

          const invScale = 1.0 / 1.65;
          _pos.set(sp.lx, sp.ly, sp.lz);
          _euler.set(sp.rotX, sp.rotY, sp.rotZ);
          _quat.setFromEuler(_euler);
          const fadeOut = lingerFade;
          const scPop = smoothstep(sp.launchT, sp.launchT + 0.08, t) * (0.72 + 0.28 * fadeOut);
          _scale.set(sp.scaleX * invScale * scPop, sp.scaleY * invScale * scPop, sp.scaleZ * invScale * scPop);
          _mat4.compose(_pos, _quat, _scale);
          _mat4.premultiply(_mat4B);

          if (t < sp.hitT) {
            // Flying from shattering spire straight into the dummy impact point!
            const u = saturate((t - sp.launchT) / Math.max(0.08, sp.hitT - sp.launchT));
            const eu = Easing.inOutQuad(u);
            const tx = _mat4.elements[12];
            const ty = _mat4.elements[13];
            const tz = _mat4.elements[14];

            _pos.set(
              lerp(sp.sx, tx, eu),
              lerp(sp.sy, ty, eu) + Math.sin(u * Math.PI) * 0.28,
              lerp(sp.sz, tz, eu)
            );
            const flightT = t - sp.launchT;
            _euler.set(
              sp.rotX + sp.spinX * (1.0 - eu) * flightT,
              sp.rotY + sp.spinY * (1.0 - eu) * flightT,
              sp.rotZ + sp.spinZ * (1.0 - eu) * flightT
            );
            _quat.setFromEuler(_euler);
            _scale.set(sp.scaleX * scPop, sp.scaleY * scPop, sp.scaleZ * scPop);
            _mat4.compose(_pos, _quat, _scale);
            this.dummyShardMesh.setMatrixAt(i, _mat4);
            this._dummyShardParamsArr[pIdx + 1] = 0.85;
            this._dummyShardParamsArr[pIdx + 2] = smoothstep(0.0, 0.14, u);
          } else {
            // Lodged/sticking into the dummy's body, rocking with its damped spring!
            const impactAge = t - sp.hitT;
            const glint = Math.exp(-impactAge * 3.8) * 1.15 + 0.45 * lingerFade;
            this.dummyShardMesh.setMatrixAt(i, _mat4);
            this._dummyShardParamsArr[pIdx + 1] = glint;
            this._dummyShardParamsArr[pIdx + 2] = lingerFade;
          }
        } else {
          // Bouncing / ricocheting shard
          if (t < sp.hitT) {
            const u = saturate((t - sp.launchT) / Math.max(0.08, sp.hitT - sp.launchT));
            const eu = Easing.inQuad(u);
            const flightT = t - sp.launchT;
            _pos.set(
              lerp(sp.sx, sp.hx, eu),
              lerp(sp.sy, sp.hy, eu) + Math.sin(u * Math.PI) * 0.22,
              lerp(sp.sz, sp.hz, eu)
            );
            _euler.set(
              sp.seed * 6.28 + sp.spinX * flightT,
              sp.seed * 9.4 + sp.spinY * flightT,
              sp.spinZ * flightT
            );
            _quat.setFromEuler(_euler);
            const sc = smoothstep(0.0, 0.12, u);
            _scale.set(sp.scaleX * sc, sp.scaleY * sc, sp.scaleZ * sc);
            _mat4.compose(_pos, _quat, _scale);
            this.dummyShardMesh.setMatrixAt(i, _mat4);
            this._dummyShardParamsArr[pIdx + 1] = 0.72;
            this._dummyShardParamsArr[pIdx + 2] = sc * 0.92;
          } else {
            const age = t - sp.hitT;
            if (age > sp.life) {
              this.dummyShardMesh.setMatrixAt(i, _zeroMatrix);
              this._dummyShardParamsArr[pIdx + 2] = 0.0;
              continue;
            }
            const k = sp.drag;
            const travel = (1.0 - Math.exp(-k * age)) / k;
            const bx = sp.hx + sp.bvx * travel;
            const bz = sp.hz + sp.bvz * travel;
            let by = sp.hy + sp.bvy * travel - 0.5 * sp.gravity * age * age;
            let spinTime = age;
            if (by < 0.07) {
              // Deterministic single floor bounce
              const disc = Math.max(0, sp.bvy * sp.bvy + 2.0 * sp.gravity * Math.max(0, sp.hy - 0.07));
              const tFloor = (sp.bvy + Math.sqrt(disc)) / sp.gravity;
              const postFloor = Math.max(0, age - tFloor);
              const rebVy = Math.abs(sp.bvy - sp.gravity * tFloor) * 0.36;
              by = Math.max(0.07, 0.07 + rebVy * postFloor - 0.5 * sp.gravity * postFloor * postFloor);
              spinTime = tFloor + postFloor * 0.45;
            }
            const alpha = (1.0 - smoothstep(sp.life * 0.65, sp.life, age)) * lingerFade;
            if (alpha <= 0.004) {
              this.dummyShardMesh.setMatrixAt(i, _zeroMatrix);
              this._dummyShardParamsArr[pIdx + 2] = 0.0;
              continue;
            }
            _pos.set(bx, by, bz);
            _euler.set(
              sp.seed * 6.28 + sp.spinX * spinTime,
              sp.seed * 9.4 + sp.spinY * spinTime,
              sp.spinZ * spinTime
            );
            _quat.setFromEuler(_euler);
            const sc = 0.75 + 0.25 * alpha;
            _scale.set(sp.scaleX * sc, sp.scaleY * sc, sp.scaleZ * sc);
            _mat4.compose(_pos, _quat, _scale);
            this.dummyShardMesh.setMatrixAt(i, _mat4);
            this._dummyShardParamsArr[pIdx + 1] = Math.exp(-age * 4.0) * 1.1 + 0.35;
            this._dummyShardParamsArr[pIdx + 2] = alpha;
          }
        }
      }
      this.dummyShardMesh.instanceMatrix.needsUpdate = true;
      this._dummyShardParamsAttr.needsUpdate = true;
    }

    /* ====================================================================== */
    /* 7. Volumetric Prismatic God Rays + Rose Window Ignition Starburst      */
    /* ====================================================================== */
    const rayIn = smoothstep(T_IGNITE_START + 0.04, T_IGNITE_PEAK - 0.22, t);
    const rayOut = 1.0 - smoothstep(4.38, 5.65, t);
    const rayShatterDamp = lerp(1.0, 0.56, smoothstep(3.52, 4.35, t));
    const rayAlpha = rayIn * rayOut;
    if (rayAlpha > 0.004) {
      this.godRaysMesh.visible = true;
      const zOff = t < T_SHATTER ? roseWorldZ - 0.05 : roseWorldZ - 0.14;
      this.godRaysMesh.position.set(0, roseWorldY, zOff);
      const reach = lerp(0.58, 0.96, Easing.outCubic(rayIn)) * lerp(1.0, 0.84, smoothstep(3.55, 4.35, t));
      this.godRaysMat.uniforms.uOpacity.value = rayAlpha * rayShatterDamp * (0.82 + 0.18 * igniteEnv) * gOp;
      this.godRaysMat.uniforms.uReach.value = reach;
      this.godRaysMat.uniforms.uIntensity.value = cfg.godRayIntensity;
    } else {
      this.godRaysMesh.visible = false;
    }

    // Contained blazing white starburst flare on the Rose Window (f18-f24) — crisp star at f19, burst at f23!
    const flareIn = smoothstep(T_IGNITE_START + 0.04, T_IGNITE_PEAK - 0.24, t);
    const flareOut = 1.0 - smoothstep(3.48, 3.74, t);
    const flareAlpha = flareIn * flareOut;
    if (flareAlpha > 0.004) {
      this.roseFlareMesh.visible = true;
      const burst = smoothstep(3.02, 3.36, t) * (1.0 - smoothstep(3.50, 3.72, t));
      const fScale = lerp(0.72, 1.02, flareIn) + burst * 0.40;
      this.roseFlareMesh.position.set(0, roseWorldY, roseWorldZ + 0.18);
      this.roseFlareMesh.scale.setScalar(fScale);
      if (this.ctx.camera) {
        this.roseFlareMesh.quaternion.copy(this.ctx.camera.quaternion);
      }
      this.roseFlareMat.uniforms.uOpacity.value = flareAlpha * gOp;
      this.roseFlareMat.uniforms.uBurst.value = burst;
      this.roseFlareMat.uniforms.uIntensity.value = cfg.flareIntensity;
    } else {
      this.roseFlareMesh.visible = false;
    }

    /* ====================================================================== */
    /* 8. Rainbow Sparkle & Bokeh Dust Cloud (f22-f29+)                       */
    /* ====================================================================== */
    if (t >= T_SHATTER - 0.04 && lingerFade > 0.004) {
      this.dustMesh.visible = true;
      this.dustMat.uniforms.uElapsed.value = Math.max(0, t - (T_SHATTER - 0.04));
      this.dustMat.uniforms.uSpeed.value = cfg.shatterSpeed * settings.global.particleSpeed;
      this.dustMat.uniforms.uGlobalSize.value = settings.global.particleSize;
      this.dustMat.uniforms.uOpacity.value = lingerFade * gOp;
      this.dustMat.uniforms.uIntensity.value = cfg.dustIntensity;
    } else {
      this.dustMesh.visible = false;
    }

    /* ====================================================================== */
    /* 9. Dynamic Arena Lights & Centre Dummy Rim Lighting                    */
    /* Placed above dummy head (never right in front of chest -> no specular dot!) */
    /* ====================================================================== */
    if (this.light) {
      const lScale = cfg.lightIntensity;
      const lowEnv = smoothstep(0.45, 0.85, t) * lingerFade;
      applyTintColor(_lightCol1, _baseLightCol1, _tCyan).lerp(_goldRuneCol, goldMix);
      _lightPos1.set(this.centre.x, 2.55, this.centre.z + 0.20);
      this.ctx.lights.set(this.light, _lightPos1, _lightCol1, (3.2 + 2.4 * igniteEnv) * lowEnv * lScale, 7.0, dt);
    }

    if (this.upperLight) {
      const lScale = cfg.lightIntensity;
      const beamEnv = smoothstep(T_BEAM_START, T_BEAM_FULL, t) * (1.0 - smoothstep(1.4, T_BEAM_OUT, t));
      const upEnv = Math.max(beamEnv * 0.40, igniteEnv * 0.88 + rayAlpha * 0.30) * lingerFade;
      applyTintColor(_lightCol2, _baseLightCol2, _tBeam).lerp(_lightColWarm, igniteEnv);
      _lightPos2.set(this.centre.x, roseWorldY + 0.35, this.centre.z + 0.85);
      this.ctx.lights.set(this.upperLight, _lightPos2, _lightCol2, 4.6 * upEnv * lScale, 8.0, dt);
    }

    // Ring dummies: floor caustic rainbow tint/rim + iridescent cyan-violet cracks fading with dust
    if (this.ctx.dummies?.setRim && this.ctx.dummies?.setTint && this.ctx.dummies?.setStatus) {
      const dummies = this.ctx.dummies;
      const coolRim = smoothstep(0.35, 0.75, t) * (1.0 - goldMix);
      const warmLit = igniteEnv * 0.85 + rayAlpha * 0.22;
      const hueOffsets = { back: 0.56, left: 0.78, right: 0.36 };

      for (const name of dummies.names) {
        const hOff = hueOffsets[name] ?? 0.56;
        const peakHitT = this._peakHitTimes[name] ?? 3.00;
        const shatterHitT = this._shatterHitTimes[name] ?? 3.80;

        // 1. Floor caustics paint a faint slowly shifting rainbow tint & iridescent rim on each dummy
        if (causticAlpha > 0.01) {
          const hue = (hOff + t * 0.14) % 1.0;
          _dummyTintCol.setHSL(hue, 0.78, 0.64);
          _dummyRimCol.setHSL((hue + 0.08) % 1.0, 0.86, 0.68);
          if (warmLit > 0.02) {
            _dummyTintCol.lerp(_lightColWarm, warmLit * 0.38);
            _dummyRimCol.lerp(_lightColWarm, warmLit * 0.45);
          }
          const tintAmt = clamp(causticAlpha * 0.22 + warmLit * 0.08, 0.0, 0.26);
          const rimInt = 2.15 + causticAlpha * 0.30 + warmLit * 0.26;
          dummies.setTint(name, _dummyTintCol, tintAmt);
          dummies.setRim(name, _dummyRimCol, rimInt);
        } else if (coolRim > 0.02) {
          _dummyRimCol.set('#7ef0ff');
          dummies.setTint(name, null, 0);
          dummies.setRim(name, _dummyRimCol, 2.15 + coolRim * 0.55);
        } else {
          dummies.setTint(name, null, 0);
          dummies.setRim(name, _defaultRimCol, 2.15);
        }

        // 2. Rose Window PEAK -> iridescent cyan-violet 'crack' status; glow fades with lingering dust
        const crackIn = smoothstep(peakHitT - 0.02, peakHitT + 0.08, t);
        const shatterBoost = smoothstep(shatterHitT - 0.02, shatterHitT + 0.06, t);
        const crackAmt = clamp(crackIn * (0.80 + 0.20 * shatterBoost), 0.0, 1.0) * smoothstep(0.0, 0.30, lingerFade);
        const iridMix = 0.5 + 0.5 * Math.sin(t * 2.4 + hOff * Math.PI * 2.0);
        _dummyCrackCol.copy(_cyanCrackCol).lerp(_violetCrackCol, iridMix);
        const peakPulse = Math.exp(-Math.max(0, t - peakHitT) * 2.6) * 0.35;
        const shatterPulse = Math.exp(-Math.max(0, t - shatterHitT) * 3.2) * 0.38 * shatterBoost;
        const crackGlow = (0.95 + peakPulse + shatterPulse) * lingerFade;

        dummies.setStatus(name, 'crack', crackAmt, {
          color: _dummyCrackCol,
          glow: crackGlow,
          scale: 5.6
        });
      }
    }
  }

  dispose() {
    this.beamGeo.dispose();
    this.beamCoreMat.dispose();
    this.beamHaloMat.dispose();
    this.prismGeo.dispose();
    this.prismMat.dispose();
    this.fanGeo.dispose();
    this.fanMat.dispose();
    this.floorPoolGeo.dispose();
    this.floorPoolMat.dispose();
    this.causticsGeo.dispose();
    this.causticsMat.dispose();

    // Note: merged cathedral geometries are shared across the pool cache; dispose per-instance resources only.
    this._pieceXformTex.dispose();
    this.frameMat.dispose();
    this.roseTraceryMat.dispose();
    this.stainedMat.dispose();
    this.roseMat.dispose();

    this.shardGeo.dispose();
    this.shardMat.dispose();
    this.shardMesh.dispose();
    this.dummyShardGeo.dispose();
    this.dummyShardMat.dispose();
    this.dummyShardMesh.dispose();
    this.godRaysGeo.dispose();
    this.godRaysMat.dispose();
    this.roseFlareGeo.dispose();
    this.roseFlareMat.dispose();
    this._dust.geo.dispose();
    this.dustMat.dispose();

    super.dispose();
  }
}
