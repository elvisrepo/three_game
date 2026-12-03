import { distance, type Point } from './navigation'
import type { HeatLane } from './pumpworks'

export const sweepHalfAngle = 1.05
export type Strike = {
  center: Point; radius: number; remaining: number; duration: number; damage: number
  pattern?: 'sweep' | 'sigils' | 'heat' | 'boiler' | 'breath' | 'tail' | 'dive' | 'crucible-beam' | 'crucible-mark'
  beam?: ReturnType<typeof import('./crucible').crucibleBeam>
  facing?: number; arc?: number; origin?: Point; extra?: Point[]; lanes?: HeatLane[]
}

export function guardianStrike(position: Point, facing: number, player: Point, sequence: number,
  walkable: (point: Point) => Point): Strike {
  if (sequence % 2 === 0 && distance(position, player) <= 5.25) {
    return { center: { ...position }, radius: 4.85, facing, pattern: 'sweep', duration: 1.22, remaining: 1.22, damage: 28 }
  }
  const extra: Point[] = []
  for (const offset of [-2.8, 2.8]) {
    const point = walkable({ x: player.x + Math.cos(facing) * offset, z: player.z - Math.sin(facing) * offset })
    if (distance(point, player) > 1.9 && extra.every(other => distance(other, point) > 1.9)) extra.push(point)
  }
  return { center: { ...player }, radius: 1.5, extra, pattern: 'sigils', duration: 1.48, remaining: 1.48, damage: 24 }
}

export function strikeContains(strike: Strike, point: Point) {
  if (strike.pattern === 'sweep' || strike.pattern === 'breath') {
    const gap = distance(strike.center, point)
    if (gap < 0.0001) return true
    const facing = strike.facing!
    const projection = ((point.x - strike.center.x) * Math.sin(facing)
      + (point.z - strike.center.z) * Math.cos(facing)) / gap
    return gap <= strike.radius && projection >= Math.cos(strike.arc ?? sweepHalfAngle)
  }
  return distance(strike.center, point) <= strike.radius
    || !!strike.extra?.some(center => distance(center, point) <= strike.radius)
}
