import { gen2AbilityMetadata, gen2SpellIds, gen2Vol2SpellIds, type Gen2SpellId } from './gen2-spells'
import { cinematicSpells, cinematicSpellIds } from './cinematic-spells'
import { linearExtSpells, linearExtSpellIds, type LinearExtSpellId } from './linear-ext-spells'
import { drawnSpells, drawnPathLength, isDrawnSpell, pathMinimum, prepareDrawnPath, type DrawnSpellId } from './path-casting'
import { direction, project, travelDistance } from './archery'
import { heading } from './mage'
import { distance, type Point } from './navigation'

type Status = { slow?: number; root?: number }
type Definition = { name: string; description: string; icon: string; color: number; range: number; cooldown: number;
  damage: number; duration: number; animation: string; status?: Status }
type Line = { shape: 'line'; aim: 'facing'; width: number; speed: number }
type Meteor = { shape: 'meteor'; aim: 'cursor'; radius: number; flight: number; pulse: number; pulseDamage: number }
type Beam = { shape: 'beam'; aim: 'facing'; width: number; pulse: number }
type Cinematic = { shape: 'cinematic'; aim: 'cursor' | 'target'; element: string }
type Gen2 = { shape: 'gen2'; aim: 'cursor'; element: string }
type LinearExt = { shape: 'linear-ext'; aim: 'cursor' | 'facing' | 'self'; element: string }
type Field = { shape: 'field'; aim: 'cursor'; radius: number; innerRadius: number }

const combatAbilities = {
  frostLance: { name: 'Frost Lance', description: 'Ice erupts in a line ahead and slows enemies it hits.',
    icon: '❄', color: 0x6ddaff, shape: 'line', aim: 'facing', range: 8.5, width: 0.82, speed: 18,
    damage: 28, status: { slow: 2.6 }, cooldown: 3.5, duration: 0.94, animation: 'QuickCast' },
  stormLance: { name: 'Storm Lance', description: 'Lightning strikes all enemies along a narrow line ahead.',
    icon: 'ϟ', color: 0xb7a4ff, shape: 'line', aim: 'facing', range: 10, width: 0.47, speed: 48,
    damage: 39, cooldown: 4.5, duration: 0.43, animation: 'QuickCast' },
  cinderFall: { name: 'Cinder Fall', description: 'Lob a meteor at the cursor. Its crater deals damage over time.',
    icon: '◆', color: 0xff813f, shape: 'meteor', aim: 'cursor', range: 9.5, radius: 2.65,
    flight: 0.65, pulse: 0.6, pulseDamage: 7, damage: 40, cooldown: 7, duration: 3.05, animation: 'ThrowCast' },
  novaBeam: { name: 'Nova Beam', description: 'Channel a piercing beam along your facing. Moving ends the channel.',
    icon: '✧', color: 0x6cefff, shape: 'beam', aim: 'facing', range: 10.5, width: 0.75,
    pulse: 0.2, damage: 12, cooldown: 7.5, duration: 1.2, animation: 'Channel' },
  voltaicSnare: { name: 'Voltaic Snare', description: 'Drop an electric field at the cursor. Enemies are briefly rooted on entry.',
    icon: '⌁', color: 0xc18aff, shape: 'field', aim: 'cursor', range: 8, radius: 2.45, innerRadius: 0,
    damage: 22, status: { root: 1.3, slow: 1.6 }, cooldown: 6.5, duration: 3.2, animation: 'GroundCast' },
  glacialCrown: { name: 'Glacial Crown', description: 'Raise a ring of ice at the cursor. Its rim damages and slows enemies that cross it.',
    icon: '◇', color: 0x7eeefc, shape: 'field', aim: 'cursor', range: 8, radius: 2.9, innerRadius: 1.85,
    damage: 31, status: { slow: 2.8 }, cooldown: 7, duration: 3.6, animation: 'GroundCast' },
} as const satisfies Record<string, Definition & (Line | Meteor | Beam | Field)>

type CombatAbilityId = keyof typeof combatAbilities
type CinematicId = keyof typeof cinematicSpells
const cinema = Object.fromEntries(cinematicSpellIds.map(id => [id, {
  ...cinematicSpells[id], shape: 'cinematic', animation: 'GroundCast', duration: 30, damage: 0,
}])) as Record<CinematicId, Definition & Cinematic>
const gen2 = Object.fromEntries([...gen2SpellIds, ...gen2Vol2SpellIds].map(id => [id, {
  ...gen2AbilityMetadata[id], shape: 'gen2', aim: 'cursor', animation: 'GroundCast', range: 12, cooldown: 8, duration: 8, damage: 0,
}])) as Record<Gen2SpellId, Definition & Gen2>
const linearExt = Object.fromEntries(linearExtSpellIds.map(id => [id, {
  ...linearExtSpells[id], shape: 'linear-ext', duration: Infinity, damage: 0,
}])) as Record<LinearExtSpellId, Definition & LinearExt>
export const abilities = { ...combatAbilities, ...cinema, ...gen2, ...linearExt, ...drawnSpells }
export const combatAbilityIds = Object.keys(combatAbilities) as CombatAbilityId[]

export type AbilityId = keyof typeof abilities
export const abilityIds = Object.keys(abilities) as AbilityId[]
type Enemy = { id: string; position: Point; hp: number; radius: number }
type World = {
  enemies(): Enemy[]
  clearShot(from: Point, to: Point): boolean
  walkablePoint(point: Point): Point
  hit(id: string, damage: number, status?: Status): void
}
export type AbilityCast = {
  id: AbilityId
  casterId?: string
  origin: Point
  direction: Point
  end: Point
  length: number
  age: number
  lifetime: number
  targetId?: string
  path?: readonly Point[]
  nextPulse: number
  touched: Set<string>
}

function groundPoint(origin: Point, vector: Point, reach: number, walkable: World['walkablePoint']) {
  for (let length = reach; length > 0; length -= 0.12) {
    const point = project(origin, vector, length)
    if (distance(point, walkable(point)) < 0.01) return point
  }
  return { ...origin }
}

function inLine(cast: AbilityCast, enemy: Enemy, length: number, width: number, start: number) {
  const dx = enemy.position.x - cast.origin.x
  const dz = enemy.position.z - cast.origin.z
  const depth = dx * cast.direction.x + dz * cast.direction.z
  const side = Math.abs(dx * cast.direction.z - dz * cast.direction.x)
  return depth >= 0 && depth + enemy.radius >= start && depth <= length + enemy.radius && side <= width + enemy.radius
}

export class AbilityBook {
  casts: AbilityCast[] = []
  private cooldowns = new Map<AbilityId, number>()
  private cooldownOverrides = new Map<AbilityId, number>()

  cooldown(id: AbilityId) { return this.cooldowns.get(id) ?? 0 }
  cooldownDuration(id: AbilityId) { return this.cooldownOverrides.get(id) ?? abilities[id].cooldown }
  get channeling() { return this.casts.some(cast => cast.id === 'novaBeam') }

  setCooldownDuration(id: AbilityId, seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return
    const previous = this.cooldownDuration(id)
    if (previous === seconds) return
    const active = this.cooldowns.get(id)
    if (seconds === abilities[id].cooldown) this.cooldownOverrides.delete(id)
    else this.cooldownOverrides.set(id, seconds)
    if (active === undefined) return
    const remaining = seconds - (previous - active)
    if (remaining > 0) this.cooldowns.set(id, remaining)
    else this.cooldowns.delete(id)
  }

  interruptChannel() {
    this.casts = this.casts.filter(cast => cast.id !== 'novaBeam')
  }

  clear() {
    this.casts = []
    this.cooldowns.clear()
  }

  cast(id: AbilityId, origin: Point, facing: number, cursor: Point | undefined, world: World, targetId?: string) {
    if (this.cooldown(id) > 0) return false
    const skill = abilities[id]
    if (skill.shape === 'drawn-path' || skill.shape === 'beam' && this.channeling) return false
    const forward = heading(facing)
    const candidate = skill.aim === 'target'
      ? world.enemies().find(unit => unit.id === targetId && unit.hp > 0 && distance(origin, unit.position) <= skill.range
        && world.clearShot(origin, unit.position))
      : undefined
    const point = skill.aim === 'self' ? undefined : candidate?.position ?? cursor
    const vector = skill.aim !== 'facing' && point ? direction(origin, point) ?? forward : forward
    const reach = skill.aim !== 'facing' && point ? Math.min(skill.range, distance(origin, point)) : skill.range
    const end = skill.aim === 'facing'
      ? project(origin, vector, travelDistance({ position: origin, direction: vector }, reach, world.clearShot))
      : candidate ? { ...candidate.position } : groundPoint(origin, vector, reach, world.walkablePoint)
    const length = distance(origin, end)
    const lifetime = skill.duration + (skill.shape === 'line' ? length / skill.speed : 0)
    const cast: AbilityCast = { id, origin: { ...origin }, direction: vector, end, length, age: 0, lifetime, targetId: candidate?.id,
      nextPulse: skill.shape === 'meteor' ? skill.flight : 0, touched: new Set() }
    this.register(cast)
    this.resolve(cast, world)
    return true
  }

  castDrawnSpell(id: DrawnSpellId, origin: Point, stroke: readonly Point[], world: World) {
    if (this.cooldown(id) > 0) return undefined
    const skill = drawnSpells[id]
    const path = prepareDrawnPath(origin, stroke, world, skill.range)
    const length = drawnPathLength(path)
    if (length < pathMinimum) return undefined
    const cast: AbilityCast = {
      id, path, origin: path[0], end: path[path.length - 1],
      direction: direction(path[0], path[1])!,
      length, age: 0, lifetime: skill.duration, nextPulse: 0, touched: new Set(),
    }
    this.register(cast)
    return cast
  }

  impactDrawnSpell(cast: AbilityCast, world: World) {
    if (isDrawnSpell(cast.id) && this.casts.includes(cast)) {
      const { radius, damage } = drawnSpells[cast.id]
      this.hitArea(cast, world, radius, 0, damage, undefined, true)
    }
  }

  private register(cast: AbilityCast) {
    // Each spell owns one effect per caster, including when lab cooldowns are shorter than its lifetime.
    this.casts = this.casts.filter(active => active.id !== cast.id)
    this.casts.push(cast)
    const cooldown = this.cooldownDuration(cast.id)
    if (cooldown > 0) this.cooldowns.set(cast.id, cooldown)
  }

  step(dt: number, world: World) {
    for (const [id, remaining] of this.cooldowns) {
      if (remaining <= dt) this.cooldowns.delete(id)
      else this.cooldowns.set(id, remaining - dt)
    }
    for (const cast of this.casts) {
      const previousAge = cast.age
      cast.age = Math.min(cast.age + dt, cast.lifetime)
      this.resolve(cast, world, previousAge)
    }
    this.casts = this.casts.filter(cast => cast.age < cast.lifetime)
  }

  finish(cast: AbilityCast) {
    this.casts = this.casts.filter(active => active !== cast)
  }

  private resolve(cast: AbilityCast, world: World, previousAge = 0) {
    const skill: Definition & (Line | Meteor | Beam | Field | Cinematic | Gen2 | LinearExt | typeof drawnSpells[DrawnSpellId]) = abilities[cast.id]
    if (skill.shape === 'cinematic' || skill.shape === 'gen2' || skill.shape === 'linear-ext' || skill.shape === 'drawn-path') return
    if (skill.shape === 'meteor' || skill.shape === 'beam') {
      while (cast.nextPulse <= cast.age + 0.00001 && cast.nextPulse < cast.lifetime - 0.00001) {
        if (skill.shape === 'beam') {
          this.hitLine(cast, world, cast.length, skill.width, skill.damage)
        } else {
          const impact = cast.nextPulse === skill.flight
          this.hitArea(cast, world, skill.radius, 0, impact ? skill.damage : skill.pulseDamage)
        }
        cast.nextPulse += skill.pulse
      }
    } else if (skill.shape === 'line') {
      const front = cast.age * skill.speed
      const start = previousAge * skill.speed
      if (cast.age > 0 && start <= cast.length) {
        this.hitLine(cast, world, Math.min(front, cast.length), skill.width, skill.damage, skill.status, start)
      }
    } else {
      this.hitArea(cast, world, skill.radius, skill.innerRadius, skill.damage, skill.status, true)
    }
  }

  private hitLine(cast: AbilityCast, world: World, length: number, width: number, damage: number, status?: Status, start?: number) {
    if (cast.length < 0.05) return
    for (const enemy of world.enemies()) {
      if (!inLine(cast, enemy, length, width, start ?? 0) || !world.clearShot(cast.origin, enemy.position)) continue
      this.hit(cast, world, enemy, damage, status, start !== undefined)
    }
  }

  private hitArea(cast: AbilityCast, world: World, radius: number, inner: number, damage: number, status?: Status, once = false) {
    for (const enemy of world.enemies()) {
      const gap = distance(cast.end, enemy.position)
      if (gap < inner || gap > radius || !world.clearShot(cast.end, enemy.position)) continue
      this.hit(cast, world, enemy, damage, status, once)
    }
  }

  private hit(cast: AbilityCast, world: World, enemy: Enemy, damage: number, status?: Status, once = false) {
    if (!enemy.hp || once && cast.touched.has(enemy.id)) return
    if (once) cast.touched.add(enemy.id)
    world.hit(enemy.id, damage, status)
  }
}
