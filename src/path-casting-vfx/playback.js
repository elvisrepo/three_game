import { CurvePath, LineCurve3, Vector3 } from 'three'
import { AbilityPhase } from './abilities/Ability.js'
import { EarthAbility } from './abilities/EarthAbility.js'
import { FireAbility } from './abilities/FireAbility.js'
import { WaterAbility } from './abilities/WaterAbility.js'

const drivers = { fireTrail: FireAbility, waterSurge: WaterAbility, faultLine: EarthAbility }

export function flightCurve(path) {
  const curve = new CurvePath()
  const points = path.map(({ x, z }) => new Vector3(x, 0, z))
  for (let i = 1; i < points.length; i++) {
    if (!points[i].equals(points[i - 1])) curve.add(new LineCurve3(points[i - 1], points[i]))
  }
  return curve
}

export function advancePathAbility(ability, dt) {
  const wasTravelling = ability.phase === AbilityPhase.TRAVEL
  ability.update(dt)
  return wasTravelling && ability.phase === AbilityPhase.IMPACT
}

/** The same drawn spell can be in flight from several casters. */
export class PathCastPlayback {
  active = new Map()

  constructor(context) {
    this.context = context
    this.pool = new Map(Object.keys(drivers).map(id => [id, []]))
  }

  acquire(id) {
    const cached = this.pool.get(id).pop()
    if (cached) return cached
    const ability = new drivers[id](this.context)
    this.context.scene.add(ability.group)
    return ability
  }

  release(id, ability) {
    ability.destroy()
    this.pool.get(id).push(ability)
  }

  sync(casts) {
    for (const [cast, { ability }] of this.active) {
      if (casts.includes(cast)) continue
      this.release(cast.id, ability)
      this.active.delete(cast)
    }
    for (const cast of casts) {
      if (this.active.has(cast)) continue
      const ability = this.acquire(cast.id)
      ability.spawn(flightCurve(cast.path))
      this.active.set(cast, { ability, tail: 0 })
    }
  }

  advance(game, dt) {
    for (const [cast, record] of this.active) {
      if (advancePathAbility(record.ability, dt)) game.impactDrawnSpell(cast)
      if (!record.ability.isFinished) continue
      record.tail += dt
      if (record.tail < 1.2) continue
      game.finishDrawnSpell(cast)
      this.release(cast.id, record.ability)
      this.active.delete(cast)
    }
  }

  reset() {
    for (const [cast, { ability }] of this.active) this.release(cast.id, ability)
    this.active.clear()
  }

  dispose() {
    this.reset()
    for (const pool of this.pool.values()) {
      for (const ability of pool) {
        ability.group.removeFromParent()
        ability.dispose()
      }
      pool.length = 0
    }
  }
}
