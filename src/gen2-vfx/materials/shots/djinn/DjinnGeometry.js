import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  PlaneGeometry,
  Sphere,
  Vector3
} from 'three';
import { createAsteroidGeometry } from '../../../assets/ProceduralGeometry.js';
import { createRng } from '../../../utils/rng.js';

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smooth(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0 || 1e-6));
  return t * t * (3 - 2 * t);
}

function gauss(x, center, width) {
  const d = (x - center) / Math.max(width, 1e-4);
  return Math.exp(-d * d);
}

function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function buildSculptedLoft(segV, segU, sampleFn) {
  const cols = segU + 1;
  const rows = segV + 1;
  const vCount = rows * cols;
  const positions = new Float32Array(vCount * 3);
  const restPos = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const meta = new Float32Array(vCount * 4);

  const p = new Vector3();
  const m = [0, 0, 0, 0];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const idx = iv * cols + iu;
      m[0] = 0;
      m[1] = 0;
      m[2] = 0;
      m[3] = v;
      sampleFn(u, v, p, m);
      positions[idx * 3 + 0] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;
      restPos[idx * 3 + 0] = p.x;
      restPos[idx * 3 + 1] = p.y;
      restPos[idx * 3 + 2] = p.z;
      uvs[idx * 2 + 0] = u;
      uvs[idx * 2 + 1] = v;
      meta[idx * 4 + 0] = m[0];
      meta[idx * 4 + 1] = m[1];
      meta[idx * 4 + 2] = m[2];
      meta[idx * 4 + 3] = m[3];
    }
  }

  const indices = [];
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('aRestPos', new BufferAttribute(restPos, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setAttribute('aBodyMeta', new BufferAttribute(meta, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.boundingSphere = new Sphere(new Vector3(0, 1.0, 0), 4.0);
  return geo;
}

/**
 * 1. Sculpted Muscular Djinn Torso + Swirling Lower Funnel Tail + Sloping Hulk Traps.
 *
 * Local coordinate system anchored at `waistPivot` (world y ~ 1.05 m in standing pose):
 *   y = -1.05 .. +0.38 : swirling sand funnel lower tail
 *   y = +0.38 .. +1.28 : sculpted 6-pack abs, obliques, serratus, narrow V-taper waist
 *   y = +1.28 .. +1.88 : broad muscular chest, bulging pecs with sharp sternal & under-pec clefts
 *   y = +1.88 .. +2.38 : steep sloping muscular trapezius dome seamlessly cradling the head!
 */
export function buildDjinnTorsoGeometry() {
  const yMin = -1.05;
  const yMax = 2.38;

  return buildSculptedLoft(60, 60, (u, v, out, meta) => {
    const theta = u * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const front = Math.max(0, cosT);
    const back = Math.max(0, -cosT);
    const side = Math.abs(sinT);

    const y = yMin + v * (yMax - yMin);

    let rx, rz, zOffset = 0;

    if (y < 0.36) {
      // Lower body: tapering dark sand funnel tail
      const fv = clamp01((y - yMin) / (0.36 - yMin));
      const baseFlare = Math.pow(1.0 - fv, 1.9) * 0.36;
      rx = 0.48 + baseFlare - 0.03 * Math.sin(fv * Math.PI);
      rz = 0.42 + baseFlare * 0.88;
      zOffset = -0.04 * Math.sin(fv * Math.PI);
    } else if (y < 1.82) {
      // Heroic V-taper waist -> sculpted ribcage -> broad chest
      const tv = clamp01((y - 0.36) / (1.82 - 0.36));
      const vTaper = smooth(0.0, 0.90, tv);
      const latFlare = Math.sin(clamp01((tv - 0.15) / 0.85) * Math.PI * 0.88);
      rx = 0.48 + 0.48 * vTaper + 0.09 * latFlare;
      rz = 0.40 + 0.24 * smooth(0.08, 0.82, tv);
      zOffset = 0.07 * smooth(0.20, 0.85, tv) - 0.04 * gauss(tv, 0.22, 0.22);
    } else {
      // Steep muscular Trapezius dome sloping continuously up into neck/skull base (NO flat shelf!)
      const nv = clamp01((y - 1.82) / (yMax - 1.82));
      const slope = Math.cos(nv * Math.PI * 0.48); // smooth rounded athletic shoulder-to-trap curve
      rx = 0.27 + 0.72 * Math.pow(Math.max(0, slope), 1.45);
      rz = 0.27 + 0.36 * Math.pow(Math.max(0, slope), 1.30);
      // Slight hunched upper-back bulk behind the neck
      zOffset = 0.07 * (1.0 - nv * 0.55) - 0.06 * Math.sin(nv * Math.PI) * back;
    }

    let radialAdd = 0;
    let crevice = 0;
    let crackMask = 0;

    // 1. Swirling sand funnel ridges on lower body
    const funnelZone = 1.0 - smooth(0.08, 0.55, y);
    if (funnelZone > 0.001) {
      const helix = Math.sin(theta * 3.0 + y * 5.0) * 0.045 + Math.cos(theta * 5.0 + y * 8.0) * 0.02;
      radialAdd += helix * funnelZone;
      crevice += (0.5 - 0.5 * Math.sin(theta * 3.0 + y * 5.0)) * 0.35 * funnelZone;
    }

    // 2. Massive Sculpted Pectoralis Major pads
    const pecL = gauss(angDiff(theta, -0.46), 0, 0.36) * gauss(y, 1.56, 0.23);
    const pecR = gauss(angDiff(theta, 0.46), 0, 0.36) * gauss(y, 1.56, 0.23);
    const pecs = (pecL + pecR) * smooth(0.08, 0.55, front);
    radialAdd += pecs * 0.165;

    // Deep sternum cleft between pecs
    const sternum = gauss(angDiff(theta, 0.0), 0, 0.10) * gauss(y, 1.54, 0.28) * front;
    radialAdd -= sternum * 0.065;
    crevice += sternum * 1.0;

    // Thin razor-crisp under-pec arch groove (iconic glowing gold chest cracks in f10-f14!)
    const archY = 1.33 - 0.12 * Math.abs(sinT) + 0.06 * Math.cos(theta * 2.0);
    const underPecGroove = gauss(y, archY, 0.028) * smooth(0.32, 0.88, front) * (1.0 - smooth(0.75, 1.15, Math.abs(angDiff(theta, 0.0))));
    radialAdd -= underPecGroove * 0.048;
    crevice += underPecGroove * 1.0;
    crackMask = Math.max(crackMask, underPecGroove * 1.05);

    // Subtle crisp branching crack down sternum & upper rib arch
    const solarCrack = gauss(angDiff(theta, 0.0), 0, 0.045) * gauss(y, 1.32, 0.10) * front;
    const ribCrackL = gauss(angDiff(theta, -0.45), 0, 0.09) * gauss(y, 1.18, 0.026) * front;
    const ribCrackR = gauss(angDiff(theta, 0.45), 0, 0.09) * gauss(y, 1.18, 0.026) * front;
    crackMask = Math.max(crackMask, solarCrack * 0.90, ribCrackL * 0.72, ribCrackR * 0.72);

    // 3. Deep Sculpted 6-Pack Rectus Abdominis (clearly readable in f13 & f16-f19!)
    const abHeights = [0.72, 0.96, 1.19];
    let abSum = 0;
    for (let k = 0; k < abHeights.length; k++) {
      const ay = abHeights[k];
      const aL = gauss(angDiff(theta, -0.24), 0, 0.18) * gauss(y, ay, 0.088);
      const aR = gauss(angDiff(theta, 0.24), 0, 0.18) * gauss(y, ay, 0.088);
      abSum += (aL + aR) * (0.85 + 0.15 * k / 2);
    }
    abSum *= smooth(0.22, 0.78, front);
    radialAdd += abSum * 0.092;

    const lineaAlba = gauss(angDiff(theta, 0.0), 0, 0.068) * smooth(0.48, 0.68, y) * (1.0 - smooth(1.24, 1.42, y)) * front;
    const hGroove1 = gauss(y, 0.84, 0.032) * smooth(0.40, 0.85, front);
    const hGroove2 = gauss(y, 1.07, 0.032) * smooth(0.40, 0.85, front);
    const abCrevice = clamp01(lineaAlba * 0.92 + (hGroove1 + hGroove2) * 0.82);
    radialAdd -= abCrevice * 0.032;
    crevice += abCrevice * 0.92;

    // 4. Obliques & Serratus Anterior ribs
    const flankMask = gauss(side, 0.88, 0.24) * smooth(0.52, 0.86, y) * (1.0 - smooth(1.38, 1.68, y));
    const serratus = (0.5 + 0.5 * Math.sin(y * 23.0 + side * 2.5)) * flankMask;
    radialAdd += serratus * 0.048;
    crevice += (1.0 - serratus) * flankMask * 0.42;

    // 5. Broad Lats & Back Traps
    const latWing = gauss(side, 0.92, 0.28) * gauss(y, 1.48, 0.36) * (0.45 + 0.55 * back);
    radialAdd += latWing * 0.11;
    const trapsBulk = gauss(side, 0.58, 0.40) * gauss(y, 1.98, 0.22);
    radialAdd += trapsBulk * 0.095;

    const finalRx = Math.max(0.02, rx + radialAdd * (0.76 + 0.24 * side));
    const finalRz = Math.max(0.02, rz + radialAdd * (0.76 + 0.24 * (front + back)));

    out.set(sinT * finalRx, y, zOffset + cosT * finalRz);

    meta[0] = y < 0.36 ? 0.0 : 1.0;
    meta[1] = clamp01(crevice);
    meta[2] = clamp01(crackMask);
    meta[3] = v;
  });
}

/**
 * 2. Sculpted Featureless Djinn Head (~0.78 m tall, bold cranium, strong jaw & thick neck base).
 * Extends down to y = -0.14 so it seats deeply inside the sloping trapezius with ZERO seam!
 */
export function buildDjinnHeadGeometry() {
  return buildSculptedLoft(30, 34, (u, v, out, meta) => {
    const theta = u * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const front = Math.max(0, cosT);

    // Map v in [0,1] -> neck plug (-0.14) up to crown (+0.68)
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    const jawTaper = 0.86 + 0.18 * smooth(0.22, 0.68, v);
    const craniumW = 0.275 * jawTaper;
    const craniumD = 0.315 * (0.88 + 0.14 * smooth(0.24, 0.65, v));

    let x = sinT * sinP * craniumW;
    let y = 0.27 - cosP * 0.41;
    let z = cosT * sinP * craniumD;

    // Slight forward jaw/chin wedge
    const chin = gauss(v, 0.22, 0.12) * smooth(0.45, 1.0, front);
    z += chin * 0.042;
    y -= chin * 0.018;

    // Strong brow ridge overhanging glowing eyes
    const brow = gauss(v, 0.60, 0.065) * smooth(0.42, 0.95, front);
    z += brow * 0.028;

    // Dark recessed orbital sockets
    const eyeL = gauss(angDiff(theta, -0.35), 0, 0.22) * gauss(v, 0.50, 0.075);
    const eyeR = gauss(angDiff(theta, 0.35), 0, 0.22) * gauss(v, 0.50, 0.075);
    const sockets = clamp01(eyeL + eyeR);
    z -= sockets * 0.036;

    // Temple pinch for sculptural cranium silhouette
    const temple = gauss(Math.abs(sinT), 0.92, 0.16) * gauss(v, 0.52, 0.16);
    x *= 1.0 - temple * 0.06;

    out.set(x, y, z);

    meta[0] = 2.0;
    meta[1] = clamp01(sockets * 0.95 + brow * 0.22);
    meta[2] = 0.0;
    meta[3] = 0.84 + v * 0.16;
  });
}

/**
 * 2b. Glowing Gold Eye Slits (sized boldly for a strong glare).
 */
export function buildDjinnEyesGeometry() {
  const positions = [];
  const uvs = [];
  const indices = [];

  const segU = 14;
  const segV = 8;
  let vOffset = 0;

  for (const side of [-1, 1]) {
    const cx = side * 0.108;
    const cy = 0.275;
    const cz = 0.282;
    const halfW = 0.078;
    const halfH = 0.036;
    const tilt = side * 0.22;

    const cosR = Math.cos(tilt);
    const sinR = Math.sin(tilt);

    for (let iv = 0; iv <= segV; iv++) {
      const tv = (iv / segV) * 2 - 1;
      for (let iu = 0; iu <= segU; iu++) {
        const tu = (iu / segU) * 2 - 1;
        const env = Math.max(0.05, 1.0 - tu * tu);
        const lx = tu * halfW;
        const ly = tv * halfH * env;
        const lz = (1.0 - 0.55 * (tu * tu + tv * tv)) * 0.028;

        const rx = lx * cosR - ly * sinR;
        const ry = lx * sinR + ly * cosR;
        const curveZ = -Math.abs(tu) * 0.022 - (side * tu > 0 ? 0.018 * Math.abs(tu) : 0);

        positions.push(cx + rx, cy + ry, cz + lz + curveZ);
        uvs.push(iu / segU, iv / segV);
      }
    }

    const cols = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = vOffset + iv * cols + iu;
        const b = a + 1;
        const c = vOffset + (iv + 1) * cols + iu;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    vOffset += (segV + 1) * (segU + 1);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 3. Sculpted Upper Arm (massive integrated Deltoid + bulging Biceps/Triceps + Elbow cap).
 */
export function buildDjinnUpperArmGeometry(length = 1.06, side = 1) {
  const yTop = 0.34;
  const yBot = -(length + 0.16);

  return buildSculptedLoft(32, 28, (u, v, out, meta) => {
    const theta = u * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    const y = yBot + v * (yTop - yBot);
    const tBone = clamp01(-y / length);

    let cap = 1.0;
    if (y > 0) {
      const capU = clamp01(y / yTop);
      cap = Math.sqrt(Math.max(0.0004, 1.0 - capU * capU));
    } else if (y < -length) {
      const capU = clamp01((-y - length) / 0.16);
      cap = Math.sqrt(Math.max(0.0004, 1.0 - capU * capU));
    }

    let rx = (0.34 - 0.11 * tBone) * cap;
    let rz = (0.33 - 0.095 * tBone) * cap;

    const outer = Math.max(0, sinT * side);
    const delt = gauss(tBone, 0.14, 0.24) * (0.50 + 0.50 * outer) * cap;
    rx += delt * 0.115;
    rz += delt * 0.085;

    const biceps = gauss(tBone, 0.56, 0.24) * Math.max(0, cosT) * cap;
    const triceps = gauss(tBone, 0.52, 0.26) * Math.max(0, -cosT) * (0.55 + 0.45 * outer) * cap;
    rz += biceps * 0.105 + triceps * 0.095;
    rx += biceps * 0.035 + triceps * 0.045;

    const armGroove = gauss(Math.abs(cosT), 0.12, 0.15) * gauss(tBone, 0.56, 0.24) * cap;
    rx -= armGroove * 0.028;

    out.set(sinT * rx, y, cosT * rz);

    meta[0] = 3.0;
    meta[1] = clamp01(armGroove * 0.90 + (1.0 - cap) * 0.12);
    meta[2] = clamp01(armGroove * 0.18);
    meta[3] = 0.78 - tBone * 0.18;
  });
}

/**
 * 4. Sculpted Muscular Forearm + Giant Clenched Fist.
 */
export function buildDjinnForearmFistGeometry(length = 1.08, side = 1) {
  const yTop = 0.18;
  const wristY = -(length - 0.26);
  const fistBot = -(length + 0.26);

  return buildSculptedLoft(38, 30, (u, v, out, meta) => {
    const theta = u * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    const y = fistBot + v * (yTop - fistBot);
    let rx, rz, xOff = 0, zOff = 0;
    let crevice = 0;
    let crack = 0;

    if (y >= wristY) {
      const tFore = clamp01(-y / Math.abs(wristY));
      let cap = 1.0;
      if (y > 0) {
        const capU = clamp01(y / yTop);
        cap = Math.sqrt(Math.max(0.0004, 1.0 - capU * capU));
      }
      const belly = Math.sin(clamp01(tFore * 1.15) * Math.PI) * 0.095;
      rx = (0.225 - 0.045 * tFore + belly * 0.88) * cap;
      rz = (0.220 - 0.040 * tFore + belly * 0.98) * cap;

      const ridge = Math.sin(theta * 4.0 + tFore * 2.2) * 0.016 * Math.sin(tFore * Math.PI);
      rx += ridge;
      rz += ridge;
      crevice = clamp01(0.5 - 0.5 * Math.sin(theta * 4.0 + tFore * 2.2)) * 0.45 * Math.sin(tFore * Math.PI);
      crack = crevice * 0.16 * smooth(0.35, 0.95, tFore);
    } else {
      const tFist = clamp01((wristY - y) / (wristY - fistBot));
      const env = Math.sin(Math.pow(clamp01(tFist), 0.72) * Math.PI);
      const fistCap = tFist > 0.84 ? Math.sqrt(Math.max(0.0004, 1.0 - Math.pow((tFist - 0.84) / 0.16, 2))) : 1.0;

      const sq = Math.pow(Math.pow(Math.abs(sinT), 3.0) + Math.pow(Math.abs(cosT), 3.0), -1.0 / 3.0);
      const squircle = 0.72 + 0.28 * Math.min(sq, 1.25);

      const swell = 0.185 + 0.135 * Math.sin(clamp01(tFist * 1.15) * Math.PI);
      rx = swell * 1.08 * squircle * fistCap;
      rz = swell * 1.04 * squircle * fistCap;

      const knuckleFace = Math.max(0, cosT * 0.65 + sinT * side * 0.65);
      const knuckles = (0.5 + 0.5 * Math.cos(theta * 8.0)) * gauss(tFist, 0.52, 0.24) * knuckleFace;
      rx += knuckles * 0.032 * env;
      rz += knuckles * 0.032 * env;

      const inner = Math.max(0, -sinT * side);
      const thumb = gauss(tFist, 0.46, 0.22) * inner * (0.5 + 0.5 * Math.max(0, cosT));
      rx += thumb * 0.062 * fistCap;
      zOff += thumb * 0.035 * fistCap;
      xOff -= side * 0.018 * env;

      crevice = clamp01((1.0 - knuckles) * 0.50 * knuckleFace + gauss(tFist, 0.14, 0.10) * 0.35);
      crack = 0.0;
    }

    out.set(xOff + sinT * rx, y, zOff + cosT * rz);

    const hNorm = clamp01(0.55 - clamp01(-y / (length + 0.26)) * 0.42);
    meta[0] = 3.0;
    meta[1] = crevice;
    meta[2] = crack;
    meta[3] = hNorm;
  });
}

/**
 * 5. Inverted Flared Sand Vortex Funnel Shell with turbulent ruffled top & S-curve whip.
 */
export function buildVortexFunnelGeometry({
  rBot = 0.42,
  rMid = 0.58,
  rTop = 1.65,
  radialSegs = 56,
  heightSegs = 40,
  flarePow = 2.35,
  swayAmp = 0.12
} = {}) {
  const cols = radialSegs + 1;
  const rows = heightSegs + 1;
  const vCount = rows * cols;
  const positions = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const indices = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    const bell = Math.pow(v, flarePow);
    const baseSkirt = Math.pow(1.0 - v, 4.2) * 0.32;
    // Slight inward curl at very top rim so it reads like a swirling cloud cap, NOT a flat cut cone!
    const topRoll = smooth(0.84, 1.0, v) * 0.24;
    const rBase = rBot * (1.0 - v) + rMid * Math.sin(v * Math.PI) * 0.34 + rTop * bell + baseSkirt - topRoll * rTop * 0.35;

    const cx = Math.sin(v * Math.PI * 1.45) * swayAmp;
    const cz = Math.cos(v * Math.PI * 1.15) * swayAmp * 0.7;

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const a = u * Math.PI * 2;
      // Ruffled swirling lobe variation along the funnel body & flared top
      const ruffle = 1.0 + (0.08 + 0.14 * bell) * Math.sin(a * 3.0 + v * 6.5) + 0.06 * Math.cos(a * 5.0 - v * 9.0);
      const r = Math.max(0.05, rBase * ruffle);
      const yRuffle = v + 0.045 * bell * Math.sin(a * 2.0 + v * 4.0);
      const idx = iy * cols + ix;
      positions[idx * 3 + 0] = cx + Math.cos(a) * r;
      positions[idx * 3 + 1] = yRuffle;
      positions[idx * 3 + 2] = cz + Math.sin(a) * r;
      uvs[idx * 2 + 0] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.boundingSphere = new Sphere(new Vector3(0, 0.5, 0), 3.5);
  return geo;
}

/**
 * 6. 3D Helical Gold Swirl Ribbon Geometry (broader glowing golden vortex bands matching f03-f10).
 */
export function buildGoldSpiralRibbonGeometry({
  turns = 1.65,
  yStart = 0.14,
  yEnd = 1.68,
  rStart = 1.32,
  rMid = 0.82,
  rEnd = 1.45,
  width = 0.19,
  phase = 0.0,
  segments = 96
} = {}) {
  const vCount = (segments + 1) * 2;
  const positions = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const indices = new Uint16Array(segments * 6);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ang = phase + t * turns * Math.PI * 2;
    const r =
      (1 - t) * (1 - t) * rStart +
      2 * (1 - t) * t * rMid +
      t * t * rEnd;
    const y = yStart + (yEnd - yStart) * t + Math.sin(t * Math.PI * 3.0) * 0.06;

    const taper = Math.sin(Math.pow(t, 0.82) * Math.PI);
    const hw = width * (0.38 + 0.85 * taper);

    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const cx = cosA * r;
    const cz = sinA * r;

    const dx = cosA * hw * 0.48;
    const dy = hw * 0.86;
    const dz = sinA * hw * 0.48;

    const v0 = i * 2;
    positions[v0 * 3 + 0] = cx - dx;
    positions[v0 * 3 + 1] = y - dy;
    positions[v0 * 3 + 2] = cz - dz;
    uvs[v0 * 2 + 0] = t;
    uvs[v0 * 2 + 1] = 0;

    positions[(v0 + 1) * 3 + 0] = cx + dx;
    positions[(v0 + 1) * 3 + 1] = y + dy;
    positions[(v0 + 1) * 3 + 2] = cz + dz;
    uvs[(v0 + 1) * 2 + 0] = t;
    uvs[(v0 + 1) * 2 + 1] = 1;

    if (i < segments) {
      const q = i * 6;
      indices[q + 0] = v0;
      indices[q + 1] = v0 + 1;
      indices[q + 2] = v0 + 2;
      indices[q + 3] = v0 + 1;
      indices[q + 4] = v0 + 3;
      indices[q + 5] = v0 + 2;
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setIndex(new BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.boundingSphere = new Sphere(new Vector3(0, 1.0, 0), 3.5);
  return geo;
}

/**
 * 7. Falling Dark Sand Curtain Streams (thick dark cascading ribbons pouring from chin/chest/shoulders f23-f29).
 */
export function buildSandStreamsGeometry() {
  const specs = [
    // Prominent thick vertical dark curtains pouring down front of face & chest (matches f23, f26!)
    { x: 0.0,   z: 0.92, rTop: 0.24, rBot: 0.56, h: 2.75, phase: 0.1 },
    { x: -0.28, z: 0.80, rTop: 0.22, rBot: 0.50, h: 2.55, phase: 1.4 },
    { x:  0.28, z: 0.80, rTop: 0.22, rBot: 0.50, h: 2.55, phase: 2.7 },
    { x: -0.60, z: 0.66, rTop: 0.24, rBot: 0.54, h: 2.28, phase: 3.9 },
    { x:  0.60, z: 0.66, rTop: 0.24, rBot: 0.54, h: 2.28, phase: 5.1 },
    { x: -0.92, z: 0.52, rTop: 0.20, rBot: 0.44, h: 1.98, phase: 0.8 },
    { x:  0.92, z: 0.52, rTop: 0.20, rBot: 0.44, h: 1.98, phase: 2.2 },
    // Dense inner core cascade filling the collapsing torso silhouette
    { x: 0.0,   z: 0.35, rTop: 0.55, rBot: 0.95, h: 2.55, phase: 4.4 }
  ];

  const radSegs = 14;
  const hSegs = 18;
  const cols = radSegs + 1;
  const rows = hSegs + 1;
  const vertsPer = cols * rows;
  const totalVerts = specs.length * vertsPer;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const seeds = new Float32Array(totalVerts);
  const indices = [];

  let vOff = 0;
  for (let s = 0; s < specs.length; s++) {
    const sp = specs[s];
    for (let iy = 0; iy <= hSegs; iy++) {
      const v = iy / hSegs;
      const flare = Math.pow(1.0 - v, 1.45);
      const r = sp.rTop + (sp.rBot - sp.rTop) * flare;
      const y = v * sp.h;

      for (let ix = 0; ix <= radSegs; ix++) {
        const u = ix / radSegs;
        const a = u * Math.PI * 2;
        const flute = 1.0 + 0.18 * Math.sin(a * 4.0 + sp.phase);
        const idx = vOff + iy * cols + ix;
        positions[idx * 3 + 0] = sp.x + Math.cos(a) * r * flute;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = sp.z + Math.sin(a) * r * 0.72 * flute;
        uvs[idx * 2 + 0] = u;
        uvs[idx * 2 + 1] = v;
        seeds[idx] = sp.phase;
      }
    }

    for (let iy = 0; iy < hSegs; iy++) {
      for (let ix = 0; ix < radSegs; ix++) {
        const a = vOff + iy * cols + ix;
        const b = a + 1;
        const c = vOff + (iy + 1) * cols + ix;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    vOff += vertsPer;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setAttribute('aSeed', new BufferAttribute(seeds, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.boundingSphere = new Sphere(new Vector3(0, 1.3, 0.5), 3.2);
  return geo;
}

/**
 * 8. Central Collapsing Dark Sand Mound / Dune (f26-f29+).
 * Soft rounded multi-lobe sand heap (NOT a sharp cone/pyramid!).
 */
export function buildSandHeapGeometry() {
  return buildSculptedLoft(26, 40, (u, v, out, meta) => {
    const theta = u * Math.PI * 2;
    // Soft bell-dome mound profile: wide skirt at v=0, gently rounded top at v=1
    const dome = Math.cos(v * Math.PI * 0.5);
    const lobes = 1.0 + 0.16 * Math.sin(theta * 3.0 + 0.5) + 0.10 * Math.cos(theta * 5.0 - 1.1) + 0.06 * Math.sin(theta * 7.0 + v * 3.0);
    const r = Math.max(0.01, 1.85 * Math.pow(Math.max(0, dome), 0.78) * lobes);
    const y = Math.sin(v * Math.PI * 0.5) * 1.95 * (0.90 + 0.14 * Math.cos(theta * 3.0 - 0.6));

    out.set(Math.cos(theta) * r, y, 0.35 + Math.sin(theta) * r * 0.88);
    meta[0] = 0.0;
    meta[1] = 0.0;
    meta[2] = 0.0;
    meta[3] = v;
  });
}

/**
 * 9. Impact Radial Starburst Splash Crown Geometry (f16-f18).
 */
export function buildImpactSplashGeometry(rayCount = 30) {
  const rand = createRng('djinn-impact-splash-v2');
  const positions = [];
  const uvs = [];
  const seeds = [];
  const indices = [];

  for (let i = 0; i < rayCount; i++) {
    const az = (i / rayCount) * Math.PI * 2 + (rand.random() - 0.5) * 0.16;
    const isSideHero = Math.abs(Math.cos(az)) > 0.60;
    const len = (isSideHero ? 2.45 : 1.55) + rand.random() * 1.25;
    const wid = 0.075 + rand.random() * 0.095;
    const elev = (isSideHero ? 0.24 : 0.45) + rand.random() * 0.62;
    const r0 = 0.22 + rand.random() * 0.55;
    const seed = rand.random();

    const dirX = Math.cos(az) * Math.cos(elev);
    const dirY = Math.sin(elev);
    const dirZ = Math.sin(az) * Math.cos(elev);

    const sx = -Math.sin(az) * wid;
    const sy = wid * 0.15;
    const sz = Math.cos(az) * wid;

    const bx = Math.cos(az) * r0;
    const by = 0.08;
    const bz = Math.sin(az) * r0 + 0.65;

    const tx = bx + dirX * len;
    const ty = by + dirY * len;
    const tz = bz + dirZ * len;

    const base = i * 4;
    positions.push(
      bx - sx, by - sy, bz - sz,
      bx + sx, by + sy, bz + sz,
      tx - sx * 0.18, ty - sy * 0.18, tz - sz * 0.18,
      tx + sx * 0.18, ty + sy * 0.18, tz + sz * 0.18
    );
    uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    seeds.push(seed, seed, seed, seed);
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setAttribute('aSeed', new BufferAttribute(new Float32Array(seeds), 1));
  geo.setIndex(indices);
  geo.boundingSphere = new Sphere(new Vector3(0, 1.0, 0.6), 5.0);
  return geo;
}

/**
 * 10. Angular Dark Rock Chunk Geometry for flying slam debris (f16-f29).
 */
export function buildDjinnRockGeometry() {
  return createAsteroidGeometry({
    seed: 13.7,
    detail: 1,
    lumpiness: 0.36,
    cuts: 4,
    cutDepth: 0.18,
    craters: 1
  });
}

/**
 * 11. Analytic GPU Instanced Billboard Cloud Geometry.
 */
export function buildAnalyticInstancedGeometry(count) {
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

export function buildFloorQuad(size) {
  return new PlaneGeometry(size, size).rotateX(-Math.PI / 2);
}

/**
 * 13. Swirling Dark Floor Vortex Collar (low pillowy ring of dark sand around base f00-f15).
 */
export function buildBaseCollarGeometry() {
  const geo = new CylinderGeometry(0.75, 2.25, 0.82, 48, 12, true);
  geo.translate(0, 0.41, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const h = clamp01(y / 0.82);
    const arch = Math.sin(h * Math.PI);
    const ang = Math.atan2(z, x);
    const wave = 1.0 + 0.12 * Math.sin(ang * 4.0 + h * 5.0);
    pos.setXYZ(i, x * (1.0 + arch * 0.28) * wave, y * (0.80 + 0.30 * arch), z * (1.0 + arch * 0.28) * wave);
  }
  geo.computeVertexNormals();
  return geo;
}

function prepareBodyPieceGeometry(sourceMesh, defaultPartId, defaultHNorm) {
  const geo = sourceMesh.geometry.clone();
  const posAttr = geo.attributes.position;
  if (!posAttr || posAttr.count === 0) return null;

  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const nAttr = geo.attributes.normal;
  const nTmp = new Vector3();
  for (let i = 0; i < nAttr.count; i++) {
    nTmp.fromBufferAttribute(nAttr, i);
    if (nTmp.lengthSq() < 1e-8 || !Number.isFinite(nTmp.x)) {
      nAttr.setXYZ(i, 0, 1, 0);
    } else {
      nTmp.normalize();
      nAttr.setXYZ(i, nTmp.x, nTmp.y, nTmp.z);
    }
  }
  nAttr.needsUpdate = true;

  const count = posAttr.count;
  const restPos = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4);
  const colAttr = geo.attributes.color ?? null;
  const hasUV = Boolean(geo.attributes.uv);
  const synthUV = hasUV ? null : new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    restPos[i * 3 + 0] = x;
    restPos[i * 3 + 1] = y;
    restPos[i * 3 + 2] = z;

    if (colAttr) {
      const partRaw = clamp01(colAttr.getX(i)) * 3.0;
      const crevice = clamp01(colAttr.getY(i));
      const crack = clamp01(colAttr.getZ(i));
      const hNorm = colAttr.itemSize >= 4 ? clamp01(colAttr.getW(i)) : defaultHNorm;
      meta[i * 4 + 0] = partRaw;
      meta[i * 4 + 1] = crevice;
      meta[i * 4 + 2] = crack;
      meta[i * 4 + 3] = hNorm;
    } else {
      meta[i * 4 + 0] = defaultPartId;
      meta[i * 4 + 1] = 0.0;
      meta[i * 4 + 2] = 0.0;
      meta[i * 4 + 3] = defaultHNorm;
    }

    if (synthUV) {
      synthUV[i * 2 + 0] = 0.5;
      synthUV[i * 2 + 1] = 0.5;
    }
  }

  geo.setAttribute('aRestPos', new BufferAttribute(restPos, 3));
  geo.setAttribute('aBodyMeta', new BufferAttribute(meta, 4));
  if (synthUV) {
    geo.setAttribute('uv', new BufferAttribute(synthUV, 2));
  }
  geo.boundingSphere = new Sphere(new Vector3(0, 0.5, 0), 4.2);
  return geo;
}

/**
 * Extract the 6 sculpted Blender Sand Djinn meshes from the preloaded GLB (`djinn/djinn`).
 * Each mesh's geometry is authored in its exact rig-pivot local space:
 *   - DjinnTorsoHead     -> waistPivot (0, 0, 0)
 *   - DjinnEyes          -> waistPivot (0, 0, 0)
 *   - DjinnUpperArm_L/R  -> shoulderL/R (origin at shoulder, bone along -Y)
 *   - DjinnForearmFist_L/R -> elbowL/R (origin at elbow, bone along -Y)
 * Returns null if GLTF is unavailable or incomplete so DjinnAbility falls back cleanly.
 */
export function prepareDjinnPartsFromGLTF(gltf) {
  if (!gltf?.scene) return null;

  const byName = new Map();
  gltf.scene.traverse((obj) => {
    if (obj.isMesh && obj.geometry && obj.name) {
      byName.set(obj.name, obj);
    }
  });

  const mTorso = byName.get('DjinnTorsoHead');
  const mEyes = byName.get('DjinnEyes');
  const mUpperL = byName.get('DjinnUpperArm_L');
  const mUpperR = byName.get('DjinnUpperArm_R');
  const mForeL = byName.get('DjinnForearmFist_L');
  const mForeR = byName.get('DjinnForearmFist_R');

  if (!mTorso || !mEyes || !mUpperL || !mUpperR || !mForeL || !mForeR) {
    return null;
  }

  const torsoHeadGeo = prepareBodyPieceGeometry(mTorso, 1.0, 0.5);
  const upperArmGeoL = prepareBodyPieceGeometry(mUpperL, 3.0, 0.72);
  const upperArmGeoR = prepareBodyPieceGeometry(mUpperR, 3.0, 0.72);
  const forearmGeoL = prepareBodyPieceGeometry(mForeL, 3.0, 0.42);
  const forearmGeoR = prepareBodyPieceGeometry(mForeR, 3.0, 0.42);

  const eyesGeo = mEyes.geometry.clone();
  if (!eyesGeo.attributes.normal) eyesGeo.computeVertexNormals();
  eyesGeo.boundingSphere = new Sphere(new Vector3(0, 2.55, 0.3), 1.0);

  if (!torsoHeadGeo || !upperArmGeoL || !upperArmGeoR || !forearmGeoL || !forearmGeoR) {
    return null;
  }

  return {
    torsoHeadGeo,
    eyesGeo,
    upperArmGeoL,
    upperArmGeoR,
    forearmGeoL,
    forearmGeoR
  };
}
