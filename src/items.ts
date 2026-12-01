import type { ClassName } from './progression'

export const gearSlots = ['weapon', 'armor', 'trinket'] as const
export type GearSlot = typeof gearSlots[number]
export const statNames = ['Strength', 'Agility', 'Intelligence', 'Armor'] as const
export type Stat = typeof statNames[number]
export type Stats = Record<Stat, number>
type Item = { name: string; slot: GearSlot; stats: Partial<Stats>; skill?: 'Tide Ward' }

export const items = {
  'sluice-reaver': { name: 'Sluice Reaver', slot: 'weapon', stats: { Strength: 8, Agility: 3 } },
  'runecarved-focus': { name: 'Runecarved Focus', slot: 'weapon', stats: { Intelligence: 9 } },
  'guardian-plate': { name: 'Guardian Plate', slot: 'armor', stats: { Armor: 5, Strength: 3 } },
  'canalweave-mantle': { name: 'Canalweave Mantle', slot: 'armor', stats: { Armor: 3, Intelligence: 4, Agility: 2 } },
  'floodgate-sigil': { name: 'Floodgate Sigil', slot: 'trinket', stats: { Strength: 2, Intelligence: 3 }, skill: 'Tide Ward' },
  'keeper-talisman': { name: "Keeper's Talisman", slot: 'trinket', stats: { Agility: 6, Armor: 2 } },
} satisfies Record<string, Item>

export type ItemId = keyof typeof items
export type Inventory = Partial<Record<ItemId, number>>
export type Equipment = Partial<Record<GearSlot, ItemId>>
export type Loot = { clear: number; item: ItemId }

export const ward = { name: 'Tide Ward', capacity: 32, duration: 5, cooldown: 18 } as const
export const baseStats: Record<ClassName, Stats> = {
  Novice: { Strength: 4, Agility: 4, Intelligence: 4, Armor: 0 },
  Warrior: { Strength: 9, Agility: 5, Intelligence: 3, Armor: 0 },
  Mage: { Strength: 3, Agility: 4, Intelligence: 9, Armor: 0 },
}

const guardianLoot: { item: ItemId; weight: number }[] = [
  { item: 'sluice-reaver', weight: 20 },
  { item: 'runecarved-focus', weight: 20 },
  { item: 'guardian-plate', weight: 17 },
  { item: 'canalweave-mantle', weight: 17 },
  { item: 'floodgate-sigil', weight: 16 },
  { item: 'keeper-talisman', weight: 10 },
]
const totalWeight = guardianLoot.reduce((total, entry) => total + entry.weight, 0)

export function rollGuardianLoot(sample = Math.random()) {
  let roll = sample * totalWeight
  for (const { item, weight } of guardianLoot) {
    roll -= weight
    if (roll < 0) return item
  }
  return guardianLoot[guardianLoot.length - 1].item
}

export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(items, value)
}

export function itemDefinition(id: ItemId): Item {
  return items[id]
}

export function gearStats(equipment: Equipment): Stats {
  const stats: Stats = { Strength: 0, Agility: 0, Intelligence: 0, Armor: 0 }
  for (const id of Object.values(equipment)) {
    const item = itemDefinition(id)
    for (const stat of statNames) stats[stat] += item.stats[stat] ?? 0
  }
  return stats
}
