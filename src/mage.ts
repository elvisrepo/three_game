import { direction, project } from './archery'
import { distance, type Point } from './navigation'

export const frostField = { distance: 5.8, duration: 3.0, slow: 1.25 } as const
export const wildfire = { distance: 6.2, duration: 3.4, radius: 3.1, damage: 20 } as const
export type MageField = {
  kind: 'frost' | 'wildfire'
  center: Point; radius: number; duration: number; remaining: number
  damage: number; burn: number; touched: Set<string>
}

export function heading(facing: number): Point {
  return { x: Math.sin(facing), z: Math.cos(facing) }
}

export function blinkLanding(origin: Point, facing: number, cursor: Point | undefined, range: number,
  walkable: (point: Point) => Point) {
  const vector = cursor ? direction(origin, cursor) : heading(facing)
  if (!vector) return null
  const reach = cursor ? Math.min(range, distance(origin, cursor)) : range
  for (let length = reach; length >= 0.18; length -= 0.12) {
    const point = project(origin, vector, length)
    if (distance(point, walkable(point)) < 0.01) return point
  }
  return null
}
