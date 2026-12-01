/**
 * Shared frame uniforms for the vendored HandCastAbilityThreeJS materials.
 *
 * Adapted from `src/core/FrameUniforms.js` by mohamedachrefelouafi (MIT):
 * same shared-by-identity `{ value }` boxes, one write per frame for all
 * materials. Differences (documented, no equivalent here):
 * - `uSceneDepth` stays null AND the ported common GLSL's `softFade` returns
 *   1.0 — we have no depth prepass, so soft particles hard-clip into geometry.
 * - `uEnvMap` is a small procedural equirect (sky gradient + sun disc) instead
 *   of the spruit_sunrise HDR probe — keeps the ice reflections working.
 * - Clock/resolution are pushed by the driver (`tick`), resolution is set by
 *   the game on resize.
 */

import {
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RepeatWrapping,
  RGBAFormat,
  Vector2,
  Vector3,
  type IUniform,
} from 'three';

/** World-space direction toward our sun (mirrors the game's DirectionalLight). */
const SUN_DIR = new Vector3(-8, 20, 10).normalize();

function buildEnvMap(): DataTexture {
  const w = 64;
  const h = 32;
  const data = new Uint16Array(w * h * 4);
  const dir = new Vector3();
  const sunColor = { r: 0.91, g: 0.95, b: 1.0 };
  let o = 0;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      // Standard equirect reconstruction (matches glacialEquirect sampling).
      const phi = u * Math.PI * 2;
      const theta = v * Math.PI;
      dir.set(
        Math.sin(theta) * Math.cos(phi),
        Math.cos(theta),
        Math.sin(theta) * Math.sin(phi),
      );
      let r: number;
      let g: number;
      let b: number;
      if (dir.y >= 0) {
        // Sky: pale horizon → deep zenith.
        const t = Math.pow(Math.min(1, dir.y), 0.6);
        r = 0.55 + (0.10 - 0.55) * t;
        g = 0.62 + (0.15 - 0.62) * t;
        b = 0.70 + (0.23 - 0.70) * t;
      } else {
        // Ground: near-black with a faint horizon lift.
        const t = Math.min(1, -dir.y * 4);
        const lift = (1 - t) * 0.12;
        r = 0.03 + lift;
        g = 0.035 + lift;
        b = 0.045 + lift;
      }
      // Sun disc + halo (HDR values — the tight ice highlight reads these).
      const cosSun = Math.max(0, dir.dot(SUN_DIR));
      const disc = Math.pow(cosSun, 1500) * 40;
      const halo = Math.pow(cosSun, 10) * 0.9;
      r += sunColor.r * (disc + halo);
      g += sunColor.g * (disc + halo);
      b += sunColor.b * (disc + halo);
      data[o++] = DataUtils.toHalfFloat(r);
      data[o++] = DataUtils.toHalfFloat(g);
      data[o++] = DataUtils.toHalfFloat(b);
      data[o++] = DataUtils.toHalfFloat(1);
    }
  }
  const tex = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export const frame = {
  uTime: { value: 0 },
  uDelta: { value: 0 },
  uResolution: { value: new Vector2(1, 1) },
  /** No depth prepass in this codebase — ported softFade ignores it. */
  uSceneDepth: { value: null as unknown },
  uCameraNear: { value: 0.1 },
  uCameraFar: { value: 400 },
  uEnvMap: { value: buildEnvMap() as unknown },
  uLightDir: { value: SUN_DIR.clone() },
  uShaderIntensity: { value: 1 },
  uGlobalGlow: { value: 1 },
};

/** Convenience: the uniform block every VFX material wants. */
export function sharedUniforms(extra: Record<string, IUniform> = {}): Record<string, IUniform> {
  return {
    uTime: frame.uTime,
    uResolution: frame.uResolution,
    uSceneDepth: frame.uSceneDepth,
    uCameraNear: frame.uCameraNear,
    uCameraFar: frame.uCameraFar,
    uLightDir: frame.uLightDir,
    uShaderIntensity: frame.uShaderIntensity,
    uGlobalGlow: frame.uGlobalGlow,
    ...extra,
  };
}
