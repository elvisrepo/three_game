export const cinematicSpells = {
  abyssalMaw: { name: 'Abyssal Maw', element: 'shark', aim: 'target', icon: '≋', color: 0x5feaff, range: 12,
    cooldown: 8, description: 'A shark breaches a water rift and carries its target beneath the floor.' },
  chainsOfPenance: { name: 'Chains of Penance', element: 'chains', aim: 'target', icon: '∞', color: 0xffcc71, range: 12,
    cooldown: 9, description: 'Golden seals suspend a target in a web of hooked chains.' },
  dragonfireCircle: { name: 'Dragonfire Circle', element: 'dragon', aim: 'cursor', icon: '♨', color: 0xff8a40, range: 11,
    cooldown: 13, description: 'A dragon traces a ring of fire that sweeps inward.' },
  stormheartGyroscope: { name: 'Stormheart Gyroscope', element: 'gyro', aim: 'cursor', icon: 'ϟ', color: 0xb798ff, range: 11,
    cooldown: 12, description: 'A brass construct fires chain lightning and ends with an overload.' },
  amethystVerdict: { name: 'Amethyst Verdict', element: 'amethyst', aim: 'target', icon: '◆', color: 0xe98aff, range: 12,
    cooldown: 9, description: 'Amethyst shards rise around a target, strike in sequence, and shatter.' },
  astralTome: { name: 'Astral Tome', element: 'tome', aim: 'cursor', icon: '✵', color: 0x94b7ff, range: 11,
    cooldown: 12, description: 'A floating tome opens an orrery whose planets strike enemies below.' },
  wildrootReliquary: { name: 'Wildroot Reliquary', element: 'reliquary', aim: 'target', icon: '❧', color: 0x8be79a, range: 12,
    cooldown: 11, description: 'Carved stones and braided roots close around a target.' },
  starbreakerLance: { name: 'Starbreaker Lance', element: 'lance', aim: 'target', icon: '✶', color: 0xa1e8ff, range: 12,
    cooldown: 8, description: 'A runic seal channels a beam that carries a target along its path.' },
  astralFang: { name: 'Astral Fang', element: 'wolf', aim: 'target', icon: '✧', color: 0xffdfa2, range: 12,
    cooldown: 9, description: 'A wolf of starlight leaps from a rift to seize its target.' },
} as const

export type CinematicSpellId = keyof typeof cinematicSpells
export const cinematicSpellIds = Object.keys(cinematicSpells) as CinematicSpellId[]
export function isCinematicSpell(id: string): id is CinematicSpellId {
  return Object.hasOwn(cinematicSpells, id)
}
