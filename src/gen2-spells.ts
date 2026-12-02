export const gen2Spells = {
  prismCathedral: { name: 'Prism Cathedral', element: 'prism', icon: '◇', color: 0xc49bff,
    description: 'Raise a stained-glass cathedral and shatter it in a prismatic blast.' },
  mercuryHydra: { name: 'Mercury Hydra', element: 'mercury', icon: '≋', color: 0xa6c2d8,
    description: 'Conjure three liquid-metal heads that lunge from a reflective pool.' },
  solarLotus: { name: 'Solar Lotus', element: 'solar', icon: '✺', color: 0xff7a29,
    description: 'Unfold molten petals around a miniature sun, then burn the area.' },
  chronoFracture: { name: 'Chrono Fracture', element: 'chrono', icon: '◷', color: 0xe4be64,
    description: 'Raise hexagonal tiles, freeze time, and rewind the impact.' },
  auroraLeviathan: { name: 'Aurora Leviathan', element: 'aurora', icon: '∿', color: 0x45f0a8,
    description: 'Summon a spectral whale through an aurora-lit rift.' },
  sandDjinn: { name: 'Sand Djinn', element: 'djinn', icon: '♜', color: 0xd9922b,
    description: 'Form a djinn from gold and sand that slams the ground.' },
  cryoDendriteNova: { name: 'Cryo Dendrite Nova', element: 'cryo', icon: '❄', color: 0x6be3ff,
    description: 'Spread frost across the ground and break an ice dome into shards.' },
  abyssalSporeBloom: { name: 'Abyssal Spore Bloom', element: 'spore', icon: '✦', color: 0xdf4fff,
    description: 'Grow a bioluminescent mushroom and release a wave of glowing spores.' },
  orbitalLance: { name: 'Orbital Lance', element: 'orbital', icon: '↓', color: 0x3d8cff,
    description: 'Mark the ground for an orbital strike that leaves a molten crater.' },
  bansheeRequiem: { name: 'Banshee Requiem', element: 'banshee', icon: '♬', color: 0x28e6b8,
    description: 'Call circling wraiths and spectral flames that draw spirits from their targets.' },
} as const

export type Gen2SpellId = keyof typeof gen2Spells
export const gen2SpellIds = Object.keys(gen2Spells) as Gen2SpellId[]
export function isGen2Spell(id: string): id is Gen2SpellId {
  return Object.hasOwn(gen2Spells, id)
}
