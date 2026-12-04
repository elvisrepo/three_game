import { createNavigation, yardNavigation, type Obstacle, type Point } from './navigation'
import { crucibleBlockers, crucibleBounds, crucibleGate } from './crucible'

export type DungeonId = 'floodgate' | 'pumpworks' | 'heroic' | 'embervault' | 'crucible'
export type BossRoom = 'guardian' | 'furnace' | 'heroic' | 'roost'
export type DungeonRoom = 'sluice' | 'cistern' | BossRoom | 'intake' | 'emberhall'
export type Zone = 'city' | 'field' | 'yard' | 'crucible' | DungeonRoom
export type LandmarkId = Zone | 'loot' | 'portal' | 'return-portal'
export type EnemyKind = 'guard' | 'caster' | 'scout' | 'guardian' | 'warden' | 'dragon' | 'veyr' | 'demon'
export const isBossEnemy = (kind: EnemyKind) => kind === 'guardian' || kind === 'warden' || kind === 'dragon' || kind === 'veyr'
export function inDungeon(zone: Zone): zone is DungeonRoom {
  return isBossRoom(zone) || zone === 'sluice' || zone === 'cistern' || zone === 'intake' || zone === 'emberhall'
}
export function isBossRoom(zone: Zone): zone is BossRoom {
  return zone === 'guardian' || zone === 'furnace' || zone === 'heroic' || zone === 'roost'
}
export const bossDungeons = { guardian: 'floodgate', furnace: 'pumpworks', heroic: 'heroic', roost: 'embervault' } as const

export type EnemyDefinition = {
  id: string; name: string; kind: EnemyKind; position: Point; maxHp: number; xp: number
}

export const fieldCamps = [
  {
    center: { x: 4.5, z: 5.4 },
    hint: 'East camp · Right-click a Briar Scout to move into range and keep attacking.',
    enemies: [
      { id: 'scout-a', name: 'Briar Scout', kind: 'scout', position: { x: 5.65, z: 5.0 }, maxHp: 44, xp: 45 },
      { id: 'scout-b', name: 'Briar Scout', kind: 'scout', position: { x: 5.5, z: 3.55 }, maxHp: 44, xp: 45 },
    ],
  },
  {
    center: { x: -7.0, z: 1.65 },
    hint: 'West camp · When the ground lights up, aim for clear ground and press Space to Dodge.',
    enemies: [
      { id: 'scout-c', name: 'Briar Scout', kind: 'scout', position: { x: -7.6, z: 2.35 }, maxHp: 46, xp: 45 },
      { id: 'guard-a', name: 'Briar Bruiser', kind: 'guard', position: { x: -5.6, z: 1.55 }, maxHp: 72, xp: 65 },
      { id: 'caster-a', name: 'Briar Hexer', kind: 'caster', position: { x: -7.6, z: -1.55 }, maxHp: 53, xp: 55 },
    ],
  },
  {
    center: { x: 5.8, z: -6.4 },
    hint: 'North camp · Approach left of the rock to draw the Sentinel, or go right for a clear shot at a Hexer.',
    enemies: [
      { id: 'guard-b', name: 'Briar Sentinel', kind: 'guard', position: { x: -2.9, z: -5.8 }, maxHp: 77, xp: 70 },
      { id: 'caster-b', name: 'Briar Hexer', kind: 'caster', position: { x: 3.65, z: -8.1 }, maxHp: 56, xp: 60 },
      { id: 'caster-c', name: 'Briar Hexer', kind: 'caster', position: { x: 7.6, z: -5.4 }, maxHp: 61, xp: 65 },
    ],
  },
] satisfies { center: Point; hint: string; enemies: EnemyDefinition[] }[]

type Landmark = { id: LandmarkId; label: string; position: Point }
const returnGate: Landmark = { id: 'city', label: 'Return to City', position: { x: 0, z: 8.15 } }
const northGate = { x: 0, z: -8.15 }
export const cityPortal: Point = { x: 0.8, z: 1.15 }
export const crucibleReturnPortal: Point = { x: 0, z: -10.4 }
export const crucibleClearSpawn: Point = { x: 0, z: -7.4 }
export const fieldBounds = { minX: -13, maxX: 13, minZ: -22, maxZ: 10 }
export const fieldGuardian: EnemyDefinition = {
  id: 'stone-guardian', name: 'Stone Guardian', kind: 'guardian', position: { x: 0, z: -16.5 }, maxHp: 310, xp: 0,
}

export const fieldObstacles: Obstacle[] = [
  { x: -4.3, z: -0.8, width: 2.65, depth: 2.1 },
  { x: 5.0, z: 1.2, width: 2.7, depth: 2.05 },
  { x: 0.75, z: -5.0, width: 3.25, depth: 2.4 },
  { x: -6.4, z: -15.3, width: 2.4, depth: 2.2 },
  { x: 6.5, z: -17.1, width: 2.7, depth: 2.4 },
]
export const cityObstacles: Obstacle[] = [
  { x: -3.6, z: -1.1, width: 3.9, depth: 3.0 },
  { x: 5.7, z: -2.5, width: 3.6, depth: 3.3 },
  { x: 4.1, z: 4.0, width: 2, depth: 1.6 },
]
const furnaceObstacles = [
  { x: -10.0, z: -5, width: 2.2, depth: 2.5 },
  { x: 10.0, z: -5, width: 2.2, depth: 2.5 },
]
export const dungeonObstacles: Record<DungeonRoom, Obstacle[]> = {
  sluice: [
    { x: -5.1, z: -0.6, width: 3.1, depth: 2.5 },
    { x: 4.9, z: -0.6, width: 3.1, depth: 2.5 },
  ],
  cistern: [
    { x: -3.6, z: 0.1, width: 3.4, depth: 2.7 },
    { x: 5.4, z: -1, width: 3.1, depth: 2.2 },
  ],
  guardian: [
    { x: -8.6, z: -4.1, width: 2.5, depth: 2.5 },
    { x: 8.6, z: -4.1, width: 2.5, depth: 2.5 },
  ],
  intake: [
    { x: -4.8, z: 1.4, width: 3.4, depth: 2.1 },
    { x: 5.1, z: -2.5, width: 3.5, depth: 2.6 },
  ],
  furnace: furnaceObstacles,
  heroic: furnaceObstacles,
  emberhall: [
    { x: -4.8, z: -1.0, width: 3.5, depth: 2.6 },
    { x: 5.8, z: 1.45, width: 2.7, depth: 2.3 },
  ],
  roost: [
    { x: -10.2, z: -4.9, width: 2.0, depth: 2.4 },
    { x: 10.2, z: -4.9, width: 2.0, depth: 2.4 },
  ],
}

type Region = {
  name: string; subtitle: string; spawn: Point; landmarks: Landmark[]
  navigation: ReturnType<typeof createNavigation>; enemies: EnemyDefinition[]
}
export const regions: Record<Zone, Region> = {
  crucible: {
    name: 'Sunken Crucible', subtitle: 'Clear the winged sentries to open the lava bridge.',
    spawn: { x: 0.8, z: 38 }, navigation: createNavigation(crucibleBlockers, crucibleBounds),
    landmarks: [
      { id: 'city', label: 'Return to Floodgate City', position: { x: 0, z: 39 } },
      { id: 'return-portal', label: 'Portal to Floodgate City', position: crucibleReturnPortal },
      { id: 'loot', label: 'Collect Veyr’s Loot', position: { x: 3.1, z: -7.8 } },
    ],
    enemies: [
      { id: 'veyr', name: 'Veyr, the Crucible Mage', kind: 'veyr', position: { x: 0, z: -5.35 }, maxHp: 425, xp: 0 },
      { id: 'sentry-w', name: 'Cinder Sentry', kind: 'demon', position: { x: -3.7, z: 34.0 }, maxHp: 43, xp: 0 },
      { id: 'sentry-e', name: 'Cinder Sentry', kind: 'demon', position: { x: 4.4, z: 33.15 }, maxHp: 43, xp: 0 },
      { id: 'sentry-flank-w', name: 'Cinder Sentry', kind: 'demon', position: { x: -4.05, z: 29.5 }, maxHp: 47, xp: 0 },
      { id: 'sentry-flank-e', name: 'Cinder Sentry', kind: 'demon', position: { x: 4.1, z: 27.9 }, maxHp: 47, xp: 0 },
      { id: 'sentry-gate', name: 'Cinder Sentry', kind: 'demon', position: { x: 0, z: 26.15 }, maxHp: 54, xp: 0 },
    ],
  },
  city: {
    name: 'Floodgate City', subtitle: 'The road north leads to the Briarfields.',
    spawn: { x: 0, z: 6.7 }, navigation: createNavigation(cityObstacles), enemies: [],
    landmarks: [
      { id: 'field', label: 'Briarfields Gate', position: { x: 0, z: -8.2 } },
      { id: 'portal', label: 'Portal', position: cityPortal },
    ],
  },
  field: {
    name: 'Briarfields', subtitle: 'Clear the camps and defeat the Stone Guardian.',
    spawn: { x: 0, z: 5.95 }, navigation: createNavigation(fieldObstacles, fieldBounds),
    landmarks: [returnGate, { id: 'loot', label: 'Collect Guardian Loot', position: { x: 0, z: -18.5 } }],
    enemies: fieldCamps.flatMap(camp => camp.enemies),
  },
  yard: {
    name: 'Training Yard', subtitle: 'Practice on the Gate Guards and Rune Casters.',
    spawn: { x: 0, z: 5.95 }, navigation: yardNavigation, landmarks: [returnGate],
    enemies: [
      { id: 'guard-a', name: 'Gate Guard', kind: 'guard', position: { x: -0.9, z: -2.3 }, maxHp: 76, xp: 0 },
      { id: 'caster-a', name: 'Rune Caster', kind: 'caster', position: { x: -7.5, z: -4.4 }, maxHp: 54, xp: 0 },
      { id: 'guard-b', name: 'Gate Guard', kind: 'guard', position: { x: 1.6, z: -6.1 }, maxHp: 76, xp: 0 },
      { id: 'caster-b', name: 'Rune Caster', kind: 'caster', position: { x: 7.2, z: -6.2 }, maxHp: 54, xp: 0 },
    ],
  },
  sluice: {
    name: 'Ruined Floodgate · Sluice', subtitle: 'Clear the sluice to open the lower passage.',
    spawn: { x: 0, z: 5.95 }, navigation: createNavigation(dungeonObstacles.sluice),
    landmarks: [returnGate, { id: 'cistern', label: 'Lower Cistern', position: northGate }],
    enemies: [
      { id: 'sluice-guard', name: 'Sluice Keeper', kind: 'guard', position: { x: 0.2, z: -1.65 }, maxHp: 79, xp: 0 },
      { id: 'sluice-scout', name: 'Sluice Lurker', kind: 'scout', position: { x: -1.6, z: -5.4 }, maxHp: 54, xp: 0 },
    ],
  },
  cistern: {
    name: 'Ruined Floodgate · Cistern', subtitle: 'The left stonework blocks the Hexer’s view. The right approach is open.',
    spawn: { x: -2.35, z: 5.6 }, navigation: createNavigation(dungeonObstacles.cistern),
    landmarks: [returnGate, { id: 'guardian', label: 'Guardian Chamber', position: northGate }],
    enemies: [
      { id: 'cistern-caster', name: 'Cistern Hexer', kind: 'caster', position: { x: -2.8, z: -4.1 }, maxHp: 68, xp: 0 },
      { id: 'cistern-guard', name: 'Cistern Sentinel', kind: 'guard', position: { x: 0.9, z: 1.1 }, maxHp: 86, xp: 0 },
    ],
  },
  guardian: {
    name: 'Ruined Floodgate · Guardian', subtitle: 'Flank the hammer sweep and leave the marked rune circles.',
    spawn: { x: 0, z: 6.15 }, navigation: createNavigation(dungeonObstacles.guardian),
    landmarks: [returnGate, { id: 'loot', label: 'Collect Guardian Loot', position: { x: 0, z: -2.65 } }],
    enemies: [
      { id: 'stone-guardian', name: 'Stone Guardian', kind: 'guardian', position: { x: 0, z: -3.8 }, maxHp: 310, xp: 0 },
    ],
  },
  intake: {
    name: 'Ashen Pumpworks · Intake', subtitle: 'Clear the stoke crew to reach the furnace.',
    spawn: { x: 0, z: 6.15 }, navigation: createNavigation(dungeonObstacles.intake),
    landmarks: [returnGate, { id: 'furnace', label: 'Furnace Chamber', position: northGate }],
    enemies: [
      { id: 'intake-scout', name: 'Ash Runner', kind: 'scout', position: { x: 1.3, z: 2.2 }, maxHp: 68, xp: 0 },
      { id: 'intake-guard', name: 'Stoke Guard', kind: 'guard', position: { x: -1.9, z: -3.8 }, maxHp: 94, xp: 0 },
      { id: 'intake-caster', name: 'Ember Channeler', kind: 'caster', position: { x: 2.35, z: -6.3 }, maxHp: 72, xp: 0 },
    ],
  },
  furnace: {
    name: 'Ashen Pumpworks · Furnace', subtitle: 'Leave the heated lanes and control the Cinderlings.',
    spawn: { x: 0, z: 6.15 }, navigation: createNavigation(dungeonObstacles.furnace),
    landmarks: [returnGate, { id: 'loot', label: 'Collect Warden Loot', position: { x: 0, z: -2.65 } }],
    enemies: [
      { id: 'furnace-warden', name: 'Furnace Warden', kind: 'warden', position: { x: 0, z: -3.8 }, maxHp: 420, xp: 0 },
    ],
  },
  heroic: {
    name: 'Heroic Furnace', subtitle: 'Watch for boiler bursts, including while the floor is burning.',
    spawn: { x: 0, z: 6.15 }, navigation: createNavigation(dungeonObstacles.heroic),
    landmarks: [returnGate, { id: 'loot', label: 'Collect Heroic Loot', position: { x: 0, z: -2.65 } }],
    enemies: [
      { id: 'heroic-warden', name: 'Furnace Warden · Heroic', kind: 'warden', position: { x: 0, z: -3.8 }, maxHp: 545, xp: 0 },
    ],
  },
  emberhall: {
    name: 'Embervault · Antechamber', subtitle: 'Defeat the Emberbound guards to open the dragon’s roost.',
    spawn: { x: 0, z: 6.15 }, navigation: createNavigation(dungeonObstacles.emberhall),
    landmarks: [returnGate, { id: 'roost', label: 'Cinder Roost', position: northGate }],
    enemies: [
      { id: 'emberhall-scout', name: 'Emberbound Scout', kind: 'scout', position: { x: 0.9, z: 1.5 }, maxHp: 64, xp: 0 },
      { id: 'emberhall-guard', name: 'Emberbound Sentinel', kind: 'guard', position: { x: 0, z: -4.05 }, maxHp: 108, xp: 0 },
      { id: 'emberhall-caster', name: 'Emberbound Channeler', kind: 'caster', position: { x: 4.4, z: -6.4 }, maxHp: 78, xp: 0 },
    ],
  },
  roost: {
    name: 'Embervault · Cinder Roost', subtitle: 'Circle away from fire and move out of the marked landing zone.',
    spawn: { x: 0, z: 6.6 }, navigation: createNavigation(dungeonObstacles.roost),
    landmarks: [returnGate, { id: 'loot', label: 'Collect Dragon Loot', position: { x: 0, z: -2.65 } }],
    enemies: [
      { id: 'ashwing', name: 'Ashwing', kind: 'dragon', position: { x: 0, z: -3.45 }, maxHp: 560, xp: 0 },
    ],
  },
}

export const sealedCrucible: Region = {
  ...regions.crucible,
  navigation: createNavigation([...crucibleBlockers, crucibleGate], crucibleBounds),
}
