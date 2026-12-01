export type ClassName = 'Novice' | 'Warrior' | 'Mage'
export type Promotion = Exclude<ClassName, 'Novice'>
export const promotionLevel = 10
const thresholds = [0, 30, 72, 118, 170, 228, 289, 354, 424, 500]
export const maxXp = thresholds[thresholds.length - 1]

export function levelFor(xp: number) {
  return thresholds.filter(threshold => xp >= threshold).length
}

export function xpProgress(xp: number) {
  const level = levelFor(xp)
  const start = thresholds[level - 1]
  const end = thresholds[level] ?? start
  return { current: xp - start, needed: end - start }
}

type Ability = {
  name: string; description: string; cooldown: number; radius: number; damage: number; range?: number;
}
type Kit = { maxHp: number; attackRange: number; attackDamage: number; cleave: Ability; burst: Ability }
export const kits: Record<ClassName, Kit> = {
  Novice: {
    maxHp: 100, attackRange: 1.65, attackDamage: 17,
    cleave: { name: 'Cleave', description: 'Strike nearby enemies.', cooldown: 3.5, radius: 2.6, damage: 35 },
    burst: { name: 'Rune Burst', description: 'Blast a marked area.', cooldown: 6, radius: 2.5, range: 9, damage: 46 },
  },
  Warrior: {
    maxHp: 135, attackRange: 1.8, attackDamage: 22,
    cleave: { name: 'Sweeping Strike', description: 'Cleave enemies in a wide arc around you.', cooldown: 3.5, radius: 3.05, damage: 48 },
    burst: { name: 'Shield Rush', description: 'Rush to a visible location and strike nearby enemies.', cooldown: 5, radius: 2.05, range: 7, damage: 39 },
  },
  Mage: {
    maxHp: 90, attackRange: 5.25, attackDamage: 19,
    cleave: { name: 'Arcane Bolt', description: 'Strike your selected enemy from range.', cooldown: 2.8, radius: 0.75, range: 8.5, damage: 43 },
    burst: { name: 'Frost Field', description: 'Damage and slow enemies in a marked area.', cooldown: 5.5, radius: 3.0, range: 10, damage: 37 },
  },
}
