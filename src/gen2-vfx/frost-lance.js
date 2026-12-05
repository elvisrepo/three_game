import { Color, DoubleSide, Group, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu'
import {
  attribute, clamp, dot, float, floor, mix, normalView, positionLocal, positionViewDirection, positionWorld,
  smoothstep, uniform,
} from 'three/tsl'
import { abilities } from '../abilities'
import { FrostLance } from '../spell-vfx/FrostLance'
import { LAYER, setLayerRecursive } from './core/Layers.js'
import { hash13, ridged, snoise3 } from './shaders/tsl/noise.js'

// Port the original ice surface to TSL. FrostLance still owns the crystal
// geometry, instancing and eruption timing used by the legacy renderer.
function iceMaterial(time) {
  const material = new MeshStandardNodeMaterial({
    roughness: 0.16, flatShading: true, transparent: true, side: DoubleSide, depthWrite: true, forceSinglePass: true,
  })
  material.name = 'Frost Lance ice (TSL)'
  const deep = uniform(new Color(0x144a7c)), ice = uniform(new Color(0xbfe6ff))
  const rim = uniform(new Color(0xeaf7ff)), core = uniform(new Color(0x9adcff))
  const seed = attribute('aSeed', 'float')
  const birth = attribute('aBirth', 'float')
  const ndv = clamp(dot(normalView, positionViewDirection), 0, 1).toVar()
  const rimAmount = float(1).sub(ndv).pow(2.4).toVar()
  const cracks = smoothstep(0.55, 0.98, ridged(positionWorld.mul(6.5).add(seed.mul(37)), 2).mul(1.25)).toVar()
  const veinNoise = snoise3(positionLocal.mul(12.8).add(seed.mul(11))).mul(0.5).add(0.5).toVar()
  const veins = smoothstep(0.38, 0.94, veinNoise).toVar()
  const rime = float(1).sub(smoothstep(0, 0.55, positionLocal.y)).mul(veinNoise)
  const thickness = ndv.mul(1.15).clamp()
  const body = mix(mix(mix(mix(ice, deep, thickness), rim, veins.mul(0.2475)), rim, cracks.mul(0.248)), rim, rime.mul(0.5))
  material.colorNode = body.mul(mix(1, ndv.mul(0.9).add(0.55), 0.68))
  const glint = hash13(floor(positionWorld.mul(34)).add(seed.mul(23)))
  const sparkle = glint.pow(14).mul(time.mul(3).add(glint.mul(41)).sin().mul(0.35).add(0.65))
    .mul(smoothstep(0, 0.7, rimAmount.mul(2.3).add(0.3)))
  const glow = rim.mul(rimAmount.mul(2).add(sparkle.mul(2.4)))
    .add(core.mul(cracks.mul(0.744).add(veins.mul(0.23625)).add(birth.mul(3.2)))).mul(1.35).toVar()
  material.emissiveNode = glow.div(glow.mul(0.22).add(1))
  material.opacityNode = clamp(rimAmount.mul(1.15).add(0.62).mul(0.96).add(cracks.mul(0.12)), 0, 1)
  return material
}

const frost = abilities.frostLance

export class LiveFrostLance {
  constructor(scene) {
    this.scene = scene
    this.casts = new Map()
    this.pool = []
  }

  begin(cast) {
    let visual = this.pool.pop()
    if (!visual) {
      const group = new Group()
      const time = uniform(0)
      const effect = new FrostLance(group, () => iceMaterial(time), time)
      setLayerRecursive(group, LAYER.VFX)
      this.scene.add(group)
      visual = { effect, group, age: 0 }
    }
    visual.group.visible = true
    visual.age = 0
    visual.effect.cast(new Vector3(cast.origin.x, 0, cast.origin.z),
      new Vector3(cast.direction.x, 0, cast.direction.z), cast.length, frost.width, frost.speed, cast.lifetime)
    this.casts.set(cast, visual)
    return visual
  }

  release(cast, visual) {
    visual.effect.clear()
    visual.group.visible = false
    this.pool.push(visual)
    this.casts.delete(cast)
  }

  update(casts) {
    for (const [cast, visual] of this.casts) if (!casts.includes(cast)) this.release(cast, visual)
    for (const cast of casts) {
      const visual = this.casts.get(cast) ?? this.begin(cast)
      visual.effect.update(cast.age - visual.age)
      visual.age = cast.age
    }
  }

  prepare(draw) {
    // Exercise the same instanced material and post passes as a live cast.
    const cast = { origin: { x: 0, z: 2 }, direction: { x: 0, z: -1 }, length: frost.range,
      lifetime: frost.duration + frost.range / frost.speed, age: 0.65 }
    try {
      this.update([cast])
      draw()
    } finally {
      this.update([])
    }
  }
}
