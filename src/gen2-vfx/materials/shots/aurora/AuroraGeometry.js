import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  PlaneGeometry
} from 'three';
import { rng } from '../../../utils/rng.js';

/**
 * Procedural geometries for Aurora Leviathan (Iteration 3):
 *   - Non-wrapping parabolic-elliptical breach arc
 *   - Rim flame rings aligned snugly to inner/mid rune circle
 *   - Curling liquid splash crown (natural outward wave lip!)
 *   - Sleek trailing aurora ribbons
 *   - Broad crystalline 3D radial impact light shards angled cleanly upward in a splash crown!
 *   - Smooth grand pleated 3D sky aurora curtains (no pointy V-zigzags!)
 */

export const ARC_PHI_START = -0.3639;
export const ARC_PHI_END = 3.5055;

function evalCoreArc(u, archShiftX) {
  const phi = ARC_PHI_START + (ARC_PHI_END - ARC_PHI_START) * u;
  const x = 0.08 + 2.45 * Math.cos(phi) + 0.22 * Math.sin(2.0 * phi) + archShiftX;
  const y = 1.05 + 2.95 * Math.sin(phi);
  const z = -0.22 + 0.44 * Math.sin(u * Math.PI) + 0.14 * u;
  return { x, y, z };
}

export function evalWhaleArc(u, archShiftX = 0, out = { x: 0, y: 0, z: 0 }) {
  if (u < 0.0) {
    const p0 = evalCoreArc(0.0, archShiftX);
    const p1 = evalCoreArc(0.01, archShiftX);
    out.x = p0.x + (p1.x - p0.x) * 100.0 * u;
    out.y = p0.y + (p1.y - p0.y) * 100.0 * u;
    out.z = p0.z + (p1.z - p0.z) * 100.0 * u;
    return out;
  }
  if (u > 1.0) {
    const p0 = evalCoreArc(0.99, archShiftX);
    const p1 = evalCoreArc(1.0, archShiftX);
    const du = u - 1.0;
    out.x = p1.x + (p1.x - p0.x) * 100.0 * du;
    out.y = p1.y + (p1.y - p0.y) * 100.0 * du;
    out.z = p1.z + (p1.z - p0.z) * 100.0 * du;
    return out;
  }
  const p = evalCoreArc(u, archShiftX);
  out.x = p.x;
  out.y = p.y;
  out.z = p.z;
  return out;
}

/* -------------------------------------------------------------------------- */
/* 1. Warm Gold Rim Flame Curtain Ring (f03-f08)                              */
/* -------------------------------------------------------------------------- */
export function buildRimFlameRingGeometry(radius = 3.15, height = 1.25, flare = 0.16) {
  const geo = new CylinderGeometry(radius + flare, radius, height, 84, 12, true);
  geo.translate(0, height * 0.5 + 0.012, 0);
  return geo;
}

/* -------------------------------------------------------------------------- */
/* 2. Curling Liquid Breach Water Splash Crown (f08-f20)                      */
/* -------------------------------------------------------------------------- */
export function buildBreachSplashCrownGeometry() {
  // Organic curling fountain splash sheets (curving outward & rolling at the lip like real water!)
  const layers = [
    { rBot: 0.42, rTop: 1.85, h: 1.38, curl: 0.22, yOff: 0.02, seed: 0.13 },
    { rBot: 0.65, rTop: 2.35, h: 0.96, curl: 0.28, yOff: 0.02, seed: 0.59 }
  ];

  const positions = [];
  const uvs = [];
  const seeds = [];
  const indices = [];

  const radSegs = 60;
  const hSegs = 14;

  for (const lay of layers) {
    const base = positions.length / 3;
    for (let j = 0; j <= hSegs; j++) {
      const v = j / hSegs;
      // Water shoots up steeply, then flares gracefully outward and curls over at top!
      const flare = Math.pow(v, 0.85) + lay.curl * Math.pow(v, 2.4);
      const rBase = lay.rBot + (lay.rTop - lay.rBot) * flare;
      const yBase = lay.yOff + lay.h * Math.sin(v * Math.PI * 0.72);

      for (let i = 0; i <= radSegs; i++) {
        const u = i / radSegs;
        const a = u * Math.PI * 2;
        const wave = 1.0 + 0.20 * Math.sin(a * 5.0 + lay.seed * 19.0) * v
          + 0.12 * Math.cos(a * 9.0 - lay.seed * 13.0) * v;
        const r = rBase * wave;
        positions.push(Math.cos(a) * r, yBase, Math.sin(a) * r);
        uvs.push(u, v);
        seeds.push(lay.seed);
      }
    }

    const stride = radSegs + 1;
    for (let j = 0; j < hSegs; j++) {
      for (let i = 0; i < radSegs; i++) {
        const a = base + j * stride + i;
        const b = base + (j + 1) * stride + i;
        const d = base + j * stride + (i + 1);
        const e = base + (j + 1) * stride + (i + 1);
        indices.push(a, b, d, b, e, d);
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setAttribute('aSeed', new BufferAttribute(new Float32Array(seeds), 1));
  geo.setIndex(indices);
  return geo;
}

/* -------------------------------------------------------------------------- */
/* 3. Trailing Aurora Ribbon Strip (GPU arc-bent)                             */
/* -------------------------------------------------------------------------- */
export function buildAuroraRibbonStripGeometry(uSegs = 64, vSegs = 4) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= uSegs; i++) {
    const u = i / uSegs;
    for (let j = 0; j <= vSegs; j++) {
      const v = j / vSegs;
      positions.push(u, v * 2.0 - 1.0, 0);
      uvs.push(u, v);
    }
  }

  const stride = vSegs + 1;
  for (let i = 0; i < uSegs; i++) {
    for (let j = 0; j < vSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const d = i * stride + (j + 1);
      const e = (i + 1) * stride + (j + 1);
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  return geo;
}

/* -------------------------------------------------------------------------- */
/* 4. Dive Splash Ring — Broad Crystalline Wedge Light Shards (f24-f29+)      */
/* -------------------------------------------------------------------------- */
export function buildLightShardBladeGeometry() {
  const positions = [];
  const uvs = [];
  const indices = [];

  // Broad dramatic jagged crystal splash wedge (wider lower fan -> razor sharp crystal point!)
  const planes = [
    [1, 0],
    [0, 1]
  ];

  for (const [px, pz] of planes) {
    const base = positions.length / 3;
    const verts = [
      [0.0, 0.00, 0.0, 0.5, 0.00],
      [-0.58 * px, 0.10, -0.58 * pz, 0.0, 0.12],
      [0.58 * px, 0.10, 0.58 * pz, 1.0, 0.12],
      [-0.30 * px, 0.48, -0.30 * pz, 0.18, 0.50],
      [0.30 * px, 0.48, 0.30 * pz, 0.82, 0.50],
      [0.0, 1.00, 0.0, 0.5, 1.00]
    ];
    for (const [x, y, z, u, v] of verts) {
      positions.push(x, y, z);
      uvs.push(u, v);
    }
    indices.push(
      base + 0, base + 2, base + 1,
      base + 1, base + 2, base + 4,
      base + 1, base + 4, base + 3,
      base + 3, base + 4, base + 5
    );
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * 36 dramatic upward-flaring crystalline splash shards arranged in a fiery crown
 * right around the whale's plunge point (matches the broad jagged green/violet splash
 * spikes — rises cleanly UPWARD at 22..52 deg, never stabbing dummies!).
 */
export function buildImpactShardSpecs(count = 36) {
  const specs = [];
  for (let i = 0; i < count; i++) {
    const tier = i < 20 ? 0 : 1; // 20 outer tall dramatic spears + 16 inner dense crystal crown
    const baseAngle = tier === 0
      ? (i / 20) * Math.PI * 2
      : ((i - 20) / (count - 20)) * Math.PI * 2 + 0.19;
    const angle = baseAngle + (rng.random() - 0.5) * 0.12;

    const sideBias = Math.abs(Math.cos(angle));
    const isViolet = tier === 0 ? (i % 5 === 1 || i % 5 === 3) : (i % 3 === 0);

    const baseRadius = tier === 0
      ? 0.90 + rng.random() * 0.65
      : 0.42 + rng.random() * 0.48;
    const length = tier === 0
      ? (2.05 + rng.random() * 1.45) * (0.85 + 0.34 * sideBias)
      : (1.25 + rng.random() * 0.90);
    const width = tier === 0
      ? (0.44 + rng.random() * 0.28)
      : (0.36 + rng.random() * 0.22);

    // Rising upward splash crown angle (~22..48 deg from vertical -> tall majestic splash!)
    const tilt = tier === 0
      ? 0.44 + rng.random() * 0.36 + sideBias * 0.10
      : 0.22 + rng.random() * 0.34;

    specs.push({
      angle,
      baseRadius,
      length,
      width,
      tilt,
      isViolet: isViolet ? 1.0 : 0.0,
      hueShift: rng.random(),
      delay: (tier === 0 ? 0.0 : 0.04) + rng.random() * 0.10,
      seed: rng.random()
    });
  }
  return specs;
}

/* -------------------------------------------------------------------------- */
/* 5. Smooth Grand Pleated 3D Sky Aurora Curtains (f24-f29+ -> linger)       */
/* -------------------------------------------------------------------------- */
export function buildSkyAuroraCurtainGeometry({
  radiusX = 4.3,
  radiusZ = 1.9,
  centerZ = -1.6,
  arcStart = -Math.PI * 0.90,
  arcEnd = -Math.PI * 0.10,
  bottomY = 2.60,
  height = 5.4,
  pleatAmp = 0.44,
  pleatFreq = 2.6,
  pleatPhase = 0.0,
  hemWaveAmp = 0.20,
  uSegs = 120,
  vSegs = 24
} = {}) {
  const positions = [];
  const uvs = [];
  const seeds = [];
  const indices = [];

  for (let i = 0; i <= uSegs; i++) {
    const u = i / uSegs;
    const ang = arcStart + (arcEnd - arcStart) * u;

    // Gentle silky billowing folds (no spiky triangles!)
    const fold = Math.sin(u * Math.PI * pleatFreq + pleatPhase) * pleatAmp
      + Math.sin(u * Math.PI * (pleatFreq * 1.7 + 0.5) + pleatPhase * 1.4) * (pleatAmp * 0.28);

    const baseX = Math.cos(ang) * radiusX + Math.sin(ang) * fold * 0.28;
    const baseZ = centerZ + Math.sin(ang) * radiusZ + fold;

    // Smooth undulating curtain hem arching gracefully higher in center over whale!
    const archLift = Math.sin(u * Math.PI) * 0.28;
    const hemY = bottomY + archLift
      + Math.sin(u * Math.PI * 2.5 + pleatPhase) * hemWaveAmp
      + Math.cos(u * Math.PI * 4.2 - pleatPhase * 0.8) * (hemWaveAmp * 0.36);

    for (let j = 0; j <= vSegs; j++) {
      const v = j / vSegs;
      const x = baseX * (1.0 + v * 0.03);
      const y = hemY + v * height;
      const z = baseZ - v * 0.22;

      positions.push(x, y, z);
      uvs.push(u, v);
      seeds.push(pleatPhase);
    }
  }

  const stride = vSegs + 1;
  for (let i = 0; i < uSegs; i++) {
    for (let j = 0; j < vSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const d = i * stride + (j + 1);
      const e = (i + 1) * stride + (j + 1);
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setAttribute('aSeed', new BufferAttribute(new Float32Array(seeds), 1));
  geo.setIndex(indices);
  return geo;
}

/* -------------------------------------------------------------------------- */
/* 6. GPU Instanced Starlight Particle Cloud                                  */
/* -------------------------------------------------------------------------- */
export function buildStarlightParticlesGeometry(count) {
  const base = new PlaneGeometry(1, 1);
  const geo = new InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('uv', base.attributes.uv);

  const start = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const params = new Float32Array(count * 4);
  const extra = new Float32Array(count * 4);

  geo.setAttribute('aStart', new InstancedBufferAttribute(start, 3));
  geo.setAttribute('aVel', new InstancedBufferAttribute(vel, 3));
  geo.setAttribute('aParams', new InstancedBufferAttribute(params, 4));
  geo.setAttribute('aExtra', new InstancedBufferAttribute(extra, 4));
  geo.instanceCount = count;

  return { geo, start, vel, params, extra };
}
