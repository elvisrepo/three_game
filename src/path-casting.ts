import { distance, type Point } from './navigation'

export const drawnSpells = {
  fireTrail: {
    name: 'Fire Trail', description: 'Draw the flight path of a fireball that explodes at the end.',
    icon: '♨', color: 0xff752f, range: 12, cooldown: 5, damage: 52, radius: 2.25,
    duration: 8, animation: 'ThrowCast', shape: 'drawn-path', aim: 'path',
  },
  waterSurge: {
    name: 'Water Surge', description: 'Draw a route for a wave that breaks in a splash at the end.',
    icon: '≋', color: 0x75dfff, range: 12, cooldown: 6, damage: 46, radius: 2.5,
    duration: 8, animation: 'ThrowCast', shape: 'drawn-path', aim: 'path',
  },
  faultLine: {
    name: 'Fault Line', description: 'Draw a fracture through the ground and raise a stone tower at its end.',
    icon: '▲', color: 0xefaf74, range: 12, cooldown: 7, damage: 60, radius: 2.6,
    duration: 10, animation: 'GroundCast', shape: 'drawn-path', aim: 'path',
  },
} as const

export type DrawnSpellId = keyof typeof drawnSpells
export const drawnSpellIds = Object.keys(drawnSpells) as DrawnSpellId[]
export const isDrawnSpell = (id: string): id is DrawnSpellId => Object.hasOwn(drawnSpells, id)

export const pathMinimum = 1
export const pathSampleSpacing = 0.2
export const pathSampleLimit = 64
type Ground = { clearShot(from: Point, to: Point): boolean; walkablePoint(point: Point): Point }

const interpolate = (from: Point, to: Point, t: number): Point =>
  ({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t })

export function drawnPathLength(path: readonly Point[]) {
  return path.reduce((length, point, index) => index ? length + distance(path[index - 1], point) : length, 0)
}

/** The preview and spell use this same bounded and obstacle-checked path. */
export function prepareDrawnPath(origin: Point, stroke: readonly Point[], ground: Ground, range: number) {
  const clear = (from: Point, to: Point) =>
    distance(ground.walkablePoint(to), to) < 0.025 && ground.clearShot(from, to)
  const path = [{ ...origin }]
  let remaining = range
  for (const point of stroke.slice(0, pathSampleLimit)) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) break
    const from = path[path.length - 1]
    const gap = distance(from, point)
    if (gap < pathSampleSpacing) continue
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
      if (distance(from, end) >= pathSampleSpacing) path.push(end)
      break
    }
    path.push(end)
    remaining -= reach
    if (remaining < pathSampleSpacing) break
  }

  // Round corners without cutting through a pillar. Keep both endpoints fixed.
  const rounded = [path[0]]
  for (let i = 1; i < path.length - 1; i++) {
    rounded.push(interpolate(path[i], path[i - 1], 0.2), interpolate(path[i], path[i + 1], 0.2))
  }
  if (path.length > 1) rounded.push(path[path.length - 1])
  return rounded.every((point, index) => !index || clear(rounded[index - 1], point)) ? rounded : path
}
