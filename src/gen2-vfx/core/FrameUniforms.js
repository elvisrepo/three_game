import {
  Vector2,
  Vector3,
  DataTexture,
  DepthTexture,
  RGBAFormat
} from 'three/webgpu';
import { uniform, texture } from 'three/tsl';

const placeholderDepthTex = new DepthTexture(1, 1);

const placeholderEnvTex = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat);
placeholderEnvTex.needsUpdate = true;

/**
 * Shared TSL uniform/texture nodes used across all custom NodeMaterials, by identity.
 *
 * Every entry natively exposes `.value`, so one write per frame on `frame.*`
 * updates every material referencing it without traversing the scene graph.
 */
export const frame = {
  uTime: uniform(0.0),
  uDelta: uniform(0.0),
  uResolution: uniform(new Vector2(1, 1)),
  /** Hardware depth texture of the opaque scene — drives soft particles (`softFade`). */
  uSceneDepth: texture(placeholderDepthTex),
  uCameraNear: uniform(0.1),
  uCameraFar: uniform(400.0),
  /** Equirectangular HDR used for cheap reflections in custom shaders. */
  uEnvMap: texture(placeholderEnvTex),
  /**
   * World-space direction *toward* the sun, mirrored from the environment.
   */
  uLightDir: uniform(new Vector3(0.45, 0.78, 0.44).normalize()),
  /** Global multipliers mirrored from settings so shaders can read them. */
  uShaderIntensity: uniform(1.0),
  uGlobalGlow: uniform(1.0)
};

/** Convenience: the shared frame node map merged with optional extra uniforms. */
export function sharedUniforms(extra = {}) {
  return {
    ...frame,
    ...extra
  };
}
