import { Group, Vector3 } from 'three/webgpu'
import { abilities } from '../abilities'
import { LAYER, setLayerRecursive } from './core/Layers.js'

export class LiveCombatEffect {
  constructor(scene, createEffect) {
    this.scene = scene
    this.createEffect = createEffect
    this.casts = new Map()
    this.pool = []
  }

  begin(cast) {
    let visual = this.pool.pop()
    if (!visual) {
      const group = new Group()
      const effect = this.createEffect(group)
      setLayerRecursive(group, LAYER.VFX)
      effect.light?.layers.enable(LAYER.WORLD)
      this.scene.add(group)
      visual = { effect, group, age: 0 }
    }
    visual.group.visible = true
    visual.age = 0
    visual.effect.cast(cast, new Vector3(cast.origin.x, 0, cast.origin.z),
      new Vector3(cast.direction.x, 0, cast.direction.z))
    this.casts.set(cast, visual)
    return visual
  }

  update(casts) {
    for (const [cast, visual] of this.casts) {
      if (casts.includes(cast)) continue
      visual.effect.clear()
      visual.group.visible = false
      this.pool.push(visual)
      this.casts.delete(cast)
    }
    for (const cast of casts) {
      const visual = this.casts.get(cast) ?? this.begin(cast)
      visual.effect.update(cast.age - visual.age)
      visual.age = cast.age
    }
  }

  prepare(id, draw) {
    const spell = abilities[id]
    const cast = { origin: { x: 0, z: 2 }, direction: { x: 0, z: -1 }, length: spell.range,
      lifetime: spell.duration + spell.range / spell.speed, age: 0 }
    try {
      // Storm Lance adds impact sparks and smoke after the bolt reaches the far end.
      for (const age of id === 'stormLance' ? [0.1, 0.24, 0.34] : [0.65]) {
        cast.age = age
        this.update([cast])
        draw()
      }
    } finally {
      this.update([])
    }
  }

  dispose() {
    for (const { group } of this.pool) {
      group.removeFromParent()
      const resources = new Set()
      group.traverse(object => {
        for (const resource of [object.geometry, object.material, object.material?.map]) {
          if (resource) resources.add(resource)
        }
      })
      for (const resource of resources) resource.dispose()
    }
  }
}
