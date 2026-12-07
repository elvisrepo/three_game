import { project, travelDistance } from './archery'
import { heading } from './mage'
import { distance, type Obstacle, type Point, type WalkBounds } from './navigation'

export const crucibleChamber = { halfWidth: 17, back: -16 }
export const crucibleEntranceHalfWidth = 13
export const crucibleBounds: WalkBounds = {
  minX: -crucibleChamber.halfWidth, maxX: crucibleChamber.halfWidth, minZ: crucibleChamber.back, maxZ: 40,
}
export const crucibleBridge = { near: 24, far: 10, halfWidth: 2.65 }
export const crucibleGate: Obstacle = { x: 0, z: crucibleBridge.near, width: crucibleBridge.halfWidth * 2, depth: 0.46 }
export const crucibleFireLane = {
  x: 0, z: 32, width: 3.6, depth: 10,
  warning: 1.5, burn: 2.05, pulse: 0.65, recovery: 3, damage: 10,
}

export function inCrucibleFireLane(point: Point) {
  const lane = crucibleFireLane
  return Math.abs(point.x - lane.x) <= lane.width / 2 && Math.abs(point.z - lane.z) <= lane.depth / 2
}

export const cruciblePiers: readonly Obstacle[] = [
  { x: -4.1, z: -0.4, width: 2.2, depth: 1.65 },
  { x: 4.1, z: -0.4, width: 2.2, depth: 1.65 },
  { x: 0, z: 2.5, width: 2.35, depth: 1.65 },
]
export const crucibleEntranceCover: readonly Obstacle[] = [
  { x: -7.35, z: 32.25, width: 2.55, depth: 2.05 },
  { x: 7.35, z: 29.0, width: 2.55, depth: 2.05 },
]
const lavaBankWidth = crucibleBounds.maxX - crucibleBridge.halfWidth + 1
const entranceBankWidth = crucibleChamber.halfWidth - crucibleEntranceHalfWidth + 1
export const crucibleBlockers: readonly Obstacle[] = [
  ...cruciblePiers, ...crucibleEntranceCover,
  ...[-1, 1].map(side => ({
    x: side * (crucibleBridge.halfWidth + lavaBankWidth / 2),
    z: (crucibleBridge.near + crucibleBridge.far) / 2,
    width: lavaBankWidth,
    depth: crucibleBridge.near - crucibleBridge.far,
  })),
  ...[-1, 1].map(side => ({
    x: side * (crucibleEntranceHalfWidth + entranceBankWidth / 2),
    z: (crucibleBounds.maxZ + crucibleBridge.near) / 2,
    width: entranceBankWidth,
    depth: crucibleBounds.maxZ - crucibleBridge.near,
  })),
]
export const crucibleTiming = { beam: 1.38, mark: 1.24, afterBeam: 0.65, recovery: 2.75, pulse: 0.55, release: 0.32 }
export const crucibleDamage = { beam: 36, seal: 30, pulse: 11 }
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
