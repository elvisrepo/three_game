import * as THREE from 'three'
import { loadCharacter } from './characters'
import { buildCourtyard } from './courtyard'
import type { ArenaView } from './scene'
import { stormKeys, stormPower, stormSkills, type StormSkill } from './storm-dragon'
import { StormDragonView, stormFlightLift, type StormVisualFrame } from './storm-dragon-view'
import { decodeStormLooks, encodeStormLooks, newStormLooks, stormLookDefaults, stormLookLimits, stormLookSliders } from './storm-vfx-tuning'

const fps = 60
const openingFrame: Record<StormSkill, number> = { q: 42, w: 22, e: 70, r: 48 }
const descriptions: Record<StormSkill, string> = { q: 'Beam width', w: 'Trail width', e: 'Well diameter', r: 'Star and impact scale' }

export function createVfxEditor(view: ArenaView, trigger: HTMLButtonElement) {
  const dialog = document.createElement('dialog')
  dialog.className = 'game-dialog vfx-editor'
  dialog.setAttribute('aria-labelledby', 'vfx-editor-title')
  dialog.innerHTML = `
    <header class="trainer-header">
      <h2 id="vfx-editor-title">VFX Editor</h2>
      <button class="reset" type="button" data-close aria-label="Close VFX Editor">✕</button>
    </header>
    <div class="vfx-workspace">
      <div class="vfx-stage" aria-label="Storm Dragon effect preview"></div>
      <div class="vfx-inspector">
        <label for="vfx-skill">Storm Dragon skill</label>
        <select id="vfx-skill"></select>
        <fieldset>
          <legend>Playback</legend>
          <div class="vfx-toolbar">
            <button class="reset" type="button" id="vfx-play">Play</button>
            <button class="reset" type="button" id="vfx-replay">Replay</button>
            <button class="reset" type="button" id="vfx-previous" aria-label="Previous frame">−1</button>
            <button class="reset" type="button" id="vfx-next" aria-label="Next frame">+1</button>
          </div>
          <label class="vfx-label" for="vfx-time">Timeline <output id="vfx-time-value" for="vfx-time"></output></label>
          <input id="vfx-time" type="range" min="0" step="1">
          <div class="vfx-toolbar vfx-options">
            <label>Speed <select id="vfx-speed"><option value=".25">¼×</option><option value=".5">½×</option><option value="1" selected>1×</option><option value="2">2×</option></select></label>
            <label><input id="vfx-loop" type="checkbox" checked> Loop</label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Appearance</legend>
          <label class="vfx-label" for="vfx-color">Primary color <input id="vfx-color" type="color"></label>
          <div id="vfx-sliders"></div>
          <button class="reset" type="button" id="vfx-reset">Reset this skill</button>
        </fieldset>
        <fieldset>
          <legend>Presets</legend>
          <div class="vfx-toolbar">
            <button class="reset" type="button" id="vfx-export">Export JSON</button>
            <button class="reset" type="button" id="vfx-import">Import JSON</button>
            <input id="vfx-file" type="file" accept=".json,application/json" hidden>
          </div>
          <p id="vfx-status" class="dialog-note" role="status"></p>
        </fieldset>
      </div>
    </div>
  `
  document.body.append(dialog)

  const element = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!
  const select = element<HTMLSelectElement>('#vfx-skill')
  const stage = element<HTMLDivElement>('.vfx-stage')
  const play = element<HTMLButtonElement>('#vfx-play')
  const timeline = element<HTMLInputElement>('#vfx-time')
  const timeValue = element<HTMLOutputElement>('#vfx-time-value')
  const speed = element<HTMLSelectElement>('#vfx-speed')
  const loop = element<HTMLInputElement>('#vfx-loop')
  const color = element<HTMLInputElement>('#vfx-color')
  const file = element<HTMLInputElement>('#vfx-file')
  const status = element('#vfx-status')
  const sliders = stormLookSliders.map(field => {
    const label = document.createElement('label')
    label.className = 'vfx-label'
    const title = document.createElement('span')
    const output = document.createElement('output')
    const input = document.createElement('input')
    input.id = 'vfx-' + field
    input.type = 'range'
    input.step = '0.01'
    const [min, max] = stormLookLimits[field]
    input.min = String(min)
    input.max = String(max)
    output.htmlFor = input.id
    label.htmlFor = input.id
    label.append(title, output)
    element('#vfx-sliders').append(label, input)
    return { field, input, title, output }
  })
  for (const key of stormKeys) select.add(new Option(key.toUpperCase() + ' · ' + stormSkills[key].name, key))

  let looks = newStormLooks()
  let skill: StormSkill = 'q'
  let frame = openingFrame.q
  let playback = frame
  let playing = false
  let dirty = true
  let last: number | undefined
  let pixelRatio = 0
  let preview: ReturnType<typeof createStormPreview> | undefined
  new ResizeObserver(() => { dirty = true }).observe(stage)

  const end = () => Math.ceil(stormSkills[skill].duration * fps)
  function syncTime() {
    timeline.value = String(frame)
    timeValue.value = (frame / fps).toFixed(2) + ' s'
    timeline.setAttribute('aria-valuetext', timeValue.value)
    play.textContent = playing ? 'Pause' : 'Play'
  }
  function seek(value: number) {
    frame = Math.max(0, Math.min(end(), value))
    playback = frame
    dirty = true
    syncTime()
  }
  function syncLook() {
    color.value = looks[skill].color
    for (const { field, input, title, output } of sliders) {
      input.value = String(looks[skill][field])
      title.textContent = field === 'scale' ? descriptions[skill] : field === 'glow' ? 'Glow intensity' : 'Particle intensity'
      output.value = Number(input.value).toFixed(2)
    }
    dirty = true
  }

  select.addEventListener('change', () => {
    skill = select.value as StormSkill
    playing = false
    timeline.max = String(end())
    seek(openingFrame[skill])
    syncLook()
  })
  play.addEventListener('click', () => {
    playing = !playing
    if (playing && frame === end()) seek(0)
    last = undefined
    syncTime()
  })
  element('#vfx-replay').addEventListener('click', () => {
    playing = true
    last = undefined
    seek(0)
  })
  const scrub = (value: number) => { playing = false; seek(value) }
  element('#vfx-previous').addEventListener('click', () => scrub(frame - 1))
  element('#vfx-next').addEventListener('click', () => scrub(frame + 1))
  timeline.addEventListener('input', () => scrub(timeline.valueAsNumber))
  color.addEventListener('input', () => { looks[skill].color = color.value; dirty = true })
  for (const { field, input, output } of sliders) input.addEventListener('input', () => {
    looks[skill][field] = input.valueAsNumber
    output.value = input.valueAsNumber.toFixed(2)
    dirty = true
  })
  element('#vfx-reset').addEventListener('click', () => {
    looks[skill] = { ...stormLookDefaults[skill] }
    syncLook()
  })
  element('#vfx-export').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([encodeStormLooks(looks)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'storm-dragon-vfx.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    status.textContent = 'Preset exported.'
  })
  element('#vfx-import').addEventListener('click', () => file.click())
  let importSequence = 0
  file.addEventListener('change', async () => {
    const request = ++importSequence
    const chosen = file.files?.[0]
    file.value = ''
    if (!chosen) return
    let result: ReturnType<typeof decodeStormLooks> = null
    try { if (chosen.size <= 16_384) result = decodeStormLooks(await chosen.text()) } catch {}
    if (request !== importSequence || !dialog.open) return
    if (!result) {
      status.textContent = 'Choose a valid Storm Dragon VFX preset exported by this editor.'
      return
    }
    looks = result
    syncLook()
    status.textContent = 'Preset imported.'
  })

  trigger.addEventListener('click', () => {
    preview ??= createStormPreview(() => { dirty = true })
    dialog.showModal()
    view.mountVfxCanvas(stage)
    timeline.max = String(end())
    seek(frame)
    syncLook()
  })
  element('[data-close]').addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => {
    importSequence++
    playing = false
    last = undefined
    view.restoreVfxCanvas()
    trigger.focus()
  })

  return {
    dialog,
    draw(now: number) {
      if (!dialog.open || !preview) return
      if (playing && last !== undefined) {
        playback += Math.min(.1, Math.max(0, (now - last) / 1000)) * fps * Number(speed.value)
        if (playback >= end()) {
          if (loop.checked) playback %= end()
          else { playing = false; playback = end() }
        }
        const next = Math.floor(playback)
        if (next !== frame) { frame = next; dirty = true; syncTime() }
      }
      last = now
      if (pixelRatio !== devicePixelRatio) { pixelRatio = devicePixelRatio; dirty = true }
      if (!dirty || !stage.clientWidth || !stage.clientHeight) return
      dirty = false
      const elapsed = Math.min(frame / fps, stormSkills[skill].duration)
      preview.sample(skill, elapsed, looks)
      view.renderVfxPreview(preview.scene, preview.camera, stage.clientWidth, stage.clientHeight)
    },
  }
}

function createStormPreview(invalidate: () => void) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x161e2b)
  const camera = new THREE.OrthographicCamera(-10, 10, 7, -7, .1, 70)
  camera.position.set(8, 18, 19)
  camera.lookAt(0, .5, 0)
  const floor = buildCourtyard([])
  const effect = new StormDragonView()
  const actor = new THREE.Group()
  const key = new THREE.DirectionalLight(0xffe4c3, 2.1)
  key.position.set(-6, 12, 7)
  scene.add(floor.room, effect.group, actor, key, new THREE.HemisphereLight(0xd9edff, 0x48415b, 1.5))
  let dragon: Awaited<ReturnType<typeof loadCharacter>> | undefined
  void loadCharacter('storm-dragon').then(model => {
    dragon = model
    actor.add(model.root)
    invalidate()
  }).catch(() => {
    // Keep the effect operable if the optional preview model could not load.
  })
  const base = stormPower(0)
  return {
    scene,
    camera,
    sample(skill: StormSkill, elapsed: number, looks: ReturnType<typeof newStormLooks>) {
      const origin = { x: 0, z: 4.6 }
      const target = { x: 0, z: -1 }
      const visual: StormVisualFrame = {}
      actor.position.set(origin.x, 0, origin.z)
      actor.rotation.y = Math.PI
      let clip = 'Channel'
      if (skill === 'q') visual.beam = { origin, center: { x: 0, z: origin.z - base.beamRange }, radius: stormSkills.q.radius, elapsed }
      if (skill === 'e') {
        clip = 'GroundCast'
        visual.well = { origin, center: target, radius: base.wellRadius, elapsed }
      }
      if (skill === 'r') {
        clip = 'ThrowCast'
        visual.star = { origin, center: target, radius: base.starRadius, elapsed }
      }
      if (skill === 'w') {
        clip = 'Flight'
        const progress = elapsed / stormSkills.w.duration
        const position = { x: 0, z: origin.z - base.flightRange * progress }
        actor.position.set(position.x, stormFlightLift(progress), position.z)
        visual.flight = { origin, position, elapsed }
      }
      dragon?.pose({ clip, time: elapsed }, false)
      effect.draw(visual, camera, elapsed, looks)
    },
  }
}
