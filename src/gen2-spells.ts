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

export const gen2Vol2Spells = {
  inkKraken: { name: 'Ink Kraken', element: 'ink', icon: '≋', color: 0xe8473a,
    description: 'Open an ink seal and summon tentacles that lash the area.' },
  eventHorizon: { name: 'Event Horizon', element: 'horizon', icon: '◉', color: 0xa77bff,
    description: 'Form a black hole that erupts into a luminous shock dome.' },
  tempestCrown: { name: 'Tempest Crown', element: 'tempest', icon: 'ϟ', color: 0x9d8bff,
    description: 'Unleash a vortex, lightning pylons, and molten fissures.' },
  paperDragon: { name: 'Paper Dragon', element: 'paper', icon: '◈', color: 0x3d8bff,
    description: 'Fold a flock of paper cranes into a dragon wreathed in blue fire.' },
  thousandBlades: { name: 'Thousand Blades', element: 'blades', icon: '⚔', color: 0x5fe8ff,
    description: 'Rain down a halo of blades before a giant sword shatters the dome.' },
  bloodEclipse: { name: 'Blood Eclipse', element: 'eclipse', icon: '☽', color: 0xff2a3c,
    description: 'Raise a crimson eclipse and split it with a pillar of light.' },
  glitchCascade: { name: 'Glitch Cascade', element: 'glitch', icon: '▦', color: 0x2af0ff,
    description: 'Drop a wireframe cube that breaks into voxels and neon shockwaves.' },
  sakuraTempest: { name: 'Sakura Tempest', element: 'sakura', icon: '✿', color: 0xff8fc8,
    description: 'Grow a cherry tree that bursts into petals and sweeping slashes.' },
  starfallBarrage: { name: 'Starfall Barrage', element: 'starfall', icon: '✦', color: 0xff7a2a,
    description: 'Call down a meteor barrage ending in an expanding fireball.' },
  maelstromTide: { name: 'Maelstrom Tide', element: 'maelstrom', icon: '∿', color: 0x2fd6c8,
    description: 'Summon a water serpent that crashes down from a whirlpool.' },
} as const

export type Gen2Bank = 'gen2' | 'gen2-vol2'
export function isGen2Bank(value: string | null): value is Gen2Bank {
  return value === 'gen2' || value === 'gen2-vol2'
}
export const gen2AbilityMetadata = { ...gen2Spells, ...gen2Vol2Spells }
export type Gen2SpellId = keyof typeof gen2AbilityMetadata
export const gen2SpellIds = Object.keys(gen2Spells) as (keyof typeof gen2Spells)[]
export const gen2Vol2SpellIds = Object.keys(gen2Vol2Spells) as (keyof typeof gen2Vol2Spells)[]
export function gen2BankFor(id: string): Gen2Bank | undefined {
  if (Object.hasOwn(gen2Spells, id)) return 'gen2'
  if (Object.hasOwn(gen2Vol2Spells, id)) return 'gen2-vol2'
}
