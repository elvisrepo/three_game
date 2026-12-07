import { isSharedLinearExt } from './linear-ext-spells'
import { isDrawnSpell, pathMinimum } from './path-casting'
import { abilities, AbilityBook, type AbilityCast, type AbilityId } from './abilities'
import { distance, type Point } from './navigation'
import { travelDistance } from './archery'

export const labEnemyLimits = { count: 8, hp: 10000, armor: 500, damagePercent: 300, spells: 8 }
export type LabEnemyBuild = { armor: number; damagePercent: number; nativeAttacks: boolean; spells: readonly AbilityId[] }
type SpellWarning = { id: AbilityId; from: Point; end: Point; radius: number; innerRadius: number; line: boolean; remaining: number; duration: number }
type LabSpellWorld = Parameters<AbilityBook['cast']>[4]

export class LabEnemySpells {
  readonly book = new AbilityBook()
  warning: SpellWarning | null = null
  private cooldowns = new Map<AbilityId, number>()
  private next = 0
  private recovery = 0
  buff: { id: AbilityId; remaining: number } | null = null
  impact: SpellWarning | null = null

  constructor(private casterId: string, private ids: readonly AbilityId[]) {}

  get gen2Cast() { return this.book.casts.find(cast => abilities[cast.id].shape === 'gen2') }

  finishGen2(cast: AbilityCast) {
    this.book.finish(cast)
    this.recovery = 0.8
  }

  step(dt: number, world: LabSpellWorld) {
    const wasCastingGen2 = !!this.gen2Cast
    this.book.step(dt, world)
    this.recovery = Math.max(0, this.recovery - dt)
    if (wasCastingGen2 && !this.gen2Cast) this.recovery = 0.8
    for (const [id, remaining] of this.cooldowns) {
      if (remaining <= dt) this.cooldowns.delete(id)
      else this.cooldowns.set(id, remaining - dt)
    }
    if (this.buff && (this.buff.remaining -= dt) <= 0) this.buff = null
    if (this.impact && (this.impact.remaining -= dt) <= 0) this.impact = null
  }

  begin(origin: Point, target: Point, world: LabSpellWorld) {
    if (this.recovery > 0 || this.book.channeling || this.gen2Cast) return false
    const gap = distance(origin, target)
    const index = this.ids.findIndex((_, offset) => {
      const id = this.ids[(this.next + offset) % this.ids.length]
      const spell = abilities[id]
      return !this.cooldowns.has(id) && (spell.aim === 'self' ? gap <= 7
        : gap <= spell.range && (!isDrawnSpell(id) || gap >= pathMinimum) && world.clearShot(origin, target))
    })
    if (index < 0) return false
    const id = this.ids[(this.next + index) % this.ids.length]
    this.next = (this.next + index + 1) % this.ids.length
    const spell = abilities[id]
    const from = { ...origin }
    const line = spell.aim === 'facing'
    const length = line && gap > 0 ? travelDistance({
      position: from, direction: { x: (target.x - from.x) / gap, z: (target.z - from.z) / gap },
    }, spell.range, world.clearShot) : gap
    const end = line && gap > 0
      ? { x: from.x + (target.x - from.x) * length / gap, z: from.z + (target.z - from.z) * length / gap }
      : spell.aim === 'self' ? from : { ...target }
    const radius = 'radius' in spell ? spell.radius : 'width' in spell ? spell.width : spell.aim === 'self' ? 0.85 : line ? 0.95 : spell.aim === 'target' ? 1.5 : 2.55
    const duration = spell.aim === 'self' ? 0.6 : spell.shape === 'meteor' ? 0.5 : 0.85
    this.warning = { id, from, end, radius, line, innerRadius: 'innerRadius' in spell ? spell.innerRadius : 0, duration, remaining: duration }
    return true
  }

  release(dt: number, world: LabSpellWorld) {
    const warning = this.warning
    if (!warning || (warning.remaining -= dt) > 0) return false
    this.warning = null
    const { id, from, end, radius, line } = warning
    const spell = abilities[id]
    this.cooldowns.set(id, Math.max(3, spell.cooldown))
    this.recovery = 0.8
    if (isDrawnSpell(id)) {
      const cast = this.book.castDrawnSpell(id, from, [end], world)
      if (cast) cast.casterId = this.casterId
    } else if (spell.shape === 'line' || spell.shape === 'beam' || spell.shape === 'meteor' || spell.shape === 'field') {
      if (this.book.cast(id, from, Math.atan2(end.x - from.x, end.z - from.z), end, world)) {
        this.book.casts[this.book.casts.length - 1].casterId = this.casterId
      }
    } else if (spell.aim === 'self') {
      this.buff = { id, remaining: 4 }
    } else {
      if (spell.shape === 'gen2') {
        const length = distance(from, end)
        const direction = length ? { x: (end.x - from.x) / length, z: (end.z - from.z) / length } : { x: 0, z: 1 }
        this.book.casts.push({
          id, casterId: this.casterId, origin: from, end, direction, length,
          age: 0, lifetime: spell.duration, nextPulse: 0, touched: new Set(),
        })
      } else if (isSharedLinearExt(id)) {
        if (this.book.cast(id, from, Math.atan2(end.x - from.x, end.z - from.z), end, world)) {
          this.book.casts[this.book.casts.length - 1].casterId = this.casterId
        }
      } else {
        this.impact = { ...warning, remaining: 0.42, duration: 0.42 }
      }
      const [target] = world.enemies()
      if (!target?.hp) return true
      const dx = end.x - from.x, dz = end.z - from.z, length = Math.hypot(dx, dz)
      const x = target.position.x - from.x, z = target.position.z - from.z
      const along = length > 0 ? (x * dx + z * dz) / length : 0
      const across = length > 0 ? Math.abs(x * dz - z * dx) / length : Infinity
      const hit = line ? along >= 0 && along <= length && across <= radius : distance(end, target.position) <= radius
      if (hit && world.clearShot(line ? from : end, target.position)) world.hit(target.id, spell.damage || 24)
    }
    return true
  }
}
