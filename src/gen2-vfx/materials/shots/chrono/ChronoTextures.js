import {
  CanvasTexture,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace
} from 'three';

const ROMAN_NUMERALS = [
  'XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'
];

function makeCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finalizeTexture(canvas, { repeat = false, srgb = false } = {}) {
  const tex = new CanvasTexture(canvas);
  tex.wrapS = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  if (srgb) tex.colorSpace = SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Draw trapezoidal clockwork gear teeth around (cx, cy). */
function drawGearTeeth(ctx, cx, cy, rInner, rOuter, teethCount, duty = 0.46) {
  const step = (Math.PI * 2) / teethCount;
  ctx.beginPath();
  for (let i = 0; i < teethCount; i++) {
    const a0 = i * step;
    const a1 = a0 + step * (0.5 - duty * 0.5);
    const a2 = a0 + step * (0.5 - duty * 0.34);
    const a3 = a0 + step * (0.5 + duty * 0.34);
    const a4 = a0 + step * (0.5 + duty * 0.5);

    const p0x = cx + Math.cos(a0) * rInner;
    const p0y = cy + Math.sin(a0) * rInner;
    if (i === 0) ctx.moveTo(p0x, p0y);
    else ctx.lineTo(p0x, p0y);

    ctx.lineTo(cx + Math.cos(a1) * rInner, cy + Math.sin(a1) * rInner);
    ctx.lineTo(cx + Math.cos(a2) * rOuter, cy + Math.sin(a2) * rOuter);
    ctx.lineTo(cx + Math.cos(a3) * rOuter, cy + Math.sin(a3) * rOuter);
    ctx.lineTo(cx + Math.cos(a4) * rInner, cy + Math.sin(a4) * rInner);
  }
  ctx.closePath();
}

/** Stroke a concentric ring. */
function strokeRing(ctx, cx, cy, r, lineWidth) {
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
}

/**
 * High-resolution 1024x1024 antique golden clock dial texture.
 *   variant 0 — left main Roman numeral clock dial (rich outer gear teeth + inner gear)
 *   variant 1 — right main Roman numeral clock dial (complementary inner spokes)
 *   variant 2 — central bright gear-clock dial (dense mechanical filigree + jewel axle)
 */
export function createClockDialTexture(variant = 0) {
  const S = 1024;
  const cx = S * 0.5;
  const cy = S * 0.5;
  const R = S * 0.48;
  const { canvas, ctx } = makeCanvas(S);

  ctx.clearRect(0, 0, S, S);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Rich antique gold radial gradient for strokes/fills
  const goldGrad = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R);
  goldGrad.addColorStop(0.0, '#fff4cf');
  goldGrad.addColorStop(0.45, '#f2c86b');
  goldGrad.addColorStop(0.82, '#e3ae48');
  goldGrad.addColorStop(1.0, '#c98e2e');

  ctx.strokeStyle = goldGrad;
  ctx.fillStyle = goldGrad;

  const outerTeeth = variant === 2 ? 56 : 64;
  const rToothOuter = R * 0.99;
  const rToothInner = R * 0.92;
  const rRimOuter = R * 0.925;
  const rRimInner = R * 0.875;
  const rTrackOuter = R * 0.845;
  const rTrackInner = R * 0.635;

  // 1. Outer gear teeth ring (hollowed out cleanly inside rRimInner)
  ctx.save();
  drawGearTeeth(ctx, cx, cy, rToothInner, rToothOuter, outerTeeth, 0.48);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, rRimInner, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crisp double bezel rings
  ctx.strokeStyle = goldGrad;
  strokeRing(ctx, cx, cy, rRimOuter, S * 0.011);
  strokeRing(ctx, cx, cy, rRimInner, S * 0.008);
  strokeRing(ctx, cx, cy, rTrackOuter, S * 0.0045);
  strokeRing(ctx, cx, cy, rTrackInner, S * 0.009);
  strokeRing(ctx, cx, cy, rTrackInner * 0.96, S * 0.004);

  // 2. Fine minute ticks between rTrackOuter and rRimInner
  ctx.lineWidth = S * 0.0026;
  ctx.globalAlpha = 0.85;
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI * 0.5;
    const isHour = i % 5 === 0;
    const r0 = isHour ? rTrackOuter : rTrackOuter + (rRimInner - rTrackOuter) * 0.25;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * rRimInner, cy + Math.sin(a) * rRimInner);
    ctx.stroke();
  }
  ctx.globalAlpha = 1.0;

  // 3. Radial hour sector divider lines & Roman numerals
  if (variant !== 2) {
    ctx.lineWidth = S * 0.004;
    ctx.globalAlpha = 0.65;
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * Math.PI * 2 - Math.PI * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rTrackInner, cy + Math.sin(a) * rTrackInner);
      ctx.lineTo(cx + Math.cos(a) * rTrackOuter, cy + Math.sin(a) * rTrackOuter);
      ctx.stroke();
    }
    ctx.globalAlpha = 1.0;

    const rNum = (rTrackOuter + rTrackInner) * 0.5;
    ctx.font = `600 ${Math.round(S * 0.082)}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * rNum, cy + Math.sin(a) * rNum);
      ctx.rotate(a + Math.PI * 0.5);
      // Slightly tall/condensed antique watch numeral proportion
      ctx.scale(0.84, 1.18);
      ctx.fillText(ROMAN_NUMERALS[i], 0, 0);
      ctx.lineWidth = 2.0;
      ctx.strokeText(ROMAN_NUMERALS[i], 0, 0);
      ctx.restore();
    }
  } else {
    // Variant 2 (center clockwork gear): intricate double toothed inner ring + radial gear spokes
    ctx.save();
    drawGearTeeth(ctx, cx, cy, R * 0.72, R * 0.79, 44, 0.45);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.67, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Fine radial tick sunburst between inner and outer rings
    ctx.lineWidth = S * 0.0038;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (R * 0.78), cy + Math.sin(a) * (R * 0.78));
      ctx.lineTo(cx + Math.cos(a) * rRimInner, cy + Math.sin(a) * rRimInner);
      ctx.stroke();
    }
  }

  // 4. Inner mechanical gear wheel + ornate spokes
  const rMidGearOuter = variant === 2 ? R * 0.55 : R * 0.50;
  const rMidGearInner = rMidGearOuter * 0.88;
  const rMidHole = rMidGearInner * 0.84;

  ctx.save();
  ctx.globalAlpha = variant === 2 ? 0.95 : 0.76;
  drawGearTeeth(ctx, cx, cy, rMidGearInner, rMidGearOuter, variant === 0 ? 34 : 38, 0.46);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, rMidHole, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  strokeRing(ctx, cx, cy, rMidGearInner, S * 0.006);
  strokeRing(ctx, cx, cy, rMidHole, S * 0.005);

  // Inner spokes
  const spokeCount = variant === 1 ? 8 : 6;
  ctx.lineWidth = S * (variant === 2 ? 0.011 : 0.0075);
  ctx.globalAlpha = variant === 2 ? 0.95 : 0.78;
  for (let i = 0; i < spokeCount; i++) {
    const a = (i / spokeCount) * Math.PI * 2 + (variant === 1 ? Math.PI / 8 : 0);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (R * 0.14), cy + Math.sin(a) * (R * 0.14));
    ctx.lineTo(cx + Math.cos(a) * rTrackInner, cy + Math.sin(a) * rTrackInner);
    ctx.stroke();

    // Small decorative filigree circle on spoke midpoint
    const midR = R * 0.34;
    ctx.lineWidth = S * 0.004;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * midR, cy + Math.sin(a) * midR, R * 0.042, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = S * (variant === 2 ? 0.011 : 0.0075);
  }

  // Offset small planetary escapement gear (authentic watchmaker aesthetic)
  if (variant !== 2) {
    const subA = variant === 0 ? -Math.PI * 0.72 : Math.PI * 0.25;
    const subCx = cx + Math.cos(subA) * (R * 0.28);
    const subCy = cy + Math.sin(subA) * (R * 0.28);
    ctx.save();
    ctx.globalAlpha = 0.65;
    drawGearTeeth(ctx, subCx, subCy, R * 0.14, R * 0.18, 18, 0.44);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(subCx, subCy, R * 0.105, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    strokeRing(ctx, subCx, subCy, R * 0.045, S * 0.004);
  }

  // 5. Central axle hub + jewel ring
  ctx.globalAlpha = 1.0;
  strokeRing(ctx, cx, cy, R * 0.16, S * 0.010);
  strokeRing(ctx, cx, cy, R * 0.115, S * 0.006);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.065, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas);
}

/**
 * Ornate antique clock hand pointing up (+Y) from the center of a 512x512 canvas.
 */
export function createClockHandTexture() {
  const S = 512;
  const cx = S * 0.5;
  const cy = S * 0.5;
  const { canvas, ctx } = makeCanvas(S);

  ctx.clearRect(0, 0, S, S);
  const grad = ctx.createLinearGradient(cx, cy + S * 0.1, cx, cy - S * 0.44);
  grad.addColorStop(0.0, '#d99e3a');
  grad.addColorStop(0.5, '#f8d77f');
  grad.addColorStop(1.0, '#fff7dc');

  ctx.fillStyle = grad;
  ctx.strokeStyle = '#fff5cf';
  ctx.lineWidth = 4;

  // Tapered lance blade pointing upward (-Y in canvas = +Y in Three.js UV with flipY=true)
  ctx.beginPath();
  ctx.moveTo(cx, cy - S * 0.43);
  ctx.lineTo(cx + S * 0.024, cy - S * 0.28);
  ctx.lineTo(cx + S * 0.016, cy - S * 0.06);
  ctx.lineTo(cx + S * 0.026, cy + S * 0.08);
  ctx.lineTo(cx, cy + S * 0.12);
  ctx.lineTo(cx - S * 0.026, cy + S * 0.08);
  ctx.lineTo(cx - S * 0.016, cy - S * 0.06);
  ctx.lineTo(cx - S * 0.024, cy - S * 0.28);
  ctx.closePath();
  ctx.fill();

  // Breguet-style circular moon eye near tip
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy - S * 0.24, S * 0.013, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy - S * 0.24, S * 0.022, 0, Math.PI * 2);
  ctx.stroke();

  // Central mounting boss
  ctx.beginPath();
  ctx.arc(cx, cy, S * 0.042, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas);
}

/**
 * Horizontal stacked gear ring texture (open center r < 0.56 so central clock/hourglass shows cleanly).
 */
export function createGearRingTexture() {
  const S = 1024;
  const cx = S * 0.5;
  const cy = S * 0.5;
  const R = S * 0.48;
  const { canvas, ctx } = makeCanvas(S);

  ctx.clearRect(0, 0, S, S);
  const grad = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
  grad.addColorStop(0.0, '#ffefc0');
  grad.addColorStop(0.55, '#f2c762');
  grad.addColorStop(1.0, '#d89b32');

  ctx.fillStyle = grad;
  ctx.strokeStyle = grad;

  // Outer dense gear teeth (76 teeth)
  ctx.save();
  drawGearTeeth(ctx, cx, cy, R * 0.90, R * 0.99, 76, 0.48);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.855, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Concentric rim rings
  strokeRing(ctx, cx, cy, R * 0.90, S * 0.013);
  strokeRing(ctx, cx, cy, R * 0.85, S * 0.008);
  strokeRing(ctx, cx, cy, R * 0.72, S * 0.009);
  strokeRing(ctx, cx, cy, R * 0.67, S * 0.005);

  // Roman numerals + decorative spokes between r=0.72 and r=0.85
  ctx.font = `600 ${Math.round(S * 0.055)}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const rMid = R * 0.785;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * rMid, cy + Math.sin(a) * rMid);
    ctx.rotate(a + Math.PI * 0.5);
    ctx.scale(0.95, 1.0);
    ctx.fillText(ROMAN_NUMERALS[i], 0, 0);
    ctx.restore();

    const aDiv = ((i + 0.5) / 12) * Math.PI * 2 - Math.PI * 0.5;
    ctx.lineWidth = S * 0.005;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(aDiv) * (R * 0.67), cy + Math.sin(aDiv) * (R * 0.67));
    ctx.lineTo(cx + Math.cos(aDiv) * (R * 0.86), cy + Math.sin(aDiv) * (R * 0.86));
    ctx.stroke();
  }

  // Subtle inward decorative teeth on the inner rim
  ctx.save();
  ctx.globalAlpha = 0.75;
  drawGearTeeth(ctx, cx, cy, R * 0.61, R * 0.67, 48, 0.42);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.61, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return finalizeTexture(canvas);
}

/**
 * Dark polished veined obsidian/marble texture for the fractured hexagonal floor slabs.
 */
export function createHexMarbleTexture() {
  const S = 512;
  const { canvas, ctx } = makeCanvas(S);

  // Dark polished charcoal-slate marble base
  const bg = ctx.createRadialGradient(S * 0.45, S * 0.42, 18, S * 0.5, S * 0.5, S * 0.65);
  bg.addColorStop(0.0, '#272e3a');
  bg.addColorStop(0.55, '#191f2a');
  bg.addColorStop(1.0, '#10141c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  // Soft cloudy stone patches (deterministic PRNG)
  let seed = 133791;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 42; i++) {
    const x = nextRand() * S;
    const y = nextRand() * S;
    const rad = 28 + nextRand() * 95;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
    const bright = nextRand() > 0.5;
    g.addColorStop(0, bright ? 'rgba(65, 76, 94, 0.16)' : 'rgba(6, 9, 14, 0.24)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Crisp branching pale-silver marble mineral veins & micro-fractures
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let v = 0; v < 14; v++) {
    let x = nextRand() * S;
    let y = nextRand() * S;
    let ang = nextRand() * Math.PI * 2;
    const steps = 12 + Math.floor(nextRand() * 14);
    const bright = v < 6;

    ctx.strokeStyle = bright ? 'rgba(182, 192, 208, 0.36)' : 'rgba(130, 142, 162, 0.20)';
    ctx.lineWidth = bright ? 1.4 + nextRand() * 1.4 : 0.8 + nextRand() * 0.9;

    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < steps; s++) {
      ang += (nextRand() - 0.5) * 0.72;
      const stepLen = 14 + nextRand() * 24;
      x += Math.cos(ang) * stepLen;
      y += Math.sin(ang) * stepLen;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  return finalizeTexture(canvas, { repeat: true, srgb: false });
}
