import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { settings } from '../../config/settings.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { getColor } from '../../utils/color.js';
import { rng } from '../../utils/rng.js';
import { getModel } from '../../loaders/ModelCache.js';
import {
  buildAnalyticInstancedGeometry,
  buildBaseCollarGeometry,
  buildDjinnEyesGeometry,
  buildDjinnForearmFistGeometry,
  buildDjinnHeadGeometry,
  buildDjinnRockGeometry,
  buildDjinnTorsoGeometry,
  buildDjinnUpperArmGeometry,
  buildFloorQuad,
  buildGoldSpiralRibbonGeometry,
  buildImpactSplashGeometry,
  buildSandHeapGeometry,
  buildSandStreamsGeometry,
  buildVortexFunnelGeometry,
  prepareDjinnPartsFromGLTF
} from '../../materials/shots/djinn/DjinnGeometry.js';
import {
  createDjinnBodyMaterial,
  createDustCloudMaterial,
  createEyeSlitMaterial,
  createFloorCracksMaterial,
  createFloorGlowMaterial,
  createFunnelMaterial,
  createGoldRibbonMaterial,
  createImpactSplashMaterial,
  createRockDebrisMaterial,
  createSandHeapMaterial,
  createSandStreamMaterial,
  createShockwaveRingMaterial,
  createSparkCloudMaterial
} from '../../materials/shots/djinn/DjinnMaterials.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)               */
/* -------------------------------------------------------------------------- */
const T_EMERGE_START  = 0.88; // f06: djinn begins emerging inside vortex
const T_EMERGE_FULL   = 1.44; // before f10 (1.50): full muscular torso, head & raised arms visible!
const T_WINDUP_PEAK   = 2.15; // f14-15: fists held high at very top of frame
const T_SLAM_START    = 2.22; // f15: violent downward smash sweep starts
const T_SLAM_IMPACT   = 2.36; // right before f16 (2.40): BOTH FISTS SLAM THE FLOOR!
const T_CRUMBLE_START = 3.22; // f21-22: thick dark sand curtains pour down chest & face
const T_COLLAPSE_END  = 4.40; // f29 (4.35): collapsed into central dark sand dune + golden spark plume
const T_LINGER_FADE   = 4.60; // cracks & dust haze linger and cool over ~1.7 s
const TOTAL_DURATION  = 6.50;
const DUMMY_SHOCK_HIT_RADIUS = 4.35; // shockwave leading lip reaches the front of the r=4.95 dummies

const ARM_L1 = 1.06;
const ARM_L2 = 1.08;

const ROCK_COUNT = 26;
const DUST_OUTER_COUNT = 50;
const DUST_DARK_COLLAR_COUNT = 28;
const DUST_BASE_SWIRL_COUNT = 24;
const SWIRL_SPARK_COUNT = 120;
const TRAIL_SPARK_COUNT = 140;
const IMPACT_SPARK_COUNT = 130;
const EMBER_FIELD_COUNT = 190;

const _vA = new Vector3();
const _vB = new Vector3();
const _vC = new Vector3();
const _shoulderW = new Vector3();
const _targetW = new Vector3();
const _poleW = new Vector3();
const _elbowW = new Vector3();
const _dir1 = new Vector3();
const _dir2 = new Vector3();
const _negY = new Vector3(0, -1, 0);
const _invQuat = new Quaternion();
const _worldQuat1 = new Quaternion();
const _worldQuat2 = new Quaternion();
const _parentQuat = new Quaternion();
const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _euler = new Euler();
const _scale = new Vector3();
const _zeroMat = new Matrix4().makeScale(0, 0, 0);
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightCol1 = new Color();
const _lightCol2 = new Color();
const _flashCol = new Color('#ffeaad');
const _goldCol = new Color('#f5b23a');
const _dummyRimCol = new Color('#3fd8ff');
const _dummyWarmRimCol = new Color('#f2b458');
const _dummyPullDir = new Vector3();

function solveArmIK(waistPivot, shoulderGroup, elbowGroup, targetW, poleW, L1, L2) {
  waistPivot.updateMatrixWorld(true);
  shoulderGroup.getWorldPosition(_shoulderW);
  waistPivot.getWorldQuaternion(_parentQuat);

  _vA.subVectors(targetW, _shoulderW);
  let dist = _vA.length();
  const minDist = Math.abs(L1 - L2) + 0.08;
  const maxDist = L1 + L2 - 0.02;
  if (dist < 1e-4) {
    _vA.set(0, -1, 0);
    dist = minDist;
  } else {
    _vA.multiplyScalar(1 / dist);
  }
  const clampedDist = clamp(dist, minDist, maxDist);

  const along = (L1 * L1 + clampedDist * clampedDist - L2 * L2) / (2 * clampedDist);
  const perp = Math.sqrt(Math.max(0, L1 * L1 - along * along));

  _vB.subVectors(poleW, _shoulderW);
  _vB.addScaledVector(_vA, -_vB.dot(_vA));
  if (_vB.lengthSq() < 1e-6) {
    _vB.set(0, 0, -1);
  } else {
    _vB.normalize();
  }

  _elbowW.copy(_shoulderW).addScaledVector(_vA, along).addScaledVector(_vB, perp);

  _dir1.subVectors(_elbowW, _shoulderW).normalize();
  _worldQuat1.setFromUnitVectors(_negY, _dir1);
  _invQuat.copy(_parentQuat).invert();
  shoulderGroup.quaternion.copy(_invQuat).multiply(_worldQuat1);

  _vC.copy(_shoulderW).addScaledVector(_vA, clampedDist);
  _dir2.subVectors(_vC, _elbowW).normalize();
  _worldQuat2.setFromUnitVectors(_negY, _dir2);
  _invQuat.copy(_worldQuat1).invert();
  elbowGroup.quaternion.copy(_invQuat).multiply(_worldQuat2);
}

/**
 * 06 — Sand Djinn.
 */
export class DjinnAbility extends ShotAbility {
  constructor(context) {
    super('djinn', context, TOTAL_DURATION);
  }

  createShaders() {
    this.root = new Group();
    this.root.name = 'DjinnRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- 1. Floor Effects ---- */
    this.floorGlowGeo = buildFloorQuad(9.6);
    this.floorGlowMat = createFloorGlowMaterial();
    this.floorGlowMesh = new Mesh(this.floorGlowGeo, this.floorGlowMat);
    this.floorGlowMesh.position.y = 0.024;
    this.floorGlowMesh.layers.set(LAYER.VFX);
    this.floorGlowMesh.renderOrder = 6;
    this.floorGlowMesh.frustumCulled = false;
    this.root.add(this.floorGlowMesh);

    this.floorCracksGeo = buildFloorQuad(13.2);
    this.floorCracksMat = createFloorCracksMaterial();
    this.floorCracksMesh = new Mesh(this.floorCracksGeo, this.floorCracksMat);
    this.floorCracksMesh.position.y = 0.030;
    this.floorCracksMesh.layers.set(LAYER.VFX);
    this.floorCracksMesh.renderOrder = 8;
    this.floorCracksMesh.frustumCulled = false;
    this.root.add(this.floorCracksMesh);

    this.shockwaveGeo = buildFloorQuad(18.0);
    this.shockwaveMat = createShockwaveRingMaterial();
    this.shockwaveMesh = new Mesh(this.shockwaveGeo, this.shockwaveMat);
    this.shockwaveMesh.position.y = 0.038;
    this.shockwaveMesh.layers.set(LAYER.VFX);
    this.shockwaveMesh.renderOrder = 9;
    this.shockwaveMesh.frustumCulled = false;
    this.root.add(this.shockwaveMesh);

    /* ---- 2. Stacked Dark Sand Dust Devil Funnel + Floor Vortex Collar ---- */
    this.funnelGroup = new Group();
    this.funnelGroup.layers.set(LAYER.VFX);
    this.root.add(this.funnelGroup);

    const funnelSpecs = [
      { rBot: 0.36, rMid: 0.52, rTop: 1.18, flarePow: 2.05, swayAmp: 0.08, seed: 0.2, swirl: 5.4, twist: 2.8, dark: 0.85, order: 11 },
      { rBot: 0.52, rMid: 0.72, rTop: 1.65, flarePow: 2.25, swayAmp: 0.12, seed: 1.7, swirl: 4.5, twist: 2.2, dark: 0.68, order: 12 },
      { rBot: 0.72, rMid: 0.94, rTop: 2.15, flarePow: 2.45, swayAmp: 0.16, seed: 3.4, swirl: 3.6, twist: 1.7, dark: 0.45, order: 13 }
    ];
    this.funnelGeos = [];
    this.funnelMats = [];
    this.funnelMeshes = [];
    for (const fs of funnelSpecs) {
      const geo = buildVortexFunnelGeometry(fs);
      const mat = createFunnelMaterial({
        layerSeed: fs.seed,
        swirlSpeed: fs.swirl,
        twistSpeed: fs.twist,
        darkness: fs.dark
      });
      const mesh = new Mesh(geo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = fs.order;
      mesh.frustumCulled = false;
      this.funnelGroup.add(mesh);
      this.funnelGeos.push(geo);
      this.funnelMats.push(mat);
      this.funnelMeshes.push(mesh);
    }

    this.baseCollarGeo = buildBaseCollarGeometry();
    this.baseCollarMat = createFunnelMaterial({
      layerSeed: 5.1,
      swirlSpeed: 4.8,
      twistSpeed: 1.6,
      darkness: 0.82
    });
    this.baseCollarMesh = new Mesh(this.baseCollarGeo, this.baseCollarMat);
    this.baseCollarMesh.layers.set(LAYER.VFX);
    this.baseCollarMesh.renderOrder = 11;
    this.baseCollarMesh.frustumCulled = false;
    this.root.add(this.baseCollarMesh);

    // Billowing dark swirling sand base puffs hugging floor around funnel/waist (f00-f15!)
    this._dustBaseSwirl = buildAnalyticInstancedGeometry(DUST_BASE_SWIRL_COUNT);
    this.dustBaseSwirlMat = createDustCloudMaterial({ darkWeight: 0.85, swirlRate: -1.65 });
    this.dustBaseSwirlMesh = new Mesh(this._dustBaseSwirl.geo, this.dustBaseSwirlMat);
    this.dustBaseSwirlMesh.layers.set(LAYER.VFX);
    this.dustBaseSwirlMesh.renderOrder = 12;
    this.dustBaseSwirlMesh.frustumCulled = false;
    this.root.add(this.dustBaseSwirlMesh);

    /* ---- 3. Additive Gold Swirl Spiral Ribbons ---- */
    this.ribbonGroup = new Group();
    this.ribbonGroup.layers.set(LAYER.VFX);
    this.root.add(this.ribbonGroup);

    const ribbonSpecs = [
      { turns: 1.60, yStart: 0.14, yEnd: 1.12, rStart: 1.44, rMid: 0.92, rEnd: 1.24, width: 0.21, phase: 0.0 },
      { turns: 1.48, yStart: 0.45, yEnd: 1.85, rStart: 1.15, rMid: 0.96, rEnd: 1.45, width: 0.18, phase: 2.1 },
      { turns: 1.22, yStart: 0.88, yEnd: 2.32, rStart: 1.02, rMid: 1.32, rEnd: 1.62, width: 0.15, phase: 4.3 }
    ];
    this.ribbonGeos = [];
    this.ribbonMats = [];
    this.ribbonMeshes = [];
    for (let i = 0; i < ribbonSpecs.length; i++) {
      const geo = buildGoldSpiralRibbonGeometry(ribbonSpecs[i]);
      const mat = createGoldRibbonMaterial(i * 1.37 + 0.25);
      const mesh = new Mesh(geo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 14;
      mesh.frustumCulled = false;
      this.ribbonGroup.add(mesh);
      this.ribbonGeos.push(geo);
      this.ribbonMats.push(mat);
      this.ribbonMeshes.push(mesh);
    }

    /* ---- 4. Sculpted Sand Djinn Rig (Blender GLB with procedural fallback) ---- */
    const glbParts = prepareDjinnPartsFromGLTF(getModel('djinn/djinn'));
    this._usingGlbBody = Boolean(glbParts);

    this.djinnRoot = new Group();
    this.djinnRoot.name = 'SandDjinnBody';
    this.djinnRoot.layers.set(LAYER.VFX);
    this.root.add(this.djinnRoot);

    this.bodyMat = createDjinnBodyMaterial();
    this.eyeMat = createEyeSlitMaterial();

    this.waistPivot = new Group();
    this.waistPivot.position.set(0, 1.05, 0);
    this.djinnRoot.add(this.waistPivot);

    this.torsoGeo = glbParts ? glbParts.torsoHeadGeo : buildDjinnTorsoGeometry();
    this.torsoMesh = new Mesh(this.torsoGeo, this.bodyMat);
    this.torsoMesh.layers.set(LAYER.VFX);
    this.torsoMesh.renderOrder = 10;
    this.torsoMesh.frustumCulled = false;
    this.waistPivot.add(this.torsoMesh);

    // Head nestled firmly into sloping muscular trapezius (merged in GLB, separate in procedural fallback)
    this.headPivot = new Group();
    this.headPivot.position.set(0, 2.24, 0.08);
    this.waistPivot.add(this.headPivot);

    if (glbParts) {
      this.headGeo = null;
      this.headMesh = null;
      this.eyesGeo = glbParts.eyesGeo;
    } else {
      this.headGeo = buildDjinnHeadGeometry();
      this.headMesh = new Mesh(this.headGeo, this.bodyMat);
      this.headMesh.layers.set(LAYER.VFX);
      this.headMesh.renderOrder = 10;
      this.headMesh.frustumCulled = false;
      this.headPivot.add(this.headMesh);
      this.eyesGeo = buildDjinnEyesGeometry();
    }

    this.eyesMesh = new Mesh(this.eyesGeo, this.eyeMat);
    this.eyesMesh.layers.set(LAYER.VFX);
    this.eyesMesh.renderOrder = 15;
    this.eyesMesh.frustumCulled = false;
    (glbParts ? this.waistPivot : this.headPivot).add(this.eyesMesh);

    this.upperArmGeoL = glbParts ? glbParts.upperArmGeoL : buildDjinnUpperArmGeometry(ARM_L1, -1);
    this.upperArmGeoR = glbParts ? glbParts.upperArmGeoR : buildDjinnUpperArmGeometry(ARM_L1, +1);
    this.forearmGeoL = glbParts ? glbParts.forearmGeoL : buildDjinnForearmFistGeometry(ARM_L2, -1);
    this.forearmGeoR = glbParts ? glbParts.forearmGeoR : buildDjinnForearmFistGeometry(ARM_L2, +1);

    // Shoulders tucked slightly closer to chest so deltoids merge organically with traps & pecs!
    this.shoulderL = new Group();
    this.shoulderL.position.set(-0.88, 1.76, 0.02);
    this.waistPivot.add(this.shoulderL);

    this.upperArmMeshL = new Mesh(this.upperArmGeoL, this.bodyMat);
    this.upperArmMeshL.layers.set(LAYER.VFX);
    this.upperArmMeshL.renderOrder = 10;
    this.upperArmMeshL.frustumCulled = false;
    this.shoulderL.add(this.upperArmMeshL);

    this.elbowL = new Group();
    this.elbowL.position.set(0, -ARM_L1, 0);
    this.shoulderL.add(this.elbowL);

    this.forearmMeshL = new Mesh(this.forearmGeoL, this.bodyMat);
    this.forearmMeshL.layers.set(LAYER.VFX);
    this.forearmMeshL.renderOrder = 10;
    this.forearmMeshL.frustumCulled = false;
    this.elbowL.add(this.forearmMeshL);

    this.shoulderR = new Group();
    this.shoulderR.position.set(+0.88, 1.76, 0.02);
    this.waistPivot.add(this.shoulderR);

    this.upperArmMeshR = new Mesh(this.upperArmGeoR, this.bodyMat);
    this.upperArmMeshR.layers.set(LAYER.VFX);
    this.upperArmMeshR.renderOrder = 10;
    this.upperArmMeshR.frustumCulled = false;
    this.shoulderR.add(this.upperArmMeshR);

    this.elbowR = new Group();
    this.elbowR.position.set(0, -ARM_L1, 0);
    this.shoulderR.add(this.elbowR);

    this.forearmMeshR = new Mesh(this.forearmGeoR, this.bodyMat);
    this.forearmMeshR.layers.set(LAYER.VFX);
    this.forearmMeshR.renderOrder = 10;
    this.forearmMeshR.frustumCulled = false;
    this.elbowR.add(this.forearmMeshR);

    /* ---- 5. Impact Radial Starburst Splash Crown ---- */
    this.impactSplashGeo = buildImpactSplashGeometry(30);
    this.impactSplashMat = createImpactSplashMaterial();
    this.impactSplashMesh = new Mesh(this.impactSplashGeo, this.impactSplashMat);
    this.impactSplashMesh.layers.set(LAYER.VFX);
    this.impactSplashMesh.renderOrder = 15;
    this.impactSplashMesh.frustumCulled = false;
    this.root.add(this.impactSplashMesh);

    /* ---- 6. Crumble Falling Dark Sand Streams + Central Sand Mound ---- */
    this.sandStreamsGeo = buildSandStreamsGeometry();
    this.sandStreamsMat = createSandStreamMaterial();
    this.sandStreamsMesh = new Mesh(this.sandStreamsGeo, this.sandStreamsMat);
    this.sandStreamsMesh.layers.set(LAYER.VFX);
    this.sandStreamsMesh.renderOrder = 13;
    this.sandStreamsMesh.frustumCulled = false;
    this.root.add(this.sandStreamsMesh);

    this.sandHeapGeo = buildSandHeapGeometry();
    this.sandHeapMat = createSandHeapMaterial();
    this.sandHeapMesh = new Mesh(this.sandHeapGeo, this.sandHeapMat);
    this.sandHeapMesh.layers.set(LAYER.VFX);
    this.sandHeapMesh.renderOrder = 12;
    this.sandHeapMesh.frustumCulled = false;
    this.root.add(this.sandHeapMesh);

    /* ---- 7. Flying Dark Rock Debris Chunks ---- */
    this.rockGeo = buildDjinnRockGeometry();
    this.rockMat = createRockDebrisMaterial();
    this.rockMesh = new InstancedMesh(this.rockGeo, this.rockMat, ROCK_COUNT);
    this.rockMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.rockMesh.layers.set(LAYER.VFX);
    this.rockMesh.renderOrder = 14;
    this.rockMesh.frustumCulled = false;
    this.root.add(this.rockMesh);

    this._rockSpecs = [];
    for (let i = 0; i < ROCK_COUNT; i++) {
      this._rockSpecs.push({
        x0: 0, y0: 0, z0: 0,
        vx: 0, vy: 0, vz: 0,
        rx: 0, ry: 0, rz: 0,
        spinX: 0, spinY: 0, spinZ: 0,
        sx: 0.16, sy: 0.12, sz: 0.14,
        delay: 0
      });
    }

    /* ---- 8. Billowing Warm-Taupe Dust Clouds + Dark Slam Splash Collar ---- */
    this._dustOuter = buildAnalyticInstancedGeometry(DUST_OUTER_COUNT);
    this.dustOuterMat = createDustCloudMaterial({ darkWeight: 0.0 });
    this.dustOuterMesh = new Mesh(this._dustOuter.geo, this.dustOuterMat);
    this.dustOuterMesh.layers.set(LAYER.VFX);
    this.dustOuterMesh.renderOrder = 13;
    this.dustOuterMesh.frustumCulled = false;
    this.root.add(this.dustOuterMesh);

    this._dustCollar = buildAnalyticInstancedGeometry(DUST_DARK_COLLAR_COUNT);
    this.dustCollarMat = createDustCloudMaterial({ darkWeight: 0.88 });
    this.dustCollarMesh = new Mesh(this._dustCollar.geo, this.dustCollarMat);
    this.dustCollarMesh.layers.set(LAYER.VFX);
    this.dustCollarMesh.renderOrder = 14;
    this.dustCollarMesh.frustumCulled = false;
    this.root.add(this.dustCollarMesh);

    /* ---- 9. Analytic Gold Sparks ---- */
    this._swirlSparks = buildAnalyticInstancedGeometry(SWIRL_SPARK_COUNT);
    this.swirlSparkMat = createSparkCloudMaterial({
      gravity: 0.22,
      drag: 0.35,
      stretch: 0.15,
      riseMode: 1.0,
      swirlRate: 2.35
    });
    this.swirlSparkMesh = new Mesh(this._swirlSparks.geo, this.swirlSparkMat);
    this.swirlSparkMesh.layers.set(LAYER.VFX);
    this.swirlSparkMesh.renderOrder = 16;
    this.swirlSparkMesh.frustumCulled = false;
    this.root.add(this.swirlSparkMesh);

    this._trailSparks = buildAnalyticInstancedGeometry(TRAIL_SPARK_COUNT);
    this.trailSparkMat = createSparkCloudMaterial({
      gravity: -0.14,
      drag: 0.4,
      stretch: 0.10,
      riseMode: 2.0,
      swirlRate: 0.0
    });
    this.trailSparkMesh = new Mesh(this._trailSparks.geo, this.trailSparkMat);
    this.trailSparkMesh.layers.set(LAYER.VFX);
    this.trailSparkMesh.renderOrder = 16;
    this.trailSparkMesh.frustumCulled = false;
    this.root.add(this.trailSparkMesh);

    this._impactSparks = buildAnalyticInstancedGeometry(IMPACT_SPARK_COUNT);
    this.impactSparkMat = createSparkCloudMaterial({
      gravity: -2.8,
      drag: 0.42,
      stretch: 0.52,
      riseMode: 0.0,
      swirlRate: 0.0
    });
    this.impactSparkMesh = new Mesh(this._impactSparks.geo, this.impactSparkMat);
    this.impactSparkMesh.layers.set(LAYER.VFX);
    this.impactSparkMesh.renderOrder = 17;
    this.impactSparkMesh.frustumCulled = false;
    this.root.add(this.impactSparkMesh);

    this._emberField = buildAnalyticInstancedGeometry(EMBER_FIELD_COUNT);
    this.emberFieldMat = createSparkCloudMaterial({
      gravity: 0.14,
      drag: 0.48,
      stretch: 0.08,
      riseMode: 1.0,
      swirlRate: 0.16
    });
    this.emberFieldMesh = new Mesh(this._emberField.geo, this.emberFieldMat);
    this.emberFieldMesh.layers.set(LAYER.VFX);
    this.emberFieldMesh.renderOrder = 17;
    this.emberFieldMesh.frustumCulled = false;
    this.root.add(this.emberFieldMesh);

    this._resetVisualState();
  }

  get instanceCount() {
    let n = 0;
    if (this.rockMesh?.visible) n += ROCK_COUNT;
    if (this.dustOuterMesh?.visible) n += DUST_OUTER_COUNT;
    if (this.dustCollarMesh?.visible) n += DUST_DARK_COLLAR_COUNT;
    if (this.dustBaseSwirlMesh?.visible) n += DUST_BASE_SWIRL_COUNT;
    if (this.swirlSparkMesh?.visible) n += SWIRL_SPARK_COUNT;
    if (this.trailSparkMesh?.visible) n += TRAIL_SPARK_COUNT;
    if (this.impactSparkMesh?.visible) n += IMPACT_SPARK_COUNT;
    if (this.emberFieldMesh?.visible) n += EMBER_FIELD_COUNT;
    return n;
  }

  _resetVisualState() {
    this.floorGlowMesh.visible = false;
    this.floorCracksMesh.visible = false;
    this.shockwaveMesh.visible = false;
    this.funnelGroup.visible = false;
    this.baseCollarMesh.visible = false;
    this.dustBaseSwirlMesh.visible = false;
    this.ribbonGroup.visible = false;
    this.djinnRoot.visible = false;
    this.impactSplashMesh.visible = false;
    this.sandStreamsMesh.visible = false;
    this.sandHeapMesh.visible = false;
    this.rockMesh.visible = false;
    this.dustOuterMesh.visible = false;
    this.dustCollarMesh.visible = false;
    this.swirlSparkMesh.visible = false;
    this.trailSparkMesh.visible = false;
    this.impactSparkMesh.visible = false;
    this.emberFieldMesh.visible = false;

    for (let i = 0; i < ROCK_COUNT; i++) this.rockMesh.setMatrixAt(i, _zeroMat);
    this.rockMesh.instanceMatrix.needsUpdate = true;
  }

  _initTrajectories() {
    /* ---- 1. Swirling Dark Sand Collar Puffs around Vortex/Djinn Base (f00-f15) ---- */
    {
      const { geo, start, vel, params } = this._dustBaseSwirl;
      for (let i = 0; i < DUST_BASE_SWIRL_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = (i / DUST_BASE_SWIRL_COUNT) * Math.PI * 2 + (rng.random() - 0.5) * 0.3;
        const r0 = 0.72 + rng.random() * 1.05;
        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.24 + rng.random() * 0.36;
        start[i3 + 2] = Math.sin(az) * r0 * 0.88;

        vel[i3 + 0] = Math.cos(az) * 0.14;
        vel[i3 + 1] = 0.04 + rng.random() * 0.10;
        vel[i3 + 2] = Math.sin(az) * 0.14;

        params[i4 + 0] = rng.random() * 0.18;
        params[i4 + 1] = 2.65 + rng.random() * 0.65;
        params[i4 + 2] = 0.92 + rng.random() * 0.58;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 2. Flying Dark Rock Debris Chunks (f16-f29, lower-mid ballistic arcs!) ---- */
    for (let i = 0; i < ROCK_COUNT; i++) {
      const s = this._rockSpecs[i];
      const az = (i / ROCK_COUNT) * Math.PI * 2 + (rng.random() - 0.5) * 0.42;
      const r0 = 0.42 + rng.random() * 1.15;
      const spd = 1.45 + rng.random() * 2.15;
      // Keep most rocks low-mid around fists & dust clouds (just 2-3 high flyers!)
      const upV = i < 4 ? (3.4 + rng.random() * 1.4) : (1.75 + rng.random() * 1.85);

      s.x0 = Math.cos(az) * r0;
      s.y0 = 0.12 + rng.random() * 0.22;
      s.z0 = Math.sin(az) * r0 + 0.65;
      s.vx = Math.cos(az) * spd;
      s.vy = upV;
      s.vz = Math.sin(az) * spd * 0.80;
      s.rx = rng.random() * Math.PI * 2;
      s.ry = rng.random() * Math.PI * 2;
      s.rz = rng.random() * Math.PI * 2;
      s.spinX = (rng.random() - 0.5) * 6.0;
      s.spinY = (rng.random() - 0.5) * 6.0;
      s.spinZ = (rng.random() - 0.5) * 6.0;
      const baseSz = 0.085 + Math.pow(rng.random(), 1.35) * 0.165;
      s.sx = baseSz * (0.85 + rng.random() * 0.50);
      s.sy = baseSz * (0.65 + rng.random() * 0.50);
      s.sz = baseSz * (0.75 + rng.random() * 0.50);
      s.delay = rng.random() * 0.16;
    }

    /* ---- 3. Billowing Warm-Taupe Outer Dust Cloud Ring (f17-f29+) ---- */
    {
      const { geo, start, vel, params } = this._dustOuter;
      for (let i = 0; i < DUST_OUTER_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        // Leave clear foreground opening (+Z) so the bright gold cracks shine cleanly in f21-f29!
        let az = (i / DUST_OUTER_COUNT) * Math.PI * 2 + (rng.random() - 0.5) * 0.30;
        if (Math.sin(az) > 0.62 && rng.random() < 0.72) {
          az += (rng.random() < 0.5 ? 1 : -1) * 0.95;
        }
        const r0 = 1.25 + rng.random() * 1.15;
        const outSpd = 1.20 + rng.random() * 1.70;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.34 + rng.random() * 0.50;
        start[i3 + 2] = Math.sin(az) * r0 * 0.85 + 0.30;

        vel[i3 + 0] = Math.cos(az) * outSpd;
        vel[i3 + 1] = 0.28 + rng.random() * 0.48;
        vel[i3 + 2] = Math.sin(az) * outSpd * 0.80;

        params[i4 + 0] = rng.random() * 0.48;
        params[i4 + 1] = 3.15 + rng.random() * 1.65;
        params[i4 + 2] = 1.38 + rng.random() * 1.05;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 4. Dark Sand Splash Collar erupting at Fist Slam (f16-f21) ---- */
    {
      const { geo, start, vel, params } = this._dustCollar;
      for (let i = 0; i < DUST_DARK_COLLAR_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const az = (i / DUST_DARK_COLLAR_COUNT) * Math.PI * 2 + (rng.random() - 0.5) * 0.25;
        const r0 = 0.65 + rng.random() * 1.05;
        const outSpd = 1.65 + rng.random() * 1.45;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.22 + rng.random() * 0.36;
        start[i3 + 2] = Math.sin(az) * r0 * 0.78 + 0.65;

        vel[i3 + 0] = Math.cos(az) * outSpd;
        vel[i3 + 1] = 0.14 + rng.random() * 0.36;
        vel[i3 + 2] = Math.sin(az) * outSpd * 0.72;

        params[i4 + 0] = rng.random() * 0.12;
        params[i4 + 1] = 1.15 + rng.random() * 0.72;
        params[i4 + 2] = 1.05 + rng.random() * 0.72;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 5. Swirling Golden Vortex Sand Sparks ---- */
    {
      const { geo, start, vel, params } = this._swirlSparks;
      for (let i = 0; i < SWIRL_SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const ang = rng.random() * Math.PI * 2;
        const r0 = 0.65 + rng.random() * 1.05;
        start[i3 + 0] = Math.cos(ang) * r0;
        start[i3 + 1] = 0.25 + rng.random() * 2.25;
        start[i3 + 2] = Math.sin(ang) * r0;

        vel[i3 + 0] = Math.cos(ang) * (0.12 + rng.random() * 0.22);
        vel[i3 + 1] = 0.35 + rng.random() * 0.75;
        vel[i3 + 2] = Math.sin(ang) * (0.12 + rng.random() * 0.22);

        params[i4 + 0] = rng.random() * 1.15;
        params[i4 + 1] = 1.05 + rng.random() * 1.15;
        params[i4 + 2] = 0.045 + rng.random() * 0.048;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 6. Iconic Hanging Curved Golden Motion-Trail Arcs (f12-f21) ---- */
    {
      const { geo, start, vel, params } = this._trailSparks;
      for (let i = 0; i < TRAIL_SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const side = i % 2 === 0 ? -1 : 1;
        const u = ((Math.floor(i / 2) / (TRAIL_SPARK_COUNT / 2)) + rng.random() * 0.03) % 1.0;

        const arcAng = lerp(-0.30, 1.42, u);
        const x = side * (1.22 + Math.sin(u * Math.PI) * 0.64 + (rng.random() - 0.5) * 0.14);
        const y = lerp(1.55, 4.55, Math.sin(arcAng * 0.94)) + (rng.random() - 0.5) * 0.12;
        const z = lerp(0.55, -0.10, u) + (rng.random() - 0.5) * 0.16;

        start[i3 + 0] = x;
        start[i3 + 1] = y;
        start[i3 + 2] = z;

        vel[i3 + 0] = side * (0.24 + rng.random() * 0.42);
        vel[i3 + 1] = 0.20 + rng.random() * 0.48;
        vel[i3 + 2] = (rng.random() - 0.5) * 0.30;

        params[i4 + 0] = (1.0 - u) * 0.18 + rng.random() * 0.14;
        params[i4 + 1] = 1.35 + rng.random() * 0.95;
        params[i4 + 2] = 0.056 + rng.random() * 0.058;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 7. Sideways Ballistic Golden Impact Sparks (f16-f23) ---- */
    {
      const { geo, start, vel, params } = this._impactSparks;
      for (let i = 0; i < IMPACT_SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const side = i % 2 === 0 ? 0.0 : Math.PI;
        const az = rng.random() < 0.74
          ? side + (rng.random() - 0.5) * 1.40
          : rng.random() * Math.PI * 2;
        const elev = 0.18 + rng.random() * 0.70;
        const spd = 3.2 + rng.random() * 5.0;
        const r0 = 0.45 + rng.random() * 0.95;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 0.16 + rng.random() * 0.55;
        start[i3 + 2] = Math.sin(az) * r0 * 0.75 + 0.60;

        vel[i3 + 0] = Math.cos(az) * Math.cos(elev) * spd;
        vel[i3 + 1] = Math.sin(elev) * spd + 0.55;
        vel[i3 + 2] = Math.sin(az) * Math.cos(elev) * spd * 0.65;

        params[i4 + 0] = rng.random() * 0.25;
        params[i4 + 1] = 0.88 + rng.random() * 0.95;
        params[i4 + 2] = 0.052 + rng.random() * 0.048;
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }

    /* ---- 8. Wide Starry Golden Embers + Tall Central Crumble Plume (f20-f29+) ---- */
    {
      const { geo, start, vel, params } = this._emberField;
      for (let i = 0; i < EMBER_FIELD_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;
        const isCentralPlume = i < 92;

        if (isCentralPlume) {
          const az = rng.random() * Math.PI * 2;
          const r0 = 0.10 + Math.pow(rng.random(), 0.75) * 1.15;
          start[i3 + 0] = Math.cos(az) * r0;
          start[i3 + 1] = 0.18 + rng.random() * 1.55;
          start[i3 + 2] = Math.sin(az) * r0 * 0.75 + 0.35;

          vel[i3 + 0] = Math.cos(az) * (0.22 + rng.random() * 0.70);
          vel[i3 + 1] = 1.25 + rng.random() * 2.15;
          vel[i3 + 2] = Math.sin(az) * (0.22 + rng.random() * 0.60);

          params[i4 + 0] = 0.35 + rng.random() * 1.55;
          params[i4 + 1] = 1.65 + rng.random() * 1.85;
          params[i4 + 2] = 0.048 + rng.random() * 0.058;
        } else {
          const az = rng.random() * Math.PI * 2;
          const r0 = 1.15 + rng.random() * 2.55;
          const outSpd = 1.15 + rng.random() * 2.15;
          start[i3 + 0] = Math.cos(az) * r0;
          start[i3 + 1] = 0.85 + rng.random() * 2.15;
          start[i3 + 2] = Math.sin(az) * r0 * 0.60;

          vel[i3 + 0] = Math.cos(az) * outSpd;
          vel[i3 + 1] = 0.32 + rng.random() * 0.92;
          vel[i3 + 2] = Math.sin(az) * outSpd * 0.50;

          params[i4 + 0] = rng.random() * 1.10;
          params[i4 + 1] = 2.15 + rng.random() * 2.05;
          params[i4 + 2] = 0.052 + rng.random() * 0.058;
        }
        params[i4 + 3] = rng.random();
      }
      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
    }
  }

  /**
   * Solve when the dust shockwave ring (`lerp(2.35, 7.4 * shockwaveRadius, Easing.outQuad(u))`)
   * reaches the rim dummies (`r = 4.95 m`, leading lip at `DUMMY_SHOCK_HIT_RADIUS`).
   */
  _computeShockHitTime() {
    const maxR = 7.4 * this.config.shockwaveRadius;
    const frac = clamp((DUMMY_SHOCK_HIT_RADIUS - 2.35) / Math.max(0.1, maxR - 2.35), 0.01, 0.99);
    const shockU = 1.0 - Math.sqrt(1.0 - frac); // exact inverse of Easing.outQuad
    return T_SLAM_IMPACT + shockU * 1.15;
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);
    this.bodyMat.uniforms.uCenter.value.copy(this.centre);
    this.rockMat.uniforms.uCenter.value.copy(this.centre);

    this._slamTriggered = false;
    this._shockHitTime = this._computeShockHitTime();

    this._initTrajectories();
    this._resetVisualState();

    // Schedule deterministic dummy hits: gentle vortex pulls (f00-f08) + massive slam knockback (f15-f19)
    const dummies = this.ctx.dummies;
    if (dummies?.hit) {
      const pullTimes = [0.10, 0.42, 0.76, 1.08];
      const pullStrengths = [0.24, 0.38, 0.34, 0.26];
      const pullStaggers = { back: 0.0, left: 0.04, right: 0.08 };
      const slamStaggers = { back: 0.0, left: 0.008, right: 0.014 };
      const slamTwists = { back: 0.22, left: -0.24, right: 0.24 };

      for (const name of dummies.names) {
        const root = dummies.get(name);
        const dx = (root ? root.position.x : 0) - this.centre.x;
        const dz = (root ? root.position.z : -4.95) - this.centre.z;
        const len = Math.hypot(dx, dz) || 1;
        // Pull inward toward the spinning vortex with a subtle tangential swirl tug
        const inX = -dx / len;
        const inZ = -dz / len;
        const tanX = -inZ;
        const tanZ = inX;
        _dummyPullDir.set(inX + tanX * 0.18, 0, inZ + tanZ * 0.18).normalize();

        const pStag = pullStaggers[name] ?? 0;
        for (let p = 0; p < pullTimes.length; p++) {
          dummies.hit(name, {
            strength: pullStrengths[p],
            dir: _dummyPullDir,
            time: pullTimes[p] + pStag,
            stiffness: 38,
            damping: 0.42,
            twist: 0.05,
            flashIntensity: 0
          });
        }

        // Strongest knockback of all shots when the fist-slam shockwave slams r=4.95
        dummies.hit(name, {
          strength: 1.30,
          time: this._shockHitTime + (slamStaggers[name] ?? 0),
          stiffness: 70,
          damping: 0.22,
          twist: slamTwists[name] ?? 0.22,
          flashColor: '#ffe094',
          flashIntensity: 0.95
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

  _triggerSlamImpact() {
    this._slamTriggered = true;
    const cfg = this.config;
    const expScale = settings.global.explosionIntensity;

    // Gold glowing floor fissures (reusing FissureSystem with restrained warm gold colors!)
    this.ctx.fissures.spawn(this.centre, {
      radius: 4.55 * cfg.fissureRadius,
      life: 4.10,
      height: 0.032,
      arms: 5,
      wander: 1.45,
      color: '#d99020',
      colorEdge: '#7a3c06',
      colorHot: '#ffdf88',
      colorSeam: '#120a04'
    });

    this.ctx.shake.add(0.24 * expScale, 4.4, 24);
    this.ctx.flash.trigger(_flashCol, 0.012 * Math.min(expScale, 1.2), 0.0005);
  }

  _poseDjinn(t, scale) {
    const raiseU = Easing.outCubic(saturate((t - T_EMERGE_START) / (T_WINDUP_PEAK - T_EMERGE_START)));
    const slamU = Easing.inCubic(saturate((t - T_SLAM_START) / (T_SLAM_IMPACT - T_SLAM_START)));
    const postSlam = Math.max(0, t - T_SLAM_IMPACT);
    const bounce = t >= T_SLAM_IMPACT ? Math.exp(-postSlam * 8.5) * Math.sin(postSlam * 26.0) * 0.05 : 0;
    const sinkU = Easing.inQuad(saturate((t - 3.70) / (T_COLLAPSE_END - 3.70)));

    const riseY = lerp(0.68, 1.06, raiseU);
    const slamDropY = lerp(0.0, -0.18, slamU);
    const sinkY = lerp(0.0, -0.78, sinkU);
    const waistY = riseY + slamDropY + sinkY + bounce;

    const archBack = -0.06 * smoothstep(1.30, 2.15, t) * (1.0 - slamU);
    const hunchPitch = lerp(archBack, 0.56 + 0.06 * smoothstep(2.4, 3.6, t), slamU);

    this.djinnRoot.scale.setScalar(scale);
    this.waistPivot.position.set(0, waistY, lerp(0.0, 0.16, slamU));
    this.waistPivot.rotation.set(hunchPitch, 0, 0);

    // Counter-tilt head slightly so fierce glowing gold eyes glare cleanly at the camera during slam!
    const headPitch = lerp(-0.08 * raiseU, -0.24 + 0.16 * sinkU, slamU);
    this.headPivot.rotation.set(headPitch, 0, 0);

    for (const side of [-1, 1]) {
      const shoulder = side < 0 ? this.shoulderL : this.shoulderR;
      const elbow = side < 0 ? this.elbowL : this.elbowR;

      if (t < T_SLAM_START) {
        // Arms already rise cleanly by f10 (y~3.8 m) -> peak overhead at f13-f15 (y~4.55 m)!
        const armU = Easing.outQuad(saturate((t - 0.95) / (T_WINDUP_PEAK - 0.95)));
        const hx = side * lerp(1.26, 1.24, smoothstep(0.0, 0.85, armU));
        const hy = lerp(2.15, 4.56, armU);
        const hz = lerp(0.45, 0.10, armU);
        _targetW.set(hx, hy, hz);
        _poleW.set(side * 3.1, lerp(1.7, 3.25, armU), 0.35);
      } else if (t < T_SLAM_IMPACT) {
        const arc = Math.sin(slamU * Math.PI);
        const hx = side * (lerp(1.24, 1.44, slamU) + arc * 0.45);
        const hy = lerp(4.56, 0.30, slamU);
        const hz = lerp(0.10, 1.32, slamU) + arc * 0.45;
        _targetW.set(hx, hy, hz);
        _poleW.set(side * 3.2, lerp(3.25, 2.35, slamU), lerp(0.35, 0.95, slamU));
      } else {
        const settle = saturate(postSlam / 0.35);
        const hx = side * lerp(1.44, 1.52 + 0.08 * sinkU, settle);
        const hy = lerp(0.30, 0.25, settle) - 0.10 * sinkU + bounce * 0.30;
        const hz = lerp(1.32, 1.24, settle);
        _targetW.set(hx, Math.max(0.12, hy), hz);
        _poleW.set(side * 2.9, 2.35 - 0.85 * sinkU, 0.65);
      }

      _targetW.multiplyScalar(scale).add(this.centre);
      _poleW.multiplyScalar(scale).add(this.centre);
      solveArmIK(this.waistPivot, shoulder, elbow, _targetW, _poleW, ARM_L1 * scale, ARM_L2 * scale);
    }
  }

  _sync(t, dt) {
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const lingerFade = 1.0 - smoothstep(T_LINGER_FADE, this.duration, t);

    if (t >= T_SLAM_IMPACT && !this._slamTriggered) {
      this._triggerSlamImpact();
    }

    const colSandDark = getColor(cfg.colorSandDark);
    const colSandMid  = getColor(cfg.colorSandMid);
    const colSandLit  = getColor(cfg.colorSandLit);
    const colGold     = getColor(cfg.colorGold);
    const colGoldHot  = getColor(cfg.colorGoldHot);
    const colAmber    = getColor(cfg.colorAmber);
    const colDust     = getColor(cfg.colorDust);

    const postSlam = Math.max(0, t - T_SLAM_IMPACT);
    const impactFlash = t >= T_SLAM_IMPACT ? Math.exp(-postSlam * 5.2) : 0.0;
    const floorHeat = t >= T_SLAM_IMPACT
      ? (1.0 - smoothstep(T_LINGER_FADE - 0.15, this.duration - 0.15, t)) * (0.70 + 0.35 * Math.exp(-postSlam * 1.6))
      : 0.0;

    /* ---- 1. Twisting Dark Sand Dust Devil Funnel + Swirling Base Collar ---- */
    const funnelFadeOut = 1.0 - smoothstep(1.28, 2.00, t);
    if (funnelFadeOut > 0.005) {
      this.funnelGroup.visible = true;
      const growU = Easing.outQuad(saturate(t / 1.00));
      const hScale = lerp(2.05, 3.55, growU) * cfg.funnelHeight;
      const wScale = lerp(0.80, 1.18, growU);
      this.funnelGroup.scale.set(wScale, hScale, wScale);
      this.funnelGroup.rotation.y = -t * 2.1;

      for (let i = 0; i < this.funnelMats.length; i++) {
        const u = this.funnelMats[i].uniforms;
        u.uLocalTime.value = t;
        u.uOpacity.value = (i === 0 ? 0.96 : i === 1 ? 0.84 : 0.56) * funnelFadeOut * cfg.funnelIntensity * gOp;
        u.uGoldEdge.value = (0.55 + 0.40 * smoothstep(0.0, 0.85, t)) * cfg.goldRibbonIntensity;
        u.uColorSandDark.value.copy(colSandDark);
        u.uColorSandMid.value.copy(colSandMid);
        u.uColorSandLit.value.copy(colSandLit);
        u.uColorGold.value.copy(colGold);
        u.uColorAmber.value.copy(colAmber);
      }
    } else {
      this.funnelGroup.visible = false;
    }

    const collarOp = 1.0 - smoothstep(T_SLAM_START, T_SLAM_IMPACT + 0.08, t);
    if (collarOp > 0.005) {
      this.baseCollarMesh.visible = true;
      const collarGrow = lerp(0.75, 1.16, Easing.outQuad(saturate(t / 1.60)));
      this.baseCollarMesh.scale.set(collarGrow, lerp(0.78, 1.18, saturate(t / 1.35)), collarGrow);
      this.baseCollarMesh.rotation.y = -t * 2.6;
      const u = this.baseCollarMat.uniforms;
      u.uLocalTime.value = t;
      u.uOpacity.value = 0.92 * collarOp * cfg.funnelIntensity * gOp;
      u.uGoldEdge.value = 0.45 * (1.0 - smoothstep(1.4, 2.2, t));
      u.uColorSandDark.value.copy(colSandDark);
      u.uColorSandMid.value.copy(colSandMid);
      u.uColorSandLit.value.copy(colSandLit);
      u.uColorGold.value.copy(colGold);
      u.uColorAmber.value.copy(colAmber);

      // Billowing dark swirling sand collar puffs wrapping the base in f03-f14!
      this.dustBaseSwirlMesh.visible = true;
      const bsu = this.dustBaseSwirlMat.uniforms;
      bsu.uAge.value = t + 0.25;
      bsu.uOpacity.value = 0.84 * collarOp * cfg.funnelIntensity * gOp;
      bsu.uUnderGlow.value = 0.42;
      bsu.uSizeScale.value = lerp(0.75, 1.22, saturate(t / 1.65));
      bsu.uSpreadScale.value = lerp(0.70, 1.12, saturate(t / 1.65));
      bsu.uColorGold.value.copy(colGold);
      bsu.uColorAmber.value.copy(colAmber);
    } else {
      this.baseCollarMesh.visible = false;
      this.dustBaseSwirlMesh.visible = false;
    }

    /* ---- 2. Additive Gold Swirl Spiral Ribbons ---- */
    const ribbonEnv = 1.0 - smoothstep(1.98, 2.34, t);
    if (ribbonEnv > 0.005) {
      this.ribbonGroup.visible = true;
      const rGrow = lerp(0.74, 1.14, Easing.outQuad(saturate(t / 1.1)));
      this.ribbonGroup.scale.set(rGrow, lerp(0.68, 1.12, saturate(t / 1.1)), rGrow);
      this.ribbonGroup.rotation.y = -t * 3.1;

      for (let i = 0; i < this.ribbonMats.length; i++) {
        const ringIn = smoothstep(i * 0.20 - 0.10, i * 0.20 + 0.25, t);
        const ringOut = i === 2 ? (1.0 - smoothstep(1.55, 2.05, t)) : ribbonEnv;
        const op = ringIn * ringOut * cfg.goldRibbonIntensity * gOp;
        this.ribbonMeshes[i].visible = op > 0.006;
        const u = this.ribbonMats[i].uniforms;
        u.uLocalTime.value = t;
        u.uOpacity.value = op * (i === 0 ? 0.94 : 0.82);
        u.uIntensity.value = (1.02 + 0.22 * smoothstep(0.3, 1.2, t)) * cfg.goldRibbonIntensity;
        u.uColorGold.value.copy(colGold);
        u.uColorHot.value.copy(colGoldHot);
        u.uColorAmber.value.copy(colAmber);
      }
    } else {
      this.ribbonGroup.visible = false;
    }

    /* ---- 3. Procedural Muscular Sand Djinn + Glowing Gold Eyes ---- */
    const djinnActive = t >= T_EMERGE_START && t < T_COLLAPSE_END + 0.20;
    if (djinnActive) {
      this.djinnRoot.visible = true;
      this._poseDjinn(t, cfg.djinnScale);

      const emergeU = saturate((t - T_EMERGE_START) / (T_EMERGE_FULL - T_EMERGE_START));
      const crumbleU = saturate((t - T_CRUMBLE_START) / (T_COLLAPSE_END - T_CRUMBLE_START));
      const bodyOp = smoothstep(T_EMERGE_START, T_EMERGE_START + 0.22, t)
                   * (1.0 - smoothstep(T_COLLAPSE_END - 0.16, T_COLLAPSE_END + 0.16, t));

      const crackAmt = smoothstep(1.18, 1.65, t)
                     * lerp(1.05, 0.35, smoothstep(T_SLAM_IMPACT, T_SLAM_IMPACT + 0.75, t))
                     * (1.0 - crumbleU * 0.90)
                     * cfg.bodyCrackIntensity;

      // Controlled golden under-glow so muscles look dramatically rim/under-lit, NEVER white-washed!
      const underGlow = (0.26 * (1.0 - smoothstep(1.8, 2.25, t))
                      + (t >= T_SLAM_IMPACT ? (0.68 + 0.52 * impactFlash) * floorHeat : 0.0))
                      * cfg.impactIntensity;

      const bu = this.bodyMat.uniforms;
      bu.uLocalTime.value = t;
      bu.uEmerge.value = emergeU;
      bu.uCrumble.value = crumbleU;
      bu.uCrackIntensity.value = crackAmt;
      bu.uUnderGlow.value = underGlow;
      bu.uRimIntensity.value = cfg.bodyRimIntensity;
      bu.uOpacity.value = bodyOp * gOp;
      bu.uColorSandDark.value.copy(colSandDark);
      bu.uColorSandMid.value.copy(colSandMid);
      bu.uColorSandLit.value.copy(colSandLit);
      bu.uColorGold.value.copy(colGold);
      bu.uColorGoldHot.value.copy(colGoldHot);
      bu.uColorAmber.value.copy(colAmber);

      // Glowing eyes appear early (f07-f08) and stay lit until end of crumble (f28-f29)!
      const eyeOp = smoothstep(1.05, 1.22, t) * (1.0 - smoothstep(4.12, 4.38, t));
      this.eyesMesh.visible = eyeOp > 0.006;
      const eu = this.eyeMat.uniforms;
      eu.uOpacity.value = eyeOp * gOp;
      eu.uIntensity.value = (1.15 + 0.22 * impactFlash) * cfg.eyeIntensity;
      eu.uColorGold.value.copy(colGold);
      eu.uColorHot.value.copy(colGoldHot);
    } else {
      this.djinnRoot.visible = false;
    }

    /* ---- 4. Floor Glow, Impact Starburst Rays, Crisp Shockwave & Gold Cracks ---- */
    const glowOp = lingerFade * gOp;
    if (glowOp > 0.005) {
      this.floorGlowMesh.visible = true;
      const u = this.floorGlowMat.uniforms;
      u.uLocalTime.value = t;
      u.uRadius.value = t < T_SLAM_IMPACT ? lerp(1.70, 2.25, saturate(t / 1.5)) : lerp(2.75, 2.10, saturate(postSlam / 1.2));
      u.uSwirlRing.value = (1.0 - smoothstep(0.85, 1.85, t)) * cfg.goldRibbonIntensity;
      u.uFlash.value = impactFlash * 0.95 + floorHeat * 0.20;
      u.uIntensity.value = (t < T_SLAM_IMPACT ? 0.78 : 0.88 * cfg.impactIntensity);
      u.uOpacity.value = glowOp;
      u.uColorGold.value.copy(colGold);
      u.uColorHot.value.copy(colGoldHot);
      u.uColorAmber.value.copy(colAmber);
    } else {
      this.floorGlowMesh.visible = false;
    }

    const splashU = saturate(postSlam / 0.45);
    if (t >= T_SLAM_IMPACT && splashU < 1.0) {
      this.impactSplashMesh.visible = true;
      const s = 0.76 + 0.56 * Easing.outQuad(splashU);
      this.impactSplashMesh.scale.set(s, s, s);
      const u = this.impactSplashMat.uniforms;
      u.uProgress.value = Easing.outCubic(saturate(postSlam / 0.22));
      u.uOpacity.value = (1.0 - smoothstep(0.28, 1.0, splashU)) * cfg.impactIntensity * gOp;
      u.uIntensity.value = 1.05 * cfg.impactIntensity;
      u.uColorGold.value.copy(colGold);
      u.uColorHot.value.copy(colGoldHot);
    } else {
      this.impactSplashMesh.visible = false;
    }

    const shockU = saturate(postSlam / 1.15);
    if (t >= T_SLAM_IMPACT && shockU < 1.0) {
      this.shockwaveMesh.visible = true;
      const maxR = 7.4 * cfg.shockwaveRadius;
      // Starts right around r ~ 2.4 m at slam (f16 ~ 2.9 m -> f19 ~ 5.6 m -> f21 ~ 7.0 m!)
      const curR = lerp(2.35, maxR, Easing.outQuad(shockU));
      const u = this.shockwaveMat.uniforms;
      u.uLocalTime.value = t;
      u.uRadius.value = curR;
      u.uMaxRadius.value = maxR;
      u.uOpacity.value = smoothstep(0.0, 0.04, shockU) * (1.0 - smoothstep(0.55, 1.0, shockU)) * cfg.impactIntensity * gOp;
      u.uIntensity.value = 1.05 * cfg.impactIntensity;
      u.uColorGold.value.copy(colGold);
      u.uColorHot.value.copy(colGoldHot);
      u.uColorAmber.value.copy(colAmber);
    } else {
      this.shockwaveMesh.visible = false;
    }

    if (t >= T_SLAM_IMPACT && lingerFade > 0.005) {
      this.floorCracksMesh.visible = true;
      const u = this.floorCracksMat.uniforms;
      u.uLocalTime.value = t;
      u.uGrown.value = Easing.outCubic(saturate(postSlam / 0.09));
      u.uRadius.value = 5.55 * cfg.fissureRadius;
      u.uHeat.value = lerp(0.18, 1.08, lingerFade);
      u.uOpacity.value = lingerFade * cfg.impactIntensity * gOp;
      u.uColorGold.value.copy(colGold);
      u.uColorHot.value.copy(colGoldHot);
      u.uColorAmber.value.copy(colAmber);
    } else {
      this.floorCracksMesh.visible = false;
    }

    /* ---- 5. Crumble Dark Vertical Sand Curtains & Central Collapsing Mound ---- */
    const streamIn = smoothstep(3.12, 3.48, t);
    const streamOut = 1.0 - smoothstep(3.85, 4.30, t);
    const streamOp = streamIn * streamOut;
    if (streamOp > 0.005) {
      this.sandStreamsMesh.visible = true;
      this.sandStreamsMesh.position.set(0, 0, 0.24);
      const u = this.sandStreamsMat.uniforms;
      u.uLocalTime.value = t;
      u.uOpacity.value = 0.96 * streamOp * gOp;
      u.uPourProgress.value = Easing.outQuad(saturate((t - 3.10) / 0.45));
      u.uTopDrop.value = Easing.inOutQuad(saturate((t - 3.90) / 0.65));
      u.uColorSandDark.value.copy(colSandDark);
      u.uColorSandMid.value.copy(colSandMid);
      u.uColorGold.value.copy(colGold);
      u.uColorGoldHot.value.copy(colGoldHot);
      u.uColorAmber.value.copy(colAmber);
    } else {
      this.sandStreamsMesh.visible = false;
    }

    const heapIn = smoothstep(3.75, 4.30, t);
    const heapOut = 1.0 - smoothstep(4.75, 5.85, t);
    const heapOp = heapIn * heapOut;
    if (heapOp > 0.005) {
      this.sandHeapMesh.visible = true;
      const settleDown = 1.0 - 0.55 * smoothstep(4.55, 5.85, t);
      this.sandHeapMesh.scale.set(lerp(0.86, 1.12, heapIn), lerp(0.55, 1.18, heapIn) * settleDown, lerp(0.86, 1.12, heapIn));
      const u = this.sandHeapMat.uniforms;
      u.uLocalTime.value = t;
      u.uOpacity.value = 0.95 * heapOp * gOp;
      u.uHeat.value = floorHeat;
      u.uColorSandDark.value.copy(colSandDark);
      u.uColorSandMid.value.copy(colSandMid);
      u.uColorSandLit.value.copy(colSandLit);
      u.uColorGold.value.copy(colGold);
      u.uColorGoldHot.value.copy(colGoldHot);
      u.uColorAmber.value.copy(colAmber);
    } else {
      this.sandHeapMesh.visible = false;
    }

    /* ---- 6. Flying Dark Rock Debris Chunks ---- */
    if (t >= T_SLAM_IMPACT && postSlam < 2.65) {
      this.rockMesh.visible = true;
      const rockFade = 1.0 - smoothstep(1.95, 2.62, postSlam);
      this.rockMat.uniforms.uUnderGlow.value = floorHeat;
      this.rockMat.uniforms.uOpacity.value = rockFade * gOp;
      this.rockMat.uniforms.uColorAmber.value.copy(colAmber);

      const grav = -4.2;
      const dScale = cfg.debrisScale;
      for (let i = 0; i < ROCK_COUNT; i++) {
        const s = this._rockSpecs[i];
        const rt = postSlam - s.delay;
        if (rt <= 0) {
          this.rockMesh.setMatrixAt(i, _zeroMat);
          continue;
        }
        const px = s.x0 + s.vx * rt;
        const pz = s.z0 + s.vz * rt;
        let py = s.y0 + s.vy * rt + 0.5 * grav * rt * rt;
        const grounded = py <= 0.08;
        if (grounded) py = 0.08;

        const spinT = grounded ? rt * 0.2 : rt;
        _pos.set(px, py, pz);
        _euler.set(s.rx + s.spinX * spinT, s.ry + s.spinY * spinT, s.rz + s.spinZ * spinT);
        _quat.setFromEuler(_euler);
        const grow = saturate(rt / 0.07) * rockFade;
        _scale.set(s.sx * dScale * grow, s.sy * dScale * grow, s.sz * dScale * grow);
        _mat4.compose(_pos, _quat, _scale);
        this.rockMesh.setMatrixAt(i, _mat4);
      }
      this.rockMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.rockMesh.visible = false;
    }

    /* ---- 7. Billowing Smoky-Taupe Dust Clouds + Dark Slam Splash Collar ---- */
    if (t >= T_SLAM_IMPACT && lingerFade > 0.005) {
      this.dustOuterMesh.visible = true;
      const du = this.dustOuterMat.uniforms;
      du.uAge.value = postSlam;
      du.uOpacity.value = 0.76 * smoothstep(0.0, 0.24, postSlam) * lingerFade * cfg.dustIntensity * gOp;
      du.uUnderGlow.value = (0.55 + 0.35 * impactFlash) * floorHeat;
      du.uSizeScale.value = 1.08;
      du.uSpreadScale.value = 1.05;
      du.uColorDust.value.copy(colDust);
      du.uColorGold.value.copy(colGold);
      du.uColorAmber.value.copy(colAmber);

      this.dustCollarMesh.visible = postSlam < 1.95;
      if (this.dustCollarMesh.visible) {
        const cu = this.dustCollarMat.uniforms;
        cu.uAge.value = postSlam;
        cu.uOpacity.value = 0.90 * (1.0 - smoothstep(0.80, 1.85, postSlam)) * cfg.dustIntensity * gOp;
        cu.uUnderGlow.value = 0.42 * floorHeat;
        cu.uSizeScale.value = 1.05;
        cu.uSpreadScale.value = 1.0;
        cu.uColorGold.value.copy(colGold);
        cu.uColorAmber.value.copy(colAmber);
      }
    } else {
      this.dustOuterMesh.visible = false;
      this.dustCollarMesh.visible = false;
    }

    /* ---- 8. Gold Sparks ---- */
    if (t >= 0.30 && t < 2.65) {
      this.swirlSparkMesh.visible = true;
      const u = this.swirlSparkMat.uniforms;
      u.uAge.value = t - 0.30;
      u.uOpacity.value = smoothstep(0.30, 0.75, t) * (1.0 - smoothstep(2.05, 2.60, t)) * cfg.sparkIntensity * gOp;
      u.uIntensity.value = 1.05 * cfg.sparkIntensity;
      u.uColorCore.value.copy(colGoldHot);
      u.uColorMid.value.copy(colGold);
      u.uColorTail.value.copy(colAmber);
    } else {
      this.swirlSparkMesh.visible = false;
    }

    if (t >= 1.50 && t < 3.45) {
      this.trailSparkMesh.visible = true;
      const u = this.trailSparkMat.uniforms;
      u.uAge.value = t - 1.50;
      u.uOpacity.value = smoothstep(1.50, 1.85, t) * (1.0 - smoothstep(2.90, 3.42, t)) * cfg.sparkIntensity * gOp;
      u.uIntensity.value = 1.18 * cfg.sparkIntensity;
      u.uColorCore.value.copy(colGoldHot);
      u.uColorMid.value.copy(colGold);
      u.uColorTail.value.copy(colAmber);
    } else {
      this.trailSparkMesh.visible = false;
    }

    if (t >= T_SLAM_IMPACT && postSlam < 1.85) {
      this.impactSparkMesh.visible = true;
      const u = this.impactSparkMat.uniforms;
      u.uAge.value = postSlam;
      u.uOpacity.value = (1.0 - smoothstep(1.15, 1.82, postSlam)) * cfg.sparkIntensity * gOp;
      u.uIntensity.value = 1.15 * cfg.sparkIntensity;
      u.uColorCore.value.copy(colGoldHot);
      u.uColorMid.value.copy(colGold);
      u.uColorTail.value.copy(colAmber);
    } else {
      this.impactSparkMesh.visible = false;
    }

    if (t >= 2.65 && lingerFade > 0.005) {
      this.emberFieldMesh.visible = true;
      const u = this.emberFieldMat.uniforms;
      u.uAge.value = t - 2.65;
      u.uOpacity.value = smoothstep(2.65, 3.05, t) * lingerFade * cfg.sparkIntensity * gOp;
      u.uIntensity.value = 1.42 * cfg.sparkIntensity;
      u.uColorCore.value.copy(colGoldHot);
      u.uColorMid.value.copy(colGold);
      u.uColorTail.value.copy(colAmber);
    } else {
      this.emberFieldMesh.visible = false;
    }

    /* ---- 9. Restrained Dynamic Warm Gold Lights (soft pool, ZERO floor specular streak!) ---- */
    const lScale = cfg.lightIntensity * settings.global.lightIntensity;
    if (this.light) {
      const floorInt = t < T_SLAM_IMPACT
        ? lerp(1.4, 2.4, saturate(t / 1.4))
        : (2.8 + 3.2 * impactFlash) * lingerFade;
      _lightPos1.set(this.centre.x, 1.45 + 0.25 * impactFlash, this.centre.z + 0.35);
      _lightCol1.copy(colGold).lerp(colGoldHot, impactFlash * 0.30);
      this.ctx.lights.set(this.light, _lightPos1, _lightCol1, floorInt * lScale, 13.5, dt);
    }
    if (this.upperLight) {
      const upInt = (t < T_SLAM_IMPACT
        ? lerp(1.2, 2.6, saturate(t / 1.8))
        : (2.6 + 2.4 * impactFlash) * (1.0 - smoothstep(4.2, 5.8, t)));
      _lightPos2.set(this.centre.x, 2.95, this.centre.z + 1.15);
      _lightCol2.copy(colAmber).lerp(colGold, 0.55);
      this.ctx.lights.set(this.upperLight, _lightPos2, _lightCol2, upInt * lScale, 12.0, dt);
    }

    if (this.ctx.runes?.setGlow) {
      const runeGlow = (t < T_SLAM_IMPACT ? 0.08 : (0.16 + 0.24 * impactFlash) * lingerFade);
      this.ctx.runes.setGlow(_goldCol.copy(colGold), runeGlow);
    }

    /* ---- 10. Training Dummy Reactions: Gold Cracks + Matte Sand Coat & Shoulder Drips ---- */
    const dummies = this.ctx.dummies;
    if (dummies?.setStatus) {
      // Gold damage cracks burst on shockwave hit and fade together with the floor fissures
      const crackIn = smoothstep(this._shockHitTime - 0.015, this._shockHitTime + 0.055, t);
      const crackAmt = crackIn * lingerFade;
      const crackGlow = lerp(0.50, 0.95, lingerFade)
        * (1.0 + 0.30 * Math.exp(-Math.max(0, t - this._shockHitTime) * 3.0));

      // Warm brown matte sand/dust coat with shoulder drips building across f19-f29 as dust rolls over them
      const coatBuild = smoothstep(2.75, 4.10, t);
      const coatFade = 1.0 - smoothstep(T_LINGER_FADE + 0.25, this.duration, t);
      const coatAmt = coatBuild * coatFade;

      dummies.setStatus('all', 'crack', crackAmt, { color: '#f5a624', glow: crackGlow, scale: 5.5 });
      dummies.setStatus('all', 'coat', coatAmt, {
        color: '#9e784c',
        metalness: 0.0,
        roughness: 0.95,
        drip: 1.0,
        dripSpeed: 0.42
      });

      // Warm golden rim bounce during slam & glowing fissures, toned down as matte sand coats the surface
      const warmAmt = saturate(impactFlash * 0.75 + floorHeat * 0.55);
      _dummyRimCol.set('#3fd8ff').lerp(_dummyWarmRimCol, warmAmt * 0.72);
      dummies.setRim('all', _dummyRimCol, lerp(2.15, 0.95, coatAmt) + impactFlash * 0.35);
    }
  }

  dispose() {
    this.floorGlowGeo.dispose();
    this.floorGlowMat.dispose();
    this.floorCracksGeo.dispose();
    this.floorCracksMat.dispose();
    this.shockwaveGeo.dispose();
    this.shockwaveMat.dispose();
    for (const g of this.funnelGeos) g.dispose();
    for (const m of this.funnelMats) m.dispose();
    this.baseCollarGeo.dispose();
    this.baseCollarMat.dispose();
    this._dustBaseSwirl.geo.dispose();
    this.dustBaseSwirlMat.dispose();
    for (const g of this.ribbonGeos) g.dispose();
    for (const m of this.ribbonMats) m.dispose();
    this.torsoGeo.dispose();
    this.headGeo?.dispose();
    this.eyesGeo.dispose();
    this.upperArmGeoL.dispose();
    this.upperArmGeoR.dispose();
    this.forearmGeoL.dispose();
    this.forearmGeoR.dispose();
    this.bodyMat.dispose();
    this.eyeMat.dispose();
    this.impactSplashGeo.dispose();
    this.impactSplashMat.dispose();
    this.sandStreamsGeo.dispose();
    this.sandStreamsMat.dispose();
    this.sandHeapGeo.dispose();
    this.sandHeapMat.dispose();
    this.rockGeo.dispose();
    this.rockMat.dispose();
    this.rockMesh.dispose();
    this._dustOuter.geo.dispose();
    this.dustOuterMat.dispose();
    this._dustCollar.geo.dispose();
    this.dustCollarMat.dispose();
    this._swirlSparks.geo.dispose();
    this.swirlSparkMat.dispose();
    this._trailSparks.geo.dispose();
    this.trailSparkMat.dispose();
    this._impactSparks.geo.dispose();
    this.impactSparkMat.dispose();
    this._emberField.geo.dispose();
    this.emberFieldMat.dispose();
    super.dispose();
  }
}
