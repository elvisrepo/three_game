import { bool, Fn, If, positionWorld, uniform } from 'three/tsl'
import { floorHoles, MAX_FLOOR_HOLES } from '../cinematic-vfx/world/FloorHoles.js'

export function installCinematicFloorHoles(world) {
  const holes = Array.from({ length: MAX_FLOOR_HOLES }, (_, index) =>
    uniform(floorHoles.uniform.value[index]).onRenderUpdate(() => floorHoles.uniform.value[index]))
  const mask = Fn(() => {
    const inside = bool(false).toVar()
    If(positionWorld.y.lessThan(0.035), () => {
      for (const hole of holes) {
        const delta = positionWorld.xz.sub(hole.xy)
        inside.assign(inside.or(delta.dot(delta).lessThan(hole.z.mul(hole.z))))
      }
    })
    return inside.not()
  })()

  const materials = new Map()
  world.yard.traverse(node => {
    if (!node.isMesh) return
    const source = node.material
    if (Array.isArray(source)) return
    if (!materials.has(source)) {
      const surface = world.renderer.library.fromMaterial(source)
      if (surface) {
        surface.maskNode = mask
        materials.set(source, surface)
      }
    }
    node.material = materials.get(source) ?? source
  })
  const depth = world.post.depthMaterial
  const output = depth.fragmentNode
  depth.fragmentNode = Fn(() => {
    mask.not().discard()
    return output
  })()
  depth.needsUpdate = true
}
