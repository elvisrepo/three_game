import { stormKeys, type StormSkill } from './storm-dragon'

type Group = 'Shape & motion' | 'Glow & lighting' | 'Particles' | 'Colors'
type Slider = { label: string; group: Group; initial: number; min: number; max: number }
type Swatch = { label: string; group: Group; initial: string }

function slider(label: string, group: Group, min: number, max: number): Slider {
  return { label, group, initial: 1, min, max }
}
function swatch(label: string, initial = '#ffffff'): Swatch {
  return { label, group: 'Colors', initial }
}

export const stormDetailControls = {
  q: {
    coreWidth: slider('Beam core width', 'Shape & motion', .35, 2.5),
    sheathWidth: slider('Outer glow width', 'Shape & motion', .35, 2.5),
    arcSpeed: slider('Lightning arc speed', 'Shape & motion', 0, 3),
    arcSpread: slider('Lightning arc spread', 'Shape & motion', 0, 2.3),
    muzzleSize: slider('Muzzle flash size', 'Shape & motion', .25, 2.5),
    sheathGlow: slider('Outer glow strength', 'Glow & lighting', 0, 2.5),
    arcGlow: slider('Lightning arc brightness', 'Glow & lighting', 0, 2.5),
    muzzleGlow: slider('Muzzle flash strength', 'Glow & lighting', 0, 2.5),
    coreTint: swatch('Beam core tint'),
    arcColor: swatch('Lightning accent', '#a879ff'),
    muzzleTint: swatch('Muzzle flash tint'),
  },
  w: {
    coreWidth: slider('Trail core width', 'Shape & motion', .35, 2.5),
    sheathWidth: slider('Trail halo width', 'Shape & motion', .35, 2.5),
    flowSpeed: slider('Trail flow speed', 'Shape & motion', 0, 3),
    trailGlow: slider('Trail brightness', 'Glow & lighting', 0, 2.5),
    sparkSpread: slider('Spark spread', 'Particles', 0, 3),
    sparkSize: slider('Spark size', 'Particles', 0, 3),
    curlSpeed: slider('Spark curl speed', 'Particles', 0, 3),
    coreTint: swatch('Trail core tint'),
    sparkAccent: swatch('Spark accent', '#ffba65'),
  },
  e: {
    swirlSpeed: slider('Vortex rotation speed', 'Shape & motion', 0, 3),
    boundaryWidth: slider('Boundary ring width', 'Shape & motion', .35, 3),
    centerSize: slider('Dark center size', 'Shape & motion', .4, 2.1),
    swirlGlow: slider('Vortex stream brightness', 'Glow & lighting', 0, 2.5),
    boundaryGlow: slider('Boundary ring brightness', 'Glow & lighting', 0, 2.5),
    moteSpeed: slider('Inward mote speed', 'Particles', 0, 3),
    moteSize: slider('Mote size', 'Particles', 0, 3),
    boundaryTint: swatch('Boundary ring tint'),
    centerTint: swatch('Center glow tint'),
    moteTint: swatch('Mote tint'),
  },
  r: {
    starSize: slider('Star size', 'Shape & motion', .3, 2.5),
    descentHeight: slider('Descent height', 'Shape & motion', .25, 1.8),
    starSpin: slider('Star spin speed', 'Shape & motion', 0, 3),
    ringSize: slider('Impact ring size', 'Shape & motion', .4, 2),
    waveSpeed: slider('Shockwave speed', 'Shape & motion', .25, 3),
    flashSize: slider('Flash size', 'Shape & motion', .25, 2.5),
    flashGlow: slider('Flash intensity', 'Glow & lighting', 0, 2.5),
    lightStrength: slider('Impact light intensity', 'Glow & lighting', 0, 3),
    lightRadius: slider('Impact light radius', 'Glow & lighting', .25, 2),
    debrisSize: slider('Debris size', 'Particles', 0, 3),
    debrisSpread: slider('Debris spread', 'Particles', 0, 2.5),
    debrisSpeed: slider('Debris outward speed', 'Particles', .2, 3),
    starTint: swatch('Star surface tint'),
    waveTint: swatch('Shockwave tint'),
    debrisAccent: swatch('Debris accent', '#a879ff'),
  },
}

type DetailControls = typeof stormDetailControls
type Details<K extends StormSkill> = { [F in keyof DetailControls[K]]: DetailControls[K][F] extends Slider ? number : string }
export type StormLook = { color: string; scale: number; glow: number; particles: number }
export type StormLooks = { [K in StormSkill]: StormLook & { detail: Details<K> } }

export const stormLookLimits = { scale: [0.5, 2], glow: [0, 2], particles: [0, 2] } as const
export const stormLookSliders = ['scale', 'glow', 'particles'] as const

function makeLook<K extends StormSkill>(skill: K, color: string): StormLooks[K] {
  const detail = Object.fromEntries(Object.entries(stormDetailControls[skill]).map(([key, control]) => [key, control.initial]))
  return { color, scale: 1, glow: 1, particles: 1, detail } as StormLooks[K]
}

export function newStormLooks(): StormLooks {
  return {
    q: makeLook('q', '#58c4ff'), w: makeLook('w', '#58c4ff'),
    e: makeLook('e', '#a879ff'), r: makeLook('r', '#ffba65'),
  }
}

export const stormLookDefaults = newStormLooks()

export function encodeStormLooks(looks: StormLooks) {
  return JSON.stringify({ format: 'floodgate-storm-vfx', version: 2, looks }, null, 2)
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function color(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

function within(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function decodeStormLooks(json: string): StormLooks | null {
  let data: unknown
  try { data = JSON.parse(json) } catch { return null }
  if (!record(data) || data.format !== 'floodgate-storm-vfx' || (data.version !== 1 && data.version !== 2) || !record(data.looks)) return null
  const result = newStormLooks()
  for (const skill of stormKeys) {
    const look = data.looks[skill]
    if (!record(look) || !color(look.color)) return null
    result[skill].color = look.color.toLowerCase()
    for (const field of stormLookSliders) {
      const value = look[field]
      const [min, max] = stormLookLimits[field]
      if (!within(value, min, max)) return null
      result[skill][field] = value
    }
    if (data.version === 1) continue
    if (!record(look.detail)) return null
    for (const [field, control] of Object.entries(stormDetailControls[skill])) {
      const value = look.detail[field]
      if ('min' in control) {
        if (!within(value, control.min, control.max)) return null
        Object.assign(result[skill].detail, { [field]: value })
      } else {
        if (!color(value)) return null
        Object.assign(result[skill].detail, { [field]: value.toLowerCase() })
      }
    }
  }
  return result
}
