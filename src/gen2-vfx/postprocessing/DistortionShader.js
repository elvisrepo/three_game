import { Fn, vec2, clamp, select, screenUV } from 'three/tsl';

/**
 * Applies the screen-space refraction buffer written by LAYER.DISTORTION.
 *
 * The buffer holds an offset encoded around 0.5 in RG, a strength in B and a
 * coverage mask in A, so heat haze, water refraction and airbending pressure
 * waves all warp the frame through this single pass.
 *
 * WebGPU Y-orientation note: `screenUV` runs top-to-bottom (`0` at top, `1` at
 * bottom), opposite to WebGL's bottom-to-top `vUv`. Distortion proxy shaders
 * encode screen-upward (`+Y`) offsets as `G > 0.5` (e.g. view-space `N.y > 0`),
 * so `offset.y` is negated before adding to `screenUV` to preserve WebGL's
 * exact refraction direction.
 *
 * @param {import('three/webgpu').TextureNode} sceneTexNode - Linear HDR scene color texture node.
 * @param {import('three/webgpu').TextureNode} distortionTexNode - Half-res distortion buffer texture node.
 * @param {import('three/webgpu').UniformNode<number>} uScale - Live uniform driving distortion scale.
 */
export function createDistortionNode(sceneTexNode, distortionTexNode, uScale) {
  return Fn(() => {
    const uv = screenUV;
    const d = distortionTexNode.sample(uv).toVar();
    const offset = d.rg.sub(0.5).mul(2.0).mul(d.b).mul(d.a).mul(uScale);
    const uvOffset = vec2(offset.x, offset.y.negate());
    // Clamp active offsets to [0.001, 0.999] so hot spots never sample outside
    // the frame, while leaving undistorted border pixels untouched.
    const warpedUV = clamp(uv.add(uvOffset), vec2(0.001), vec2(0.999));
    const active = d.a.greaterThan(0.001).and(uScale.greaterThan(1e-5));
    const finalUV = select(active, warpedUV, uv);
    return sceneTexNode.sample(finalUV);
  })();
}
