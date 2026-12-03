import { project, travelDistance } from './archery'
import { heading } from './mage'
import { distance, type Obstacle, type Point } from './navigation'

export const cruciblePiers: readonly Obstacle[] = [
  { x: -4.1, z: -0.4, width: 2.2, depth: 1.65 },
  { x: 4.1, z: -0.4, width: 2.2, depth: 1.65 },
  { x: 0, z: 2.5, width: 2.35, depth: 1.65 },
]
export const crucibleTiming = { beam: 1.38, mark: 1.24, afterBeam: 0.65, recovery: 2.75, release: 0.32 }
export const crucibleMarkRadius = 2.65
export const crucibleBeamWidth = 1.05

export function crucibleBeam(origin: Point, facing: number, clearShot: (from: Point, to: Point) => boolean) {
  const direction = heading(facing)
  const length = travelDistance({ position: origin, direction }, 18, clearShot)
  return { origin: { ...origin }, end: project(origin, direction, length), direction, length }
}

export function beamContains(beam: ReturnType<typeof crucibleBeam>, point: Point) {
  const dx = point.x - beam.origin.x
  const dz = point.z - beam.origin.z
  const along = dx * beam.direction.x + dz * beam.direction.z
  const across = dx * beam.direction.z - dz * beam.direction.x
  return along >= 0 && along <= beam.length && Math.abs(across) <= crucibleBeamWidth
}

export function nearestCruciblePier(point: Point): Point {
  const { x, z } = cruciblePiers.reduce((nearest, pier) => distance(point, pier) < distance(point, nearest) ? pier : nearest)
  return { x, z }
}
