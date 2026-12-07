import { createNavigation, type Obstacle, type Point } from './navigation'
import type { EnemyDefinition } from './world'

export type PlaygroundElement = 'fire' | 'water'
export type PlaygroundLayout = 'wide' | 'narrow'

export const playgroundBounds = { minX: -10, maxX: 10, minZ: -23, maxZ: 16 }
export const coverRoomEntry = 5
export const bossRoomEntry = -8
export const rangeMarks = [2, 4, 6, 8]
export const rangeOrigin = { x: -5, z: 14 }
export const waterBossEntry = -2
export const waterGate = { x: 0, z: waterBossEntry, width: 6, depth: 0.55, height: 1.6 }
export const waterBossId = 'water-warden'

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
  return { kind: 'combat' as const, layout, element, bossHalfWidth, blockers, region }
}

export function createWaterDungeon() {
  const blockers: Block[] = [
    { x: -6.5, z: waterBossEntry, width: 7, depth: 0.6, height: 1.35 },
    { x: 6.5, z: waterBossEntry, width: 7, depth: 0.6, height: 1.35 },
  ]
  const enemies: EnemyDefinition[] = [
    { id: 'flood-scout-west', name: 'Flood Scout', kind: 'scout', position: { x: -3.4, z: 8 }, maxHp: 44, xp: 0 },
    { id: 'flood-scout-east', name: 'Flood Scout', kind: 'scout', position: { x: 3.4, z: 7 }, maxHp: 44, xp: 0 },
    { id: 'flood-guard', name: 'Flood Guard', kind: 'guard', position: { x: 0, z: 4.4 }, maxHp: 65, xp: 0 },
    { id: waterBossId, name: 'Tide Warden', kind: 'guardian', position: { x: 0, z: -11 }, maxHp: 255, xp: 0 },
  ]
  const region = {
    name: 'Water Dungeon · Graybox', subtitle: 'Clear the flooded hall to open the gate.',
    spawn: { x: 0, z: 14 }, navigation: createNavigation(blockers, playgroundBounds),
    landmarks: [], enemies,
  }
  return {
    kind: 'water-dungeon' as const, bossHalfWidth: 10, blockers, region,
    sealedRegion: { ...region, navigation: createNavigation([...blockers, waterGate], playgroundBounds) },
  }
}

export type PlaygroundMap = ReturnType<typeof createPlayground> | ReturnType<typeof createWaterDungeon>

export const waterSweepTiming = { warning: 1.4, travel: 2.6, recovery: 3 }

export function dungeonWaterSweep(age: number, bossRoom: boolean) {
  if (age < 0) return
  const { warning, travel } = waterSweepTiming
  const phase = age < warning ? 'warning' : age < warning + travel ? 'sweeping' : 'recovery'
  const halfTravel = bossRoom ? 7 : 6
  const progress = Math.max(0, Math.min(1, (age - warning) / travel))
  return {
    phase, age, x: -halfTravel + 2 * halfTravel * progress, z: bossRoom ? -12.5 : 6.5,
    width: 2.4, depth: bossRoom ? 20.2 : 15.6, halfTravel,
  } as const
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
