import { createNavigation, type Obstacle, type Point } from './navigation'
import type { EnemyDefinition } from './world'

export type PlaygroundElement = 'fire' | 'water'
export type PlaygroundLayout = 'wide' | 'narrow'

export const playgroundBounds = { minX: -10, maxX: 10, minZ: -23, maxZ: 16 }
export const coverRoomEntry = 5
export const bossRoomEntry = -8
export const rangeMarks = [2, 4, 6, 8]
export const rangeOrigin = { x: -5, z: 14 }

type Block = Obstacle & { height: number }

export function createPlayground(layout: PlaygroundLayout, element: PlaygroundElement) {
  const bossHalfWidth = layout === 'narrow' ? 4 : 10
  const blockers: Block[] = [
    { x: -6.5, z: coverRoomEntry, width: 7, depth: 0.6, height: 1.35 },
    { x: 6.5, z: coverRoomEntry, width: 7, depth: 0.6, height: 1.35 },
    { x: 0, z: -1, width: 2.6, depth: 3.6, height: 2.1 },
    { x: -6.5, z: bossRoomEntry, width: 7, depth: 0.6, height: 1.35 },
    { x: 6.5, z: bossRoomEntry, width: 7, depth: 0.6, height: 1.35 },
  ]
  if (layout === 'narrow') {
    blockers.push(
      { x: -7, z: -15.65, width: 6, depth: 15.3, height: 0.7 },
      { x: 7, z: -15.65, width: 6, depth: 15.3, height: 0.7 },
    )
  }
  const enemies: EnemyDefinition[] = [
    { id: 'yard-scout', name: 'Practice Scout', kind: 'scout', position: { x: 5, z: 9 }, maxHp: 52, xp: 0 },
    { id: 'cover-sentinel', name: 'Practice Sentinel', kind: 'guard', position: { x: -4, z: -2 }, maxHp: 74, xp: 0 },
    { id: 'cover-hexer', name: 'Practice Hexer', kind: 'caster', position: { x: 4, z: -4 }, maxHp: 58, xp: 0 },
    { id: 'playground-guardian', name: 'Practice Guardian', kind: 'guardian', position: { x: 0, z: -18 }, maxHp: 255, xp: 0 },
  ]
  const region = {
    name: 'Combat Playground',
    subtitle: 'Open yard → Cover room → Boss room',
    spawn: { x: 0, z: 13 }, navigation: createNavigation(blockers, playgroundBounds),
    landmarks: [], enemies,
  }
  return { layout, element, bossHalfWidth, blockers, region }
}

export function playgroundRoom(position: Point) {
  if (position.z >= coverRoomEntry) return 'Open yard'
  if (position.z >= bossRoomEntry) return 'Cover room'
  return 'Boss room'
}

export function playgroundHazard(element: PlaygroundElement, time: number, bossHalfWidth: number) {
  if (time < 0) return
  const phase = time % 6
  const warning = phase < 1.3
  if (phase >= 3.8) return
  if (element === 'fire') return { x: 0, z: -15.5, width: 3.3, depth: 14, warning }
  const travel = Math.max(0, (phase - 1.3) / 2.5)
  return { x: 0, z: -21.5 + travel * 12, width: bossHalfWidth * 2, depth: 2.2, warning }
}
