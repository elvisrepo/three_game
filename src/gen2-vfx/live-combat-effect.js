import { Group, Vector3 } from 'three/webgpu'
import { abilities } from '../abilities'
import { LAYER, setLayerRecursive } from './core/Layers.js'

const previewAges = {
  frostLance: [0.65],
  stormLance: [0.1, 0.24, 0.34],
  cinderFall: [0.22, 0.65, 0.72, 0.93, 1.4],
  novaBeam: [0.09, 0.33],
  voltaicSnare: [0.05, 0.3],
  glacialCrown: [0.08, 0.48],
}

export class LiveCombatEffect {
  constructor(scene, createEffect) {
    this.scene = scene
    this.createEffect = createEffect
    this.casts = new Map()
    this.pool = []
  }

  get hasLight() {
    return [...this.casts.values()].some(({ effect }) => !!effect.light)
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
      this.release(cast, visual)
    }
    for (const cast of casts) {
      const visual = this.casts.get(cast) ?? this.begin(cast)
      visual.effect.update(cast.age - visual.age)
      visual.age = cast.age
    }
  }

  release(cast, visual) {
    visual.effect.clear()
    visual.group.visible = false
    this.pool.push(visual)
    this.casts.delete(cast)
  }

  prepare(id, draw, ages = previewAges[id]) {
    const spell = abilities[id]
    const cast = { origin: { x: 0, z: 2 }, direction: { x: 0, z: -1 }, end: { x: 0, z: -2 },
      length: spell.range, lifetime: spell.duration + (spell.shape === 'line' ? spell.range / spell.speed : 0), age: 0 }
    const visual = this.begin(cast)
    try {
      for (const age of ages) {
        visual.effect.update(age - visual.age)
        visual.age = age
        draw()
      }
    } finally {
      this.release(cast, visual)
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
