export type ClassName = 'Novice' | 'Warrior' | 'Mage' | 'Archer'
export type Promotion = Exclude<ClassName, 'Novice'>
export const promotionLevel = 10
export const masteryLevel = 12
export const specializationLevel = 15
const thresholds = [0, 30, 72, 118, 170, 228, 289, 354, 424, 500, 630, 780, 975, 1200, 1475]
export const noviceXpCap = thresholds[promotionLevel - 1]
export const maxXp = thresholds[thresholds.length - 1]
export const dungeonXp = { floodgate: 280, pumpworks: 430, heroic: 0, embervault: 0 } as const
export const mastery = {
  Warrior: { name: 'Seismic Slam', description: 'Damage nearby enemies and stagger regular foes for 1.5 seconds.', radius: 3.5, damage: 58, cooldown: 8 },
  Mage: { name: 'Blink', description: 'Teleport instantly toward your cursor, up to 6.2 units. With the cursor outside the game view, Blink straight ahead.', radius: 0.65, range: 6.2, cooldown: 7 },
  Archer: { name: 'Backstep', description: 'Step away from your target up to 3.8 units and keep it selected.', range: 3.8, cooldown: 7 },
} as const
export const specializations = {
  Vanguard: { className: 'Warrior', skill: 'Riposte', description: 'Block up to 48 damage for four seconds. The first hit triggers a counterattack.', cooldown: 12 },
  Berserker: { className: 'Warrior', skill: 'Blood Fury', description: 'Strike nearby enemies. The less health you have, the harder it hits.', cooldown: 9 },
  Frostweaver: { className: 'Mage', skill: 'Deep Freeze', description: 'Freeze regular enemies and slow bosses around an aimed enemy or yourself.', cooldown: 10 },
  Pyromancer: { className: 'Mage', skill: 'Wildfire', description: 'Create a fire circle up to 6.2 units toward the cursor. Enemies that cross it take damage and start burning.', cooldown: 10 },
  Marksman: { className: 'Archer', skill: 'Deadeye', description: 'Fire a heavy arrow at the enemy under the cursor.', cooldown: 10 },
  Warden: { className: 'Archer', skill: 'Snare Trap', description: 'Place a trap that damages and slows nearby enemies when triggered.', cooldown: 11 },
} as const
export type Specialization = keyof typeof specializations
export function isSpecialization(value: unknown): value is Specialization {
  return typeof value === 'string' && Object.hasOwn(specializations, value)
}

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
    cleave: { name: 'Arcane Bolt', description: 'Fire a bolt toward the cursor for up to 8.5 units. It stops at the first enemy or wall.', cooldown: 2.8, radius: 0.75, range: 8.5, damage: 43 },
    burst: { name: 'Frost Field', description: 'Freeze the ground up to 5.8 units toward the cursor. Enemies take damage on entry and move slower inside it.', cooldown: 5.5, radius: 3.0, range: 5.8, damage: 37 },
  },
  Archer: {
    maxHp: 106, attackRange: 6.75, attackDamage: 22,
    cleave: { name: 'Piercing Shot', description: 'Fire through enemies lined up with the enemy under the cursor.', cooldown: 3.2, radius: 0.64, range: 9.5, damage: 47 },
    burst: { name: 'Hamstring Shot', description: 'Aim an arrow that slows the first enemy it hits.', cooldown: 5, radius: 0.48, range: 9, damage: 34 },
  },
}
