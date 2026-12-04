import type { ClassName } from './progression'
import type { DungeonId } from './world'

export const gearSlots = ['weapon', 'armor', 'trinket'] as const
export type GearSlot = typeof gearSlots[number]
export const statNames = ['Strength', 'Agility', 'Intelligence', 'Armor'] as const
export type Stat = typeof statNames[number]
export type Stats = Record<Stat, number>
type Item = { name: string; slot: GearSlot; stats: Partial<Stats>; skill?: 'Tide Ward'; passive?: 'Counter' | 'Chill damage'; bow?: boolean }

export const items = {
  'sluice-reaver': { name: 'Sluice Reaver', slot: 'weapon', stats: { Strength: 8, Agility: 3 } },
  'runecarved-focus': { name: 'Runecarved Focus', slot: 'weapon', stats: { Intelligence: 9 } },
  'guardian-plate': { name: 'Guardian Plate', slot: 'armor', stats: { Armor: 5, Strength: 3 } },
  'canalweave-mantle': { name: 'Canalweave Mantle', slot: 'armor', stats: { Armor: 3, Intelligence: 4, Agility: 2 } },
  'floodgate-sigil': { name: 'Floodgate Sigil', slot: 'trinket', stats: { Strength: 2, Intelligence: 3 }, skill: 'Tide Ward' },
  'keeper-talisman': { name: "Keeper's Talisman", slot: 'trinket', stats: { Agility: 6, Armor: 2 } },
  'cinder-prism': { name: 'Cinder Prism', slot: 'trinket', stats: { Strength: 7, Intelligence: 7 } },
  'heat-sink': { name: 'Heat Sink', slot: 'trinket', stats: { Armor: 7, Agility: 2 } },
  'stokesmith-plate': { name: 'Stokesmith Plate', slot: 'armor', stats: { Armor: 6, Strength: 4 } },
  'emberglass-focus': { name: 'Emberglass Focus', slot: 'weapon', stats: { Intelligence: 11, Agility: 3 } },
  'boiler-medallion': { name: 'Boiler Medallion', slot: 'trinket', stats: { Armor: 7, Strength: 2 }, passive: 'Counter' },
  'permafrost-seal': { name: 'Permafrost Seal', slot: 'trinket', stats: { Intelligence: 4, Agility: 3 }, passive: 'Chill damage' },
  'blacksteel-harness': { name: 'Blacksteel Harness', slot: 'armor', stats: { Armor: 8, Strength: 4 } },
  'sluice-longbow': { name: 'Sluice Longbow', slot: 'weapon', bow: true, stats: { Strength: 6, Agility: 6 } },
  'emberwood-bow': { name: 'Emberwood Bow', slot: 'weapon', bow: true, stats: { Strength: 10, Agility: 4 } },
  'ashwing-scale': { name: 'Ashwing Scaleplate', slot: 'armor', stats: { Armor: 9, Strength: 5 } },
  'cinderheart': { name: 'Cinderheart', slot: 'trinket', stats: { Intelligence: 8, Armor: 3 } },
  'ashfang': { name: 'Ashfang', slot: 'weapon', stats: { Strength: 11, Agility: 4 } },
  'talon-longbow': { name: 'Talon Longbow', slot: 'weapon', bow: true, stats: { Strength: 11, Agility: 5 } },
} satisfies Record<string, Item>

export type ItemId = keyof typeof items
export type Inventory = Partial<Record<ItemId, number>>
export type Equipment = Partial<Record<GearSlot, ItemId>>
export type Loot = { clear: number; item: ItemId; dungeon: DungeonId; id?: string }
export const lootClaimKey = (reward: Loot) => reward.id ?? 'clear-' + reward.clear

export function campaignId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), part => part.toString(16).padStart(8, '0')).join('')
}

export function equipmentForInventory(equipment: Equipment, inventory: Inventory): Equipment {
  const owned: Equipment = {}
  for (const slot of gearSlots) {
    const id = equipment[slot]
    if (id && inventory[id]) owned[slot] = id
  }
  return owned
}
export const dungeonNames: Record<DungeonId, string> = {
  floodgate: 'Ruined Floodgate', pumpworks: 'Ashen Pumpworks', heroic: 'Heroic Furnace', embervault: 'Embervault',
  crucible: 'Sunken Crucible',
}
export const passiveText = {
  Counter: 'Return 8 damage to an attacker when shielding a hit.',
  'Chill damage': 'Direct hits deal 7 extra damage to slowed enemies.',
} as const

export const ward = { name: 'Tide Ward', capacity: 32, duration: 5, cooldown: 18 } as const
export const baseStats: Record<ClassName, Stats> = {
  Warrior: { Strength: 9, Agility: 5, Intelligence: 3, Armor: 0 },
  Mage: { Strength: 3, Agility: 4, Intelligence: 9, Armor: 0 },
  Archer: { Strength: 6, Agility: 9, Intelligence: 3, Armor: 0 },
}

const guardianLoot: { item: ItemId; weight: number }[] = [
  { item: 'sluice-reaver', weight: 20 },
  { item: 'runecarved-focus', weight: 20 },
  { item: 'guardian-plate', weight: 17 },
  { item: 'canalweave-mantle', weight: 17 },
  { item: 'floodgate-sigil', weight: 16 },
  { item: 'keeper-talisman', weight: 10 },
]
const pumpworksLoot: typeof guardianLoot = [
  { item: 'cinder-prism', weight: 28 },
  { item: 'heat-sink', weight: 28 },
  { item: 'stokesmith-plate', weight: 22 },
  { item: 'emberglass-focus', weight: 22 },
]
const heroicLoot: typeof guardianLoot = [
  { item: 'boiler-medallion', weight: 33 },
  { item: 'permafrost-seal', weight: 33 },
  { item: 'blacksteel-harness', weight: 34 },
]
const dragonLoot: typeof guardianLoot = [
  { item: 'ashwing-scale', weight: 36 },
  { item: 'cinderheart', weight: 32 },
  { item: 'ashfang', weight: 32 },
]

function dungeonLootTable(dungeon: DungeonId, className?: ClassName) {
  const tables = { floodgate: guardianLoot, pumpworks: pumpworksLoot, heroic: heroicLoot, embervault: dragonLoot, crucible: pumpworksLoot }
  const bows: Partial<Record<DungeonId, ItemId>> = { floodgate: 'sluice-longbow', pumpworks: 'emberwood-bow',
    embervault: 'talon-longbow', crucible: 'emberwood-bow' }
  const bow = bows[dungeon]
  const source = tables[dungeon]
  return className === 'Archer' && bow
    ? source.map(entry => itemDefinition(entry.item).slot === 'weapon'
      ? { ...entry, item: bow }
      : entry)
    : source
}

export function possibleDungeonDrops(dungeon: DungeonId, className: ClassName) {
  const weights = new Map<ItemId, number>()
  let total = 0
  for (const { item, weight } of dungeonLootTable(dungeon, className)) {
    weights.set(item, (weights.get(item) ?? 0) + weight)
    total += weight
  }
  return Array.from(weights, ([item, weight]) => ({ item, chance: weight / total }))
}

export function rollDungeonLoot(dungeon: DungeonId, sample = Math.random(), className?: ClassName) {
  const table = dungeonLootTable(dungeon, className)
  let roll = sample * table.reduce((total, entry) => total + entry.weight, 0)
  for (const { item, weight } of table) {
    roll -= weight
    if (roll < 0) return item
  }
  return table[table.length - 1].item
}

export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(items, value)
}

export function itemDefinition(id: ItemId): Item {
  return items[id]
}

export function canEquipItem(className: ClassName, id: ItemId) {
  const item = itemDefinition(id)
  return item.slot !== 'weapon' || (className === 'Archer') === !!item.bow
}

export function gearStats(equipment: Equipment): Stats {
  const stats: Stats = { Strength: 0, Agility: 0, Intelligence: 0, Armor: 0 }
  for (const id of Object.values(equipment)) {
    const item = itemDefinition(id)
    for (const stat of statNames) stats[stat] += item.stats[stat] ?? 0
  }
  return stats
}
