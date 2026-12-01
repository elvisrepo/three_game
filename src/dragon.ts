import type { Strike } from './guardian'
import { distance, type Point } from './navigation'

export const breathHalfAngle = 0.62
const muzzleOffset = 2.30
export const dragonTiming = { breath: 1.36, tail: 1.03, dive: 1.76, recovery: 0.42 } as const

export function dragonClip(pattern: Strike['pattern'], phase: 'Windup' | 'Release') {
  if (pattern === 'breath') return 'Breath' + phase
  if (pattern === 'tail') return 'Tail' + phase
  if (pattern === 'dive') return 'Dive' + phase
  return null
}

export function dragonStrike(position: Point, facing: number, player: Point, sequence: number,
  walkable: (point: Point) => Point): Strike {
  const gap = distance(position, player)
  if ((sequence % 3 === 0 && gap <= 9.2) || (sequence % 3 === 1 && gap > 4.5)) {
    const center = { x: position.x + Math.sin(facing) * muzzleOffset, z: position.z + Math.cos(facing) * muzzleOffset }
    return { center, radius: 8.6, facing, arc: breathHalfAngle, pattern: 'breath',
      duration: dragonTiming.breath, remaining: dragonTiming.breath, damage: 31 }
  }
  if (sequence % 3 === 1) {
    return { center: { ...position }, radius: 4.25, pattern: 'tail',
      duration: dragonTiming.tail, remaining: dragonTiming.tail, damage: 29 }
  }
  return { center: walkable(player), origin: { ...position }, radius: 2.75, pattern: 'dive',
    duration: dragonTiming.dive, remaining: dragonTiming.dive, damage: 35 }
}

export function flightPosition(strike: Strike): Point {
  const start = strike.origin!
  const progress = Math.max(0, Math.min(1, (1 - strike.remaining / strike.duration - 0.38) / 0.62))
  const flight = progress * progress * (3 - 2 * progress)
  return { x: start.x + (strike.center.x - start.x) * flight, z: start.z + (strike.center.z - start.z) * flight }
}
