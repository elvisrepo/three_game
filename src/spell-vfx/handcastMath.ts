/**
 * Vendored from HandCastAbilityThreeJS (`src/utils/math.js` + `src/utils/color.js`)
 * by mohamedachrefelouafi (MIT). Port to TypeScript: type annotations only.
 */

import { Color } from 'three';

/** Small maths helpers shared across systems. All allocation-free. */

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const saturate = (v: number): number => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Deterministic hash → [0,1). Useful for stable per-instance randomness. */
export function hash11(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Cached hex-string → THREE.Color conversion.
 *
 * The editor stores colours as `#rrggbb` strings; shaders need Colors every
 * frame. Allocating a Color per frame per uniform would churn the GC, so we
 * memoise one instance per string and mutate uniform values from it.
 */
const colorCache = new Map<string, Color>();

export function getColor(hex: string): Color {
  let c = colorCache.get(hex);
  if (!c) {
    // three's colour management already converts `#rrggbb` (sRGB) into the
    // linear working space — no manual conversion here, or it would be applied
    // twice and everything would come out too dark.
    c = new Color(hex);
    colorCache.set(hex, c);
  }
  return c;
}
