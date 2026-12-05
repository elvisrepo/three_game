import { max, mix, screenUV, vec4 } from 'three/tsl'

// The browser composites this canvas over the WebGL yard. Keep the bloom
// visible beyond the geometry's coverage, while leaving untouched pixels clear.
export function compositeOutput(graded, displayTexture, sceneAlpha, overlay) {
  const color = displayTexture.sample(screenUV).rgb
  const coverage = max(sceneAlpha, max(color.r, max(color.g, color.b))).clamp(0, 1)
  return mix(graded, vec4(color, coverage), overlay)
}
