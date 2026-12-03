export type Point = { x: number; z: number }
export type Obstacle = Point & { width: number; depth: number }
export type WalkBounds = { minX: number; maxX: number; minZ: number; maxZ: number }

export const arena = { x: 13, z: 10 }
export const obstacles: Obstacle[] = [
  { x: -4.5, z: -0.2, width: 3.4, depth: 2.5 },
  { x: 5.2, z: -2.2, width: 2.7, depth: 2.7 },
  { x: 3.9, z: 4.6, width: 3, depth: 1.3 },
]

const clearance = 0.66
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
export function createNavigation(blockers: readonly Obstacle[], bounds: WalkBounds = {
  minX: -arena.x, maxX: arena.x, minZ: -arena.z, maxZ: arena.z,
}) {
  const collider = (margin: number) => blockers.map(({ x, z, width, depth }) => ({
    min: { x: x - width / 2 - margin, z: z - depth / 2 - margin },
    max: { x: x + width / 2 + margin, z: z + depth / 2 + margin },
  }))
  const boxes = collider(clearance)
  const shotBoxes = collider(0)
  function contains(point: Point) {
    return point.x >= bounds.minX && point.x <= bounds.maxX && point.z >= bounds.minZ && point.z <= bounds.maxZ
  }

  const corners = boxes.flatMap(({ min, max }) =>
    [min.x - 0.04, max.x + 0.04].flatMap(x => [min.z - 0.04, max.z + 0.04].map(z => ({ x, z }))),
  ).filter(contains)

  function walkablePoint(point: Point): Point {
    const result = {
      x: clamp(point.x, bounds.minX + clearance, bounds.maxX - clearance),
      z: clamp(point.z, bounds.minZ + clearance, bounds.maxZ - clearance),
    }
    for (const { min, max } of boxes) {
      if (result.x < min.x || result.x > max.x || result.z < min.z || result.z > max.z) continue
      const edges = [
        { ...result, x: min.x - 0.04 }, { ...result, x: max.x + 0.04 },
        { ...result, z: min.z - 0.04 }, { ...result, z: max.z + 0.04 },
      ].filter(contains)
      return edges.reduce((closest, edge) => distance(result, edge) < distance(result, closest) ? edge : closest)
    }
    return result
  }

  function segmentClear(a: Point, b: Point, bounds: typeof boxes) {
    return bounds.every(({ min, max }) => {
      let enter = 0
      let exit = 1
      for (const axis of ['x', 'z'] as const) {
        const delta = b[axis] - a[axis]
        if (Math.abs(delta) < 0.00001) {
          if (a[axis] < min[axis] || a[axis] > max[axis]) return true
          continue
        }
        const first = (min[axis] - a[axis]) / delta
        const last = (max[axis] - a[axis]) / delta
        enter = Math.max(enter, Math.min(first, last))
        exit = Math.min(exit, Math.max(first, last))
        if (enter > exit) return true
      }
      return false
    })
  }
  const clearLine = (a: Point, b: Point) => contains(b) && segmentClear(a, b, boxes)
  const clearShot = (a: Point, b: Point) => contains(b) && segmentClear(a, b, shotBoxes)

  function findPath(from: Point, destination: Point): Point[] {
    const to = walkablePoint(destination)
    if (clearLine(from, to)) return [to]
    const nodes = [from, to, ...corners]
    const costs = nodes.map(() => Infinity)
    const parents = nodes.map(() => -1)
    const visited = new Set<number>()
    costs[0] = 0
    while (visited.size < nodes.length) {
      const next = costs.reduce((best, cost, index) =>
        !visited.has(index) && cost < (costs[best] ?? Infinity) ? index : best, -1)
      if (next < 0) return []
      if (next === 1) {
        const path: Point[] = []
        for (let index = 1; index !== 0; index = parents[index]) path.unshift(nodes[index])
        return path
      }
      visited.add(next)
      nodes.forEach((node, index) => {
        if (visited.has(index) || !clearLine(nodes[next], node)) return
        const cost = costs[next] + distance(nodes[next], node)
        if (cost < costs[index]) {
          costs[index] = cost
          parents[index] = next
        }
      })
    }
    return []
  }
  return { contains, walkablePoint, clearLine, clearShot, findPath }
}

export const yardNavigation = createNavigation(obstacles)
