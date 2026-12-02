import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LatheGeometry,
  Mesh,
  PlaneGeometry,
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
import { RibbonGeometry, RibbonMode } from '../../effects/RibbonGeometry.js';
import {
  createSporeFloorPoolMaterial,
  createSporeRootsMaterial,
  createSporeStalkMaterial,
  createSporeSkirtMaterial,
  createSporeCapMaterial,
  createSporeCapVeinMaterial,
  createHangingTendrilsMaterial,
  createCoreFlashMaterial,
  createFiddleheadMaterial,
  createSporeCloudMaterial,
  createDummySporePuffMaterial,
  createVioletHaloMaterial,
  createSporeSparkMaterial,
  createLimeWispMaterial,
  createSporeGlitterMaterial
} from '../../materials/shots/spore/SporeMaterials.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)               */
/* -------------------------------------------------------------------------- */
const T_SPROUT_START = 0.14;  // f00 clean; tiny glowing dome emerges before f02 (0.30)
const T_ROOTS_START  = 0.18;  // f02..f29 thick cyan/violet roots crawl past side dummies
const T_FIDDLE_START = 0.78;  // f06 just budding -> f10..f12 full coiled fiddleheads
const T_CLOUDS_START = 1.54;  // f12 (1.80) Art-Nouveau curling smoke streams erupt outward
const T_CHARGE_PEAK  = 1.95;  // f13 (1.95) localized cyan starburst inside glassy bell
const T_PEAK_START   = 2.08;  // f14..f19 radial thin spark fountain + violet halo + cap pulse
const T_PEAK_CENTER  = 2.34;  // f15 (2.25) - f16 (2.40) maximum radial burst & halo
const T_WISPS_START  = 2.52;  // f18-f19 emerald-mint shoots -> f23-f29 wide soaring fiddlehead curls
const T_WITHER_START = 3.05;  // f22 (3.30) - f26 (3.90) cap shrinks away, center darkens to husk
const T_FADE_START   = 4.75;  // after f29 (4.35), linger then fade smoothly to 6.5 s
const TOTAL_DURATION = 6.50;

const CLOUD_STREAM_COUNT   = 13;
const CLOUD_STREAMER_COUNT = 26; // 2 elongated outflow streamers per stream (f13-f19, clear before f23)
const CLOUD_PUFF_COUNT     = 50; // overlapping multi-wave curling scroll puffs sweeping outward
const CLOUD_EDGE_COUNT     = 28; // lush foreground & side-flank Art-Nouveau billows (f19-f29)
const CLOUD_TOTAL_COUNT    = CLOUD_STREAMER_COUNT + CLOUD_PUFF_COUNT + CLOUD_EDGE_COUNT;

const SPARK_COUNT          = 215;
const DUMMY_SPARKS_PER_DUMMY = 16;
const DUMMY_SPARK_COUNT    = DUMMY_SPARKS_PER_DUMMY * 3;
const TOTAL_SPARK_COUNT    = SPARK_COUNT + DUMMY_SPARK_COUNT;
const DUMMY_PUFFS_PER_DUMMY = 12;
const DUMMY_PUFF_COUNT     = DUMMY_PUFFS_PER_DUMMY * 3;
const DUMMY_RING_RADIUS    = 4.95;
const WISP_COUNT           = 11;
const WISP_SEGMENTS        = 64;
const GLITTER_COUNT        = 540; // ~400 emerald-mint trails along wisps + ~140 ambient floor spores

/* -------------------------------------------------------------------------- */
/* Reusable scratch objects (zero per-frame allocations)                      */
/* -------------------------------------------------------------------------- */
const _v0 = new Vector3();
const _v1 = new Vector3();
const _v2 = new Vector3();
const _tan = new Vector3();
const _rad = new Vector3();
const _up = new Vector3(0, 1, 0);
const _lightPos1 = new Vector3();
const _lightPos2 = new Vector3();
const _lightCol1 = new Color();
const _lightCol2 = new Color();
const _dummyRim = new Color();
const _dummyTint = new Color();
const _dummyVein = new Color();
const _defBioCyan = new Color('#26f0ff');
const _bioCyan = new Color('#26f0ff');
const _defBioMagenta = new Color('#ff3ed4');
const _bioMagenta = new Color('#ff3ed4');
const _defBioLime = new Color('#76ff68');
const _bioLime = new Color('#76ff68');
const _defRootCore = new Color('#a6fbff');
const _rootCore = new Color('#a6fbff');
const _defSkirtCore = new Color('#9ef2ff');
const _skirtCore = new Color('#9ef2ff');
const _defCapRim = new Color('#8ef4ff');
const _capRim = new Color('#8ef4ff');
const _defVeinCore = new Color('#ffb8f0');
const _veinCore = new Color('#ffb8f0');
const _defHangCore = new Color('#a6f4ff');
const _hangCore = new Color('#a6f4ff');
const _defFlashCore = new Color('#d8ffff');
const _flashCore = new Color('#d8ffff');
const _defWispEmerald = new Color('#099a62');
const _wispEmerald = new Color('#099a62');
const _defHitFlash = new Color('#d86bff');
const _hitFlash = new Color('#d86bff');
const _defScreenFlash = new Color('#c48eff');
const _screenFlash = new Color('#c48eff');
const _defDummyDrain = new Color('#90baa8');
const _dummyDrain = new Color('#90baa8');
const _defDummyRimBase = new Color('#3fd8ff');
const _dummyRimBase = new Color('#3fd8ff');
const _defGlitWispA = new Color(0.36, 1.0, 0.52);
const _glitWispA = new Color(0.36, 1.0, 0.52);
const _defGlitWispB = new Color(0.12, 1.0, 0.72);
const _glitWispB = new Color(0.12, 1.0, 0.72);
const _defGlitFloorCyan = new Color(0.28, 0.96, 1.0);
const _glitFloorCyan = new Color(0.28, 0.96, 1.0);
const _defGlitFloorLime = new Color(0.48, 1.0, 0.62);
const _glitFloorLime = new Color(0.48, 1.0, 0.62);
const _defGlitFloorViolet = new Color(0.80, 0.38, 1.0);
const _glitFloorViolet = new Color(0.80, 0.38, 1.0);
const _kCyan = new Vector3(0, 1, 1);
const _kTeal = new Vector3(0, 1, 1);
const _kMagenta = new Vector3(0, 1, 1);
const _kViolet = new Vector3(0, 1, 1);
const _kCyanCloud = new Vector3(0, 1, 1);
const _kPinkCloud = new Vector3(0, 1, 1);
const _kLimeCloud = new Vector3(0, 1, 1);
const _kWispCore = new Vector3(0, 1, 1);
const _kWispLime = new Vector3(0, 1, 1);

/* -------------------------------------------------------------------------- */
/* Procedural geometry helpers                                                */
/* -------------------------------------------------------------------------- */

function appendTube(acc, points, radii, radialSegs, attrFn) {
  const nPts = points.length;
  if (nPts < 2) return;

  const baseVertex = acc.pos.length / 3;
  const prevNormal = new Vector3();
  const tang = new Vector3();
  const bino = new Vector3();
  const norm = new Vector3();

  for (let i = 0; i < nPts; i++) {
    const p = points[i];
    if (i === 0) tang.subVectors(points[1], points[0]);
    else if (i === nPts - 1) tang.subVectors(points[nPts - 1], points[nPts - 2]);
    else tang.subVectors(points[i + 1], points[i - 1]);
    if (tang.lengthSq() < 1e-10) tang.set(0, 1, 0);
    tang.normalize();

    if (i === 0) {
      const ref = Math.abs(tang.y) < 0.92 ? _up : new Vector3(1, 0, 0);
      norm.crossVectors(tang, ref).normalize();
    } else {
      const d = prevNormal.dot(tang);
      norm.copy(prevNormal).addScaledVector(tang, -d);
      if (norm.lengthSq() < 1e-8) {
        const ref = Math.abs(tang.y) < 0.92 ? _up : new Vector3(1, 0, 0);
        norm.crossVectors(tang, ref);
      }
      norm.normalize();
    }
    prevNormal.copy(norm);
    bino.crossVectors(tang, norm).normalize();

    const r = radii[i];
    const frac = i / (nPts - 1);

    for (let s = 0; s <= radialSegs; s++) {
      const a = (s / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const nx = norm.x * ca + bino.x * sa;
      const ny = norm.y * ca + bino.y * sa;
      const nz = norm.z * ca + bino.z * sa;

      acc.pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
      acc.norm.push(nx, ny, nz);
      acc.uv.push(frac, s / radialSegs);
      if (attrFn) attrFn(acc, i, frac, p);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < nPts - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = baseVertex + i * stride + s;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      acc.idx.push(a, c, b, b, c, d);
    }
  }
}

/**
 * 1. Sinuous, THICK, far-reaching organic branching 3D floor root veins
 *    (cyan & violet) crawling past the side dummies up to r ~ 7.5 m!
 */
function buildRootsGeometry() {
  const rand = createRng('spore-roots-v4');
  const acc = { pos: [], norm: [], uv: [], idx: [], dist: [], hue: [], id: [] };

  const primaryCount = 13;
  for (let i = 0; i < primaryCount; i++) {
    const baseAz = (i / primaryCount) * Math.PI * 2 + 0.14 + (rand.random() - 0.5) * 0.14;
    // Strong lateral boost so main roots crawl visibly PAST the left/right dummies at (x = ±5.3, z = 1.4)!
    const sideBoost = 1.0 + 0.34 * Math.pow(Math.abs(Math.cos(baseAz)), 1.3) + 0.14 * Math.max(0, Math.sin(baseAz));
    const maxLen = (5.05 + rand.random() * 0.72) * sideBoost;
    const hueBase = i % 2 === 0 ? 0.06 + rand.random() * 0.20 : 0.78 + rand.random() * 0.20;
    const rootSeed = rand.random();

    const walkBranch = (startPt, startAng, startDist, length, rStart, rEnd, depth, hueMix, seed) => {
      const steps = depth === 0 ? 40 : depth === 1 ? 20 : 10;
      const stepLen = length / steps;
      const pts = [];
      const radii = [];
      const dists = [];

      let x = startPt.x;
      let z = startPt.z;
      let ang = startAng;
      let d = startDist;
      const phase1 = rand.random() * Math.PI * 2;
      const phase2 = rand.random() * Math.PI * 2;
      const freq1 = 1.75 + rand.random() * 1.15;
      const amp1 = depth === 0 ? 0.44 : 0.58;

      for (let k = 0; k <= steps; k++) {
        const f = k / steps;
        const yBase = depth === 0
          ? 0.16 * Math.exp(-d * 1.05) + 0.042 * (1.0 - f * 0.35)
          : 0.026 * (1.0 - f * 0.25);
        pts.push(new Vector3(x, yBase, z));
        radii.push(lerp(rStart, rEnd, Math.pow(f, 0.70)));
        dists.push(d);

        // Organic meandering S-curves crawling across the floor
        const bend = Math.sin(d * freq1 + phase1) * amp1 + Math.sin(d * 3.8 + phase2) * 0.20;
        ang += bend * stepLen + (rand.random() - 0.5) * 0.11;
        x += Math.cos(ang) * stepLen;
        z += Math.sin(ang) * stepLen;
        d += stepLen;
      }

      appendTube(acc, pts, radii, depth === 0 ? 8 : 5, (a, idx) => {
        a.dist.push(dists[idx]);
        a.hue.push(hueMix);
        a.id.push(seed);
      });

      if (depth === 0) {
        const branchCount = 3;
        for (let b = 0; b < branchCount; b++) {
          const fracIdx = Math.floor(lerp(steps * 0.22, steps * 0.74, (b + 0.28 + rand.random() * 0.34) / branchCount));
          const bp = pts[clamp(fracIdx, 2, steps - 3)];
          const bpNext = pts[clamp(fracIdx + 1, 3, steps - 2)];
          const parentAng = Math.atan2(bpNext.z - bp.z, bpNext.x - bp.x);
          const side = (b + i) % 2 === 0 ? 1 : -1;
          const forkAng = parentAng + side * (0.42 + rand.random() * 0.34);
          const remLen = Math.max(1.15, (maxLen - dists[fracIdx]) * (0.62 + rand.random() * 0.28));
          const childHue = clamp(hueMix + (rand.random() > 0.5 ? -0.48 : 0.48), 0.05, 0.95);
          walkBranch(bp, forkAng, dists[fracIdx], remLen, radii[fracIdx] * 0.74, 0.018, 1, childHue, rand.random());
        }
      } else if (depth === 1 && length > 1.35 && rand.random() > 0.25) {
        const fracIdx = Math.floor(steps * (0.34 + rand.random() * 0.32));
        const bp = pts[clamp(fracIdx, 2, steps - 2)];
        const bpNext = pts[clamp(fracIdx + 1, 3, steps - 1)];
        const parentAng = Math.atan2(bpNext.z - bp.z, bpNext.x - bp.x);
        const side = rand.sign();
        const forkAng = parentAng + side * (0.44 + rand.random() * 0.32);
        walkBranch(bp, forkAng, dists[fracIdx], length * 0.48, radii[fracIdx] * 0.66, 0.011, 2, 0.12, rand.random());
      }
    };

    const p0 = new Vector3(Math.cos(baseAz) * 0.10, 0.16, Math.sin(baseAz) * 0.10);
    // Thicker sculptural main roots (0.145 -> 0.036)!
    walkBranch(p0, baseAz, 0.10, maxLen, 0.145, 0.036, 0, hueBase, rootSeed);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(acc.pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(acc.norm), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(acc.uv), 2));
  geo.setAttribute('aDist', new BufferAttribute(new Float32Array(acc.dist), 1));
  geo.setAttribute('aHueMix', new BufferAttribute(new Float32Array(acc.hue), 1));
  geo.setAttribute('aRootId', new BufferAttribute(new Float32Array(acc.id), 1));
  geo.setIndex(acc.idx);
  geo.boundingSphere = new Sphere(new Vector3(0, 0.1, 0), 9.5);
  return geo;
}

/**
 * 2. Smoothly rounded translucent glassy jellyfish-bell cap.
 */
function buildCapGeometry() {
  const pts = [];
  const segs = 32;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    let r, y;
    if (t < 0.16) {
      // Smoothly curled under-lip turning gracefully outward into bell wall (no sharp crease!)
      const u = t / 0.16;
      const phi = lerp(-Math.PI * 0.65, 0.0, u);
      r = 0.96 + 0.14 * Math.cos(phi);
      y = 0.09 + 0.07 * Math.sin(phi);
    } else {
      const u = (t - 0.16) / 0.84;
      const theta = u * Math.PI * 0.5;
      r = 1.10 * Math.pow(Math.cos(theta), 0.82);
      y = 0.09 + 0.91 * Math.pow(Math.sin(theta), 0.90);
    }
    pts.push(new Vector2(Math.max(0.002, r), y));
  }
  const geo = new LatheGeometry(pts, 52);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 3. Thin, delicate, graceful 3D glowing pink/magenta veins arching inside the
 *    dark glassy jellyfish bell (12 primary vessels + fine organic forks).
 */
function buildCapVeinsGeometry() {
  const rand = createRng('spore-cap-veins-v4');
  const acc = { pos: [], norm: [], uv: [], idx: [], dist: [], seed: [] };

  const evalInnerDome = (u, ang, inset = 0.84) => {
    const theta = clamp(u, 0.02, 0.99) * Math.PI * 0.5;
    const r = 1.10 * Math.pow(Math.cos(theta), 0.82) * inset;
    const y = 0.09 + 0.91 * Math.pow(Math.sin(theta), 0.90) * (0.92 + 0.05 * u);
    return new Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);
  };

  const mainVeins = 12;
  for (let i = 0; i < mainVeins; i++) {
    const baseAng = (i / mainVeins) * Math.PI * 2 + (rand.random() - 0.5) * 0.12;
    const seed = rand.random();
    const steps = 18;
    const pts = [];
    const radii = [];
    const dists = [];

    let ang = baseAng;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const u = lerp(0.94, 0.10, f);
      ang += Math.sin(f * 6.2 + seed * 19.0) * 0.036;
      const inset = lerp(0.36, 0.84, Math.pow(f, 0.58));
      pts.push(evalInnerDome(u, ang, inset));
      // Thin delicate vessels (0.024 -> 0.007)
      radii.push(lerp(0.024, 0.007, f));
      dists.push(f);
    }

    appendTube(acc, pts, radii, 5, (a, idx) => {
      a.dist.push(dists[idx]);
      a.seed.push(seed);
    });

    // 2 delicate organic sub-branches
    for (let b = 0; b < 2; b++) {
      const startIdx = b === 0 ? 6 : 11;
      const f0 = dists[startIdx];
      const bPts = [];
      const bRadii = [];
      const bDists = [];
      let bAng = baseAng + (b === 0 ? 1 : -1) * 0.06;
      const bDir = b === 0 ? 1 : -1;
      const bSteps = 8;
      for (let k = 0; k <= bSteps; k++) {
        const bf = k / bSteps;
        const f = lerp(f0, Math.min(0.92, f0 + 0.34), bf);
        const u = lerp(0.94, 0.10, f);
        bAng += bDir * (0.044 + rand.random() * 0.020);
        const inset = lerp(0.64, 0.84, f);
        bPts.push(k === 0 ? pts[startIdx].clone() : evalInnerDome(u, bAng, inset));
        bRadii.push(lerp(radii[startIdx] * 0.72, 0.005, bf));
        bDists.push(f);
      }
      appendTube(acc, bPts, bRadii, 4, (a, idx) => {
        a.dist.push(bDists[idx]);
        a.seed.push(seed + 0.37 * (b + 1));
      });
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(acc.pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(acc.norm), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(acc.uv), 2));
  geo.setAttribute('aDist', new BufferAttribute(new Float32Array(acc.dist), 1));
  geo.setAttribute('aSeed', new BufferAttribute(new Float32Array(acc.seed), 1));
  geo.setIndex(acc.idx);
  return geo;
}

/**
 * 4. Smoothly closed organic translucent mushroom stalk.
 */
function buildStalkGeometry() {
  const pts = [
    new Vector2(0.28, 0.00),
    new Vector2(0.21, 0.12),
    new Vector2(0.17, 0.28),
    new Vector2(0.19, 0.46),
    new Vector2(0.15, 0.68),
    new Vector2(0.13, 0.84),
    new Vector2(0.09, 0.94),
    new Vector2(0.002, 1.00)
  ];
  const geo = new LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 5. Graceful concave ruffled jellyfish collar hanging gently under the cap.
 */
function buildSkirtGeometry() {
  const pts = [
    new Vector2(0.46, 0.00),
    new Vector2(0.32, 0.22),
    new Vector2(0.23, 0.50),
    new Vector2(0.18, 0.78),
    new Vector2(0.15, 1.00)
  ];
  const geo = new LatheGeometry(pts, 36);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 6. Delicate hanging translucent filaments draping from beneath the cap rim.
 */
function buildHangingTendrilsGeometry() {
  const rand = createRng('spore-hanging-v1');
  const acc = { pos: [], norm: [], uv: [], idx: [], drop: [], seed: [] };

  const count = 24;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (rand.random() - 0.5) * 0.14;
    const rad = 0.64 + rand.random() * 0.32;
    const dropLen = 0.92 + rand.random() * 0.82;
    const seed = rand.random();
    const steps = 12;
    const pts = [];
    const radii = [];
    const drops = [];

    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const r = rad * (1.0 - f * 0.26);
      const a = ang + Math.sin(f * 3.8 + seed * 12.0) * 0.08;
      pts.push(new Vector3(Math.cos(a) * r, -f * dropLen, Math.sin(a) * r));
      radii.push(lerp(0.012, 0.004, f));
      drops.push(f);
    }

    appendTube(acc, pts, radii, 3, (a, idx) => {
      a.drop.push(drops[idx]);
      a.seed.push(seed);
    });
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(acc.pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(acc.norm), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(acc.uv), 2));
  geo.setAttribute('aDrop', new BufferAttribute(new Float32Array(acc.drop), 1));
  geo.setAttribute('aSeed', new BufferAttribute(new Float32Array(acc.seed), 1));
  geo.setIndex(acc.idx);
  return geo;
}

/**
 * 7. Sculpted 3D curly fiddlehead tendrils clustered around the stalk base,
 *    folding into a darkened moody bulbous husk in f23..f29.
 */
function buildFiddleheadsGeometry() {
  const rand = createRng('spore-fiddleheads-v3');
  const acc = { pos: [], norm: [], uv: [], idx: [], along: [], az: [], seed: [] };

  const specs = [
    // Outer Hero Tier (6 bold sculpted curls — prominent left & right flanking spirals)
    { az: -0.08, height: 1.68, spread: 1.12, coilR: 0.39, turns: 1.85, r0: 0.155, rTip: 0.036 },
    { az: Math.PI + 0.08, height: 1.66, spread: 1.12, coilR: 0.39, turns: 1.85, r0: 0.155, rTip: 0.036 },
    { az: 0.72, height: 1.24, spread: 0.88, coilR: 0.30, turns: 1.75, r0: 0.130, rTip: 0.032 },
    { az: Math.PI - 0.72, height: 1.22, spread: 0.88, coilR: 0.30, turns: 1.75, r0: 0.130, rTip: 0.032 },
    { az: -0.92, height: 1.46, spread: 0.94, coilR: 0.32, turns: 1.70, r0: 0.135, rTip: 0.032 },
    { az: -Math.PI + 0.92, height: 1.44, spread: 0.94, coilR: 0.32, turns: 1.70, r0: 0.135, rTip: 0.032 },

    // Inner Nest Tier (6 tighter/fuller coils closing into the darkened husk pod in f23-f29)
    { az: 1.28, height: 1.04, spread: 0.62, coilR: 0.25, turns: 1.75, r0: 0.125, rTip: 0.030 },
    { az: 1.86, height: 1.00, spread: 0.60, coilR: 0.24, turns: 1.75, r0: 0.125, rTip: 0.030 },
    { az: 0.34, height: 1.14, spread: 0.68, coilR: 0.26, turns: 1.68, r0: 0.120, rTip: 0.028 },
    { az: Math.PI - 0.34, height: 1.12, spread: 0.68, coilR: 0.26, turns: 1.68, r0: 0.120, rTip: 0.028 },
    { az: -1.46, height: 1.18, spread: 0.66, coilR: 0.26, turns: 1.68, r0: 0.122, rTip: 0.028 },
    { az: -1.86, height: 1.16, spread: 0.64, coilR: 0.25, turns: 1.68, r0: 0.122, rTip: 0.028 }
  ];

  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const seed = rand.random();
    const radDir = new Vector3(Math.cos(sp.az), 0, Math.sin(sp.az));
    const tanDir = new Vector3(-Math.sin(sp.az), 0, Math.cos(sp.az));

    const stemSteps = 16;
    const coilSteps = 26;
    const totalSteps = stemSteps + coilSteps;
    const pts = [];
    const radii = [];
    const alongs = [];

    const coilCenter = new Vector3()
      .addScaledVector(radDir, sp.spread)
      .addScaledVector(_up, sp.height);

    const p0 = new Vector3().addScaledVector(radDir, 0.18).setY(0.03);
    const p1 = new Vector3().addScaledVector(radDir, sp.spread * 0.82).setY(sp.height * 0.36);
    const startTheta = -Math.PI * 0.55;
    const entryPt = coilCenter.clone()
      .addScaledVector(radDir, -Math.cos(startTheta) * sp.coilR)
      .addScaledVector(_up, Math.sin(startTheta) * sp.coilR);

    for (let k = 0; k < stemSteps; k++) {
      const t = k / stemSteps;
      const mt = 1 - t;
      const pt = new Vector3()
        .addScaledVector(p0, mt * mt)
        .addScaledVector(p1, 2 * mt * t)
        .addScaledVector(entryPt, t * t);
      pt.addScaledVector(tanDir, Math.sin(t * Math.PI) * 0.08 * (i % 2 === 0 ? 1 : -1));
      pts.push(pt);
      alongs.push(k / totalSteps);
      radii.push(lerp(sp.r0, sp.r0 * 0.72, t));
    }

    const totalSweep = sp.turns * Math.PI * 2;
    for (let k = 0; k <= coilSteps; k++) {
      const t = k / coilSteps;
      const theta = startTheta + totalSweep * t;
      const rad = sp.coilR * Math.exp(-1.55 * t);
      const pt = coilCenter.clone()
        .addScaledVector(radDir, -Math.cos(theta) * rad)
        .addScaledVector(_up, Math.sin(theta) * rad)
        .addScaledVector(tanDir, t * 0.06 * (i % 2 === 0 ? 1 : -1));
      pts.push(pt);
      alongs.push((stemSteps + k) / totalSteps);
      radii.push(lerp(sp.r0 * 0.72, sp.rTip, Math.pow(t, 0.85)));
    }

    appendTube(acc, pts, radii, 7, (a, idx) => {
      a.along.push(alongs[idx]);
      a.az.push(sp.az);
      a.seed.push(seed);
    });
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(acc.pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(acc.norm), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(acc.uv), 2));
  geo.setAttribute('aAlong', new BufferAttribute(new Float32Array(acc.along), 1));
  geo.setAttribute('aAzimuth', new BufferAttribute(new Float32Array(acc.az), 1));
  geo.setAttribute('aSeed', new BufferAttribute(new Float32Array(acc.seed), 1));
  geo.setIndex(acc.idx);
  geo.boundingSphere = new Sphere(new Vector3(0, 1.0, 0), 3.2);
  return geo;
}

function buildQuadBaseGeometry() {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3)
  );
  geo.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geo.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
  geo.boundingSphere = new Sphere(new Vector3(), 1e4);
  return geo;
}

function buildSporeCloudGeometry() {
  const geo = buildQuadBaseGeometry();
  const cloudA = new Float32Array(CLOUD_TOTAL_COUNT * 4);
  const cloudB = new Float32Array(CLOUD_TOTAL_COUNT * 4);
  const cloudC = new Float32Array(CLOUD_TOTAL_COUNT * 4);
  geo.setAttribute('aCloudA', new InstancedBufferAttribute(cloudA, 4));
  geo.setAttribute('aCloudB', new InstancedBufferAttribute(cloudB, 4));
  geo.setAttribute('aCloudC', new InstancedBufferAttribute(cloudC, 4));
  geo.instanceCount = CLOUD_TOTAL_COUNT;
  return { geo, cloudA, cloudB, cloudC };
}

function buildSporeSparkGeometry() {
  const geo = buildQuadBaseGeometry();
  const start = new Float32Array(TOTAL_SPARK_COUNT * 3);
  const vel = new Float32Array(TOTAL_SPARK_COUNT * 3);
  const params = new Float32Array(TOTAL_SPARK_COUNT * 4);
  const hue = new Float32Array(TOTAL_SPARK_COUNT);
  geo.setAttribute('aStart', new InstancedBufferAttribute(start, 3));
  geo.setAttribute('aVel', new InstancedBufferAttribute(vel, 3));
  geo.setAttribute('aParams', new InstancedBufferAttribute(params, 4));
  geo.setAttribute('aHue', new InstancedBufferAttribute(hue, 1));
  geo.instanceCount = TOTAL_SPARK_COUNT;
  return { geo, start, vel, params, hue };
}

function buildDummySporePuffGeometry() {
  const geo = buildQuadBaseGeometry();
  const start = new Float32Array(DUMMY_PUFF_COUNT * 3);
  const vel = new Float32Array(DUMMY_PUFF_COUNT * 3);
  const params = new Float32Array(DUMMY_PUFF_COUNT * 4);
  const meta = new Float32Array(DUMMY_PUFF_COUNT * 4);
  geo.setAttribute('aStart', new InstancedBufferAttribute(start, 3));
  geo.setAttribute('aVel', new InstancedBufferAttribute(vel, 3));
  geo.setAttribute('aParams', new InstancedBufferAttribute(params, 4));
  geo.setAttribute('aMeta', new InstancedBufferAttribute(meta, 4));
  geo.instanceCount = DUMMY_PUFF_COUNT;
  return { geo, start, vel, params, meta };
}

function buildGlitterGeometry() {
  const geo = buildQuadBaseGeometry();
  const pos = new Float32Array(GLITTER_COUNT * 3);
  const col = new Float32Array(GLITTER_COUNT * 3);
  const size = new Float32Array(GLITTER_COUNT);
  const alpha = new Float32Array(GLITTER_COUNT);

  geo.setAttribute('aPos', new InstancedBufferAttribute(pos, 3).setUsage(DynamicDrawUsage));
  geo.setAttribute('aCol', new InstancedBufferAttribute(col, 3).setUsage(DynamicDrawUsage));
  geo.setAttribute('aSize', new InstancedBufferAttribute(size, 1).setUsage(DynamicDrawUsage));
  geo.setAttribute('aAlpha', new InstancedBufferAttribute(alpha, 1).setUsage(DynamicDrawUsage));
  geo.instanceCount = GLITTER_COUNT;
  return { geo, pos, col, size, alpha };
}

/**
 * 11 sweeping, wide & high emerald-mint fiddlehead wisps fanning dramatically across
 * the upper sky without creating a yellow ring around the husk).
 */
function buildWispSpecs() {
  return [
    // 9 grand sweeping outer/upper fiddlehead spirals spanning WIDE past both dummies & HIGH into sky
    { x0: -0.35, y0: 2.05, z0: 0.08, tx: -6.05, ty: 4.55, tz: -0.25, archY: -1.45, coilR: 0.72, turns: 2.02, curlDir: 1, delay: 0.00, width: 0.34, tier: 0 },
    { x0: -0.30, y0: 2.18, z0: -0.18, tx: -4.40, ty: 4.18, tz: -0.75, archY: -0.82, coilR: 0.58, turns: 1.92, curlDir: -1, delay: 0.14, width: 0.29, tier: 0 },
    { x0: -0.22, y0: 2.26, z0: -0.05, tx: -2.65, ty: 3.92, tz: -0.18, archY: 0.42, coilR: 0.50, turns: 1.88, curlDir: 1, delay: 0.22, width: 0.28, tier: 0 },
    { x0: -0.06, y0: 2.30, z0: -0.38, tx: -0.58, ty: 4.15, tz: -1.05, archY: 0.38, coilR: 0.46, turns: 1.82, curlDir: 1, delay: 0.18, width: 0.26, tier: 0 },
    // Signature hero right-top soaring giant spiral reaching to top of frame!
    { x0: 0.16, y0: 2.34, z0: -0.22, tx: 1.82, ty: 5.25, tz: -0.55, archY: -0.35, coilR: 0.68, turns: 2.05, curlDir: -1, delay: 0.04, width: 0.35, tier: 0 },
    { x0: 0.30, y0: 2.16, z0: -0.20, tx: 3.62, ty: 4.05, tz: -0.70, archY: -0.72, coilR: 0.54, turns: 1.88, curlDir: 1, delay: 0.20, width: 0.29, tier: 0 },
    { x0: 0.36, y0: 2.08, z0: 0.05, tx: 5.50, ty: 4.08, tz: -0.15, archY: -1.25, coilR: 0.64, turns: 1.98, curlDir: -1, delay: 0.08, width: 0.33, tier: 0 },
    { x0: -0.36, y0: 1.78, z0: 0.30, tx: -3.22, ty: 2.68, tz: 0.85, archY: 0.48, coilR: 0.52, turns: 1.92, curlDir: 1, delay: 0.30, width: 0.29, tier: 0 },
    { x0: 0.36, y0: 1.82, z0: 0.28, tx: 3.35, ty: 2.82, tz: 0.78, archY: 0.46, coilR: 0.54, turns: 1.92, curlDir: -1, delay: 0.26, width: 0.29, tier: 0 },

    // 2 graceful late-blooming flanking curls well outside the darkened husk (NO center ring!)
    { x0: -0.42, y0: 1.56, z0: 0.36, tx: -2.02, ty: 2.35, tz: 0.96, archY: 0.42, coilR: 0.46, turns: 1.88, curlDir: 1, delay: 0.64, width: 0.28, tier: 1 },
    { x0: 0.42, y0: 1.58, z0: 0.34, tx: 2.10, ty: 2.42, tz: 0.92, archY: 0.40, coilR: 0.46, turns: 1.88, curlDir: -1, delay: 0.70, width: 0.28, tier: 1 }
  ];
}

/**
 * 08 — Abyssal Spore Bloom.
 */
export class SporeAbility extends ShotAbility {
  constructor(context) {
    super('spore', context, TOTAL_DURATION);
  }

  createShaders() {
    this.root = new Group();
    this.root.name = 'SporeRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    /* ---- 1. Floor Shadow Blotch & Velvety Bioluminescent Reflection Pool ---- */
    this.floorPoolGeo = new PlaneGeometry(15.2, 15.2).rotateX(-Math.PI / 2);
    this.floorPoolMat = createSporeFloorPoolMaterial();
    this.floorPoolMesh = new Mesh(this.floorPoolGeo, this.floorPoolMat);
    this.floorPoolMesh.position.y = 0.018;
    this.floorPoolMesh.layers.set(LAYER.VFX);
    this.floorPoolMesh.renderOrder = 4;
    this.floorPoolMesh.frustumCulled = false;
    this.root.add(this.floorPoolMesh);

    /* ---- 2. Thick, Far-Reaching Branching Glowing Floor Root Veins ---- */
    this.rootsGeo = buildRootsGeometry();
    this.rootsMat = createSporeRootsMaterial();
    this.rootsMesh = new Mesh(this.rootsGeo, this.rootsMat);
    this.rootsMesh.layers.set(LAYER.VFX);
    this.rootsMesh.renderOrder = 6;
    this.rootsMesh.frustumCulled = false;
    this.root.add(this.rootsMesh);

    /* ---- 3. Peak Violet Radial Energy Halo (strictly BEHIND the translucent cap!) ---- */
    this.haloGeo = new PlaneGeometry(1, 1);
    this.haloMat = createVioletHaloMaterial();
    this.haloMesh = new Mesh(this.haloGeo, this.haloMat);
    this.haloMesh.layers.set(LAYER.VFX);
    this.haloMesh.renderOrder = 10;
    this.haloMesh.frustumCulled = false;
    this.root.add(this.haloMesh);

    /* ---- 4. Translucent Stalk + Ruffled Collar ---- */
    this.stalkGeo = buildStalkGeometry();
    this.stalkMat = createSporeStalkMaterial();
    this.stalkMesh = new Mesh(this.stalkGeo, this.stalkMat);
    this.stalkMesh.layers.set(LAYER.VFX);
    this.stalkMesh.renderOrder = 10;
    this.stalkMesh.frustumCulled = false;
    this.root.add(this.stalkMesh);

    this.skirtGeo = buildSkirtGeometry();
    this.skirtMat = createSporeSkirtMaterial();
    this.skirtMesh = new Mesh(this.skirtGeo, this.skirtMat);
    this.skirtMesh.layers.set(LAYER.VFX);
    this.skirtMesh.renderOrder = 11;
    this.skirtMesh.frustumCulled = false;
    this.root.add(this.skirtMesh);

    /* ---- 5. Glassy Jellyfish Cap Assembly ---- */
    this.capPivot = new Group();
    this.capPivot.layers.set(LAYER.VFX);
    this.root.add(this.capPivot);

    this.capGeo = buildCapGeometry();
    this.capBackMat = createSporeCapMaterial(false);
    this.capFrontMat = createSporeCapMaterial(true);

    this.capBackMesh = new Mesh(this.capGeo, this.capBackMat);
    this.capBackMesh.layers.set(LAYER.VFX);
    this.capBackMesh.renderOrder = 12;
    this.capBackMesh.frustumCulled = false;

    this.capVeinsGeo = buildCapVeinsGeometry();
    this.capVeinsMat = createSporeCapVeinMaterial();
    this.capVeinsMesh = new Mesh(this.capVeinsGeo, this.capVeinsMat);
    this.capVeinsMesh.layers.set(LAYER.VFX);
    this.capVeinsMesh.renderOrder = 13;
    this.capVeinsMesh.frustumCulled = false;

    this.coreFlashGeo = new PlaneGeometry(1, 1);
    this.coreFlashMat = createCoreFlashMaterial();
    this.coreFlashMesh = new Mesh(this.coreFlashGeo, this.coreFlashMat);
    this.coreFlashMesh.layers.set(LAYER.VFX);
    this.coreFlashMesh.renderOrder = 14;
    this.coreFlashMesh.frustumCulled = false;
    this.root.add(this.coreFlashMesh);

    this.capFrontMesh = new Mesh(this.capGeo, this.capFrontMat);
    this.capFrontMesh.layers.set(LAYER.VFX);
    this.capFrontMesh.renderOrder = 15;
    this.capFrontMesh.frustumCulled = false;

    this.hangingGeo = buildHangingTendrilsGeometry();
    this.hangingMat = createHangingTendrilsMaterial();
    this.hangingMesh = new Mesh(this.hangingGeo, this.hangingMat);
    this.hangingMesh.layers.set(LAYER.VFX);
    this.hangingMesh.renderOrder = 11;
    this.hangingMesh.frustumCulled = false;

    this.capPivot.add(this.capBackMesh, this.capVeinsMesh, this.capFrontMesh, this.hangingMesh);

    /* ---- 6. Base Curly Fiddlehead Tendrils / Darkened Withered Husk ---- */
    this.fiddleGeo = buildFiddleheadsGeometry();
    this.fiddleMat = createFiddleheadMaterial();
    this.fiddleMesh = new Mesh(this.fiddleGeo, this.fiddleMat);
    this.fiddleMesh.layers.set(LAYER.VFX);
    this.fiddleMesh.renderOrder = 9;
    this.fiddleMesh.frustumCulled = false;
    this.root.add(this.fiddleMesh);

    /* ---- 7. Art-Nouveau Curling Spore Smoke Streams & Foreground/Side Billows ---- */
    this._clouds = buildSporeCloudGeometry();
    this.cloudMat = createSporeCloudMaterial();
    this.cloudMesh = new Mesh(this._clouds.geo, this.cloudMat);
    this.cloudMesh.layers.set(LAYER.VFX);
    this.cloudMesh.renderOrder = 16;
    this.cloudMesh.frustumCulled = false;
    this.root.add(this.cloudMesh);

    /* ---- 7b. Dummy-Impact Localized Spore Puff Bursts (reuses Spore cloud atlas) ---- */
    this._dummyPuffs = buildDummySporePuffGeometry();
    this.dummyPuffMat = createDummySporePuffMaterial();
    this.dummyPuffMesh = new Mesh(this._dummyPuffs.geo, this.dummyPuffMat);
    this.dummyPuffMesh.layers.set(LAYER.VFX);
    this.dummyPuffMesh.renderOrder = 17;
    this.dummyPuffMesh.frustumCulled = false;
    this.root.add(this.dummyPuffMesh);

    /* ---- 8. Radial Spore Spark Fountain (Thinner & Longer Streaks) ---- */
    this._sparks = buildSporeSparkGeometry();
    this.sparkMat = createSporeSparkMaterial({ gravity: -0.22, drag: 0.62, stretch: 0.62 });
    this.sparkMesh = new Mesh(this._sparks.geo, this.sparkMat);
    this.sparkMesh.layers.set(LAYER.VFX);
    this.sparkMesh.renderOrder = 17;
    this.sparkMesh.frustumCulled = false;
    this.root.add(this.sparkMesh);

    /* ---- 9. Wide & High Curling Emerald-Mint Fiddlehead Wisps ---- */
    this._wispSpecs = buildWispSpecs();
    this._wispRibbons = [];
    this._wispMats = [];
    this._wispMeshes = [];
    this._wispPoints = [];
    for (let i = 0; i < WISP_COUNT; i++) {
      const ribbon = new RibbonGeometry(WISP_SEGMENTS);
      const mat = createLimeWispMaterial(i * 0.271 + 0.13);
      const mesh = new Mesh(ribbon.geometry, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 18;
      mesh.frustumCulled = false;
      this.root.add(mesh);

      const pts = [];
      for (let k = 0; k <= WISP_SEGMENTS; k++) pts.push(new Vector3());

      this._wispRibbons.push(ribbon);
      this._wispMats.push(mat);
      this._wispMeshes.push(mesh);
      this._wispPoints.push(pts);
    }

    /* ---- 10. Wisp Glitter & Ambient Floor Spore Motes ---- */
    this._glitter = buildGlitterGeometry();
    this.glitterMat = createSporeGlitterMaterial();
    this.glitterMesh = new Mesh(this._glitter.geo, this.glitterMat);
    this.glitterMesh.layers.set(LAYER.VFX);
    this.glitterMesh.renderOrder = 19;
    this.glitterMesh.frustumCulled = false;
    this.root.add(this.glitterMesh);
    this._glitterSeeds = [];
    this._dummyTiming = {};
    this._dummyBurstBase = T_PEAK_START + 0.40;

    this._resetVisualState();
  }

  get instanceCount() {
    let count = 0;
    if (this.cloudMesh?.visible) count += CLOUD_TOTAL_COUNT;
    if (this.dummyPuffMesh?.visible) count += DUMMY_PUFF_COUNT;
    if (this.sparkMesh?.visible) count += TOTAL_SPARK_COUNT;
    if (this.glitterMesh?.visible) count += GLITTER_COUNT;
    return count;
  }

  _resetVisualState() {
    this.floorPoolMesh.visible = false;
    this.rootsMesh.visible = false;
    this.stalkMesh.visible = false;
    this.skirtMesh.visible = false;
    this.capPivot.visible = false;
    this.coreFlashMesh.visible = false;
    this.fiddleMesh.visible = false;
    this.cloudMesh.visible = false;
    if (this.dummyPuffMesh) this.dummyPuffMesh.visible = false;
    this.haloMesh.visible = false;
    this.sparkMesh.visible = false;
    this.glitterMesh.visible = false;
    for (let i = 0; i < WISP_COUNT; i++) {
      this._wispMeshes[i].visible = false;
      this._wispRibbons[i].clear();
    }
  }

  _initInstances() {
    /* ---- 1. Art-Nouveau Curling Spore Smoke Streams (overlapping streams, NOT a uniform ring!) ---- */
    {
      const { geo, cloudA, cloudB, cloudC } = this._clouds;
      // Colour mix: ~50% cyan (0), ~37.5% pink/magenta (1), ~12.5% pale lime (2)
      const colorPool = [0, 1, 0, 1, 0, 0, 1, 2, 0, 1, 0, 1, 1, 0, 2, 1];
      const items = [];

      // 13 organic irregular radial stream azimuths (varied angular spacing so it never looks like a ring!)
      const streamAz = [];
      const streamColor = [];
      for (let s = 0; s < CLOUD_STREAM_COUNT; s++) {
        const base = (s / CLOUD_STREAM_COUNT) * Math.PI * 2 + 0.19;
        streamAz.push(base + (rng.random() - 0.5) * 0.24);
        streamColor.push(colorPool[s % colorPool.length]);
      }

      // (A) Role 1: 26 Radial Ground Outflow Streamers (2 per stream, connecting base to rolling heads in f13-f20!)
      for (let i = 0; i < CLOUD_STREAMER_COUNT; i++) {
        const s = i % CLOUD_STREAM_COUNT;
        const sub = Math.floor(i / CLOUD_STREAM_COUNT);
        const az = streamAz[s] + (rng.random() - 0.5) * 0.14;
        const frontBias = Math.max(0, Math.sin(az));
        const sideBias = Math.abs(Math.cos(az));

        items.push({
          az,
          delay: sub * 0.16 + rng.random() * 0.14,
          maxDist: (2.35 + sub * 1.15 + rng.random() * 0.95) * (1.0 + 0.22 * frontBias + 0.16 * sideBias),
          baseSize: 1.65 + rng.random() * 0.85,
          cType: streamColor[s],
          tile: (s + sub) % 4,
          role: 1.0,
          seed: rng.random(),
          speedMult: 1.25 + rng.random() * 0.45,
          yHeight: 0.28 + rng.random() * 0.16,
          aspectY: 1.52 + rng.random() * 0.42,
          rotBias: (rng.random() - 0.5) * 0.22
        });
      }

      // (B) Role 0: 50 Overlapping Multi-Wave Art-Nouveau Scroll Puffs flowing outward along the 13 streams!
      for (let i = 0; i < CLOUD_PUFF_COUNT; i++) {
        const s = i % CLOUD_STREAM_COUNT;
        const wave = Math.floor(i / CLOUD_STREAM_COUNT); // 0..3 staggered puffs per stream!
        const az = streamAz[s] + (rng.random() - 0.5) * (0.14 + wave * 0.05);
        const frontBias = Math.max(0, Math.sin(az));
        const sideBias = Math.abs(Math.cos(az));

        // Staggered delays & distances: continuous overlapping streams in f13-f19,
        // sweeping cleanly OUT past the inner rune circle by f23-f29 so roots & darkened husk read clearly!
        const delay = wave * 0.14 + rng.random() * 0.15;
        const distTier = lerp(3.95, 6.25, (3 - Math.min(wave, 3)) / 3) + (rng.random() - 0.5) * 1.10;
        const maxDist = distTier * (1.0 + 0.34 * frontBias + 0.24 * sideBias);

        // Varied sizes: dramatic hero scrolls mixed with medium & compact nested curls!
        const sizeRand = rng.random();
        const baseSize = (sizeRand > 0.58 ? 2.25 + rng.random() * 0.85 : 1.30 + rng.random() * 0.85)
          * (1.0 + 0.18 * frontBias + 0.14 * sideBias);

        // Occasional color variation inside a stream while staying mostly cyan & pink
        const cType = rng.random() > 0.28 ? streamColor[s] : colorPool[(i + 3) % colorPool.length];
        const tile = (i + Math.floor(rng.random() * 3)) % 4;

        items.push({
          az,
          delay,
          maxDist,
          baseSize,
          cType,
          tile,
          role: 0.0,
          seed: rng.random(),
          speedMult: 0.96 + rng.random() * 0.48,
          yHeight: 0.30 + rng.random() * 0.32,
          aspectY: 1.04 + rng.random() * 0.32,
          rotBias: (rng.random() - 0.5) * 0.50
        });
      }

      // (C) Role 2: 28 Dense Foreground & Side-Flank Hero Art-Nouveau Billows (f19-f29 framing!)
      for (let i = 0; i < CLOUD_EDGE_COUNT; i++) {
        let az;
        if (i < 16) {
          // Foreground sweep along bottom-left, bottom-center-edge & bottom-right (keeps inner rune circle open!)
          az = lerp(0.14, Math.PI - 0.14, (i + 0.5) / 16) + (rng.random() - 0.5) * 0.20;
        } else {
          // Left and right sides wrapping densely past the side dummies!
          const sideSign = i % 2 === 0 ? 0.0 : Math.PI;
          az = sideSign + (rng.random() - 0.5) * 0.78;
        }

        const frontBias = Math.max(0, Math.sin(az));
        const sideBias = Math.abs(Math.cos(az));
        const delay = 0.24 + rng.random() * 0.55;
        // Sweep out to foreground edge & outer sides (r ~ 5.2..7.8m) without covering inner roots/husk!
        const maxDist = (4.65 + rng.random() * 2.15) * (1.0 + 0.28 * frontBias + 0.22 * sideBias);
        const baseSize = (1.95 + rng.random() * 1.25) * (1.0 + 0.14 * frontBias);
        const cType = colorPool[(i * 3 + 1) % colorPool.length];
        const tile = (i + Math.floor(rng.random() * 4)) % 4;

        items.push({
          az,
          delay,
          maxDist,
          baseSize,
          cType,
          tile,
          role: 2.0,
          seed: rng.random(),
          speedMult: 0.92 + rng.random() * 0.42,
          yHeight: 0.26 + rng.random() * 0.34 + (1.0 - frontBias) * 0.24,
          aspectY: 0.96 + rng.random() * 0.28,
          rotBias: (rng.random() - 0.5) * 0.68
        });
      }

      // Sort back-to-front by approximate world Z so foreground & closer scrolls cleanly overlap rear ones!
      items.sort((a, b) => (Math.sin(a.az) * a.maxDist) - (Math.sin(b.az) * b.maxDist));

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const o = i * 4;
        cloudA[o + 0] = it.az;
        cloudA[o + 1] = it.delay;
        cloudA[o + 2] = it.maxDist;
        cloudA[o + 3] = it.baseSize;

        cloudB[o + 0] = it.cType;
        cloudB[o + 1] = it.tile;
        cloudB[o + 2] = it.role;
        cloudB[o + 3] = it.seed;

        cloudC[o + 0] = it.speedMult;
        cloudC[o + 1] = it.yHeight;
        cloudC[o + 2] = it.aspectY;
        cloudC[o + 3] = it.rotBias;
      }

      geo.attributes.aCloudA.needsUpdate = true;
      geo.attributes.aCloudB.needsUpdate = true;
      geo.attributes.aCloudC.needsUpdate = true;
    }

    /* ---- 2. Radial Spore Spark Fountain (Thinner, Longer Luminous Streaks f15-f29) ---- */
    {
      const { geo, start, vel, params, hue } = this._sparks;
      for (let i = 0; i < SPARK_COUNT; i++) {
        const i3 = i * 3;
        const i4 = i * 4;

        // Fan across upper sky hemisphere above & framing the cap
        const az = (i / SPARK_COUNT) * Math.PI * 2 + (rng.random() - 0.5) * 0.32;
        const tier = rng.random();
        const elev = tier < 0.76
          ? 0.24 + rng.random() * 1.24
          : -0.02 + rng.random() * 0.30;

        const ce = Math.cos(elev);
        const se = Math.sin(elev);
        const r0 = 0.45 + rng.random() * 1.10;

        start[i3 + 0] = Math.cos(az) * r0;
        start[i3 + 1] = 2.48 + se * 0.82 + rng.random() * 0.35;
        start[i3 + 2] = Math.sin(az) * r0 * 0.62;

        // Faster burst velocities so thin streaks shoot boldly up & out!
        const spd = 2.9 + rng.random() * 4.4;
        vel[i3 + 0] = Math.cos(az) * ce * spd;
        vel[i3 + 1] = se * spd + 1.05;
        vel[i3 + 2] = Math.sin(az) * ce * spd * 0.55;

        params[i4 + 0] = i < 140 ? rng.random() * 0.16 : 0.16 + rng.random() * 0.52;
        params[i4 + 1] = 1.85 + rng.random() * 1.75;
        // Crisp slender glowing spark streaks (thinner & longer than original pills, clearly visible!)
        params[i4 + 2] = 0.092 + rng.random() * 0.056;
        params[i4 + 3] = rng.random();

        hue[i] = rng.random();
      }

      // Append localized spore sparks bursting off each dummy upon radial spore burst recoil
      const dRand = createRng('spore-dummy-burst-v1');
      const dummies = this.ctx.dummies;
      const names = dummies?.names ?? ['back', 'left', 'right'];
      let sIdx = SPARK_COUNT;
      for (let d = 0; d < names.length; d++) {
        const name = names[d];
        const info = this._dummyTiming[name];
        const bx = info ? info.dx : 0;
        const bz = info ? info.dz : -DUMMY_RING_RADIUS;
        const rx = info ? info.rx : 0;
        const rz = info ? info.rz : -1;
        const tHit = info ? info.tBurstHit : this._dummyBurstBase;

        for (let k = 0; k < DUMMY_SPARKS_PER_DUMMY; k++) {
          const i3 = sIdx * 3;
          const i4 = sIdx * 4;
          const ang = dRand.random() * Math.PI * 2;
          const r0 = 0.14 + dRand.random() * 0.42;

          start[i3 + 0] = bx + Math.cos(ang) * r0;
          start[i3 + 1] = 1.05 + dRand.random() * 1.55;
          start[i3 + 2] = bz + Math.sin(ang) * r0;

          const outSpd = 1.4 + dRand.random() * 2.5;
          const spreadSpd = 0.7 + dRand.random() * 1.6;
          vel[i3 + 0] = rx * outSpd + Math.cos(ang) * spreadSpd;
          vel[i3 + 1] = 0.95 + dRand.random() * 2.15;
          vel[i3 + 2] = rz * outSpd + Math.sin(ang) * spreadSpd;

          params[i4 + 0] = Math.max(0.02, tHit - T_PEAK_START + dRand.random() * 0.14);
          params[i4 + 1] = 0.95 + dRand.random() * 0.85;
          params[i4 + 2] = 0.082 + dRand.random() * 0.052;
          params[i4 + 3] = dRand.random();
          hue[sIdx] = dRand.random();
          sIdx++;
        }
      }

      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
      geo.attributes.aHue.needsUpdate = true;
    }

    /* ---- 2b. Small Bioluminescent Spore Puffs Bursting From Each Hit Dummy ---- */
    {
      const { geo, start, vel, params, meta } = this._dummyPuffs;
      const pRand = createRng('spore-dummy-puffs-v1');
      const dummies = this.ctx.dummies;
      const names = dummies?.names ?? ['back', 'left', 'right'];
      const colorCycle = [0, 1, 2, 1, 0, 2];

      let pIdx = 0;
      for (let d = 0; d < names.length; d++) {
        const name = names[d];
        const info = this._dummyTiming[name];
        const bx = info ? info.dx : 0;
        const bz = info ? info.dz : -DUMMY_RING_RADIUS;
        const rx = info ? info.rx : 0;
        const rz = info ? info.rz : -1;
        const stag = info ? info.tBurstHit - this._dummyBurstBase : 0;

        for (let k = 0; k < DUMMY_PUFFS_PER_DUMMY; k++) {
          const i3 = pIdx * 3;
          const i4 = pIdx * 4;
          const ang = (k / DUMMY_PUFFS_PER_DUMMY) * Math.PI * 2 + (pRand.random() - 0.5) * 0.45;
          const r0 = 0.16 + pRand.random() * 0.44;

          start[i3 + 0] = bx + Math.cos(ang) * r0;
          start[i3 + 1] = 0.95 + pRand.random() * 1.65;
          start[i3 + 2] = bz + Math.sin(ang) * r0;

          const outSpd = 0.95 + pRand.random() * 1.55;
          const radSpd = 0.55 + pRand.random() * 1.15;
          vel[i3 + 0] = rx * outSpd + Math.cos(ang) * radSpd;
          vel[i3 + 1] = 0.55 + pRand.random() * 1.05;
          vel[i3 + 2] = rz * outSpd + Math.sin(ang) * radSpd;

          params[i4 + 0] = Math.max(0, stag + pRand.random() * 0.16);
          params[i4 + 1] = 0.95 + pRand.random() * 0.65;
          params[i4 + 2] = 0.72 + pRand.random() * 0.56;
          params[i4 + 3] = pRand.random();

          meta[i4 + 0] = colorCycle[(k + d) % colorCycle.length];
          meta[i4 + 1] = (k + d * 2) % 4;
          meta[i4 + 2] = (pRand.random() - 0.5) * 1.4;
          meta[i4 + 3] = 0;
          pIdx++;
        }
      }

      geo.attributes.aStart.needsUpdate = true;
      geo.attributes.aVel.needsUpdate = true;
      geo.attributes.aParams.needsUpdate = true;
      geo.attributes.aMeta.needsUpdate = true;
    }

    /* ---- 3. Glitter Seeds (Emerald-Mint Wisp Dust + Ambient Floor Sparkles) ---- */
    this._glitterSeeds.length = 0;
    const wispGlitterCount = 400;
    for (let i = 0; i < GLITTER_COUNT; i++) {
      if (i < wispGlitterCount) {
        const wispIdx = i % WISP_COUNT;
        // Start trails past u=0.18 so glittering dust follows sweeping arms instead of crowding center husk!
        const u = 0.18 + Math.pow(rng.random(), 0.90) * 0.72;
        this._glitterSeeds.push({
          kind: 0,
          wispIdx,
          u,
          ox: (rng.random() - 0.5) * 0.58,
          oy: -0.02 - Math.pow(rng.random(), 1.15) * 0.62,
          oz: (rng.random() - 0.5) * 0.36,
          size: 0.072 + rng.random() * 0.088,
          phase: rng.random() * Math.PI * 2,
          hue: rng.random()
        });
      } else {
        const az = rng.random() * Math.PI * 2;
        const r = 0.65 + Math.pow(rng.random(), 0.72) * 6.8;
        this._glitterSeeds.push({
          kind: 1,
          az,
          r,
          y: 0.06 + rng.random() * 0.95,
          driftSpeed: 0.22 + rng.random() * 0.50,
          size: 0.056 + rng.random() * 0.072,
          phase: rng.random() * Math.PI * 2,
          hue: rng.random()
        });
      }
    }
  }

  /**
   * Compute exact shot times when Spore's crawling 3D roots, outward rolling clouds,
   * and radial peak spore burst reach each r=4.95 dummy.
   */
  _computeDummyTimings() {
    this._dummyTiming = {};
    const cfg = this.config;
    const dummies = this.ctx.dummies;
    const names = dummies?.names ?? ['back', 'left', 'right'];
    const rootPos = this.rootsGeo?.attributes?.position;
    const rootDist = this.rootsGeo?.attributes?.aDist;
    const rootScale = Math.max(0.25, cfg.rootRadius);

    // Leading radial spore burst leaves cap rim (~1.65 m) at T_PEAK_START at ~8.2 m/s
    const capRimR = 1.65 * cfg.capScale;
    const burstTravel = clamp((DUMMY_RING_RADIUS - capRimR) / 8.2, 0.22, 0.55);
    this._dummyBurstBase = T_PEAK_START + burstTravel;

    const burstStaggers = { back: 0.0, left: 0.018, right: 0.028 };

    for (const name of names) {
      const dRoot = dummies?.get(name);
      const dx = dRoot ? dRoot.position.x - this.centre.x : 0;
      const dz = dRoot ? dRoot.position.z - this.centre.z : -DUMMY_RING_RADIUS;
      const rLen = Math.hypot(dx, dz) || DUMMY_RING_RADIUS;
      const rx = dx / rLen;
      const rz = dz / rLen;

      // 1. Find smallest arc-length `aDist` of the 3D root mesh passing nearest this dummy base
      let nearestADist = rLen - 0.55;
      if (rootPos && rootDist) {
        let bestADist = 999;
        for (let i = 0; i < rootPos.count; i++) {
          const px = rootPos.getX(i);
          const pz = rootPos.getZ(i);
          const d2 = (px - dx) * (px - dx) + (pz - dz) * (pz - dz);
          if (d2 < 1.35 * 1.35) {
            const ad = rootDist.getX(i);
            if (ad < bestADist) bestADist = ad;
          }
        }
        if (bestADist < 900) nearestADist = bestADist;
      }

      // Invert growRadius(t) = lerp(0.45, 7.75, rootU^0.78) * rootRadius
      const minR = 0.45 * rootScale;
      const maxR = 7.75 * rootScale;
      const rootFrac = clamp((nearestADist - minR) / Math.max(0.1, maxR - minR), 0.01, 0.99);
      const rootU = Math.pow(rootFrac, 1.0 / 0.78);
      const tRootReach = T_ROOTS_START + rootU * 2.02;

      // 2. Rolling spore clouds reach r=4.95 around T_CLOUDS_START + 0.56 s (leading billow edge ~1.95 s)
      const tCloudReach = T_CLOUDS_START + 0.56 + (name === 'back' ? 0.06 : 0.0);

      // 3. Radial spore burst peak hit time
      const tBurstHit = this._dummyBurstBase + (burstStaggers[name] ?? 0);

      this._dummyTiming[name] = {
        dx,
        dz,
        rx,
        rz,
        tRootReach,
        tCloudReach,
        tBurstHit
      };
    }
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);

    this._peakTriggered = false;

    this._computeDummyTimings();
    this._initInstances();
    this._resetVisualState();
    this._updateRetint();

    // Schedule deterministic radial spore burst recoil hit on all 3 dummies (f15-f19 PEAK)
    const dummies = this.ctx.dummies;
    if (dummies?.hit) {
      const burstTwists = { back: 0.16, left: -0.18, right: 0.18 };
      const hitFlashHex = '#' + _hitFlash.getHexString();
      for (const name of dummies.names) {
        const info = this._dummyTiming[name];
        if (!info) continue;
        dummies.hit(name, {
          strength: 0.78,
          time: info.tBurstHit,
          stiffness: 88,
          damping: 0.27,
          twist: burstTwists[name] ?? 0.16,
          flashColor: hitFlashHex,
          flashIntensity: 0.80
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

  _evalWispPoint(spec, s, grow, t, scale, out) {
    const stemEnd = 0.62;
    const tx = spec.tx * scale;
    const ty = spec.ty * scale;
    const tz = spec.tz * scale;

    const waveX = Math.sin(t * 1.4 + spec.delay * 9.0 + s * 4.0) * 0.08 * s * grow;
    const waveY = Math.cos(t * 1.2 + spec.delay * 7.0 + s * 3.5) * 0.06 * s * grow;

    const p0x = spec.x0 * scale;
    const p0y = spec.y0 * scale;
    const p0z = spec.z0 * scale;

    const midX = lerp(p0x, tx, 0.46);
    const midY = lerp(p0y, ty, 0.42) + spec.archY * scale;
    const midZ = lerp(p0z, tz, 0.50);

    const reach = Easing.outCubic(grow);

    if (s <= stemEnd) {
      const u = (s / stemEnd) * reach;
      const mu = 1 - u;
      out.set(
        mu * mu * p0x + 2 * mu * u * midX + u * u * tx + waveX,
        mu * mu * p0y + 2 * mu * u * midY + u * u * ty + waveY,
        mu * mu * p0z + 2 * mu * u * midZ + u * u * tz
      );
      return;
    }

    const coilForm = smoothstep(0.22, 0.94, grow);
    const uEnd = reach;
    const muEnd = 1 - uEnd;

    const ex = muEnd * muEnd * p0x + 2 * muEnd * uEnd * midX + uEnd * uEnd * tx + waveX;
    const ey = muEnd * muEnd * p0y + 2 * muEnd * uEnd * midY + uEnd * uEnd * ty + waveY;
    const ez = muEnd * muEnd * p0z + 2 * muEnd * uEnd * midZ + uEnd * uEnd * tz;

    _tan.set(
      2 * muEnd * (midX - p0x) + 2 * uEnd * (tx - midX),
      2 * muEnd * (midY - p0y) + 2 * uEnd * (ty - midY),
      2 * muEnd * (midZ - p0z) + 2 * uEnd * (tz - midZ)
    );
    if (_tan.lengthSq() < 1e-6) _tan.set(tx >= 0 ? 1 : -1, 1, 0);
    _tan.normalize();

    _v1.set(0, 0, 1);
    _rad.crossVectors(_v1, _tan);
    if (_rad.lengthSq() < 1e-4) _rad.set(1, 0, 0);
    _rad.normalize().multiplyScalar(spec.curlDir);

    const coilU = (s - stemEnd) / (1.0 - stemEnd);
    const coilR0 = spec.coilR * scale * (0.28 + 0.72 * coilForm);
    const maxAngle = spec.turns * Math.PI * 2 * (0.14 + 0.86 * coilForm);
    const theta = coilU * maxAngle;

    const cx = ex + _rad.x * coilR0;
    const cy = ey + _rad.y * coilR0;
    const cz = ez + _rad.z * coilR0;

    const rTheta = coilR0 * Math.exp(-0.36 * theta / Math.max(1.0, spec.turns * 0.78));
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    out.set(
      cx - _rad.x * cosT * rTheta + _tan.x * sinT * rTheta,
      cy - _rad.y * cosT * rTheta + _tan.y * sinT * rTheta,
      cz - _rad.z * cosT * rTheta + _tan.z * sinT * rTheta
    );
  }

  _updateRetint() {
    const cfg = this.config;
    const def = DEFAULT_SETTINGS.spore;
    retintParams(_kCyan, def.colorCyan, cfg.colorCyan);
    retintParams(_kTeal, def.colorTeal, cfg.colorTeal);
    retintParams(_kMagenta, def.colorMagenta, cfg.colorMagenta);
    retintParams(_kViolet, def.colorViolet, cfg.colorViolet);
    retintParams(_kCyanCloud, def.colorCyanCloud, cfg.colorCyanCloud);
    retintParams(_kPinkCloud, def.colorPinkCloud, cfg.colorPinkCloud);
    retintParams(_kLimeCloud, def.colorLimeCloud, cfg.colorLimeCloud);
    retintParams(_kWispCore, def.colorWispCore, cfg.colorWispCore);
    retintParams(_kWispLime, def.colorWispLime, cfg.colorWispLime);

    retintColor(_bioCyan, _defBioCyan, _kCyan);
    retintColor(_bioMagenta, _defBioMagenta, _kMagenta);
    retintColor(_bioLime, _defBioLime, _kWispLime);
    retintColor(_rootCore, _defRootCore, _kCyan);
    retintColor(_skirtCore, _defSkirtCore, _kCyan);
    retintColor(_capRim, _defCapRim, _kCyan);
    retintColor(_veinCore, _defVeinCore, _kMagenta);
    retintColor(_hangCore, _defHangCore, _kCyan);
    retintColor(_flashCore, _defFlashCore, _kCyan);
    retintColor(_wispEmerald, _defWispEmerald, _kWispLime);
    retintColor(_hitFlash, _defHitFlash, _kViolet);
    retintColor(_screenFlash, _defScreenFlash, _kViolet);
    retintColor(_dummyDrain, _defDummyDrain, _kWispLime);
    retintColor(_dummyRimBase, _defDummyRimBase, _kCyan);
    retintColor(_glitWispA, _defGlitWispA, _kWispLime);
    retintColor(_glitWispB, _defGlitWispB, _kWispLime);
    retintColor(_glitFloorCyan, _defGlitFloorCyan, _kCyan);
    retintColor(_glitFloorLime, _defGlitFloorLime, _kWispLime);
    retintColor(_glitFloorViolet, _defGlitFloorViolet, _kViolet);
  }

  _sync(t, dt) {
    this._updateRetint();
    const cfg = this.config;
    const gOp = settings.global.opacity;
    const lingerFade = 1.0 - smoothstep(T_FADE_START, this.duration, t);

    if (t >= T_PEAK_CENTER - 0.05 && !this._peakTriggered) {
      this._peakTriggered = true;
      const expScale = settings.global.explosionIntensity;
      this.ctx.shake.add(0.07 * expScale, 3.8, 18);
      if (this.ctx.flash?.trigger) {
        this.ctx.flash.trigger(0.012 * expScale, 0.22, '#' + _screenFlash.getHexString());
      }
    }

    // Shared phase envelopes tuned to f03, f06, f10, f13, f16, f19, f23, f26, f29
    const wither = smoothstep(T_WITHER_START, 3.92, t);
    const capGone = smoothstep(3.40, 3.84, t); // cap shrinks & vanishes cleanly before f26 (3.90)
    const flatten = smoothstep(1.66, 2.20, t) * (1.0 - smoothstep(2.50, 2.92, t));
    const peakPulse = Math.exp(-Math.pow((t - T_PEAK_CENTER) / 0.28, 2.0));
    const chargeFlash = Math.exp(-Math.pow((t - T_CHARGE_PEAK) / 0.13, 2.0));
    const breathe = Math.sin(t * 3.2) * 0.03 * (1.0 - wither) + peakPulse * 0.18;

    const colCyan = getColor(cfg.colorCyan);
    const colTeal = getColor(cfg.colorTeal);
    const colMagenta = getColor(cfg.colorMagenta);
    const colViolet = getColor(cfg.colorViolet);
    const colHusk = getColor(cfg.colorHusk);

    /* ====================================================================== */
    /* 1. Floor Shadow Blotch + Velvety Bioluminescent Reflection Pool        */
    /* ====================================================================== */
    if (t >= T_SPROUT_START && lingerFade > 0.002) {
      this.floorPoolMesh.visible = true;
      const u = this.floorPoolMat.uniforms;
      const darkIn = smoothstep(T_SPROUT_START, 0.55, t);
      u.uOpacity.value = darkIn * lingerFade * gOp;
      u.uDarkRadius.value = lerp(1.40, 2.45, smoothstep(0.25, 1.50, t)) * cfg.rootRadius;
      u.uDarkStrength.value = 0.88 * (1.0 - smoothstep(2.60, 3.60, t) * 0.18);

      const cyanPool = smoothstep(0.75, 1.85, t) * (1.0 - smoothstep(2.65, 3.45, t)) * (0.45 + chargeFlash * 0.50 + peakPulse * 0.36);
      const violetPool = smoothstep(2.75, 3.65, t) * (0.96 + 0.10 * Math.sin(t * 2.4));
      u.uGlowCyan.value = cyanPool * cfg.rootIntensity;
      u.uGlowViolet.value = violetPool * cfg.rootIntensity;
      u.uEmberAmount.value = smoothstep(3.45, 3.95, t) * cfg.rootIntensity * 1.15;
      u.uColorCyan.value.copy(colCyan);
      u.uColorViolet.value.copy(colViolet);
      u.uRetintMagenta.value.copy(_kMagenta);
      u.uRetintTeal.value.copy(_kTeal);
    } else {
      this.floorPoolMesh.visible = false;
    }

    /* ====================================================================== */
    /* 2. Thick, Sprawling Glowing Floor Root Veins (f02-f29+)                */
    /* ====================================================================== */
    if (t >= T_ROOTS_START && lingerFade > 0.002) {
      this.rootsMesh.visible = true;
      // Reaches ~1.9m (f03), ~3.6m (f06), ~5.6m (f10), ~6.9m (f13), ~7.7m (f16-f29, well past side dummies!)
      const rootU = saturate((t - T_ROOTS_START) / 2.02);
      const growRadius = lerp(0.45, 7.75, Math.pow(rootU, 0.78)) * cfg.rootRadius;

      const u = this.rootsMat.uniforms;
      u.uOpacity.value = smoothstep(T_ROOTS_START, T_ROOTS_START + 0.14, t) * lingerFade * gOp;
      u.uIntensity.value = cfg.rootIntensity;
      u.uGrowRadius.value = growRadius;
      u.uPulseBoost.value = chargeFlash * 0.30 + peakPulse * 0.40;
      u.uWither.value = wither;
      u.uColorCyan.value.copy(colCyan);
      u.uColorViolet.value.copy(colViolet);
      u.uColorCore.value.copy(_rootCore);
    } else {
      this.rootsMesh.visible = false;
    }

    /* ====================================================================== */
    /* 3. Mushroom Growth Kinematics                                          */
    /* ====================================================================== */
    const capVisible = t >= T_SPROUT_START && capGone < 0.995 && lingerFade > 0.002;
    const stalkVisible = t >= 0.42 && lingerFade > 0.002;

    const sproutU = smoothstep(T_SPROUT_START, 0.50, t);
    const riseU = Easing.outQuad(smoothstep(0.32, 1.48, t));

    let capRimY = lerp(0.20, 2.62, riseU) - flatten * 0.14 - wither * 1.15;
    capRimY = Math.max(0.18, capRimY) * cfg.capScale;

    const capBaseScale = lerp(0.72, 1.26, riseU) * sproutU * lerp(1.0, 0.66, wither) * cfg.capScale;
    const capBellHeight = lerp(0.68, 1.50, riseU) * sproutU * lerp(1.0, 0.66, wither) * cfg.capScale;

    /* ---- Translucent Stalk ---- */
    if (stalkVisible) {
      this.stalkMesh.visible = true;
      const stalkTopY = lerp(capRimY + capBellHeight * 0.52, 0.96 * cfg.capScale, smoothstep(3.05, 3.80, t));
      const stalkRad = lerp(0.62, 0.94, riseU) * lerp(1.0, 0.56, wither) * cfg.capScale;
      this.stalkMesh.scale.set(stalkRad, Math.max(0.12, stalkTopY), stalkRad);

      const su = this.stalkMat.uniforms;
      su.uOpacity.value = smoothstep(0.42, 0.68, t) * (1.0 - smoothstep(3.55, 4.05, t) * 0.68) * lingerFade * gOp;
      su.uIntensity.value = cfg.capIntensity;
      su.uWither.value = wither;
      su.uPulseBoost.value = chargeFlash * 0.45 + peakPulse * 0.35;
      su.uColorCyan.value.copy(colCyan);
      su.uColorTeal.value.copy(colTeal);
      su.uColorViolet.value.copy(colViolet);
      su.uColorHusk.value.copy(colHusk);
    } else {
      this.stalkMesh.visible = false;
    }

    /* ---- Ruffled Jellyfish Collar / Skirt ---- */
    const skirtFade = smoothstep(0.65, 0.98, t) * (1.0 - smoothstep(2.95, 3.55, t));
    if (skirtFade > 0.005 && lingerFade > 0.002) {
      this.skirtMesh.visible = true;
      const skirtH = 0.58 * lerp(0.65, 1.02, riseU) * cfg.capScale;
      const skirtW = lerp(0.70, 1.08, riseU) * (1.0 + flatten * 0.14) * cfg.capScale;
      this.skirtMesh.position.set(0, Math.max(0.15, capRimY - skirtH * 0.72), 0);
      this.skirtMesh.scale.set(skirtW, skirtH, skirtW);

      const ku = this.skirtMat.uniforms;
      ku.uOpacity.value = skirtFade * lingerFade * gOp;
      ku.uIntensity.value = cfg.capIntensity;
      ku.uPulse.value = breathe;
      ku.uPulseBoost.value = chargeFlash * 0.35 + peakPulse * 0.30;
      ku.uColorCyan.value.copy(colCyan);
      ku.uColorCore.value.copy(_skirtCore);
    } else {
      this.skirtMesh.visible = false;
    }

    /* ---- Translucent Glassy Jellyfish Cap + Thin Pink Veins + Hanging Tendrils ---- */
    if (capVisible) {
      this.capPivot.visible = true;
      this.capPivot.position.set(0, capRimY, 0);
      this.capPivot.scale.set(capBaseScale, capBellHeight, capBaseScale);

      const capOp = smoothstep(T_SPROUT_START, T_SPROUT_START + 0.14, t) * (1.0 - capGone) * lingerFade * gOp;

      for (const mat of [this.capBackMat, this.capFrontMat]) {
        const u = mat.uniforms;
        u.uOpacity.value = capOp;
        u.uIntensity.value = cfg.capIntensity;
        u.uFlatten.value = flatten;
        u.uPulse.value = breathe;
        u.uPulseBoost.value = peakPulse;
        u.uCoreCharge.value = chargeFlash;
        u.uWither.value = wither;
        u.uColorCyan.value.copy(colCyan);
        u.uColorTeal.value.copy(colTeal);
        u.uColorMagenta.value.copy(colMagenta);
        u.uColorRim.value.copy(_capRim);
      }

      const vu = this.capVeinsMat.uniforms;
      vu.uOpacity.value = capOp * 0.96;
      vu.uIntensity.value = cfg.veinIntensity * (1.0 + chargeFlash * 0.22);
      vu.uFlatten.value = flatten;
      vu.uPulse.value = breathe;
      vu.uPulseBoost.value = peakPulse;
      vu.uWither.value = wither;
      vu.uColorMagenta.value.copy(colMagenta);
      vu.uColorCore.value.copy(_veinCore);
      vu.uColorViolet.value.copy(colViolet);

      const hangFade = smoothstep(0.75, 1.15, t) * (1.0 - smoothstep(1.90, 2.30, t));
      this.hangingMesh.visible = hangFade > 0.005;
      if (this.hangingMesh.visible) {
        const hu = this.hangingMat.uniforms;
        hu.uOpacity.value = hangFade * capOp;
        hu.uIntensity.value = cfg.capIntensity;
        hu.uFlatten.value = flatten;
        hu.uPulse.value = breathe;
        hu.uColorCyan.value.copy(colCyan);
        hu.uColorCore.value.copy(_hangCore);
      }
    } else {
      this.capPivot.visible = false;
    }

    /* ---- Pre-Peak Core Starburst Flash (f13 — localized inside glassy bell!) ---- */
    if (chargeFlash > 0.015 && lingerFade > 0.002) {
      this.coreFlashMesh.visible = true;
      const flashSize = lerp(1.60, 2.78, chargeFlash) * cfg.capScale;
      this.coreFlashMesh.position.set(0, capRimY + capBellHeight * 0.24, 0.08);
      this.coreFlashMesh.scale.set(flashSize, flashSize, 1);

      const fu = this.coreFlashMat.uniforms;
      fu.uOpacity.value = chargeFlash * 0.94 * lingerFade * gOp;
      fu.uIntensity.value = cfg.burstIntensity * 1.06;
      fu.uColorCore.value.copy(_flashCore);
      fu.uColorCyan.value.copy(colCyan);
      fu.uColorPink.value.copy(colMagenta);
    } else {
      this.coreFlashMesh.visible = false;
    }

    /* ====================================================================== */
    /* 4. Base Curly Fiddlehead Tendrils / Darkened Withered Husk (f06-f29+)  */
    /* ====================================================================== */
    if (t >= T_FIDDLE_START && lingerFade > 0.002) {
      this.fiddleMesh.visible = true;
      const fGrow = Easing.outCubic(smoothstep(T_FIDDLE_START, 1.56, t));
      const curlIn = smoothstep(3.05, 4.05, t);
      const scale = cfg.fiddleheadScale * lerp(0.92, 1.12, smoothstep(1.45, 3.80, t));
      this.fiddleMesh.scale.setScalar(scale);

      const fu = this.fiddleMat.uniforms;
      fu.uOpacity.value = smoothstep(T_FIDDLE_START, T_FIDDLE_START + 0.16, t) * lingerFade * gOp;
      fu.uIntensity.value = cfg.capIntensity;
      fu.uGrow.value = fGrow;
      fu.uCurlIn.value = curlIn;
      fu.uPulse.value = breathe;
      fu.uWither.value = wither;
      fu.uPulseBoost.value = peakPulse + chargeFlash * 0.25;
      fu.uColorTeal.value.copy(colTeal);
      fu.uColorCyan.value.copy(colCyan);
      fu.uColorViolet.value.copy(colViolet);
      fu.uColorHusk.value.copy(colHusk);
    } else {
      this.fiddleMesh.visible = false;
    }

    /* ====================================================================== */
    /* 5. Art-Nouveau Curling Spore Smoke Streams & Foreground/Side Billows   */
    /* ====================================================================== */
    if (t >= T_CLOUDS_START && lingerFade > 0.002) {
      this.cloudMesh.visible = true;
      const cu = this.cloudMat.uniforms;
      cu.uCloudAge.value = t - T_CLOUDS_START;
      cu.uScaleMult.value = cfg.cloudScale;
      cu.uOpacity.value = lingerFade * gOp;
      cu.uIntensity.value = cfg.cloudIntensity;
      cu.uColorCyan.value.copy(getColor(cfg.colorCyanCloud));
      cu.uColorPink.value.copy(getColor(cfg.colorPinkCloud));
      cu.uColorLime.value.copy(getColor(cfg.colorLimeCloud));
      cu.uRetintCyan.value.copy(_kCyanCloud);
      cu.uRetintPink.value.copy(_kPinkCloud);
      cu.uRetintLime.value.copy(_kLimeCloud);
    } else {
      this.cloudMesh.visible = false;
    }

    // 5b. Localized spore puffs bursting off each dummy during radial burst recoil
    const puffAge = t - this._dummyBurstBase;
    if (puffAge >= 0 && puffAge < 1.95 && lingerFade > 0.002) {
      this.dummyPuffMesh.visible = true;
      const pu = this.dummyPuffMat.uniforms;
      pu.uAge.value = puffAge;
      pu.uScaleMult.value = cfg.cloudScale;
      pu.uOpacity.value = 0.92 * lingerFade * gOp;
      pu.uIntensity.value = cfg.cloudIntensity * 1.05;
      pu.uColorCyan.value.copy(getColor(cfg.colorCyanCloud));
      pu.uColorPink.value.copy(getColor(cfg.colorPinkCloud));
      pu.uColorLime.value.copy(getColor(cfg.colorLimeCloud));
      pu.uRetintCyan.value.copy(_kCyanCloud);
      pu.uRetintPink.value.copy(_kPinkCloud);
      pu.uRetintLime.value.copy(_kLimeCloud);
    } else {
      this.dummyPuffMesh.visible = false;
    }

    /* ====================================================================== */
    /* 6. Peak Violet-Magenta Radial Energy Halo (f14-f17, behind cap!)       */
    /* ====================================================================== */
    const haloStart = 2.02;
    const haloEnd = 2.80;
    if (t >= haloStart && t <= haloEnd && lingerFade > 0.002) {
      this.haloMesh.visible = true;
      const uH = saturate((t - haloStart) / (haloEnd - haloStart));
      const haloEnv = smoothstep(0.0, 0.26, uH) * (1.0 - smoothstep(0.58, 1.0, uH));
      const haloDiam = lerp(5.4, 9.2, Easing.outQuad(uH)) * cfg.capScale;

      this.haloMesh.position.set(0, capRimY + capBellHeight * 0.44, -0.48);
      this.haloMesh.scale.set(haloDiam, haloDiam, 1);

      const hu = this.haloMat.uniforms;
      hu.uOpacity.value = haloEnv * 0.62 * lingerFade * gOp;
      hu.uIntensity.value = cfg.haloIntensity;
      hu.uExpand.value = uH;
      hu.uColorViolet.value.copy(colViolet);
      hu.uColorMagenta.value.copy(colMagenta);
      hu.uColorCyan.value.copy(colCyan);
    } else {
      this.haloMesh.visible = false;
    }

    /* ====================================================================== */
    /* 7. Radial Spore Spark Fountain (Thinner & Longer Streaks, f14-f29+)    */
    /* ====================================================================== */
    if (t >= T_PEAK_START && lingerFade > 0.002) {
      this.sparkMesh.visible = true;
      const su = this.sparkMat.uniforms;
      su.uAge.value = t - T_PEAK_START;
      su.uSizeScale.value = settings.global.particleSize * cfg.capScale;
      su.uIntensity.value = cfg.burstIntensity;
      su.uOpacity.value = lingerFade * gOp;
      su.uColorCyan.value.copy(colCyan);
      su.uColorLime.value.copy(getColor(cfg.colorWispLime));
      su.uColorViolet.value.copy(colViolet);
      su.uRetintCyan.value.copy(_kCyan);
      su.uRetintLime.value.copy(_kWispLime);
      su.uRetintViolet.value.copy(_kViolet);
    } else {
      this.sparkMesh.visible = false;
    }

    /* ====================================================================== */
    /* 8. Wide & High Curling Emerald-Mint Fiddlehead Wisps (f18-f29+)        */
    /* ====================================================================== */
    const camPos = this.ctx.camera?.position ?? _v2.set(0, 4.95, 14.6);
    const wispCore = getColor(cfg.colorWispCore);
    const wispLime = getColor(cfg.colorWispLime);
    const wispActive = t >= T_WISPS_START && lingerFade > 0.002;

    for (let i = 0; i < WISP_COUNT; i++) {
      const spec = this._wispSpecs[i];
      const wAge = t - (T_WISPS_START + spec.delay);
      if (!wispActive || wAge <= 0.01) {
        this._wispMeshes[i].visible = false;
        continue;
      }

      this._wispMeshes[i].visible = true;
      const growDur = spec.tier === 0 ? 1.18 : 0.88;
      const grow = saturate(wAge / growDur);
      const pts = this._wispPoints[i];

      for (let k = 0; k <= WISP_SEGMENTS; k++) {
        const s = k / WISP_SEGMENTS;
        this._evalWispPoint(spec, s, grow, t, cfg.wispScale, pts[k]);
      }

      this._wispRibbons[i].build(pts, {
        width: spec.width * cfg.wispScale * (0.46 + 0.54 * grow),
        mode: RibbonMode.BILLBOARD,
        cameraPosition: camPos,
        widthProfile: (u) => {
          // Very slender vine stem widening into a crisp, readable spiral fiddlehead curl!
          const stemW = lerp(0.18, 0.58, smoothstep(0.0, 0.60, u));
          const headW = 1.0 + 0.52 * smoothstep(0.58, 0.78, u) * (1.0 - smoothstep(0.86, 1.0, u));
          const tipTaper = 1.0 - smoothstep(0.84, 1.0, u) * 0.72;
          return stemW * headW * tipTaper;
        }
      });

      const wu = this._wispMats[i].uniforms;
      wu.uOpacity.value = smoothstep(0.0, 0.14, grow) * lingerFade * gOp;
      wu.uIntensity.value = cfg.wispIntensity;
      wu.uColorCore.value.copy(wispCore);
      wu.uColorLime.value.copy(wispLime);
      wu.uColorEmerald.value.copy(_wispEmerald);
    }

    /* ====================================================================== */
    /* 9. Wisp Trail Glitter + Ambient Floor/Cloud Spore Sparkles             */
    /* ====================================================================== */
    if (t >= 2.25 && lingerFade > 0.002) {
      this.glitterMesh.visible = true;
      const { geo, pos, col, size, alpha } = this._glitter;
      const floorSporeFade = smoothstep(2.35, 3.05, t);

      for (let i = 0; i < GLITTER_COUNT; i++) {
        const g = this._glitterSeeds[i];
        const i3 = i * 3;

        if (g.kind === 0) {
          const spec = this._wispSpecs[g.wispIdx];
          const wAge = t - (T_WISPS_START + spec.delay);
          if (wAge <= 0.05) {
            alpha[i] = 0;
            size[i] = 0;
            continue;
          }
          const grow = saturate(wAge / (spec.tier === 0 ? 1.18 : 0.88));
          const uSample = g.u * 0.82;
          this._evalWispPoint(spec, uSample, grow, t, cfg.wispScale, _v0);

          const drift = Math.sin(t * 2.4 + g.phase) * 0.06;
          pos[i3 + 0] = _v0.x + g.ox * grow + drift;
          pos[i3 + 1] = _v0.y + g.oy * grow + Math.cos(t * 2.0 + g.phase) * 0.05;
          pos[i3 + 2] = _v0.z + g.oz * grow;

          // Cool emerald-mint & aqua dust curtain trailing under each wide wisp
          const gCol = g.hue > 0.45 ? _glitWispA : _glitWispB;
          col[i3 + 0] = gCol.r;
          col[i3 + 1] = gCol.g;
          col[i3 + 2] = gCol.b;

          const twinkle = 0.45 + 0.55 * Math.sin(t * 7.2 + g.phase * 3.0);
          size[i] = g.size * (0.65 + 0.45 * grow);
          alpha[i] = smoothstep(0.06, 0.28, grow) * twinkle * 0.88;
        } else {
          const a = g.az + (t - 2.3) * 0.07 * g.driftSpeed;
          const r = g.r + Math.sin(t * 0.9 + g.phase) * 0.20;
          const y = g.y + Math.sin(t * 1.4 + g.phase) * 0.14;

          pos[i3 + 0] = Math.cos(a) * r;
          pos[i3 + 1] = Math.max(0.06, y);
          pos[i3 + 2] = Math.sin(a) * r;

          const fCol = g.hue < 0.52 ? _glitFloorCyan : (g.hue < 0.76 ? _glitFloorLime : _glitFloorViolet);
          col[i3 + 0] = fCol.r;
          col[i3 + 1] = fCol.g;
          col[i3 + 2] = fCol.b;

          const twinkle = 0.38 + 0.62 * Math.pow(Math.max(0.5 + 0.5 * Math.sin(t * 6.0 + g.phase * 4.0), 1e-4), 1.6);
          size[i] = g.size;
          alpha[i] = floorSporeFade * twinkle * 0.84;
        }
      }

      geo.attributes.aPos.needsUpdate = true;
      geo.attributes.aCol.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;

      this.glitterMat.uniforms.uSizeScale.value = settings.global.particleSize;
      this.glitterMat.uniforms.uOpacity.value = lingerFade * gOp;
      this.glitterMat.uniforms.uIntensity.value = cfg.wispIntensity;
      this.glitterMat.uniforms.uRetintWispCore.value.copy(_kWispCore);
    } else {
      this.glitterMesh.visible = false;
    }

    /* ====================================================================== */
    /* 10. Gentle Arena Lighting (soft bioluminescent bounce, no harsh glare) */
    /* ====================================================================== */
    const lScale = cfg.lightIntensity * settings.global.lightIntensity * lingerFade;
    const bloomEnv = smoothstep(T_SPROUT_START, 0.90, t);

    if (this.light) {
      _lightPos1.set(this.centre.x, 2.35, this.centre.z);
      _lightCol1.copy(colCyan).lerp(colViolet, smoothstep(2.35, 3.60, t));
      const baseInt = (1.1 + 1.6 * bloomEnv + 1.5 * chargeFlash + 2.0 * peakPulse) * (1.0 - wither * 0.30);
      this.ctx.lights.set(this.light, _lightPos1, _lightCol1, baseInt * lScale, 13.0, dt);
    }

    if (this.upperLight) {
      _lightPos2.set(this.centre.x, capRimY + capBellHeight * 0.65, this.centre.z);
      _lightCol2.copy(colCyan).lerp(colMagenta, 0.42 + peakPulse * 0.42);
      const upInt = (1.3 * bloomEnv + 2.5 * peakPulse + 1.8 * chargeFlash) * (1.0 - capGone);
      this.ctx.lights.set(this.upperLight, _lightPos2, _lightCol2, upInt * lScale, 13.0, dt);
    }

    // Keep inlaid arena runes antique gold
    if (this.ctx.runes?.setGlow) {
      this.ctx.runes.setGlow(colViolet, 0.0);
    }

    /* ====================================================================== */
    /* 11. Training Dummy Reactions: Root Veins -> Bioluminescent Infection   */
    /*     -> Radial Burst Recoil + Puffs -> Poisoned Wither Sag & Drain      */
    /* ====================================================================== */
    const dummies = this.ctx.dummies;
    if (dummies?.setStatus && dummies?.setSag && dummies?.setTint && dummies?.setRim) {
      for (let d = 0; d < dummies.names.length; d++) {
        const name = dummies.names[d];
        const info = this._dummyTiming[name];
        if (!info) continue;

        // 1. Glowing veins climb from base when the root growth front reaches this dummy,
        //    staying glowing through wither and fading smoothly with the spores.
        const veinClimb = smoothstep(info.tRootReach, info.tRootReach + 1.12, t);
        const veinAmt = veinClimb * lingerFade;
        const veinVioletMix = clamp(
          smoothstep(info.tRootReach + 0.55, info.tRootReach + 2.1, t) *
            (0.45 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.0 + d * 2.1))),
          0,
          0.85
        );
        _dummyVein.copy(_bioCyan).lerp(colViolet, veinVioletMix);
        const veinGlow = (1.12 + 0.34 * peakPulse) * lerp(1.0, 0.88, wither);
        dummies.setStatus(name, 'veins', veinAmt, { color: _dummyVein, glow: veinGlow });

        // 2. Spore clouds engulf dummies (f12+) -> pulsing bioluminescent cyan/magenta/lime tint (infected!)
        const cloudEngulf = smoothstep(info.tCloudReach - 0.18, info.tCloudReach + 0.42, t) * lingerFade;
        const cycle = (t * 0.68 + d * 0.333) % 1.0;
        if (cycle < 0.333) {
          _dummyTint.copy(_bioCyan).lerp(_bioMagenta, cycle * 3.0);
        } else if (cycle < 0.667) {
          _dummyTint.copy(_bioMagenta).lerp(_bioLime, (cycle - 0.333) * 3.0);
        } else {
          _dummyTint.copy(_bioLime).lerp(_bioCyan, (cycle - 0.667) * 3.0);
        }
        const bioPulse = 0.72 + 0.28 * Math.sin(t * 4.8 + d * 2.09);
        dummies.setTint(name, _dummyTint, cloudEngulf * 0.78 * bioPulse);

        // 3. Wither (f22-f29): partial forward poisoned droop (setSag) + slight 'drain'
        const sagAmt = wither * 0.62 * lingerFade;
        const drainAmt = wither * 0.36 * lingerFade;
        dummies.setSag(name, sagAmt);
        dummies.setStatus(name, 'drain', drainAmt, { color: _dummyDrain });

        // Rim follows pulsing infection tint while staying crisp (restrained during wither/drain)
        _dummyRim.copy(_dummyRimBase).lerp(_dummyTint, cloudEngulf * 0.76);
        const rimInt = 2.15 + cloudEngulf * 0.55 * bioPulse - wither * 0.40 * lingerFade;
        dummies.setRim(name, _dummyRim, Math.max(1.15, rimInt));
      }
    }
  }

  dispose() {
    this.floorPoolGeo.dispose();
    this.floorPoolMat.dispose();
    this.rootsGeo.dispose();
    this.rootsMat.dispose();
    this.stalkGeo.dispose();
    this.stalkMat.dispose();
    this.skirtGeo.dispose();
    this.skirtMat.dispose();
    this.capGeo.dispose();
    this.capBackMat.dispose();
    this.capFrontMat.dispose();
    this.capVeinsGeo.dispose();
    this.capVeinsMat.dispose();
    this.coreFlashGeo.dispose();
    this.coreFlashMat.dispose();
    this.hangingGeo.dispose();
    this.hangingMat.dispose();
    this.fiddleGeo.dispose();
    this.fiddleMat.dispose();
    this._clouds.geo.dispose();
    this.cloudMat.dispose();
    this._dummyPuffs?.geo.dispose();
    this.dummyPuffMat?.dispose();
    this.haloGeo.dispose();
    this.haloMat.dispose();
    this._sparks.geo.dispose();
    this.sparkMat.dispose();
    for (let i = 0; i < WISP_COUNT; i++) {
      this._wispRibbons[i].dispose();
      this._wispMats[i].dispose();
    }
    this._glitter.geo.dispose();
    this.glitterMat.dispose();
    super.dispose();
  }
}
