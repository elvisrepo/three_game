type LinearExtSpell = {
  name: string
  element: string
  description: string
  icon: string
  color: number
  aim: 'cursor' | 'facing' | 'self'
  animation: string
  range: number
  cooldown: number
  persistent?: true
}

export const linearExtSpells = {
  pyreCrown: {
    name: 'Pyre Crown', element: 'pyre', description: 'Raise a crown of molten blades around the cursor.',
    icon: '♜', color: 0xff6a1e, aim: 'cursor', animation: 'GroundCast', range: 18, cooldown: 1.6,
  },
  krakenCrown: {
    name: 'Kraken Crown', element: 'kraken', description: 'Summon a ring of tidal tentacles around the cursor.',
    icon: '≋', color: 0x3fe0c8, aim: 'cursor', animation: 'ThrowCast', range: 18, cooldown: 2.2,
  },
  electricalSphere: {
    name: 'Electrical Sphere', element: 'electrical', description: 'Gather a storm inside a glowing sphere.',
    icon: 'ϟ', color: 0xff7a30, aim: 'cursor', animation: 'QuickCast', range: 18, cooldown: 2,
  },
  earthenSpire: {
    name: 'Earthen Spire', element: 'earth', description: 'Drive a line of rising stone forward.',
    icon: '▲', color: 0xc29471, aim: 'facing', animation: 'QuickCast', range: 18, cooldown: 1.4,
  },
  verdantGate: {
    name: 'Verdant Gate', element: 'portal', description: 'Raise a living arch. Recast to replace it.',
    icon: '∩', color: 0x79ef27, aim: 'cursor', animation: 'ThrowCast', range: 17, cooldown: 2.6, persistent: true,
  },
  tidewroughtRing: {
    name: 'Tidewrought Ring', element: 'aether', description: 'Raise a ring of flowing water. Recast to replace it.',
    icon: '◉', color: 0x3fd8ff, aim: 'cursor', animation: 'QuickCast', range: 18, cooldown: 2.8, persistent: true,
  },
  firePortal: {
    name: 'Fire Portal', element: 'firePortal', description: 'Trace an upright circle in fire. Recast to replace it.',
    icon: '⊙', color: 0xffb02e, aim: 'cursor', animation: 'GroundCast', range: 18, cooldown: 3, persistent: true,
  },
  electricBoost: {
    name: 'Electric Boost', element: 'boost', description: 'Surround yourself with lightning. Cast again to end it early.',
    icon: '↯', color: 0x6faeff, aim: 'self', animation: '', range: 0, cooldown: 0,
  },
  magicBoost: {
    name: 'Magic Boost', element: 'magic', description: 'Wrap yourself in arcane ribbons. Cast again to end it early.',
    icon: '✧', color: 0xb685ff, aim: 'self', animation: '', range: 0, cooldown: 0,
  },
  fireBoost: {
    name: 'Fire Boost', element: 'fire', description: 'Wreathe yourself in flames. Cast again to end it early.',
    icon: '♨', color: 0xff7450, aim: 'self', animation: '', range: 0, cooldown: 0,
  },
} as const satisfies Record<string, LinearExtSpell>

export type LinearExtSpellId = keyof typeof linearExtSpells
export const linearExtSpellIds = Object.keys(linearExtSpells) as LinearExtSpellId[]
export const isLinearExtSpell = (id: string): id is LinearExtSpellId => Object.hasOwn(linearExtSpells, id)

export const sharedLinearExtIds = ['firePortal', 'verdantGate', 'pyreCrown', 'krakenCrown',
  'electricalSphere', 'earthenSpire', 'tidewroughtRing', 'electricBoost', 'magicBoost', 'fireBoost'] as const satisfies readonly LinearExtSpellId[]
export type SharedLinearExtId = typeof sharedLinearExtIds[number]
export const isSharedLinearExt = (id: string): id is SharedLinearExtId => sharedLinearExtIds.some(spell => spell === id)
