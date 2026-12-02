import {
  CanvasTexture,
  ClampToEdgeWrapping,
  RepeatWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace
} from 'three';
import { createRng } from '../../../utils/rng.js';

/**
 * Shared procedural Canvas2D textures for Cryo Dendrite Nova (v5 — crisp 8-arm
 * lacy snowflake with clear dark marble wedges between fronds, organic feathered
 * frost ferns, delicate side-wall dome ferns with clear glass centre/crown).
 */

let _cache = null;

function strokeSegment(ctx, x0, y0, x1, y1, width) {
  ctx.lineWidth = Math.max(0.75, width);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/**
 * Build the 2048x2048 floor dendrite snowflake map + 512x512 blurred halo map.
 *
 * Key visual features:
 *   - Compact ~6 m radius snowflake of 8 thick, feathery fern/ice-crystal arms
 *     (plus 2 shorter inner-back arms inside the rear of the dome).
 *   - Strong central spines with DENSE, glowing, angled (~48 deg) side-branches
 *     that are lush near the centre/mid-arm and progressively SHORTER toward the tip,
 *     leaving clear dark floor wedges between outer arms.
 */
function buildDendriteTextures() {
  const SIZE = 2048;
  const HALO_SIZE = 512;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';

  const cx = SIZE * 0.5;
  const cy = SIZE * 0.5;
  const maxR = SIZE * 0.490;
  const rand = createRng('cryo-dendrite-floor-v8');
  const deg = Math.PI / 180;

  // 10 symmetric 360° snowflake arms (~6.3 m radius, every 36°):
  // front pair (72°/108°), front-outer (36°/144°), sides (0°/180°), back-outer (-36°/-144°), back (-72°/-108°).
  // Equal coverage around all 360° so side, back, and top views match the lush front silhouette.
  const arms = [];
  const armCount = 10;
  const armStep = 360 / armCount; // 36°
  for (let k = 0; k < armCount; k++) {
    const degAngle = k * armStep;
    const isPrimary = k % 2 === 0;
    arms.push({
      angle: degAngle * deg,
      len: isPrimary ? 0.98 : 0.94,
      width: isPrimary ? 31.0 : 28.5,
      segs: 24,
      subScale: 0.195,
      gapL: armStep * deg,
      gapR: armStep * deg
    });
  }

  function drawTwig(x, y, ang, length, width, depth) {
    if (length < 8.5 || depth > 3) return;

    const steps = depth === 1 ? 4 : depth === 2 ? 3 : 2;
    const stepLen = length / steps;
    let px = x;
    let py = y;
    let curAng = ang;

    const strokeCol =
      depth === 1
        ? 'rgba(0, 255, 0, 0.98)'
        : depth === 2
          ? 'rgba(0, 165, 255, 0.95)'
          : 'rgba(0, 75, 245, 0.88)';
    const glowCol =
      depth === 1
        ? 'rgba(0, 115, 0, 0.36)'
        : depth === 2
          ? 'rgba(0, 62, 125, 0.28)'
          : 'rgba(0, 28, 95, 0.22)';

    for (let s = 0; s < steps; s++) {
      const f0 = s / steps;
      const f1 = (s + 1) / steps;
      curAng += (rand.random() - 0.5) * (depth === 1 ? 0.08 : 0.10);
      const nx = px + Math.cos(curAng) * stepLen;
      const ny = py + Math.sin(curAng) * stepLen;
      const w = Math.max(depth === 1 ? 3.5 : 2.2, width * Math.pow(1 - f0 * 0.68, 0.88));

      ctx.strokeStyle = strokeCol;
      strokeSegment(ctx, px, py, nx, ny, w);
      ctx.strokeStyle = glowCol;
      strokeSegment(ctx, px, py, nx, ny, w * 1.85);

      // Bold, clearly readable angled frost barbs tapering shorter toward branch tip
      if (depth === 1 && s >= 0 && s < steps - 1) {
        const barbTaper = Math.pow(1.0 - f1 * 0.68, 0.82);
        const subLen = length * (0.48 * barbTaper + 0.10) * (0.84 + rand.random() * 0.28);
        for (const side of [-1, 1]) {
          const subAng = curAng + side * ((45 + rand.random() * 11) * deg);
          drawTwig(nx, ny, subAng, subLen, Math.max(3.6, w * 0.62), 2);
        }
      } else if (depth === 2 && s === 1 && length > 26) {
        const subLen = length * (0.42 + rand.random() * 0.14);
        for (const side of [-1, 1]) {
          const subAng = curAng + side * ((46 + rand.random() * 10) * deg);
          drawTwig(nx, ny, subAng, subLen, Math.max(2.4, w * 0.58), 3);
        }
      }

      px = nx;
      py = ny;
    }

    // Bold crystalline Y-fork tip
    if (depth <= 2 && length > 14) {
      ctx.strokeStyle = depth === 1 ? 'rgba(0, 195, 250, 0.94)' : 'rgba(0, 110, 245, 0.88)';
      for (const side of [-1, 1]) {
        const tipAng = curAng + side * ((42 + rand.random() * 10) * deg);
        const tl = length * (depth === 1 ? 0.26 : 0.30);
        strokeSegment(
          ctx,
          px,
          py,
          px + Math.cos(tipAng) * tl,
          py + Math.sin(tipAng) * tl,
          Math.max(2.4, width * 0.48)
        );
      }
    }
  }

  for (const arm of arms) {
    const totalLen = maxR * arm.len;
    const stepLen = totalLen / arm.segs;
    let px = cx;
    let py = cy;
    let ang = arm.angle;

    for (let i = 0; i < arm.segs; i++) {
      const u = i / arm.segs;
      // Gentle crystalline organic flow
      ang += (rand.random() - 0.5) * 0.075;
      ang += (arm.angle - ang) * 0.30;

      const nx = px + Math.cos(ang) * stepLen;
      const ny = py + Math.sin(ang) * stepLen;

      // Thick, bold glowing central spine in RED (several screen pixels wide all the way out!)
      const trunkW = arm.width * Math.pow(1 - u * 0.72, 0.80);
      ctx.strokeStyle = 'rgba(255, 0, 0, 0.98)';
      strokeSegment(ctx, px, py, nx, ny, trunkW);

      // Luminous crystalline shoulder around spine
      ctx.strokeStyle = 'rgba(165, 0, 0, 0.42)';
      strokeSegment(ctx, px, py, nx, ny, trunkW * 1.9);

      // Dense, bold, angled feathery side-branches: lush in inner/mid section, tapering SHORTER
      // toward the tip while keeping clean dark floor wedges between adjacent arms!
      if (u >= 0.09 && u < 0.96) {
        const isMajor = i % 2 === 0;
        const growIn = Math.min(1.0, (u - 0.05) / 0.18);
        // Classic fern taper: broad in inner/mid section, tapering sharply shorter toward pointed snowflake tip!
        const tipTaper = Math.pow(Math.max(0.0, 1.0 - Math.max(0.0, u - 0.20) / 0.82), 0.96);
        const rhythm = isMajor ? 1.14 : 0.70;
        const baseDesired =
          totalLen * arm.subScale * growIn * (0.14 + 0.86 * tipTaper) * rhythm * (0.86 + rand.random() * 0.28);

        for (const side of [-1, 1]) {
          // Use per-side neighbor gap so wider wedges get fuller fronds and tighter wedges stay cleanly open!
          const sideGap = side > 0 ? arm.gapL : arm.gapR;
          const halfGapSin = Math.sin(sideGap * 0.5);
          // Safe perpendicular clearance leaving ~35%+ dark floor wedge between outer halves of adjacent arms
          const safeSideLen = (u * totalLen * halfGapSin * 0.88) + totalLen * 0.048 * (1.0 - Math.min(1.0, u / 0.42));
          const subLen = Math.min(baseDesired, safeSideLen);

          if (subLen > 12) {
            const spread = (45 + rand.random() * 11) * deg;
            const subAng = ang + side * spread;
            const subW = Math.max(4.5, trunkW * (isMajor ? 0.56 : 0.44) * (0.90 + rand.random() * 0.20));
            drawTwig(nx, ny, subAng, subLen, subW, isMajor ? 1 : 2);
          }
        }
      }

      // Bold 3-prong icy crystal tip
      if (i === arm.segs - 1) {
        ctx.strokeStyle = 'rgba(255, 165, 0, 0.94)';
        strokeSegment(ctx, nx, ny, nx + Math.cos(ang) * (totalLen * 0.036), ny + Math.sin(ang) * (totalLen * 0.036), 6.5);
        for (const side of [-1, 1]) {
          drawTwig(nx, ny, ang + side * (40 * deg), totalLen * 0.068, 6.0, 2);
        }
      }

      px = nx;
      py = ny;
    }
  }

  // Compact crystalline star heart at centre (restrained so centre stays sharp and doesn't bloom white!)
  const hubGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, SIZE * 0.056);
  hubGrad.addColorStop(0.0, 'rgba(215, 195, 150, 0.78)');
  hubGrad.addColorStop(0.42, 'rgba(130, 95, 50, 0.34)');
  hubGrad.addColorStop(0.75, 'rgba(40, 30, 15, 0.08)');
  hubGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = hubGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, SIZE * 0.056, 0, Math.PI * 2);
  ctx.fill();

  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = HALO_SIZE;
  haloCanvas.height = HALO_SIZE;
  const hctx = haloCanvas.getContext('2d');
  hctx.fillStyle = '#000000';
  hctx.fillRect(0, 0, HALO_SIZE, HALO_SIZE);
  hctx.filter = 'blur(5px)';
  hctx.drawImage(canvas, 0, 0, HALO_SIZE, HALO_SIZE);
  hctx.filter = 'none';

  const dendriteMap = new CanvasTexture(canvas);
  dendriteMap.colorSpace = NoColorSpace;
  dendriteMap.wrapS = ClampToEdgeWrapping;
  dendriteMap.wrapT = ClampToEdgeWrapping;
  dendriteMap.minFilter = LinearMipmapLinearFilter;
  dendriteMap.magFilter = LinearFilter;
  dendriteMap.anisotropy = 8;
  dendriteMap.generateMipmaps = true;
  dendriteMap.needsUpdate = true;

  const dendriteHaloMap = new CanvasTexture(haloCanvas);
  dendriteHaloMap.colorSpace = NoColorSpace;
  dendriteHaloMap.wrapS = ClampToEdgeWrapping;
  dendriteHaloMap.wrapT = ClampToEdgeWrapping;
  dendriteHaloMap.minFilter = LinearFilter;
  dendriteHaloMap.magFilter = LinearFilter;
  dendriteHaloMap.generateMipmaps = false;
  dendriteHaloMap.needsUpdate = true;

  return { dendriteMap, dendriteHaloMap };
}

/**
 * Build the 2048x1024 seamless frost-fern texture mapped across the clear ice dome.
 * Lush curved botanical window-frost fronds along the dome flanks, leaving
 * wide crystal-clear glass windows across front-centre (u=0.50) and upper crown.
 */
function buildDomeFernTexture() {
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';

  const rand = createRng('cryo-dome-ferns-v6');

  function strokeWrapped(x0, y0, x1, y1, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.9, width);
    for (const ox of [-W, 0, W]) {
      if (Math.max(x0, x1) + ox < -60 || Math.min(x0, x1) + ox > W + 60) continue;
      ctx.beginPath();
      ctx.moveTo(x0 + ox, y0);
      ctx.lineTo(x1 + ox, y1);
      ctx.stroke();
    }
  }

  function drawFernPinna(x, y, ang, length, width, depth) {
    if (length < 6 || depth > 2) return;
    const steps = depth === 1 ? 6 : 2;
    const stepLen = length / steps;
    let px = x;
    let py = y;
    let a = ang;
    const colR = depth === 1 ? 'rgba(250, 130, 0, 0.94)' : 'rgba(205, 105, 0, 0.86)';
    const colG = 'rgba(0, 105, 0, 0.30)';

    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      a += (rand.random() - 0.5) * 0.07;
      const nx = px + Math.cos(a) * stepLen;
      const ny = py + Math.sin(a) * stepLen;
      const w = width * (1 - f * 0.72);
      strokeWrapped(px, py, nx, ny, w, colR);
      if (depth === 1) strokeWrapped(px, py, nx, ny, w * 2.1, colG);

      if (depth === 1 && s >= 0 && s < steps - 1) {
        const subLen = length * (0.48 - f * 0.22) * (0.82 + rand.random() * 0.30);
        for (const side of [-1, 1]) {
          drawFernPinna(nx, ny, a + side * (0.54 + rand.random() * 0.18), subLen, Math.max(1.8, w * 0.56), 2);
        }
      }
      px = nx;
      py = ny;
    }
  }

  // 8 slender, airy botanical frost ferns distributed evenly around all 360°
  // (u = 0.0625 + k * 0.125 leaves clean crystal-clear glass windows at every cardinal azimuth 0/90/180/270!)
  const fronds = [];
  for (let k = 0; k < 8; k++) {
    const alt = k % 2 === 0;
    fronds.push({
      u: 0.0625 + k * 0.125,
      heightFrac: alt ? 0.68 : 0.60,
      curveDir: alt ? 1 : -1,
      curveStr: alt ? 0.64 : 0.56,
      width: alt ? 9.5 : 8.2,
      leafScale: alt ? 0.185 : 0.160
    });
  }

  for (const fr of fronds) {
    const startX = fr.u * W;
    const startY = H * 0.99;
    const segs = 30;
    const totalLen = H * fr.heightFrac;
    const stepLen = totalLen / segs;

    let px = startX;
    let py = startY;
    let ang = -Math.PI * 0.5 + fr.curveDir * 0.12;

    for (let i = 0; i < segs; i++) {
      const u = i / segs;
      ang += fr.curveDir * fr.curveStr * 0.036 * (0.28 + u * 1.15) + (rand.random() - 0.5) * 0.022;
      const nx = px + Math.cos(ang) * stepLen;
      const ny = py + Math.sin(ang) * stepLen;
      const w = fr.width * Math.pow(1 - u * 0.78, 0.88);

      strokeWrapped(px, py, nx, ny, w, 'rgba(255, 145, 0, 0.96)');
      strokeWrapped(px, py, nx, ny, w * 2.2, 'rgba(0, 110, 0, 0.28)');

      if (u > 0.06 && u < 0.95) {
        const env = Math.sin(Math.pow(u, 0.65) * Math.PI * 0.95);
        const leafLen = totalLen * (0.10 + fr.leafScale * env) * (0.84 + rand.random() * 0.30);
        for (const side of [-1, 1]) {
          const bias = side === fr.curveDir ? 1.20 : 0.82;
          const pAng = ang + side * (0.50 + rand.random() * 0.20);
          drawFernPinna(nx, ny, pAng, leafLen * bias, Math.max(2.2, w * 0.58), 1);
        }
      }

      px = nx;
      py = ny;
    }

    // Companion shorter lower fern frond fanning outward near base rim
    let sx = startX - fr.curveDir * 36;
    let sy = H * 0.99;
    let sAng = -Math.PI * 0.5 - fr.curveDir * 0.30;
    const sSegs = 12;
    const sLen = H * 0.28;
    for (let i = 0; i < sSegs; i++) {
      const u = i / sSegs;
      sAng -= fr.curveDir * 0.022;
      const nx = sx + Math.cos(sAng) * (sLen / sSegs);
      const ny = sy + Math.sin(sAng) * (sLen / sSegs);
      const w = 6.2 * (1 - u * 0.72);
      strokeWrapped(sx, sy, nx, ny, w, 'rgba(205, 95, 0, 0.78)');
      if (u > 0.12 && u < 0.90) {
        const env = Math.sin(u * Math.PI);
        for (const side of [-1, 1]) {
          drawFernPinna(nx, ny, sAng + side * 0.56, sLen * 0.24 * (0.35 + env), Math.max(1.5, w * 0.50), 2);
        }
      }
      sx = nx;
      sy = ny;
    }
  }

  const baseGrad = ctx.createLinearGradient(0, H, 0, H * 0.89);
  baseGrad.addColorStop(0.0, 'rgba(0, 0, 190, 0.76)');
  baseGrad.addColorStop(0.5, 'rgba(0, 0, 80, 0.24)');
  baseGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, H * 0.89, W, H * 0.11);

  const domeFernMap = new CanvasTexture(canvas);
  domeFernMap.colorSpace = NoColorSpace;
  domeFernMap.wrapS = RepeatWrapping;
  domeFernMap.wrapT = ClampToEdgeWrapping;
  domeFernMap.minFilter = LinearMipmapLinearFilter;
  domeFernMap.magFilter = LinearFilter;
  domeFernMap.anisotropy = 8;
  domeFernMap.generateMipmaps = true;
  domeFernMap.needsUpdate = true;

  return domeFernMap;
}

/**
 * Build the 512x1024 tapered feathery upright ice-fern spire texture.
 */
function buildUprightFernTexture() {
  const W = 512;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = 'lighter';

  const rand = createRng('cryo-upright-fern-v4');
  const cx = W * 0.5;
  const baseY = H * 0.96;

  const plumes = [
    { angle: -Math.PI * 0.5, len: H * 0.86, width: 14 },
    { angle: -Math.PI * 0.5 - 0.20, len: H * 0.64, width: 9.5 },
    { angle: -Math.PI * 0.5 + 0.20, len: H * 0.64, width: 9.5 }
  ];

  for (const plume of plumes) {
    const segs = 24;
    const step = plume.len / segs;
    let px = cx;
    let py = baseY;
    const ang = plume.angle;

    for (let i = 0; i < segs; i++) {
      const u = i / segs;
      const nx = px + Math.cos(ang) * step;
      const ny = py + Math.sin(ang) * step;
      const w = plume.width * Math.pow(1 - u * 0.86, 0.9);

      ctx.strokeStyle = 'rgba(255, 225, 190, 0.94)';
      strokeSegment(ctx, px, py, nx, ny, w);
      ctx.strokeStyle = 'rgba(70, 165, 255, 0.32)';
      strokeSegment(ctx, px, py, nx, ny, w * 2.0);

      if (u > 0.08 && u < 0.93) {
        const env = Math.sin(Math.pow(u, 0.72) * Math.PI);
        const subLen = plume.len * (0.06 + 0.14 * env) * (0.8 + rand.random() * 0.35);
        for (const side of [-1, 1]) {
          const sa = ang + side * (0.44 + rand.random() * 0.20);
          const ex = nx + Math.cos(sa) * subLen;
          const ey = ny + Math.sin(sa) * subLen;
          ctx.strokeStyle = 'rgba(215, 245, 255, 0.86)';
          strokeSegment(ctx, nx, ny, ex, ey, Math.max(1.6, w * 0.48));
        }
      }

      px = nx;
      py = ny;
    }
  }

  const uprightFernMap = new CanvasTexture(canvas);
  uprightFernMap.colorSpace = NoColorSpace;
  uprightFernMap.wrapS = ClampToEdgeWrapping;
  uprightFernMap.wrapT = ClampToEdgeWrapping;
  uprightFernMap.minFilter = LinearMipmapLinearFilter;
  uprightFernMap.magFilter = LinearFilter;
  uprightFernMap.generateMipmaps = true;
  uprightFernMap.needsUpdate = true;
  return uprightFernMap;
}

export function acquireCryoTextures() {
  if (!_cache) {
    const { dendriteMap, dendriteHaloMap } = buildDendriteTextures();
    const domeFernMap = buildDomeFernTexture();
    const uprightFernMap = buildUprightFernTexture();
    _cache = {
      dendriteMap,
      dendriteHaloMap,
      domeFernMap,
      uprightFernMap,
      refs: 0
    };
  }
  _cache.refs++;
  return _cache;
}

export function releaseCryoTextures() {
  if (!_cache) return;
  _cache.refs--;
  if (_cache.refs <= 0) {
    _cache.dendriteMap.dispose();
    _cache.dendriteHaloMap.dispose();
    _cache.domeFernMap.dispose();
    _cache.uprightFernMap.dispose();
    _cache = null;
  }
}
