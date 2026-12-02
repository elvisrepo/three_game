import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/**
 * Procedural Humpback Whale geometry builder (~7.0 m long, Iteration 3 sculpted).
 *
 * Local coordinate convention (pure right-handed):
 *   - z : 0.0 at snout tip -> -WHALE_LENGTH at tail fluke tips (+Z = Forward)
 *   - y : +Y = dorsal back, -Y = pleated throat/belly
 *   - x : +X = whale's left flank (faces camera during right-to-left breach)
 *
 * Extra vertex attribute `aWhaleData` (vec4):
 *   - x : spineS (0 snout -> 1 tail)
 *   - y : bellyMask (1 on ventral throat grooves, 0 elsewhere)
 *   - z : partId (0 = body, 1 = pectoral fins, 2 = dorsal fin, 3 = tail flukes)
 *   - w : edgeDetail (jaw/tubercles/scalloped fin edges/fluke rims)
 */

export const WHALE_LENGTH = 7.0;

function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0 || 1e-6)));
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function evalProfile(pts, s) {
  if (s <= pts[0][0]) return pts[0][1];
  const last = pts.length - 1;
  if (s >= pts[last][0]) return pts[last][1];
  for (let i = 0; i < last; i++) {
    const [s0, v0] = pts[i];
    const [s1, v1] = pts[i + 1];
    if (s >= s0 && s <= s1) {
      const u = (s - s0) / Math.max(1e-6, s1 - s0);
      const su = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * su;
    }
  }
  return pts[last][1];
}

const WIDTH_PROFILE = [
  [0.00, 0.010],
  [0.015, 0.22],
  [0.06, 0.43],
  [0.14, 0.65],
  [0.23, 0.79],
  [0.33, 0.85],
  [0.45, 0.76],
  [0.57, 0.56],
  [0.69, 0.36],
  [0.79, 0.21],
  [0.88, 0.12],
  [0.93, 0.08],
  [0.96, 0.01]
];

const DORSAL_PROFILE = [
  [0.00, 0.010],
  [0.015, 0.12],
  [0.06, 0.22],
  [0.15, 0.32],
  [0.23, 0.46],
  [0.34, 0.63],
  [0.47, 0.65],
  [0.60, 0.52],
  [0.68, 0.40],
  [0.79, 0.28],
  [0.89, 0.15],
  [0.93, 0.09],
  [0.96, 0.01]
];

const VENTRAL_PROFILE = [
  [0.00, 0.010],
  [0.015, 0.14],
  [0.05, 0.32],
  [0.14, 0.53],
  [0.25, 0.65],
  [0.36, 0.66],
  [0.49, 0.50],
  [0.61, 0.34],
  [0.73, 0.23],
  [0.84, 0.15],
  [0.91, 0.09],
  [0.96, 0.01]
];

function spineYOffset(s) {
  const jawLift = (1.0 - smoothstep(0.0, 0.22, s)) * 0.05;
  const backCam = Math.sin(Math.min(1, s / 0.92) * Math.PI) * 0.08;
  return jawLift + backCam;
}

function createCollector() {
  return { positions: [], uvs: [], whaleData: [], indices: [] };
}

function pushVertex(c, x, y, z, u, v, d0, d1, d2, d3) {
  const idx = c.positions.length / 3;
  c.positions.push(x, y, z);
  c.uvs.push(u, v);
  c.whaleData.push(d0, d1, d2, d3);
  return idx;
}

/** 1. Main lofted humpback body. */
function buildBody(c) {
  const rings = 80;
  const segs = 48;
  const baseIndex = c.positions.length / 3;

  for (let i = 0; i <= rings; i++) {
    const uRing = i / rings;
    const s = uRing < 0.14
      ? uRing * 0.72
      : uRing < 0.88
        ? 0.1008 + ((uRing - 0.14) / 0.74) * 0.7592
        : 0.86 + ((uRing - 0.88) / 0.12) * 0.10;

    const z = -s * WHALE_LENGTH;
    const w = evalProfile(WIDTH_PROFILE, s);
    const hTop = evalProfile(DORSAL_PROFILE, s);
    const hBot = evalProfile(VENTRAL_PROFILE, s);
    const cy = spineYOffset(s);

    const jawMask = smoothstep(0.005, 0.035, s) * (1.0 - smoothstep(0.21, 0.28, s));
    const throatMask = smoothstep(0.015, 0.06, s) * (1.0 - smoothstep(0.45, 0.60, s));
    const peduncleMask = smoothstep(0.64, 0.84, s);

    for (let j = 0; j <= segs; j++) {
      const vRing = j / segs;
      const theta = vRing * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let rx = sinT;
      let ry = cosT;
      if (cosT > 0) {
        const flatHead = smoothstep(0.26, 0.04, s) * 0.24;
        ry = Math.pow(Math.max(1e-5, cosT), 0.92 + flatHead);
        rx *= 1.0 - peduncleMask * 0.20 * cosT;
      } else {
        const fullThroat = throatMask * 0.16;
        ry = -Math.pow(Math.max(1e-5, -cosT), 0.86 - fullThroat);
      }

      let x = rx * w;
      let y = (ry >= 0 ? ry * hTop : ry * hBot) + cy;

      // Distinct curved mouthline crease
      const mouthAngle = Math.PI * 0.5 - 0.10 + 0.19 * smoothstep(0.04, 0.23, s);
      const angFromSide = Math.min(
        Math.abs(theta - mouthAngle),
        Math.abs(theta - (Math.PI * 2 - mouthAngle))
      );
      const mouthGroove = Math.exp(-Math.pow(angFromSide / 0.10, 2)) * jawMask;
      x *= 1.0 - mouthGroove * 0.095;
      y -= mouthGroove * 0.022;

      // Subtle rostrum tubercles
      let ridgeHighlight = 0.0;
      if (s > 0.02 && s < 0.20) {
        const tubS = Math.sin(s * 185.0) * 0.5 + 0.5;
        const onTopRim = Math.exp(-Math.pow((Math.abs(sinT) - 0.62) / 0.22, 2)) * Math.max(0, cosT);
        const tubBump = tubS * onTopRim * smoothstep(0.01, 0.04, s) * (1.0 - smoothstep(0.16, 0.22, s));
        y += tubBump * 0.022;
        x += Math.sign(sinT) * tubBump * 0.014;
        ridgeHighlight = Math.max(ridgeHighlight, tubBump * 0.68);
      }

      // Subtle sculpted eye boss at s = 0.215
      const eyeDs = (s - 0.215) / 0.020;
      const eyeDthL = (theta - 1.44) / 0.12;
      const eyeDthR = (theta - (Math.PI * 2 - 1.44)) / 0.12;
      const eyeBump = Math.max(
        Math.exp(-(eyeDs * eyeDs + eyeDthL * eyeDthL)),
        Math.exp(-(eyeDs * eyeDs + eyeDthR * eyeDthR))
      );
      if (eyeBump > 0.01) {
        x += Math.sign(sinT || 1) * eyeBump * 0.042;
        y += eyeBump * 0.016;
        ridgeHighlight = Math.max(ridgeHighlight, eyeBump * 0.72);
      }

      // Fine physical ventral throat pleats (uniform angular count ~18 pleats across belly!)
      const ventralFactor = smoothstep(-0.02, -0.32, cosT);
      const bellyMask = throatMask * ventralFactor;
      if (bellyMask > 0.005) {
        const pleatWave = Math.cos((vRing - 0.5) * Math.PI * 2 * 18.0);
        const pleatAmp = 0.009 * bellyMask;
        y -= pleatWave * pleatAmp;
        x += sinT * pleatWave * pleatAmp * 0.30;
      }

      const humpDs = (s - 0.635) / 0.06;
      if (cosT > 0.3 && Math.abs(humpDs) < 2.2) {
        const hBump = Math.exp(-humpDs * humpDs) * smoothstep(0.3, 0.95, cosT);
        y += hBump * 0.075;
      }

      const edgeDetail = Math.min(1.0, Math.max(ridgeHighlight, mouthGroove * 0.62));
      pushVertex(c, x, y, z, s, vRing, s, bellyMask, 0.0, edgeDetail);
    }
  }

  const stride = segs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = baseIndex + i * stride + j;
      const b = baseIndex + (i + 1) * stride + j;
      const d = baseIndex + i * stride + (j + 1);
      const e = baseIndex + (i + 1) * stride + (j + 1);
      c.indices.push(a, d, b, b, d, e);
    }
  }
}

/**
 * 2. Iconic Humpback Pectoral Fins (~2.15 m swept back gracefully along flanks).
 *    Streamlined closer to the body (never sticking straight out like stilts in f06 or poking up in f29!),
 *    with a broad sculpted paddle face visible in 3/4 view!
 */
function buildPectoralFin(c, sideSign) {
  const spanSteps = 32;
  const chordSteps = 20;
  const baseIndex = c.positions.length / 3;

  const rootS = 0.32;
  const rootZ = -rootS * WHALE_LENGTH;
  const rootX = sideSign * 0.66;
  const rootY = spineYOffset(rootS) - 0.22;
  const isNear = sideSign > 0;

  for (let i = 0; i <= spanSteps; i++) {
    const u = i / spanSteps;

    // Sweeping back gracefully parallel-ish to flanks (like real breaching humpbacks in f08-f23!)
    const lat = isNear
      ? Math.pow(u, 0.85) * 0.82 + Math.sin(u * Math.PI) * 0.16
      : Math.pow(u, 0.85) * 0.62 + Math.sin(u * Math.PI) * 0.12;
    const sweepBack = isNear
      ? Math.pow(u, 1.05) * 2.02 + u * 0.24
      : Math.pow(u, 1.08) * 1.78 + u * 0.20;
    const dropY = isNear
      ? -Math.sin(u * Math.PI * 0.70) * 0.38 - u * 0.22
      : -Math.sin(u * Math.PI * 0.72) * 0.78 - u * 0.44;

    const cx = rootX + sideSign * lat;
    const cy = rootY + dropY;
    const cz = rootZ - sweepBack;

    // Broad graceful paddle blade (~0.58 m mid-chord, full rounded tip — never pinched!)
    const chord = lerp(0.58, 0.20, Math.pow(u, 1.45)) * (0.88 + 0.28 * Math.sin(u * Math.PI * 0.85));
    const thick = lerp(0.13, 0.032, Math.pow(u, 0.85));

    // Iconic knobby humpback scallops along leading edge
    const scallop = (Math.sin(u * Math.PI * 10.0) * 0.5 + 0.5)
      * smoothstep(0.10, 0.26, u) * (1.0 - smoothstep(0.80, 0.96, u));

    // Face BOTH paddles broadly toward camera (+X/-X symmetry -> full wing silhouette on near & far fin!)
    const pitchFace = isNear ? 1.05 : 1.05;
    const cosF = Math.cos(pitchFace);
    const sinF = Math.sin(pitchFace);

    for (let j = 0; j <= chordSteps; j++) {
      const v = j / chordSteps;
      const phi = v * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const leadBump = cosP > 0.15 ? scallop * Math.pow(cosP, 1.8) * 0.085 : 0.0;
      const localC = cosP * chord * 0.5 + leadBump;
      const tWeight = Math.sqrt(Math.max(0.0, 1.0 - Math.pow(Math.max(-1, Math.min(1, cosP - 0.12)), 2)));
      const localT = sinP * thick * (0.60 + 0.50 * tWeight);

      const x = cx + sideSign * (localT * cosF - localC * 0.14);
      const y = cy + localC * sinF * 0.62 + localT * sinF * 0.45;
      const z = cz + localC * 0.80;

      const sLocal = Math.max(0.0, -z / WHALE_LENGTH);
      const tipEdge = Math.min(1.0, Math.pow(u, 0.65) * 0.72 + Math.max(0, cosP) * 0.35 + scallop * 0.45);
      pushVertex(c, x, y, z, u, v, sLocal, 0.0, 1.0, tipEdge);
    }
  }

  const stride = chordSteps + 1;
  for (let i = 0; i < spanSteps; i++) {
    for (let j = 0; j < chordSteps; j++) {
      const a = baseIndex + i * stride + j;
      const b = baseIndex + (i + 1) * stride + j;
      const d = baseIndex + i * stride + (j + 1);
      const e = baseIndex + (i + 1) * stride + (j + 1);
      if (sideSign > 0) {
        c.indices.push(a, b, d, b, e, d);
      } else {
        c.indices.push(a, d, b, b, d, e);
      }
    }
  }
}

/** 3. Dorsal Hump & Curved Falcate Fin (s = 0.58..0.68). */
function buildDorsalFin(c) {
  const hSteps = 16;
  const cSteps = 14;
  const baseIndex = c.positions.length / 3;

  const baseS = 0.625;
  const baseZ = -baseS * WHALE_LENGTH;
  const baseY = spineYOffset(baseS) + evalProfile(DORSAL_PROFILE, baseS) - 0.06;

  for (let i = 0; i <= hSteps; i++) {
    const u = i / hSteps;
    const h = u * 0.36;
    const sweepBack = Math.pow(u, 1.45) * 0.35;
    const chord = lerp(0.55, 0.035, Math.pow(u, 0.82));
    const thick = lerp(0.125, 0.012, Math.pow(u, 0.85));

    const cy = baseY + h;
    const cz = baseZ - sweepBack;

    for (let j = 0; j <= cSteps; j++) {
      const v = j / cSteps;
      const phi = v * Math.PI * 2;
      const x = Math.sin(phi) * thick;
      const z = cz + Math.cos(phi) * chord * 0.5;
      const sLocal = Math.max(0.0, -z / WHALE_LENGTH);
      pushVertex(c, x, cy, z, u, v, sLocal, 0.0, 2.0, smoothstep(0.15, 1.0, u));
    }
  }

  const stride = cSteps + 1;
  for (let i = 0; i < hSteps; i++) {
    for (let j = 0; j < cSteps; j++) {
      const a = baseIndex + i * stride + j;
      const b = baseIndex + (i + 1) * stride + j;
      const d = baseIndex + i * stride + (j + 1);
      const e = baseIndex + (i + 1) * stride + (j + 1);
      c.indices.push(a, d, b, b, d, e);
    }
  }
}

/** 4. Wide Butterfly Horizontal Tail Flukes (~3.2 m span, gentle 3/4 butterfly twist). */
function buildTailFluke(c, sideSign) {
  const spanSteps = 28;
  const chordSteps = 16;
  const baseIndex = c.positions.length / 3;

  const rootS = 0.895;
  const rootZ = -rootS * WHALE_LENGTH;
  const rootY = spineYOffset(rootS);

  const flukeRoll = 0.46;
  const cr = Math.cos(flukeRoll);
  const sr = Math.sin(flukeRoll);

  for (let i = 0; i <= spanSteps; i++) {
    const u = i / spanSteps;

    const latRaw = Math.pow(u, 0.90) * 1.60;
    const sweepBack = 0.12 + Math.pow(u, 1.32) * 0.86;
    const tipCurl = Math.sin(u * Math.PI * 0.9) * 0.06 - Math.pow(u, 2.1) * 0.14;

    const lobeMid = Math.sin(Math.pow(u, 0.72) * Math.PI);
    const chord = 0.05 + 0.86 * lobeMid + (1.0 - smoothstep(0.0, 0.24, u)) * 0.34;
    const thick = lerp(0.095, 0.010, Math.pow(u, 0.85));
    const trailWave = Math.sin(u * Math.PI * 9.0) * 0.026 * Math.sin(u * Math.PI);

    const lx0 = sideSign * latRaw;
    const ly0 = tipCurl;
    const cz = rootZ - sweepBack;

    for (let j = 0; j <= chordSteps; j++) {
      const v = j / chordSteps;
      const phi = v * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const localC = cosP * chord * 0.5 + (cosP < 0 ? cosP * trailWave : 0.0);
      const localT = sinP * thick * (0.65 + 0.35 * Math.max(0, cosP));

      const px = lx0;
      const py = ly0 + localT;

      const x = px * cr - py * sr;
      const y = rootY + px * sr + py * cr;
      const z = cz + localC;

      const sLocal = Math.max(0.0, -z / WHALE_LENGTH);
      const edgeMask = Math.min(1.0, Math.pow(u, 0.62) * 0.80 + Math.abs(cosP) * 0.35);
      pushVertex(c, x, y, z, u, v, sLocal, 0.0, 3.0, edgeMask);
    }
  }

  const stride = chordSteps + 1;
  for (let i = 0; i < spanSteps; i++) {
    for (let j = 0; j < chordSteps; j++) {
      const a = baseIndex + i * stride + j;
      const b = baseIndex + (i + 1) * stride + j;
      const d = baseIndex + i * stride + (j + 1);
      const e = baseIndex + (i + 1) * stride + (j + 1);
      if (sideSign > 0) {
        c.indices.push(a, d, b, b, d, e);
      } else {
        c.indices.push(a, b, d, b, e, d);
      }
    }
  }
}

export function buildHumpbackWhaleGeometry() {
  const c = createCollector();

  buildBody(c);
  buildPectoralFin(c, +1);
  buildPectoralFin(c, -1);
  buildDorsalFin(c);
  buildTailFluke(c, +1);
  buildTailFluke(c, -1);

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(c.positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(c.uvs), 2));
  geo.setAttribute('aWhaleData', new BufferAttribute(new Float32Array(c.whaleData), 4));
  geo.setIndex(c.indices);
  geo.computeVertexNormals();

  const nAttr = geo.attributes.normal;
  const _n = new Vector3();
  for (let i = 0; i < nAttr.count; i++) {
    _n.fromBufferAttribute(nAttr, i);
    if (_n.lengthSq() < 1e-8 || !Number.isFinite(_n.x)) {
      nAttr.setXYZ(i, 0, 1, 0);
    } else {
      _n.normalize();
      nAttr.setXYZ(i, _n.x, _n.y, _n.z);
    }
  }
  nAttr.needsUpdate = true;

  return geo;
}

/**
 * Prepare a preloaded Blender GLB humpback whale (`aurora/whale`) for the
 * vertex-shader spine bend in `AuroraMaterials.js`.
 *
 * The Blender script (`blender/build_whale.py`) builds the whale in the exact
 * same local coordinate convention (after glTF Y-up export):
 *   - z : 0.0 (snout tip) -> -WHALE_LENGTH (-7.0 m at tail fluke tips)
 *   - y : +Y dorsal back, -Y pleated throat/belly
 *   - x : +X left flank (faces camera during right-to-left breach)
 *
 * Attribute mapping (`aWhaleData` vec4):
 *   - x : spineS     = max(0, -position.z / WHALE_LENGTH)
 *   - y : bellyMask  = COLOR_0.g (0..1 ventral throat pleat mask)
 *   - z : partId     = round(COLOR_0.b * 3) (0=body, 1=pectoral, 2=dorsal, 3=flukes)
 *   - w : edgeDetail = COLOR_0.a (tubercles, jaw lip, brow, scalloped fin/fluke rims)
 *
 * Returns a fresh cloned BufferGeometry (safe for per-ability dispose()), or
 * null if the GLTF scene has no usable mesh.
 */
export function prepareWhaleGeometryFromGLTF(gltf) {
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

  // Bake any non-identity node transform into vertices so position/normal match shader axes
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
  if (!posAttr || posAttr.count === 0) return null;

  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const nAttr = geo.attributes.normal;
  const _n = new Vector3();
  for (let i = 0; i < nAttr.count; i++) {
    _n.fromBufferAttribute(nAttr, i);
    if (_n.lengthSq() < 1e-8 || !Number.isFinite(_n.x)) {
      nAttr.setXYZ(i, 0, 1, 0);
    } else {
      _n.normalize();
      nAttr.setXYZ(i, _n.x, _n.y, _n.z);
    }
  }
  nAttr.needsUpdate = true;

  const colAttr = geo.attributes.color ?? null;
  const hasUV = Boolean(geo.attributes.uv);
  const count = posAttr.count;
  const whaleData = new Float32Array(count * 4);
  const synthUV = hasUV ? null : new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const spineS = Math.max(0.0, -z / WHALE_LENGTH);

    let bellyMask = 0.0;
    let partId = 0.0;
    let edgeDetail = 0.0;

    if (colAttr) {
      bellyMask = colAttr.getY(i);
      partId = Math.min(3, Math.max(0, Math.round(colAttr.getZ(i) * 3.0)));
      edgeDetail = colAttr.itemSize >= 4 ? colAttr.getW(i) : 0.25;
    } else {
      // Geometric fallback if a GLB lacks COLOR_0
      const cy = spineYOffset(Math.min(1.0, spineS));
      const dy = y - cy;
      const bodyW = evalProfile(WIDTH_PROFILE, Math.min(0.96, spineS));
      if (spineS > 0.85 && Math.abs(x) > 0.16) {
        partId = 3.0;
        edgeDetail = Math.min(1.0, Math.abs(x) / 1.5);
      } else if (spineS > 0.26 && spineS < 0.72 && Math.abs(x) > bodyW * 1.04) {
        partId = 1.0;
        edgeDetail = 0.65;
      } else if (spineS > 0.57 && spineS < 0.72 && dy > evalProfile(DORSAL_PROFILE, spineS) + 0.08) {
        partId = 2.0;
        edgeDetail = 0.65;
      } else {
        const theta = Math.atan2(x, dy);
        const cosT = Math.cos(theta);
        bellyMask = smoothstep(0.02, 0.07, spineS)
          * (1.0 - smoothstep(0.41, 0.55, spineS))
          * smoothstep(-0.18, -0.44, cosT) * 0.66;
      }
    }

    whaleData[i * 4 + 0] = spineS;
    whaleData[i * 4 + 1] = bellyMask;
    whaleData[i * 4 + 2] = partId;
    whaleData[i * 4 + 3] = edgeDetail;

    if (synthUV) {
      const cy = spineYOffset(Math.min(1.0, spineS));
      let theta = Math.atan2(x, y - cy);
      if (theta < 0) theta += Math.PI * 2;
      synthUV[i * 2 + 0] = Math.min(1.0, spineS);
      synthUV[i * 2 + 1] = 0.5 + (theta - Math.PI) / Math.PI;
    }
  }

  geo.setAttribute('aWhaleData', new BufferAttribute(whaleData, 4));
  if (synthUV) {
    geo.setAttribute('uv', new BufferAttribute(synthUV, 2));
  }

  return geo;
}
