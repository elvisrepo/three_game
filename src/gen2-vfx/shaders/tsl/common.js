import {
  Fn,
  float,
  vec2,
  vec3,
  vec4,
  mat2,
  abs,
  clamp,
  cos,
  dot,
  fwidth,
  max,
  sin,
  smoothstep,
  screenUV,
  cameraViewMatrix,
  orthographicDepthToViewZ
} from 'three/tsl';
import { frame } from '../../core/FrameUniforms.js';
import { safeDiv, safePow } from './safe.js';

/**
 * Depth-based soft particle fade against `frame.uSceneDepth`.
 * Returns 0 where the fragment intersects opaque geometry, 1 when well in front of it.
 */
export const softFade = /*@__PURE__*/ Fn(([worldPos, fadeDist]) => {
  const d = frame.uSceneDepth.sample(screenUV);
  const sceneZ = orthographicDepthToViewZ(d, frame.uCameraNear, frame.uCameraFar);
  const fragZ = cameraViewMatrix.mul(vec4(vec3(worldPos), 1.0)).z;
  return clamp(fragZ.sub(sceneZ).div(max(float(fadeDist), 1e-4)), 0.0, 1.0);
});

/**
 * Schlick-style rim / Fresnel term, WGSL NaN-safe.
 */
export const fresnel = /*@__PURE__*/ Fn(([N, V, power]) => {
  return safePow(clamp(float(1.0).sub(abs(dot(vec3(N), vec3(V)))), 0.0, 1.0), float(power));
});

/**
 * Anti-aliased step using screen-space derivatives `fwidth`.
 * Clamps filter width to >= 1e-6 so WGSL `smoothstep(edge0, edge1, x)` never sees `edge0 == edge1`.
 */
export const aastep = /*@__PURE__*/ Fn(([threshold, value]) => {
  const t = float(threshold);
  const v = float(value);
  const afw = max(fwidth(v).mul(0.7), 1e-6);
  return smoothstep(t.sub(afw), t.add(afw), v);
});

/**
 * 2D rotation matrix matching GLSL `mat2(c, -s, s, c)`.
 */
export const rot2 = /*@__PURE__*/ Fn(([angle]) => {
  const a = float(angle);
  const c = cos(a);
  const s = sin(a);
  return mat2(c, s.negate(), s, c);
});

/**
 * Approximate sRGB → linear conversion using WGSL-safe power 2.2.
 */
export function srgbToLinear(c) {
  return safePow(c, 2.2);
}

/**
 * Converts a clip-space vec4 to WebGPU top-left `[0, 1]` screen UV.
 */
export const screenUVFromClip = /*@__PURE__*/ Fn(([clipPos]) => {
  const cp = vec4(clipPos);
  return safeDiv(cp.xy, cp.w).mul(vec2(0.5, -0.5)).add(0.5);
});
