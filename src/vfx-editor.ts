import * as THREE from 'three'
import { loadCharacter } from './characters'
import { buildCourtyard } from './courtyard'
import type { ArenaView } from './scene'
import { gen2Vol2SpellIds, gen2Vol2Spells } from './gen2-spells'
import type { Gen2Runtime, PreviewSettings } from './gen2-vfx/runtime.js'
import { buildGen2Controls, readGen2Look, type Gen2Look } from './vfx-gen2-controls'
import { stormKeys, stormPower, stormSkills, type StormSkill } from './storm-dragon'
import { StormDragonView, stormFlightLift, type StormVisualFrame } from './storm-dragon-view'
import { decodeStormLooks, encodeStormLooks, newStormLooks, stormDetailControls, stormLookLimits, stormLookSliders } from './storm-vfx-tuning'

const fps = 60
const openingFrame: Record<StormSkill, number> = { q: 42, w: 22, e: 70, r: 48 }
const descriptions: Record<StormSkill, string> = { q: 'Beam width', w: 'Trail width', e: 'Well diameter', r: 'Star and impact scale' }

export function createVfxEditor(view: ArenaView, trigger: HTMLButtonElement) {
  const dialog = document.createElement('dialog')
  dialog.className = 'game-dialog vfx-editor'
  dialog.setAttribute('aria-labelledby', 'vfx-editor-title')
  const gen2Camera = new THREE.OrthographicCamera(-11, 11, 8, -8, .1, 80)
  gen2Camera.position.set(6, 21, 23)
  gen2Camera.lookAt(0, 1.4, 0)
  dialog.innerHTML = `
    <header class="trainer-header">
      <h2 id="vfx-editor-title">VFX Editor</h2>
      <button class="reset" type="button" data-close aria-label="Close VFX Editor">✕</button>
    </header>
    <div class="vfx-workspace">
      <div class="vfx-stage" aria-label="Spell effect preview"><p id="vfx-stage-status" role="status" hidden></p></div>
      <div class="vfx-inspector">
        <label for="vfx-skill">Spell</label>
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
        <fieldset id="vfx-storm-appearance">
          <legend>Appearance</legend>
          <label class="vfx-label" for="vfx-color">Primary color <input id="vfx-color" type="color"></label>
          <div id="vfx-sliders"></div>
                  </fieldset>
        <div id="vfx-storm-details"></div>
        <div id="vfx-gen2-controls" hidden></div>
        <button class="reset" type="button" id="vfx-reset">Reset this spell</button>
        <fieldset>
          <legend>Presets</legend>
          <div id="vfx-named-presets" hidden>
            <label for="vfx-preset-list">Saved looks for this spell</label>
            <select id="vfx-preset-list"></select>
            <label for="vfx-preset-name">Preset name</label>
            <input id="vfx-preset-name" type="text" maxlength="48" autocomplete="off">
            <div class="vfx-toolbar">
              <button class="reset" type="button" id="vfx-save">Save</button>
              <button class="reset" type="button" id="vfx-load">Load</button>
              <button class="reset" type="button" id="vfx-delete">Delete</button>
            </div>
          </div>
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
  const stormGroup = document.createElement('optgroup')
  stormGroup.label = 'Storm Dragon'
  for (const key of stormKeys) stormGroup.append(new Option(key.toUpperCase() + ' · ' + stormSkills[key].name, key))
  const volumeGroup = document.createElement('optgroup')
  volumeGroup.label = 'Gen 2 · Vol. 2'
  for (const id of gen2Vol2SpellIds) volumeGroup.append(new Option(gen2Vol2Spells[id].name, id))
  select.append(stormGroup, volumeGroup)

  const stormDetails = element('#vfx-storm-details')
  const genControls = element('#vfx-gen2-controls')
  const stageStatus = element('#vfx-stage-status')
  const presetList = element<HTMLSelectElement>('#vfx-preset-list')
  const presetName = element<HTMLInputElement>('#vfx-preset-name')
  const storageKey = 'floodgate:gen2-vfx-presets'
  type GenSpell = keyof typeof gen2Vol2Spells
  let selectedGen: GenSpell | undefined
  let previewRuntime: Gen2Runtime | undefined
  let previewSettings: PreviewSettings | undefined
  let runtimeRequest: Promise<void> | undefined
  let genLook: Gen2Look = { changes: [], zoom: 1 }
  const drafts = new Map<GenSpell, Gen2Look>()
  let revision = 0
  type NamedLook = { spell: GenSpell; name: string; look: Gen2Look }
  let presets: NamedLook[] = []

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

  const end = () => selectedGen
    ? Math.ceil(6.3 * Number(genLook.changes.find(([section, key]) => section === 'global' && key === 'lifetime')?.[2] ?? 1) * fps)
    : Math.ceil(stormSkills[skill].duration * fps)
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
  function syncStormDetails() {
    const openGroups = new Set(Array.from(stormDetails.querySelectorAll('details[open] summary'), item => item.textContent))
    stormDetails.replaceChildren()
    const selection = skill
    const values: Record<string, number | string> = looks[selection].detail
    const groups = new Map<string, HTMLDetailsElement>()
    for (const [field, descriptor] of Object.entries(stormDetailControls[selection])) {
      let group = groups.get(descriptor.group)
      if (!group) {
        group = document.createElement('details')
        const summary = document.createElement('summary')
        summary.textContent = descriptor.group
        group.open = openGroups.has(descriptor.group) || (!openGroups.size && groups.size === 0)
        group.append(summary)
        stormDetails.append(group)
        groups.set(descriptor.group, group)
      }
      const input = document.createElement('input')
      input.id = 'vfx-storm-' + field
      const label = document.createElement('label')
      label.className = 'vfx-label'
      label.htmlFor = input.id
      label.textContent = descriptor.label
      if ('min' in descriptor) {
        input.type = 'range'
        input.min = String(descriptor.min)
        input.max = String(descriptor.max)
        input.step = '0.01'
        input.value = String(values[field])
        const output = document.createElement('output')
        output.htmlFor = input.id
        output.value = input.valueAsNumber.toFixed(2)
        label.append(output)
        group.append(label, input)
        input.addEventListener('input', () => {
          values[field] = input.valueAsNumber
          output.value = input.valueAsNumber.toFixed(2)
          dirty = true
        })
      } else {
        input.type = 'color'
        input.value = String(values[field])
        label.append(input)
        group.append(label)
        input.addEventListener('input', () => {
          values[field] = input.value
          dirty = true
        })
      }
    }
  }

  function syncLook() {
    color.value = looks[skill].color
    for (const { field, input, title, output } of sliders) {
      input.value = String(looks[skill][field])
      title.textContent = field === 'scale' ? descriptions[skill] : field === 'glow' ? 'Glow intensity' : 'Particle intensity'
      output.value = Number(input.value).toFixed(2)
    }
    syncStormDetails()
    dirty = true
  }

  function syncNamed() {
    const options = presets.filter(preset => preset.spell === selectedGen)
    presetList.replaceChildren(new Option('Choose preset', ''), ...options.map(preset => new Option(preset.name)))
  }

  function syncGenControls() {
    if (!previewSettings || !selectedGen) return
    buildGen2Controls(genControls, gen2Vol2Spells[selectedGen].element, previewSettings, genLook, look => {
      if (!selectedGen) return
      genLook = look
      drafts.set(selectedGen, look)
      timeline.max = String(end())
      if (frame > end()) seek(end())
      revision++
      dirty = true
    })
    dirty = true
  }

  function showGenPreview() {
    if (!selectedGen || !dialog.open) return
    if (view.canvas.parentElement === stage) view.restoreVfxCanvas()
    if (previewRuntime) {
      stage.append(previewRuntime.canvas)
      previewRuntime.canvas.hidden = false
      stageStatus.hidden = true
      syncGenControls()
      return
    }
    stageStatus.hidden = false
    stageStatus.textContent = 'Loading Gen 2 preview…'
    if (runtimeRequest) return
    runtimeRequest = import('./gen2-vfx/runtime.js').then(async ({ createGen2Runtime }) => {
      previewRuntime = await createGen2Runtime('gen2-vol2', 480, 320, gen2Camera, () => {}, [], false, true)
      previewSettings = previewRuntime.previewSettings()
      try {
        const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
        if (Array.isArray(raw)) presets = raw.flatMap(preset => {
          if (!preset || !Object.hasOwn(gen2Vol2Spells, preset.spell) || typeof preset.name !== 'string') return []
          const spell = preset.spell as GenSpell
          const look = readGen2Look(preset.look, gen2Vol2Spells[spell].element, previewSettings!)
          return look ? [{ spell, name: preset.name, look }] : []
        })
      } catch {}
      syncNamed()
      showGenPreview()
    }).catch(error => {
      if (!selectedGen || !dialog.open) return
      console.error('Gen 2 VFX preview failed to start.', error)
      stageStatus.textContent = 'Preview failed to load. Reopen the editor to retry.'
    }).finally(() => { runtimeRequest = undefined })
  }

  function saveNamed(next: NamedLook[], message: string) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      status.textContent = 'Browser storage is unavailable. You can still export JSON.'
      return false
    }
    presets = next
    syncNamed()
    status.textContent = message
    return true
  }

  function applyGenLook(look: Gen2Look) {
    if (!selectedGen) return
    genLook = look
    drafts.set(selectedGen, look)
    timeline.max = String(end())
    seek(Math.min(frame, end()))
    revision++
    syncGenControls()
  }

  element('#vfx-save').addEventListener('click', () => {
    const name = presetName.value.trim()
    if (!selectedGen || !previewSettings || !name) { status.textContent = 'Enter a preset name.'; return }
    if (saveNamed([...presets.filter(item => item.spell !== selectedGen || item.name !== name),
      { spell: selectedGen, name, look: genLook }], 'Preset saved.')) presetList.value = name
  })
  element('#vfx-load').addEventListener('click', () => {
    const preset = presets.find(item => item.spell === selectedGen && item.name === presetList.value)
    if (!preset) return
    presetName.value = preset.name
    applyGenLook(preset.look)
    status.textContent = 'Preset loaded.'
  })
  element('#vfx-delete').addEventListener('click', () => {
    if (!presetList.value) return
    saveNamed(presets.filter(item => item.spell !== selectedGen || item.name !== presetList.value), 'Preset deleted.')
  })

  function updateMode() {
    genControls.hidden = !selectedGen
    stormDetails.hidden = !!selectedGen
    element('#vfx-storm-appearance').hidden = !!selectedGen
    element('#vfx-named-presets').hidden = !selectedGen
    if (selectedGen) showGenPreview()
    else {
      previewRuntime?.canvas.remove()
      stageStatus.hidden = true
      preview ??= createStormPreview(() => { dirty = true })
      view.mountVfxCanvas(stage)
      syncLook()
    }
  }

  select.addEventListener('change', () => {
    importSequence++
    status.textContent = ''
    const value = select.value
    selectedGen = Object.hasOwn(gen2Vol2Spells, value) ? value as GenSpell : undefined
    if (!selectedGen) skill = value as StormSkill
    else genLook = drafts.get(selectedGen) ?? { changes: [], zoom: 1 }
    playing = false
    presetName.value = ''
    syncNamed()
    timeline.max = String(end())
    seek(selectedGen ? 136 : openingFrame[skill])
    revision++
    updateMode()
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
    if (selectedGen) { applyGenLook({ changes: [], zoom: 1 }); return }
    looks = { ...looks, [skill]: newStormLooks()[skill] }
    syncLook()
  })
  element('#vfx-export').addEventListener('click', () => {
    const preset = selectedGen
      ? JSON.stringify({ format: 'floodgate-gen2-vfx', version: 1, spell: selectedGen, look: genLook }, null, 2)
      : encodeStormLooks(looks)
    const url = URL.createObjectURL(new Blob([preset], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = selectedGen ? selectedGen + '-vfx.json' : 'storm-dragon-vfx.json'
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
    try {
      const text = chosen.size <= 16_384 ? await chosen.text() : ''
      if (request !== importSequence || !dialog.open) return
      if (selectedGen && previewSettings) {
        const data = JSON.parse(text)
        const result = data?.format === 'floodgate-gen2-vfx' && data.version === 1 && data.spell === selectedGen
          ? readGen2Look(data.look, gen2Vol2Spells[selectedGen].element, previewSettings) : null
        if (!result) throw Error('Invalid preset')
        applyGenLook(result)
      } else {
        const result = decodeStormLooks(text)
        if (!result) throw Error('Invalid preset')
        looks = result
        syncLook()
      }
      status.textContent = 'Preset imported.'
    } catch {
      if (request === importSequence) status.textContent = 'Choose a valid VFX preset for the selected spell.'
    }
  })

  trigger.addEventListener('click', () => {
    dialog.showModal()
    timeline.max = String(end())
    seek(frame)
    updateMode()
  })
  element('[data-close]').addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => {
    importSequence++
    playing = false
    last = undefined
    previewRuntime?.canvas.remove()
    if (view.canvas.parentElement === stage) view.restoreVfxCanvas()
    trigger.focus()
  })

  return {
    dialog,
    draw(now: number) {
      if (!dialog.open || (selectedGen ? !previewRuntime : !preview)) return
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
      const width = stage.clientWidth, height = stage.clientHeight
      if (selectedGen && previewRuntime) {
        const vertical = Math.max(8.5, 10.5 * height / width)
        const horizontal = vertical * width / height
        Object.assign(gen2Camera, { left: -horizontal, right: horizontal, top: vertical, bottom: -vertical, zoom: genLook.zoom })
        previewRuntime.drawPreview(gen2Vol2Spells[selectedGen].element, frame, revision, gen2Camera, genLook.changes, width, height)
      } else if (preview) {
        const elapsed = Math.min(frame / fps, stormSkills[skill].duration)
        preview.sample(skill, elapsed, looks)
        view.renderVfxPreview(preview.scene, preview.camera, width, height)
      }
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
