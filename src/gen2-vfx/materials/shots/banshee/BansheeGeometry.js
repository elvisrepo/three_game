import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LatheGeometry,
  Sphere,
  Vector2,
  Vector3
} from 'three';
import { createRng } from '../../../utils/rng.js';

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smooth(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0 || 1e-6));
  return t * t * (3 - 2 * t);
}

function mergePartGeometries(parts) {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const p of parts) {
    totalVerts += p.positions.length / 3;
    totalIndices += p.indices.length;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const meta = new Float32Array(totalVerts * 4);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const p of parts) {
    const vCount = p.positions.length / 3;
    positions.set(p.positions, vOffset * 3);
    normals.set(p.normals, vOffset * 3);
    uvs.set(p.uvs, vOffset * 2);
    meta.set(p.meta, vOffset * 4);
    for (let k = 0; k < p.indices.length; k++) {
      indices[iOffset + k] = p.indices[k] + vOffset;
    }
    vOffset += vCount;
    iOffset += p.indices.length;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setAttribute('aMeta', new BufferAttribute(meta, 4));
  geo.setIndex(new BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.boundingSphere = new Sphere(new Vector3(0, -0.8, 0), 5.5);
  return geo;
}

function buildLoftPart(segV, segU, sampleFn) {
  const cols = segU + 1;
  const rows = segV + 1;
  const vCount = rows * cols;
  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const meta = new Float32Array(vCount * 4);

  const tmpPos = new Vector3();
  const tmpMeta = [0, 0, 0, 0];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const idx = iv * cols + iu;
      sampleFn(u, v, tmpPos, tmpMeta);
      positions[idx * 3 + 0] = tmpPos.x;
      positions[idx * 3 + 1] = tmpPos.y;
      positions[idx * 3 + 2] = tmpPos.z;
      uvs[idx * 2 + 0] = u;
      uvs[idx * 2 + 1] = v;
      meta[idx * 4 + 0] = tmpMeta[0];
      meta[idx * 4 + 1] = tmpMeta[1];
      meta[idx * 4 + 2] = tmpMeta[2];
      meta[idx * 4 + 3] = tmpMeta[3];
    }
  }

  const indices = [];
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  return { positions, normals, uvs, meta, indices };
}

/* ========================================================================== */
/* 1. Procedural Hooded Wraith Geometry (~3.0 m sweeping gothic cloak)        */
/*                                                                            */
/* Unified organic silhouette:          */
/*   - Single seamless draped cloak from pointed gothic hood -> sloped        */
/*     mantle shoulders -> deeply fluted sweeping S-curved robe               */
/*   - True open gothic face arch framing a deep recessed pitch-black void    */
/*   - 7 long pointed tattered strips streaming seamlessly off the hem        */
/*   - Draped forward-reaching bell-sleeves seamlessly joined to clawed hands */
/*                                                                            */
/* aMeta = (partId, clothWeight, tatterPhase, sideSign)                       */
/*   partId = 0.0 -> outer draped cloth (hood, mantle, robe, sleeves)         */
/*   partId = 1.0 -> pitch-black hollow hood interior void                    */
/*   partId = 2.0 -> reaching pale spectral wrist/hand/claws                  */
/* ========================================================================== */

export function buildWraithGeometry() {
  const parts = [];

  /* ---- A. Unified Seamless Hood + Sloped Mantle + Sweeping Pleated Cloak ---- */
  // Built as ONE continuous draped mantle from hood peak (v=0) down to tattered hem (v=1),
  // with an open gothic cowl arch at the front face (v < 0.25) so hood flows organically
  // into sloped shoulders and sweeping fluted folds with ZERO boxy seam!
  const hoodArchHalf = 0.44; // open front angle on hood face (rad)

  parts.push(
    buildLoftPart(38, 36, (u, v, out, m) => {
      // As v moves past neck (v = 0.24), the front opening closes smoothly into draped lapels!
      const openFrac = 1.0 - smooth(0.18, 0.28, v);
      const startA = hoodArchHalf * openFrac;
      const theta = startA + u * (Math.PI * 2 - startA * 2);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Edge-rim highlight along open hood cowl borders
      const edgeProx = Math.exp(-Math.pow(Math.min(u, 1 - u) / 0.12, 2)) * openFrac;

      let y, rx, rz, zOff;
      if (v < 0.25) {
        // Sleek pointed gothic hood (+0.88 down to +0.12 collar)
        const hv = v / 0.25;
        y = 0.88 - hv * 0.76;
        const dome = Math.sin(Math.pow(hv, 0.78) * Math.PI * 0.88);
        const cowlFold = 1.0 + 0.065 * Math.sin(theta * 5.0 + hv * 1.8) * smooth(0.25, 0.95, hv);
        rx = (0.012 + 0.195 * dome + 0.125 * Math.pow(hv, 2.2)) * cowlFold;
        rz = (0.012 + 0.265 * dome + 0.085 * Math.pow(hv, 2.0)) * cowlFold;
        // Pointed crown slopes back (-Z) while brow overhangs forward (+Z)
        zOff = -0.20 * Math.pow(1 - hv, 1.45) + 0.14 * Math.sin(hv * Math.PI * 0.88);
        // Thick draped front cowl arch rim
        rx += edgeProx * 0.028 * Math.sin(hv * Math.PI);
        rz += edgeProx * 0.074 * Math.sin(hv * Math.PI * 0.95);
      } else {
        // Seamless sloped shoulders -> narrow draped torso -> long sweeping fluted cloak!
        const bv = (v - 0.25) / 0.75;
        y = 0.12 - bv * 2.28;
        // Natural sloped gothic shoulders peaking softly near bv=0.06, flaring dramatically into flowing robe
        const shoulderSlope = Math.exp(-Math.pow((bv - 0.07) / 0.14, 2));
        rx = 0.22 + 0.17 * shoulderSlope + 0.25 * Math.pow(bv, 1.10);
        rz = 0.18 + 0.08 * shoulderSlope + 0.26 * Math.pow(bv, 1.12);
        // Dramatic sweeping backward curve (-Z) like billowing spectral cloth!
        zOff = 0.04 * (1 - bv) - 0.98 * Math.pow(bv, 1.45);

        // Deep dramatic longitudinal cloth folds (8 main pleats + fine drapery ripples)
        const foldAmp = 0.028 + 0.112 * Math.pow(bv, 0.82);
        const pleats = Math.sin(theta * 8.0 + bv * 1.6) * 0.62 + Math.cos(theta * 13.0 - bv * 1.4) * 0.38;
        rx += pleats * foldAmp;
        rz += pleats * foldAmp * 0.88;

        // Taper & carve ragged pointed hem strips at the bottom
        const tatterWave = 0.5 + 0.5 * Math.sin(theta * 7.0 + 0.4);
        y -= smooth(0.52, 1.0, bv) * tatterWave * 0.44;
      }

      out.set(sinT * rx, y, zOff + cosT * rz);

      const clothW = smooth(0.22, 0.96, v);
      const tatterPhase = 0.5 + 0.5 * Math.sin(theta * 7.0 + 0.4);
      m[0] = 0.0; // Outer cloth
      m[1] = clothW;
      m[2] = tatterPhase;
      m[3] = 0.0;
    })
  );

  /* ---- B. Deep Recessed Pitch-Black Hood Void (tall slim gothic oval!) ---- */
  parts.push(
    buildLoftPart(14, 20, (u, v, out, m) => {
      const theta = u * Math.PI * 2;
      const phi = v * Math.PI;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const taper = 0.82 + 0.24 * Math.sin(phi);
      const x = Math.sin(theta) * sinP * 0.142 * taper;
      const y = 0.44 + cosP * 0.285;
      const z = 0.05 + Math.cos(theta) * sinP * 0.165;
      out.set(x, y, z);
      m[0] = 1.0; // Pitch-black empty hood void
      m[1] = 0.0;
      m[2] = 0.0;
      m[3] = 0.0;
    })
  );

  /* ---- C. Seven Long Separated Pointed Tattered Cloth Tails ---- */
  const tatterCount = 7;
  for (let s = 0; s < tatterCount; s++) {
    const baseTheta = (s / tatterCount) * Math.PI * 2 + 0.28;
    const stripLen = 1.15 + (s % 3) * 0.36;
    const stripW = 0.18 + (s % 2) * 0.055;
    const cosA = Math.cos(baseTheta);
    const sinA = Math.sin(baseTheta);

    parts.push(
      buildLoftPart(12, 5, (u, v, out, m) => {
        const across = (u - 0.5) * 2.0;
        const taper = Math.pow(1.0 - v, 0.78);
        const halfW = stripW * taper;
        const r = 0.40 + v * 0.18 * (s % 2 === 0 ? 1.0 : -0.35);
        const y = -1.62 - v * stripLen;
        const zSweep = -0.78 - v * (0.98 + (s % 2) * 0.26);
        const curl = Math.sin(v * Math.PI * 1.3 + s) * 0.10 * v;

        out.set(
          sinA * r + cosA * across * halfW + curl,
          y,
          zSweep + cosA * r - sinA * across * halfW
        );
        m[0] = 0.0;
        m[1] = 0.72 + v * 0.28;
        m[2] = 0.95 - v * 0.40;
        m[3] = 0.0;
      })
    );
  }

  /* ---- D. Two Natural Draped Forward-Reaching Bell-Sleeves + Connected Hands ---- */
  for (const side of [-1, 1]) {
    // Arm sweeps gracefully forward (+Z) and downward from sloped shoulders (not rigid scarecrow!)
    const armCurve = (v) => ({
      x: side * (0.24 + v * 0.42 + Math.sin(v * Math.PI) * 0.08),
      y: 0.06 - v * 0.46 + Math.sin(v * Math.PI) * 0.07,
      z: 0.04 + v * 0.62
    });

    // Draped sleeve cylinder (v=0 shoulder -> v=1 wrist cuff)
    parts.push(
      buildLoftPart(16, 16, (u, v, out, m) => {
        const theta = u * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const p = armCurve(v);

        const baseR = 0.125 * (1.0 - v * 0.26);
        // Hanging gothic sleeve drape strictly underneath forearm
        const drapeHang = Math.pow(v, 1.2) * 0.32 * Math.pow(Math.max(0, -sinT), 1.45);
        const pleat = 1.0 + 0.14 * Math.sin(theta * 5.0 + v * 2.5) * v;
        const r = baseR * pleat;

        out.set(
          p.x + cosT * r * 0.68,
          p.y + sinT * r - drapeHang,
          p.z - cosT * r * 0.42 * side
        );
        // Keep sleeve clothWeight modest near wrist so hands stay 100% locked inside cuff!
        m[0] = 0.0;
        m[1] = 0.14 + (drapeHang > 0.04 ? drapeHang * 1.6 : 0.0);
        m[2] = 0.55 + 0.45 * Math.sin(theta * 4.0 + side);
        m[3] = side;
      })
    );

    // Seamless wrist + palm + 4 curved spectral fingers locked directly into armCurve(0.92..1.0)!
    const wrist = armCurve(0.92);
    const palm = armCurve(1.02);

    // Palm bridge seamlessly connecting sleeve opening to fingers
    parts.push(
      buildLoftPart(6, 10, (u, v, out, m) => {
        const theta = u * Math.PI * 2;
        const r = 0.052 * (1.0 - v * 0.18);
        const px = wrist.x + (palm.x - wrist.x) * v;
        const py = wrist.y + (palm.y - wrist.y) * v;
        const pz = wrist.z + (palm.z - wrist.z) * v;
        out.set(
          px + Math.cos(theta) * r * 1.1,
          py + Math.sin(theta) * r * 0.65,
          pz
        );
        m[0] = 2.0; // Pale spectral hand
        m[1] = 0.14; // IDENTICAL clothWeight to cuff -> zero detachment!
        m[2] = 0.5;
        m[3] = side;
      })
    );

    const fingerOffsets = [
      [side * 0.048, -0.005, side * 0.055, -0.02, 0.15],
      [side * 0.018,  0.008, side * 0.022,  0.00, 0.19],
      [-side * 0.014, 0.005, -side * 0.012, -0.01, 0.18],
      [-side * 0.044, -0.010, -side * 0.042, -0.03, 0.14]
    ];

    for (let f = 0; f < fingerOffsets.length; f++) {
      const [ox, oy, dx, dy, dz] = fingerOffsets[f];
      parts.push(
        buildLoftPart(6, 6, (u, v, out, m) => {
          const theta = u * Math.PI * 2;
          const curl = Math.pow(v, 1.75) * 0.068;
          const r = 0.016 * (1.0 - v * 0.66);
          out.set(
            palm.x + ox + dx * v + Math.cos(theta) * r,
            palm.y + oy + dy * v - curl + Math.sin(theta) * r,
            palm.z + dz * v
          );
          m[0] = 2.0;
          m[1] = 0.14; // Locked to wrist -> never floats!
          m[2] = f * 0.25;
          m[3] = side;
        })
      );
    }
  }

  return mergePartGeometries(parts);
}

/**
 * Prepare the Blender-built hooded wraith GLTF mesh (`public/models/banshee/wraith.glb`)
 * for `WRAITH_VERT_FULL` / `WRAITH_FRAG`.
 *
 * Maps exported glTF `COLOR_0` (`WraithMeta`, linear FLOAT_COLOR) into the shader's
 * `aMeta = (partId, clothWeight, tatterPhase, sideSign)` attribute:
 *   - partId      = round(color.r * 2.0)      (0 = cloth, 1 = pitch-black hood void, 2 = bony hands)
 *   - clothWeight = color.g                   (0..1 flutter & trail-bend weight)
 *   - tatterPhase = color.b                   (0..1 strip flutter phase & frayed hem mask)
 *   - sideSign    = color.a * 2.0 - 1.0       (0 = cloak/hood/strips, -1/+1 = right/left sleeve & hand)
 */
export function prepareWraithGeometryFromGLTF(gltf) {
  if (!gltf?.scene) return null;

  gltf.scene.updateWorldMatrix(true, true);
  let sourceMesh = null;
  gltf.scene.traverse((child) => {
    if (!sourceMesh && child.isMesh && child.geometry) {
      sourceMesh = child;
    }
  });
  if (!sourceMesh) return null;

  const geo = sourceMesh.geometry.clone();

  // Bake any non-identity node transform so vertex positions/normals match shader axes (+Y up, +Z fwd)
  const m = sourceMesh.matrixWorld.elements;
  const isIdentity =
    Math.abs(m[0] - 1) < 1e-5 && Math.abs(m[5] - 1) < 1e-5 && Math.abs(m[10] - 1) < 1e-5 &&
    Math.abs(m[15] - 1) < 1e-5 &&
    Math.abs(m[1]) + Math.abs(m[2]) + Math.abs(m[3]) +
    Math.abs(m[4]) + Math.abs(m[6]) + Math.abs(m[7]) +
    Math.abs(m[8]) + Math.abs(m[9]) + Math.abs(m[11]) +
    Math.abs(m[12]) + Math.abs(m[13]) + Math.abs(m[14]) < 1e-5;
  if (!isIdentity) {
    geo.applyMatrix4(sourceMesh.matrixWorld);
  }

  const posAttr = geo.attributes.position;
  if (!posAttr || posAttr.count === 0) {
    geo.dispose();
    return null;
  }

  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const nAttr = geo.attributes.normal;
  const tmpN = new Vector3();
  for (let i = 0; i < nAttr.count; i++) {
    tmpN.fromBufferAttribute(nAttr, i);
    if (tmpN.lengthSq() < 1e-8 || !Number.isFinite(tmpN.x)) {
      nAttr.setXYZ(i, 0, 1, 0);
    } else {
      tmpN.normalize();
      nAttr.setXYZ(i, tmpN.x, tmpN.y, tmpN.z);
    }
  }
  nAttr.needsUpdate = true;

  const colAttr = geo.attributes.color ?? null;
  const hasUV = Boolean(geo.attributes.uv);
  const count = posAttr.count;
  const meta = new Float32Array(count * 4);
  const synthUV = hasUV ? null : new Float32Array(count * 2);

  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < count; i++) {
    const y = posAttr.getY(i);
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const ySpan = Math.max(1e-4, yMax - yMin);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);

    let partId = 0.0;
    let clothWeight = smooth(0.14, yMin + 0.06, y);
    let tatterPhase = 0.5 + 0.5 * Math.sin(Math.atan2(x, z) * 8.0 + 0.4);
    let sideSign = 0.0;

    if (colAttr) {
      partId = Math.min(2, Math.max(0, Math.round(colAttr.getX(i) * 2.0)));
      clothWeight = clamp01(colAttr.getY(i));
      tatterPhase = clamp01(colAttr.getZ(i));
      if (colAttr.itemSize >= 4) {
        const rawSide = colAttr.getW(i) * 2.0 - 1.0;
        sideSign = Math.abs(rawSide) < 0.04 ? 0.0 : Math.max(-1.0, Math.min(1.0, rawSide));
      }
    } else if (y > -0.68 && Math.abs(x) > 0.34 && z > 0.12) {
      sideSign = x >= 0 ? 1.0 : -1.0;
      clothWeight = 0.14;
    }

    meta[i * 4 + 0] = partId;
    meta[i * 4 + 1] = clothWeight;
    meta[i * 4 + 2] = tatterPhase;
    meta[i * 4 + 3] = sideSign;

    if (synthUV) {
      const th = Math.atan2(x, z);
      synthUV[i * 2 + 0] = ((th / (Math.PI * 2)) % 1 + 1) % 1;
      synthUV[i * 2 + 1] = clamp01((yMax - y) / ySpan);
    }
  }

  geo.setAttribute('aMeta', new BufferAttribute(meta, 4));
  if (synthUV) {
    geo.setAttribute('uv', new BufferAttribute(synthUV, 2));
  }
  if (colAttr) {
    geo.deleteAttribute('color');
  }
  geo.boundingSphere = new Sphere(new Vector3(0, -0.8, 0), 5.5);
  return geo;
}

/* ========================================================================== */
/* 2. Procedural Sculpted Glowing Humanoid Spirit (~1.78 m tall)              */
/*                                                                            */
/* Full heroic silhouette with organic slight elbow bend & smooth hands.      */
/* ========================================================================== */

export function buildSpiritGeometry() {
  const parts = [];

  /* ---- A. Sculpted Head, Neck, Chest, Tapered Waist & Hips ---- */
  const bodyProfile = [
    new Vector2(0.001, 0.78),
    new Vector2(0.148, 0.83),
    new Vector2(0.204, 0.92),
    new Vector2(0.180, 1.02),
    new Vector2(0.168, 1.10),
    new Vector2(0.212, 1.21),
    new Vector2(0.258, 1.33),
    new Vector2(0.278, 1.41),
    new Vector2(0.204, 1.47),
    new Vector2(0.086, 1.51),
    new Vector2(0.076, 1.57),
    new Vector2(0.108, 1.62),
    new Vector2(0.130, 1.69),
    new Vector2(0.108, 1.75),
    new Vector2(0.001, 1.79)
  ];

  const bodyLathe = new LatheGeometry(bodyProfile, 32);
  {
    const pos = bodyLathe.attributes.position;
    const uv = bodyLathe.attributes.uv;
    const vCount = pos.count;
    const positions = new Float32Array(vCount * 3);
    const normals = new Float32Array(vCount * 3);
    const uvs = new Float32Array(vCount * 2);
    const meta = new Float32Array(vCount * 4);

    for (let i = 0; i < vCount; i++) {
      let x = pos.getX(i);
      const y = pos.getY(i);
      let z = pos.getZ(i);
      const isHead = smooth(1.55, 1.62, y);
      const zScale = (1 - isHead) * 0.64 + isHead * 1.05;
      const shoulderWide = smooth(1.16, 1.40, y) * (1 - smooth(1.43, 1.51, y));
      x *= 1.0 + shoulderWide * 0.14;
      z *= zScale;
      if (z > 0 && y > 1.15 && y < 1.42) {
        z += smooth(1.15, 1.32, y) * (1 - smooth(1.34, 1.42, y)) * 0.035;
      }

      positions[i * 3 + 0] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      uvs[i * 2 + 0] = uv.getX(i);
      uvs[i * 2 + 1] = clamp01(y / 1.79);
      meta[i * 4 + 0] = 0.0;
      meta[i * 4 + 1] = 0.0;
      meta[i * 4 + 2] = 0.0;
      meta[i * 4 + 3] = 0.0;
    }

    parts.push({
      positions,
      normals,
      uvs,
      meta,
      indices: Array.from(bodyLathe.index.array)
    });
    bodyLathe.dispose();
  }

  /* ---- B. Two Sculpted Floating Humanoid Legs ---- */
  for (const side of [-1, 1]) {
    parts.push(
      buildLoftPart(18, 18, (u, v, out, m) => {
        const theta = u * Math.PI * 2;
        const y = 0.92 * (1 - v);
        const cx = side * (0.122 * (1 - v * 0.54));
        const cz = -Math.sin(v * Math.PI) * 0.045 - v * 0.04;

        const thigh = 0.112 * (1 - smooth(0.0, 0.52, v));
        const calf = 0.072 * Math.exp(-Math.pow((v - 0.64) / 0.22, 2));
        const footTaper = 1.0 - smooth(0.84, 1.0, v) * 0.82;
        const r = Math.max(0.016, (0.052 + thigh * 0.54 + calf * 0.45) * footTaper);

        out.set(cx + Math.cos(theta) * r * 0.94, y, cz + Math.sin(theta) * r * 1.06);
        m[0] = 0.0;
        m[1] = 0.0;
        m[2] = 0.0;
        m[3] = 0.0;
      })
    );
  }

  /* ---- C. Two Graceful Articulated Humanoid Arms (organic elbow arc + hands) ---- */
  for (const side of [-1, 1]) {
    const shX = side * 0.255;
    const shY = 1.39;
    const armLen = 0.78;
    const restAngle = 0.44;

    parts.push(
      buildLoftPart(18, 16, (u, v, out, m) => {
        const theta = u * Math.PI * 2;
        const along = v * armLen;
        const dx = side * Math.sin(restAngle);
        const dy = -Math.cos(restAngle);
        const px = side * Math.cos(restAngle);
        const py = Math.sin(restAngle);

        // Graceful upward arch at forearms/hands (matches exalted floating embrace in f23-f26!)
        const arch = Math.pow(v, 1.8) * 0.085 - Math.sin(v * Math.PI) * 0.04;
        const cx = shX + dx * along + px * arch;
        const cy = shY + dy * along + py * arch;
        const cz = Math.sin(v * Math.PI) * 0.04 + v * 0.05;

        const deltoid = 0.095 * Math.exp(-Math.pow(v / 0.16, 2));
        const bicep = 0.072 * Math.exp(-Math.pow((v - 0.28) / 0.22, 2));
        const forearm = 0.060 * (1 - v * 0.28);
        const handFlare = 0.036 * Math.exp(-Math.pow((v - 0.90) / 0.08, 2));
        const tipPinch = 1 - smooth(0.92, 1.0, v) * 0.78;
        const r = Math.max(0.015, (forearm * 0.66 + deltoid * 0.50 + bicep * 0.34 + handFlare) * tipPinch);

        const handFlat = 1.0 - 0.36 * smooth(0.80, 0.94, v);
        out.set(
          cx + Math.cos(theta) * r * px,
          cy + Math.cos(theta) * r * py,
          cz + Math.sin(theta) * r * handFlat
        );

        const armWeight = smooth(0.0, 0.18, v);
        m[0] = side;
        m[1] = armWeight;
        m[2] = shX;
        m[3] = shY;
      })
    );
  }

  const geo = mergePartGeometries(parts);
  geo.boundingSphere = new Sphere(new Vector3(0, 0.95, 0), 2.5);
  return geo;
}

/* ========================================================================== */
/* 3. Instanced Lush Multi-Tongued Soul-Fire Flame Cards                      */
/* ========================================================================== */

export function buildSoulFireGeometry(count) {
  // 2 crossed vertical blades per distinct flame cluster, angled organically
  // so each cluster reads as a lush, licking multi-tongued flame with dark gaps between clusters!
  const segY = 8;
  const positions = [];
  const uvs = [];
  const indices = [];

  const planes = [
    { angle: 0.0, width: 1.16, offsetX: 0.0, offsetZ: 0.0 },
    { angle: 1.12, width: 1.02, offsetX: 0.06, offsetZ: -0.05 },
    { angle: 2.18, width: 0.88, offsetX: -0.06, offsetZ: 0.05 }
  ];

  let vBase = 0;
  for (const pl of planes) {
    const ca = Math.cos(pl.angle);
    const sa = Math.sin(pl.angle);
    const halfW = 0.5 * pl.width;

    for (let iy = 0; iy <= segY; iy++) {
      const ty = iy / segY;
      const wScale = 1.0 - ty * 0.10;
      for (let ix = 0; ix <= 1; ix++) {
        const s = ix === 0 ? -1 : 1;
        positions.push(
          pl.offsetX + s * halfW * wScale * ca,
          ty,
          pl.offsetZ + s * halfW * wScale * sa
        );
        uvs.push(ix, ty);
      }
      if (iy < segY) {
        const row = vBase + iy * 2;
        indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2);
      }
    }
    vBase += (segY + 1) * 2;
  }

  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(new BufferAttribute(new Uint16Array(indices), 1));

  const flamePos = new Float32Array(count * 4);
  const flameSeed = new Float32Array(count * 4);
  const rand = createRng('banshee-soul-fire-ring-v4');

  for (let i = 0; i < count; i++) {
    const i4 = i * 4;
    const step = (Math.PI * 2) / count;
    const baseAng = i * step + 0.14;
    const jitterAng = (rand.random() - 0.5) * step * 0.34;
    flamePos[i4 + 0] = baseAng + jitterAng;
    flamePos[i4 + 1] = (rand.random() - 0.5) * 0.24;
    // Varied bold flame heights with wider organic bonfire tuft bases and clear dark gaps between clusters
    flamePos[i4 + 2] = 0.86 + rand.random() * 0.66;
    flamePos[i4 + 3] = 0.96 + rand.random() * 0.42;

    flameSeed[i4 + 0] = rand.random() * 100.0;
    flameSeed[i4 + 1] = 0.85 + rand.random() * 0.52;
    flameSeed[i4 + 2] = rand.random() * Math.PI * 2;
    // ~62% survive as scattered cold-blue flame wisps during f29 grave embers
    flameSeed[i4 + 3] = (i % 2 === 0 || i % 5 === 0 || i === 3) ? 1.0 : 0.0;
  }

  geo.setAttribute('aFlamePos', new InstancedBufferAttribute(flamePos, 4));
  geo.setAttribute('aFlameSeed', new InstancedBufferAttribute(flameSeed, 4));
  geo.instanceCount = count;
  geo.boundingSphere = new Sphere(new Vector3(0, 1.2, 0), 8.0);
  return geo;
}

/* ========================================================================== */
/* 4. GPU-Analytic Rising Soul Motes / Embers / Violet Smoke Puffs            */
/* ========================================================================== */

export function buildAnalyticCloudGeometry(count) {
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
