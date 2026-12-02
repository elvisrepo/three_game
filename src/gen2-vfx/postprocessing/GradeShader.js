import {
  Fn,
  If,
  float,
  vec2,
  vec3,
  vec4,
  dot,
  mix,
  clamp,
  max,
  smoothstep,
  fract,
  screenUV
} from 'three/tsl';
import { hash12 } from '../shaders/tsl/noise.js';

/**
 * Final look pass (runs after tone mapping + sRGB encoding, in display space).
 *
 * Combines the cheap-but-high-impact grading operations into one pass so the
 * display-space frame (baked once via `convertToTexture(renderOutput(hdr))`) is
 * only resampled for chromatic aberration: radial CA, contrast, lift/gain,
 * saturation, temperature, vignette, impact flash and animated film grain.
 *
 * WebGPU Y-orientation note:
 * - Radial CA (`centered = screenUV - 0.5`) and vignette (`r2 = dot(centered, centered)`)
 *   are symmetric about `(0.5, 0.5)` and invariant under Y-flip.
 * - Grain flips `uv.y` (`1.0 - screenUV.y`) before hashing so even the
 *   deterministic noise pattern matches WebGL's bottom-left `vUv`.
 *
 * @param {import('three/webgpu').TextureNode} displayTexNode - Display-space (sRGB) frame texture node.
 * @param {object} u - Map of live TSL uniform nodes for grade parameters.
 */
export function createGradeNode(displayTexNode, u) {
  return Fn(() => {
    const uv = screenUV;
    const centered = uv.sub(0.5).toVar();
    const r2 = dot(centered, centered).toVar();

    // ---- chromatic aberration (radial, strongest at the corners) ------
    const color = vec3(0.0).toVar();
    If(u.uAberration.greaterThan(0.001), () => {
      const offset = centered.mul(r2).mul(u.uAberration).mul(0.02).toVar();
      const r = displayTexNode.sample(clamp(uv.add(offset), 0.0, 1.0)).r;
      const g = displayTexNode.sample(uv).g;
      const b = displayTexNode.sample(clamp(uv.sub(offset), 0.0, 1.0)).b;
      color.assign(vec3(r, g, b));
    }).Else(() => {
      color.assign(displayTexNode.sample(uv).rgb);
    });

    // ---- grading -------------------------------------------------------
    color.assign(color.sub(0.5).mul(u.uContrast).add(0.5)); // contrast
    color.assign(color.mul(u.uGain).add(u.uLift));          // lift / gain

    const luma = dot(color, vec3(0.2126, 0.7152, 0.0722)).toVar();
    color.assign(mix(vec3(luma), color, u.uSaturation));    // saturation

    // Temperature: push warm into R/B, cool the other way.
    color.addAssign(vec3(u.uTemperature.mul(0.12), 0.0, u.uTemperature.mul(-0.12)));

    // ---- vignette ------------------------------------------------------
    // Falls off from the centre and reaches (1 - uVignette) in the corners,
    // so the control maps directly onto "how much darker the corners are".
    color.mulAssign(float(1.0).sub(u.uVignette.mul(smoothstep(0.15, 0.72, r2.mul(1.9)))));

    // ---- impact flash --------------------------------------------------
    If(u.uFlashStrength.greaterThan(0.001), () => {
      color.assign(mix(color, u.uFlashColor, clamp(u.uFlashStrength, 0.0, 1.0).mul(0.75)));
    });

    // ---- grain ---------------------------------------------------------
    If(u.uGrain.greaterThan(0.0005), () => {
      const grainUV = vec2(uv.x, float(1.0).sub(uv.y));
      const grain = hash12(grainUV.mul(vec2(1920.0, 1080.0)).add(fract(u.uTime).mul(137.0))).sub(0.5);
      color.addAssign(grain.mul(u.uGrain));
    });

    return vec4(max(color, 0.0), 1.0);
  })();
}
