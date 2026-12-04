import type { Point } from './navigation'
import type { Zone } from './world'

export const stormKeys = ['q', 'w', 'e', 'r'] as const
export type StormSkill = typeof stormKeys[number]
export const stormSkills = {
  q: { name: 'Astral Torrent', icon: '✧', mana: 18, cooldown: 5.5, duration: 1.55, windup: 0.27, pulse: 0.24, radius: 0.53 },
  w: { name: 'Celestial Flight', icon: '⤢', mana: 16, cooldown: 9, duration: 0.72 },
  e: { name: 'Gravity Well', icon: '◎', mana: 25, cooldown: 12, duration: 3.6, pulse: 0.60, damage: 6, pull: 1.55 },
  r: { name: 'Falling Star', icon: '✦', mana: 38, cooldown: 42, duration: 1.95, impact: 0.88, stun: 2, bossStun: 0.65 },
} as const

export function stormPower(fragments: number) {
  // Gradual gains approach an upper limit so long runs stay within the encounter scale.
  const power = fragments / (fragments + 24)
  return {
    beamRange: 8.5 + 5.5 * power, beamDamage: Math.round(8 + 12 * power),
    flightRange: 5.4 + 5.3 * power, wellRadius: 2.25 + 2.45 * power,
    starRadius: 3.1 + 3.4 * power, starDamage: Math.round(62 + 78 * power),
  }
}

export type StormCast = {
  skill: Exclude<StormSkill, 'w'>
  origin: Point
  center: Point
  radius: number
  damage: number
  elapsed: number
  nextHit: number
  credited: Set<string>
}

const stormDungeon: Partial<Record<Zone, string>> = {
  sluice: 'floodgate', cistern: 'floodgate', guardian: 'floodgate',
  intake: 'pumpworks', furnace: 'pumpworks', heroic: 'heroic',
  emberhall: 'embervault', roost: 'embervault', crucible: 'crucible',
}
export const stormRun = (zone: Zone) => stormDungeon[zone] ?? zone
