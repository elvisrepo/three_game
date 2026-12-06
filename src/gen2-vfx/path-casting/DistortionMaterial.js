import { DoubleSide, NormalBlending } from 'three/webgpu';
import {
  Discard,
  Fn,
  If,
  abs,
  float,
  length,
  max,
  positionLocal,
  positionWorld,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4
} from 'three/tsl';
import { sharedUniforms } from '../../gen2-vol2-vfx/core/FrameUniforms.js';
import { createVfxNodeMaterial } from '../../gen2-vol2-vfx/shaders/tsl/common.js';
import { snoise } from '../../gen2-vol2-vfx/shaders/tsl/noise.js';

/**
 * TSL screen-space refraction material writing to `LAYER.DISTORTION`.
 *
 * Encodes offsets around 0.5 in RG, strength in B, and coverage in A so
 * `distortionNode` warps the shared HDR scene pass identically to the GLSL pass.
 */
export function createDistortionMaterial({
  upright = false,
  stream = false,
  frequency = 2.2,
  speed = 1.4,
  strength = 1
} = {}) {
  const u = sharedUniforms({
    uStrength: uniform(strength),
    uFrequency: uniform(frequency),
    uSpeed: uniform(speed),
    uHeight: uniform(1),
    uFalloff: uniform(1),
    uSeed: uniform(Math.random() * 10),
    uRise: uniform(1)
  });

  const material = createVfxNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: NormalBlending,
    side: DoubleSide,
    uniforms: u
  });
  material.name = 'PathCastingDistortion (TSL)';

  if (upright) {
    material.positionNode = vec3(
      positionLocal.x,
      positionLocal.y.add(uv().y.mul(u.uHeight.sub(1.0))),
      positionLocal.z
    );
  }

  material.fragmentNode = Fn(() => {
    const np = vec3(
      positionWorld.xz.mul(u.uFrequency),
      positionWorld.y.mul(u.uFrequency).mul(0.6)
        .sub(u.uTime.mul(u.uSpeed).mul(u.uRise))
        .add(u.uSeed)
    ).toVar();

    const nx = snoise(np);
    const ny = snoise(np.add(vec3(19.3, 7.7, 31.1)));

    const uvCoord = uv();
    const c = uvCoord.sub(0.5).mul(2.0);
    let mask;
    if (upright) {
      mask = float(1.0).sub(smoothstep(0.25, 1.0, uvCoord.y))
        .mul(smoothstep(0.0, 0.12, uvCoord.x));
    } else if (stream) {
      mask = float(1.0).sub(smoothstep(0.35, 1.0, abs(c.y)))
        .mul(smoothstep(0.0, 0.18, uvCoord.x));
    } else {
      mask = float(1.0).sub(smoothstep(0.35, 1.0, length(vec2(c.x, c.y.mul(u.uFalloff)))));
    }

    const distStrength = u.uStrength.mul(u.uShaderIntensity).mul(mask);
    If(distStrength.lessThan(0.002), () => {
      Discard();
    });

    return vec4(vec2(nx, ny).mul(0.5).add(0.5), max(distStrength, float(0.0)), mask);
  })();

  return material;
}
