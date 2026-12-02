import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  Shape,
  Sphere,
  TorusGeometry,
  Vector2,
  Vector3
} from 'three';
import { createRng } from '../../../utils/rng.js';

/**
 * Procedural 3D Gothic Prism Cathedral geometry & choreography builder.
 *
 * Zero external models: constructs every gothic architectural element
 * (4 pinnacles + twin inner spirelets, double-tier flying buttresses,
 * central pointed portal archway, triforium arcade, hero 12-petal rose window,
 * steep crocketed front gable with finial cross, and rear 3D sanctuary bay)
 * as discrete animated modules + instanced stained-glass shards that orbit,
 * assemble bottom-up, and shatter in slow motion.
 */

export const ROSE_CENTER = new Vector3(0, 3.24, 0.76);
export const ROSE_RADIUS = 0.67;

/* -------------------------------------------------------------------------- */
/* Procedural Gothic Geometry Primitives                                      */
/* -------------------------------------------------------------------------- */

/** Elongated diamond octahedral crystal for the hovering prism. */
export function buildPrismCrystalGeometry() {
  const geo = new OctahedronGeometry(0.28, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) * 0.88, pos.getY(i) * 1.62, pos.getZ(i) * 0.88);
  }
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (flat !== geo) geo.dispose();
  flat.computeVertexNormals();
  return flat;
}

/**
 * Sharp faceted polygonal glass shard geometry (irregular tapered crystal blade
 * with subtle 3D bevel thickness, ideal for instanced orbiting & shatter shards).
 */
export function buildGlassShardGeometry() {
  const shape = new Shape();
  shape.moveTo(-0.24, -0.50);
  shape.lineTo(0.28, -0.44);
  shape.lineTo(0.36, 0.08);
  shape.lineTo(0.04, 0.54);
  shape.lineTo(-0.30, 0.16);
  shape.closePath();

  const geo = new ExtrudeGeometry(shape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.018,
    bevelSegments: 1
  });
  geo.translate(0, 0, -0.02);

  // Normalize UVs to [0, 1] across shard face so rim-edge shader works cleanly
  const pos = geo.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2 + 0] = (pos.getX(i) + 0.36) / 0.72;
    uvs[i * 2 + 1] = (pos.getY(i) + 0.54) / 1.08;
  }
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Pointed gothic arch rib extruded in Z, starting at `baseY` (so upper triforium
 * arches never drop stray columns into the open portal archway!).
 */
function buildPointedArchGeometry(halfSpan, springY, apexY, ribWidth, depth, segments = 14, baseY = 0) {
  const h = Math.max(0.05, apexY - springY);
  const wOuter = halfSpan + ribWidth;
  const wInner = Math.max(0.04, halfSpan);

  const sampleHalf = (w, hArc, steps) => {
    const R = (w * w + hArc * hArc) / (2 * w);
    const cx = -(R - w);
    const maxTheta = Math.atan2(hArc, R - w);
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * maxTheta;
      pts.push(new Vector2(cx + Math.cos(th) * R, springY + Math.sin(th) * R));
    }
    return pts;
  };

  const outerR = sampleHalf(wOuter, h + ribWidth * 1.15, segments);
  const innerR = sampleHalf(wInner, h, segments);

  const shape = new Shape();
  shape.moveTo(wOuter, baseY);
  for (let i = 0; i < outerR.length; i++) shape.lineTo(outerR[i].x, outerR[i].y);
  for (let i = outerR.length - 2; i >= 0; i--) shape.lineTo(-outerR[i].x, outerR[i].y);
  shape.lineTo(-wOuter, baseY);
  shape.lineTo(-wInner, baseY);
  for (let i = 0; i < innerR.length; i++) shape.lineTo(-innerR[i].x, innerR[i].y);
  for (let i = innerR.length - 2; i >= 0; i--) shape.lineTo(innerR[i].x, innerR[i].y);
  shape.lineTo(wInner, baseY);
  shape.closePath();

  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 1
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Pointed gothic lancet stained-glass infill panel matching a pointed arch opening. */
function buildLancetPanelGeometry(halfSpan, baseY, springY, apexY, segments = 10) {
  const h = Math.max(0.05, apexY - springY);
  const w = Math.max(0.04, halfSpan);
  const R = (w * w + h * h) / (2 * w);
  const cx = -(R - w);
  const maxTheta = Math.atan2(h, R - w);

  const shape = new Shape();
  shape.moveTo(w, baseY);
  for (let i = 0; i <= segments; i++) {
    const th = (i / segments) * maxTheta;
    shape.lineTo(cx + Math.cos(th) * R, springY + Math.sin(th) * R);
  }
  for (let i = segments - 1; i >= 0; i--) {
    const th = (i / segments) * maxTheta;
    shape.lineTo(-(cx + Math.cos(th) * R), springY + Math.sin(th) * R);
  }
  shape.lineTo(-w, baseY);
  shape.closePath();

  const geo = new ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false });
  geo.translate(0, 0, -0.0125);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved flying buttress rib connecting outer buttress pier to inner main nave pier.
 * Built in local XY plane (x0,y0) -> (x1,y1) with graceful Gothic upward arch curve.
 */
function buildFlyingButtressGeometry(p0, p1, archLift, ribThick, depth, segments = 14) {
  const topPts = [];
  const botPts = [];
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const horizLen = Math.hypot(dx, dz);

  // Build in 2D along horizontal span s in [0..horizLen] and y, then rotate into 3D!
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const s = t * horizLen;
    // Quadratic bezier bow upward like a true gothic flyer
    const bow = Math.sin(t * Math.PI) * archLift;
    const yMid = p0.y + dy * t + bow;
    // Slightly straighter top coping, deeper arched soffit underside
    const halfH = ribThick * (0.45 + 0.25 * (1.0 - Math.sin(t * Math.PI)));
    topPts.push(new Vector2(s, yMid + halfH));
    botPts.push(new Vector2(s, yMid - halfH));
  }

  const shape = new Shape();
  shape.moveTo(topPts[0].x, topPts[0].y);
  for (let i = 1; i < topPts.length; i++) shape.lineTo(topPts[i].x, topPts[i].y);
  for (let i = botPts.length - 1; i >= 0; i--) shape.lineTo(botPts[i].x, botPts[i].y);
  shape.closePath();

  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.010,
    bevelSegments: 1
  });
  geo.translate(0, 0, -depth * 0.5);

  const yaw = -Math.atan2(dz, dx);
  geo.rotateY(yaw);
  geo.translate(p0.x, 0, p0.z);
  geo.computeVertexNormals();
  return geo;
}

/** Tapered Gothic pinnacle spire with sharp 4-sided pyramid profile. */
function buildPinnacleSpireGeometry(baseRadius, height) {
  const geo = new CylinderGeometry(0.012, baseRadius, height, 4, 1, false);
  geo.rotateY(Math.PI * 0.25);
  geo.translate(0, height * 0.5, 0);
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (flat !== geo) geo.dispose();
  flat.computeVertexNormals();
  return flat;
}

/** Triangular stained-glass infill for the top of the front gable. */
function buildTrianglePanelGeometry(halfWidth, height) {
  const shape = new Shape();
  shape.moveTo(-halfWidth, 0);
  shape.lineTo(halfWidth, 0);
  shape.lineTo(0, height);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, { depth: 0.024, bevelEnabled: false });
  geo.translate(0, 0, -0.012);
  geo.computeVertexNormals();
  return geo;
}

/** Steep triangular Gothic gable bargeboard frame (inverted V). */
function buildGableFrameGeometry(halfWidth, height, ribThick, depth) {
  const shape = new Shape();
  const hyp = Math.hypot(halfWidth, height);
  const nx = (height / hyp) * ribThick;
  const ny = (halfWidth / hyp) * ribThick;

  shape.moveTo(-halfWidth - nx, -ny * 0.2);
  shape.lineTo(0, height + ribThick * 1.35);
  shape.lineTo(halfWidth + nx, -ny * 0.2);
  shape.lineTo(halfWidth - nx * 0.2, -ny * 0.5);
  shape.lineTo(0, height - ribThick * 0.2);
  shape.lineTo(-halfWidth + nx * 0.2, -ny * 0.5);
  shape.closePath();

  const geo = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.014,
    bevelSegments: 1
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/* -------------------------------------------------------------------------- */
/* Complete Cathedral Assembly & Choreography Specs                           */
/* -------------------------------------------------------------------------- */

/**
 * Build all discrete 3D cathedral pieces with exact rest transforms and
 * tailored slow-motion shatter kinematics.
 *
 * Each piece:
 *   { geo, matType: 'frame'|'stainedL'|'stainedR'|'stainedC'|'rose',
 *     restPos, restRot, shatterGroup, shatterDelay, shatterVel, shatterAngVel,
 *     tiltAxis, tiltRate, pivotY }
 */
export function buildCathedralPieces() {
  const pieces = [];
  const rand = createRng('prism-cathedral-arch-v1');

  const add = ({
    geo,
    matType = 'frame',
    pos = [0, 0, 0],
    rot = [0, 0, 0],
    shatterGroup = 'lower',
    shatterDelay = 0.0,
    shatterVel = [0, 0.8, 0],
    shatterAngVel = [0, 0, 0],
    tiltDir = 0,
    tiltSpeed = 0
  }) => {
    pieces.push({
      geo,
      matType,
      restPos: new Vector3(pos[0], pos[1], pos[2]),
      restRot: new Vector3(rot[0], rot[1], rot[2]),
      shatterGroup,
      shatterDelay,
      shatterVel: new Vector3(shatterVel[0], shatterVel[1], shatterVel[2]),
      shatterAngVel: new Vector3(shatterAngVel[0], shatterAngVel[1], shatterAngVel[2]),
      tiltDir,
      tiltSpeed
    });
  };

  const zF = 0.76;
  const zB = -0.76;

  /* ======================================================================== */
  /* A. CENTRAL FRONT PORTAL ARCHWAY & TRIFORIUM (frames the centre dummy!)   */
  /* ======================================================================== */
  // Primary molded pointed portal arch
  add({
    geo: buildPointedArchGeometry(0.64, 1.32, 2.26, 0.11, 0.22, 16),
    matType: 'frame',
    pos: [0, 0, zF],
    shatterGroup: 'lower',
    shatterDelay: 0.55,
    shatterVel: [0, -0.35, 0.75],
    shatterAngVel: [0.42, 0.0, 0.0]
  });
  // Secondary inner stepped arch molding
  add({
    geo: buildPointedArchGeometry(0.56, 1.30, 2.15, 0.055, 0.28, 14),
    matType: 'frame',
    pos: [0, 0, zF + 0.03],
    shatterGroup: 'lower',
    shatterDelay: 0.50,
    shatterVel: [0, -0.25, 0.95],
    shatterAngVel: [0.55, 0.05, 0.0]
  });

  // Triforium lancet arcade spandrels ABOVE the portal arch (baseY starts cleanly above dummy!)
  for (const s of [-1, 1]) {
    // Outer triforium lancet frame + glass (starts at y = 1.66 in world -> baseY = 1.44 + pos.y 0.22!)
    add({
      geo: buildPointedArchGeometry(0.15, 1.90, 2.52, 0.044, 0.13, 10, 1.56),
      matType: 'frame',
      pos: [s * 0.54, 0.22, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.10 + rand.random() * 0.12,
      shatterVel: [s * 1.45, 1.15, 0.65],
      shatterAngVel: [0.4, s * 0.8, -s * 0.9]
    });
    add({
      geo: buildLancetPanelGeometry(0.14, 1.56, 1.90, 2.50, 8),
      matType: 'stainedC',
      pos: [s * 0.54, 0.22, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.08 + rand.random() * 0.10,
      shatterVel: [s * 1.65, 1.35, 0.85],
      shatterAngVel: [0.6, s * 0.9, -s * 1.1]
    });

    // Inner higher triforium mini-lancet tucking cleanly ABOVE portal apex (y = 2.08..2.72)
    add({
      geo: buildPointedArchGeometry(0.12, 2.12, 2.52, 0.036, 0.12, 8, 1.96),
      matType: 'frame',
      pos: [s * 0.26, 0.20, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.06 + rand.random() * 0.10,
      shatterVel: [s * 1.10, 1.30, 0.90],
      shatterAngVel: [0.5, s * 0.7, -s * 0.8]
    });
    add({
      geo: buildLancetPanelGeometry(0.11, 1.96, 2.12, 2.50, 8),
      matType: 'stainedC',
      pos: [s * 0.26, 0.20, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.05,
      shatterVel: [s * 1.25, 1.45, 1.05],
      shatterAngVel: [0.7, s * 1.1, -s * 0.8]
    });
  }

  /* ======================================================================== */
  /* B. FRONT MAIN NAVE PIERS, LANCETS & TWIN PINNACLES (x = +-1.06)          */
  /* ======================================================================== */
  for (const s of [-1, 1]) {
    const stainedMat = s < 0 ? 'stainedL' : 'stainedR';

    // Narrow vertical gothic lancet bay between portal (0.64) and main pier (1.06)
    add({
      geo: buildPointedArchGeometry(0.16, 1.18, 1.56, 0.055, 0.16, 10),
      matType: 'frame',
      pos: [s * 0.84, 0, zF],
      shatterGroup: 'lower',
      shatterDelay: 0.42,
      shatterVel: [s * 1.05, 0.35, 0.65],
      shatterAngVel: [0.25, s * 0.45, -s * 0.65]
    });
    add({
      geo: buildLancetPanelGeometry(0.15, 0.06, 1.18, 1.54, 8),
      matType: 'stainedC',
      pos: [s * 0.84, 0, zF],
      shatterGroup: 'lower',
      shatterDelay: 0.38,
      shatterVel: [s * 1.30, 0.55, 0.85],
      shatterAngVel: [0.35, s * 0.65, -s * 0.85]
    });

    // Upper lancet window above it (y = 1.55..2.88)
    add({
      geo: buildPointedArchGeometry(0.16, 0.92, 1.32, 0.050, 0.16, 10),
      matType: 'frame',
      pos: [s * 0.84, 1.56, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.16,
      shatterVel: [s * 1.65, 1.30, 0.72],
      shatterAngVel: [0.45, s * 0.75, -s * 0.95]
    });
    add({
      geo: buildLancetPanelGeometry(0.15, 0.04, 0.92, 1.30, 8),
      matType: 'stainedC',
      pos: [s * 0.84, 1.56, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.14,
      shatterVel: [s * 1.85, 1.45, 0.92],
      shatterAngVel: [0.60, s * 0.85, -s * 1.10]
    });

    // Main vertical pier shaft (lower half y=0..1.55)
    const lowerPier = new BoxGeometry(0.20, 1.58, 0.24);
    lowerPier.translate(0, 0.79, 0);
    add({
      geo: lowerPier,
      matType: 'frame',
      pos: [s * 1.08, 0, zF],
      shatterGroup: 'lower',
      shatterDelay: 0.45,
      shatterVel: [s * 0.95, 0.15, 0.45],
      shatterAngVel: [0.15, 0, -s * 0.55]
    });

    // Projecting front lower buttress niche with vibrant stained glass (very visible in f16!)
    const nicheCol = new BoxGeometry(0.22, 1.36, 0.22);
    nicheCol.translate(0, 0.68, 0);
    add({
      geo: nicheCol,
      matType: 'frame',
      pos: [s * 1.12, 0, zF + 0.14],
      shatterGroup: 'lower',
      shatterDelay: 0.48,
      shatterVel: [s * 1.15, 0.18, 0.70],
      shatterAngVel: [0.22, s * 0.3, -s * 0.72]
    });
    const nicheGlass = new PlaneGeometry(0.16, 1.18);
    nicheGlass.translate(0, 0.65, 0.125);
    add({
      geo: nicheGlass,
      matType: stainedMat,
      pos: [s * 1.12, 0, zF + 0.14],
      shatterGroup: 'lower',
      shatterDelay: 0.44,
      shatterVel: [s * 1.35, 0.32, 0.95],
      shatterAngVel: [0.35, s * 0.5, -s * 0.85]
    });
    // Pointed miniature gablet cap on the front buttress niche
    add({
      geo: buildPinnacleSpireGeometry(0.15, 0.46),
      matType: 'frame',
      pos: [s * 1.12, 1.36, zF + 0.14],
      shatterGroup: 'lower',
      shatterDelay: 0.40,
      shatterVel: [s * 1.30, 0.72, 0.85],
      shatterAngVel: [0.40, s * 0.6, -s * 0.9]
    });

    // Main pier upper shaft (y = 1.56..3.15)
    const upperPier = new BoxGeometry(0.18, 1.60, 0.22);
    upperPier.translate(0, 0.80, 0);
    add({
      geo: upperPier,
      matType: 'frame',
      pos: [s * 1.08, 1.56, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.14,
      shatterVel: [s * 1.75, 1.35, 0.60],
      shatterAngVel: [0.30, s * 0.6, -s * 0.95]
    });
    // Pier capital collar at y = 3.16
    const capCollar = new BoxGeometry(0.28, 0.10, 0.30);
    add({
      geo: capCollar,
      matType: 'frame',
      pos: [s * 1.08, 3.16, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.08,
      shatterVel: [s * 1.95, 1.80, 0.75],
      shatterAngVel: [0.5, s * 0.8, -s * 1.2]
    });

    // TWIN MAIN NAVE PINNACLE SPIRES (y = 3.20..4.34)
    add({
      geo: buildPinnacleSpireGeometry(0.16, 1.14),
      matType: 'frame',
      pos: [s * 1.08, 3.20, zF],
      shatterGroup: 'upper',
      shatterDelay: 0.04,
      shatterVel: [s * 2.15, 2.25, 0.65],
      shatterAngVel: [0.45, s * 0.7, -s * 1.35]
    });

    // Secondary inner flanking spirelets (x = +-0.76, y = 3.10..3.96)
    add({
      geo: buildPinnacleSpireGeometry(0.11, 0.86),
      matType: 'frame',
      pos: [s * 0.76, 3.10, zF + 0.04],
      shatterGroup: 'upper',
      shatterDelay: 0.02,
      shatterVel: [s * 1.65, 2.40, 0.90],
      shatterAngVel: [0.65, s * 0.8, -s * 1.45]
    });
  }

  /* ======================================================================== */
  /* C. HERO ROSE WINDOW & STEEP CROCKETED GABLE (y = 2.55..4.70)             */
  /* ======================================================================== */
  // 1. Hero Rose Window circular stained-glass disc (floats gently during shatter f23..f29!)
  add({
    geo: new CircleGeometry(ROSE_RADIUS, 48),
    matType: 'rose',
    pos: [ROSE_CENTER.x, ROSE_CENTER.y, ROSE_CENTER.z],
    shatterGroup: 'rose',
    shatterDelay: 0.25,
    shatterVel: [0, 0.14, 0.10],
    shatterAngVel: [0.04, 0.08, 0.05]
  });
  // 2. 3D Molded silver-white circular Rose Window outer ring
  add({
    geo: new TorusGeometry(ROSE_RADIUS + 0.02, 0.058, 10, 40),
    matType: 'frame',
    pos: [ROSE_CENTER.x, ROSE_CENTER.y, ROSE_CENTER.z],
    shatterGroup: 'rose',
    shatterDelay: 0.25,
    shatterVel: [0, 0.14, 0.10],
    shatterAngVel: [0.04, 0.08, 0.05]
  });
  // 3. 3D Inner oculus ring
  add({
    geo: new TorusGeometry(0.16, 0.026, 8, 24),
    matType: 'frame',
    pos: [ROSE_CENTER.x, ROSE_CENTER.y, ROSE_CENTER.z + 0.015],
    shatterGroup: 'rose',
    shatterDelay: 0.25,
    shatterVel: [0, 0.14, 0.10],
    shatterAngVel: [0.04, 0.08, 0.05]
  });

  // Overarching pointed hood arch framing the Rose Window
  add({
    geo: buildPointedArchGeometry(0.79, 0.72, 1.66, 0.075, 0.18, 16),
    matType: 'frame',
    pos: [0, 2.50, zF],
    shatterGroup: 'upper',
    shatterDelay: 0.06,
    shatterVel: [0, 2.15, 0.75],
    shatterAngVel: [0.55, 0.25, 0.35]
  });

  // Main steep triangular Gothic gable frame (y = 3.06 -> peak 4.56)
  add({
    geo: buildGableFrameGeometry(1.08, 1.50, 0.10, 0.20),
    matType: 'frame',
    pos: [0, 3.06, zF + 0.02],
    shatterGroup: 'upper',
    shatterDelay: 0.00,
    shatterVel: [0, 2.65, 0.55],
    shatterAngVel: [0.45, 0.18, 0.25]
  });

  // Vibrant violet-magenta stained-glass triangle inside the upper gable peak!
  add({
    geo: buildTrianglePanelGeometry(0.42, 0.62),
    matType: 'stainedL',
    pos: [0, 3.88, zF + 0.01],
    shatterGroup: 'upper',
    shatterDelay: 0.00,
    shatterVel: [0, 2.85, 0.85],
    shatterAngVel: [0.75, 0.45, 0.55]
  });

  // Gothic finial cross at the apex (y = 4.56..4.74)
  const crossV = new BoxGeometry(0.065, 0.28, 0.065);
  crossV.translate(0, 0.14, 0);
  add({
    geo: crossV,
    matType: 'frame',
    pos: [0, 4.54, zF + 0.02],
    shatterGroup: 'upper',
    shatterDelay: 0.0,
    shatterVel: [0, 3.10, 0.40],
    shatterAngVel: [0.8, 0.6, 0.9]
  });
  const crossH = new BoxGeometry(0.20, 0.06, 0.065);
  add({
    geo: crossH,
    matType: 'frame',
    pos: [0, 4.70, zF + 0.02],
    shatterGroup: 'upper',
    shatterDelay: 0.0,
    shatterVel: [0, 3.15, 0.40],
    shatterAngVel: [0.8, 0.6, 0.9]
  });

  // 5 crisp Gothic crocket teeth stepping up BOTH gable edges!
  for (const s of [-1, 1]) {
    for (let k = 0; k < 5; k++) {
      const f = (k + 0.7) / 5.4;
      const cx = s * (1.08 * (1.0 - f) + 0.06);
      const cy = 3.08 + 1.50 * f + 0.06;
      const crocket = new BoxGeometry(0.085, 0.14, 0.09);
      add({
        geo: crocket,
        matType: 'frame',
        pos: [cx, cy, zF + 0.02],
        rot: [0, 0, -s * 0.52],
        shatterGroup: 'upper',
        shatterDelay: 0.02 + k * 0.015,
        shatterVel: [s * (1.5 + k * 0.18), 2.3 + k * 0.16, 0.65],
        shatterAngVel: [0.7, s * 0.9, -s * 1.3]
      });
    }
  }

  /* ======================================================================== */
  /* D. OUTER FLYING BUTTRESS TOWERS & DOUBLE-TIER FLYERS (x = +-2.30)        */
  /* Iconic outer wings that tilt/split outward during shatter f25..f29!      */
  /* ======================================================================== */
  for (const s of [-1, 1]) {
    const stainedMat = s < 0 ? 'stainedL' : 'stainedR';
    const ox = s * 2.30;
    const oz = 0.22;

    // 1. Lower outer buttress pier base (y = 0..1.32) with bold stained-glass front!
    const basePier = new BoxGeometry(0.36, 1.32, 0.34);
    basePier.translate(0, 0.66, 0);
    add({
      geo: basePier,
      matType: 'frame',
      pos: [ox, 0, oz],
      shatterGroup: 'outer_base',
      shatterDelay: 0.44,
      shatterVel: [s * 0.55, 0.04, 0.12],
      tiltDir: s,
      tiltSpeed: 0.48
    });
    // Front stained-glass inlay on lower buttress pier
    const baseGlass = new PlaneGeometry(0.24, 1.12);
    baseGlass.translate(0, 0.64, 0.18);
    add({
      geo: baseGlass,
      matType: stainedMat,
      pos: [ox, 0, oz],
      shatterGroup: 'outer_base',
      shatterDelay: 0.44,
      shatterVel: [s * 0.55, 0.04, 0.12],
      tiltDir: s,
      tiltSpeed: 0.48
    });
    // Flared molded capital cornice collar at y = 1.32
    const collar = new BoxGeometry(0.46, 0.10, 0.44);
    collar.translate(0, 1.32, 0);
    add({
      geo: collar,
      matType: 'frame',
      pos: [ox, 0, oz],
      shatterGroup: 'outer_base',
      shatterDelay: 0.44,
      shatterVel: [s * 0.55, 0.04, 0.12],
      tiltDir: s,
      tiltSpeed: 0.48
    });

    // 2. Upper outer buttress turret + tall spire (y = 1.36..3.36) — breaks & tilts outward cleanly!
    const upperShaft = new BoxGeometry(0.28, 0.86, 0.28);
    upperShaft.translate(0, 0.43, 0);
    add({
      geo: upperShaft,
      matType: 'frame',
      pos: [ox, 1.36, oz],
      shatterGroup: 'outer_top',
      shatterDelay: 0.26,
      shatterVel: [s * 1.25, 0.35, 0.15],
      tiltDir: s,
      tiltSpeed: 0.82
    });
    const upperGlass = buildLancetPanelGeometry(0.10, 0.08, 0.52, 0.78, 8);
    upperGlass.translate(0, 0, 0.15);
    add({
      geo: upperGlass,
      matType: stainedMat,
      pos: [ox, 1.36, oz],
      shatterGroup: 'outer_top',
      shatterDelay: 0.26,
      shatterVel: [s * 1.25, 0.35, 0.15],
      tiltDir: s,
      tiltSpeed: 0.82
    });
    // Tall slender outer Gothic spire (y = 2.22..3.38)
    add({
      geo: buildPinnacleSpireGeometry(0.18, 1.16),
      matType: 'frame',
      pos: [ox, 2.22, oz],
      shatterGroup: 'outer_top',
      shatterDelay: 0.20,
      shatterVel: [s * 1.55, 0.65, 0.18],
      tiltDir: s,
      tiltSpeed: 0.96
    });

    // 3. DOUBLE-TIER FLYING BUTTRESS ARCHES (graceful authentic Gothic sweep!)
    const lowerFlyer = buildFlyingButtressGeometry(
      new Vector3(s * 2.16, 1.26, oz),
      new Vector3(s * 1.08, 2.16, zF - 0.12),
      0.20,
      0.12,
      0.15,
      14
    );
    add({
      geo: lowerFlyer,
      matType: 'frame',
      pos: [0, 0, 0],
      shatterGroup: 'outer_base',
      shatterDelay: 0.38,
      shatterVel: [s * 0.82, 0.14, 0.18],
      tiltDir: s,
      tiltSpeed: 0.48
    });

    const upperFlyer = buildFlyingButtressGeometry(
      new Vector3(s * 2.16, 1.88, oz),
      new Vector3(s * 1.08, 2.86, zF - 0.12),
      0.22,
      0.11,
      0.14,
      14
    );
    add({
      geo: upperFlyer,
      matType: 'frame',
      pos: [0, 0, 0],
      shatterGroup: 'outer_top',
      shatterDelay: 0.24,
      shatterVel: [s * 1.22, 0.56, 0.22],
      tiltDir: s,
      tiltSpeed: 0.74
    });

    // Slender Gothic vertical strut connecting lower & upper flyers
    const strut = new BoxGeometry(0.06, 0.66, 0.08);
    add({
      geo: strut,
      matType: 'frame',
      pos: [s * 1.62, 2.12, (oz + zF - 0.12) * 0.5],
      shatterGroup: 'outer_top',
      shatterDelay: 0.24,
      shatterVel: [s * 1.38, 0.64, 0.28],
      tiltDir: s,
      tiltSpeed: 0.88
    });
  }

  /* ======================================================================== */
  /* E. REAR & SIDE 3D SANCTUARY BAY (gives rich 3D depth around dummy!)      */
  /* ======================================================================== */
  // Rear pointed arch (open behind dummy!)
  add({
    geo: buildPointedArchGeometry(0.68, 1.32, 2.26, 0.10, 0.18, 14),
    matType: 'frame',
    pos: [0, 0, zB],
    shatterGroup: 'lower',
    shatterDelay: 0.52,
    shatterVel: [0, 0.25, -1.15],
    shatterAngVel: [-0.45, 0, 0]
  });

  // Rear twin piers & rear pinnacles + side pointed arches connecting front <-> back
  for (const s of [-1, 1]) {
    const rearPier = new BoxGeometry(0.18, 3.05, 0.20);
    rearPier.translate(0, 1.525, 0);
    add({
      geo: rearPier,
      matType: 'frame',
      pos: [s * 1.04, 0, zB],
      shatterGroup: 'lower',
      shatterDelay: 0.42,
      shatterVel: [s * 1.05, 0.35, -0.95],
      shatterAngVel: [-0.30, s * 0.45, -s * 0.60]
    });
    add({
      geo: buildPinnacleSpireGeometry(0.14, 0.96),
      matType: 'frame',
      pos: [s * 1.04, 3.05, zB],
      shatterGroup: 'upper',
      shatterDelay: 0.10,
      shatterVel: [s * 1.85, 2.05, -0.95],
      shatterAngVel: [-0.55, s * 0.75, -s * 1.1]
    });

    // Side pointed arch rib spanning zB -> zF (rotated 90 deg around Y)
    add({
      geo: buildPointedArchGeometry(0.72, 1.35, 2.38, 0.09, 0.15, 12),
      matType: 'frame',
      pos: [s * 1.04, 0, 0],
      rot: [0, Math.PI * 0.5, 0],
      shatterGroup: 'lower',
      shatterDelay: 0.40,
      shatterVel: [s * 1.35, 0.45, -0.10],
      shatterAngVel: [0.15, s * 0.35, -s * 0.75]
    });

    // Translucent stained-glass lancet on side walls (between z=-0.65 and z=+0.65, upper half)
    add({
      geo: buildLancetPanelGeometry(0.66, 1.30, 1.48, 2.32, 10),
      matType: 'stainedC',
      pos: [s * 1.04, 0, 0],
      rot: [0, Math.PI * 0.5, 0],
      shatterGroup: 'upper',
      shatterDelay: 0.18,
      shatterVel: [s * 1.95, 1.25, -0.12],
      shatterAngVel: [0.40, s * 0.75, -s * 1.15]
    });
  }

  return pieces;
}

/* -------------------------------------------------------------------------- */
/* Blender GLB Cathedral Piece Extractor & Choreography Builder               */
/* -------------------------------------------------------------------------- */

const ROLE_TO_MAT = {
  frame: 'frame',
  roseLead: 'roseTracery',
  glassL: 'stainedL',
  glassR: 'stainedR',
  glassC: 'stainedC',
  rose: 'rose'
};

const GROUP_MAP = {
  lower: 'lower',
  upper: 'upper',
  rose: 'rose',
  outerBase: 'outer_base',
  outerTop: 'outer_top'
};

/**
 * Build discrete cathedral piece specs from the preloaded Blender GLB
 * (`public/models/prism/cathedral.glb`), keeping the exact same piece/slot/shatter
 * contract as `buildCathedralPieces()` plus per-piece fly-in assembly slots and
 * coherent wing/rose shatter pivots.
 *
 * Piece naming encoded by blender/build_cathedral.py:
 *   `<role>_<group>_<part>_<index>`
 *   - role:  frame | glassL | glassR | glassC | rose
 *   - group: lower | upper | rose | outerBase | outerTop
 *
 * Returns null if GLTF is unavailable or empty so PrismAbility falls back
 * seamlessly to the procedural `buildCathedralPieces()`.
 */
export function prepareCathedralPiecesFromGLTF(gltf) {
  if (!gltf?.scene) return null;

  gltf.scene.updateMatrixWorld(true);
  const rand = createRng('prism-cathedral-glb-v1');
  const pieces = [];

  const worldPos = new Vector3();
  const worldQuat = new Quaternion();
  const worldScale = new Vector3();
  const normTmp = new Vector3();

  gltf.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;

    const geo = obj.geometry.clone();
    const posAttr = geo.attributes.position;
    if (!posAttr || posAttr.count === 0) {
      geo.dispose();
      return;
    }

    obj.matrixWorld.decompose(worldPos, worldQuat, worldScale);

    // Bake non-identity rotation/scale into local geometry so restRot stays clean (0,0,0)
    const hasRot = Math.abs(worldQuat.x) + Math.abs(worldQuat.y) + Math.abs(worldQuat.z) > 1e-4;
    const hasScale =
      Math.abs(worldScale.x - 1) + Math.abs(worldScale.y - 1) + Math.abs(worldScale.z - 1) > 1e-4;
    if (hasRot) {
      geo.applyQuaternion(worldQuat);
    }
    if (hasScale) {
      geo.scale(worldScale.x, worldScale.y, worldScale.z);
    }

    if (!geo.attributes.normal) {
      geo.computeVertexNormals();
    } else {
      const nAttr = geo.attributes.normal;
      for (let i = 0; i < nAttr.count; i++) {
        normTmp.fromBufferAttribute(nAttr, i);
        if (normTmp.lengthSq() < 1e-8 || !Number.isFinite(normTmp.x)) {
          nAttr.setXYZ(i, 0, 1, 0);
        } else {
          normTmp.normalize();
          nAttr.setXYZ(i, normTmp.x, normTmp.y, normTmp.z);
        }
      }
      nAttr.needsUpdate = true;
    }

    if (!geo.attributes.uv) {
      const uvs = new Float32Array(posAttr.count * 2);
      uvs.fill(0.5);
      geo.setAttribute('uv', new BufferAttribute(uvs, 2));
    }

    // Parse role & shatterGroup from piece name: <role>_<group>_<part>_<index>
    const tokens = (obj.name || '').split('_');
    const roleToken = tokens[0] || 'frame';
    const groupToken = tokens[1] || '';
    const partToken = tokens[2] || '';

    let matType = ROLE_TO_MAT[roleToken] ?? null;
    if (!matType) {
      const lowerName = (obj.name || '').toLowerCase();
      if (lowerName.includes('roselead')) matType = 'roseTracery';
      else if (lowerName.includes('rose')) matType = 'rose';
      else if (lowerName.includes('glassl')) matType = 'stainedL';
      else if (lowerName.includes('glassr')) matType = 'stainedR';
      else if (lowerName.includes('glass')) matType = 'stainedC';
      else matType = 'frame';
    }

    let shatterGroup = GROUP_MAP[groupToken] ?? null;
    if (!shatterGroup) {
      if (matType === 'rose') shatterGroup = 'rose';
      else if (Math.abs(worldPos.x) > 1.45) shatterGroup = worldPos.y > 1.45 ? 'outer_top' : 'outer_base';
      else shatterGroup = worldPos.y > 1.75 ? 'upper' : 'lower';
    }

    const restPos = worldPos.clone();
    const restRot = new Vector3(0, 0, 0);
    const side = restPos.x < -0.02 ? -1 : restPos.x > 0.02 ? 1 : (rand.random() < 0.5 ? -1 : 1);
    const hNorm = Math.min(1, Math.max(0, restPos.y / 5.05));

    // ---- Fly-in assembly choreography (synced to bottom-up build sweep f07..f13) ----
    const radialXZ = new Vector3(restPos.x, 0, restPos.z);
    const rLen = radialXZ.length();
    if (rLen > 0.05) {
      radialXZ.divideScalar(rLen);
    } else {
      const a = rand.random() * Math.PI * 2;
      radialXZ.set(Math.cos(a), 0, Math.sin(a));
    }
    const swirlDir = new Vector3(-radialXZ.z, 0, radialXZ.x);
    const flyDist = 0.52 + rand.random() * 0.58 + (shatterGroup === 'outer_top' || shatterGroup === 'upper' ? 0.25 : 0.0);
    const flyStartPos = new Vector3(
      restPos.x + radialXZ.x * flyDist + swirlDir.x * side * (0.28 + rand.random() * 0.28),
      Math.max(0.05, restPos.y - (0.30 + rand.random() * 0.42)),
      restPos.z + radialXZ.z * flyDist + swirlDir.z * side * (0.24 + rand.random() * 0.24)
    );
    const flyStartRot = new Vector3(
      (rand.random() - 0.5) * 0.65,
      (rand.random() - 0.5) * 0.85,
      -side * (0.18 + rand.random() * 0.42)
    );
    const assembleStart = 0.98 + Math.pow(hNorm, 0.92) * 0.48 + rand.random() * 0.06;
    const assembleDur = 0.24 + rand.random() * 0.10;

    // ---- Tailored slow-motion shatter kinematics ----
    let shatterDelay = 0.0;
    let shatterVel = new Vector3(0, 0.8, 0);
    let shatterAngVel = new Vector3(0, 0, 0);
    let tiltDir = 0;
    let tiltSpeed = 0;
    let pivotPos = null;
    let fracturePush = new Vector3(0, 0, 0);

    if (shatterGroup === 'rose') {
      // Coherent floating 3D Rose Window (disc + molded rings + 12 spokes + 12 petals + 12 eyelets)
      pivotPos = ROSE_CENTER.clone();
      shatterDelay = 0.24;
      shatterVel.set(0, 0.14, 0.10);
      shatterAngVel.set(0.04, 0.08, 0.05);
      if (partToken === 'outerEyelet') {
        const fromC = restPos.clone().sub(ROSE_CENTER);
        fromC.z = 0;
        if (fromC.lengthSq() > 1e-5) fromC.normalize().multiplyScalar(0.06);
        fracturePush.copy(fromC);
      }
    } else if (shatterGroup === 'outer_base') {
      // Lower outer buttress piers & lower flying buttress voussoirs hinge outward from base plinth
      pivotPos = new Vector3(side * 2.24, 0.0, 0.22);
      const isFlyer = partToken.startsWith('flyer');
      shatterDelay = (isFlyer ? 0.36 : 0.43) + rand.random() * 0.05;
      shatterVel.set(side * (0.52 + rand.random() * 0.14), 0.04 + rand.random() * 0.06, 0.12 + rand.random() * 0.06);
      tiltDir = side;
      tiltSpeed = 0.46 + (isFlyer ? 0.06 : 0.0) + rand.random() * 0.05;
      fracturePush.set(side * (isFlyer ? 0.16 : 0.05), isFlyer ? 0.08 : 0.02, 0.04 * (rand.random() - 0.5));
    } else if (shatterGroup === 'outer_top') {
      // Upper outer tabernacle, upper flyers & crocketed outer spires break at cornice & tilt outward!
      pivotPos = new Vector3(side * 2.24, 1.38, 0.22);
      const isSpire = partToken.includes('Pinnacle');
      shatterDelay = (isSpire ? 0.20 : 0.24) + rand.random() * 0.06;
      shatterVel.set(
        side * (1.18 + (isSpire ? 0.28 : 0.0) + rand.random() * 0.20),
        0.34 + (isSpire ? 0.24 : 0.08) + rand.random() * 0.14,
        0.15 + rand.random() * 0.08
      );
      tiltDir = side;
      tiltSpeed = (isSpire ? 0.90 : 0.76) + rand.random() * 0.10;
      fracturePush.set(side * (0.10 + rand.random() * 0.12), 0.10 + rand.random() * 0.12, 0.06 * (rand.random() - 0.5));
    } else if (shatterGroup === 'upper') {
      // Upper gable, crockets, finial cross, main pinnacles, inner spirelets & triforium burst radially!
      const fromRose = restPos.clone().sub(new Vector3(0, ROSE_CENTER.y - 0.25, 0.25));
      const d = Math.max(0.30, fromRose.length());
      fromRose.divideScalar(d);
      const upperFrac = Math.min(1, Math.max(0, (restPos.y - 2.0) / 3.0));
      const spd = 1.65 + upperFrac * 1.15 + rand.random() * 0.70;
      shatterDelay = (1.0 - upperFrac) * 0.16 + rand.random() * 0.06;
      shatterVel.set(
        fromRose.x * spd * 1.15 + side * 0.35,
        Math.max(0.75, fromRose.y * spd + 0.95 + upperFrac * 0.65),
        restPos.z >= 0 ? 0.55 + rand.random() * 0.45 : -0.75 - rand.random() * 0.45
      );
      shatterAngVel.set(
        (0.35 + rand.random() * 0.65) * (restPos.z >= 0 ? 1 : -1),
        side * (0.45 + rand.random() * 0.75),
        -side * (0.65 + rand.random() * 0.85)
      );
    } else {
      // Lower portal arch, colonnettes, front niches, lower piers & rear sanctuary collapse late (f27..f29+)
      const isRear = restPos.z < -0.20;
      const isPortal = partToken.startsWith('portal');
      shatterDelay = (isPortal ? 0.48 : 0.40) + rand.random() * 0.09;
      shatterVel.set(
        isPortal ? side * (0.35 + rand.random() * 0.30) : side * (0.95 + rand.random() * 0.45),
        isPortal ? -0.20 + rand.random() * 0.20 : 0.20 + rand.random() * 0.35,
        isRear ? -0.95 - rand.random() * 0.35 : 0.60 + rand.random() * 0.38
      );
      shatterAngVel.set(
        (isRear ? -0.35 : 0.38) + (rand.random() - 0.5) * 0.25,
        side * (0.25 + rand.random() * 0.45),
        -side * (0.45 + rand.random() * 0.55)
      );
    }

    pieces.push({
      name: obj.name,
      geo,
      matType,
      restPos,
      restRot,
      flyStartPos,
      flyStartRot,
      assembleStart,
      assembleDur,
      shatterGroup,
      shatterDelay,
      shatterVel,
      shatterAngVel,
      tiltDir,
      tiltSpeed,
      pivotPos,
      fracturePush
    });
  });

  if (pieces.length === 0) return null;
  return pieces;
}

/* -------------------------------------------------------------------------- */
/* Merged Cathedral Builder (198 pieces -> 4 draw calls, cached across pool)  */
/* -------------------------------------------------------------------------- */

const _mergedCathedralCache = new WeakMap();
let _mergedProceduralCache = null;

function mergePieceBucket(entries, includePaletteMode) {
  if (entries.length === 0) return null;

  let totalVerts = 0;
  let totalIndices = 0;

  for (let e = 0; e < entries.length; e++) {
    const geo = entries[e].piece.geo;
    const pos = geo.attributes.position;
    if (!pos || pos.count === 0) continue;
    totalVerts += pos.count;
    totalIndices += geo.index ? geo.index.count : pos.count;
  }
  if (totalVerts === 0) return null;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const pieceIds = new Float32Array(totalVerts);
  const paletteModes = includePaletteMode ? new Float32Array(totalVerts) : null;
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (let e = 0; e < entries.length; e++) {
    const { piece, pieceId, paletteMode } = entries[e];
    const geo = piece.geo;
    const pos = geo.attributes.position;
    if (!pos || pos.count === 0) continue;

    const count = pos.count;
    const nrm = geo.attributes.normal;
    const uv = geo.attributes.uv;

    for (let i = 0; i < count; i++) {
      const o3 = (vOffset + i) * 3;
      const o2 = (vOffset + i) * 2;
      positions[o3 + 0] = pos.getX(i);
      positions[o3 + 1] = pos.getY(i);
      positions[o3 + 2] = pos.getZ(i);

      if (nrm) {
        normals[o3 + 0] = nrm.getX(i);
        normals[o3 + 1] = nrm.getY(i);
        normals[o3 + 2] = nrm.getZ(i);
      } else {
        normals[o3 + 0] = 0;
        normals[o3 + 1] = 1;
        normals[o3 + 2] = 0;
      }

      if (uv) {
        uvs[o2 + 0] = uv.getX(i);
        uvs[o2 + 1] = uv.getY(i);
      } else {
        uvs[o2 + 0] = 0.5;
        uvs[o2 + 1] = 0.5;
      }

      pieceIds[vOffset + i] = pieceId;
      if (paletteModes) paletteModes[vOffset + i] = paletteMode;
    }

    if (geo.index) {
      const srcIdx = geo.index;
      for (let i = 0; i < srcIdx.count; i++) {
        indices[iOffset++] = srcIdx.getX(i) + vOffset;
      }
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset++] = vOffset + i;
      }
    }

    vOffset += count;
  }

  const merged = new BufferGeometry();
  merged.setAttribute('position', new BufferAttribute(positions, 3));
  merged.setAttribute('normal', new BufferAttribute(normals, 3));
  merged.setAttribute('uv', new BufferAttribute(uvs, 2));
  merged.setAttribute('aPieceId', new BufferAttribute(pieceIds, 1));
  if (paletteModes) {
    merged.setAttribute('aPaletteMode', new BufferAttribute(paletteModes, 1));
  }
  merged.setIndex(new BufferAttribute(indices, 1));
  merged.boundingSphere = new Sphere(new Vector3(0, 2.5, 0), 12);
  return merged;
}

/**
 * Merge all ~198 cathedral pieces into 4 static BufferGeometries (one per shader:
 * frame, stained glass [L/R/C combined via aPaletteMode], rose glass, rose tracery)
 * driven by a 256x2 per-piece transform texture in the vertex shader.
 *
 * Cached by GLTF reference so all pooled PrismAbility instances share the exact
 * same GPU buffers (4 geometries total instead of 4 * 198 = 792).
 */
export function buildMergedCathedralData(gltf) {
  if (gltf && _mergedCathedralCache.has(gltf)) {
    return _mergedCathedralCache.get(gltf);
  }
  if (!gltf && _mergedProceduralCache) {
    return _mergedProceduralCache;
  }

  const rawPieces = prepareCathedralPiecesFromGLTF(gltf) ?? buildCathedralPieces();
  const buckets = {
    frame: [],
    stained: [],
    rose: [],
    roseTracery: []
  };

  let allAssembledT = 0;
  const pieces = [];

  for (let i = 0; i < rawPieces.length; i++) {
    const sp = rawPieces[i];
    if (sp.flyStartPos && sp.assembleStart !== undefined) {
      const endT = sp.assembleStart + sp.assembleDur;
      if (endT > allAssembledT) allAssembledT = endT;
    }

    if (sp.matType === 'rose') {
      buckets.rose.push({ piece: sp, pieceId: i, paletteMode: 0 });
    } else if (sp.matType === 'roseTracery') {
      buckets.roseTracery.push({ piece: sp, pieceId: i, paletteMode: 0 });
    } else if (sp.matType === 'stainedL' || sp.matType === 'stainedR' || sp.matType === 'stainedC') {
      const mode = sp.matType === 'stainedL' ? 0 : sp.matType === 'stainedR' ? 1 : 2;
      buckets.stained.push({ piece: sp, pieceId: i, paletteMode: mode });
    } else {
      buckets.frame.push({ piece: sp, pieceId: i, paletteMode: 0 });
    }

    // Store lightweight animation metadata (without retaining per-piece geometry)
    pieces.push({
      name: sp.name,
      matType: sp.matType,
      restPos: sp.restPos,
      restRot: sp.restRot,
      flyStartPos: sp.flyStartPos ?? null,
      flyStartRot: sp.flyStartRot ?? null,
      assembleStart: sp.assembleStart ?? 0,
      assembleDur: sp.assembleDur ?? 0,
      shatterGroup: sp.shatterGroup,
      shatterDelay: sp.shatterDelay,
      shatterVel: sp.shatterVel,
      shatterAngVel: sp.shatterAngVel,
      tiltDir: sp.tiltDir,
      tiltSpeed: sp.tiltSpeed,
      pivotPos: sp.pivotPos ?? null,
      fracturePush: sp.fracturePush ?? null
    });
  }

  const geometries = {
    frame: mergePieceBucket(buckets.frame, false),
    stained: mergePieceBucket(buckets.stained, true),
    rose: mergePieceBucket(buckets.rose, false),
    roseTracery: mergePieceBucket(buckets.roseTracery, false)
  };

  // Free the temporary individual cloned geometries immediately
  for (let i = 0; i < rawPieces.length; i++) {
    rawPieces[i].geo.dispose();
  }

  const data = { pieces, geometries, allAssembledT };
  if (gltf) _mergedCathedralCache.set(gltf, data);
  else _mergedProceduralCache = data;
  return data;
}

/**
 * Tight fan-sector geometry matching the exact UV space of PlaneGeometry(19.5, 9.8)
 * translated (0, 4.9, 0), trimming away empty bottom-left/bottom-right pixels that
 * the spectrum fan shader would otherwise discard.
 */
export function buildSpectrumFanGeometry(width = 19.5, height = 9.8, segments = 24) {
  const halfW = width * 0.5;
  const positions = new Float32Array((segments + 2) * 3);
  const uvs = new Float32Array((segments + 2) * 2);
  const indices = new Uint16Array(segments * 3);

  // Apex at bottom-center (0, 0, 0) -> uv (0.5, 0)
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.0;

  // Sweep a generous semi-ellipse covering r <= 1.12 in shader's iso space:
  // iso = ((uv.x - 0.5) * 2 * 1.65, uv.y) -> x_max = halfW / 1.65 * 1.12, y_max = height * 1.12
  // Clamp to the original quad bounds so every visible pixel is strictly inside!
  const rx = Math.min(halfW, (halfW / 1.65) * 1.10);
  const ry = height * 1.10;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI; // 0 (right) -> PI (left)
    const x = Math.cos(a) * rx;
    const y = Math.min(height, Math.sin(a) * ry);
    const vi = i + 1;
    positions[vi * 3 + 0] = x;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = 0;
    uvs[vi * 2 + 0] = x / width + 0.5;
    uvs[vi * 2 + 1] = y / height;
  }

  for (let i = 0; i < segments; i++) {
    indices[i * 3 + 0] = 0;
    indices[i * 3 + 1] = i + 1;
    indices[i * 3 + 2] = i + 2;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  geo.setIndex(new BufferAttribute(indices, 1));
  return geo;
}

/* -------------------------------------------------------------------------- */
/* Instanced Glass Shards (Orbit -> Spiral-In -> Cathedral -> Shatter!)       */
/* -------------------------------------------------------------------------- */

const SHARD_PALETTE = [
  new Color('#08c8ff'), // vivid electric cyan
  new Color('#1d7cff'), // royal sapphire blue
  new Color('#5e16f2'), // deep amethyst violet
  new Color('#9b20f5'), // rich violet-purple
  new Color('#e818a8'), // jewel rose-magenta
  new Color('#08b888'), // deep emerald-teal
  new Color('#3bb4ff')  // crystal prism blue
];

export function buildGlassShardSpecs(orbitCount = 92, shatterExtraCount = 135, cathedralPieces = null) {
  const rand = createRng('prism-shards-choreo-v2');
  const total = orbitCount + shatterExtraCount;
  const specs = [];

  // Optional target-slot pool derived directly from the Blender cathedral piece origins
  const slotPool = Array.isArray(cathedralPieces) && cathedralPieces.length > 0
    ? cathedralPieces.filter((p) => p.shatterGroup !== 'rose')
    : null;

  for (let i = 0; i < total; i++) {
    const isExtraShatter = i >= orbitCount;

    // Color bias: orbiting shards (crisp cyan + deep amethyst violet!)
    let colorIdx;
    if (!isExtraShatter) {
      const pick = rand.random();
      colorIdx = pick < 0.45 ? 0 : pick < 0.68 ? 1 : pick < 0.88 ? 2 : pick < 0.96 ? 3 : 6;
    } else {
      const pick = rand.random();
      colorIdx = pick < 0.38 ? 0 : pick < 0.56 ? 1 : pick < 0.74 ? 2 : pick < 0.86 ? 4 : pick < 0.94 ? 5 : 6;
    }
    const color = SHARD_PALETTE[colorIdx];

    // 1. Orbit ring starting slot (3 flat counter-rotating rings OUTSIDE inner rune ring, r 3.2..6.3 m)
    const ring = i % 3;
    const orbitRadius = ring === 0
      ? 3.25 + rand.random() * 0.95
      : ring === 1
        ? 4.35 + rand.random() * 1.05
        : 5.35 + rand.random() * 1.05;
    const orbitAngle = (i / orbitCount) * Math.PI * 2 * 3.0 + rand.random() * 0.48;
    const orbitDir = ring === 1 ? -1 : 1;
    const orbitSpeed = (ring === 0 ? 1.50 : ring === 1 ? 1.22 : 0.98) * orbitDir * (0.88 + rand.random() * 0.24);
    const orbitY = 0.08 + ring * 0.11 + rand.random() * 0.34;
    const orbitScaleX = 0.22 + rand.random() * 0.34;
    const orbitScaleY = 0.36 + rand.random() * 0.62;
    const orbitTilt = (rand.random() - 0.5) * 0.45;

    // 2. Target slot inside the cathedral (mapped to actual Blender pieces when available!)
    let slotPos;
    let slotYaw = 0;
    if (!isExtraShatter && slotPool && slotPool.length > 0) {
      const targetPiece = slotPool[Math.floor(rand.random() * slotPool.length)];
      slotPos = new Vector3(
        targetPiece.restPos.x + (rand.random() - 0.5) * 0.18,
        Math.max(0.15, targetPiece.restPos.y + (rand.random() - 0.5) * 0.22),
        targetPiece.restPos.z + (rand.random() - 0.5) * 0.16
      );
      slotYaw = Math.abs(targetPiece.restPos.z) < 0.35 && Math.abs(targetPiece.restPos.x) < 1.35 ? Math.PI * 0.5 : 0;
    } else {
      const region = rand.random();
      if (region < 0.28) {
        const side = rand.sign();
        slotPos = new Vector3(
          side * (2.28 + (rand.random() - 0.5) * 0.22),
          0.18 + rand.random() * 2.95,
          0.22 + (rand.random() - 0.5) * 0.24
        );
        slotYaw = 0;
      } else if (region < 0.62) {
        const side = rand.sign();
        slotPos = new Vector3(
          side * (0.66 + rand.random() * 0.48),
          0.20 + rand.random() * 3.45,
          0.74 + (rand.random() - 0.5) * 0.18
        );
        slotYaw = 0;
      } else if (region < 0.84) {
        const hFrac = rand.random();
        const maxX = 1.08 * (1.0 - hFrac * 0.82);
        slotPos = new Vector3(
          (rand.random() * 2 - 1) * maxX,
          2.55 + hFrac * 1.95,
          0.74 + (rand.random() - 0.5) * 0.20
        );
        slotYaw = 0;
      } else {
        const side = rand.sign();
        slotPos = new Vector3(
          side * 1.04,
          0.25 + rand.random() * 2.75,
          (rand.random() * 2 - 1) * 0.72
        );
        slotYaw = Math.PI * 0.5;
      }
    }

    // For hero extra shatter fragments: erupt cleanly outward in a wide ring AROUND the rose window
    // so the floating rose window stays cleanly framed and unobstructed in f23..f29!
    if (isExtraShatter) {
      const ang = rand.random() * Math.PI * 2;
      const rad = 0.78 + Math.pow(rand.random(), 0.72) * 1.25;
      slotPos = new Vector3(
        Math.cos(ang) * rad * 1.15,
        ROSE_CENTER.y + Math.sin(ang) * rad * 0.92 + 0.10,
        0.55 + (rand.random() - 0.5) * 0.65
      );
    }

    // Bottom-up assembly timing: lower y arrives earlier (f08..f10), higher y arrives later (f11..f13)
    const hNorm = Math.min(1, Math.max(0, slotPos.y / 4.5));
    const arriveStart = 0.96 + hNorm * 0.42 + rand.random() * 0.18;
    const arriveDur = 0.46 + rand.random() * 0.24;

    // 3. Slow-motion radial shatter velocity exploding outward & upward from the rose window!
    const fromRose = slotPos.clone().sub(new Vector3(0, ROSE_CENTER.y - 0.25, 0.35));
    const dist = Math.max(0.35, fromRose.length());
    fromRose.divideScalar(dist);

    // Wide radial halo filling upper sky & sides!
    const radialSpd = isExtraShatter
      ? 2.25 + rand.random() * 3.65
      : 1.55 + rand.random() * 2.85;
    const shatterVel = new Vector3(
      fromRose.x * radialSpd * (1.18 + rand.random() * 0.32),
      fromRose.y * radialSpd * 0.94 + (isExtraShatter ? 0.82 : 0.48) + rand.random() * 0.60,
      fromRose.z * radialSpd * 0.55 + (rand.random() - 0.5) * 0.75
    );

    const shatterDelay = isExtraShatter
      ? rand.random() * 0.20
      : (1.0 - hNorm) * 0.40 + rand.random() * 0.16;

    const shatterScale = isExtraShatter
      ? 0.34 + rand.random() * 0.58
      : 0.22 + rand.random() * 0.30;

    const shatterAngVel = new Vector3(
      (rand.random() - 0.5) * 3.2,
      (rand.random() - 0.5) * 3.4,
      (rand.random() - 0.5) * 3.2
    );

    specs.push({
      isExtraShatter,
      color,
      colorIdx,
      seed: rand.random(),
      orbitRadius,
      orbitAngle,
      orbitSpeed,
      orbitY,
      orbitScaleX,
      orbitScaleY,
      orbitTilt,
      slotPos,
      slotYaw,
      arriveStart,
      arriveDur,
      shatterVel,
      shatterDelay,
      shatterScale,
      shatterAngVel
    });
  }

  return specs;
}

/* -------------------------------------------------------------------------- */
/* GPU-Analytic Rainbow Dust Cloud Geometry                                   */
/* -------------------------------------------------------------------------- */

export function buildRainbowDustGeometry(count = 320) {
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
  geo.boundingSphere = new Sphere(new Vector3(0, 3, 0), 30);

  return { geo, start, vel, params };
}
