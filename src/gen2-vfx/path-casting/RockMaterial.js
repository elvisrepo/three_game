import { Color, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  dot,
  float,
  mix,
  normalWorld,
  positionLocal,
  positionWorld,
  smoothstep,
  uniform,
  vec3
} from 'three/tsl';
import { fbm3, snoise01 } from '../../gen2-vol2-vfx/shaders/tsl/noise.js';
import { settings } from '../../path-casting-vfx/config/settings.js';
import { getColor } from '../../path-casting-vfx/utils/color.js';

/**
 * TSL rock material for Fault Line's plates, boulders, and stone tower.
 * Uses `MeshStandardNodeMaterial` so instanced and single meshes cast/receive
 * shadows and sample the shared HDR environment without `onBeforeCompile`.
 */
export function createRockMaterial(_environment, mossAmount = 1) {
  const uniforms = {
    uColorRock: uniform(getColor(settings.earth.colorRock).clone()),
    uColorDark: uniform(getColor(settings.earth.colorRockDark).clone()),
    uColorMoss: uniform(getColor(settings.earth.colorMoss).clone()),
    uGlowColor: uniform(new Color(1, 0.45, 0.12)),
    uGlow: uniform(0),
    uMoss: uniform(mossAmount)
  };

  const material = new MeshStandardNodeMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true
  });
  material.name = 'PathCastingRock (TSL)';

  const strata = snoise01(positionLocal.mul(vec3(2.0, 9.0, 2.0))).toVar();
  const grain = fbm3(positionWorld.mul(5.5)).mul(0.5).add(0.5).toVar();
  const rock = mix(uniforms.uColorDark, uniforms.uColorRock, strata.mul(0.6).add(grain.mul(0.5))).toVar();

  const upness = dot(normalWorld, vec3(0.0, 1.0, 0.0)).clamp(0.0, 1.0);
  const moss = smoothstep(0.55, 0.95, upness).mul(smoothstep(0.35, 0.7, grain));
  material.colorNode = mix(rock, uniforms.uColorMoss, moss.mul(0.65).mul(uniforms.uMoss));

  const crack = smoothstep(0.90, 0.99, float(1.0).sub(strata.sub(0.5).abs().mul(2.0)));
  material.emissiveNode = uniforms.uGlowColor.mul(crack).mul(uniforms.uGlow);

  material.userData.uniforms = uniforms;
  material.userData.sync = (glow = 0) => {
    uniforms.uColorRock.value.copy(getColor(settings.earth.colorRock));
    uniforms.uColorDark.value.copy(getColor(settings.earth.colorRockDark));
    uniforms.uColorMoss.value.copy(getColor(settings.earth.colorMoss));
    uniforms.uGlowColor.value.copy(getColor(settings.earth.lightColor));
    uniforms.uGlow.value = glow * settings.earth.glow * settings.global.glow;
  };

  return material;
}
