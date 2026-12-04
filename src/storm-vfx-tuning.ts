import { stormKeys, type StormSkill } from './storm-dragon'

export type StormLook = { color: string; scale: number; glow: number; particles: number }
export type StormLooks = Record<StormSkill, StormLook>

export const stormLookDefaults: Readonly<Record<StormSkill, Readonly<StormLook>>> = {
  q: { color: '#58c4ff', scale: 1, glow: 1, particles: 1 },
  w: { color: '#58c4ff', scale: 1, glow: 1, particles: 1 },
  e: { color: '#a879ff', scale: 1, glow: 1, particles: 1 },
  r: { color: '#ffba65', scale: 1, glow: 1, particles: 1 },
}

export const stormLookLimits = { scale: [0.5, 2], glow: [0, 2], particles: [0, 2] } as const
export const stormLookSliders = ['scale', 'glow', 'particles'] as const

export function newStormLooks(): StormLooks {
  return { q: { ...stormLookDefaults.q }, w: { ...stormLookDefaults.w }, e: { ...stormLookDefaults.e }, r: { ...stormLookDefaults.r } }
}

export function encodeStormLooks(looks: StormLooks) {
  return JSON.stringify({ format: 'floodgate-storm-vfx', version: 1, looks }, null, 2)
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function decodeStormLooks(json: string): StormLooks | null {
  let data: unknown
  try { data = JSON.parse(json) } catch { return null }
  if (!record(data) || data.format !== 'floodgate-storm-vfx' || data.version !== 1 || !record(data.looks)) return null
  const result = newStormLooks()
  for (const key of stormKeys) {
    const look = data.looks[key]
    if (!record(look) || typeof look.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(look.color)) return null
    result[key].color = look.color
    for (const field of stormLookSliders) {
      const value = look[field]
      const [min, max] = stormLookLimits[field]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return null
      result[key][field] = value
    }
  }
  return result
}
