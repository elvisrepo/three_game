import { cursorStyles, type CursorStyle } from './cursors'
import { Game } from './game'
import { kits, levelFor, type ClassName } from './progression'
import { openSaves, readCastMode, readRate, readSnapshot, xpRates, type SaveSlot, type Snapshot, type VaultMove } from './saves'
import { regions } from './world'

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const describe = (snapshot: Snapshot) =>
  (snapshot.appearance === 'storm-dragon' ? 'Storm Dragon · ' : '') +
  'Lv. ' + levelFor(snapshot.xp) + ' ' + (snapshot.specialization ?? snapshot.className) + ' · ' + regions[snapshot.zone].name

export async function createMenu(game: Game, resetView: () => void) {
  const saves = element<HTMLDialogElement>('saves')
  const settings = element<HTMLDialogElement>('settings')
  const rate = element<HTMLSelectElement>('xp-rate')
  const fps = element<HTMLInputElement>('show-fps')
  const casting = element<HTMLSelectElement>('cast-mode')
  const cursorOptions = element('cursor-options')
  const world = element('world')
  const saveStatus = element('save-status')
  const settingsStatus = element('settings-status')
  const list = element('save-list')
  const characters = element('character-list')
  const newCharacter = element<HTMLFormElement>('new-character-form')
  const createCharacter = element<HTMLButtonElement>('create-character')
  const characterName = element<HTMLInputElement>('character-name')
  const characterClass = element<HTMLSelectElement>('character-class')
  const classDetails = element('character-class-details')
  const appearance = element<HTMLSelectElement>('character-appearance')
  const closeSaves = saves.querySelector<HTMLButtonElement>('button[data-close]')!
  const form = element<HTMLFormElement>('save-form')
  const name = element<HTMLInputElement>('save-name')
  const upload = element<HTMLInputElement>('import-save')
  const overwritePanel = element('overwrite-confirmation')
  const overwriteMessage = element('overwrite-message')
  const replace = element<HTMLButtonElement>('confirm-overwrite')
  let selected: { slot: SaveSlot; trigger: HTMLButtonElement; snapshot: Snapshot } | null = null
  rate.replaceChildren(...xpRates.map(value => new Option(value === 1 ? '×1 · Standard' : '×' + value, String(value))))
  let storage: Awaited<ReturnType<typeof openSaves>> | null = null
  let lastKey = ''
  let retryAt = 0
  let savePending = false
  let needsCharacter = game.usesCampaignSaves
  let cursorStyle: CursorStyle = 'crosshair'

  try {
    storage = await openSaves()
    const { snapshot, xpRate, showFps, castMode, cursorStyle: savedCursorStyle } = await storage.readStartup(game.usesCampaignSaves)
    game.xpRate = xpRate
    fps.checked = showFps
    casting.value = castMode
    cursorStyle = savedCursorStyle
    if (snapshot) {
      game.restore(snapshot)
      needsCharacter = false
      const { character } = await storage.keep(game.snapshot())
      game.restore(character.snapshot)
    }
  } catch {
    storage = null
  }
  rate.value = String(game.xpRate)

  const store = storage
  function applyCursor(style: CursorStyle) {
    const { image, x, y, fallback } = cursorStyles[style]
    world.style.setProperty('--arena-cursor', `url("${image}") ${x} ${y}, ${fallback}`)
  }

  for (const style of Object.keys(cursorStyles) as CursorStyle[]) {
    const { label, image } = cursorStyles[style]
    const choice = document.createElement('label')
    choice.className = 'cursor-choice'
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'cursor-style'
    radio.value = style
    radio.checked = style === cursorStyle
    radio.addEventListener('change', () => {
      applyCursor(style)
      store?.updateSettings({ cursorStyle: style }).catch(() => {
        settingsStatus.textContent = 'Could not keep this setting after reload.'
      })
    })
    const preview = document.createElement('img')
    preview.src = image
    preview.alt = ''
    choice.append(radio, preview, label)
    cursorOptions.append(choice)
  }
  applyCursor(cursorStyle)

  const unavailable = 'Browser storage is unavailable. Named checkpoints cannot be saved here.'
  async function persistProgress() {
    if (!store || !game.usesCampaignSaves || needsCharacter) return
    const snapshot = game.snapshot()
    const { character } = await store.keep(snapshot, [...game.pendingLootClaims])
    if (game.characterId === snapshot.characterId) game.syncBackpack(character.snapshot.inventory, character.claimed)
  }

  function keepProgress() {
    if (!store || !game.usesCampaignSaves || needsCharacter || savePending) return
    const key = [game.characterId, game.zone, game.phase, game.className, game.specialization, game.xp, game.defeats, game.dungeonClears, game.gearRevision].join('|')
    if (key === lastKey || performance.now() < retryAt) return
    lastKey = key
    persistProgress().catch(() => {
      if (lastKey === key) {
        lastKey = ''
        retryAt = performance.now() + 1500
      }
      saveStatus.textContent = 'Your automatic checkpoint could not be saved. Retrying.'
    })
  }

  async function activate(snapshot: Snapshot, label?: string) {
    if (!game.usesCampaignSaves || savePending) return
    savePending = true
    try {
      await persistProgress()
      if (store) {
        const { character } = await store.keep(snapshot, [], undefined, label)
        game.restore(character.snapshot)
      } else game.restore(snapshot)
      needsCharacter = false
      resetView()
      lastKey = ''
      retryAt = 0
      saves.close()
    } catch {
      saveStatus.textContent = 'Could not open this character or checkpoint.'
    } finally {
      savePending = false
    }
  }

  function closeOverwrite(restoreFocus = false) {
    if (restoreFocus) selected?.trigger.focus()
    selected = null
    overwritePanel.hidden = true
  }

  async function refreshSlots() {
    if (!store) return
    const [slots, roster] = await Promise.all([store.list(), store.listCharacters()])
    element('character-list-title').hidden = needsCharacter && roster.length === 0
    characters.replaceChildren(...roster.map(character => {
      const item = document.createElement('li')
      const info = document.createElement('div')
      info.className = 'slot-info'
      const title = document.createElement('strong')
      title.textContent = character.label
      const detail = document.createElement('small')
      const active = character.snapshot.characterId === game.characterId
      detail.textContent = describe(character.snapshot) + (active ? ' · Active' : '')
      const play = document.createElement('button')
      play.type = 'button'
      play.className = 'reset'
      play.textContent = 'Play'
      play.setAttribute('aria-label', 'Play ' + character.label)
      play.disabled = active
      play.addEventListener('click', () => { void activate(character.snapshot) })
      info.append(title, detail)
      item.append(info, play)
      return item
    }))
    list.replaceChildren()
    for (const slot of slots) {
      const item = document.createElement('li')
      const info = document.createElement('div')
      info.className = 'slot-info'
      const title = document.createElement('strong')
      title.textContent = slot.label
      const detail = document.createElement('small')
      detail.textContent = describe(slot.snapshot)
      info.append(title, detail)
      const buttons = document.createElement('div')
      buttons.className = 'slot-actions'
      const load = document.createElement('button')
      load.className = 'reset'
      load.type = 'button'
      load.textContent = 'Load'
      load.setAttribute('aria-label', 'Load ' + slot.label)
      load.addEventListener('click', () => {
        if (savePending) return
        const snapshot = readSnapshot(slot.snapshot)
        if (!snapshot) {
          saveStatus.textContent = 'This checkpoint could not be read.'
          return
        }
        void activate(snapshot, slot.label)
      })
      const overwrite = document.createElement('button')
      overwrite.className = 'reset'
      overwrite.type = 'button'
      overwrite.hidden = needsCharacter
      overwrite.textContent = 'Overwrite'
      overwrite.setAttribute('aria-label', 'Overwrite ' + slot.label)
      overwrite.addEventListener('click', () => {
        if (savePending) return
        const snapshot = game.snapshot()
        selected = { slot, trigger: overwrite, snapshot }
        overwriteMessage.textContent = 'Replace “' + slot.label + '” (' + describe(slot.snapshot)
          + ') with your current checkpoint (' + describe(snapshot) + ')?'
        overwritePanel.hidden = false
        element('cancel-overwrite').focus()
      })
      const download = document.createElement('button')
      download.className = 'reset'
      download.type = 'button'
      download.textContent = 'Export'
      download.setAttribute('aria-label', 'Export ' + slot.label)
      download.addEventListener('click', async () => {
        try {
          await persistProgress()
          const snapshot = await store.exportCheckpoint(slot.snapshot)
          const file = new Blob([JSON.stringify({ label: slot.label, snapshot }, null, 2)], { type: 'application/json' })
          const url = URL.createObjectURL(file)
          const link = document.createElement('a')
          link.href = url
          link.download = 'floodgate-checkpoint.json'
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch {
          saveStatus.textContent = 'Could not export this checkpoint.'
        }
      })
      buttons.append(load, overwrite, download)
      item.append(info, buttons)
      list.append(item)
    }
  }

  element('cancel-overwrite').addEventListener('click', () => closeOverwrite(true))
  replace.addEventListener('click', async () => {
    if (!store || !selected || savePending) return
    const { slot, snapshot } = selected
    savePending = true
    replace.disabled = true
    try {
      const replaced = await store.overwrite(slot, snapshot)
      closeOverwrite()
      saveStatus.textContent = replaced ? 'Overwrote ' + slot.label + '.' : 'This slot changed. Review it before replacing it.'
      await refreshSlots().catch(() => { saveStatus.textContent += ' Reopen Save & Load to refresh the list.' })
    } catch {
      saveStatus.textContent = 'Could not overwrite this checkpoint.'
    } finally {
      savePending = false
      replace.disabled = false
    }
  })
  saves.addEventListener('cancel', event => {
    if (savePending || needsCharacter) event.preventDefault()
    if (!selected) return
    event.preventDefault()
    closeOverwrite(true)
  })
  saves.addEventListener('close', () => {
    closeOverwrite()
    if (needsCharacter && !saves.open) {
      saves.showModal()
      characterClass.focus()
    }
  })

  function showSaves() {
    if (!game.usesCampaignSaves) return
    saves.toggleAttribute('data-first-character', needsCharacter)
    if (needsCharacter) saves.setAttribute('closedby', 'none')
    else saves.removeAttribute('closedby')
    element('saves-title').textContent = needsCharacter ? 'Create a Character' : 'Save & Load'
    closeSaves.hidden = needsCharacter
    element('character-list-title').hidden = needsCharacter
    form.hidden = needsCharacter
    createCharacter.textContent = needsCharacter ? 'Start game' : 'New character'
    createCharacter.disabled = !store && !needsCharacter
    name.value = 'Lv. ' + game.level + ' ' + (game.specialization ?? game.className)
    saveStatus.textContent = store ? '' : unavailable
    form.querySelector('button')!.disabled = !store
    upload.disabled = !store
    refreshSlots().catch(() => { saveStatus.textContent = 'Could not read the saved checkpoints.' })
    saves.showModal()
    if (needsCharacter) characterClass.focus()
  }
  element('open-saves').addEventListener('click', showSaves)
  function updateClassDetails() {
    const kit = kits[characterClass.value as ClassName]
    const dragon = appearance.value === 'storm-dragon'
    classDetails.textContent = kit ? kit.maxHp + ' HP · ' + (dragon ? 'Storm Dragon skill kit' : kit.cleave.name + ' and ' + kit.burst.name) : ''
    classDetails.hidden = !kit
  }
  characterClass.addEventListener('change', updateClassDetails)
  appearance.addEventListener('change', updateClassDetails)
  updateClassDetails()
  newCharacter.addEventListener('submit', event => {
    event.preventDefault()
    const label = characterName.value.trim()
    const className = characterClass.value as ClassName
    if (!label || !Object.hasOwn(kits, className) || (!store && !needsCharacter)) return
    const snapshot = { ...new Game().snapshot(), className,
      appearance: appearance.value === 'storm-dragon' ? 'storm-dragon' as const : undefined }
    void activate(snapshot, label).then(() => {
      if (!saves.open) {
        newCharacter.reset()
        updateClassDetails()
      }
    })
  })
  element('open-settings').addEventListener('click', () => {
    settingsStatus.textContent = store ? '' : 'Settings will apply until this page is closed.'
    settings.showModal()
  })
  closeSaves.addEventListener('click', () => { if (!needsCharacter && !savePending) saves.close() })
  settings.querySelector('button[data-close]')!.addEventListener('click', () => settings.close())
  rate.addEventListener('change', () => {
    game.xpRate = readRate(Number(rate.value))
    settingsStatus.textContent = 'New Campaign XP is earned at ×' + game.xpRate + '.'
    store?.updateSettings({ xpRate: game.xpRate }).catch(() => { settingsStatus.textContent = 'Could not keep this setting after reload.' })
  })
  fps.addEventListener('change', () => {
    store?.updateSettings({ showFps: fps.checked }).catch(() => { settingsStatus.textContent = 'Could not keep this setting after reload.' })
  })
  casting.addEventListener('change', () => {
    store?.updateSettings({ castMode: readCastMode(casting.value) }).catch(() => {
      settingsStatus.textContent = 'Could not keep this setting after reload.'
    })
  })
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (!store || !game.usesCampaignSaves || needsCharacter || savePending) return
    closeOverwrite()
    const label = name.value.trim() || 'Lv. ' + game.level + ' ' + (game.specialization ?? game.className)
    savePending = true
    try {
      await store.save(label, game.snapshot())
      await refreshSlots()
      saveStatus.textContent = 'Saved ' + label + '.'
    } catch {
      saveStatus.textContent = 'Could not save this checkpoint.'
    } finally {
      savePending = false
    }
  })
  upload.addEventListener('change', async () => {
    const file = upload.files?.[0]
    if (!file || !store) return
    try {
      if (file.size > 50000) throw new Error('Invalid checkpoint file.')
      const payload = JSON.parse(await file.text())
      const snapshot = readSnapshot(payload?.snapshot)
      if (!snapshot) throw new Error('Invalid checkpoint format.')
      const label = String(payload?.label ?? '').trim().slice(0, 64) || 'Imported checkpoint'
      await store.save(label, snapshot)
      await refreshSlots()
      saveStatus.textContent = 'Imported ' + label + '.'
    } catch {
      saveStatus.textContent = 'Could not import this checkpoint.'
    } finally {
      upload.value = ''
    }
  })
  if (needsCharacter) showSaves()
  return {
    get paused() { return needsCharacter || savePending || saves.open || settings.open },
    get showFps() { return fps.checked },
    get castMode() { return readCastMode(casting.value) },
    keepProgress,
    async readLabCharacters() {
      if (!store || !game.spellLab) return []
      const roster = await store.listCharacters()
      return roster.map(({ id, label, snapshot }) => ({ id, label, snapshot }))
    },
    async readVault() {
      if (!store || !game.usesCampaignSaves || game.zone !== 'city') throw new Error('The vault is unavailable.')
      await persistProgress()
      return store.readVault()
    },
    async moveVaultItem(move: VaultMove) {
      if (!store || !game.usesCampaignSaves || game.zone !== 'city') throw new Error('The vault is unavailable.')
      const { character, vault, moved } = await store.keep(game.snapshot(), [...game.pendingLootClaims], move)
      game.syncBackpack(character.snapshot.inventory, character.claimed)
      return { vault, moved }
    },
  }
}
