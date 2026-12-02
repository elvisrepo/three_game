import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { settings } from '../../config/settings.js';
import { getColor } from '../../utils/color.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { createRng, rng } from '../../utils/rng.js';
import { getModel } from '../../loaders/ModelCache.js';
import {
  buildHumpbackWhaleGeometry,
  prepareWhaleGeometryFromGLTF
} from '../../materials/shots/aurora/WhaleGeometry.js';
import {
  evalWhaleArc,
  buildRimFlameRingGeometry,
  buildBreachSplashCrownGeometry,
  buildAuroraRibbonStripGeometry,
  buildLightShardBladeGeometry,
  buildImpactShardSpecs,
  buildSkyAuroraCurtainGeometry,
  buildStarlightParticlesGeometry
} from '../../materials/shots/aurora/AuroraGeometry.js';
import {
  createSkyPortalMaterial,
  createRimFlamesMaterial,
  createRimFloorGlowMaterial,
  createWhaleMaterial,
  createBreachSplashCrownMaterial,
  createAuroraRibbonMaterial,
  createImpactShardMaterial,
  createFloorImpactMaterial,
  createSkyAuroraCurtainMaterial,
  createStarlightParticlesMaterial
} from '../../materials/shots/aurora/AuroraMaterials.js';

const TOTAL_DURATION = 6.50;

const T_PORTAL_OPEN = 0.18;
const T_FLAMES_START = 0.30;
const T_FLAMES_END = 1.42;
const T_WHALE_START = 0.34;
const T_SPLASH_START = 1.05;
const T_SPLASH_END = 3.05;
const T_DIVE_TOUCH = 3.25;
const T_IMPACT_BURST = 3.50;
const T_CURTAIN_PEAK = 4.35;
const T_LINGER_FADE = 4.80;

const WHALE_ARC_SPAN = 0.72;
const IMPACT_SHARD_COUNT = 36;
const PARTICLE_COUNT = 1040;
const DUMMY_SPARKLES_PER_DUMMY = 48; // 32 whale pass-over spray + 16 dive-impact burst
const DUMMY_SPARKLE_COUNT = DUMMY_SPARKLES_PER_DUMMY * 3;
const TOTAL_PARTICLE_COUNT = PARTICLE_COUNT + DUMMY_SPARKLE_COUNT;
const DUMMY_RING_RADIUS = 4.95;

const WHALE_HEAD_KEYS = [
  [0.34, -0.02],
  [0.45,  0.07], // f03
  [0.75,  0.22], // f05
  [0.90,  0.30], // f06
  [1.20,  0.42], // f08
  [1.50,  0.52], // f10
  [1.95,  0.69], // f13
  [2.40,  0.80], // f16
  [2.85,  0.90], // f19
  [3.30,  1.00], // f22
  [3.45,  1.06], // f23
  [3.60,  1.13], // f24
  [3.90,  1.25], // f26
  [4.35,  1.43], // f29
  [5.05,  1.88]
];

function evalWhaleHeadU(t) {
  if (t <= WHALE_HEAD_KEYS[0][0]) return WHALE_HEAD_KEYS[0][1];
  const last = WHALE_HEAD_KEYS.length - 1;
  if (t >= WHALE_HEAD_KEYS[last][0]) return WHALE_HEAD_KEYS[last][1];
  for (let i = 0; i < last; i++) {
    const [t0, u0] = WHALE_HEAD_KEYS[i];
    const [t1, u1] = WHALE_HEAD_KEYS[i + 1];
    if (t >= t0 && t <= t1) {
      const a = (t - t0) / Math.max(1e-5, t1 - t0);
      const prevU = i > 0 ? WHALE_HEAD_KEYS[i - 1][1] : u0 - (u1 - u0);
      const nextU = i + 2 <= last ? WHALE_HEAD_KEYS[i + 2][1] : u1 + (u1 - u0);
      const m0 = 0.5 * (u1 - prevU);
      const m1 = 0.5 * (nextU - u0);
      const a2 = a * a;
      const a3 = a2 * a;
      return (2 * a3 - 3 * a2 + 1) * u0
        + (a3 - 2 * a2 + a) * m0
        + (-2 * a3 + 3 * a2) * u1
        + (a3 - a2) * m1;
    }
  }
  return WHALE_HEAD_KEYS[last][1];
}

/**
 * Smooth horizontal arch drift so:
 *   - Breach (f03-f08): emerges cleanly inside right half of portal (x ~ +1.0 m)
 *   - Airborne apex (f13-f19): full wide dramatic sky span (-2.4..+2.5 m)
 *   - Dive plunge (f23-f29): curves inward to plunge DEAD CENTER inside the left-center of the portal (x ~ -0.7 -> -0.35 m),
 *     keeping the whale locked right at the center of the dive splash ring & light shards!
 */
function evalArchShiftX(t) {
  const breachShift = lerp(-1.12, 0.0, smoothstep(0.50, 1.80, t));
  const diveShift = lerp(0.0, 1.48, smoothstep(2.75, 4.35, t));
  return breachShift + diveShift;
}

const RIBBON_CONFIGS = [
  { leadOff: 0.24, trailLen: 0.58, side: -0.08, up:  0.56, grow:  0.34, width: 0.44, twist:  0.08, violet: 0.90, seed: 0.13 },
  { leadOff: 0.12, trailLen: 0.70, side: -0.26, up:  0.84, grow:  0.48, width: 0.36, twist: -0.15, violet: 1.00, seed: 0.37 },
  { leadOff: 0.34, trailLen: 0.44, side:  0.72, up: -0.44, grow: -0.16, width: 0.30, twist:  0.38, violet: 0.38, seed: 0.59 },
  { leadOff: 0.68, trailLen: 0.68, side:  0.86, up:  0.10, grow:  0.32, width: 0.40, twist:  0.20, violet: 0.26, seed: 0.77 },
  { leadOff: 0.66, trailLen: 0.60, side: -0.80, up:  0.02, grow:  0.24, width: 0.36, twist: -0.24, violet: 0.48, seed: 0.91 }
];

const _mat4 = new Matrix4();
const _pos = new Vector3();
const _quat = new Quaternion();
const _scale = new Vector3();
const _euler = new Euler();
const _zeroMatrix = new Matrix4().makeScale(0, 0, 0);
const _arcPt = { x: 0, y: 0, z: 0 };
const _arcPt2 = { x: 0, y: 0, z: 0 };
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightCol1 = new Color();
const _lightCol2 = new Color();
const _goldCol = new Color('#ffbe48');
const _tealCol = new Color('#1ce8bc');
const _cyanCol = new Color('#36d8ff');
const _violetCol = new Color('#cf40ff');
const _flashCol = new Color('#d0fff6');
const _dummyRimCol = new Color();
const _dummyTintCol = new Color();
const _dummyCrackCol = new Color();
const _dummyDir = new Vector3();

export class AuroraAbility extends ShotAbility {
  constructor(context) {
    super('aurora', context, TOTAL_DURATION);
  }

  createShaders() {
    this.root = new Group();
    this.root.name = 'AuroraLeviathanRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- 1. Sky Portal Disc + Warm Gold Rim Flames ---- */
    this.portalGeo = new PlaneGeometry(6.8, 6.8).rotateX(-Math.PI / 2);
    this.portalMat = createSkyPortalMaterial();
    this.portalMesh = new Mesh(this.portalGeo, this.portalMat);
    this.portalMesh.position.y = 0.022;
    this.portalMesh.layers.set(LAYER.VFX);
    this.portalMesh.renderOrder = 4;
    this.portalMesh.frustumCulled = false;
    this.root.add(this.portalMesh);

    this.rimFloorGeo = new PlaneGeometry(10.6, 10.6).rotateX(-Math.PI / 2);
    this.rimFloorMat = createRimFloorGlowMaterial();
    this.rimFloorMesh = new Mesh(this.rimFloorGeo, this.rimFloorMat);
    this.rimFloorMesh.position.y = 0.030;
    this.rimFloorMesh.layers.set(LAYER.VFX);
    this.rimFloorMesh.renderOrder = 5;
    this.rimFloorMesh.frustumCulled = false;
    this.root.add(this.rimFloorMesh);

    this.rimFlameOuterGeo = buildRimFlameRingGeometry(3.32, 1.24, 0.16);
    this.rimFlameInnerGeo = buildRimFlameRingGeometry(2.84, 0.96, 0.10);
    this.rimFlameMat = createRimFlamesMaterial();

    this.rimFlameOuterMesh = new Mesh(this.rimFlameOuterGeo, this.rimFlameMat);
    this.rimFlameOuterMesh.layers.set(LAYER.VFX);
    this.rimFlameOuterMesh.renderOrder = 7;
    this.rimFlameOuterMesh.frustumCulled = false;

    this.rimFlameInnerMesh = new Mesh(this.rimFlameInnerGeo, this.rimFlameMat);
    this.rimFlameInnerMesh.rotation.y = 1.15;
    this.rimFlameInnerMesh.layers.set(LAYER.VFX);
    this.rimFlameInnerMesh.renderOrder = 7;
    this.rimFlameInnerMesh.frustumCulled = false;
    this.root.add(this.rimFlameOuterMesh, this.rimFlameInnerMesh);

    /* ---- 2. Humpback Whale (Blender GLB with procedural fallback) ---- */
    const whaleGltf = getModel('aurora/whale');
    this.whaleGeo =
      prepareWhaleGeometryFromGLTF(whaleGltf) ?? buildHumpbackWhaleGeometry();
    this.whaleBaseMat = createWhaleMaterial(false);
    this.whaleAddMat = createWhaleMaterial(true);

    this.whaleBaseMesh = new Mesh(this.whaleGeo, this.whaleBaseMat);
    this.whaleBaseMesh.layers.set(LAYER.VFX);
    this.whaleBaseMesh.renderOrder = 12;
    this.whaleBaseMesh.frustumCulled = false;

    this.whaleAddMesh = new Mesh(this.whaleGeo, this.whaleAddMat);
    this.whaleAddMesh.layers.set(LAYER.VFX);
    this.whaleAddMesh.renderOrder = 13;
    this.whaleAddMesh.frustumCulled = false;
    this.root.add(this.whaleBaseMesh, this.whaleAddMesh);

    /* ---- 3. Breach Water Splash Crown ---- */
    this.splashCrownGeo = buildBreachSplashCrownGeometry();
    this.splashCrownMat = createBreachSplashCrownMaterial();
    this.splashCrownMesh = new Mesh(this.splashCrownGeo, this.splashCrownMat);
    this.splashCrownMesh.layers.set(LAYER.VFX);
    this.splashCrownMesh.renderOrder = 14;
    this.splashCrownMesh.frustumCulled = false;
    this.root.add(this.splashCrownMesh);

    /* ---- 4. Trailing Aurora Ribbon Veils ---- */
    this.ribbonGeo = buildAuroraRibbonStripGeometry(64, 4);
    this.ribbonMats = [];
    this.ribbonMeshes = [];
    for (let i = 0; i < RIBBON_CONFIGS.length; i++) {
      const rc = RIBBON_CONFIGS[i];
      const mat = createAuroraRibbonMaterial();
      mat.uniforms.uOffsetLocal.value.set(rc.side, rc.up, rc.grow);
      mat.uniforms.uWidth.value = rc.width;
      mat.uniforms.uTwist.value = rc.twist;
      mat.uniforms.uVioletMix.value = rc.violet;
      mat.uniforms.uSeed.value = rc.seed;

      const mesh = new Mesh(this.ribbonGeo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 10;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.ribbonMats.push(mat);
      this.ribbonMeshes.push(mesh);
    }

    /* ---- 5. Dive Impact: Floor Starburst + Broad Crystalline Shards Crown ---- */
    this.floorImpactGeo = new PlaneGeometry(18.0, 18.0).rotateX(-Math.PI / 2);
    this.floorImpactMat = createFloorImpactMaterial();
    this.floorImpactMesh = new Mesh(this.floorImpactGeo, this.floorImpactMat);
    this.floorImpactMesh.position.y = 0.044;
    this.floorImpactMesh.layers.set(LAYER.VFX);
    this.floorImpactMesh.renderOrder = 8;
    this.floorImpactMesh.frustumCulled = false;
    this.root.add(this.floorImpactMesh);

    this._shardSpecs = buildImpactShardSpecs(IMPACT_SHARD_COUNT);
    this.shardGeo = buildLightShardBladeGeometry();
    this._shardParamsArr = new Float32Array(IMPACT_SHARD_COUNT * 4);
    for (let i = 0; i < IMPACT_SHARD_COUNT; i++) {
      const sp = this._shardSpecs[i];
      this._shardParamsArr[i * 4 + 0] = sp.isViolet;
      this._shardParamsArr[i * 4 + 1] = sp.hueShift;
      this._shardParamsArr[i * 4 + 2] = 0.0;
      this._shardParamsArr[i * 4 + 3] = sp.seed;
    }
    this._shardParamsAttr = new InstancedBufferAttribute(this._shardParamsArr, 4);
    this._shardParamsAttr.setUsage(DynamicDrawUsage);
    this.shardGeo.setAttribute('aShardParams', this._shardParamsAttr);

    this.shardMat = createImpactShardMaterial();
    this.shardMesh = new InstancedMesh(this.shardGeo, this.shardMat, IMPACT_SHARD_COUNT);
    this.shardMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.shardMesh.layers.set(LAYER.VFX);
    this.shardMesh.renderOrder = 15;
    this.shardMesh.frustumCulled = false;
    this.root.add(this.shardMesh);

    /* ---- 6. Huge Smooth Pleated 3D Sky Aurora Curtains (f24-f29+ -> linger) ---- */
    this.curtainGeos = [
      buildSkyAuroraCurtainGeometry({
        radiusX: 4.25, radiusZ: 1.85, centerZ: -1.45,
        arcStart: -Math.PI * 0.90, arcEnd: -Math.PI * 0.10,
        bottomY: 2.48, height: 5.2, pleatAmp: 0.42, pleatFreq: 2.8, pleatPhase: 0.3, hemWaveAmp: 0.18
      }),
      buildSkyAuroraCurtainGeometry({
        radiusX: 5.05, radiusZ: 2.35, centerZ: -2.35,
        arcStart: -Math.PI * 0.94, arcEnd: -Math.PI * 0.06,
        bottomY: 2.75, height: 5.8, pleatAmp: 0.56, pleatFreq: 2.4, pleatPhase: 2.2, hemWaveAmp: 0.24
      }),
      buildSkyAuroraCurtainGeometry({
        radiusX: 3.30, radiusZ: 1.35, centerZ: -0.90,
        arcStart: -Math.PI * 0.84, arcEnd: -Math.PI * 0.16,
        bottomY: 2.62, height: 4.6, pleatAmp: 0.34, pleatFreq: 3.2, pleatPhase: 4.1, hemWaveAmp: 0.16
      })
    ];
    this.curtainMats = [
      createSkyAuroraCurtainMaterial(0.02),
      createSkyAuroraCurtainMaterial(0.22),
      createSkyAuroraCurtainMaterial(-0.14)
    ];
    this.curtainMeshes = this.curtainGeos.map((geo, idx) => {
      const m = new Mesh(geo, this.curtainMats[idx]);
      m.layers.set(LAYER.VFX);
      m.renderOrder = 9;
      m.frustumCulled = false;
      this.root.add(m);
      return m;
    });

    /* ---- 7. GPU Instanced Starlight Particles (plus per-dummy pass-over & impact sparkles) ---- */
    this._particles = buildStarlightParticlesGeometry(TOTAL_PARTICLE_COUNT);
    this.particlesMat = createStarlightParticlesMaterial();
    this.particlesMesh = new Mesh(this._particles.geo, this.particlesMat);
    this.particlesMesh.layers.set(LAYER.VFX);
    this.particlesMesh.renderOrder = 16;
    this.particlesMesh.frustumCulled = false;
    this.root.add(this.particlesMesh);

    this._dummyTiming = {};
    this._resetVisualState();
  }

  get instanceCount() {
    let count = 0;
    if (this.shardMesh?.visible) count += IMPACT_SHARD_COUNT;
    if (this.particlesMesh?.visible) count += TOTAL_PARTICLE_COUNT;
    return count;
  }

  _resetVisualState() {
    this.portalMesh.visible = false;
    this.rimFloorMesh.visible = false;
    this.rimFlameOuterMesh.visible = false;
    this.rimFlameInnerMesh.visible = false;
    this.whaleBaseMesh.visible = false;
    this.whaleAddMesh.visible = false;
    this.splashCrownMesh.visible = false;
    for (const m of this.ribbonMeshes) m.visible = false;
    this.floorImpactMesh.visible = false;
    this.shardMesh.visible = false;
    for (const m of this.curtainMeshes) m.visible = false;
    this.particlesMesh.visible = false;

    for (let i = 0; i < IMPACT_SHARD_COUNT; i++) {
      this.shardMesh.setMatrixAt(i, _zeroMatrix);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
  }

  _initParticles() {
    const { geo, start, vel, params, extra } = this._particles;
    const breachCenter = evalWhaleArc(0.0, evalArchShiftX(1.50), { x: 0, y: 0, z: 0 });
    // Center dive fountain right where the whale plunges in during f24-f29!
    const diveMid = evalWhaleArc(1.0, evalArchShiftX(3.95), { x: 0, y: 0, z: 0 });
    const impactX = diveMid.x;
    const impactZ = diveMid.z;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const i4 = i * 4;

      if (i < 420) {
        // Group A: Dense crisp icy-white & cyan breach splash water droplets (f08-f20)
        const ang = rng.random() * Math.PI * 2;
        const r0 = 0.20 + Math.pow(rng.random(), 0.72) * 1.35;
        const speed = 1.9 + rng.random() * 4.1;
        const elev = 0.42 + rng.random() * 0.96;

        start[i3 + 0] = breachCenter.x + Math.cos(ang) * r0;
        start[i3 + 1] = 0.06 + rng.random() * 0.34;
        start[i3 + 2] = breachCenter.z + Math.sin(ang) * r0;

        vel[i3 + 0] = Math.cos(ang) * Math.cos(elev) * speed * 1.30;
        vel[i3 + 1] = Math.sin(elev) * speed * 1.35;
        vel[i3 + 2] = Math.sin(ang) * Math.cos(elev) * speed * 0.88;

        params[i4 + 0] = 1.05 + rng.random() * 1.45;
        params[i4 + 1] = 0.70 + rng.random() * 0.92;
        params[i4 + 2] = 0.042 + Math.pow(rng.random(), 1.8) * 0.125;
        params[i4 + 3] = rng.random() * 0.48;

        extra[i4 + 0] = 3.9 + rng.random() * 2.2;
        extra[i4 + 1] = 0.72;
        extra[i4 + 2] = rng.random() * 6.283;
        extra[i4 + 3] = 0.0;
      } else if (i < 680) {
        // Group B: Whale wake & drifting starlight motes (f12-f29+ -> 6.4s)
        const isLateMote = i >= 550;
        if (!isLateMote) {
          const arcU = 0.08 + rng.random() * 0.78;
          evalWhaleArc(arcU, 0.0, _arcPt);
          start[i3 + 0] = _arcPt.x + (rng.random() - 0.5) * 1.85;
          start[i3 + 1] = Math.max(0.25, _arcPt.y - 0.45 - rng.random() * 1.85);
          start[i3 + 2] = _arcPt.z + (rng.random() - 0.5) * 1.40;

          vel[i3 + 0] = (rng.random() - 0.5) * 0.42;
          vel[i3 + 1] = 0.18 + rng.random() * 0.62;
          vel[i3 + 2] = (rng.random() - 0.5) * 0.32;

          params[i4 + 0] = 1.70 + rng.random() * 2.00;
          params[i4 + 1] = 1.50 + rng.random() * 1.60;
        } else {
          const ang = rng.random() * Math.PI * 2;
          const rad = 0.35 + Math.pow(rng.random(), 0.72) * 4.5;
          start[i3 + 0] = Math.cos(ang) * rad;
          start[i3 + 1] = 0.18 + rng.random() * 2.3;
          start[i3 + 2] = Math.sin(ang) * rad * 0.75;

          vel[i3 + 0] = (rng.random() - 0.5) * 0.32;
          vel[i3 + 1] = 0.55 + rng.random() * 0.95;
          vel[i3 + 2] = (rng.random() - 0.5) * 0.32;

          params[i4 + 0] = 2.95 + rng.random() * 1.95;
          params[i4 + 1] = 1.75 + rng.random() * 1.80;
        }

        params[i4 + 2] = 0.062 + Math.pow(rng.random(), 1.7) * 0.155;
        params[i4 + 3] = rng.random();

        extra[i4 + 0] = -0.05;
        extra[i4 + 1] = 0.35;
        extra[i4 + 2] = rng.random() * 6.283;
        extra[i4 + 3] = 1.0;
      } else {
        // Group C: Explosive starlight sparkle fountain centered around plunging whale (f24-f29+!)
        const ang = rng.random() * Math.PI * 2;
        const r0 = 0.12 + Math.pow(rng.random(), 0.75) * 1.45;
        const speed = 2.2 + rng.random() * 5.2;
        const elev = 0.42 + rng.random() * 0.94;

        start[i3 + 0] = impactX + Math.cos(ang) * r0;
        start[i3 + 1] = 0.08 + rng.random() * 0.36;
        start[i3 + 2] = impactZ + Math.sin(ang) * r0;

        vel[i3 + 0] = Math.cos(ang) * Math.cos(elev) * speed * 1.15;
        vel[i3 + 1] = Math.sin(elev) * speed * 1.24;
        vel[i3 + 2] = Math.sin(ang) * Math.cos(elev) * speed * 0.80;

        params[i4 + 0] = 3.55 + rng.random() * 0.85;
        params[i4 + 1] = 1.15 + rng.random() * 1.30;
        params[i4 + 2] = 0.058 + Math.pow(rng.random(), 1.6) * 0.165;
        params[i4 + 3] = rng.random();

        extra[i4 + 0] = 2.0 + rng.random() * 1.6;
        extra[i4 + 1] = 1.08;
        extra[i4 + 2] = rng.random() * 6.283;
        extra[i4 + 3] = 2.0;
      }
    }

    /* Group D: Starlight spray sparkles around each dummy as the whale passes over + dive impact splash */
    const dRand = createRng('aurora-dummy-sparkles-v1');
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? ['back', 'left', 'right'];
    let idx = PARTICLE_COUNT;
    for (let d = 0; d < names.length; d++) {
      const name = names[d];
      const info = this._dummyTiming[name];
      const dRoot = dummies?.get(name);
      const bx = dRoot ? dRoot.position.x - this.centre.x : 0;
      const bz = dRoot ? dRoot.position.z - this.centre.z : -DUMMY_RING_RADIUS;
      const tPass = info ? info.tPass : 1.8;
      const tImpact = info ? info.tImpact : 3.85;
      const pushX = info ? info.passDirX : 0;
      const pushZ = info ? info.passDirZ : -1;
      const impX = info ? info.impactDirX : 0;
      const impZ = info ? info.impactDirZ : -1;

      for (let k = 0; k < DUMMY_SPARKLES_PER_DUMMY; k++) {
        const i3 = idx * 3;
        const i4 = idx * 4;
        idx++;

        if (k < 32) {
          // Whale pass-over starlight spray & shimmering wake motes enveloping the dummy
          const ang = dRand.random() * Math.PI * 2;
          const r0 = 0.18 + dRand.random() * 0.68;
          start[i3 + 0] = bx + Math.cos(ang) * r0;
          start[i3 + 1] = 0.65 + dRand.random() * 2.15;
          start[i3 + 2] = bz + Math.sin(ang) * r0;

          const driftSpd = 0.55 + dRand.random() * 1.15;
          vel[i3 + 0] = pushX * driftSpd + (dRand.random() - 0.5) * 0.75;
          vel[i3 + 1] = 0.30 + dRand.random() * 0.95;
          vel[i3 + 2] = pushZ * driftSpd + (dRand.random() - 0.5) * 0.75;

          params[i4 + 0] = Math.max(0.72, tPass - 0.22 + dRand.random() * 0.78);
          params[i4 + 1] = 0.85 + dRand.random() * 0.95;
          params[i4 + 2] = 0.085 + Math.pow(dRand.random(), 1.4) * 0.145;
          params[i4 + 3] = 0.35 + dRand.random() * 0.65;

          extra[i4 + 0] = -0.15; // buoyant starlight spray
          extra[i4 + 1] = 0.65;
          extra[i4 + 2] = dRand.random() * 6.283;
          extra[i4 + 3] = 1.0;
        } else {
          // Dive splash ring impact starlight shards bursting off the dummy
          const ang = dRand.random() * Math.PI * 2;
          const r0 = 0.14 + dRand.random() * 0.45;
          start[i3 + 0] = bx + Math.cos(ang) * r0;
          start[i3 + 1] = 0.85 + dRand.random() * 1.65;
          start[i3 + 2] = bz + Math.sin(ang) * r0;

          const burstSpd = 1.6 + dRand.random() * 2.8;
          vel[i3 + 0] = impX * burstSpd + Math.cos(ang) * 0.95;
          vel[i3 + 1] = 1.15 + dRand.random() * 2.10;
          vel[i3 + 2] = impZ * burstSpd + Math.sin(ang) * 0.95;

          params[i4 + 0] = tImpact + dRand.random() * 0.14;
          params[i4 + 1] = 0.75 + dRand.random() * 0.85;
          params[i4 + 2] = 0.09 + Math.pow(dRand.random(), 1.4) * 0.14;
          params[i4 + 3] = 0.42 + dRand.random() * 0.58;

          extra[i4 + 0] = 2.4 + dRand.random() * 1.2;
          extra[i4 + 1] = 0.95;
          extra[i4 + 2] = dRand.random() * 6.283;
          extra[i4 + 3] = 2.0;
        }
      }
    }

    geo.attributes.aStart.needsUpdate = true;
    geo.attributes.aVel.needsUpdate = true;
    geo.attributes.aParams.needsUpdate = true;
    geo.attributes.aExtra.needsUpdate = true;
  }

  /**
   * Evaluate minimum proximity between a dummy at local (dx, dz) and the visible
   * spine of the breaching/arcing whale at time `t`.
   */
  _evalWhaleProximity(t, dx, dz) {
    const headU = evalWhaleHeadU(t);
    const tailU = headU - WHALE_ARC_SPAN;
    const uLo = Math.max(0.0, tailU);
    const uHi = Math.min(1.0, headU);
    if (uHi <= uLo + 0.01) {
      return { prox: 0, minDist: 99, nearestX: 0, nearestZ: 0, nearestU: 0.5 };
    }

    const archShiftX = evalArchShiftX(t);
    let minDist = 99;
    let nearestX = 0;
    let nearestZ = 0;
    let nearestU = uHi;
    const samples = 7;

    for (let s = 0; s < samples; s++) {
      const u = lerp(uLo, uHi, s / (samples - 1));
      evalWhaleArc(u, archShiftX, _arcPt);
      if (_arcPt.y < 0.04) continue;
      const d = Math.hypot(dx - _arcPt.x, (2.0 - _arcPt.y) * 0.45, dz - _arcPt.z);
      if (d < minDist) {
        minDist = d;
        nearestX = _arcPt.x;
        nearestZ = _arcPt.z;
        nearestU = u;
      }
    }

    const distProx = smoothstep(7.2, 2.75, minDist);
    const overheadProx =
      smoothstep(3.8, 0.35, Math.abs(dx - nearestX)) *
      smoothstep(6.2, 4.4, Math.abs(dz - nearestZ));
    const whaleEnv = smoothstep(T_WHALE_START + 0.06, 0.72, t) * (1.0 - smoothstep(3.45, 4.35, t));
    const prox = clamp(Math.max(distProx, overheadProx * 0.86), 0, 1) * whaleEnv;
    return { prox, minDist, nearestX, nearestZ, nearestU };
  }

  /**
   * Compute deterministic pass-over push times and dive splash ring impact times
   * from the whale arc and floor impact shader expansion curves.
   */
  _computeDummyTimings() {
    this._dummyTiming = {};
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? ['back', 'left', 'right'];

    for (const name of names) {
      const dRoot = dummies?.get(name);
      const dx = dRoot ? dRoot.position.x - this.centre.x : 0;
      const dz = dRoot ? dRoot.position.z - this.centre.z : -DUMMY_RING_RADIUS;

      // 1. Find exact closest whale pass-over timestamp across breach/arc (t = 0.50..3.25)
      let bestT = 1.80;
      let bestProx = -1;
      let bestNearestX = 0;
      let bestNearestZ = 0;
      let bestU = 0.5;
      for (let i = 0; i <= 110; i++) {
        const ts = lerp(0.50, 3.25, i / 110);
        const res = this._evalWhaleProximity(ts, dx, dz);
        if (res.prox > bestProx) {
          bestProx = res.prox;
          bestT = ts;
          bestNearestX = res.nearestX;
          bestNearestZ = res.nearestZ;
          bestU = res.nearestU;
        }
      }

      // Blend whale travel tangent + outward wake push away from whale spine
      const sh = evalArchShiftX(bestT);
      evalWhaleArc(Math.max(0, bestU - 0.04), sh, _arcPt);
      evalWhaleArc(Math.min(1, bestU + 0.04), sh, _arcPt2);
      const tanX = _arcPt2.x - _arcPt.x;
      const tanZ = _arcPt2.z - _arcPt.z;
      const tanLen = Math.hypot(tanX, tanZ) || 1;
      const awayX = dx - bestNearestX;
      const awayZ = dz - bestNearestZ;
      const awayLen = Math.hypot(awayX, awayZ) || 1;
      let passDirX = (tanX / tanLen) * 0.55 + (awayX / awayLen) * 0.45;
      let passDirZ = (tanZ / tanLen) * 0.55 + (awayZ / awayLen) * 0.45;
      const pLen = Math.hypot(passDirX, passDirZ) || 1;
      passDirX /= pLen;
      passDirZ /= pLen;

      // 2. Solve when floor aurora starburst front (`0.86 * maxR(t)`) reaches this dummy
      let tImpact = 3.92;
      let impCenterX = -0.9;
      let impCenterZ = -0.08;
      for (let ts = T_IMPACT_BURST + 0.08; ts <= 4.30; ts += 0.005) {
        const burstProg = saturate((ts - T_DIVE_TOUCH) / 1.25);
        const maxR = lerp(2.6, 8.8, smoothstep(0.0, 1.0, burstProg));
        evalWhaleArc(1.0, evalArchShiftX(ts), _arcPt);
        const dist = Math.hypot(dx - _arcPt.x, dz - _arcPt.z);
        if (maxR * 0.86 >= dist) {
          tImpact = ts;
          impCenterX = _arcPt.x;
          impCenterZ = _arcPt.z;
          break;
        }
      }

      const idX = dx - impCenterX;
      const idZ = dz - impCenterZ;
      const idLen = Math.hypot(idX, idZ) || 1;
      const impactDirX = idX / idLen;
      const impactDirZ = idZ / idLen;
      const impactDist = idLen;

      this._dummyTiming[name] = {
        dx,
        dz,
        tPass: bestT,
        passDirX,
        passDirZ,
        tImpact,
        impactDirX,
        impactDirZ,
        impactDist
      };
    }
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);

    this._impactTriggered = false;
    this._computeDummyTimings();
    this._initParticles();
    this._resetVisualState();

    // Schedule deterministic whale pass-over gentle pushes + dive splash ring strong knockbacks
    const dummies = this.ctx.dummies;
    if (dummies?.hit) {
      const impactTwists = { back: 0.20, left: -0.24, right: 0.22 };
      for (const name of dummies.names) {
        const info = this._dummyTiming[name];
        if (!info) continue;

        // 1. Gentle wake push as the whale arcs past overhead (f08 right -> f13 back -> f18 left)
        const passStrength = name === 'left' ? 0.38 : name === 'right' ? 0.34 : 0.28;
        _dummyDir.set(info.passDirX, 0, info.passDirZ);
        dummies.hit(name, {
          strength: passStrength,
          dir: _dummyDir,
          time: info.tPass,
          stiffness: 42,
          damping: 0.42,
          twist: (name === 'left' ? -1 : 1) * 0.08,
          flashColor: '#5cf5de',
          flashIntensity: 0.28
        });

        // 2. Dive splash ring IMPACT (f25-f27): strong knockback + crisp teal flash
        const distFactor = clamp(lerp(1.14, 0.92, (info.impactDist - 4.0) / 1.8), 0.92, 1.15);
        _dummyDir.set(info.impactDirX, 0, info.impactDirZ);
        dummies.hit(name, {
          strength: distFactor,
          dir: _dummyDir,
          time: info.tImpact,
          stiffness: 78,
          damping: 0.23,
          twist: impactTwists[name] ?? 0.20,
          flashColor: '#28f5d4',
          flashIntensity: 0.96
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

  _sync(t, dt) {
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const lingerFade = 1.0 - smoothstep(T_LINGER_FADE, this.duration - 0.08, t);

    if (t >= T_IMPACT_BURST && !this._impactTriggered) {
      this._impactTriggered = true;
      this.ctx.flash?.trigger?.(_flashCol, 0.010, 0.001);
      this.ctx.shake?.add?.(0.09 * settings.global.explosionIntensity, 5.0, 20);
    }

    const cDeep = getColor(cfg.colorDeep);
    const cNebula = getColor(cfg.colorNebula);
    const cTeal = getColor(cfg.colorTeal);
    const cMint = getColor(cfg.colorMint);
    const cMagenta = getColor(cfg.colorMagenta);
    const cGold = getColor(cfg.colorGold);

    const headU = evalWhaleHeadU(t);
    const archShiftX = evalArchShiftX(t);
    const rollBase = lerp(0.36, 0.14, smoothstep(0.75, 2.35, t)) - 0.18 * smoothstep(2.75, 3.95, t);

    const breachPos = evalWhaleArc(0.0, archShiftX, { x: 0, y: 0, z: 0 });
    // Lock impact ring center directly to the whale's exact waterline entry coordinate!
    const diveEntry = evalWhaleArc(1.0, archShiftX, { x: 0, y: 0, z: 0 });
    const impactX = diveEntry.x;
    const impactZ = diveEntry.z;

    /* ---- 1. Sky Portal + Warm Gold Rim Flames + Rune Glow ---- */
    const portalIn = smoothstep(T_PORTAL_OPEN, T_PORTAL_OPEN + 0.14, t);
    const portalOut = 1.0 - smoothstep(4.50, 5.50, t);
    const portalAlpha = portalIn * portalOut;

    const flameIn = smoothstep(T_FLAMES_START, T_FLAMES_START + 0.12, t);
    const flameOut = 1.0 - smoothstep(0.88, T_FLAMES_END, t);
    const flameAlpha = flameIn * flameOut;

    if (portalAlpha > 0.004) {
      this.portalMesh.visible = true;
      const pU = this.portalMat.uniforms;
      pU.uOpacity.value = portalAlpha * gOp;
      pU.uRadius.value = cfg.portalRadius * lerp(0.86, 1.0, Easing.outCubic(portalIn));
      pU.uIntensity.value = cfg.portalIntensity;
      pU.uWarmRim.value = flameAlpha;
      pU.uBreachRipple.value = smoothstep(0.75, 1.25, t) * (1.0 - smoothstep(2.15, 2.90, t));
      pU.uDiveRipple.value = smoothstep(T_DIVE_TOUCH, 3.65, t) * (1.0 - smoothstep(4.25, 5.00, t));
      pU.uDiveProgress.value = saturate((t - T_DIVE_TOUCH) / 1.15);
      pU.uBreachPos.value.set(breachPos.x, 0, breachPos.z);
      pU.uDivePos.value.set(impactX, 0, impactZ);
      pU.uColorDeep.value.copy(cDeep);
      pU.uColorNebula.value.copy(cNebula);
      pU.uColorCyan.value.copy(cTeal);
      pU.uColorViolet.value.copy(cMagenta);
    } else {
      this.portalMesh.visible = false;
    }

    if (flameAlpha > 0.004) {
      this.rimFlameOuterMesh.visible = true;
      this.rimFlameInnerMesh.visible = true;
      this.rimFloorMesh.visible = true;

      const flameScaleY = lerp(0.55, 1.04, flameIn) * (0.65 + 0.35 * flameOut);
      this.rimFlameOuterMesh.scale.set(1.0, flameScaleY, 1.0);
      this.rimFlameInnerMesh.scale.set(1.0, flameScaleY * 0.82, 1.0);
      this.rimFlameMat.uniforms.uOpacity.value = flameAlpha * gOp;
      this.rimFlameMat.uniforms.uIntensity.value = cfg.rimFlameIntensity;
      this.rimFlameMat.uniforms.uColorGoldDeep.value.copy(cGold);

      this.rimFloorMat.uniforms.uOpacity.value = flameAlpha * gOp;
      this.rimFloorMat.uniforms.uIntensity.value = cfg.rimFlameIntensity * 0.82;
      this.rimFloorMat.uniforms.uColorGoldDeep.value.copy(cGold);
    } else {
      this.rimFlameOuterMesh.visible = false;
      this.rimFlameInnerMesh.visible = false;
      this.rimFloorMesh.visible = false;
    }

    if (this.ctx.runes?.setGlow) {
      const earlyGold = smoothstep(0.28, 0.44, t) * (1.0 - smoothstep(0.85, 1.45, t));
      const sustainGold = smoothstep(0.32, 0.65, t) * (1.0 - smoothstep(4.45, 5.85, t));
      const impactTint = smoothstep(T_IMPACT_BURST, 4.05, t) * (1.0 - smoothstep(4.55, 5.45, t));
      const runePower = (0.44 * sustainGold + 0.60 * earlyGold) * cfg.runeIntensity;
      if (runePower > 0.01) {
        _lightCol1.copy(cGold).lerp(cTeal, impactTint * 0.30);
        this.ctx.runes.setGlow(_lightCol1, runePower);
      } else {
        this.ctx.runes.setGlow(cGold, 0);
      }
    }

    /* ---- 2. Procedural Humpback Whale ---- */
    const whaleVisible = t >= T_WHALE_START && t < 5.12;
    this.whaleBaseMesh.visible = whaleVisible;
    this.whaleAddMesh.visible = whaleVisible;

    if (whaleVisible) {
      const wAppear = smoothstep(T_WHALE_START, T_WHALE_START + 0.14, t);
      const wExit = 1.0 - smoothstep(4.65, 5.08, t);
      const wAlpha = wAppear * wExit * gOp;
      const magentaRamp = lerp(0.28, 0.85, smoothstep(0.85, 2.55, t)) * cfg.whaleMagenta;

      for (const mat of [this.whaleBaseMat, this.whaleAddMat]) {
        const u = mat.uniforms;
        u.uHeadU.value = headU;
        u.uArcSpan.value = WHALE_ARC_SPAN;
        u.uArchShiftX.value = archShiftX;
        u.uRollBase.value = rollBase;
        u.uWhaleScale.value = cfg.whaleScale;
        u.uTailFlex.value = 0.09 + 0.06 * smoothstep(1.2, 2.8, t);
        u.uOpacity.value = wAlpha;
        u.uIntensity.value = cfg.whaleIntensity;
        u.uMagentaMix.value = magentaRamp;
        u.uFresnelScale.value = settings.global.fresnel;
        u.uColorTeal.value.copy(cTeal);
        u.uColorMint.value.copy(cMint);
        u.uColorMagenta.value.copy(cMagenta);
      }
    }

    /* ---- 3. Breach Water Splash Crown ---- */
    if (t >= T_SPLASH_START && t < T_SPLASH_END) {
      this.splashCrownMesh.visible = true;
      const spU = saturate((t - T_SPLASH_START) / (T_SPLASH_END - T_SPLASH_START));
      const spIn = smoothstep(T_SPLASH_START, T_SPLASH_START + 0.22, t);
      const spOut = 1.0 - smoothstep(2.05, T_SPLASH_END, t);

      this.splashCrownMesh.position.set(breachPos.x, 0.01, breachPos.z);
      this.splashCrownMesh.rotation.y = 0.4 + spU * 0.25;
      this.splashCrownMat.uniforms.uProgress.value = spU;
      this.splashCrownMat.uniforms.uOpacity.value = spIn * spOut * gOp;
      this.splashCrownMat.uniforms.uIntensity.value = cfg.splashIntensity;
    } else {
      this.splashCrownMesh.visible = false;
    }

    /* ---- 4. Trailing Aurora Ribbon Veils ---- */
    const ribbonEnvIn = smoothstep(0.95, 1.55, t);
    const ribbonEnvOut = 1.0 - smoothstep(4.25, 5.15, t);
    const ribbonEnv = ribbonEnvIn * ribbonEnvOut;

    if (ribbonEnv > 0.004) {
      for (let i = 0; i < RIBBON_CONFIGS.length; i++) {
        const rc = RIBBON_CONFIGS[i];
        const mesh = this.ribbonMeshes[i];
        const mat = this.ribbonMats[i];

        const tailGate = i >= 3 ? smoothstep(1.90, 2.55, t) : 1.0;
        const rAlpha = ribbonEnv * tailGate;
        if (rAlpha <= 0.004) {
          mesh.visible = false;
          continue;
        }

        mesh.visible = true;
        const startU = Math.min(1.04, headU - rc.leadOff);
        const endU = Math.max(-0.04, startU - rc.trailLen);
        if (startU <= 0.03 || startU <= endU + 0.04) {
          mesh.visible = false;
          continue;
        }

        const u = mat.uniforms;
        u.uStartU.value = startU;
        u.uEndU.value = endU;
        u.uArchShiftX.value = archShiftX;
        u.uRollBase.value = rollBase;
        u.uOpacity.value = rAlpha * (i >= 3 ? 0.90 : 0.76) * gOp;
        u.uIntensity.value = cfg.ribbonIntensity;
        u.uColorGreen.value.copy(cTeal);
        u.uColorViolet.value.copy(cMagenta);
      }
    } else {
      for (const m of this.ribbonMeshes) m.visible = false;
    }

    /* ---- 5. Dive Splash Ring (IMPACT) — Locked to Plunging Whale! ---- */
    const floorImpactIn = smoothstep(T_DIVE_TOUCH, 3.72, t);
    const floorImpactOut = 1.0 - smoothstep(4.45, 5.55, t);
    const floorImpactAlpha = floorImpactIn * floorImpactOut;

    if (floorImpactAlpha > 0.004) {
      this.floorImpactMesh.visible = true;
      this.floorImpactMesh.position.set(impactX, 0.044, impactZ);
      const burstProg = saturate((t - T_DIVE_TOUCH) / 1.25);
      const ringOnly = 1.0 - smoothstep(3.45, 3.78, t);

      const fu = this.floorImpactMat.uniforms;
      fu.uOpacity.value = floorImpactAlpha * gOp;
      fu.uProgress.value = burstProg;
      fu.uRingOnly.value = ringOnly;
      fu.uIntensity.value = cfg.floorBurstIntensity;
      fu.uColorGreen.value.copy(cTeal);
      fu.uColorMagenta.value.copy(cMagenta);
    } else {
      this.floorImpactMesh.visible = false;
    }

    const shardsOut = 1.0 - smoothstep(4.35, 5.40, t);
    const shardsActive = t >= T_IMPACT_BURST - 0.04 && shardsOut > 0.004;
    this.shardMesh.visible = shardsActive;

    if (shardsActive) {
      this.shardMat.uniforms.uOpacity.value = gOp;
      this.shardMat.uniforms.uIntensity.value = cfg.impactShardIntensity;
      this.shardMat.uniforms.uColorGreen.value.copy(cTeal);
      this.shardMat.uniforms.uColorMagenta.value.copy(cMagenta);

      for (let i = 0; i < IMPACT_SHARD_COUNT; i++) {
        const sp = this._shardSpecs[i];
        const st = t - (T_IMPACT_BURST - 0.02) - sp.delay;
        if (st <= 0) {
          this.shardMesh.setMatrixAt(i, _zeroMatrix);
          this._shardParamsArr[i * 4 + 2] = 0.0;
          continue;
        }

        const growU = saturate(st / 0.42);
        const expand = Easing.outCubic(growU);
        const radiusDrift = sp.baseRadius + expand * 0.85 + st * 0.42;
        const lenNow = sp.length * lerp(0.20, 1.15, expand) * (1.0 - 0.22 * smoothstep(0.85, 1.65, st));
        const widNow = sp.width * lerp(0.65, 1.02, expand) * (1.0 - 0.40 * smoothstep(0.75, 1.65, st));
        const alpha = smoothstep(0.0, 0.08, st) * shardsOut;

        const cx = impactX + Math.cos(sp.angle) * radiusDrift;
        const cz = impactZ + Math.sin(sp.angle) * radiusDrift;
        _pos.set(cx, 0.03, cz);

        _euler.set(0, -sp.angle + Math.PI * 0.5, 0, 'YXZ');
        _euler.x = sp.tilt + 0.12 * expand;
        _quat.setFromEuler(_euler);

        _scale.set(Math.max(0.001, widNow), Math.max(0.001, lenNow), Math.max(0.001, widNow));
        _mat4.compose(_pos, _quat, _scale);
        this.shardMesh.setMatrixAt(i, _mat4);
        this._shardParamsArr[i * 4 + 2] = alpha;
      }
      this.shardMesh.instanceMatrix.needsUpdate = true;
      this._shardParamsAttr.needsUpdate = true;
    }

    /* ---- 6. Huge Smooth Pleated Sky Aurora Curtains ---- */
    const curtainIn = smoothstep(T_IMPACT_BURST - 0.06, T_CURTAIN_PEAK - 0.18, t);
    const curtainOut = 1.0 - smoothstep(T_LINGER_FADE, this.duration - 0.10, t);
    const curtainAlpha = curtainIn * curtainOut;

    if (curtainAlpha > 0.004) {
      const grow = Easing.outCubic(saturate((t - (T_IMPACT_BURST - 0.06)) / 0.85));
      const layerWeights = [1.0, 0.86, 0.62];
      for (let i = 0; i < this.curtainMeshes.length; i++) {
        this.curtainMeshes[i].visible = true;
        const cu = this.curtainMats[i].uniforms;
        cu.uOpacity.value = curtainAlpha * layerWeights[i] * gOp;
        cu.uGrow.value = grow;
        cu.uIntensity.value = cfg.curtainIntensity;
        cu.uWaveSpeed.value = cfg.curtainWaveSpeed;
        cu.uColorBottom.value.copy(cMint);
        cu.uColorMidGreen.value.copy(cTeal);
        cu.uColorMagenta.value.copy(cMagenta);
      }
    } else {
      for (const m of this.curtainMeshes) m.visible = false;
    }

    /* ---- 7. GPU Instanced Starlight Particles ---- */
    const particlesActive = t >= 0.70 && lingerFade > 0.004;
    this.particlesMesh.visible = particlesActive;
    if (particlesActive) {
      const pu = this.particlesMat.uniforms;
      pu.uShotTime.value = t;
      pu.uSizeScale.value = settings.global.particleSize;
      pu.uLingerFade.value = lingerFade;
      pu.uOpacity.value = gOp;
      pu.uIntensity.value = cfg.motesIntensity;
      pu.uColorGreen.value.copy(cTeal);
      pu.uColorViolet.value.copy(cMagenta);
    }

    /* ---- 8. Dynamic Pooled Scene Lights ---- */
    const lScale = cfg.lightIntensity * settings.global.lightIntensity;

    if (this.light) {
      const impactPulse = smoothstep(T_DIVE_TOUCH, 3.85, t) * (1.0 - smoothstep(4.45, 5.65, t));
      if (impactPulse > 0.02) {
        _lightPos1.set(this.centre.x + impactX, 1.0, this.centre.z + impactZ);
        _lightCol1.copy(cTeal).lerp(cMagenta, 0.40);
        this.ctx.lights.set(this.light, _lightPos1, _lightCol1, 12.5 * impactPulse * lScale, 14, dt);
      } else if (flameAlpha > 0.02) {
        _lightPos1.set(this.centre.x, 1.05, this.centre.z);
        this.ctx.lights.set(this.light, _lightPos1, _goldCol, 11.5 * flameAlpha * lScale, 13, dt);
      } else {
        this.ctx.lights.set(this.light, _lightPos1.set(this.centre.x, 0.85, this.centre.z), cNebula, portalAlpha * 3.5 * lScale, 10, dt);
      }
    }

    if (this.upperLight) {
      if (curtainAlpha > 0.08) {
        _lightPos2.set(this.centre.x, 4.4, this.centre.z - 1.5);
        _lightCol2.copy(cTeal).lerp(cMagenta, 0.42);
        this.ctx.lights.set(this.upperLight, _lightPos2, _lightCol2, 9.0 * curtainAlpha * lScale, 17, dt);
      } else if (whaleVisible) {
        const midU = Math.max(0.05, Math.min(0.95, headU - WHALE_ARC_SPAN * 0.42));
        evalWhaleArc(midU, archShiftX, _arcPt);
        _lightPos2.set(this.centre.x + _arcPt.x, Math.max(0.7, _arcPt.y), this.centre.z + _arcPt.z);
        _lightCol2.copy(cTeal).lerp(cMagenta, 0.25 * smoothstep(1.2, 2.8, t));
        const wEnv = smoothstep(0.35, 1.1, t) * (1.0 - smoothstep(4.4, 5.05, t));
        this.ctx.lights.set(this.upperLight, _lightPos2, _lightCol2, 8.5 * wEnv * lScale, 13, dt);
      } else {
        this.ctx.lights.set(this.upperLight, _lightPos2.set(this.centre.x, 2.0, this.centre.z), cTeal, 0, 1, dt);
      }
    }

    /* ---- 9. Training Dummy Reactions: Whale Passing Light -> Dive Impact Cracks & Aurora Rim ---- */
    const dummies = this.ctx.dummies;
    if (dummies?.setStatus && dummies?.setTint && dummies?.setRim) {
      const violetRamp = smoothstep(1.15, 2.95, t);
      const curtainRimEnv = curtainAlpha;

      for (let d = 0; d < dummies.names.length; d++) {
        const name = dummies.names[d];
        const info = this._dummyTiming[name];
        if (!info) continue;

        // 1. Distance-driven passing teal-green / violet aurora light as the whale arcs over (f03-f25)
        const { prox } = this._evalWhaleProximity(t, info.dx, info.dz);
        const auroraWave = 0.5 + 0.5 * Math.sin(t * 2.2 + d * 2.1);
        const passVioletMix = clamp(violetRamp * 0.55 * (0.45 + 0.55 * auroraWave), 0, 0.72);

        // 2. Dive splash ring impact glowing teal-violet cracks (f25-f27+), fading with the curtains
        const postImp = Math.max(0, t - info.tImpact);
        const crackIn = smoothstep(info.tImpact - 0.02, info.tImpact + 0.06, t);
        const crackAmt = crackIn * curtainOut;
        const impactPop = t >= info.tImpact ? Math.exp(-postImp * 3.0) : 0.0;
        const crackGlow = lerp(0.88, 1.25, impactPop) * (0.88 + 0.12 * Math.sin(t * 3.2 + d * 1.9));

        // Saturated teal-to-violet aurora palette on cracks (shifts cleanly through electric cyan, never muddy)
        const crackHueShift = clamp(
          (1.0 - impactPop * 0.85) * (0.35 + 0.48 * Math.sin(t * 1.7 + d * 2.2) * 0.5 + 0.24),
          0,
          1
        );
        if (crackHueShift < 0.5) {
          _dummyCrackCol.copy(_tealCol).lerp(_cyanCol, crackHueShift * 2.0);
        } else {
          _dummyCrackCol.copy(_cyanCol).lerp(_violetCol, (crackHueShift - 0.5) * 2.0);
        }
        dummies.setStatus(name, 'crack', crackAmt, {
          color: _dummyCrackCol,
          glow: crackGlow,
          scale: 5.4
        });

        // 3. Passing whale tint + lingering aurora curtain wash on surface
        const tintAmt = clamp(prox * 0.68 + curtainRimEnv * 0.30, 0, 0.78);
        const tintViolet = clamp(passVioletMix + curtainRimEnv * (0.35 + 0.40 * auroraWave), 0, 0.82);
        if (tintViolet < 0.5) {
          _dummyTintCol.copy(_tealCol).lerp(_cyanCol, tintViolet * 2.0);
        } else {
          _dummyTintCol.copy(_cyanCol).lerp(_violetCol, (tintViolet - 0.5) * 2.0);
        }
        dummies.setTint(name, _dummyTintCol, tintAmt);

        // 4. Passing whale rim + lingering aurora-tinted rim while curtains hang, fading cleanly to rest
        const rimWeight = clamp(prox * 0.90 + curtainRimEnv * 0.92 + impactPop * 0.50, 0, 1);
        const rimViolet = clamp(
          passVioletMix * 0.65 + curtainRimEnv * (0.45 + 0.45 * (1.0 - auroraWave)),
          0,
          0.88
        );
        // Keep teal and violet contrasting: when cracks swing teal, rim swings violet & vice versa
        _dummyRimCol.set('#3fd8ff');
        if (rimWeight > 0.005) {
          const targetRim = _lightCol1.copy(_tealCol).lerp(_violetCol, rimViolet);
          _dummyRimCol.lerp(targetRim, rimWeight);
        }
        const rimInt = 2.15 + prox * 0.65 + impactPop * 0.55 + curtainRimEnv * 0.42;
        dummies.setRim(name, _dummyRimCol, rimInt);
      }
    }
  }

  dispose() {
    this.portalGeo.dispose();
    this.portalMat.dispose();
    this.rimFloorGeo.dispose();
    this.rimFloorMat.dispose();
    this.rimFlameOuterGeo.dispose();
    this.rimFlameInnerGeo.dispose();
    this.rimFlameMat.dispose();
    this.whaleGeo.dispose();
    this.whaleBaseMat.dispose();
    this.whaleAddMat.dispose();
    this.splashCrownGeo.dispose();
    this.splashCrownMat.dispose();
    this.ribbonGeo.dispose();
    for (const m of this.ribbonMats) m.dispose();
    this.floorImpactGeo.dispose();
    this.floorImpactMat.dispose();
    this.shardGeo.dispose();
    this.shardMat.dispose();
    for (const g of this.curtainGeos) g.dispose();
    for (const m of this.curtainMats) m.dispose();
    this._particles.geo.dispose();
    this.particlesMat.dispose();
    super.dispose();
  }
}
