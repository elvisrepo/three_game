import { distance, type Point } from './navigation'

export const drawnFire = {
  name: 'Fire Trail', description: 'Draw the flight path of a fireball that explodes at the end.',
  icon: '♨', color: 0xff752f, range: 12, cooldown: 5, damage: 52, radius: 2.25,
  duration: 8, animation: 'ThrowCast', shape: 'path-fire', aim: 'path',
} as const

export const firePathMinimum = 1
export const fireSampleSpacing = 0.2
export const fireSampleLimit = 64
type Ground = { clearShot(from: Point, to: Point): boolean; walkablePoint(point: Point): Point }

const interpolate = (from: Point, to: Point, t: number): Point =>
  ({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t })

export function firePathLength(path: readonly Point[]) {
  return path.reduce((length, point, index) => index ? length + distance(path[index - 1], point) : length, 0)
}

/** The preview and spell use this same bounded and obstacle-checked path. */
export function prepareFirePath(origin: Point, stroke: readonly Point[], ground: Ground) {
  const clear = (from: Point, to: Point) =>
    distance(ground.walkablePoint(to), to) < 0.025 && ground.clearShot(from, to)
  const path = [{ ...origin }]
  let remaining: number = drawnFire.range
  for (const point of stroke.slice(0, fireSampleLimit)) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) break
    const from = path[path.length - 1]
    const gap = distance(from, point)
    if (gap < fireSampleSpacing) continue
    const reach = Math.min(remaining, gap)
    let end = interpolate(from, point, reach / gap)
    if (!clear(from, end)) {
      let safe = 0
      let blocked = 1
      for (let i = 0; i < 10; i++) {
        const middle = (safe + blocked) / 2
        if (clear(from, interpolate(from, end, middle))) safe = middle
        else blocked = middle
      }
      end = interpolate(from, end, safe)
      if (distance(from, end) >= fireSampleSpacing) path.push(end)
      break
    }
    path.push(end)
    remaining -= reach
    if (remaining < fireSampleSpacing) break
  }

  // Round corners without cutting through a pillar. Keep both endpoints fixed.
  const rounded = [path[0]]
  for (let i = 1; i < path.length - 1; i++) {
    rounded.push(interpolate(path[i], path[i - 1], 0.2), interpolate(path[i], path[i + 1], 0.2))
  }
  if (path.length > 1) rounded.push(path[path.length - 1])
  return rounded.every((point, index) => !index || clear(rounded[index - 1], point)) ? rounded : path
}
