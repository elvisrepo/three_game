import { arena, type Point } from './navigation'

export type HeatLane = { x: number; width: number; depth: number }
const centers = [-9.5, -5.7, -1.9, 1.9, 5.7, 9.5]
export const heat = { warning: 1.42, duration: 3.2, interval: 0.68, damage: 15 } as const

export function chooseHeatLanes(player: Point, sequence: number): HeatLane[] {
  const nearest = centers.reduce((best, x, index) =>
    Math.abs(x - player.x) < Math.abs(centers[best] - player.x) ? index : best, 0)
  const others = centers.filter((_, index) => Math.abs(index - nearest) > 1)
  return [centers[nearest], others[sequence % others.length]]
    .map(x => ({ x, width: 3.55, depth: arena.z * 2 - 0.3 }))
}

export function laneContains(lane: HeatLane, point: Point) {
  return Math.abs(point.x - lane.x) <= lane.width / 2 && Math.abs(point.z) <= lane.depth / 2
}
