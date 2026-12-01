import { arena, distance, type Point } from './navigation'

export const snare = { radius: 2.2, range: 6.5, duration: 8, damage: 36, slow: 4.5 } as const
export type Trap = { center: Point; remaining: number }
export type Projectile = {
  kind: 'arrow' | 'arcane'
  speed: number
  position: Point
  direction: Point
  remaining: number
  radius: number
  damage: number
  pierce: boolean
  slow: number
  hit: Set<string>
}

export function direction(from: Point, to: Point) {
  const gap = distance(from, to)
  return gap > 0.001 ? { x: (to.x - from.x) / gap, z: (to.z - from.z) / gap } : null
}

export function project(point: Point, vector: Point, length: number): Point {
  return { x: point.x + vector.x * length, z: point.z + vector.z * length }
}

export function contactDistance(arrow: Projectile, point: Point, length: number, radius: number) {
  const dx = point.x - arrow.position.x
  const dz = point.z - arrow.position.z
  const along = dx * arrow.direction.x + dz * arrow.direction.z
  const cross = dx * arrow.direction.z - dz * arrow.direction.x
  if (Math.abs(cross) > radius) return null
  const half = Math.sqrt(Math.max(0, radius * radius - cross * cross))
  if (along + half < 0 || along - half > length) return null
  return Math.max(0, along - half)
}

export function travelDistance(arrow: Pick<Projectile, 'position' | 'direction'>, length: number,
  clear: (from: Point, to: Point) => boolean) {
  const valid = (value: number) => {
    const point = project(arrow.position, arrow.direction, value)
    return Math.abs(point.x) <= arena.x && Math.abs(point.z) <= arena.z && clear(arrow.position, point)
  }
  if (valid(length)) return length
  let low = 0
  let high = length
  for (let attempt = 0; attempt < 8; attempt++) {
    const middle = (low + high) / 2
    if (valid(middle)) low = middle
    else high = middle
  }
  return low
}
