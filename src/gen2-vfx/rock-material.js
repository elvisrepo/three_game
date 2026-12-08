import { Color, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  dot,
  float,
  mix,
  materialColor,
  materialEmissive,
  normalWorld,
  positionLocal,
  positionWorld,
  reference,
  smoothstep,
  uniform,
  vec3
} from 'three/tsl';
import { fbm3, snoise01 } from '../gen2-vol2-vfx/shaders/tsl/noise.js';

/** Procedural strata and upward-facing moss for the shared rock geometry. */
export function createSharedRockMaterial({ name, palette, getColor, mossAmount }) {
  const material = new MeshStandardNodeMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true
  });
  material.name = name;
  return addRockSurface(material, { palette, getColor, mossAmount });
}

export function addRockSurface(material, { palette, getColor, mossAmount, references }) {
  const uniforms = references ? {
    uColorRock: reference('value', 'color', references.uColorRock),
    uColorDark: reference('value', 'color', references.uColorDark),
    uColorMoss: reference('value', 'color', references.uColorMoss),
    uGlowColor: reference('value', 'color', references.uGlowColor),
    uGlow: reference('value', 'float', references.uGlow),
    uMoss: float(mossAmount)
  } : {
    uColorRock: uniform(getColor(palette.colorRock).clone()),
    uColorDark: uniform(getColor(palette.colorRockDark).clone()),
    uColorMoss: uniform(getColor(palette.colorMoss).clone()),
    uGlowColor: uniform(new Color(1, 0.45, 0.12)),
    uGlow: uniform(0),
    uMoss: uniform(mossAmount)
  };

  const strata = snoise01(positionLocal.mul(vec3(2.0, 9.0, 2.0))).toVar();
  const grain = fbm3(positionWorld.mul(5.5)).mul(0.5).add(0.5).toVar();
  const rock = mix(uniforms.uColorDark, uniforms.uColorRock, strata.mul(0.6).add(grain.mul(0.5))).toVar();

  const upness = dot(normalWorld, vec3(0.0, 1.0, 0.0)).clamp(0.0, 1.0);
  const moss = smoothstep(0.55, 0.95, upness).mul(smoothstep(0.35, 0.7, grain));
  material.colorNode = materialColor.mul(mix(rock, uniforms.uColorMoss, moss.mul(0.65).mul(uniforms.uMoss)));

  const crack = smoothstep(0.90, 0.99, float(1.0).sub(strata.sub(0.5).abs().mul(2.0)));
  material.emissiveNode = materialEmissive.add(uniforms.uGlowColor.mul(crack).mul(uniforms.uGlow));

  if (!references) material.userData.uniforms = uniforms;
  return material;
}
