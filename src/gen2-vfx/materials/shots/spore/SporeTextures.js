import { CanvasTexture, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter } from 'three';

/**
 * Procedural 2x2 Art-Nouveau curling spore-cloud sprite atlas (1024x1024).
 *
 * Each 512x512 tile depicts a sweeping, sculptural baroque smoke scroll:
 * a flowing smoky neck at the bottom (+v=0 / canvas bottom) opening into
 * pronounced twin/triple Art-Nouveau spiral volutes at the top (+v=1 / canvas top),
 * with deep shadowed spiral cavities and crisp bright outer scroll crests.
 *
 * Channel encoding read by SPORE_CLOUD_FRAG:
 *   R = luminous smoke body density
 *   G = crisp outer scroll ridge / rim highlight
 *   B = recessed dark curl cavity / inner fold shadow
 *   A = sculptural scalloped scroll silhouette (strictly 0 at tile margins)
 */

function stampRadial(ctx, x, y, r, stops, alpha = 1.0, op = 'source-over') {
  if (r <= 0.5 || alpha <= 0.001) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (let i = 0; i < stops.length; i++) {
    g.addColorStop(stops[i][0], stops[i][1]);
  }
  ctx.save();
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function carveNotch(ctx, x, y, r, strength = 0.55) {
  if (r <= 0.5 || strength <= 0.001) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0.0, `rgba(0, 0, 0, ${strength})`);
  g.addColorStop(0.55, `rgba(0, 0, 0, ${strength * 0.48})`);
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Sample a tapered quadratic Bezier smoke streamer neck connecting the
 * trailing stem into the curling Art-Nouveau scroll head.
 */
function paintStreamerNeck(ctx, x0, y0, cx, cy, x1, y1, rStart, rEnd, steps = 20) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    const r = rStart + (rEnd - rStart) * Math.pow(t, 0.78);
    pts.push({ x, y, r, t });
  }

  // Soft shadowed outer haze along the stream
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const fade = Math.min(1, p.t * 2.8);
    stampRadial(
      ctx,
      p.x,
      p.y,
      p.r * 1.45,
      [
        [0.0, 'rgba(130, 45, 225, 0.55)'],
        [0.58, 'rgba(80, 22, 200, 0.24)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.48 * fade
    );
  }

  // Luminous flowing core ribbon
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const fade = Math.min(1, p.t * 2.4);
    stampRadial(
      ctx,
      p.x,
      p.y,
      p.r * 0.96,
      [
        [0.0, 'rgba(225, 160, 70, 0.80)'],
        [0.55, 'rgba(175, 95, 130, 0.36)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.55 * fade
    );
  }
}

/**
 * Paint a sweeping Art-Nouveau logarithmic spiral smoke volute:
 *  - outer shadowed mist
 *  - sculpted tapering curling smoke band
 *  - deep recessed shadow crescent tucked along the inner concave curve & spiral eye
 *  - luminous outer crest ridge for crisp painterly scroll readability
 *  - partial alpha carve at the spiral eye so the hook silhouette reads unmistakably
 */
function paintArtNouveauScroll(ctx, {
  cx, cy, r0, startAng, sweepAng,
  widthStart, widthEnd, steps = 34,
  ridgeSide = 1, eyeCut = 0.56, eyeScale = 0.34,
  tightness = 1.38
}) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = startAng + sweepAng * t;
    const rad = r0 * Math.exp(-tightness * t);
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    const pr = widthStart * Math.pow(1 - t, 0.72) + widthEnd * Math.pow(t, 0.72);
    pts.push({ x, y, r: pr, t, ang, rad });
  }

  // Pass 1: Dark moody shadow aura framing the scroll
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    stampRadial(
      ctx,
      p.x,
      p.y,
      p.r * 1.48,
      [
        [0.0, 'rgba(120, 35, 240, 0.62)'],
        [0.55, 'rgba(72, 18, 220, 0.28)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.46
    );
  }

  // Pass 2: Main sculptural plump billowing smoke body
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    stampRadial(
      ctx,
      p.x,
      p.y,
      p.r * 1.18,
      [
        [0.0, 'rgba(244, 152, 52, 0.92)'],
        [0.58, 'rgba(196, 98, 122, 0.50)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.70
    );
  }

  // Pass 3: Deep recessed dark shadow along the concave inner groove of the spiral!
  for (let i = 2; i < pts.length; i++) {
    const prev = pts[i - 1];
    const p = pts[i];
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    // Inner concave side is opposite ridgeSide
    const sx = p.x - nx * p.r * 0.44 * ridgeSide;
    const sy = p.y - ny * p.r * 0.44 * ridgeSide;
    stampRadial(
      ctx,
      sx,
      sy,
      p.r * 0.78,
      [
        [0.0, 'rgba(36, 12, 255, 0.90)'],
        [0.58, 'rgba(60, 20, 232, 0.46)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.58
    );
  }

  // Pass 4: Crisp luminous Art-Nouveau ridge crest along the outer convex arc!
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const p = pts[i];
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const ox = p.x + nx * p.r * 0.30 * ridgeSide;
    const oy = p.y + ny * p.r * 0.30 * ridgeSide;
    stampRadial(
      ctx,
      ox,
      oy,
      p.r * 0.72,
      [
        [0.0, 'rgba(255, 255, 16, 0.95)'],
        [0.56, 'rgba(242, 212, 42, 0.46)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.54
    );
  }

  // Pass 5: Deep dark spiral eye shadow + softer smoke indent (keeps puffs plump & smoky, not thin hooks!)
  stampRadial(
    ctx,
    cx,
    cy,
    r0 * (eyeScale + 0.16),
    [
      [0.0, 'rgba(24, 8, 255, 0.92)'],
      [0.62, 'rgba(48, 14, 230, 0.44)'],
      [1.0, 'rgba(0, 0, 0, 0)']
    ],
    0.76
  );
  carveNotch(ctx, cx, cy, r0 * eyeScale * 0.85, eyeCut * 0.56);
}

function paintTileVariant(ctx, ox, oy, S, variant) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, S, S);
  ctx.clip();
  ctx.translate(ox, oy);

  const mx = S * 0.50;

  if (variant === 0) {
    // Variant 0: Grand twin-volute Art-Nouveau fleur-de-lis smoke wave (classic outward head!)
    paintStreamerNeck(ctx, mx, S * 0.90, mx - S * 0.03, S * 0.68, mx, S * 0.44, S * 0.056, S * 0.140, 22);

    // Plump billowing central smoke cushion joining the twin baroque scrolls
    stampRadial(
      ctx,
      mx,
      S * 0.42,
      S * 0.225,
      [
        [0.0, 'rgba(236, 162, 85, 0.86)'],
        [0.60, 'rgba(155, 80, 175, 0.42)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.84
    );

    // Left sweeping Art-Nouveau volute
    paintArtNouveauScroll(ctx, {
      cx: S * 0.26, cy: S * 0.40, r0: S * 0.190,
      startAng: -Math.PI * 0.20, sweepAng: -Math.PI * 1.58,
      widthStart: S * 0.126, widthEnd: S * 0.054, ridgeSide: -1, eyeCut: 0.60, eyeScale: 0.35, tightness: 1.28
    });

    // Right sweeping Art-Nouveau volute
    paintArtNouveauScroll(ctx, {
      cx: S * 0.74, cy: S * 0.39, r0: S * 0.192,
      startAng: -Math.PI * 0.80, sweepAng: Math.PI * 1.60,
      widthStart: S * 0.128, widthEnd: S * 0.054, ridgeSide: 1, eyeCut: 0.60, eyeScale: 0.35, tightness: 1.28
    });

    // Upper crest scroll curling right
    paintArtNouveauScroll(ctx, {
      cx: S * 0.51, cy: S * 0.22, r0: S * 0.125,
      startAng: Math.PI * 0.82, sweepAng: Math.PI * 1.44,
      widthStart: S * 0.098, widthEnd: S * 0.044, ridgeSide: 1, eyeCut: 0.48, eyeScale: 0.32, tightness: 1.32
    });

    carveNotch(ctx, S * 0.31, S * 0.66, S * 0.095, 0.34);
    carveNotch(ctx, S * 0.69, S * 0.66, S * 0.095, 0.34);
  } else if (variant === 1) {
    // Variant 1: Dramatic asymmetrical right-sweeping S-scroll wave
    paintStreamerNeck(ctx, S * 0.38, S * 0.90, S * 0.36, S * 0.66, S * 0.46, S * 0.42, S * 0.058, S * 0.142, 22);

    stampRadial(
      ctx,
      S * 0.46,
      S * 0.42,
      S * 0.220,
      [
        [0.0, 'rgba(234, 158, 86, 0.84)'],
        [0.60, 'rgba(148, 76, 178, 0.40)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.82
    );

    // Big hero sweeping right scroll
    paintArtNouveauScroll(ctx, {
      cx: S * 0.62, cy: S * 0.32, r0: S * 0.222,
      startAng: Math.PI * 0.92, sweepAng: Math.PI * 1.66,
      widthStart: S * 0.134, widthEnd: S * 0.054, ridgeSide: 1, eyeCut: 0.62, eyeScale: 0.36, tightness: 1.30
    });

    // Lower-left counter-scroll hook
    paintArtNouveauScroll(ctx, {
      cx: S * 0.27, cy: S * 0.50, r0: S * 0.150,
      startAng: -Math.PI * 0.12, sweepAng: -Math.PI * 1.52,
      widthStart: S * 0.112, widthEnd: S * 0.048, ridgeSide: -1, eyeCut: 0.56, eyeScale: 0.34, tightness: 1.28
    });

    // Small decorative lower-right tendril curl
    paintArtNouveauScroll(ctx, {
      cx: S * 0.68, cy: S * 0.59, r0: S * 0.105,
      startAng: -Math.PI * 0.72, sweepAng: Math.PI * 1.38,
      widthStart: S * 0.084, widthEnd: S * 0.038, ridgeSide: 1, eyeCut: 0.46, eyeScale: 0.32, tightness: 1.34
    });

    carveNotch(ctx, S * 0.50, S * 0.70, S * 0.090, 0.32);
  } else if (variant === 2) {
    // Variant 2: Baroque triple-scroll billowing smoke crest
    paintStreamerNeck(ctx, mx, S * 0.90, mx + S * 0.04, S * 0.70, mx, S * 0.48, S * 0.056, S * 0.136, 20);

    stampRadial(
      ctx,
      mx,
      S * 0.47,
      S * 0.225,
      [
        [0.0, 'rgba(234, 155, 88, 0.85)'],
        [0.62, 'rgba(146, 74, 182, 0.40)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.82
    );

    paintArtNouveauScroll(ctx, {
      cx: S * 0.32, cy: S * 0.29, r0: S * 0.178,
      startAng: Math.PI * 0.22, sweepAng: -Math.PI * 1.60,
      widthStart: S * 0.122, widthEnd: S * 0.050, ridgeSide: -1, eyeCut: 0.60, eyeScale: 0.35, tightness: 1.28
    });

    paintArtNouveauScroll(ctx, {
      cx: S * 0.70, cy: S * 0.33, r0: S * 0.176,
      startAng: Math.PI * 0.78, sweepAng: Math.PI * 1.58,
      widthStart: S * 0.120, widthEnd: S * 0.050, ridgeSide: 1, eyeCut: 0.60, eyeScale: 0.35, tightness: 1.28
    });

    paintArtNouveauScroll(ctx, {
      cx: S * 0.30, cy: S * 0.59, r0: S * 0.122,
      startAng: -Math.PI * 0.32, sweepAng: -Math.PI * 1.44,
      widthStart: S * 0.092, widthEnd: S * 0.042, ridgeSide: -1, eyeCut: 0.50, eyeScale: 0.33, tightness: 1.32
    });

    carveNotch(ctx, S * 0.50, S * 0.22, S * 0.075, 0.32);
    carveNotch(ctx, S * 0.66, S * 0.66, S * 0.095, 0.34);
  } else {
    // Variant 3: Sweeping leftward asymmetrical curling wave with forked crown
    paintStreamerNeck(ctx, S * 0.62, S * 0.90, S * 0.63, S * 0.66, S * 0.53, S * 0.42, S * 0.058, S * 0.140, 22);

    stampRadial(
      ctx,
      S * 0.53,
      S * 0.42,
      S * 0.218,
      [
        [0.0, 'rgba(234, 158, 86, 0.84)'],
        [0.60, 'rgba(148, 76, 178, 0.40)'],
        [1.0, 'rgba(0, 0, 0, 0)']
      ],
      0.82
    );

    paintArtNouveauScroll(ctx, {
      cx: S * 0.37, cy: S * 0.32, r0: S * 0.220,
      startAng: 0.08, sweepAng: -Math.PI * 1.66,
      widthStart: S * 0.132, widthEnd: S * 0.054, ridgeSide: -1, eyeCut: 0.62, eyeScale: 0.36, tightness: 1.30
    });

    paintArtNouveauScroll(ctx, {
      cx: S * 0.73, cy: S * 0.49, r0: S * 0.150,
      startAng: Math.PI * 1.12, sweepAng: Math.PI * 1.52,
      widthStart: S * 0.112, widthEnd: S * 0.048, ridgeSide: 1, eyeCut: 0.56, eyeScale: 0.34, tightness: 1.28
    });

    paintArtNouveauScroll(ctx, {
      cx: S * 0.32, cy: S * 0.59, r0: S * 0.102,
      startAng: -Math.PI * 0.26, sweepAng: -Math.PI * 1.38,
      widthStart: S * 0.082, widthEnd: S * 0.038, ridgeSide: -1, eyeCut: 0.46, eyeScale: 0.32, tightness: 1.34
    });

    carveNotch(ctx, S * 0.50, S * 0.70, S * 0.090, 0.32);
  }

  // Soft edge feather strictly near tile perimeter so scrolling volutes never clip hard
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(mx, S * 0.49, S * 0.34, mx, S * 0.49, S * 0.49);
  mask.addColorStop(0.0, 'rgba(255,255,255,1)');
  mask.addColorStop(0.82, 'rgba(255,255,255,0.95)');
  mask.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, S, S);

  ctx.restore();
}

let _cachedCloudAtlas = null;

export function getSporeCloudAtlas() {
  if (_cachedCloudAtlas) return _cachedCloudAtlas;

  const size = 1024;
  const tile = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  paintTileVariant(ctx, 0, 0, tile, 0);
  paintTileVariant(ctx, tile, 0, tile, 1);
  paintTileVariant(ctx, 0, tile, tile, 2);
  paintTileVariant(ctx, tile, tile, tile, 3);

  const tex = new CanvasTexture(canvas);
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;

  _cachedCloudAtlas = tex;
  return tex;
}
