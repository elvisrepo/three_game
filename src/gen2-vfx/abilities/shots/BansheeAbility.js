import {
  Color,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { settings, DEFAULT_SETTINGS } from '../../config/settings.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { getColor, retintParams, retintColor } from '../../utils/color.js';
import { createRng } from '../../utils/rng.js';
import { RibbonGeometry, RibbonMode } from '../../effects/RibbonGeometry.js';
import { getModel } from '../../loaders/ModelCache.js';
import {
  buildAnalyticCloudGeometry,
  buildSoulFireGeometry,
  buildSpiritGeometry,
  buildWraithGeometry,
  prepareWraithGeometryFromGLTF
} from '../../materials/shots/banshee/BansheeGeometry.js';
import {
  createFloorDistortionMaterial,
  createFloorGlowAndEmbersMaterial,
  createFloorShockwaveMaterial,
  createMoteCloudMaterial,
  createSoulColumnMaterial,
  createSoulFireMaterial,
  createSpiritMaterial,
  createSpiritTendrilMaterial,
  createVioletRibbonMaterial,
  createWraithMaterial
} from '../../materials/shots/banshee/BansheeMaterials.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)               */
/* -------------------------------------------------------------------------- */
const T_RUNE_START = 0.04;
const T_FIRE_START = 0.10;
const T_WRAITH_RISE = 0.68;
const T_DIVE_START = 1.68;
const T_SHOCK_START = 2.02;
const T_SHOCK_END = 3.62;
const T_COLUMN_START = 2.48;
const T_SPIRIT_START = 2.58;
const T_DISPERSE_START = 3.92;
const T_EMBER_START = 4.00;
const TOTAL_DURATION = 6.50;

const WRAITH_MAX = 6;
const RIBBONS_PER_WRAITH = 2;
const RIBBON_SEGMENTS = 32;
const RING_FLAME_COUNT = 16;
const CORE_FLAME_COUNT = 9;
const SOUL_MOTE_COUNT = 165;
const EMBER_SPARK_COUNT = 110;
const VIOLET_SMOKE_COUNT = 48;

const DUMMY_RING_RADIUS = 4.95;
const DUMMY_NAMES = ['back', 'left', 'right'];
const T_PULL_START = 2.62;
const PULL_DURATION = 1.52;
const T_DRAIN_RECOVER_START = 3.95;
const T_DRAIN_RECOVER_END = 5.48;
const DUMMY_STREAM_SEGMENTS = 22;
const DUMMY_SPIRIT_MOTE_COUNT = 78;

const _pos = new Vector3();
const _prevPos = new Vector3();
const _nextPos = new Vector3();
const _vel = new Vector3();
const _vHat = new Vector3();
const _inHat = new Vector3();
const _yAxis = new Vector3();
const _xAxis = new Vector3();
const _zAxis = new Vector3();
const _fwdDesired = new Vector3();
const _flightY = new Vector3();
const _flightFwd = new Vector3();
const _cradleY = new Vector3();
const _cradleFwd = new Vector3();
const _flankY = new Vector3();
const _flankFwd = new Vector3();
const _trailVec = new Vector3();
const _curveVec = new Vector3();
const _flankTrail = new Vector3();
const _basisMat = new Matrix4();
const _worldUp = new Vector3(0, 1, 0);
const _camLocal = new Vector3();
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightCol1 = new Color();
const _lightCol2 = new Color();
const _runeTeal = new Color('#00e6c4');
const _runeBlue = new Color('#0e7eff');
const _runeDim = new Color('#141c22');
const _dummyTeal = new Color('#19e6c8');
const _dummyBaseCyan = new Color('#3fd8ff');
const _dummyBaseRim = new Color('#3fd8ff');
const _dummyRimCol = new Color('#3fd8ff');
const _dummyDrainCol = new Color('#7ea4aa');
const _wraithHitFlashCol = new Color('#26f0d8');
const _sonicHitFlashCol = new Color('#b8fff4');
const _fireSatTeal = new Color();
const _fireSatDeep = new Color();
const _fireSatBlue = new Color();
const _floorSatTeal = new Color();
const _floorSatBlue = new Color();
const _wraithSatRim = new Color();

const _kFireCore = new Vector3(0, 1, 1);
const _kFireTeal = new Vector3(0, 1, 1);
const _kFireDeep = new Vector3(0, 1, 1);
const _kEmberBlue = new Vector3(0, 1, 1);
const _kWraithCloth = new Vector3(0, 1, 1);
const _kWraithRim = new Vector3(0, 1, 1);
const _kRibbonViolet = new Vector3(0, 1, 1);
const _kRibbonDark = new Vector3(0, 1, 1);
const _kSpiritCore = new Vector3(0, 1, 1);
const _kSpiritRim = new Vector3(0, 1, 1);

const _defFireTealRaw = new Color(DEFAULT_SETTINGS.banshee.colorFireTeal);
const _defFireDeepRaw = new Color(DEFAULT_SETTINGS.banshee.colorFireDeep);
const _defEmberBlueRaw = new Color(DEFAULT_SETTINGS.banshee.colorEmberBlue);
const _defWraithRimRaw = new Color(DEFAULT_SETTINGS.banshee.colorWraithRim);
const _defFireSatTeal = new Color().setRGB(0, _defFireTealRaw.g * 1.02, _defFireTealRaw.b * 1.12);
const _defFireSatDeep = new Color().setRGB(0, _defFireDeepRaw.g * 1.15, _defFireDeepRaw.b * 1.35);
const _defFireSatBlue = new Color().setRGB(0, _defEmberBlueRaw.g * 0.92, _defEmberBlueRaw.b * 1.15);
const _defFloorSatTeal = new Color().setRGB(_defFireTealRaw.r * 0.18, _defFireTealRaw.g, _defFireTealRaw.b);
const _defFloorSatBlue = new Color().setRGB(_defEmberBlueRaw.r * 0.24, _defEmberBlueRaw.g, _defEmberBlueRaw.b);
const _defWraithSatRim = new Color().setRGB(0, _defWraithRimRaw.g, _defWraithRimRaw.b);
const _defRuneTeal = new Color('#00e6c4');
const _defRuneDim = new Color('#141c22');
const _defDummyTeal = new Color('#19e6c8');
const _defDummyDrain = new Color('#7ea4aa');
const _defWraithHitFlash = new Color('#26f0d8');
const _defSonicHitFlash = new Color('#b8fff4');
const _defDummySpiritCore = new Color('#dcfbff');
const _defDummySpiritRim = new Color('#3cecd8');
const _dummyPos = new Vector3();
const _arcP0 = new Vector3();
const _arcP1 = new Vector3();
const _arcP2 = new Vector3();
const _arcPos = new Vector3();
const _arcTan = new Vector3();
const _sweepDir = new Vector3();

/**
 * 6 wraith choreography presets built with seeded organic variation (`createRng`):
 *   - Varied heights 0.5–3.5 m (low flame-skimmers to towering soaring hoods above side dummies)
 *   - Fast spiralling orbit tightening from r ~3.3 m -> ~1.9 m (f16) -> ~1.25 m (f19)
 *   - 0 & 1: Primary hero flankers framing left & right of the soul column at mid-height (f23-f26)
 *   - 2: Third subtler rear flanker visible in f23-f25 then dissolving
 *   - 3, 4, 5: Vortex weavers that dive tight into the f19 cradle and dissolve by f23
 */
function buildWraithSpecs() {
  const rand = createRng('banshee-wraith-vortex-v2');
  const base = [
    // 0: Hero right -> emerges low f06, soars high right f10, dives front-right f13, right flank f23-f26
    { baseAngle: -1.65, orbitDir: 1, riseDelay: 0.00, cruiseY: 3.12, diveY: 2.38, cradleY: 1.76, flankY: 2.24, scale: 1.12, flankAngle: 0.12, flankR: 2.58, flankSide: 1, role: 'hero' },
    // 1: Hero left -> emerges front-left f06, soars HIGH upper-left above left dummy f10, arches rear-left f13, left flank f23-f26
    { baseAngle: 1.85, orbitDir: 1, riseDelay: 0.04, cruiseY: 3.48, diveY: 2.52, cradleY: 1.86, flankY: 2.28, scale: 1.14, flankAngle: Math.PI - 0.12, flankR: 2.60, flankSide: -1, role: 'hero' },
    // 2: 3rd mid-rear flanker -> weaves behind centre dummy f10, right wing dive f13-f16, rear-right flank f23-f25
    { baseAngle: -2.75, orbitDir: 1, riseDelay: 0.10, cruiseY: 2.25, diveY: 2.12, cradleY: 1.66, flankY: 2.10, scale: 1.02, flankAngle: -1.24, flankR: 2.38, flankSide: 1, role: 'third' },
    // 3: Low front-left flame-skimmer -> dips to ~0.55-1.0 m skimming the front flames f08-f12!
    { baseAngle: 0.92, orbitDir: 1, riseDelay: 0.02, cruiseY: 0.96, diveY: 1.62, cradleY: 1.56, flankY: 1.94, scale: 0.98, flankAngle: 2.35, flankR: 2.68, flankSide: -1, role: 'vortex' },
    // 4: Mid-low fast sweeper -> sweeps front-right f10, dips under dummy f13, left wing swoop f16
    { baseAngle: -0.35, orbitDir: 1, riseDelay: 0.16, cruiseY: 1.58, diveY: 1.86, cradleY: 1.90, flankY: 2.02, scale: 0.98, flankAngle: -0.58, flankR: 2.62, flankSide: 1, role: 'vortex' },
    // 5: High rear-arc soarer -> towers over back of vortex f10-f13, right wing swoop f16
    { baseAngle: 3.35, orbitDir: 1, riseDelay: 0.22, cruiseY: 2.98, diveY: 2.42, cradleY: 1.64, flankY: 2.12, scale: 1.04, flankAngle: -2.28, flankR: 2.52, flankSide: -1, role: 'vortex' }
  ];

  return base.map((s) => ({
    ...s,
    baseAngle: s.baseAngle + (rand.random() - 0.5) * 0.06,
    bobPhase: rand.random() * Math.PI * 2,
    bobFreq: 2.3 + rand.random() * 0.9,
    spinRateMul: 0.97 + rand.random() * 0.06,
    ribbonPhase: rand.random() * Math.PI * 2
  }));
}

const WRAITH_SPECS = buildWraithSpecs();

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function lerpAngle(a, b, t) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * clamp01(t);
}

/**
 * 10 — Banshee Requiem.
 */
export class BansheeAbility extends ShotAbility {
  constructor(context) {
    super('banshee', context, TOTAL_DURATION);
  }

  createShaders() {
    this.root = new Group();
    this.root.name = 'BansheeRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- 1. Floor Reflection Pool + Cold Blue Grave Embers Ring ---- */
    this.floorGlowGeo = new PlaneGeometry(14.0, 14.0).rotateX(-Math.PI / 2);
    this.floorGlowMat = createFloorGlowAndEmbersMaterial();
    this.floorGlowMesh = new Mesh(this.floorGlowGeo, this.floorGlowMat);
    this.floorGlowMesh.position.y = 0.024;
    this.floorGlowMesh.layers.set(LAYER.VFX);
    this.floorGlowMesh.renderOrder = 6;
    this.floorGlowMesh.frustumCulled = false;
    this.root.add(this.floorGlowMesh);

    /* ---- 2. Sonic Floor Shockwave Ring + Distortion Proxy ---- */
    this.shockGeo = new PlaneGeometry(26.0, 26.0).rotateX(-Math.PI / 2);
    this.shockMat = createFloorShockwaveMaterial();
    this.shockMesh = new Mesh(this.shockGeo, this.shockMat);
    this.shockMesh.position.y = 0.036;
    this.shockMesh.layers.set(LAYER.VFX);
    this.shockMesh.renderOrder = 8;
    this.shockMesh.frustumCulled = false;
    this.root.add(this.shockMesh);

    this.shockDistortMat = createFloorDistortionMaterial();
    this.shockDistortMesh = new Mesh(this.shockGeo, this.shockDistortMat);
    this.shockDistortMesh.position.y = 0.04;
    this.shockDistortMesh.layers.set(LAYER.DISTORTION);
    this.shockDistortMesh.frustumCulled = false;
    this.root.add(this.shockDistortMesh);

    /* ---- 3. Soul-Fire Ring + Central Convergence Cauldron ---- */
    this.ringFireGeo = buildSoulFireGeometry(RING_FLAME_COUNT);
    this.ringFireMat = createSoulFireMaterial();
    this.ringFireMesh = new Mesh(this.ringFireGeo, this.ringFireMat);
    this.ringFireMesh.layers.set(LAYER.VFX);
    this.ringFireMesh.renderOrder = 11;
    this.ringFireMesh.frustumCulled = false;
    this.root.add(this.ringFireMesh);

    this.coreFireGeo = buildSoulFireGeometry(CORE_FLAME_COUNT);
    this.coreFireMat = createSoulFireMaterial();
    this.coreFireMesh = new Mesh(this.coreFireGeo, this.coreFireMat);
    this.coreFireMesh.layers.set(LAYER.VFX);
    this.coreFireMesh.renderOrder = 12;
    this.coreFireMesh.frustumCulled = false;
    this.root.add(this.coreFireMesh);

    /* ---- 4. Six Hooded Wraiths (Blender GLB w/ procedural fallback) + Violet Ribbons ---- */
    this.wraithGeo = prepareWraithGeometryFromGLTF(getModel('banshee/wraith')) ?? buildWraithGeometry();
    this.wraiths = [];

    for (let i = 0; i < WRAITH_MAX; i++) {
      const seed = (i + 1) * 0.173;
      const mat = createWraithMaterial(seed);
      const mesh = new Mesh(this.wraithGeo, mat);
      mesh.rotation.order = 'YXZ';
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 10;
      mesh.frustumCulled = false;
      this.root.add(mesh);

      const ribbons = [];
      for (let r = 0; r < RIBBONS_PER_WRAITH; r++) {
        const ribGeo = new RibbonGeometry(RIBBON_SEGMENTS);
        const ribMat = createVioletRibbonMaterial(seed + r * 0.37);
        const ribMesh = new Mesh(ribGeo.geometry, ribMat);
        ribMesh.layers.set(LAYER.VFX);
        ribMesh.renderOrder = 9;
        ribMesh.frustumCulled = false;
        this.root.add(ribMesh);

        const pts = Array.from({ length: RIBBON_SEGMENTS + 1 }, () => new Vector3());
        ribbons.push({ geo: ribGeo, mat: ribMat, mesh: ribMesh, pts });
      }

      this.wraiths.push({
        spec: WRAITH_SPECS[i],
        mat,
        mesh,
        ribbons
      });
    }

    /* ---- 5. Vertical Teal Soul Column (core tether + fluted aurora curtains) ---- */
    this.columnGeo = new CylinderGeometry(1, 1, 13, 32, 16, true);
    this.columnGeo.translate(0, 6.5, 0);

    this.columnCoreMat = createSoulColumnMaterial(true);
    this.columnCoreMesh = new Mesh(this.columnGeo, this.columnCoreMat);
    this.columnCoreMesh.layers.set(LAYER.VFX);
    this.columnCoreMesh.renderOrder = 13;
    this.columnCoreMesh.frustumCulled = false;

    this.columnCurtainMat = createSoulColumnMaterial(false);
    this.columnCurtainMesh = new Mesh(this.columnGeo, this.columnCurtainMat);
    this.columnCurtainMesh.layers.set(LAYER.VFX);
    this.columnCurtainMesh.renderOrder = 12;
    this.columnCurtainMesh.frustumCulled = false;

    this.root.add(this.columnCurtainMesh, this.columnCoreMesh);

    /* ---- 6. Glowing Humanoid Spirit + Open Sweeping Energy Tendrils ---- */
    this.spiritGeo = buildSpiritGeometry();
    this.spiritMat = createSpiritMaterial();
    this.spiritMesh = new Mesh(this.spiritGeo, this.spiritMat);
    this.spiritMesh.layers.set(LAYER.VFX);
    this.spiritMesh.renderOrder = 16;
    this.spiritMesh.frustumCulled = false;
    this.root.add(this.spiritMesh);

    this.tendrilMat = createSpiritTendrilMaterial();
    this.tendrils = [];
    for (let k = 0; k < 2; k++) {
      const geo = new RibbonGeometry(22);
      const mesh = new Mesh(geo.geometry, this.tendrilMat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 15;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      const pts = Array.from({ length: 23 }, () => new Vector3());
      this.tendrils.push({ side: k === 0 ? -1 : 1, geo, mesh, pts });
    }

    /* ---- 7. GPU-Analytic Rising Soul Motes, Grave Embers & Violet Smoke ---- */
    this._soulMotes = buildAnalyticCloudGeometry(SOUL_MOTE_COUNT);
    this.soulMoteMat = createMoteCloudMaterial({
      gravity: 0.20,
      drag: 0.36,
      swirl: 0.24,
      loop: 0.0,
      softSmoke: 0.0,
      colorCore: '#ebffff',
      colorMid: '#24caff'
    });
    this.soulMoteMesh = new Mesh(this._soulMotes.geo, this.soulMoteMat);
    this.soulMoteMesh.layers.set(LAYER.VFX);
    this.soulMoteMesh.renderOrder = 17;
    this.soulMoteMesh.frustumCulled = false;
    this.root.add(this.soulMoteMesh);

    this._emberSparks = buildAnalyticCloudGeometry(EMBER_SPARK_COUNT);
    this.emberSparkMat = createMoteCloudMaterial({
      gravity: 0.14,
      drag: 0.52,
      swirl: 0.16,
      loop: 1.0,
      softSmoke: 0.0,
      colorCore: '#dff8ff',
      colorMid: '#18a0ff'
    });
    this.emberSparkMesh = new Mesh(this._emberSparks.geo, this.emberSparkMat);
    this.emberSparkMesh.layers.set(LAYER.VFX);
    this.emberSparkMesh.renderOrder = 17;
    this.emberSparkMesh.frustumCulled = false;
    this.root.add(this.emberSparkMesh);

    this._violetSmoke = buildAnalyticCloudGeometry(VIOLET_SMOKE_COUNT);
    this.violetSmokeMat = createMoteCloudMaterial({
      gravity: 0.08,
      drag: 0.72,
      swirl: 0.28,
      loop: 0.0,
      softSmoke: 1.0,
      colorCore: '#4c0ca8',
      colorMid: '#070112'
    });
    this.violetSmokeMesh = new Mesh(this._violetSmoke.geo, this.violetSmokeMat);
    this.violetSmokeMesh.layers.set(LAYER.VFX);
    this.violetSmokeMesh.renderOrder = 13;
    this.violetSmokeMesh.frustumCulled = false;
    this.root.add(this.violetSmokeMesh);

    /* ---- 8. Pulled Dummy Spirit Copies + Soul Stream Tethers + Dissolve Motes ---- */
    this.dummySpirits = [];
    for (let i = 0; i < DUMMY_NAMES.length; i++) {
      const mat = createSpiritMaterial();
      // Keep depthWrite=true (matching hero spirit) to avoid internal limb/torso overlap seams
      const mesh = new Mesh(this.spiritGeo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 15;
      mesh.frustumCulled = false;
      this.root.add(mesh);

      const streamGeo = new RibbonGeometry(DUMMY_STREAM_SEGMENTS);
      const streamMat = createSpiritTendrilMaterial();
      const streamMesh = new Mesh(streamGeo.geometry, streamMat);
      streamMesh.layers.set(LAYER.VFX);
      streamMesh.renderOrder = 14;
      streamMesh.frustumCulled = false;
      this.root.add(streamMesh);

      const streamPts = Array.from({ length: DUMMY_STREAM_SEGMENTS + 1 }, () => new Vector3());
      this.dummySpirits.push({
        name: DUMMY_NAMES[i],
        index: i,
        mat,
        mesh,
        streamGeo,
        streamMat,
        streamMesh,
        streamPts
      });
    }

    this._dummySpiritMotes = buildAnalyticCloudGeometry(DUMMY_SPIRIT_MOTE_COUNT);
    this.dummySpiritMoteMat = createMoteCloudMaterial({
      gravity: 0.24,
      drag: 0.34,
      swirl: 0.22,
      loop: 0.0,
      softSmoke: 0.0,
      colorCore: '#ebffff',
      colorMid: '#24caff'
    });
    this.dummySpiritMoteMesh = new Mesh(this._dummySpiritMotes.geo, this.dummySpiritMoteMat);
    this.dummySpiritMoteMesh.layers.set(LAYER.VFX);
    this.dummySpiritMoteMesh.renderOrder = 17;
    this.dummySpiritMoteMesh.frustumCulled = false;
    this.root.add(this.dummySpiritMoteMesh);

    this._sonicHitTime = 2.426;
    this._sonicHitTimes = { back: 2.426, left: 2.426, right: 2.426 };
    this._wraithPasses = { back: [], left: [], right: [] };

    this._resetVisualState();
  }

  get instanceCount() {
    let count = 0;
    if (this.ringFireMesh?.visible) count += RING_FLAME_COUNT;
    if (this.coreFireMesh?.visible) count += CORE_FLAME_COUNT;
    if (this.soulMoteMesh?.visible) count += SOUL_MOTE_COUNT;
    if (this.emberSparkMesh?.visible) count += EMBER_SPARK_COUNT;
    if (this.violetSmokeMesh?.visible) count += VIOLET_SMOKE_COUNT;
    if (this.dummySpiritMoteMesh?.visible) count += DUMMY_SPIRIT_MOTE_COUNT;
    return count;
  }

  _resetVisualState() {
    this.floorGlowMesh.visible = false;
    this.shockMesh.visible = false;
    this.shockDistortMesh.visible = false;
    this.ringFireMesh.visible = false;
    this.coreFireMesh.visible = false;
    this.columnCoreMesh.visible = false;
    this.columnCurtainMesh.visible = false;
    this.spiritMesh.visible = false;
    this.soulMoteMesh.visible = false;
    this.emberSparkMesh.visible = false;
    this.violetSmokeMesh.visible = false;
    this.dummySpiritMoteMesh.visible = false;

    for (const w of this.wraiths) {
      w.mesh.visible = false;
      for (const rib of w.ribbons) {
        rib.mesh.visible = false;
        rib.geo.clear();
      }
    }
    for (const td of this.tendrils) {
      td.mesh.visible = false;
      td.geo.clear();
    }
    for (const ds of this.dummySpirits) {
      ds.mesh.visible = false;
      ds.streamMesh.visible = false;
      ds.streamGeo.clear();
    }
  }

  _initParticleClouds() {
    const rand = createRng('banshee-particles-v3');
    const fireR = this.config.fireRadius;

    // 1. Rising cyan-blue soul motes (abundant vertical cloud as spirit dissolves f23-f29+)
    {
      const { geo, start, vel, params } = this._soulMotes;
      for (let i = 0; i < SOUL_MOTE_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const ang = rand.random() * Math.PI * 2;
        const isSpiritCol = i < 115;
        const r = isSpiritCol ? rand.random() * 1.15 : 0.4 + rand.random() * 2.3;

        start[i3 + 0] = Math.cos(ang) * r;
        start[i3 + 1] = isSpiritCol ? 0.65 + rand.random() * 2.9 : 0.15 + rand.random() * 1.4;
        start[i3 + 2] = Math.sin(ang) * r;

        vel[i3 + 0] = Math.cos(ang) * (0.08 + rand.random() * 0.36);
        vel[i3 + 1] = 0.78 + rand.random() * 1.45;
        vel[i3 + 2] = Math.sin(ang) * (0.08 + rand.random() * 0.36);

        params[i4 + 0] = rand.random() * 1.35;
        params[i4 + 1] = 1.55 + rand.random() * 1.45;
        params[i4 + 2] = 0.062 + rand.random() * 0.082;
        params[i4 + 3] = rand.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    // 2. Looping ring embers / cold blue grave sparks hugging the rune circle
    {
      const { geo, start, vel, params } = this._emberSparks;
      for (let i = 0; i < EMBER_SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const ang = rand.random() * Math.PI * 2;
        const r = fireR + (rand.random() - 0.5) * 0.95;

        start[i3 + 0] = Math.cos(ang) * r;
        start[i3 + 1] = 0.04 + rand.random() * 0.24;
        start[i3 + 2] = Math.sin(ang) * r;

        vel[i3 + 0] = Math.cos(ang) * (rand.random() - 0.5) * 0.32;
        vel[i3 + 1] = 0.42 + rand.random() * 0.92;
        vel[i3 + 2] = Math.sin(ang) * (rand.random() - 0.5) * 0.32;

        params[i4 + 0] = rand.random() * 1.5;
        params[i4 + 1] = 1.10 + rand.random() * 1.25;
        params[i4 + 2] = 0.045 + rand.random() * 0.065;
        params[i4 + 3] = rand.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    // 3. Violet-black dispersion smoke wisps bursting where wraiths unravel (f26-f29)
    {
      const { geo, start, vel, params } = this._violetSmoke;
      for (let i = 0; i < VIOLET_SMOKE_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const spec = WRAITH_SPECS[i % 2];
        const ang = spec.flankAngle + (rand.random() - 0.5) * 0.55;
        const r = spec.flankR * (0.76 + rand.random() * 0.38);

        start[i3 + 0] = Math.cos(ang) * r;
        start[i3 + 1] = 1.45 + rand.random() * 1.55;
        start[i3 + 2] = Math.sin(ang) * r;

        vel[i3 + 0] = Math.cos(ang) * (0.35 + rand.random() * 0.85);
        vel[i3 + 1] = 0.32 + rand.random() * 0.78;
        vel[i3 + 2] = Math.sin(ang) * (0.35 + rand.random() * 0.85);

        params[i4 + 0] = rand.random() * 0.35;
        params[i4 + 1] = 1.20 + rand.random() * 0.92;
        params[i4 + 2] = 0.78 + rand.random() * 0.92;
        params[i4 + 3] = rand.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    // 4. Cold-blue rising soul motes bursting from the 3 dissolving dummy spirits (f26-f29)
    {
      const { geo, start, vel, params } = this._dummySpiritMotes;
      const dummies = this.ctx.dummies;
      const names = dummies?.names ?? DUMMY_NAMES;
      const perDummy = Math.floor(DUMMY_SPIRIT_MOTE_COUNT / names.length);
      const spiritTopY = this.config.spiritHeight;
      let idx = 0;

      for (let d = 0; d < names.length; d++) {
        const name = names[d];
        const root = dummies?.get(name);
        const dx = (root ? root.position.x : 0) - this.centre.x;
        const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
        const dist = Math.hypot(dx, dz) || DUMMY_RING_RADIUS;
        const rx = dx / dist;
        const rz = dz / dist;
        const tx = -rz;
        const tz = rx;
        const dummyAng = Math.atan2(dz, dx);

        const p0x = dx;
        const p0y = 1.05;
        const p0z = dz;
        const p1x = dx * 0.54 + tx * 0.85;
        const p1y = p0y + 1.65;
        const p1z = dz * 0.54 + tz * 0.85;
        const mergeAng = dummyAng + 0.65;
        const p2x = Math.cos(mergeAng) * 0.28;
        const p2y = spiritTopY + 0.20;
        const p2z = Math.sin(mergeAng) * 0.28;

        for (let k = 0; k < perDummy && idx < DUMMY_SPIRIT_MOTE_COUNT; k++, idx++) {
          const i3 = idx * 3;
          const i4 = idx * 4;
          // Concentrate along the merge segment (s in 0.45..1.0) where each spirit dissolves
          const s = 0.45 + Math.pow(rand.random(), 0.72) * 0.55;
          const om = 1.0 - s;
          const bx = om * om * p0x + 2 * om * s * p1x + s * s * p2x;
          const by = om * om * p0y + 2 * om * s * p1y + s * s * p2y;
          const bz = om * om * p0z + 2 * om * s * p1z + s * s * p2z;

          start[i3 + 0] = bx + (rand.random() - 0.5) * 0.55;
          start[i3 + 1] = by + 0.35 + rand.random() * 1.15;
          start[i3 + 2] = bz + (rand.random() - 0.5) * 0.55;

          // Drift gently inward + upward as ghostly blue motes
          vel[i3 + 0] = -rx * (0.18 + rand.random() * 0.35) + (rand.random() - 0.5) * 0.35;
          vel[i3 + 1] = 0.72 + rand.random() * 1.25;
          vel[i3 + 2] = -rz * (0.18 + rand.random() * 0.35) + (rand.random() - 0.5) * 0.35;

          params[i4 + 0] = d * 0.05 + rand.random() * 0.42;
          params[i4 + 1] = 1.25 + rand.random() * 1.15;
          params[i4 + 2] = 0.064 + rand.random() * 0.072;
          params[i4 + 3] = rand.random();
        }
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }
  }

  /** Solve exact shot time `t` when sonic ring (`lerp(1.25, shockwaveRadius, outQuad)`) reaches `radius`. */
  _computeSonicHitTime(radius = DUMMY_RING_RADIUS) {
    const maxR = Math.max(2.0, this.config.shockwaveRadius);
    const frac = clamp((radius - 1.25) / (maxR - 1.25), 0.01, 0.99);
    const shockU = 1.0 - Math.sqrt(Math.max(0.0, 1.0 - frac)); // exact inverse of Easing.outQuad
    return T_SHOCK_START + shockU * (T_SHOCK_END - T_SHOCK_START);
  }

  /**
   * Analytically scan `_evalWraithPose` to locate exact timestamps when orbiting wraiths
   * sweep past each rim dummy, returning tangential travel direction and proximity weight.
   */
  _computeWraithSweepPasses(activeWraiths) {
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? DUMMY_NAMES;
    const result = {};

    for (const name of names) {
      const root = dummies?.get(name);
      const dx = (root ? root.position.x : 0) - this.centre.x;
      const dz = (root ? root.position.z : -DUMMY_RING_RADIUS) - this.centre.z;
      const dummyAng = Math.atan2(dz, dx);
      const tSonic = this._sonicHitTimes[name] ?? this._sonicHitTime;
      const maxHitT = tSonic - 0.12;
      const raw = [];

      for (let wIdx = 0; wIdx < activeWraiths; wIdx++) {
        const spec = WRAITH_SPECS[wIdx];
        let prevDiff = null;
        const step = 0.01;
        for (let tau = T_WRAITH_RISE + 0.02; tau <= 3.70; tau += step) {
          const localT = tau - (T_WRAITH_RISE + spec.riseDelay);
          if (localT < 0.04) {
            prevDiff = null;
            continue;
          }
          if (spec.role === 'vortex' && tau > 3.10) break;

          const pose = this._evalWraithPose(wIdx, tau, _pos);
          const diff = Math.atan2(Math.sin(pose.angle - dummyAng), Math.cos(pose.angle - dummyAng));
          const crossed = spec.orbitDir >= 0
            ? (prevDiff !== null && prevDiff <= 0 && diff > 0 && Math.abs(diff - prevDiff) < 1.0)
            : (prevDiff !== null && prevDiff >= 0 && diff < 0 && Math.abs(diff - prevDiff) < 1.0);

          if (crossed) {
            const frac = -prevDiff / (diff - prevDiff);
            const tCross = tau - step + frac * step;
            this._evalWraithPose(wIdx, tCross, _pos);
            const dist2D = Math.hypot(_pos.x - dx, _pos.z - dz);
            if (dist2D <= 2.95) {
              const dtSample = 0.025;
              this._evalWraithPose(wIdx, Math.max(T_WRAITH_RISE + spec.riseDelay, tCross - dtSample), _prevPos);
              this._evalWraithPose(wIdx, tCross + dtSample, _nextPos);
              const vx = _nextPos.x - _prevPos.x;
              const vz = _nextPos.z - _prevPos.z;
              const vLen = Math.hypot(vx, vz) || 1;
              const prox = clamp((3.10 - dist2D) / 1.45, 0.45, 1.0);
              const isPreSonic = tCross < maxHitT;
              const isFlankBrush = tCross > 3.05 && tCross < 3.65 && dist2D <= 2.75;
              if (isPreSonic || isFlankBrush) {
                raw.push({
                  time: tCross,
                  dirX: vx / vLen,
                  dirZ: vz / vLen,
                  orbitDir: spec.orbitDir,
                  prox,
                  isHit: isPreSonic
                });
              }
            }
          }
          prevDiff = diff;
        }
      }

      raw.sort((a, b) => a.time - b.time);
      const filtered = [];
      let lastHitTime = -10;
      let lastFlareTime = -10;
      for (const ev of raw) {
        if (ev.isHit) {
          if (ev.time - lastHitTime < 0.36) continue;
          lastHitTime = ev.time;
          lastFlareTime = ev.time;
          filtered.push(ev);
        } else if (ev.time - lastFlareTime >= 0.36) {
          lastFlareTime = ev.time;
          filtered.push(ev);
        }
      }
      result[name] = filtered;
    }

    return result;
  }

  _updateRetint() {
    const cfg = this.config;
    const def = DEFAULT_SETTINGS.banshee;
    retintParams(_kFireCore, def.colorFireCore, cfg.colorFireCore);
    retintParams(_kFireTeal, def.colorFireTeal, cfg.colorFireTeal);
    retintParams(_kFireDeep, def.colorFireDeep, cfg.colorFireDeep);
    retintParams(_kEmberBlue, def.colorEmberBlue, cfg.colorEmberBlue);
    retintParams(_kWraithCloth, def.colorWraithCloth, cfg.colorWraithCloth);
    retintParams(_kWraithRim, def.colorWraithRim, cfg.colorWraithRim);
    retintParams(_kRibbonViolet, def.colorRibbonViolet, cfg.colorRibbonViolet);
    retintParams(_kRibbonDark, def.colorRibbonDark, cfg.colorRibbonDark);
    retintParams(_kSpiritCore, def.colorSpiritCore, cfg.colorSpiritCore);
    retintParams(_kSpiritRim, def.colorSpiritRim, cfg.colorSpiritRim);

    retintColor(_fireSatTeal, _defFireSatTeal, _kFireTeal);
    retintColor(_fireSatDeep, _defFireSatDeep, _kFireDeep);
    retintColor(_fireSatBlue, _defFireSatBlue, _kEmberBlue);
    retintColor(_floorSatTeal, _defFloorSatTeal, _kFireTeal);
    retintColor(_floorSatBlue, _defFloorSatBlue, _kEmberBlue);
    retintColor(_wraithSatRim, _defWraithSatRim, _kWraithRim);
    retintColor(_runeTeal, _defRuneTeal, _kFireTeal);
    retintColor(_runeDim, _defRuneDim, _kFireDeep);
    retintColor(_dummyTeal, _defDummyTeal, _kWraithRim);
    retintColor(_dummyBaseRim, _dummyBaseCyan, _kWraithRim);
    retintColor(_dummyDrainCol, _defDummyDrain, _kWraithCloth);
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);

    this._shockTriggered = false;
    this._updateRetint();

    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? DUMMY_NAMES;
    const sonicStaggers = { back: 0.0, left: 0.008, right: 0.014 };
    const sonicTwists = { back: 0.18, left: -0.22, right: 0.22 };

    // 1. Compute exact sonic ring contact times from shockwave radius curve
    this._sonicHitTime = this._computeSonicHitTime(DUMMY_RING_RADIUS);
    let minSonic = Infinity;
    for (const name of names) {
      const root = dummies?.get(name);
      const dist = root
        ? Math.hypot(root.position.x - this.centre.x, root.position.z - this.centre.z)
        : DUMMY_RING_RADIUS;
      const tHit = this._computeSonicHitTime(dist) + (sonicStaggers[name] ?? 0);
      this._sonicHitTimes[name] = tHit;
      if (tHit < minSonic) minSonic = tHit;
    }
    if (Number.isFinite(minSonic)) this._sonicHitTime = minSonic;

    // 2. Compute exact wraith sweep pass times & tangential travel directions
    const activeWraiths = Math.min(WRAITH_MAX, Math.max(1, Math.round(this.config.wraithCount)));
    this._wraithPasses = this._computeWraithSweepPasses(activeWraiths);

    this._initParticleClouds();
    this._resetVisualState();

    // 3. Schedule deterministic hits: tangential wraith sweeps + radial sonic ring knockback
    if (dummies?.hit) {
      retintColor(_wraithHitFlashCol, _defWraithHitFlash, _kWraithRim);
      retintColor(_sonicHitFlashCol, _defSonicHitFlash, _kFireCore);
      for (const name of names) {
        const passes = this._wraithPasses[name] ?? [];
        for (const p of passes) {
          if (!p.isHit) continue;
          _sweepDir.set(p.dirX, 0, p.dirZ);
          dummies.hit(name, {
            strength: lerp(0.30, 0.44, p.prox),
            dir: _sweepDir,
            time: p.time,
            stiffness: 78,
            damping: 0.30,
            twist: p.orbitDir * lerp(0.18, 0.28, p.prox),
            flashColor: _wraithHitFlashCol,
            flashIntensity: 0.26
          });
        }

        // Sonic ring reaching r = 4.95 -> strong radial knockback + teal-white flash
        dummies.hit(name, {
          strength: 1.12,
          time: this._sonicHitTimes[name] ?? this._sonicHitTime,
          stiffness: 88,
          damping: 0.24,
          twist: sonicTwists[name] ?? 0.20,
          flashColor: _sonicHitFlashCol,
          flashIntensity: 0.98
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

  onDestroy() {
    this._resetVisualState();
    this.ctx.lights.release(this.upperLight);
    this.upperLight = null;
    this.ctx.runes?.reset?.();
    this.ctx.dummies?.resetAll?.();
  }

  _evalWraithPose(idx, tau, outPos) {
    const spec = WRAITH_SPECS[idx];
    const localT = Math.max(0, tau - (T_WRAITH_RISE + spec.riseDelay));

    // Smooth progressive emergence: low surging hoods in f06 (~0.5-1.15 m) -> full soaring vortex by f10!
    const riseU = smoothstep(0.0, 0.84, localT);
    const diveU = smoothstep(T_DIVE_START, 2.44, tau);
    // Tight horizontal vortex dive wrapping cleanly around the rising spirit's waist at f18-f20!
    const cradleU = smoothstep(2.44, 2.82, tau) * (1.0 - smoothstep(2.96, 3.38, tau));
    const flankU = smoothstep(2.96, 3.42, tau);
    const disperseU = smoothstep(T_DISPERSE_START, 4.48, tau);

    // Fast accelerating orbital vortex (~1.25 rad/s rising -> ~2.4 rad/s diving -> ~3.6 rad/s in tight f19 cradle)
    const spinBase = localT * 1.25 * spec.spinRateMul;
    const spinAccel = Math.pow(smoothstep(1.10, 2.55, tau), 1.40) * 1.35;
    const spinCradle = smoothstep(2.44, 3.00, tau) * 1.65;
    const spiralSpin = spinBase + spinAccel + spinCradle;
    let angle = spec.baseAngle + spiralSpin * spec.orbitDir;

    if (flankU > 0.001) {
      const targetA = spec.flankAngle + Math.sin(tau * 1.2 + idx) * 0.04;
      angle = lerpAngle(angle, targetA, Easing.inOutCubic(flankU));
    }

    // Tightening vortex radius: r ~3.25 m -> ~2.88 m (f10) -> ~2.42 m (f13) -> ~2.05 m (f16) -> ~1.25 m (f19) -> flankR (f23)
    let radius = lerp(3.25, 2.88, riseU);
    radius = lerp(radius, 2.05, diveU * (1.0 - flankU));
    radius = lerp(radius, 1.22 + (idx % 3) * 0.14, cradleU * 0.96);
    radius = lerp(radius, spec.flankR, flankU);
    radius += disperseU * 0.85;

    // Tilted 3D vortex height (0.5–3.5 m): dips low across front (+Z) flames (keeping centre dummy clear!),
    // soars HIGH above side dummies on sides & back!
    const frontArc = smoothstep(0.18, 0.90, Math.sin(angle));
    const backArc = smoothstep(-0.10, -0.92, Math.sin(angle));
    const cruiseH = Math.max(0.54, spec.cruiseY * (1.0 - frontArc * 0.56) + backArc * 0.20);
    const diveH = Math.max(0.92, spec.diveY * (1.0 - frontArc * 0.52));

    let y = lerp(0.45, cruiseH, riseU);
    y = lerp(y, diveH, diveU * (1.0 - cradleU) * (1.0 - flankU));
    y = lerp(y, spec.cradleY, cradleU * 0.96);
    y = lerp(y, spec.flankY, flankU);
    y += Math.sin(tau * spec.bobFreq + spec.bobPhase) * 0.10 * riseU * (1.0 - cradleU * 0.65);
    y += disperseU * 0.28;

    outPos.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    return { riseU, diveU, cradleU, flankU, disperseU, angle, radius, frontArc };
  }

  _sync(t, dt) {
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const gDistort = settings.global.distortion;
    const lingerFade = 1.0 - smoothstep(4.55, this.duration, t);
    this._updateRetint();

    if (t >= T_SHOCK_START + 0.05 && !this._shockTriggered) {
      this._shockTriggered = true;
      const expScale = settings.global.explosionIntensity;
      this.ctx.shake.add(0.15 * expScale, 4.8, 22);
      this.ctx.flash.trigger(0.002, 0.14, '#19e6c8');
    }

    /* ====================================================================== */
    /* 1. Rune Circle Glow (saturated emerald-teal f03-f23 -> DIM at f29!)    */
    /* ====================================================================== */
    if (this.ctx.runes) {
      const runeIn = smoothstep(T_RUNE_START, 0.36, t);
      const runeFlicker = 0.88 + 0.12 * Math.sin(t * 28.0) * (1.0 - smoothstep(0.15, 0.58, t));
      const runeMidEase = lerp(1.0, 0.62, smoothstep(2.40, 3.10, t));
      const runeOut = 1.0 - smoothstep(3.48, 4.18, t);
      const runeDimPhase = smoothstep(3.68, 4.25, t);
      const runeGlow = runeIn * runeFlicker * runeMidEase * runeOut * cfg.runeIntensity;

      // Vivid zero-red saturated teal during fire phase, smoothly dimming to dark weathered charcoal by f29!
      _lightCol1.copy(_runeTeal).lerp(_runeDim, runeDimPhase);
      if (t >= T_RUNE_START) {
        this.ctx.runes.setGlow(_runeTeal, runeGlow);
        const tintAmt = lerp(runeIn * 0.94, 0.88, runeDimPhase);
        this.ctx.runes.setTint(_lightCol1, clamp01(tintAmt));
      } else {
        this.ctx.runes.reset();
      }
    }

    /* ====================================================================== */
    /* 2. Soul-Fire Ring + Central Convergence Cauldron + Floor Pool & Embers */
    /* ====================================================================== */
    const blueShift = smoothstep(T_EMBER_START, 4.30, t);
    const thinOut = smoothstep(3.92, 4.34, t);
    const fireRingRadius = lerp(1.65, cfg.fireRadius, Easing.outCubic(smoothstep(0.10, 0.44, t)));
    const fireGrow = smoothstep(T_FIRE_START, 0.40, t);
    // Outer ring flames dip noticeably during f16-f19 convergence while central cauldron roars!
    const peakDip = 1.0 - 0.44 * smoothstep(2.15, 2.75, t) * (1.0 - smoothstep(3.02, 3.42, t));
    const emberBurnDown = 1.0 - smoothstep(4.32, 5.25, t);
    const ringFireOp = fireGrow * emberBurnDown * gOp;

    const colCore = getColor(cfg.colorFireCore);
    const colTeal = getColor(cfg.colorFireTeal);
    const colDeep = getColor(cfg.colorFireDeep);
    const colBlue = getColor(cfg.colorEmberBlue);

    if (ringFireOp > 0.004) {
      this.ringFireMesh.visible = true;
      // Distinct licking flame clusters around r ~2.5 m: compact roaring licks at f03 -> taller f06-f13 & f23 -> wisps f29
      const heightBoost = lerp(0.68, 1.38, smoothstep(0.35, 1.05, t))
        * peakDip
        * lerp(1.0, 0.56, thinOut);

      const u = this.ringFireMat.uniforms;
      u.uRingRadius.value = fireRingRadius;
      u.uHeightScale.value = heightBoost * cfg.fireScale;
      u.uWidthScale.value = lerp(1.04, 1.12, smoothstep(0.18, 0.85, t)) * lerp(1.0, 0.72, 1.0 - peakDip) * cfg.fireScale;
      u.uSway.value = 1.05 + 0.45 * smoothstep(0.8, 2.5, t);
      u.uThinOut.value = thinOut;
      u.uOpacity.value = ringFireOp;
      u.uIntensity.value = cfg.fireIntensity * lerp(1.0, 0.96, blueShift);
      u.uBlueShift.value = blueShift;
      u.uColorCore.value.copy(colCore);
      u.uColorTeal.value.copy(colTeal);
      u.uColorDeep.value.copy(colDeep);
      u.uColorBlue.value.copy(colBlue);
      u.uSatTeal.value.copy(_fireSatTeal);
      u.uSatDeep.value.copy(_fireSatDeep);
      u.uSatBlue.value.copy(_fireSatBlue);
      u.uRetintTeal.value.copy(_kFireTeal);
      u.uRetintDeep.value.copy(_kFireDeep);
      u.uRetintBlue.value.copy(_kEmberBlue);
    } else {
      this.ringFireMesh.visible = false;
    }

    // Central Convergence Bonfire (saturated roaring teal cauldron at f16-f23!)
    const coreFireEnv = smoothstep(2.15, 2.46, t) * (1.0 - smoothstep(3.25, 3.68, t));
    if (coreFireEnv > 0.004) {
      this.coreFireMesh.visible = true;
      const u = this.coreFireMat.uniforms;
      u.uRingRadius.value = lerp(0.36, 0.92, smoothstep(2.25, 2.85, t));
      u.uHeightScale.value = lerp(0.76, 1.38, Easing.outQuad(coreFireEnv)) * cfg.fireScale;
      u.uWidthScale.value = 0.92 * cfg.fireScale;
      u.uSway.value = 1.15;
      u.uThinOut.value = 0.0;
      u.uOpacity.value = coreFireEnv * gOp;
      u.uIntensity.value = 1.04 * cfg.fireIntensity;
      u.uBlueShift.value = 0.0;
      u.uColorCore.value.copy(colCore);
      u.uColorTeal.value.copy(colTeal);
      u.uColorDeep.value.copy(colDeep);
      u.uColorBlue.value.copy(colBlue);
      u.uSatTeal.value.copy(_fireSatTeal);
      u.uSatDeep.value.copy(_fireSatDeep);
      u.uSatBlue.value.copy(_fireSatBlue);
      u.uRetintTeal.value.copy(_kFireTeal);
      u.uRetintDeep.value.copy(_kFireDeep);
      u.uRetintBlue.value.copy(_kEmberBlue);
    } else {
      this.coreFireMesh.visible = false;
    }

    // Floor reflection pool + cold blue grave embers ring (f27-f29+)
    const firePool = fireGrow * (1.0 - smoothstep(3.90, 4.32, t)) * 0.96;
    const corePool = smoothstep(2.18, 2.55, t) * (1.0 - smoothstep(3.75, 4.18, t)) * 0.72;
    const emberAmt = smoothstep(3.96, 4.30, t) * (1.0 - smoothstep(4.65, this.duration, t)) * cfg.emberIntensity;

    if (firePool > 0.004 || corePool > 0.004 || emberAmt > 0.004) {
      this.floorGlowMesh.visible = true;
      const u = this.floorGlowMat.uniforms;
      u.uRingRadius.value = fireRingRadius;
      u.uFirePool.value = firePool;
      u.uCorePool.value = corePool;
      u.uEmberAmount.value = emberAmt;
      u.uOpacity.value = gOp;
      u.uColorTeal.value.copy(colTeal);
      u.uColorCore.value.copy(colCore);
      u.uColorBlue.value.copy(colBlue);
      u.uSatTeal.value.copy(_floorSatTeal);
      u.uSatBlue.value.copy(_floorSatBlue);
      u.uRetintTeal.value.copy(_kFireTeal);
      u.uRetintBlue.value.copy(_kEmberBlue);
    } else {
      this.floorGlowMesh.visible = false;
    }

    /* ====================================================================== */
    /* 3. Hooded Wraiths + Bold Deep Violet-Black Cloth Ribbons (f06-f29)     */
    /* ====================================================================== */
    const activeWraiths = Math.min(WRAITH_MAX, Math.max(1, Math.round(cfg.wraithCount)));
    const wraithClothCol = getColor(cfg.colorWraithCloth);
    const wraithRimCol = getColor(cfg.colorWraithRim);
    const ribVioletCol = getColor(cfg.colorRibbonViolet);
    const ribDarkCol = getColor(cfg.colorRibbonDark);

    if (this.ctx.camera) {
      _camLocal.copy(this.ctx.camera.position).sub(this.centre);
    } else {
      _camLocal.set(0, 5, 14);
    }

    const wraithsActive = t >= T_WRAITH_RISE && t < 4.90;
    for (let i = 0; i < WRAITH_MAX; i++) {
      const w = this.wraiths[i];
      if (!wraithsActive || i >= activeWraiths) {
        w.mesh.visible = false;
        for (const rib of w.ribbons) rib.mesh.visible = false;
        continue;
      }

      const localT = t - (T_WRAITH_RISE + w.spec.riseDelay);
      if (localT <= 0.005) {
        w.mesh.visible = false;
        for (const rib of w.ribbons) rib.mesh.visible = false;
        continue;
      }

      const pose = this._evalWraithPose(i, t, _pos);
      const dtVel = 0.035;
      this._evalWraithPose(i, t + dtVel, _nextPos);
      this._evalWraithPose(i, Math.max(T_WRAITH_RISE + w.spec.riseDelay, t - dtVel), _prevPos);

      // Role-based dissolve:
      //  - 'hero' (0, 1): flank the soul column at mid-height through f23-f26, unravel f27-f29
      //  - 'third' (2): 3rd subtle rear flanker visible in f23-f25, dissolving smoothly through f26-f27
      //  - 'vortex' (3, 4, 5): dive tight into f19 cradle, then unravel into wisps before f23
      let roleFade = 1.0;
      let dissolve = 0.0;
      if (w.spec.role === 'hero') {
        roleFade = 1.0 - smoothstep(4.36, 4.82, t);
        dissolve = smoothstep(T_DISPERSE_START + 0.06, 4.65, t);
      } else if (w.spec.role === 'third') {
        roleFade = lerp(1.0, 0.78, pose.flankU) * (1.0 - smoothstep(3.72, 4.18, t));
        dissolve = smoothstep(3.52, 4.12, t);
      } else {
        roleFade = 1.0 - smoothstep(2.96, 3.42, t);
        dissolve = smoothstep(2.94, 3.38, t);
      }

      const emergeAlpha = smoothstep(0.0, 0.28, localT);
      const wOpacity = emergeAlpha * roleFade * cfg.wraithOpacity * gOp;

      if (wOpacity <= 0.01) {
        w.mesh.visible = false;
        for (const rib of w.ribbons) rib.mesh.visible = false;
        continue;
      }

      w.mesh.visible = true;
      w.mesh.position.copy(_pos);
      const sc = w.spec.scale * cfg.wraithScale * lerp(0.58, 1.0, pose.riseU) * lerp(1.0, 0.76, pose.cradleU);
      w.mesh.scale.setScalar(sc);

      // True 3D flight velocity & inward vortex acceleration
      _vel.subVectors(_nextPos, _pos).divideScalar(dtVel);
      const speed = _vel.length();
      if (speed > 1e-4) {
        _vHat.copy(_vel).divideScalar(speed);
      } else {
        _vHat.set(-Math.sin(pose.angle) * w.spec.orbitDir, 0.15, Math.cos(pose.angle) * w.spec.orbitDir).normalize();
      }
      _inHat.set(-_pos.x, 0, -_pos.z);
      if (_inHat.lengthSq() > 1e-6) _inHat.normalize();
      else _inHat.set(0, 0, -1);

      const outX = -_inHat.x;
      const outZ = -_inHat.z;
      const diveWing = pose.diveU * (1.0 - pose.cradleU) * (1.0 - pose.flankU);
      const flightWeight = (1.0 - pose.cradleU) * (1.0 - pose.flankU);

      // ---- 1. Flight basis (f06-f16): lean hard (33-56 deg) into flight + bank into vortex turn! ----
      const emergeLean = 1.0 - smoothstep(0.0, 0.55, localT);
      const leanAngle = lerp(0.56, 0.96, diveWing) + emergeLean * 0.24; // ~32° cruise -> ~55° dive -> ~46° emerge!
      const bankAmt = lerp(0.40, 0.54, diveWing);
      const cosL = Math.cos(leanAngle);
      const sinL = Math.sin(leanAngle);
      _flightY
        .set(0, cosL, 0)
        .addScaledVector(_vHat, sinL)
        .addScaledVector(_inHat, bankAmt * sinL)
        .normalize();

      // Hood & reaching sleeves face 3/4 inward/flight/camera so dark hollow hoods & arms stay iconic!
      _flightFwd
        .copy(_inHat)
        .multiplyScalar(lerp(0.68, 0.56, diveWing))
        .addScaledVector(_vHat, lerp(0.44, 0.64, diveWing));
      _flightFwd.z += 0.26 * (1.0 - diveWing * 0.5);
      _flightFwd.y -= lerp(0.18, 0.42, diveWing);
      _flightFwd.normalize();

      // ---- 2. Cradle basis (f19): dive tightly & wrap horizontally around the rising spirit! ----
      const cradleLean = 1.18; // ~68° sleek horizontal vortex wrap
      _cradleY
        .set(0, Math.cos(cradleLean), 0)
        .addScaledVector(_vHat, Math.sin(cradleLean))
        .addScaledVector(_inHat, -0.20)
        .normalize();
      _cradleFwd
        .copy(_inHat)
        .multiplyScalar(0.84)
        .addScaledVector(_vHat, 0.36);
      _cradleFwd.y -= 0.36;
      _cradleFwd.normalize();

      // ---- 3. Flanking basis (f23-f26): regal subtle inward bow framing the soul column, arms raised! ----
      _flankY.set(-w.spec.flankSide * 0.12, 0.99, 0.10).normalize();
      _flankFwd.set(-w.spec.flankSide * 0.78, 0.04, 0.62).normalize();

      // Smooth orthonormal blend across phases (zero gimbal jumps!)
      _yAxis
        .set(0, 0, 0)
        .addScaledVector(_flightY, flightWeight)
        .addScaledVector(_cradleY, pose.cradleU)
        .addScaledVector(_flankY, pose.flankU);
      if (_yAxis.lengthSq() < 1e-6) _yAxis.copy(_worldUp);
      else _yAxis.normalize();

      _fwdDesired
        .set(0, 0, 0)
        .addScaledVector(_flightFwd, flightWeight)
        .addScaledVector(_cradleFwd, pose.cradleU)
        .addScaledVector(_flankFwd, pose.flankU);
      if (_fwdDesired.lengthSq() < 1e-6) _fwdDesired.set(0, 0, 1);
      else _fwdDesired.normalize();

      // Guard against near-collinearity before cross product
      if (Math.abs(_yAxis.dot(_fwdDesired)) > 0.92) {
        _fwdDesired.addScaledVector(_inHat, 0.55).normalize();
      }
      _xAxis.crossVectors(_yAxis, _fwdDesired).normalize();
      _zAxis.crossVectors(_xAxis, _yAxis).normalize();
      _basisMat.makeBasis(_xAxis, _yAxis, _zAxis);
      w.mesh.quaternion.setFromRotationMatrix(_basisMat);

      // ---- World-space velocity trailing cloth stretch & orbital curvature ----
      const speedNorm = saturate(speed / 5.2);
      const frontTrim = 1.0 - pose.frontArc * 0.36;
      const stretchLen = lerp(0.95, 1.82, diveWing)
        * lerp(0.76, 1.12, speedNorm)
        * lerp(1.0, 0.92, pose.cradleU)
        * frontTrim
        * sc;
      // Trail stretches strongly OPPOSITE to flight velocity (-vHat) with graceful downward flame plunge
      _trailVec.copy(_vHat).multiplyScalar(-stretchLen);
      // Secondary curvature follows the orbital arc behind the wraith (curls smoothly around the vortex!)
      _curveVec
        .copy(_inHat)
        .multiplyScalar(lerp(0.45, 0.85, diveWing + pose.cradleU * 0.6) * sc);
      _curveVec.y += diveWing * 0.25 - emergeLean * 0.45;

      // During f23-f26 flanking, gracefully curve lower cloaks inward toward the base of the soul column!
      _flankTrail.set(-_pos.x, -0.45, -_pos.z);
      if (_flankTrail.lengthSq() > 1e-5) _flankTrail.normalize().multiplyScalar(1.25 * sc);

      _trailVec.lerp(_flankTrail, pose.flankU);
      _curveVec.multiplyScalar(1.0 - pose.flankU * 0.85);

      const wu = w.mat.uniforms;
      wu.uOpacity.value = wOpacity;
      wu.uDissolve.value = dissolve;
      wu.uFlutter.value = 1.0 + speedNorm * 0.42 + diveWing * 0.42 + dissolve * 0.85;
      wu.uTrailBend.value = lerp(0.35, 0.72, diveWing) * (1.0 - pose.flankU * 0.65);
      wu.uTrailTwist.value = (0.38 + pose.cradleU * 1.05) * w.spec.orbitDir;
      wu.uSideSwoop.value = diveWing * (Math.sign(_pos.x || 1) * 0.28) + pose.flankU * (-w.spec.flankSide * 0.45);
      wu.uHunch.value = lerp(0.14, 0.36, diveWing) * (1.0 - pose.flankU);
      wu.uArmReach.value = lerp(0.48, 0.92, diveWing) * flightWeight + pose.cradleU * 0.45;
      wu.uArmRaise.value = Easing.outCubic(pose.flankU) * 0.92;
      wu.uTrailVec.value.copy(_trailVec);
      wu.uCurveVec.value.copy(_curveVec);
      wu.uTrailDrop.value = lerp(-0.52, -0.08, diveWing) * flightWeight + pose.cradleU * 0.16 - pose.flankU * 0.32;
      wu.uFireGlow.value = 1.10 * (1.0 - pose.cradleU * 0.48);
      wu.uVioletBoost.value = 1.18 + pose.diveU * 0.40 + pose.cradleU * 0.75;
      wu.uColorCloth.value.copy(wraithClothCol);
      wu.uColorRim.value.copy(wraithRimCol);
      wu.uColorViolet.value.copy(ribVioletCol);
      wu.uColorDark.value.copy(ribDarkCol);
      wu.uSatRim.value.copy(_wraithSatRim);
      wu.uRetintCloth.value.copy(_kWraithCloth);
      wu.uRetintRim.value.copy(_kWraithRim);

      // ---- Sleek Thick Deep Violet-Black Spiralling Ribbon Trails (ramping strongly f13-f19!) ----
      const ribbonRamp = smoothstep(1.22, 1.92, t);
      const ribTrailDur = lerp(0.38, 0.84, ribbonRamp) * lerp(1.0, 0.72, pose.cradleU);
      const ribWidth = lerp(0.42, 0.92, ribbonRamp)
        * lerp(1.0, 1.06, diveWing)
        * lerp(1.0, 0.84, pose.cradleU)
        * lerp(1.0, 0.48, pose.flankU)
        * sc;

      for (let r = 0; r < w.ribbons.length; r++) {
        const rib = w.ribbons[r];
        const sideSign = r === 0 ? -1 : 1;
        for (let k = 0; k <= RIBBON_SEGMENTS; k++) {
          const frac = k / RIBBON_SEGMENTS;
          const sampleT = Math.max(T_WRAITH_RISE + w.spec.riseDelay, t - frac * ribTrailDur);
          this._evalWraithPose(i, sampleT, rib.pts[k]);

          if (pose.flankU > 0.05) {
            // During flanking (f23-f26), tuck dark violet shadows softly behind the cloaks toward the column
            const backSweep = frac * 1.45 * pose.flankU;
            rib.pts[k].x -= w.spec.flankSide * backSweep * 0.78;
            rib.pts[k].y -= (0.48 + frac * 0.56) * sc - Math.sin(frac * Math.PI) * 0.18;
            rib.pts[k].z -= backSweep * 0.52 + (r === 0 ? 0.22 : 0.04);
          } else if (pose.cradleU > 0.12) {
            // During f19 cradle, whip sleek violet-black ribbons gracefully OUTWARD left & right (never behind spirit's head!)
            const archOut = Math.sin(frac * Math.PI * 0.88) * (1.15 + r * 0.42) * pose.cradleU;
            const sideDir = Math.sign(_pos.x || (i % 2 === 0 ? 1 : -1));
            rib.pts[k].x += sideDir * (frac * 2.45 + archOut * 0.55) * pose.cradleU;
            rib.pts[k].y += Math.sin(frac * Math.PI * 0.86) * (0.72 + r * 0.34) * pose.cradleU - frac * 0.22;
            rib.pts[k].z += outZ * frac * 0.52 - 0.18 * pose.cradleU;
          } else {
            // Spiralling vortex ribbons (f12-f16): follow trailing cloth and arch boldly around the outer rim!
            const ptAngle = Math.atan2(rib.pts[k].z, rib.pts[k].x);
            const ptOutX = Math.cos(ptAngle);
            const ptOutZ = Math.sin(ptAngle);
            const sway = Math.sin(t * 5.0 - frac * 4.8 + w.spec.ribbonPhase + r * 2.5) * 0.18 * frac;
            const radFlare = (0.14 + frac * (0.42 + diveWing * 0.96) + (r === 0 ? 0.20 : -0.06) * frac) * sc;
            const vertArc = (r === 0 ? 0.20 : -0.36) * sc * (0.35 + frac * 0.65)
              + Math.sin(frac * Math.PI) * (0.58 * diveWing);
            const headBack = (1.0 - frac) * 0.42 * sc;
            rib.pts[k].x += ptOutX * radFlare - _vHat.x * headBack + sway * sideSign;
            rib.pts[k].y += vertArc - _vHat.y * headBack - (0.30 + frac * 0.44) * sc * (1.0 - diveWing * 0.55);
            rib.pts[k].z += ptOutZ * radFlare - _vHat.z * headBack + Math.cos(t * 4.2 - frac * 4.0 + i) * 0.14 * frac;
          }
        }

        rib.geo.build(rib.pts, {
          width: ribWidth * (r === 0 ? 1.08 : 0.78),
          mode: RibbonMode.BILLBOARD,
          cameraPosition: _camLocal,
          widthProfile: (u) => (0.40 + 0.64 * Math.sin(Math.pow(u, 0.72) * Math.PI)) * (1.0 - u * 0.26)
        });

        rib.mesh.visible = true;
        const ru = rib.mat.uniforms;
        const flankRibTrim = lerp(1.0, 0.58, pose.flankU);
        ru.uOpacity.value = wOpacity * lerp(0.32, 0.98, ribbonRamp) * flankRibTrim;
        ru.uIntensity.value = cfg.ribbonIntensity * (1.0 + diveWing * 0.28 + pose.cradleU * 0.22);
        ru.uDissolve.value = dissolve;
        ru.uColorViolet.value.copy(ribVioletCol);
        ru.uColorDark.value.copy(ribDarkCol);
        ru.uColorTeal.value.copy(wraithRimCol);
        ru.uRetintViolet.value.copy(_kRibbonViolet);
      }
    }

    /* ====================================================================== */
    /* 4. Sonic Floor Shockwave Ring + Distortion (f15-f23)                   */
    /* ====================================================================== */
    if (t >= T_SHOCK_START && t < T_SHOCK_END) {
      const shockU = saturate((t - T_SHOCK_START) / (T_SHOCK_END - T_SHOCK_START));
      const shockR = lerp(1.25, cfg.shockwaveRadius, Easing.outQuad(shockU));
      const shockAlpha = smoothstep(0.0, 0.08, shockU) * (1.0 - smoothstep(0.55, 1.0, shockU));

      this.shockMesh.visible = true;
      const su = this.shockMat.uniforms;
      su.uRadius.value = shockR;
      su.uProgress.value = shockU;
      su.uOpacity.value = shockAlpha * gOp;
      su.uIntensity.value = cfg.shockwaveIntensity * (1.14 - shockU * 0.22);
      su.uColorCore.value.copy(colCore);
      su.uColorTeal.value.copy(colTeal);
      su.uRetintCore.value.copy(_kFireCore);
      su.uRetintTeal.value.copy(_kFireTeal);

      const distStrength = shockAlpha * cfg.distortionStrength * gDistort * (1.0 - shockU * 0.42);
      if (distStrength > 0.005) {
        this.shockDistortMesh.visible = true;
        this.shockDistortMat.uniforms.uRadius.value = shockR;
        this.shockDistortMat.uniforms.uStrength.value = distStrength;
      } else {
        this.shockDistortMesh.visible = false;
      }
    } else {
      this.shockMesh.visible = false;
      this.shockDistortMesh.visible = false;
    }

    /* ====================================================================== */
    /* 5. Vertical Teal Soul Column (f17-f27) & Ascending Spirit (f18-f29)    */
    /* ====================================================================== */
    const spiritRiseU = Easing.outCubic(saturate((t - T_SPIRIT_START) / 1.48));
    const spiritFeetY = lerp(1.05, cfg.spiritHeight, spiritRiseU);

    const colIn = smoothstep(T_COLUMN_START, 2.72, t);
    const colOut = 1.0 - smoothstep(3.92, 4.24, t);
    const colOp = colIn * colOut * gOp;

    if (colOp > 0.004) {
      this.columnCoreMesh.visible = true;
      this.columnCurtainMesh.visible = true;

      const narrowU = smoothstep(3.48, 4.02, t);
      const coreR = lerp(0.32, 0.11, narrowU);
      const curtainR = lerp(1.22, 0.48, narrowU);

      this.columnCoreMesh.scale.set(coreR, 1, coreR);
      this.columnCurtainMesh.scale.set(curtainR, 1, curtainR);
      this.columnCurtainMesh.rotation.y = t * 0.35;

      const uCore = this.columnCoreMat.uniforms;
      uCore.uOpacity.value = colOp;
      uCore.uIntensity.value = 1.12 * cfg.columnIntensity;
      uCore.uTopHeight.value = t >= T_SPIRIT_START ? spiritFeetY + 0.72 : 10.0;
      uCore.uColorCore.value.copy(colCore);
      uCore.uColorTeal.value.copy(colTeal);
      uCore.uRetintTeal.value.copy(_kFireTeal);

      const uCurt = this.columnCurtainMat.uniforms;
      uCurt.uOpacity.value = colOp * (1.0 - narrowU * 0.68);
      uCurt.uIntensity.value = 0.96 * cfg.columnIntensity;
      uCurt.uTopHeight.value = 13.0;
      uCurt.uColorCore.value.copy(colCore);
      uCurt.uColorTeal.value.copy(colTeal);
      uCurt.uRetintTeal.value.copy(_kFireTeal);
    } else {
      this.columnCoreMesh.visible = false;
      this.columnCurtainMesh.visible = false;
    }

    if (t >= T_SPIRIT_START && t < 4.55) {
      const spiritIn = smoothstep(T_SPIRIT_START, T_SPIRIT_START + 0.20, t);
      const spiritDissolve = smoothstep(3.98, 4.46, t);
      const spiritAlpha = spiritIn * (1.0 - smoothstep(4.24, 4.50, t)) * gOp;

      // Exact organic arm spread arc:
      // f19 (2.85): 0.08 (graceful downward) -> f23 (3.45): 0.56 (diagonal open) -> f26 (3.90): 0.92 (exalted wide spread!)
      const armSpread = Easing.inOutCubic(smoothstep(2.78, 3.92, t)) * 0.94;

      this.spiritMesh.visible = spiritAlpha > 0.004;
      this.spiritMesh.position.set(0, spiritFeetY, 0);
      this.spiritMesh.scale.setScalar(cfg.spiritScale * lerp(0.92, 1.04, spiritRiseU));
      this.spiritMesh.rotation.y = Math.sin(t * 1.3) * 0.04;

      const spU = this.spiritMat.uniforms;
      spU.uArmSpread.value = armSpread;
      spU.uOpacity.value = spiritAlpha;
      spU.uIntensity.value = cfg.spiritIntensity * (1.12 - spiritDissolve * 0.28);
      spU.uDissolve.value = spiritDissolve;
      spU.uColorCore.value.copy(getColor(cfg.colorSpiritCore));
      spU.uColorRim.value.copy(getColor(cfg.colorSpiritRim));
      spU.uRetintRim.value.copy(_kSpiritRim);

      // Open graceful crescent energy wisps cradling the ascending spirit (f24-f28, fading cleanly by f29!)
      const tendrilEnv = smoothstep(3.52, 3.78, t) * (1.0 - smoothstep(4.06, 4.42, t));
      this.tendrilMat.uniforms.uOpacity.value = tendrilEnv * gOp;
      this.tendrilMat.uniforms.uColorCore.value.copy(colCore);
      this.tendrilMat.uniforms.uColorTeal.value.copy(colTeal);
      this.tendrilMat.uniforms.uRetintTeal.value.copy(_kFireTeal);

      for (const td of this.tendrils) {
        if (tendrilEnv <= 0.005) {
          td.mesh.visible = false;
          continue;
        }
        const nPts = td.pts.length;
        for (let k = 0; k < nPts; k++) {
          const frac = k / (nPts - 1);
          // Open graceful wing-crescent flaring UPWARD & OUTWARD from spirit's feet toward armpits!
          const arcX = td.side * (0.14 + Math.sin(frac * Math.PI * 0.82) * (0.82 + 0.08 * Math.sin(t * 3.8)));
          const arcY = spiritFeetY + 0.08 + frac * 1.48 * cfg.spiritScale;
          const arcZ = -0.10 + Math.sin(frac * Math.PI + t * 2.0) * 0.14;
          td.pts[k].set(arcX, arcY, arcZ);
        }
        td.geo.build(td.pts, {
          width: 0.068,
          mode: RibbonMode.BILLBOARD,
          cameraPosition: _camLocal,
          widthProfile: (u) => Math.sin(u * Math.PI)
        });
        td.mesh.visible = true;
      }
    } else {
      this.spiritMesh.visible = false;
      for (const td of this.tendrils) td.mesh.visible = false;
    }

    /* ====================================================================== */
    /* 5b. Training Dummy Reactions: Wraith Rim Flares, Drain/Sag & Spirits   */
    /* ====================================================================== */
    this._syncDummies(t, spiritFeetY, colCore, colTeal, colBlue, lingerFade);

    /* ====================================================================== */
    /* 6. Rising Soul Motes, Cold Blue Grave Embers & Violet Dispersion Smoke */
    /* ====================================================================== */
    if (t >= 3.25 && t < this.duration) {
      this.soulMoteMesh.visible = true;
      const moteIn = smoothstep(3.25, 3.70, t);
      const u = this.soulMoteMat.uniforms;
      u.uAge.value = t - 3.25;
      u.uOpacity.value = moteIn * lingerFade * gOp;
      u.uIntensity.value = 1.24 * cfg.emberIntensity;
      u.uSizeScale.value = settings.global.particleSize;
      u.uColorCore.value.copy(colCore);
      u.uColorMid.value.copy(colBlue);
      u.uRetintMid.value.copy(_kEmberBlue);
    } else {
      this.soulMoteMesh.visible = false;
    }

    if (t >= 0.65 && t < this.duration) {
      this.emberSparkMesh.visible = true;
      const sparkIn = smoothstep(0.65, 1.05, t);
      const u = this.emberSparkMat.uniforms;
      u.uAge.value = t - 0.65;
      u.uOpacity.value = sparkIn * lingerFade * gOp * lerp(0.45, 0.95, blueShift);
      u.uIntensity.value = lerp(0.85, 1.22, blueShift) * cfg.emberIntensity;
      u.uSizeScale.value = settings.global.particleSize * lerp(0.74, 1.05, blueShift);
      u.uColorCore.value.copy(colCore);
      u.uColorMid.value.copy(colTeal).lerp(colBlue, blueShift);
      u.uRetintMid.value.copy(blueShift >= 0.5 ? _kEmberBlue : _kFireTeal);
    } else {
      this.emberSparkMesh.visible = false;
    }

    if (t >= T_DISPERSE_START - 0.08 && t < 5.4) {
      this.violetSmokeMesh.visible = true;
      const u = this.violetSmokeMat.uniforms;
      u.uAge.value = t - (T_DISPERSE_START - 0.08);
      u.uOpacity.value = smoothstep(T_DISPERSE_START - 0.08, T_DISPERSE_START + 0.16, t) * 0.44 * gOp;
      u.uIntensity.value = 0.62 * cfg.ribbonIntensity;
      u.uSizeScale.value = settings.global.particleSize * 0.68;
      u.uColorCore.value.copy(ribVioletCol);
      u.uColorMid.value.copy(ribDarkCol);
      u.uRetintMid.value.copy(_kRibbonViolet);
    } else {
      this.violetSmokeMesh.visible = false;
    }

    /* ====================================================================== */
    /* 7. Dynamic Arena Point Lights (saturated teal fire -> dim at f29!)     */
    /* ====================================================================== */
    if (this.light) {
      // Positioned forward/mid-low to bathe floor & dummies smoothly without head or floor specular hotspot!
      const fireLight = fireGrow * lerp(1.0, 0.12, smoothstep(3.82, 4.34, t)) * (1.0 - smoothstep(4.65, 6.20, t));
      const peakSurge = smoothstep(2.20, 2.70, t) * (1.0 - smoothstep(3.55, 4.05, t));
      const l1Int = (fireLight * 2.2 + peakSurge * 0.50) * cfg.lightIntensity;
      _lightPos1.set(this.centre.x, 1.15, this.centre.z + 1.15);
      _lightCol1.copy(_runeTeal).lerp(colBlue, blueShift);
      this.ctx.lights.set(this.light, _lightPos1, _lightCol1, l1Int, 10.5, dt);
    }

    if (this.upperLight) {
      const upperEnv = smoothstep(2.50, 2.95, t) * (1.0 - smoothstep(3.95, 4.35, t));
      const l2Int = upperEnv * 2.4 * cfg.lightIntensity;
      _lightPos2.set(this.centre.x, 3.0, this.centre.z + 0.3);
      _lightCol2.copy(_runeTeal).lerp(colCore, 0.18);
      this.ctx.lights.set(this.upperLight, _lightPos2, _lightCol2, l2Int, 9.5, dt);
    }
  }

  _syncDummies(t, spiritFeetY, colCore, colTeal, colBlue, lingerFade) {
    const dummies = this.ctx.dummies;
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const names = dummies?.names ?? DUMMY_NAMES;
    const fireLightAmt = smoothstep(0.12, 0.55, t) * (1.0 - smoothstep(3.85, 4.45, t));

    /* ---- 1. Per-dummy wraith sweep rim flares, pale soul drain & sag slump ---- */
    if (dummies?.setStatus) {
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const pullStagger = i * 0.055;
        const tPull0 = T_PULL_START + pullStagger;

        // Pale desaturated 'drain' builds during soul pull (f18-f26), recovers slowly over ~1.5 s
        // Capped at 0.80 with cooler #7ea4aa to keep floor base grounded (Dummies.js applies drain to darkMat too)
        const drainIn = smoothstep(tPull0, tPull0 + 0.58, t);
        const drainOut = 1.0 - smoothstep(T_DRAIN_RECOVER_START, T_DRAIN_RECOVER_END, t);
        const drainAmt = drainIn * drainOut * 0.80;

        // Lifeless slumped sag peaks during drain and recovers slowly over ~1.5 s
        const sagIn = smoothstep(tPull0 + 0.08, tPull0 + 0.72, t);
        const sagOut = 1.0 - smoothstep(T_DRAIN_RECOVER_START + 0.04, T_DRAIN_RECOVER_END + 0.06, t);
        const sagAmt = sagIn * sagOut * 0.96;

        // Crisp teal rim flare right as a wraith sweeps past THIS dummy
        let wraithFlare = 0.0;
        const passes = this._wraithPasses[name] ?? [];
        for (let p = 0; p < passes.length; p++) {
          const dtP = t - passes[p].time;
          if (Math.abs(dtP) < 0.45) {
            const g = Math.exp(-(dtP * dtP) / (2.0 * 0.115 * 0.115)) * passes[p].prox;
            if (g > wraithFlare) wraithFlare = g;
          }
        }
        wraithFlare = clamp01(wraithFlare);

        const tintAmt = clamp01(fireLightAmt * 0.16 * (1.0 - drainAmt * 0.85) + wraithFlare * 0.24);
        if (tintAmt > 0.004) {
          dummies.setTint(name, _dummyTeal, tintAmt);
        } else {
          dummies.setTint(name, null, 0);
        }

        const rimColorMix = clamp01(fireLightAmt * 0.85 + wraithFlare);
        _dummyRimCol.copy(_dummyBaseRim).lerp(_dummyTeal, rimColorMix);
        const rimIntensity = lerp(1.55, 2.05, fireLightAmt) * lerp(1.0, 0.72, drainAmt) + wraithFlare * 1.48;
        dummies.setRim(name, _dummyRimCol, rimIntensity);

        dummies.setStatus(name, 'drain', drainAmt, { color: _dummyDrainCol });
        dummies.setSag(name, sagAmt);
      }

      // Sync dummy physics/sag transforms before sampling live getWorldPosition for pulled spirits
      dummies.update(t);
    }

    /* ---- 2. Pull a pale translucent spirit copy out of EACH of the 3 dummies (f18-f27) ---- */
    for (let i = 0; i < this.dummySpirits.length; i++) {
      const ds = this.dummySpirits[i];
      const tPull0 = T_PULL_START + ds.index * 0.055;
      const uPull = saturate((t - tPull0) / PULL_DURATION);
      const dissolve = smoothstep(3.74 + ds.index * 0.04, 4.22 + ds.index * 0.04, t);
      const emerge = smoothstep(0.0, 0.12, uPull);
      const mergeFade = 1.0 - smoothstep(0.86, 1.0, uPull) * 0.55;
      const dissolveFade = 1.0 - smoothstep(0.76, 1.0, dissolve);
      const spAlpha = emerge * mergeFade * dissolveFade * 0.72 * gOp;

      if (t >= tPull0 && spAlpha > 0.008 && dummies?.getWorldPosition) {
        dummies.getWorldPosition(ds.name, _dummyPos, 0.56);
        _arcP0.copy(_dummyPos).sub(this.centre);

        const dist = Math.hypot(_arcP0.x, _arcP0.z) || DUMMY_RING_RADIUS;
        const rx = _arcP0.x / dist;
        const rz = _arcP0.z / dist;
        const tx = -rz;
        const tz = rx;
        const dummyAng = Math.atan2(_arcP0.z, _arcP0.x);

        // Sweeping upward-curved vortex arc clearing the soul-fire ring & merging into the soul column
        _arcP1.set(
          _arcP0.x * 0.54 + tx * 0.85,
          _arcP0.y + 1.65,
          _arcP0.z * 0.54 + tz * 0.85
        );
        const mergeAng = dummyAng + 0.65;
        _arcP2.set(
          Math.cos(mergeAng) * 0.26,
          spiritFeetY + 0.12,
          Math.sin(mergeAng) * 0.26
        );

        const s = Easing.inOutQuad(uPull);
        const om = 1.0 - s;
        _arcPos.set(
          om * om * _arcP0.x + 2 * om * s * _arcP1.x + s * s * _arcP2.x,
          om * om * _arcP0.y + 2 * om * s * _arcP1.y + s * s * _arcP2.y,
          om * om * _arcP0.z + 2 * om * s * _arcP1.z + s * s * _arcP2.z
        );
        _arcTan.set(
          2 * om * (_arcP1.x - _arcP0.x) + 2 * s * (_arcP2.x - _arcP1.x),
          2 * om * (_arcP1.y - _arcP0.y) + 2 * s * (_arcP2.y - _arcP1.y),
          2 * om * (_arcP1.z - _arcP0.z) + 2 * s * (_arcP2.z - _arcP1.z)
        );
        if (_arcTan.lengthSq() > 1e-6) _arcTan.normalize();
        else _arcTan.set(-rx, 0.35, -rz).normalize();

        ds.mesh.visible = true;
        ds.mesh.position.copy(_arcPos);
        const spScale = lerp(1.02, 0.72, smoothstep(0.66, 1.0, uPull)) * cfg.spiritScale * 0.90;
        ds.mesh.scale.setScalar(spScale);

        // Upright peel at dummy -> graceful 30-deg lean into streaming arc -> upright merge into column
        const leanSin = Math.sin(uPull * Math.PI) * 0.54;
        const leanCos = Math.sqrt(Math.max(0.01, 1.0 - leanSin * leanSin));
        _yAxis.set(
          _arcTan.x * leanSin,
          leanCos + _arcTan.y * leanSin * 0.45,
          _arcTan.z * leanSin
        );
        if (_yAxis.lengthSq() < 1e-6) _yAxis.copy(_worldUp);
        else _yAxis.normalize();

        _fwdDesired.set(-_arcPos.x, 0.15, -_arcPos.z);
        if (_fwdDesired.lengthSq() < 1e-5) _fwdDesired.set(-rx, 0.15, -rz);
        _fwdDesired.normalize();
        if (Math.abs(_yAxis.dot(_fwdDesired)) > 0.92) {
          _fwdDesired.set(tx, 0.0, tz).normalize();
        }
        _xAxis.crossVectors(_yAxis, _fwdDesired).normalize();
        _zAxis.crossVectors(_xAxis, _yAxis).normalize();
        _basisMat.makeBasis(_xAxis, _yAxis, _zAxis);
        ds.mesh.quaternion.setFromRotationMatrix(_basisMat);

        const spU = ds.mat.uniforms;
        spU.uArmSpread.value = lerp(0.14, 0.78, Easing.outQuad(uPull));
        spU.uOpacity.value = spAlpha;
        spU.uIntensity.value = 0.86 * cfg.spiritIntensity * (1.04 - dissolve * 0.26);
        spU.uDissolve.value = dissolve;
        retintColor(spU.uColorCore.value, _defDummySpiritCore, _kSpiritCore);
        retintColor(spU.uColorRim.value, _defDummySpiritRim, _kSpiritRim);
        spU.uRetintRim.value.copy(_kSpiritRim);

        // Glowing soul-stream ribbon trailing behind the spirit copy (detaches from dummy as spirit merges)
        const streamEnv = smoothstep(0.03, 0.16, uPull)
          * (1.0 - smoothstep(0.66, 0.88, uPull))
          * (1.0 - dissolve)
          * 0.58 * gOp;

        if (streamEnv > 0.006 && s > 0.04) {
          dummies.getWorldPosition(ds.name, _dummyPos, 1.14);
          const chestYOffset = (_dummyPos.y - this.centre.y) - _arcP0.y;
          const sStart = smoothstep(0.45, 0.88, s) * 0.42;
          const nPts = ds.streamPts.length;
          for (let k = 0; k < nPts; k++) {
            const frac = k / (nPts - 1);
            const sk = lerp(sStart, s, frac);
            const omk = 1.0 - sk;
            const wave = Math.sin(frac * 7.5 - t * 5.2 + ds.index * 2.1) * 0.11 * Math.sin(frac * Math.PI);
            const yShift = lerp(chestYOffset, 0.92 * spScale, sk / Math.max(s, 0.01));
            ds.streamPts[k].set(
              omk * omk * _arcP0.x + 2 * omk * sk * _arcP1.x + sk * sk * _arcP2.x + tx * wave,
              omk * omk * _arcP0.y + 2 * omk * sk * _arcP1.y + sk * sk * _arcP2.y + yShift,
              omk * omk * _arcP0.z + 2 * omk * sk * _arcP1.z + sk * sk * _arcP2.z + tz * wave
            );
          }
          ds.streamGeo.build(ds.streamPts, {
            width: 0.22,
            mode: RibbonMode.BILLBOARD,
            cameraPosition: _camLocal,
            widthProfile: (u) => Math.sin(u * Math.PI) * (0.55 + 0.45 * u)
          });
          ds.streamMesh.visible = true;
          ds.streamMat.uniforms.uOpacity.value = streamEnv;
          ds.streamMat.uniforms.uColorCore.value.copy(colCore);
          ds.streamMat.uniforms.uColorTeal.value.copy(colTeal);
          ds.streamMat.uniforms.uRetintTeal.value.copy(_kFireTeal);
        } else {
          ds.streamMesh.visible = false;
        }
      } else {
        ds.mesh.visible = false;
        ds.streamMesh.visible = false;
      }
    }

    /* ---- 3. Rising blue soul motes bursting where the 3 dummy spirits dissolve (f26-f29) ---- */
    if (t >= 3.76 && t < this.duration) {
      this.dummySpiritMoteMesh.visible = true;
      const u = this.dummySpiritMoteMat.uniforms;
      u.uAge.value = t - 3.76;
      u.uOpacity.value = smoothstep(3.76, 3.98, t) * lingerFade * gOp;
      u.uIntensity.value = 1.24 * cfg.emberIntensity;
      u.uSizeScale.value = settings.global.particleSize;
      u.uColorCore.value.copy(colCore);
      u.uColorMid.value.copy(colBlue);
      u.uRetintMid.value.copy(_kEmberBlue);
    } else {
      this.dummySpiritMoteMesh.visible = false;
    }
  }

  dispose() {
    this.floorGlowGeo.dispose();
    this.floorGlowMat.dispose();
    this.shockGeo.dispose();
    this.shockMat.dispose();
    this.shockDistortMat.dispose();
    this.ringFireGeo.dispose();
    this.ringFireMat.dispose();
    this.coreFireGeo.dispose();
    this.coreFireMat.dispose();
    this.wraithGeo.dispose();
    for (const w of this.wraiths) {
      w.mat.dispose();
      for (const rib of w.ribbons) {
        rib.geo.dispose();
        rib.mat.dispose();
      }
    }
    this.columnGeo.dispose();
    this.columnCoreMat.dispose();
    this.columnCurtainMat.dispose();
    this.spiritGeo.dispose();
    this.spiritMat.dispose();
    this.tendrilMat.dispose();
    for (const td of this.tendrils) td.geo.dispose();
    for (const ds of this.dummySpirits) {
      ds.mat.dispose();
      ds.streamGeo.dispose();
      ds.streamMat.dispose();
    }
    this._dummySpiritMotes.geo.dispose();
    this.dummySpiritMoteMat.dispose();
    this._soulMotes.geo.dispose();
    this.soulMoteMat.dispose();
    this._emberSparks.geo.dispose();
    this.emberSparkMat.dispose();
    this._violetSmoke.geo.dispose();
    this.violetSmokeMat.dispose();
    super.dispose();
  }
}
