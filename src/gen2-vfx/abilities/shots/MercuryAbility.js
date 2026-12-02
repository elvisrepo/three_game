import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector2,
  Vector3
} from 'three';
import { ShotAbility } from './ShotAbility.js';
import { LAYER } from '../../core/Layers.js';
import { settings, DEFAULT_SETTINGS } from '../../config/settings.js';
import { Easing, clamp, lerp, saturate, smoothstep } from '../../utils/math.js';
import { getColor, retintParams, retintColor } from '../../utils/color.js';
import { rng } from '../../utils/rng.js';
import {
  createDropletMaterial,
  createDropFloorGlintMaterial,
  createPoolMaterial,
  createPoolShadowMaterial,
  createNeckMaterial,
  createSplashCrownMaterial,
  createFlyingDropletMaterial
} from '../../materials/shots/mercury/MercuryMaterials.js';

/* -------------------------------------------------------------------------- */
/* Timeline constants (frame f -> real-time t = f * 0.15 s)                */
/*   f00 = 0.00s, f03 = 0.45s, f04 = 0.60s, f05 = 0.75s, f06 = 0.90s          */
/*   f10 = 1.50s, f13 = 1.95s, f16 = 2.40s, f19 = 2.85s, f23 = 3.45s          */
/*   f27 = 4.05s, f29 = 4.35s, drain/fade = 4.65..6.00s                        */
/* -------------------------------------------------------------------------- */
const T_DROP_IMPACT = 0.66;
const T_STRIKE_LEFT = 2.58;   // f17.2: left neck visibly strikes left dummy chest!
const T_STRIKE_RIGHT = 2.68;  // f17.9: right neck visibly strikes right dummy chest right into f18!
const T_STRIKE_HIT = 2.64;
const T_COLLAPSE_START = 2.84;
const T_STRIKE_BACK = 2.78;   // f18.5: centre hero cobra rears back and strikes the back dummy chest!
const T_DRAIN_START = 3.90;   // f26.0: chrome coat starts draining slowly!
const T_FADE_START = 4.65;
const TOTAL_DURATION = 6.0;

/** Pool & hydra anchor (slightly forward of arena origin so hydra frames cleanly). */
const POOL_CENTER_Z = 0.36;
const DEFAULT_LEFT_X = -4.287;
const DEFAULT_LEFT_Z = 2.475;
const DEFAULT_RIGHT_X = 4.287;
const DEFAULT_RIGHT_Z = 2.475;
const DEFAULT_BACK_X = 0.0;
const DEFAULT_BACK_Z = -4.95;

const NECK_LENGTH_SEGS = 76;
const NECK_RADIAL_SEGS = 28;
const NECK_CTRL_COUNT = 7;
const CROWN_COUNT = 7;
const WHIP_COUNT = 21;
const WHIP_LENGTH_SEGS = 24;
const WHIP_RADIAL_SEGS = 10;
const FLYING_DROP_COUNT = 520;
const SATELLITE_COUNT = 32;

/* -------------------------------------------------------------------------- */
/* Reusable scratch objects (ZERO per-frame heap allocations)                  */
/* -------------------------------------------------------------------------- */
const _mat4 = new Matrix4();
const _zeroMat = new Matrix4().makeScale(0, 0, 0);
const _pos = new Vector3();
const _vel = new Vector3();
const _dir = new Vector3();
const _scale = new Vector3();
const _quat = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _worldUp = new Vector3(0, 1, 0);
const _lightPos = new Vector3();
const _defLightColor = new Color('#7fa8d4');
const _lightColor = new Color('#7fa8d4');
const _strikeDir = new Vector3();
const _dummyRimCol = new Color();
const _defDefaultRimCol = new Color('#3fd8ff');
const _defaultRimCol = new Color('#3fd8ff');
const _defSteelRimCol = new Color('#9cc8f4');
const _steelRimCol = new Color('#9cc8f4');
const _defCoatSideCol = new Color('#b8cce2');
const _coatSideCol = new Color('#b8cce2');
const _defCoatBackCol = new Color('#aec2d8');
const _coatBackCol = new Color('#aec2d8');
const _defFlashSideCol = new Color('#8ec8ff');
const _flashSideCol = new Color('#8ec8ff');
const _defFlashBackCol = new Color('#82b6eb');
const _flashBackCol = new Color('#82b6eb');
const _kTint = new Vector3(0, 1, 1);
const _kShadow = new Vector3(0, 1, 1);
const _kGold = new Vector3(0, 1, 1);
const _vA = new Vector3();
const _vB = new Vector3();
const _vC = new Vector3();
const _outward = new Vector3();
const _refVec = new Vector3();

/* -------------------------------------------------------------------------- */
/* Procedural geometry builders (called once per pooled shot instance)         */
/* -------------------------------------------------------------------------- */

/** Rear pool lobe: slow early creep + a surge of chrome flooding out when the back dummy is struck. */
function backSurgeAt(t) {
  return 0.55 * Easing.outQuad(saturate((t - 1.50) / 1.45)) +
    0.62 * Easing.outCubic(saturate((t - T_STRIKE_BACK) / 0.70));
}

function buildFallingTeardropGeometry() {
  const pts = [];
  const segs = 36;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * 1.02;
    const belly = Math.pow(Math.sin(t * Math.PI), 0.72);
    const taper = Math.pow(1.0 - t * 0.78, 1.12);
    const r = Math.max(0.001, belly * taper * 0.28);
    pts.push(new Vector2(r, y));
  }
  const geo = new LatheGeometry(pts, 32);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Organic liquid-mercury sleeve hugging the back dummy's pedestal base and lower
 * stand pole (`y = 0 .. 0.68 m`) as the spreading chrome pool creeps onto its base.
 */
function buildBackBaseCreepGeometry() {
  const pts = [
    new Vector2(0.86, 0.00),
    new Vector2(0.75, 0.055),
    new Vector2(0.68, 0.095),
    new Vector2(0.42, 0.135),
    new Vector2(0.20, 0.175),
    new Vector2(0.115, 0.24),
    new Vector2(0.088, 0.38),
    new Vector2(0.074, 0.56),
    new Vector2(0.056, 0.68),
    new Vector2(0.001, 0.70)
  ];
  const geo = new LatheGeometry(pts, 36);
  // Subtle organic molten-meniscus ripple around the upper collar so it reads as living liquid
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const wave = 1.0 + (0.08 * Math.sin(ang * 5.0 + 0.7) + 0.05 * Math.cos(ang * 8.0 - 1.1)) * smoothstep(0.04, 0.20, y);
    const yLobe = (0.045 * Math.sin(ang * 3.0 - 0.5) + 0.03 * Math.cos(ang * 5.0 + 1.2)) * smoothstep(0.18, 0.62, y);
    pos.setXYZ(i, x * wave, Math.max(0, y + yLobe), z * wave);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildPolarPoolGeometry(radialRings = 72, angularSegs = 144) {
  const ringValues = [];
  for (let i = 0; i <= radialRings; i++) {
    const u = i / radialRings;
    let r;
    if (u < 0.72) {
      r = (u / 0.72) * 0.86;
    } else {
      const t = (u - 0.72) / 0.28;
      r = 0.86 + 0.14 * Math.sin(t * Math.PI * 0.5);
    }
    ringValues.push(r);
  }

  const vertCount = (radialRings + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const polars = new Float32Array(vertCount * 2);
  const indices = [];

  let vi = 0;
  for (let ri = 0; ri <= radialRings; ri++) {
    const r = ringValues[ri];
    for (let ai = 0; ai <= angularSegs; ai++) {
      const ang = (ai / angularSegs) * Math.PI * 2 - Math.PI;
      positions[vi * 3 + 0] = Math.cos(ang) * r;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = Math.sin(ang) * r;
      polars[vi * 2 + 0] = r;
      polars[vi * 2 + 1] = ang;
      vi++;
    }
  }

  const stride = angularSegs + 1;
  for (let ri = 0; ri < radialRings; ri++) {
    for (let ai = 0; ai < angularSegs; ai++) {
      const a = ri * stride + ai;
      const b = a + 1;
      const c = (ri + 1) * stride + ai;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('aPolar', new Float32BufferAttribute(polars, 2));
  geo.setIndex(indices);
  return geo;
}

function buildSplashCrownGeometry(radialSegs = 180, heightSegs = 28) {
  const vertCount = (heightSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  let vi = 0;
  for (let hi = 0; hi <= heightSegs; hi++) {
    const v = hi / heightSegs;
    for (let ri = 0; ri <= radialSegs; ri++) {
      const u = ri / radialSegs;
      const ang = u * Math.PI * 2;
      positions[vi * 3 + 0] = Math.cos(ang);
      positions[vi * 3 + 1] = v;
      positions[vi * 3 + 2] = Math.sin(ang);
      uvs[vi * 2 + 0] = u;
      uvs[vi * 2 + 1] = v;
      vi++;
    }
  }

  const stride = radialSegs + 1;
  for (let hi = 0; hi < heightSegs; hi++) {
    for (let ri = 0; ri < radialSegs; ri++) {
      const a = hi * stride + ri;
      const b = a + 1;
      const c = (hi + 1) * stride + ri;
      const d = c + 1;
      indices.push(a, c, d, a, d, b);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Pre-allocated dynamic swept tube (used for both the 3 thick liquid-metal
 * serpent necks and the 18 curving liquid-chrome splash whip-tendrils!).
 */
function createDynamicTubeRig(lengthSegs, radialSegs, ctrlCount = 7) {
  const vertCount = (lengthSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  let vi = 0;
  for (let i = 0; i <= lengthSegs; i++) {
    const s = i / lengthSegs;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      uvs[vi * 2 + 0] = s;
      uvs[vi * 2 + 1] = u;
      vi++;
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  const posAttr = new BufferAttribute(positions, 3);
  const normAttr = new BufferAttribute(normals, 3);
  posAttr.setUsage(DynamicDrawUsage);
  normAttr.setUsage(DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', normAttr);
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);

  return {
    geo,
    positions,
    normals,
    posAttr,
    normAttr,
    lengthSegs,
    radialSegs,
    ctrl: Array.from({ length: ctrlCount }, () => new Vector3()),
    spinePos: Array.from({ length: lengthSegs + 1 }, () => new Vector3()),
    spineTan: Array.from({ length: lengthSegs + 1 }, () => new Vector3()),
    spineNorm: Array.from({ length: lengthSegs + 1 }, () => new Vector3()),
    spineBinorm: Array.from({ length: lengthSegs + 1 }, () => new Vector3()),
    cosRing: Float32Array.from({ length: radialSegs + 1 }, (_, j) => Math.cos((j / radialSegs) * Math.PI * 2)),
    sinRing: Float32Array.from({ length: radialSegs + 1 }, (_, j) => Math.sin((j / radialSegs) * Math.PI * 2))
  };
}

function sampleCatmullRom(pts, u, out) {
  const n = pts.length;
  const maxSeg = n - 1;
  const scaled = clamp(u, 0, 1) * maxSeg;
  const i1 = Math.min(maxSeg - 1, Math.floor(scaled));
  const t = scaled - i1;

  const p0 = pts[Math.max(0, i1 - 1)];
  const p1 = pts[i1];
  const p2 = pts[Math.min(maxSeg, i1 + 1)];
  const p3 = pts[Math.min(maxSeg, i1 + 2)];

  const t2 = t * t;
  const t3 = t2 * t;

  out.set(
    0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    0.5 * ((2 * p1.z) + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3)
  );
  return out;
}

/**
 * Rebuild a swept tube mesh in place with twist-free Bishop parallel transport,
 * organic thickness variation, and bulbous blobby liquid-metal hydra heads!
 */
function updateTubeMeshGeometry(rig, {
  baseRadius,
  midRadius,
  throatRadius = midRadius * 0.82,
  headBulbBoost = 0.58,
  headWidthMul = 1.26,
  headHeightMul = 0.94,
  headReveal = 0.0,
  collapse = 0.0,
  shotTime = 0.0,
  seed = 0.0,
  visibleFrac = 1.0,
  isWhip = false
}) {
  const L = rig.lengthSegs;
  const R = rig.radialSegs;
  const { ctrl, spinePos, spineTan, spineNorm, spineBinorm, positions, normals, cosRing, sinRing } = rig;

  for (let i = 0; i <= L; i++) {
    const s = (i / L) * visibleFrac;
    sampleCatmullRom(ctrl, s, spinePos[i]);
  }

  for (let i = 0; i <= L; i++) {
    if (i === 0) spineTan[i].subVectors(spinePos[1], spinePos[0]);
    else if (i === L) spineTan[i].subVectors(spinePos[L], spinePos[L - 1]);
    else spineTan[i].subVectors(spinePos[i + 1], spinePos[i - 1]);
    if (spineTan[i].lengthSq() < 1e-8) spineTan[i].set(0, 1, 0);
    else spineTan[i].normalize();
  }

  // Twist-free Bishop parallel-transport frame
  _refVec.set(0, 0, 1);
  if (Math.abs(spineTan[0].dot(_refVec)) > 0.92) _refVec.set(1, 0, 0);
  spineNorm[0].copy(_refVec).addScaledVector(spineTan[0], -spineTan[0].dot(_refVec)).normalize();
  spineBinorm[0].crossVectors(spineTan[0], spineNorm[0]).normalize();

  for (let i = 1; i <= L; i++) {
    const T = spineTan[i];
    const prevN = spineNorm[i - 1];
    spineNorm[i].copy(prevN).addScaledVector(T, -prevN.dot(T));
    if (spineNorm[i].lengthSq() < 1e-8) {
      _refVec.set(1, 0, 0);
      if (Math.abs(T.dot(_refVec)) > 0.9) _refVec.set(0, 0, 1);
      spineNorm[i].copy(_refVec).addScaledVector(T, -T.dot(_refVec));
    }
    spineNorm[i].normalize();
    spineBinorm[i].crossVectors(T, spineNorm[i]).normalize();
  }

  const stride = R + 1;
  const intactTop = 1.0 - collapse * 1.05;

  for (let i = 0; i <= L; i++) {
    const s = i / L;
    const P = spinePos[i];
    const T = spineTan[i];
    const N = spineNorm[i];
    const B = spineBinorm[i];

    let r;
    if (isWhip) {
      // Sleek tapered liquid-mercury splash finger/tendril with organic beading & glossy bulbous droplet tip!
      const baseFlare = Math.pow(1.0 - smoothstep(0.0, 0.24, s), 1.8) * 0.85;
      const midBead = Math.sin(s * 18.0 - shotTime * 6.0 + seed * 4.0) * 0.14 * smoothstep(0.18, 0.78, s);
      const tipBead = Math.exp(-Math.pow((s - 0.91) / 0.075, 2)) * 0.72;
      const taper = lerp(baseRadius, midRadius, Math.pow(s, 0.62));
      const tipClose = s > 0.91 ? Math.pow(Math.max(0.0, 1.0 - (s - 0.91) / 0.09), 0.48) : 1.0;
      r = taper * (1.0 + baseFlare + midBead + tipBead) * (i === L ? 0.001 : Math.max(0.001, tipClose));
    } else {
      // ---- Thick organic liquid-metal hydra neck ----
      // Wide molten fillet at pool root -> thick tapering muscular neck -> slender throat -> bulbous blobby serpent head!
      const fillet = Math.pow(1.0 - smoothstep(0.0, 0.22, s), 2.0) * 0.82;
      const neckTaper = lerp(baseRadius, midRadius, smoothstep(0.0, 0.56, s));
      const throatTaper = lerp(neckTaper, throatRadius, smoothstep(0.48, 0.77, s));
      r = throatTaper * (1.0 + fillet);

      // Visible organic molten-metal thickness variation (travelling metaball swells along the neck!)
      const bulgeWave =
        Math.sin(s * 9.5 - shotTime * 2.9 + seed * 5.0) * 0.135 +
        Math.sin(s * 17.0 - shotTime * 4.3 + seed * 8.7) * 0.068 +
        Math.cos(s * 5.2 + seed * 2.3) * 0.075;
      const bulgeMask = smoothstep(0.06, 0.22, s) * smoothstep(0.84, 0.66, s) * lerp(0.45, 1.0, headReveal);
      r *= 1.0 + bulgeWave * bulgeMask;

      // Slight organic neck-to-head throat pinch (s ≈ 0.74) followed by a THICK BULBOUS BLOBBY SERPENT HEAD (s ≈ 0.87)!
      const throatPinch = -Math.exp(-Math.pow((s - 0.73) / 0.065, 2)) * 0.11 * headReveal;
      const headBulb = Math.exp(-Math.pow((s - 0.87) / 0.078, 2)) * headBulbBoost * headReveal;
      const snoutLobe = Math.exp(-Math.pow((s - 0.945) / 0.036, 2)) * 0.24 * headReveal;
      r *= 1.0 + throatPinch + headBulb + snoutLobe;

      // Smooth rounded blobby dome when emerging (f06) -> chunky rounded liquid-mercury snout once risen (NOT a thin pin!)
      const domeCap = s > 0.74 ? Math.pow(Math.max(0.0, 1.0 - (s - 0.74) / 0.26), 0.44) : 1.0;
      const blobbyHeadCap = s > 0.885 ? Math.pow(Math.max(0.0, 1.0 - (s - 0.885) / 0.115), 0.42) : 1.0;
      const activeCap = lerp(domeCap, blobbyHeadCap, headReveal);
      r *= i === L ? 0.001 : Math.max(0.001, activeCap);

      // Top-down Rayleigh-Plateau liquid breakup during collapse (f19..f23)
      if (collapse > 0.001) {
        const distFromCut = intactTop - s;
        const beadWave = 0.54 + 0.54 * Math.sin(s * 28.0 - shotTime * 9.5 + seed * 7.0);
        const pinchZone = smoothstep(0.36, 0.0, distFromCut) * smoothstep(-0.08, 0.07, distFromCut);
        const cutMask = smoothstep(-0.05, 0.15, distFromCut);
        r *= cutMask * lerp(1.0, Math.max(0.14, beadWave), pinchZone * smoothstep(0.0, 0.28, collapse));
        r *= lerp(1.0, 0.52, smoothstep(0.28, 1.0, collapse));
      }
    }

    // Twist-free dorsal/lateral head sculpting + subtle organic cross-section asymmetry along neck
    const headShapeMask = isWhip ? 0.0 : smoothstep(0.70, 0.87, s) * headReveal;
    let hasDorsal = false;
    let dx = 0, dy = 1, dz = 0;
    if (headShapeMask > 0.005) {
      const tDotU = T.dot(_worldUp);
      _vA.set(_worldUp.x - T.x * tDotU, _worldUp.y - T.y * tDotU, _worldUp.z - T.z * tDotU);
      if (_vA.lengthSq() > 1e-4) {
        _vA.normalize();
        dx = _vA.x; dy = _vA.y; dz = _vA.z;
        hasDorsal = true;
      }
    }
    const dorsalMul = lerp(1.0, headHeightMul, headShapeMask);
    const lateralMul = lerp(1.0, headWidthMul, headShapeMask);
    const bodyOvalPhase = s * 4.5 + seed * 3.1 - shotTime * 1.2;
    const bodyOvalAmp = isWhip ? 0.0 : 0.068 * smoothstep(0.08, 0.25, s) * smoothstep(0.88, 0.72, s);

    for (let j = 0; j <= R; j++) {
      const ca = cosRing[j];
      const sa = sinRing[j];
      let ux = N.x * ca + B.x * sa;
      let uy = N.y * ca + B.y * sa;
      let uz = N.z * ca + B.z * sa;

      // Subtle fluid cross-section asymmetry so necks read as organic molten metal, not extruded pipes
      let radialMod = 1.0;
      if (bodyOvalAmp > 0.001) {
        const ringAng = (j / R) * Math.PI * 2;
        radialMod += Math.cos(ringAng * 2.0 + bodyOvalPhase) * bodyOvalAmp;
      }

      if (hasDorsal) {
        const uDotD = ux * dx + uy * dy + uz * dz;
        const dPartX = dx * uDotD;
        const dPartY = dy * uDotD;
        const dPartZ = dz * uDotD;
        const lPartX = ux - dPartX;
        const lPartY = uy - dPartY;
        const lPartZ = uz - dPartZ;
        // Sculpted bulbous cobra brow dome on top + subtly tucked jaw underside
        const brow = uDotD > 0
          ? 1.0 + 0.14 * Math.pow(uDotD, 1.3) * headShapeMask
          : 1.0 - 0.16 * (-uDotD) * headShapeMask;
        ux = (dPartX * dorsalMul + lPartX * lateralMul) * brow;
        uy = (dPartY * dorsalMul + lPartY * lateralMul) * brow;
        uz = (dPartZ * dorsalMul + lPartZ * lateralMul) * brow;
      }

      const rr = r * radialMod;
      const idx = (i * stride + j) * 3;
      positions[idx + 0] = P.x + ux * rr;
      positions[idx + 1] = P.y + uy * rr;
      positions[idx + 2] = P.z + uz * rr;
    }
  }

  // Guaranteed-outward smooth vertex normals
  for (let i = 0; i <= L; i++) {
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(L, i + 1);
    const P = spinePos[i];
    for (let j = 0; j <= R; j++) {
      const jPrev = (j - 1 + R) % R;
      const jNext = (j + 1) % R;

      const curIdx = (i * stride + j) * 3;
      const idxP = (iPrev * stride + j) * 3;
      const idxN = (iNext * stride + j) * 3;
      const idxL = (i * stride + jPrev) * 3;
      const idxR = (i * stride + jNext) * 3;

      _vA.set(positions[idxN] - positions[idxP], positions[idxN + 1] - positions[idxP + 1], positions[idxN + 2] - positions[idxP + 2]);
      _vB.set(positions[idxR] - positions[idxL], positions[idxR + 1] - positions[idxL + 1], positions[idxR + 2] - positions[idxL + 2]);

      if (i === L) {
        _vC.copy(spineTan[L]);
      } else {
        _vC.crossVectors(_vB, _vA);
        _outward.set(positions[curIdx] - P.x, positions[curIdx + 1] - P.y, positions[curIdx + 2] - P.z);
        if (_vC.lengthSq() < 1e-10) {
          _vC.copy(_outward);
        } else if (_vC.dot(_outward) < 0) {
          _vC.negate();
        }
        if (_vC.lengthSq() < 1e-10) _vC.set(0, 1, 0);
        else _vC.normalize();
      }

      normals[curIdx + 0] = _vC.x;
      normals[curIdx + 1] = _vC.y;
      normals[curIdx + 2] = _vC.z;
    }
  }

  rig.posAttr.needsUpdate = true;
  rig.normAttr.needsUpdate = true;
}

/* -------------------------------------------------------------------------- */
/* 02 — Mercury Hydra                                                         */
/* -------------------------------------------------------------------------- */
export class MercuryAbility extends ShotAbility {
  constructor(context) {
    super('mercury', context, TOTAL_DURATION);
  }

  createShaders() {
    const runeTex = this.ctx.runes?.texture ?? null;
    const runeExtent = this.ctx.runes?.extent ?? 5.9;

    this.root = new Group();
    this.root.name = 'MercuryHydraRoot';
    this.root.layers.set(LAYER.VFX);
    this.group.add(this.root);

    this._chromeMaterials = [];

    /* ---- 1. Falling Liquid-Chrome Teardrop (f00–f04) ---- */
    this.dropletGeo = buildFallingTeardropGeometry();
    this.dropletMat = createDropletMaterial(runeTex, runeExtent);
    this._chromeMaterials.push(this.dropletMat);
    this.dropletMesh = new Mesh(this.dropletGeo, this.dropletMat);
    this.dropletMesh.layers.set(LAYER.VFX);
    this.dropletMesh.renderOrder = 8;
    this.dropletMesh.frustumCulled = false;
    this.root.add(this.dropletMesh);

    this.dropGlintGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5);
    this.dropGlintMat = createDropFloorGlintMaterial();
    this.dropGlintMesh = new Mesh(this.dropGlintGeo, this.dropGlintMat);
    this.dropGlintMesh.position.set(0, 0.012, POOL_CENTER_Z);
    this.dropGlintMesh.layers.set(LAYER.VFX);
    this.dropGlintMesh.renderOrder = 5;
    this.dropGlintMesh.frustumCulled = false;
    this.root.add(this.dropGlintMesh);

    /* ---- 2. 3D Sculpted Spreading Lobed Dark-Mirror Chrome Pool + Contact Shadow ---- */
    this.poolGeo = buildPolarPoolGeometry(72, 144);
    this.poolMat = createPoolMaterial(runeTex, runeExtent);
    this._chromeMaterials.push(this.poolMat);
    this.poolMesh = new Mesh(this.poolGeo, this.poolMat);
    this.poolMesh.position.set(0, 0.004, POOL_CENTER_Z);
    this.poolMesh.layers.set(LAYER.VFX);
    this.poolMesh.renderOrder = 6;
    this.poolMesh.frustumCulled = false;
    this.root.add(this.poolMesh);

    this.poolShadowGeo = buildPolarPoolGeometry(16, 96);
    this.poolShadowMat = createPoolShadowMaterial();
    this.poolShadowMesh = new Mesh(this.poolShadowGeo, this.poolShadowMat);
    this.poolShadowMesh.position.set(0, 0.002, POOL_CENTER_Z);
    this.poolShadowMesh.layers.set(LAYER.VFX);
    this.poolShadowMesh.renderOrder = 4;
    this.poolShadowMesh.frustumCulled = false;
    this.root.add(this.poolShadowMesh);

    /* ---- 2b. Back-Dummy Lower Stand/Base Chrome Creep Meniscus Collar ---- */
    this.backCreepGeo = buildBackBaseCreepGeometry();
    this.backCreepMat = createNeckMaterial(runeTex, runeExtent, 9.1);
    this._chromeMaterials.push(this.backCreepMat);
    this.backCreepMesh = new Mesh(this.backCreepGeo, this.backCreepMat);
    this.backCreepMesh.layers.set(LAYER.VFX);
    this.backCreepMesh.renderOrder = 7;
    this.backCreepMesh.frustumCulled = false;
    this.root.add(this.backCreepMesh);

    /* ---- 3. Three Thick Organic Liquid-Metal Serpent Necks (f06–f23) ---- */
    this._necks = [];
    for (let i = 0; i < 3; i++) {
      const rig = createDynamicTubeRig(NECK_LENGTH_SEGS, NECK_RADIAL_SEGS, NECK_CTRL_COUNT);
      const mat = createNeckMaterial(runeTex, runeExtent, i * 1.47 + 0.35);
      this._chromeMaterials.push(mat);
      const mesh = new Mesh(rig.geo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 7;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this._necks.push({ rig, mat, mesh });
    }

    /* ---- 4a. Dense Thin-Sheet 3D Liquid-Chrome Splash Crowns (x6, f11–f26) ---- */
    this.crownGeo = buildSplashCrownGeometry(180, 28);
    this._crowns = [];
    const crownSeeds = [0.23, 1.17, 2.39, 3.61, 4.79, 5.83];
    for (let i = 0; i < CROWN_COUNT; i++) {
      const mat = createSplashCrownMaterial(runeTex, runeExtent, crownSeeds[i]);
      this._chromeMaterials.push(mat);
      const mesh = new Mesh(this.crownGeo, mat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 8;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this._crowns.push({ mat, mesh });
    }

    /* ---- 4b. 18 Sculpted 3D Curved Liquid Splash Fingers / Whip-Tendrils (f14–f25) ---- */
    this._whips = [];
    this.whipMat = createNeckMaterial(runeTex, runeExtent, 7.3);
    this._chromeMaterials.push(this.whipMat);
    for (let i = 0; i < WHIP_COUNT; i++) {
      const rig = createDynamicTubeRig(WHIP_LENGTH_SEGS, WHIP_RADIAL_SEGS, 4);
      const mesh = new Mesh(rig.geo, this.whipMat);
      mesh.layers.set(LAYER.VFX);
      mesh.renderOrder = 8;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this._whips.push({
        rig,
        mesh,
        tStart: 0,
        tPeak: 0,
        tEnd: 0,
        cx: 0,
        cz: POOL_CENTER_Z + 0.18,
        ang: 0,
        baseR: 0.7,
        reachR: 2.2,
        peakH: 1.5,
        curl: 0.25,
        thickness: 0.08
      });
    }

    /* ---- 5. Instanced Flying Chrome Droplets (520) + Detached Puddle & Settling Beads (32) ---- */
    this.ballGeo = new SphereGeometry(1.0, 12, 10);
    this.flyDropMat = createFlyingDropletMaterial(runeTex, runeExtent);
    this._chromeMaterials.push(this.flyDropMat);

    this.flyDropMesh = new InstancedMesh(this.ballGeo, this.flyDropMat, FLYING_DROP_COUNT + SATELLITE_COUNT);
    this.flyDropMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.flyDropMesh.layers.set(LAYER.VFX);
    this.flyDropMesh.renderOrder = 9;
    this.flyDropMesh.frustumCulled = false;
    this.root.add(this.flyDropMesh);

    this._drops = Array.from({ length: FLYING_DROP_COUNT }, () => ({
      t0: 0,
      life: 1,
      sx: 0, sy: 0, sz: 0,
      vx: 0, vy: 0, vz: 0,
      gravity: 9.2,
      radius: 0.04,
      stretch: 1.35,
      bounce: false
    }));

    this._satellites = Array.from({ length: SATELLITE_COUNT }, () => ({
      tAppear: 0,
      x: 0, z: 0,
      vx: 0, vz: 0,
      rx: 0.1, ry: 0.04, rz: 0.1,
      rotY: 0,
      isPuddle: false
    }));

    this._resetVisualState();
  }

  get instanceCount() {
    return this.flyDropMesh?.visible ? FLYING_DROP_COUNT + SATELLITE_COUNT : 0;
  }

  _resetVisualState() {
    this.dropletMesh.visible = false;
    this.dropGlintMesh.visible = false;
    this.poolMesh.visible = false;
    this.poolShadowMesh.visible = false;
    this.backCreepMesh.visible = false;
    for (let i = 0; i < this._necks.length; i++) this._necks[i].mesh.visible = false;
    for (let i = 0; i < this._crowns.length; i++) this._crowns[i].mesh.visible = false;
    for (let i = 0; i < this._whips.length; i++) this._whips[i].mesh.visible = false;
    this.flyDropMesh.visible = false;

    const totalInst = FLYING_DROP_COUNT + SATELLITE_COUNT;
    for (let i = 0; i < totalInst; i++) this.flyDropMesh.setMatrixAt(i, _zeroMat);
    this.flyDropMesh.instanceMatrix.needsUpdate = true;
  }

  /** Resolve a dummy's floor position in MercuryRoot-local XZ coordinates. */
  _getDummyLocalXZ(name, fallbackX, fallbackZ) {
    const root = this.ctx.dummies?.get?.(name);
    if (!root) return { x: fallbackX, z: fallbackZ };
    return {
      x: root.position.x - this.centre.x,
      z: root.position.z - this.centre.z
    };
  }

  /** Compute exact time when the spreading pool's rear lobe reaches the back dummy's pedestal rim. */
  _computeBackPoolReachTime() {
    const back = this._getDummyLocalXZ('back', DEFAULT_BACK_X, DEFAULT_BACK_Z);
    const maxR = this.config.poolRadius;
    const distFromPool = Math.hypot(back.x, back.z - POOL_CENTER_Z);
    // Pedestal outer radius in world space = 0.42 * 1.65 = 0.693 m
    const targetEdge = Math.max(2.0, distFromPool - 0.69);
    for (let s = 1.20; s <= 3.80; s += 0.02) {
      const pAge = Math.max(0, s - T_DROP_IMPACT);
      const stage1 = Easing.outCubic(saturate(pAge / 0.55));
      const stage2 = smoothstep(0.85, 2.55, s);
      const stage3 = Easing.outCubic(saturate((s - 2.35) / 1.12));
      const baseRadius = lerp(0.32, 1.48, stage1) + 0.86 * stage2 + (maxR - 2.34) * 0.84 * stage3;
      const lobeAmp = lerp(0.60, 1.16, smoothstep(0.75, 2.95, s));
      const organicBack = 1.0 + 0.22 * lobeAmp;
      const backSpread = backSurgeAt(s);
      if (baseRadius * organicBack + backSpread >= targetEdge) {
        return s;
      }
    }
    return 2.68;
  }

  _initTrajectories() {
    const leftD = this._getDummyLocalXZ('left', DEFAULT_LEFT_X, DEFAULT_LEFT_Z);
    const rightD = this._getDummyLocalXZ('right', DEFAULT_RIGHT_X, DEFAULT_RIGHT_Z);
    const backD = this._getDummyLocalXZ('back', DEFAULT_BACK_X, DEFAULT_BACK_Z);
    // Outward direction of the back dummy from the arena centre (its tendrils fan around it like the side strikes).
    const backAng = Math.atan2(backD.z, backD.x);
    const backLen = Math.hypot(backD.x, backD.z) || 1;
    const backOutX = backD.x / backLen;
    const backOutZ = backD.z / backLen;

    // Configure 18 sculpted curved 3D liquid splash fingers / whip-tendrils across f14..f25!
    const whipPresets = [
      // ---- Collar crown eruption fingers (f14.5–f19.5, active at f16!) ----
      { tStart: 2.12, tPeak: 2.48, tEnd: 2.95, cx: 0.0, cz: POOL_CENTER_Z + 0.12, ang: 2.86, baseR: 0.85, reachR: 1.85, peakH: 1.48, curl: 0.24, thick: 0.062 },
      { tStart: 2.16, tPeak: 2.52, tEnd: 2.98, cx: 0.0, cz: POOL_CENTER_Z + 0.12, ang: 0.28, baseR: 0.85, reachR: 1.92, peakH: 1.42, curl: -0.22, thick: 0.060 },
      { tStart: 2.18, tPeak: 2.55, tEnd: 3.00, cx: 0.0, cz: POOL_CENTER_Z + 0.12, ang: 2.24, baseR: 0.78, reachR: 1.55, peakH: 1.30, curl: 0.18, thick: 0.052 },
      { tStart: 2.20, tPeak: 2.58, tEnd: 3.02, cx: 0.0, cz: POOL_CENTER_Z + 0.12, ang: 0.88, baseR: 0.78, reachR: 1.60, peakH: 1.34, curl: -0.18, thick: 0.052 },
      { tStart: 2.22, tPeak: 2.56, tEnd: 3.00, cx: 0.0, cz: POOL_CENTER_Z + 0.12, ang: -1.42, baseR: 0.72, reachR: 1.40, peakH: 1.52, curl: 0.15, thick: 0.054 },

      // ---- Left, right & back dummy strike splash tendrils erupting right around the struck dummies! ----
      { tStart: T_STRIKE_LEFT - 0.02, tPeak: T_STRIKE_LEFT + 0.26, tEnd: T_STRIKE_LEFT + 0.76, cx: leftD.x, cz: leftD.z, ang: 2.82, baseR: 0.45, reachR: 1.95, peakH: 2.10, curl: 0.28, thick: 0.072 },
      { tStart: T_STRIKE_LEFT + 0.02, tPeak: T_STRIKE_LEFT + 0.30, tEnd: T_STRIKE_LEFT + 0.80, cx: leftD.x, cz: leftD.z, ang: 2.08, baseR: 0.42, reachR: 1.75, peakH: 1.92, curl: -0.22, thick: 0.064 },
      { tStart: T_STRIKE_LEFT + 0.04, tPeak: T_STRIKE_LEFT + 0.32, tEnd: T_STRIKE_LEFT + 0.82, cx: leftD.x, cz: leftD.z, ang: -2.42, baseR: 0.40, reachR: 1.65, peakH: 1.78, curl: 0.20, thick: 0.058 },
      { tStart: T_STRIKE_RIGHT - 0.02, tPeak: T_STRIKE_RIGHT + 0.26, tEnd: T_STRIKE_RIGHT + 0.76, cx: rightD.x, cz: rightD.z, ang: 0.32, baseR: 0.45, reachR: 1.95, peakH: 2.08, curl: -0.28, thick: 0.072 },
      { tStart: T_STRIKE_RIGHT + 0.02, tPeak: T_STRIKE_RIGHT + 0.30, tEnd: T_STRIKE_RIGHT + 0.80, cx: rightD.x, cz: rightD.z, ang: 1.06, baseR: 0.42, reachR: 1.75, peakH: 1.88, curl: 0.22, thick: 0.064 },
      { tStart: T_STRIKE_RIGHT + 0.04, tPeak: T_STRIKE_RIGHT + 0.32, tEnd: T_STRIKE_RIGHT + 0.82, cx: rightD.x, cz: rightD.z, ang: -0.72, baseR: 0.40, reachR: 1.65, peakH: 1.76, curl: -0.20, thick: 0.058 },
      { tStart: T_STRIKE_BACK - 0.02, tPeak: T_STRIKE_BACK + 0.26, tEnd: T_STRIKE_BACK + 0.76, cx: backD.x, cz: backD.z, ang: backAng + 0.20, baseR: 0.45, reachR: 1.95, peakH: 2.10, curl: 0.28, thick: 0.072 },
      { tStart: T_STRIKE_BACK + 0.02, tPeak: T_STRIKE_BACK + 0.30, tEnd: T_STRIKE_BACK + 0.80, cx: backD.x, cz: backD.z, ang: backAng - 0.62, baseR: 0.42, reachR: 1.75, peakH: 1.92, curl: -0.22, thick: 0.064 },
      { tStart: T_STRIKE_BACK + 0.04, tPeak: T_STRIKE_BACK + 0.32, tEnd: T_STRIKE_BACK + 0.82, cx: backD.x, cz: backD.z, ang: backAng + 1.06, baseR: 0.40, reachR: 1.65, peakH: 1.78, curl: 0.20, thick: 0.058 },

      // ---- Dramatic central collapse flung liquid whip-arms (t = 3.45 s) ----
      { tStart: 2.94, tPeak: 3.42, tEnd: 3.86, cx: 0.0, cz: POOL_CENTER_Z + 0.18, ang: 2.74, baseR: 0.52, reachR: 3.15, peakH: 2.48, curl: 0.34, thick: 0.105 },
      { tStart: 2.96, tPeak: 3.45, tEnd: 3.90, cx: 0.0, cz: POOL_CENTER_Z + 0.18, ang: 0.42, baseR: 0.52, reachR: 3.25, peakH: 2.62, curl: -0.36, thick: 0.108 },
      { tStart: 2.98, tPeak: 3.44, tEnd: 3.88, cx: 0.0, cz: POOL_CENTER_Z + 0.18, ang: 2.26, baseR: 0.58, reachR: 2.55, peakH: 1.92, curl: 0.24, thick: 0.084 },
      { tStart: 3.00, tPeak: 3.46, tEnd: 3.90, cx: 0.0, cz: POOL_CENTER_Z + 0.18, ang: 0.90, baseR: 0.58, reachR: 2.62, peakH: 1.98, curl: -0.24, thick: 0.084 },
      { tStart: 3.02, tPeak: 3.42, tEnd: 3.84, cx: 0.0, cz: POOL_CENTER_Z + 0.18, ang: -1.24, baseR: 0.45, reachR: 1.85, peakH: 2.28, curl: 0.20, thick: 0.078 },
      { tStart: 3.04, tPeak: 3.44, tEnd: 3.86, cx: 0.0, cz: POOL_CENTER_Z + 0.18, ang: -2.02, baseR: 0.45, reachR: 1.95, peakH: 2.12, curl: -0.20, thick: 0.076 },
      { tStart: 3.02, tPeak: 3.40, tEnd: 3.82, cx: 0.0, cz: POOL_CENTER_Z + 0.18, ang: 1.56, baseR: 0.62, reachR: 2.05, peakH: 1.56, curl: 0.18, thick: 0.068 }
    ];

    for (let i = 0; i < WHIP_COUNT; i++) {
      const w = this._whips[i];
      const p = whipPresets[i];
      w.tStart = p.tStart;
      w.tPeak = p.tPeak;
      w.tEnd = p.tEnd;
      w.cx = p.cx;
      w.cz = p.cz;
      w.ang = p.ang + (rng.random() - 0.5) * 0.14;
      w.baseR = p.baseR;
      w.reachR = p.reachR;
      w.peakH = p.peakH;
      w.curl = p.curl;
      w.thickness = p.thick;
    }

    let idx = 0;

    // Group A (0..89): Fine & medium chrome spray detaching from central collar crown fingers (f13–f19, rich at f16!)
    for (let i = 0; i < 90; i++, idx++) {
      const d = this._drops[idx];
      // Cluster around ~14 finger directions so spray reads as fluid streams off crown tips!
      const fingerIdx = i % 14;
      const ang = (fingerIdx / 14) * Math.PI * 2 + (rng.random() - 0.5) * 0.22;
      const r0 = 1.05 + rng.random() * 0.72;
      const isFine = rng.random() > 0.34;
      const spd = (isFine ? 2.1 : 1.5) + rng.random() * 2.7;
      d.t0 = 1.82 + rng.random() * 0.82;
      d.life = 0.56 + rng.random() * 0.48;
      d.sx = Math.cos(ang) * r0;
      d.sy = 0.62 + rng.random() * 0.78;
      d.sz = POOL_CENTER_Z + Math.sin(ang) * r0 * 0.82;
      d.vx = Math.cos(ang) * spd;
      d.vy = (isFine ? 2.6 : 2.1) + rng.random() * 2.8;
      d.vz = Math.sin(ang) * spd * 0.80;
      d.gravity = 9.2 + rng.random() * 2.2;
      d.radius = isFine ? 0.017 + rng.random() * 0.024 : 0.038 + rng.random() * 0.036;
      d.stretch = 1.24 + rng.random() * 0.45;
      d.bounce = false;
    }

    // Group B (90..249): Dense strike-crown splash spray erupting off all three struck dummies!
    const strikeSites = [
      { x: leftD.x, y: 1.48, z: leftD.z, tBase: T_STRIKE_LEFT - 0.02, outX: -0.86, outZ: 0.50 },
      { x: rightD.x, y: 1.48, z: rightD.z, tBase: T_STRIKE_RIGHT - 0.02, outX: 0.86, outZ: 0.50 },
      { x: backD.x, y: 1.48, z: backD.z, tBase: T_STRIKE_BACK - 0.02, outX: backOutX, outZ: backOutZ }
    ];
    for (let i = 0; i < 160; i++, idx++) {
      const d = this._drops[idx];
      const site = strikeSites[i % 3];
      const fingerIdx = i % 12;
      const ang = (fingerIdx / 12) * Math.PI * 2 + (rng.random() - 0.5) * 0.34;
      const r0 = 0.22 + rng.random() * 0.62;
      const isFine = rng.random() > 0.38;
      const spd = (isFine ? 2.1 : 1.5) + rng.random() * 2.9;
      d.t0 = site.tBase + rng.random() * 0.52;
      d.life = 0.56 + rng.random() * 0.50;
      d.sx = site.x + Math.cos(ang) * r0;
      d.sy = site.y + (rng.random() - 0.45) * 0.72;
      d.sz = site.z + Math.sin(ang) * r0 * 0.82;
      const pushMul = 1.35 + rng.random() * 1.45;
      d.vx = Math.cos(ang) * spd + site.outX * pushMul;
      d.vy = (isFine ? 2.8 : 2.1) + rng.random() * 3.1;
      d.vz = Math.sin(ang) * spd * 0.78 + site.outZ * pushMul;
      d.gravity = 9.4 + rng.random() * 2.2;
      d.radius = isFine ? 0.017 + rng.random() * 0.024 : 0.040 + rng.random() * 0.044;
      d.stretch = 1.26 + rng.random() * 0.50;
      d.bounce = i % 5 === 0;
    }

    // Group C (250..369): Coherent beaded liquid chains trailing off whip-tendril tips & collapsing necks (f18–f25)
    for (let i = 0; i < 120; i++, idx++) {
      const d = this._drops[idx];
      const w = this._whips[i % WHIP_COUNT];
      const chainPos = 0.52 + rng.random() * 0.48;
      const ca = Math.cos(w.ang);
      const sa = Math.sin(w.ang);
      const tx = -sa;
      const tz = ca;
      const rHere = w.baseR + w.reachR * chainPos;

      d.t0 = lerp(w.tStart + 0.14, w.tPeak + 0.16, rng.random());
      d.life = 0.52 + rng.random() * 0.42;
      d.sx = w.cx + ca * rHere + tx * w.curl * chainPos + (rng.random() - 0.5) * 0.18;
      d.sy = Math.max(0.45, w.peakH * (0.55 + 0.45 * chainPos) + (rng.random() - 0.5) * 0.22);
      d.sz = w.cz + (sa * rHere + tz * w.curl * chainPos) * 0.85 + (rng.random() - 0.5) * 0.18;

      const outSpd = 1.5 + rng.random() * 2.8;
      d.vx = ca * outSpd + tx * w.curl * 0.9 + (rng.random() - 0.5) * 0.65;
      d.vy = 1.8 + rng.random() * 3.0;
      d.vz = sa * outSpd * 0.85 + (rng.random() - 0.5) * 0.65;
      d.gravity = 9.4 + rng.random() * 2.2;
      const isHeroBlob = rng.random() > 0.68;
      d.radius = isHeroBlob ? 0.044 + rng.random() * 0.046 : 0.016 + rng.random() * 0.026;
      d.stretch = isHeroBlob ? 1.38 + rng.random() * 0.48 : 1.20 + rng.random() * 0.35;
      d.bounce = false;
    }

    // Group D (370..474): Explosive central collapse fountain & fine outward mercury mist (peaking at f23!)
    for (let i = 0; i < 105; i++, idx++) {
      const d = this._drops[idx];
      const streamAng = ((i % 16) / 16) * Math.PI * 2 + (rng.random() - 0.5) * 0.28;
      const r0 = 0.35 + rng.random() * 1.15;
      const isFine = rng.random() > 0.34;
      const spd = (isFine ? 2.4 : 1.7) + rng.random() * 3.4;
      d.t0 = 2.94 + rng.random() * 0.58;
      d.life = 0.58 + rng.random() * 0.48;
      d.sx = Math.cos(streamAng) * r0;
      d.sy = 0.55 + rng.random() * 1.35;
      d.sz = POOL_CENTER_Z + Math.sin(streamAng) * r0 * 0.80;
      d.vx = Math.cos(streamAng) * spd;
      d.vy = (isFine ? 3.1 : 2.2) + rng.random() * 3.8;
      d.vz = Math.sin(streamAng) * spd * 0.78;
      d.gravity = 9.6 + rng.random() * 2.2;
      d.radius = isFine ? 0.015 + rng.random() * 0.024 : 0.042 + rng.random() * 0.048;
      d.stretch = 1.24 + rng.random() * 0.46;
      d.bounce = i % 6 === 0;
    }

    // Group E (475..519): Late lingering airborne droplets & fine rebound spray still aloft at f27 (t=4.05s)!
    for (let i = 0; i < 45; i++, idx++) {
      const d = this._drops[idx];
      const ang = (i / 45) * Math.PI * 2 + (rng.random() - 0.5) * 0.40;
      const r0 = 0.65 + rng.random() * 3.15;
      const isHighLingering = i < 24;
      d.t0 = isHighLingering ? 3.48 + rng.random() * 0.42 : 3.68 + rng.random() * 0.38;
      d.life = isHighLingering ? 0.68 + rng.random() * 0.32 : 0.44 + rng.random() * 0.30;
      d.sx = Math.cos(ang) * r0;
      d.sy = isHighLingering ? 0.35 + rng.random() * 0.55 : 0.12 + rng.random() * 0.18;
      d.sz = POOL_CENTER_Z + Math.sin(ang) * r0 * 0.80;
      d.vx = Math.cos(ang) * (0.55 + rng.random() * 1.35);
      d.vy = isHighLingering ? 2.6 + rng.random() * 2.0 : 1.5 + rng.random() * 1.4;
      d.vz = Math.sin(ang) * (0.50 + rng.random() * 1.15);
      d.gravity = 9.4 + rng.random() * 1.2;
      d.radius = 0.018 + rng.random() * 0.032;
      d.stretch = 1.22 + rng.random() * 0.36;
      d.bounce = false;
    }

    // Satellites:
    // [0] = Iconic detached rounded mercury puddle on front-right (f11–f20!)
    {
      const p = this._satellites[0];
      p.tAppear = 1.52;
      p.x = 3.02;
      p.z = POOL_CENTER_Z + 1.32;
      p.vx = 0.04;
      p.vz = 0.02;
      p.rx = 0.40;
      p.ry = 0.072;
      p.rz = 0.28;
      p.rotY = -0.25;
      p.isPuddle = true;
    }

    // [1..31] = Surface-tension flattened mercury beads rolling & settling around/on the pool (f22–f29+)
    for (let i = 1; i < SATELLITE_COUNT; i++) {
      const b = this._satellites[i];
      const isOuter = i < 19;
      const ang = ((i - 1) / (SATELLITE_COUNT - 1)) * Math.PI * 2 + (rng.random() - 0.5) * 0.32;
      const rad = isOuter ? 3.70 + rng.random() * 1.25 : 0.75 + rng.random() * 2.55;
      b.tAppear = isOuter ? 3.12 + rng.random() * 0.68 : 3.45 + rng.random() * 0.52;
      b.x = Math.cos(ang) * rad;
      b.z = POOL_CENTER_Z + Math.sin(ang) * rad * 0.82;
      const driftSpd = isOuter ? 0.14 + rng.random() * 0.24 : 0.06 + rng.random() * 0.12;
      b.vx = Math.cos(ang + (rng.random() - 0.5) * 0.8) * driftSpd;
      b.vz = Math.sin(ang + (rng.random() - 0.5) * 0.8) * driftSpd * 0.82;
      const radBase = isOuter ? 0.052 + rng.random() * 0.088 : 0.032 + rng.random() * 0.054;
      b.rx = radBase * (1.0 + rng.random() * 0.45);
      b.ry = radBase * 0.44;
      b.rz = radBase * (0.90 + rng.random() * 0.38);
      b.rotY = rng.random() * Math.PI * 2;
      b.isPuddle = false;
    }
  }

  onSpawn() {
    this.duration = TOTAL_DURATION * settings.global.lifetime;
    this.root.position.copy(this.centre);

    this._impactShook = false;
    this._strikeShook = false;
    this._collapseShook = false;
    this._backPoolReachTime = this._computeBackPoolReachTime();

    this._initTrajectories();
    this._resetVisualState();
    this._updateRetint();

    // Schedule deterministic dummy hits:
    //  - Left & right dummies take heavy knockback + steel-blue flash on exact neck strike!
    //  - Back dummy takes the same heavy hit when the centre cobra strikes it!
    const dummies = this.ctx.dummies;
    if (dummies?.hit) {
      const leftD = this._getDummyLocalXZ('left', DEFAULT_LEFT_X, DEFAULT_LEFT_Z);
      const rightD = this._getDummyLocalXZ('right', DEFAULT_RIGHT_X, DEFAULT_RIGHT_Z);
      const flashSideHex = '#' + _flashSideCol.getHexString();
      const flashBackHex = '#' + _flashBackCol.getHexString();

      _strikeDir.set(leftD.x, 0, leftD.z).normalize();
      dummies.hit('left', {
        strength: 1.20,
        dir: _strikeDir,
        time: T_STRIKE_LEFT,
        stiffness: 74,
        damping: 0.23,
        twist: -0.26,
        flashColor: flashSideHex,
        flashIntensity: 0.96
      });

      _strikeDir.set(rightD.x, 0, rightD.z).normalize();
      dummies.hit('right', {
        strength: 1.20,
        dir: _strikeDir,
        time: T_STRIKE_RIGHT,
        stiffness: 74,
        damping: 0.23,
        twist: 0.26,
        flashColor: flashSideHex,
        flashIntensity: 0.96
      });

      const backD = this._getDummyLocalXZ('back', DEFAULT_BACK_X, DEFAULT_BACK_Z);
      _strikeDir.set(backD.x, 0, backD.z).normalize();
      dummies.hit('back', {
        strength: 1.20,
        dir: _strikeDir,
        time: T_STRIKE_BACK,
        stiffness: 74,
        damping: 0.23,
        twist: 0.18,
        flashColor: flashBackHex,
        flashIntensity: 0.96
      });
    }

    this.light = this.ctx.lights.acquire();
    this._sync(0, 0);
  }

  onUpdate(t, dt) {
    this._sync(t, dt);
  }

  onDestroy() {
    this._resetVisualState();
    this.ctx.dummies?.resetAll?.();
  }

  _updateRetint() {
    const cfg = this.config;
    const def = DEFAULT_SETTINGS.mercury;
    retintParams(_kTint, def.colorTint, cfg.colorTint);
    retintParams(_kShadow, def.colorShadow, cfg.colorShadow);
    retintParams(_kGold, def.colorGold, cfg.colorGold);

    retintColor(_lightColor, _defLightColor, _kTint);
    retintColor(_defaultRimCol, _defDefaultRimCol, _kTint);
    retintColor(_steelRimCol, _defSteelRimCol, _kTint);
    retintColor(_coatSideCol, _defCoatSideCol, _kTint);
    retintColor(_coatBackCol, _defCoatBackCol, _kTint);
    retintColor(_flashSideCol, _defFlashSideCol, _kTint);
    retintColor(_flashBackCol, _defFlashBackCol, _kTint);
  }

  _syncChromeUniforms(fade) {
    this._updateRetint();
    const cfg = this.config;
    const tint = getColor(cfg.colorTint);
    const shadow = getColor(cfg.colorShadow);
    const gold = getColor(cfg.colorGold);
    const bright = cfg.chromeBrightness * settings.global.shaderIntensity;
    const goldRefl = cfg.goldReflection;
    const opacity = fade * settings.global.opacity;

    for (let i = 0; i < this._chromeMaterials.length; i++) {
      const u = this._chromeMaterials[i].uniforms;
      u.uColorTint.value.copy(tint);
      u.uColorShadow.value.copy(shadow);
      u.uColorGold.value.copy(gold);
      u.uRetintTint.value.copy(_kTint);
      u.uRetintShadow.value.copy(_kShadow);
      u.uRetintGold.value.copy(_kGold);
      u.uChromeBrightness.value = bright;
      u.uGoldReflection.value = goldRefl;
      u.uOpacity.value = opacity;
    }
    if (this.dropGlintMat?.uniforms?.uRetintTint) {
      this.dropGlintMat.uniforms.uRetintTint.value.copy(_kTint);
    }
    if (this.poolShadowMat?.uniforms?.uColorShadow) {
      this.poolShadowMat.uniforms.uColorShadow.value.copy(shadow);
    }
  }

  /**
   * Sculpt three THICK, organic, asymmetric liquid-metal Hydra necks rising
   * to side-dummy head height and higher, curling in distinct 3D question-mark
   * / swan-neck sweeps with bulbous blobby serpent heads and living thickness variation!
   */
  _updateNecks(t) {
    const cfg = this.config;
    const hScale = cfg.neckHeight / 4.25;
    const thickScale = cfg.neckThickness;
    const neckRootsUniform = this.poolMat.uniforms.uNeckRoots.value;
    const leftD = this._getDummyLocalXZ('left', DEFAULT_LEFT_X, DEFAULT_LEFT_Z);
    const rightD = this._getDummyLocalXZ('right', DEFAULT_RIGHT_X, DEFAULT_RIGHT_Z);

    for (let i = 0; i < 3; i++) neckRootsUniform[i].set(0, 0, 0.5, 0);

    const specs = [
      {
        // 0: CENTRE HERO COBRA — rises tallest (~4.40 m, high above side dummies!),
        //    thick muscular fluid stem sweeping into a dramatic forward '?' cobra arch!
        tStart: 0.72,
        tFull: 1.54,
        tStrike: T_STRIKE_BACK,
        tCollapse: 3.08,
        tEnd: 3.74,
        baseX: 0.04,
        baseZ: POOL_CENTER_Z - 0.10,
        baseR: 0.48,
        midR: 0.33,
        throatR: 0.25,
        headBulb: 0.50,
        headW: 1.24,
        headH: 0.96
      },
      {
        // 1: LEFT GRAND SWAN-NECK — rises & coils toward left dummy (f10-f15), then whips
        //    forward to visibly STRIKE the left dummy's chest at T_STRIKE_LEFT (f17-f18)!
        tStart: 0.90,
        tFull: 1.66,
        tStrike: T_STRIKE_LEFT,
        tCollapse: 2.98,
        tEnd: 3.64,
        baseX: -0.44,
        baseZ: POOL_CENTER_Z + 0.06,
        baseR: 0.46,
        midR: 0.32,
        throatR: 0.24,
        headBulb: 0.52,
        headW: 1.28,
        headH: 0.96
      },
      {
        // 2: RIGHT ASYMMETRIC SERPENT — rises & coils toward right dummy (f10-f16), then whips
        //    forward to visibly STRIKE the right dummy's chest at T_STRIKE_RIGHT (f18)!
        tStart: 1.06,
        tFull: 1.84,
        tStrike: T_STRIKE_RIGHT,
        tCollapse: 3.04,
        tEnd: 3.68,
        baseX: 0.48,
        baseZ: POOL_CENTER_Z + 0.10,
        baseR: 0.45,
        midR: 0.30,
        throatR: 0.23,
        headBulb: 0.50,
        headW: 1.28,
        headH: 0.94
      }
    ];

    for (let n = 0; n < 3; n++) {
      const sp = specs[n];
      const entry = this._necks[n];

      if (t < sp.tStart || t > sp.tEnd) {
        entry.mesh.visible = false;
        continue;
      }

      entry.mesh.visible = true;
      const riseU = saturate((t - sp.tStart) / (sp.tFull - sp.tStart));
      const grow = Easing.outCubic(riseU);
      const coilU = smoothstep(sp.tStart + 0.42, sp.tStrike - 0.36, t);
      const strikeU = Easing.inOutCubic(saturate((t - sp.tStrike) / 0.50));
      const collapseU = saturate((t - sp.tCollapse) / (sp.tEnd - sp.tCollapse));
      const sway = Math.sin(t * 2.1 + n * 2.3);
      const sway2 = Math.cos(t * 1.65 + n * 1.9);

      const ctrl = entry.rig.ctrl;
      let bx = sp.baseX;
      let bz = sp.baseZ;

      if (n === 0) {
        // ---- CENTRE NECK: tallest, thick fluid S-stem rising into dramatic forward '?' cobra arch ----
        const peakH = lerp(0.52, 4.40, Math.pow(riseU, 0.80)) * hScale;
        const archCurl = smoothstep(0.32, 1.0, riseU) * (0.36 + 0.64 * coilU);
        const sBend = smoothstep(0.25, 1.0, riseU);
        const collapseSag = Easing.inQuad(collapseU) * 1.55 * hScale;

        // The forward '?' arch doubles as the cobra rearing back; then it whips over the pool
        // and STRIKES the back dummy's chest at T_STRIKE_BACK, exactly like the side necks.
        const lungeStart = sp.tStrike - 0.46;
        const lungeU = Easing.inQuad(saturate((t - lungeStart) / 0.46));
        const windupU =
          Math.sin(saturate((t - (lungeStart - 0.26)) / 0.34) * Math.PI) *
          (1.0 - smoothstep(lungeStart + 0.04, lungeStart + 0.22, t));
        const followU = Easing.outQuad(saturate((t - sp.tStrike) / 0.38));

        // Coil pose (rise + forward arch) with a brief extra rear-back just before the lunge.
        const c1x = bx + 0.12 * sBend + sway * 0.06;
        const c1y = peakH * 0.21;
        const c1z = bz - 0.12 * archCurl;
        const c2x = bx + 0.30 * sBend + sway * 0.10;
        const c2y = peakH * 0.47;
        const c2z = bz - 0.30 * archCurl;
        const c3x = bx + 0.22 * sBend + sway * 0.08;
        const c3y = peakH * 0.74 + windupU * 0.10;
        const c3z = bz - 0.14 * archCurl + windupU * 0.14;
        const c4x = bx + 0.05 * sBend + sway * 0.05;
        const c4y = peakH * 0.96 + windupU * 0.16;
        const c4z = bz + 0.32 * archCurl + windupU * 0.30;
        const c5x = bx - 0.08 * sBend + sway * 0.03;
        const c5y = peakH * (0.98 - 0.09 * coilU) + windupU * 0.18;
        const c5z = bz + 0.88 * archCurl + windupU * 0.38;
        const c6x = bx - 0.14 * sBend + sway * 0.02;
        const c6y = peakH * (0.91 - 0.20 * coilU) + windupU * 0.14;
        const c6z = bz + 1.24 * archCurl + windupU * 0.42;

        // Strike frame: out = from neck root toward the back dummy, lat = perpendicular.
        const backD = this._getDummyLocalXZ('back', DEFAULT_BACK_X, DEFAULT_BACK_Z);
        const rootSlide = Easing.outQuad(saturate((t - (lungeStart - 0.12)) / 0.56));
        const sbx = lerp(sp.baseX, backD.x * 0.26, rootSlide);
        const sbz = lerp(sp.baseZ, POOL_CENTER_Z + (backD.z - POOL_CENTER_Z) * 0.26, rootSlide);
        const odx = backD.x - sbx;
        const odz = backD.z - sbz;
        const oLen = Math.hypot(odx, odz) || 1;
        const ox = odx / oLen;
        const oz = odz / oLen;
        const latX = -oz;
        const latZ = ox;
        const ty = 1.72;
        const impactX = backD.x - ox * 0.14;
        const impactZ = backD.z - oz * 0.14;
        const sxAt = (f) => lerp(sbx, impactX, f);
        const szAt = (f) => lerp(sbz, impactZ, f);

        const s1x = sxAt(0.12), s1y = 0.96 * hScale, s1z = szAt(0.12);
        const s2x = sxAt(0.27), s2y = 2.30 * hScale, s2z = szAt(0.27);
        const s3x = sxAt(0.48), s3y = 3.12 * hScale, s3z = szAt(0.48);
        const s4x = sxAt(0.71), s4y = 2.86 * hScale - followU * 0.48, s4z = szAt(0.71);
        const back5 = 0.72 + followU * 0.16;
        const s5x = impactX - ox * back5 + latX * 0.30;
        const s5y = ty + 0.48 - followU * 0.78;
        const s5z = impactZ - oz * back5 + latZ * 0.30;
        const s6x = impactX - ox * followU * 0.22 + latX * followU * 0.08;
        const s6y = ty - followU * 1.12;
        const s6z = impactZ - oz * followU * 0.22 + latZ * followU * 0.08;

        bx = lerp(bx, sbx, rootSlide);
        bz = lerp(bz, sbz, rootSlide);
        ctrl[0].set(bx, -0.08, bz);
        ctrl[1].set(lerp(c1x, s1x, lungeU), lerp(c1y, s1y, lungeU), lerp(c1z, s1z, lungeU));
        ctrl[2].set(lerp(c2x, s2x, lungeU), Math.max(0.32, lerp(c2y, s2y, lungeU) - collapseSag * 0.18), lerp(c2z, s2z, lungeU));
        ctrl[3].set(lerp(c3x, s3x, lungeU), Math.max(0.36, lerp(c3y, s3y, lungeU) - collapseSag * 0.40), lerp(c3z, s3z, lungeU));
        ctrl[4].set(lerp(c4x, s4x, lungeU), Math.max(0.42, lerp(c4y, s4y, lungeU) - collapseSag * 0.68), lerp(c4z, s4z, lungeU));
        ctrl[5].set(lerp(c5x, s5x, lungeU), Math.max(0.30, lerp(c5y, s5y, lungeU) - collapseSag * 0.90), lerp(c5z, s5z, lungeU));
        ctrl[6].set(lerp(c6x, s6x, lungeU), Math.max(0.20, lerp(c6y, s6y, lungeU) - collapseSag), lerp(c6z, s6z, lungeU));
      } else {
        // ---- LEFT (n=1) & RIGHT (n=2) NECKS: coil high toward dummy, then whip-STRIKE its chest! ----
        const isLeft = n === 1;
        const side = isLeft ? -1 : 1;
        const target = isLeft ? leftD : rightD;
        const tx = target.x;
        const tz = target.z;
        const ty = isLeft ? 1.74 : 1.70; // mid-upper dummy chest height (world m)

        const lungeStart = sp.tStrike - 0.42;
        const lungeU = Easing.inQuad(saturate((t - lungeStart) / 0.42));
        const windupU =
          Math.sin(saturate((t - (lungeStart - 0.24)) / 0.32) * Math.PI) *
          (1.0 - smoothstep(lungeStart + 0.04, lungeStart + 0.20, t));
        const followU = Easing.outQuad(saturate((t - sp.tStrike) / 0.38));
        const collapseSag = Easing.inQuad(collapseU) * 1.40 * hScale;

        // Root glides smoothly outward through the chrome pool as the serpent lunges toward the dummy!
        const rootSlide = Easing.outQuad(saturate((t - (lungeStart - 0.12)) / 0.56));
        bx = lerp(sp.baseX, tx * 0.27, rootSlide);
        bz = lerp(sp.baseZ, POOL_CENTER_Z + (tz - POOL_CENTER_Z) * 0.26, rootSlide);

        const peakH = lerp(isLeft ? 0.46 : 0.38, isLeft ? 3.98 : 3.58, Math.pow(riseU, isLeft ? 0.84 : 0.88)) * hScale;
        const reachX = lerp(0.34, isLeft ? 3.10 : 2.95, Easing.outQuad(grow)) + 0.26 * coilU;
        const loopU = smoothstep(0.16, 1.0, coilU);

        // Coil pose: lush rounded '?' swan-neck arch poised toward the side dummy (f10-f15)
        const c1x = bx + side * reachX * 0.05;
        const c1y = peakH * 0.27;
        const c1z = bz + (isLeft ? -0.06 : 0.04) * loopU + sway2 * 0.05;

        const c2x = bx + side * reachX * 0.19;
        const c2y = peakH * 0.60;
        const c2z = bz - 0.16 * loopU + sway * 0.07;

        const c3x = bx + side * reachX * 0.48 - side * windupU * 0.18;
        const c3y = peakH * 0.89 + windupU * 0.12;
        const c3z = bz - 0.08 * loopU - windupU * 0.12;

        const c4x = bx + side * reachX * 0.82 - side * windupU * 0.42;
        const c4y = peakH * 0.99 + windupU * 0.18;
        const c4z = bz + 0.28 * loopU - windupU * 0.22;

        const c5x = bx + side * reachX * (1.01 - 0.07 * loopU) - side * windupU * 0.56;
        const c5y = peakH * (0.87 - 0.11 * loopU) + windupU * 0.20;
        const c5z = bz + 0.84 * loopU - windupU * 0.26;

        const c6x = bx + side * reachX * (1.03 - 0.22 * loopU) - side * windupU * 0.62;
        const c6y = peakH * (0.74 - 0.20 * loopU) + windupU * 0.16;
        const c6z = bz + 1.24 * loopU - windupU * 0.28;

        // Strike pose: head (ctrl[6]) slams directly onto the dummy's chest, then splashes downward off it!
        const impactX = tx - side * 0.14;
        const impactZ = tz - 0.12;
        const s1x = lerp(bx, impactX, 0.12);
        const s1y = 0.96 * hScale;
        const s1z = lerp(bz, impactZ, 0.12);

        const s2x = lerp(bx, impactX, 0.28);
        const s2y = 2.22 * hScale;
        const s2z = lerp(bz, impactZ, 0.26);

        const s3x = lerp(bx, impactX, 0.50);
        const s3y = (isLeft ? 3.04 : 2.86) * hScale;
        const s3z = lerp(bz, impactZ, 0.46);

        const s4x = lerp(bx, impactX, 0.72);
        const s4y = (isLeft ? 2.82 : 2.68) * hScale - followU * 0.48;
        const s4z = lerp(bz, impactZ, 0.70);

        const s5x = impactX - side * (0.72 + followU * 0.16);
        const s5y = ty + 0.48 - followU * 0.78;
        const s5z = impactZ - 0.48 - followU * 0.10;

        const s6x = impactX - side * followU * 0.22;
        const s6y = ty - followU * 1.12;
        const s6z = impactZ - followU * 0.14;

        ctrl[0].set(bx, -0.08, bz);
        ctrl[1].set(lerp(c1x, s1x, lungeU), lerp(c1y, s1y, lungeU), lerp(c1z, s1z, lungeU));
        ctrl[2].set(lerp(c2x, s2x, lungeU), Math.max(0.32, lerp(c2y, s2y, lungeU) - collapseSag * 0.18), lerp(c2z, s2z, lungeU));
        ctrl[3].set(lerp(c3x, s3x, lungeU), Math.max(0.36, lerp(c3y, s3y, lungeU) - collapseSag * 0.38), lerp(c3z, s3z, lungeU));
        ctrl[4].set(lerp(c4x, s4x, lungeU), Math.max(0.42, lerp(c4y, s4y, lungeU) - collapseSag * 0.62), lerp(c4z, s4z, lungeU));
        ctrl[5].set(lerp(c5x, s5x, lungeU), Math.max(0.30, lerp(c5y, s5y, lungeU) - collapseSag * 0.85), lerp(c5z, s5z, lungeU));
        ctrl[6].set(lerp(c6x, s6x, lungeU), Math.max(0.20, lerp(c6y, s6y, lungeU) - collapseSag), lerp(c6z, s6z, lungeU));
      }

      const headReveal = smoothstep(0.30, 0.80, riseU);
      const emergeThickness = lerp(0.94, 1.0, smoothstep(0.0, 0.28, riseU)) * thickScale;

      updateTubeMeshGeometry(entry.rig, {
        baseRadius: sp.baseR * emergeThickness,
        midRadius: sp.midR * emergeThickness,
        throatRadius: sp.throatR * emergeThickness,
        headBulbBoost: sp.headBulb,
        headWidthMul: sp.headW,
        headHeightMul: sp.headH,
        headReveal,
        collapse: collapseU,
        shotTime: t,
        seed: n * 1.83 + 0.4,
        visibleFrac: lerp(0.48, 1.0, grow),
        isWhip: false
      });

      entry.mat.uniforms.uShotTime.value = t;
      entry.mat.uniforms.uBulgeAmp.value = lerp(0.55, 1.25, coilU) * headReveal;
      entry.mat.uniforms.uCollapse.value = collapseU;

      const rootHeight = 0.18 * smoothstep(0.0, 0.24, riseU) * (1.0 - smoothstep(0.56, 1.0, collapseU));
      neckRootsUniform[n].set(bx, bz - POOL_CENTER_Z, sp.baseR * 2.4, rootHeight);
    }
  }

  /**
   * Update 6 layered dense thin-sheet splash crowns + 18 curved liquid splash fingers/tendrils.
   */
  _updateSplashCrownsAndWhips(t) {
    const sScale = this.config.splashScale;
    const leftD = this._getDummyLocalXZ('left', DEFAULT_LEFT_X, DEFAULT_LEFT_Z);
    const rightD = this._getDummyLocalXZ('right', DEFAULT_RIGHT_X, DEFAULT_RIGHT_Z);
    const backD = this._getDummyLocalXZ('back', DEFAULT_BACK_X, DEFAULT_BACK_Z);

    const crownConfigs = [
      {
        // 0: Central collar crown — tall outer thin-sheet surge around rising necks (f11–f20)
        tStart: 1.62,
        tPeak: 2.38,
        tEnd: 3.06,
        x: 0.0,
        z: POOL_CENTER_Z + 0.08,
        baseR0: 0.92,
        baseR1: 1.64,
        flareR: 0.88,
        maxH: 1.48,
        fingers: 13.0,
        irreg: 1.12,
        rotY: 0.22
      },
      {
        // 1: Central collar crown — dense inner turbulent jagged liquid sheet (f12.5–f21)
        tStart: 1.82,
        tPeak: 2.52,
        tEnd: 3.22,
        x: 0.0,
        z: POOL_CENTER_Z + 0.12,
        baseR0: 0.68,
        baseR1: 1.24,
        flareR: 0.74,
        maxH: 1.56,
        fingers: 16.0,
        irreg: 1.24,
        rotY: 1.45
      },
      {
        // 2: Left dummy impact chrome splash crown erupting right at the struck left dummy!
        tStart: T_STRIKE_LEFT - 0.02,
        tPeak: T_STRIKE_LEFT + 0.26,
        tEnd: T_STRIKE_LEFT + 0.76,
        x: leftD.x + 0.08,
        z: leftD.z - 0.06,
        baseR0: 0.56,
        baseR1: 1.32,
        flareR: 0.94,
        maxH: 1.86,
        fingers: 14.0,
        irreg: 1.24,
        rotY: 1.15
      },
      {
        // 3: Right dummy impact chrome splash crown erupting right at the struck right dummy!
        tStart: T_STRIKE_RIGHT - 0.02,
        tPeak: T_STRIKE_RIGHT + 0.26,
        tEnd: T_STRIKE_RIGHT + 0.76,
        x: rightD.x - 0.08,
        z: rightD.z - 0.06,
        baseR0: 0.56,
        baseR1: 1.32,
        flareR: 0.94,
        maxH: 1.84,
        fingers: 14.0,
        irreg: 1.24,
        rotY: -0.78
      },
      {
        // 4: Heavy central collapse crown — tall explosive inner thin-sheet surge (peaking at f23!)
        tStart: 2.82,
        tPeak: 3.38,
        tEnd: 3.86,
        x: 0.0,
        z: POOL_CENTER_Z + 0.18,
        baseR0: 0.66,
        baseR1: 1.56,
        flareR: 1.02,
        maxH: 1.72,
        fingers: 15.0,
        irreg: 1.28,
        rotY: 0.65
      },
      {
        // 5: Heavy central collapse crown — wide outer flaring liquid spray sheet (f19.5–f26)
        tStart: 2.92,
        tPeak: 3.44,
        tEnd: 3.92,
        x: 0.0,
        z: POOL_CENTER_Z + 0.22,
        baseR0: 1.10,
        baseR1: 2.15,
        flareR: 0.96,
        maxH: 1.22,
        fingers: 18.0,
        irreg: 1.32,
        rotY: 2.10
      },
      {
        // 6: Back dummy impact chrome splash crown erupting at the struck back dummy!
        tStart: T_STRIKE_BACK - 0.02,
        tPeak: T_STRIKE_BACK + 0.26,
        tEnd: T_STRIKE_BACK + 0.76,
        x: backD.x,
        z: backD.z + 0.08,
        baseR0: 0.56,
        baseR1: 1.32,
        flareR: 0.94,
        maxH: 1.86,
        fingers: 14.0,
        irreg: 1.24,
        rotY: 0.36
      }
    ];

    for (let i = 0; i < CROWN_COUNT; i++) {
      const c = crownConfigs[i];
      const { mesh, mat } = this._crowns[i];

      if (t < c.tStart || t > c.tEnd) {
        mesh.visible = false;
        continue;
      }

      mesh.visible = true;
      const u = saturate((t - c.tStart) / (c.tEnd - c.tStart));
      const rise = Easing.outCubic(saturate((t - c.tStart) / (c.tPeak - c.tStart)));
      const fall = 1.0 - Easing.inQuad(saturate((t - c.tPeak) / (c.tEnd - c.tPeak)));
      const heightEnv = rise * fall;

      mesh.position.set(c.x, 0.012, c.z);
      mesh.rotation.y = c.rotY + u * 0.14;

      const uniforms = mat.uniforms;
      uniforms.uBaseRadius.value = lerp(c.baseR0, c.baseR1, Easing.outQuad(u)) * sScale;
      uniforms.uFlareRadius.value = c.flareR * sScale;
      uniforms.uHeight.value = Math.max(0.02, c.maxH * heightEnv * sScale);
      uniforms.uProgress.value = u;
      uniforms.uFingerCount.value = c.fingers;
      uniforms.uIrregularity.value = c.irreg;
    }

    // Update 18 sculpted 3D curved liquid splash fingers / whip-tendrils
    this.whipMat.uniforms.uShotTime.value = t;
    this.whipMat.uniforms.uBulgeAmp.value = 0.45;
    this.whipMat.uniforms.uCollapse.value = 0.0;

    for (let i = 0; i < WHIP_COUNT; i++) {
      const w = this._whips[i];
      if (t < w.tStart || t > w.tEnd) {
        w.mesh.visible = false;
        continue;
      }

      w.mesh.visible = true;
      const u = saturate((t - w.tStart) / (w.tEnd - w.tStart));
      const rise = Easing.outCubic(saturate((t - w.tStart) / (w.tPeak - w.tStart)));
      const fall = 1.0 - Easing.inCubic(saturate((t - w.tPeak) / (w.tEnd - w.tPeak)));
      const env = rise * fall;

      const ca = Math.cos(w.ang);
      const sa = Math.sin(w.ang);
      const tx = -sa;
      const tz = ca;

      const r0 = w.baseR * sScale;
      const rSpan = lerp(0.32, w.reachR, Easing.outQuad(u)) * sScale;
      const hPeak = w.peakH * env * sScale;
      const droop = Easing.inQuad(saturate((u - 0.46) / 0.54)) * 0.44 * w.peakH * sScale;

      const ctrl = w.rig.ctrl;
      ctrl[0].set(w.cx + ca * r0, 0.02, w.cz + sa * r0 * 0.85);
      ctrl[1].set(
        w.cx + ca * (r0 + rSpan * 0.32) + tx * w.curl * 0.22,
        Math.max(0.06, hPeak * 0.46),
        w.cz + (sa * (r0 + rSpan * 0.32) + tz * w.curl * 0.22) * 0.85
      );
      ctrl[2].set(
        w.cx + ca * (r0 + rSpan * 0.72) + tx * w.curl * 0.58,
        Math.max(0.08, hPeak * 0.90 - droop * 0.35),
        w.cz + (sa * (r0 + rSpan * 0.72) + tz * w.curl * 0.58) * 0.85
      );
      ctrl[3].set(
        w.cx + ca * (r0 + rSpan * 1.06) + tx * w.curl * 0.96,
        Math.max(0.06, hPeak * 1.02 - droop),
        w.cz + (sa * (r0 + rSpan * 1.06) + tz * w.curl * 0.96) * 0.85
      );

      updateTubeMeshGeometry(w.rig, {
        baseRadius: w.thickness * 1.42 * env * sScale,
        midRadius: w.thickness * 0.34 * env * sScale,
        shotTime: t,
        seed: i * 1.37,
        visibleFrac: 1.0,
        isWhip: true
      });
    }
  }

  _updateDropletsAndBeads(t, fade) {
    const dropScale = this.config.dropletScale;
    let anyVisible = false;

    for (let i = 0; i < FLYING_DROP_COUNT; i++) {
      const d = this._drops[i];
      const age = t - d.t0;
      if (age < 0 || age > d.life) {
        this.flyDropMesh.setMatrixAt(i, _zeroMat);
        continue;
      }

      const lifeU = age / d.life;
      let px = d.sx + d.vx * age;
      let py = d.sy + d.vy * age - 0.5 * d.gravity * age * age;
      let pz = d.sz + d.vz * age;
      let vx = d.vx;
      let vy = d.vy - d.gravity * age;
      let vz = d.vz;

      if (py < 0.05) {
        if (d.bounce && lifeU < 0.85) {
          const tHit = (d.vy + Math.sqrt(Math.max(0, d.vy * d.vy + 2 * d.gravity * Math.max(0, d.sy - 0.05)))) / d.gravity;
          const postAge = Math.max(0, age - tHit);
          const bounceVy = Math.abs(d.vy - d.gravity * tHit) * 0.32;
          py = 0.05 + bounceVy * postAge - 0.5 * d.gravity * postAge * postAge;
          vy = bounceVy - d.gravity * postAge;
          if (py < 0.04) {
            this.flyDropMesh.setMatrixAt(i, _zeroMat);
            continue;
          }
        } else {
          this.flyDropMesh.setMatrixAt(i, _zeroMat);
          continue;
        }
      }

      anyVisible = true;
      const popIn = smoothstep(0.0, 0.06, lifeU);
      const shrinkOut = 1.0 - smoothstep(0.80, 1.0, lifeU);
      const r = d.radius * popIn * shrinkOut * dropScale * fade;

      _vel.set(vx, vy, vz);
      const speed = _vel.length();
      if (speed > 0.05) {
        _dir.copy(_vel).divideScalar(speed);
        _quat.setFromUnitVectors(_up, _dir);
      } else {
        _quat.identity();
      }

      const stretchY = 1.0 + clamp(speed * 0.10, 0.0, d.stretch - 1.0);
      const squashXZ = 1.0 / Math.sqrt(stretchY);

      _pos.set(px, py, pz);
      _scale.set(r * squashXZ, r * stretchY, r * squashXZ);
      _mat4.compose(_pos, _quat, _scale);
      this.flyDropMesh.setMatrixAt(i, _mat4);
    }

    for (let j = 0; j < SATELLITE_COUNT; j++) {
      const idx = FLYING_DROP_COUNT + j;
      const s = this._satellites[j];
      const age = t - s.tAppear;

      if (age < 0 || fade <= 0.005) {
        this.flyDropMesh.setMatrixAt(idx, _zeroMat);
        continue;
      }

      if (s.isPuddle && t > 3.15) {
        this.flyDropMesh.setMatrixAt(idx, _zeroMat);
        continue;
      }

      anyVisible = true;
      const appear = Easing.outBack(saturate(age / 0.24));
      const mergeFade = s.isPuddle ? 1.0 - smoothstep(2.85, 3.15, t) : 1.0;
      const drainScale = smoothstep(0.0, 0.45, fade);
      const m = Math.max(0.001, appear * mergeFade * drainScale);

      const travel = (1.0 - Math.exp(-age * 1.45)) / 1.45;
      const px = s.x + s.vx * travel;
      const pz = s.z + s.vz * travel;
      const py = s.ry * m * 0.50 + (s.isPuddle ? 0.0 : 0.012) - (1.0 - fade) * 0.05;

      _pos.set(px, py, pz);
      _quat.setFromAxisAngle(_up, s.rotY);
      _scale.set(s.rx * m * dropScale, s.ry * m * dropScale, s.rz * m * dropScale);
      _mat4.compose(_pos, _quat, _scale);
      this.flyDropMesh.setMatrixAt(idx, _mat4);
    }

    this.flyDropMesh.visible = anyVisible;
    if (anyVisible) {
      this.flyDropMesh.instanceMatrix.needsUpdate = true;
    }
  }

  _sync(t, dt) {
    const cfg = this.config;
    const expScale = settings.global.explosionIntensity;

    const fade = 1.0 - smoothstep(T_FADE_START, this.duration, t);
    this._syncChromeUniforms(fade);

    if (t >= T_DROP_IMPACT && !this._impactShook) {
      this._impactShook = true;
      this.ctx.shake.add(0.038 * expScale, 3.5, 22);
    }
    if (t >= T_STRIKE_HIT && !this._strikeShook) {
      this._strikeShook = true;
      this.ctx.shake.add(0.075 * expScale, 4.2, 24);
    }
    if (t >= T_COLLAPSE_START + 0.30 && !this._collapseShook) {
      this._collapseShook = true;
      this.ctx.shake.add(0.068 * expScale, 4.0, 22);
    }

    /* ====================================================================== */
    /* 1. Falling Liquid-Chrome Teardrop (f00–f04, t = 0.00 .. 0.66 s)        */
    /* ====================================================================== */
    if (t < T_DROP_IMPACT) {
      this.dropletMesh.visible = true;
      const u = saturate(t / T_DROP_IMPACT);
      const dropY = lerp(4.42, 0.02, Math.pow(u, 0.78));
      const stretchY = lerp(0.90, 1.18, u);
      const squashXZ = lerp(0.92, 0.82, u);

      this.dropletMesh.position.set(0, dropY, POOL_CENTER_Z + 0.22);
      this.dropletMesh.scale.set(0.80 * squashXZ, 0.82 * stretchY, 0.80 * squashXZ);
      this.dropletMesh.rotation.y = t * 0.7;
      this.dropletMat.uniforms.uShotTime.value = t;

      const glintEnv = smoothstep(0.55, 0.98, u);
      this.dropGlintMesh.visible = glintEnv > 0.01;
      const glintSize = lerp(1.0, 0.54, u);
      this.dropGlintMesh.position.set(0, 0.012, POOL_CENTER_Z + 0.22);
      this.dropGlintMesh.scale.set(glintSize, glintSize, 1);
      this.dropGlintMat.uniforms.uIntensity.value = glintEnv * 0.12;
    } else {
      this.dropletMesh.visible = false;
      this.dropGlintMesh.visible = false;
    }

    /* ====================================================================== */
    /* 2. Spreading Lobed 3D Dark-Mirror Chrome Pool (f05–f29 + drain fade)   */
    /* ====================================================================== */
    if (t >= T_DROP_IMPACT && fade > 0.002) {
      this.poolMesh.visible = true;
      this.poolShadowMesh.visible = true;

      const pAge = t - T_DROP_IMPACT;
      const maxR = cfg.poolRadius;

      const stage1 = Easing.outCubic(saturate(pAge / 0.55));
      const stage2 = smoothstep(0.85, 2.55, t);
      const stage3 = Easing.outCubic(saturate((t - 2.35) / 1.12));
      const drainShrink = lerp(1.0, 0.68, smoothstep(T_FADE_START, this.duration, t));

      const baseRadius = (lerp(0.32, 1.48, stage1) + 0.86 * stage2 + (maxR - 2.34) * 0.84 * stage3) * drainShrink;

      const leftOut = Easing.outCubic(saturate((t - 0.76) / 0.58));
      const leftMerge = 1.0 - smoothstep(2.45, 3.65, t) * 0.58;
      const leftTongue = 2.48 * leftOut * leftMerge * drainShrink;

      const rightSurge = 0.78 * Easing.outQuad(saturate((t - 2.40) / 0.95)) * drainShrink;
      const backSurge = backSurgeAt(t) * drainShrink;
      const lobeAmp = lerp(0.60, 1.16, smoothstep(0.75, 2.95, t));

      const reboundU = saturate(pAge / 0.36);
      const reboundHeight = Math.sin(reboundU * Math.PI) * 0.28 * (1.0 - smoothstep(0.20, 0.42, pAge));

      // Keep energetic central basin ripples alive through f27 (t = 4.05s) before calming!
      const churnUp = smoothstep(2.40, 3.05, t);
      const churnDown = 1.0 - smoothstep(3.82, 4.62, t);
      const churnAmount = churnUp * churnDown;

      const ripples = this.poolMat.uniforms.uRipples.value;
      const setRipple = (slot, cx, cz, t0, speed, maxAmp, decay) => {
        const dtR = t - t0;
        if (dtR < 0 || dtR > 2.6) {
          ripples[slot].set(0, 0, 0, 0);
        } else {
          const amp = maxAmp * Math.exp(-dtR * decay) * smoothstep(0.0, 0.08, dtR);
          ripples[slot].set(cx, cz, dtR * speed, amp);
        }
      };

      const leftD = this._getDummyLocalXZ('left', DEFAULT_LEFT_X, DEFAULT_LEFT_Z);
      const rightD = this._getDummyLocalXZ('right', DEFAULT_RIGHT_X, DEFAULT_RIGHT_Z);
      if (t < 2.2) {
        setRipple(0, 0.0, 0.0, T_DROP_IMPACT, 2.2, 0.045, 1.55);
      } else {
        setRipple(0, 0.0, -0.18, T_COLLAPSE_START, 3.80, 0.068, 0.84);
      }
      setRipple(1, leftD.x * 0.76, leftD.z * 0.76 - POOL_CENTER_Z, T_STRIKE_LEFT, 2.40, 0.060, 1.08);
      setRipple(2, rightD.x * 0.76, rightD.z * 0.76 - POOL_CENTER_Z, T_STRIKE_RIGHT, 2.40, 0.060, 1.08);
      const backRD = this._getDummyLocalXZ('back', DEFAULT_BACK_X, DEFAULT_BACK_Z);
      setRipple(3, backRD.x * 0.76, backRD.z * 0.76 - POOL_CENTER_Z, T_STRIKE_BACK, 2.40, 0.060, 1.08);

      const sinkY = -0.095 * smoothstep(T_FADE_START, this.duration, t);

      const pu = this.poolMat.uniforms;
      pu.uBaseRadius.value = baseRadius;
      pu.uLeftTongue.value = leftTongue;
      pu.uRightSpread.value = rightSurge;
      pu.uBackSpread.value = backSurge;
      pu.uLobeAmp.value = lobeAmp;
      pu.uPoolTime.value = pAge;
      pu.uThickness.value = cfg.poolThickness * lerp(0.84, 1.0, stage1);
      pu.uReboundHeight.value = reboundHeight;
      pu.uReboundWidth.value = 0.44;
      pu.uRippleStrength.value = cfg.rippleStrength;
      pu.uChurnAmount.value = churnAmount;
      pu.uSinkY.value = sinkY;

      const su = this.poolShadowMat.uniforms;
      su.uBaseRadius.value = baseRadius;
      su.uLeftTongue.value = leftTongue;
      su.uRightSpread.value = rightSurge;
      su.uBackSpread.value = backSurge;
      su.uLobeAmp.value = lobeAmp;
      su.uPoolTime.value = pAge;
      su.uOpacity.value = fade * settings.global.opacity;
    } else {
      this.poolMesh.visible = false;
      this.poolShadowMesh.visible = false;
    }

    /* ====================================================================== */
    /* 3. Three Thick Organic Liquid-Chrome Serpent Necks (f06–f23)           */
    /* ====================================================================== */
    this._updateNecks(t);

    /* ====================================================================== */
    /* 4. Dense Thin-Sheet Splash Crowns + 18 Curved Liquid Whip-Tendrils     */
    /* ====================================================================== */
    this._updateSplashCrownsAndWhips(t);

    /* ====================================================================== */
    /* 5. Flying Chrome Droplets (520), Collapse Blobs & Settling Pool Beads  */
    /* ====================================================================== */
    this._updateDropletsAndBeads(t, fade);

    /* ====================================================================== */
    /* 5b. Training Dummy Chrome Coat (Struck L/R + Lower-Base Creep on Back) */
    /* ====================================================================== */
    const backReachT = this._backPoolReachTime ?? 2.68;
    const coatDrain = 1.0 - smoothstep(T_DRAIN_START, this.duration - 0.12, t);
    const backCreepIn = Easing.outQuad(saturate((t - backReachT) / 0.85));
    const backCreepEnv = backCreepIn * coatDrain;

    // Sculpted liquid-chrome meniscus sleeve creeping up ONLY the back dummy's pedestal base & lower pole!
    if (backCreepEnv > 0.01 && fade > 0.004) {
      const backD = this._getDummyLocalXZ('back', DEFAULT_BACK_X, DEFAULT_BACK_Z);
      this.backCreepMesh.visible = true;
      this.backCreepMesh.position.set(backD.x, 0.006, backD.z);
      const xzS = lerp(0.86, 1.02, backCreepIn) * lerp(0.76, 1.0, coatDrain);
      const yS = Math.max(0.05, backCreepEnv * 0.96);
      this.backCreepMesh.scale.set(xzS, yS, xzS);
      this.backCreepMat.uniforms.uShotTime.value = t;
      this.backCreepMat.uniforms.uBulgeAmp.value = 0.25;
      this.backCreepMat.uniforms.uCollapse.value = 0.0;
    } else {
      this.backCreepMesh.visible = false;
    }

    const dummies = this.ctx.dummies;
    if (dummies?.setStatus && dummies?.setRim) {
      const leftCoat = smoothstep(T_STRIKE_LEFT - 0.02, T_STRIKE_LEFT + 0.18, t) * coatDrain * 0.92;
      const rightCoat = smoothstep(T_STRIKE_RIGHT - 0.02, T_STRIKE_RIGHT + 0.18, t) * coatDrain * 0.92;
      const backCoat = smoothstep(T_STRIKE_BACK - 0.02, T_STRIKE_BACK + 0.18, t) * coatDrain * 0.92;

      dummies.setStatus('left', 'coat', leftCoat, {
        color: _coatSideCol,
        metalness: 1.0,
        roughness: 0.08,
        drip: 0.96,
        dripSpeed: 0.58
      });
      dummies.setStatus('right', 'coat', rightCoat, {
        color: _coatSideCol,
        metalness: 1.0,
        roughness: 0.08,
        drip: 0.96,
        dripSpeed: 0.58
      });
      dummies.setStatus('back', 'coat', backCoat, {
        color: _coatBackCol,
        metalness: 1.0,
        roughness: 0.08,
        drip: 0.96,
        dripSpeed: 0.58
      });

      // Cool steel-silver Fresnel rim on chrome-coated dummies (restrained so mirror chrome never blows out!)
      const rimSpecs = [
        ['left', leftCoat],
        ['right', rightCoat],
        ['back', backCoat]
      ];
      for (let i = 0; i < rimSpecs.length; i++) {
        const [dName, amt] = rimSpecs[i];
        _dummyRimCol.copy(_defaultRimCol).lerp(_steelRimCol, clamp(amt, 0, 1));
        dummies.setRim(dName, _dummyRimCol, lerp(2.15, 1.38, clamp(amt, 0, 1)));
      }
    }

    /* ====================================================================== */
    /* 6. Restrained Cool Steel-Blue Specular Accent Light (NO bloom wash!)   */
    /* ====================================================================== */
    if (this.light) {
      const presence = smoothstep(0.15, 0.65, t) * fade;
      const hydraLift = smoothstep(0.85, 1.65, t) * (1.0 - smoothstep(3.15, 3.85, t));
      const lightY = lerp(1.4, 3.1, hydraLift);
      const intensity = (0.55 + 1.05 * hydraLift) * presence * cfg.lightIntensity;
      _lightPos.set(this.centre.x, lightY, this.centre.z + POOL_CENTER_Z + 0.35);
      this.ctx.lights.set(this.light, _lightPos, _lightColor, intensity, 10.5, dt);
    }
  }

  dispose() {
    this.dropletGeo.dispose();
    this.dropletMat.dispose();
    this.dropGlintGeo.dispose();
    this.dropGlintMat.dispose();
    this.poolGeo.dispose();
    this.poolMat.dispose();
    this.poolShadowGeo.dispose();
    this.poolShadowMat.dispose();
    this.backCreepGeo.dispose();
    this.backCreepMat.dispose();
    for (let i = 0; i < this._necks.length; i++) {
      this._necks[i].rig.geo.dispose();
      this._necks[i].mat.dispose();
    }
    this.crownGeo.dispose();
    for (let i = 0; i < this._crowns.length; i++) {
      this._crowns[i].mat.dispose();
    }
    for (let i = 0; i < this._whips.length; i++) {
      this._whips[i].rig.geo.dispose();
    }
    this.whipMat.dispose();
    this.ballGeo.dispose();
    this.flyDropMat.dispose();
    super.dispose();
  }
}
