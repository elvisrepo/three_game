import type { PreviewChange, PreviewSettings, PreviewValue } from './gen2-vfx/runtime.js'

type Control = { section: string; key: string; initial: PreviewValue; min: number; max: number; step: number }
export type Gen2Look = { changes: PreviewChange[]; zoom: number }

const groupKeys = {
  'Global': ['lifetime', 'glow', 'shaderIntensity', 'opacity'],
  'Particles': ['particleSize', 'emissionRate'],
  'Lighting & impact': ['lightIntensity', 'lightRadius', 'cameraShake', 'explosionIntensity'],
}
const postKeys = ['exposure', 'bloomStrength', 'bloomRadius', 'bloomThreshold', 'vignette', 'chromaticAberration',
  'contrast', 'saturation', 'temperature', 'grain', 'distortion', 'flashStrength']
const reserved = new Set(['cooldown', 'castAnim', 'zoneRadius', 'range', 'minRange'])

function labelFor(key: string) {
  if (key === 'bhScale') return 'Black hole scale'
  if (key === 'bhHeight') return 'Black hole height'
  const words = key.replace(/^color([A-Z])/, '$1').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return words[0].toUpperCase() + words.slice(1)
}

function buildControl(section: string, key: string, initial: PreviewValue): Control {
  const signed = /tilt|temperature/i.test(key)
  const minimum = key === 'lifetime' ? 0.5 : signed ? -2 : 0
  const maximum = key === 'lifetime' ? 1.5 : Math.max(1, typeof initial === 'number' ? initial * 2.5 : 1)
  return { section, key, initial, min: minimum, max: Math.ceil(maximum * 1000) / 1000, step: key === 'grain' || key === 'temperature' ? 0.001 : 0.01 }
}

function controlGroups(element: string, settings: PreviewSettings) {
  const controls = Object.entries(settings[element]).filter(([key]) => !reserved.has(key))
    .map(([key, value]) => buildControl(element, key, value))
  const colors = controls.filter(control => typeof control.initial === 'string' && /^#[0-9a-f]{6}$/i.test(control.initial))
  const light = controls.filter(control => typeof control.initial === 'number' && /glow|opacity|intensity|strength/i.test(control.key))
  const shape = controls.filter(control => typeof control.initial === 'number' && !light.includes(control))
  const groups: [string, Control[]][] = [['Shape, size & motion', shape], ['Glow & intensity', light], ['Colors', colors]]
  for (const [name, keys] of Object.entries(groupKeys)) {
    groups.push([name, keys.map(key => buildControl('global', key, settings.global[key]))])
  }
  groups.push(['Post-processing', postKeys.map(key => buildControl('post', key, settings.post[key]))])
  return groups
}

const address = (section: string, key: string) => section + '.' + key
export function readGen2Look(value: unknown, element: string, settings: PreviewSettings): Gen2Look | null {
  if (!value || typeof value !== 'object' || !('changes' in value) || !('zoom' in value)) return null
  const { changes, zoom } = value
  if (!Array.isArray(changes) || typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < .65 || zoom > 1.6) return null
  const fields = new Map(controlGroups(element, settings).flatMap(([, group]) => group)
    .map(control => [address(control.section, control.key), control]))
  const result: PreviewChange[] = []
  const visited = new Set<string>()
  for (const item of changes) {
    if (!Array.isArray(item) || item.length !== 3) return null
    const [section, key, current] = item
    if (typeof section !== 'string' || typeof key !== 'string') return null
    const id = address(section, key)
    const control = fields.get(id)
    if (!control || visited.has(id)) return null
    if (typeof control.initial === 'string'
      ? typeof current !== 'string' || !/^#[0-9a-f]{6}$/i.test(current)
      : typeof current !== 'number' || !Number.isFinite(current) || current < control.min || current > control.max) return null
    result.push([section, key, current])
    visited.add(id)
  }
  return { changes: result, zoom }
}

export function buildGen2Controls(host: HTMLElement, element: string, settings: PreviewSettings, look: Gen2Look,
  edited: (look: Gen2Look) => void) {
  host.replaceChildren()
  const values = new Map(look.changes.map(([section, key, value]) => [address(section, key), value]))
  for (const [index, [title, group]] of controlGroups(element, settings).entries()) {
    if (!group.length) continue
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    summary.textContent = title
    details.open = index === 0
    details.append(summary)
    for (const { section, key, initial, min, max, step } of group) {
      const label = document.createElement('label')
      label.className = 'vfx-label'
      const input = document.createElement('input')
      input.id = 'vfx-param-' + section + '-' + key
      input.type = typeof initial === 'string' ? 'color' : 'range'
      input.min = String(min)
      input.max = String(max)
      input.step = String(step)
      const id = address(section, key)
      input.value = String(values.get(id) ?? initial)
      const output = document.createElement('output')
      output.value = input.value
      output.htmlFor = input.id
      label.htmlFor = input.id
      label.append(labelFor(key), output)
      details.append(label, input)
      input.addEventListener('input', () => {
        const value = input.type === 'color' ? input.value : input.valueAsNumber
        output.value = input.value
        const changes = look.changes.filter(change => change[0] !== section || change[1] !== key)
        if (value !== initial) changes.push([section, key, value])
        look = { ...look, changes }
        edited(look)
      })
    }
    host.append(details)
  }
  const label = document.createElement('label')
  label.textContent = 'Preview zoom'
  const zoom = document.createElement('input')
  zoom.type = 'range'
  zoom.min = '.65'
  zoom.max = '1.6'
  zoom.step = '.01'
  zoom.value = String(look.zoom)
  zoom.addEventListener('input', () => {
    look = { ...look, zoom: zoom.valueAsNumber }
    edited(look)
  })
  label.append(zoom)
  host.append(label)
}
