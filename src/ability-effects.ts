import * as THREE from 'three'
import { abilities, AbilityBook, combatAbilityIds, type AbilityCast, type AbilityId } from './abilities'
import { FrostLance } from './spell-vfx/FrostLance'
import { StormLance } from './spell-vfx/StormLance'
import { MeteorRocks } from './spell-vfx/MeteorRocks'
import { MeteorImpact } from './spell-vfx/MeteorImpact'
import { NovaBeam } from './spell-vfx/NovaBeam'
import { SnareTrap } from './spell-vfx/SnareTrap'
import { GlacialCrown } from './spell-vfx/GlacialCrown'
import { frame } from './spell-vfx/handcastFrame'

type EffectDriver = {
  begin(cast: AbilityCast, origin: THREE.Vector3, direction: THREE.Vector3): void
  update(dt: number): void
  clear(): void
}

const drivers = {
  frostLance(group) {
    const skill = abilities.frostLance
    const effect = new FrostLance(group)
    return {
      begin: (cast, origin, direction) => effect.cast(origin, direction, cast.length, skill.width, skill.speed, cast.lifetime),
      update: dt => effect.update(dt),
      clear: () => effect.clear(),
    }
  },
  stormLance(group) {
    const skill = abilities.stormLance
    const effect = new StormLance(group)
    return {
      begin: (cast, origin, direction) => effect.cast(origin, direction, cast.length, skill.speed, cast.lifetime),
      update: dt => effect.update(dt),
      clear: () => effect.clear(),
    }
  },
  cinderFall(group) {
    const skill = abilities.cinderFall
    const rocks = new MeteorRocks(group)
    const impact = new MeteorImpact(group)
    return {
      begin(cast, origin) {
        rocks.cast(origin, cast.end.x, cast.end.z, skill.flight)
        impact.cast(origin, cast.end.x, cast.end.z, skill.radius, skill.flight, cast.lifetime)
      },
      update(dt) {
        rocks.update(dt)
        impact.update(dt)
      },
      clear() {
        rocks.clear()
        impact.clear()
      },
    }
  },
  novaBeam(group) {
    const skill = abilities.novaBeam
    const effect = new NovaBeam(group)
    return {
      begin: (cast, origin, direction) => effect.cast(origin, direction, cast.length, skill.width, cast.lifetime),
      update: dt => effect.update(dt),
      clear: () => effect.clear(),
    }
  },
  voltaicSnare(group) {
    const skill = abilities.voltaicSnare
    const effect = new SnareTrap(group)
    return {
      begin: (cast, origin) => effect.cast(origin, cast.end.x, cast.end.z, skill.radius, cast.lifetime),
      update: dt => effect.update(dt),
      clear: () => effect.clear(),
    }
  },
  glacialCrown(group) {
    const skill = abilities.glacialCrown
    const effect = new GlacialCrown(group)
    return {
      begin: cast => effect.cast(cast.end.x, cast.end.z, skill.innerRadius, skill.radius, cast.lifetime),
      update: dt => effect.update(dt),
      clear: () => effect.clear(),
    }
  },
} satisfies Record<typeof import('./abilities').combatAbilityIds[number], (group: THREE.Group) => EffectDriver>

type EffectModel = { group: THREE.Group; driver: EffectDriver; cast: AbilityCast | null; age: number }

function isCombatAbility(id: AbilityId): id is keyof typeof drivers {
  return Object.hasOwn(drivers, id)
}

export class AbilityEffects {
  readonly group = new THREE.Group()
  private readonly models = new Map<string, EffectModel>()
  private readonly origin = new THREE.Vector3()
  private readonly direction = new THREE.Vector3()

  async prepare(draw: () => void, onProgress: (prepared: number, total: number) => void, spells: readonly AbilityId[] = combatAbilityIds) {
    const preview = new AbilityBook()
    const world: Parameters<AbilityBook['cast']>[4] = {
      enemies: () => [],
      clearShot: () => true,
      walkablePoint: point => point,
      hit() {},
    }
    const origin = { x: 0, z: 2 }
    const target = { x: 0, z: -3 }
    const tick = 1 / 60
    const total = spells.length
    onProgress(0, total)
    for (const [index, id] of spells.entries()) {
      await new Promise(resolve => setTimeout(resolve, 0))
      preview.cast(id, origin, Math.PI, target, world)
      const drawn = new Set<THREE.Object3D>()
      try {
        while (preview.casts.length) {
          this.update(preview.casts, preview.casts[0].age)
          // Draw newly visible geometry and particles as each phase starts.
          const previousCount = drawn.size
          this.group.traverseVisible(object => {
            if (object instanceof THREE.InstancedMesh && object.count === 0) return
            if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) drawn.add(object)
          })
          if (drawn.size > previousCount) draw()
          preview.step(tick, world)
        }
      } finally {
        this.update([], 0)
      }
      onProgress(index + 1, total)
    }
  }

  update(casts: readonly AbilityCast[], time: number) {
    if (!casts.length && !this.models.size) return
    frame.uTime.value = time
    for (const model of this.models.values()) model.group.visible = false
    for (const cast of casts) {
      if (!isCombatAbility(cast.id)) continue
      const key = cast.casterId ? cast.casterId + ':' + cast.id : cast.id
      let model = this.models.get(key)
      if (!model) {
        const group = new THREE.Group()
        model = { group, driver: drivers[cast.id](group), cast: null, age: 0 }
        this.group.add(group)
        this.models.set(key, model)
      }
      if (model.cast !== cast) {
        if (model.cast) model.driver.clear()
        model.cast = cast
        model.age = 0
        this.origin.set(cast.origin.x, 0, cast.origin.z)
        this.direction.set(cast.direction.x, 0, cast.direction.z)
        model.driver.begin(cast, this.origin, this.direction)
      }
      model.group.visible = true
      model.driver.update(cast.age - model.age)
      model.age = cast.age
    }
    for (const model of this.models.values()) {
      if (!model.cast || model.group.visible) continue
      model.driver.clear()
      model.cast = null
    }
  }
}
