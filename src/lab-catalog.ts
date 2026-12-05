import { abilities, abilityIds, type AbilityId } from './abilities'
import { CharacterPreview } from './character-preview'
import type { Game } from './game'
import { gen2BankFor } from './gen2-spells'
import { itemEffect, statsText } from './inventory'
import { canEquipItem, gearSlots, isItemId, itemDefinition, items } from './items'
import { labEnemyLimits } from './lab-enemy-spells'
import type { ArenaView } from './scene'
import { fieldGuardian, isBossEnemy, regions } from './world'

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const enemies = new Map([fieldGuardian, ...Object.values(regions).flatMap(region => region.enemies)]
  .map(enemy => [enemy.name, enemy] as const))
const enemyNames = [...enemies.keys()].sort((a, b) => a.localeCompare(b))
const spellGroups = new Map<string, AbilityId[]>()
for (const id of abilityIds) {
  const shape = abilities[id].shape
  const bank = shape === 'cinematic' ? 'Cinematic' : shape === 'linear-ext' ? 'Linear Ext'
    : shape === 'drawn-path' ? 'Path Casting' : shape === 'gen2' ? gen2BankFor(id) === 'gen2-vol2' ? 'Gen 2 · Vol. 2' : 'Gen 2'
      : 'Combat'
  const group = spellGroups.get(bank) ?? []
  group.push(id)
  spellGroups.set(bank, group)
}
const gear = Object.keys(items).filter(isItemId).map(id => {
  const item = itemDefinition(id)
  const stats = statsText(item.stats)
  const effect = itemEffect(item)
  return { id, name: item.name, terms: [item.name, item.slot, item.bow ? 'bow' : '', stats, effect].join(' ').toLowerCase() }
}).sort((a, b) => a.name.localeCompare(b.name))

export function createLabCatalog(game: Game, view: ArenaView, restart: () => void) {
  const dialog = element<HTMLDialogElement>('lab-catalog')
  const button = (id: string) => element<HTMLButtonElement>(id)
  const opener = button('open-lab-catalog')
  const enemyTab = button('lab-catalog-enemies')
  const itemTab = button('lab-catalog-items')
  const enemyPanel = element('lab-enemy-panel')
  const hitboxPanel = element('lab-hitbox-panel')
  const itemPanel = element('lab-item-panel')
  const enemySelect = element<HTMLSelectElement>('lab-enemy-select')
  const enemyDetails = element('lab-enemy-details')
  const hitboxToggle = element<HTMLInputElement>('lab-show-hitbox')
  const hitboxWidth = element<HTMLInputElement>('lab-hitbox-width')
  const hitboxHeight = element<HTMLInputElement>('lab-hitbox-height')
  const hitboxWidthValue = element<HTMLOutputElement>('lab-hitbox-width-value')
  const hitboxHeightValue = element<HTMLOutputElement>('lab-hitbox-height-value')
  const resetHitbox = button('lab-reset-hitbox')
  const count = element<HTMLInputElement>('lab-enemy-count')
  const hp = element<HTMLInputElement>('lab-enemy-hp')
  const armor = element<HTMLInputElement>('lab-enemy-armor')
  const damage = element<HTMLInputElement>('lab-enemy-damage')
  const native = element<HTMLInputElement>('lab-enemy-native')
  const spellSearch = element<HTMLInputElement>('lab-enemy-spell-search')
  const spellSelect = element<HTMLSelectElement>('lab-enemy-spell')
  const addSpell = button('lab-add-enemy-spell')
  const spawn = button('lab-spawn-enemy')
  const assignedSpells = element('lab-enemy-spells')
  const spells: AbilityId[] = []
  const itemSelect = element<HTMLSelectElement>('lab-item-select')
  const search = element<HTMLInputElement>('lab-item-search')
  const equip = button('lab-equip-item')
  const status = element('lab-catalog-status')
  const roster = element('lab-enemy-roster')
  const equipped = element('lab-equipped-items')
  const previewHost = element('lab-catalog-preview')
  const preview = new CharacterPreview(previewHost)
  const close = dialog.querySelector<HTMLButtonElement>('button[data-close]')!
  let preparing = false
  let showItems = false

  enemySelect.replaceChildren(...enemyNames.map(name => new Option(name)))
  enemySelect.value = 'Gate Guard'
  function selectEnemy() {
    const enemy = enemies.get(enemySelect.value)
    if (!enemy) return
    hp.value = String(enemy.maxHp)
    count.max = String(isBossEnemy(enemy.kind) ? 1 : labEnemyLimits.count)
    if (count.valueAsNumber > Number(count.max)) count.value = count.max
    renderEnemy()
  }
  hp.value = String(enemies.get(enemySelect.value)!.maxHp)
  count.max = String(labEnemyLimits.count)

  function updateSpawnLabel() {
    spawn.textContent = count.valueAsNumber > 1 ? 'Spawn ' + count.value + ' enemies' : 'Spawn enemy'
  }

  function renderSpellPicker() {
    const selected = spellSelect.value
    const query = spellSearch.value.trim().toLowerCase()
    spellSelect.replaceChildren(...Array.from(spellGroups, ([bank, ids]) => {
      const group = document.createElement('optgroup')
      group.label = bank
      group.append(...ids.filter(id => !spells.includes(id) && (bank + ' ' + abilities[id].name).toLowerCase().includes(query))
        .map(id => new Option(abilities[id].icon + ' ' + abilities[id].name, id)))
      return group
    }).filter(group => group.children.length))
    if (Array.from(spellSelect.options).some(option => option.value === selected)) spellSelect.value = selected
    if (!spellSelect.options.length) spellSelect.add(new Option('No matching spells', ''))
    spellSelect.disabled = !spellSelect.value
    addSpell.disabled = !spellSelect.value || spells.length >= labEnemyLimits.spells
  }

  function renderAssignedSpells() {
    assignedSpells.replaceChildren(...spells.map(id => {
      const row = document.createElement('li')
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'reset'
      remove.textContent = abilities[id].name + ' ×'
      remove.setAttribute('aria-label', 'Remove ' + abilities[id].name)
      remove.addEventListener('click', () => {
        spells.splice(spells.indexOf(id), 1)
        renderAssignedSpells()
        spellSearch.focus()
      })
      row.append(remove)
      return row
    }))
    renderSpellPicker()
  }
  renderSpellPicker()

  function renderEnemy() {
    const enemy = enemies.get(enemySelect.value)
    if (!enemy) return
    enemyDetails.textContent = (isBossEnemy(enemy.kind) ? 'Boss' : 'Enemy') + ' · Base health ' + enemy.maxHp + ' HP'
    const { width = 1, height = 1 } = view.labHitboxScale(enemy.kind) ?? {}
    hitboxWidth.value = String(width)
    hitboxHeight.value = String(height)
    hitboxWidthValue.value = '×' + width.toFixed(2)
    hitboxHeightValue.value = '×' + height.toFixed(2)
    resetHitbox.disabled = width === 1 && height === 1
    const groups = new Map<string, number>()
    for (const { name, maxHp, build } of game.labRoster) {
      const details = build ? [
        maxHp + ' HP', build.armor + ' armor', build.damagePercent + '% damage',
        ...build.spells.map(id => abilities[id].name),
      ] : []
      const label = details.length ? name + ' (' + details.join(' · ') + ')' : name
      groups.set(label, (groups.get(label) ?? 0) + 1)
    }
    roster.textContent = Array.from(groups, ([label, quantity]) => quantity > 1 ? quantity + ' × ' + label : label).join(', ') || 'Empty'
    updateSpawnLabel()
    previewHost.hidden = false
    previewHost.setAttribute('aria-label', enemy.name + (hitboxToggle.checked ? ' with right-click targeting hitbox' : ' model preview'))
    preview.updateEnemy(enemy.kind, hitboxToggle.checked ? () => view.attackHitbox(enemy.kind) : undefined)
  }

  function renderItems() {
    const id = isItemId(itemSelect.value) ? itemSelect.value : undefined
    const item = id ? itemDefinition(id) : undefined
    const compatible = id !== undefined && canEquipItem(game.className, id)
    const alreadyEquipped = item !== undefined && game.equipment[item.slot] === id
    const slot = item?.bow ? 'Bow' : item?.slot
    element('lab-item-details').textContent = item ? [
      slot && slot[0].toUpperCase() + slot.slice(1), statsText(item.stats), itemEffect(item),
      compatible ? undefined : item.bow ? 'Requires Archer' : 'Archers equip bows',
    ].filter(Boolean).join(' · ') : 'No matching items.'
    equip.disabled = !compatible || alreadyEquipped
    equip.textContent = alreadyEquipped ? 'Equipped' : 'Equip'
    equipped.replaceChildren(...gearSlots.map(slot => {
      const row = document.createElement('li')
      const id = game.equipment[slot]
      const text = document.createElement('span')
      text.textContent = slot[0].toUpperCase() + slot.slice(1) + ' · ' + (id ? itemDefinition(id).name : 'Empty')
      row.append(text)
      if (id) {
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.className = 'reset'
        remove.textContent = 'Remove'
        remove.setAttribute('aria-label', 'Remove ' + itemDefinition(id).name)
        remove.addEventListener('click', () => {
          game.unequip(slot)
          status.textContent = 'Removed ' + itemDefinition(id).name + '.'
          renderItems()
          button('lab-restore-gear').focus()
        })
        row.append(remove)
      }
      return row
    }))
    previewHost.hidden = !item
    previewHost.setAttribute('aria-label', item ? item.name + ' model preview' : 'Gear preview')
    if (id) preview.updateItem(id)
  }

  function filterItems() {
    const selected = itemSelect.value
    const words = search.value.toLowerCase().trim().split(/\s+/)
    const matching = gear.filter(item => words.every(word => item.terms.includes(word)))
    itemSelect.replaceChildren(...matching.map(item => new Option(item.name, item.id)))
    if (matching.some(item => item.id === selected)) itemSelect.value = selected
    itemSelect.disabled = matching.length === 0
    if (showItems) renderItems()
  }

  function switchTo(items: boolean) {
    showItems = items
    status.textContent = ''
    enemyTab.setAttribute('aria-pressed', String(!items))
    itemTab.setAttribute('aria-pressed', String(items))
    enemyPanel.hidden = items
    hitboxPanel.hidden = items
    itemPanel.hidden = !items
    if (items) filterItems()
    else renderEnemy()
  }

  opener.hidden = false
  opener.addEventListener('click', () => {
    dialog.showModal()
    switchTo(showItems)
    ;(showItems ? search : enemySelect).focus()
  })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('cancel', event => { if (preparing) event.preventDefault() })
  enemyTab.addEventListener('click', () => switchTo(false))
  itemTab.addEventListener('click', () => switchTo(true))
  enemySelect.addEventListener('change', selectEnemy)
  count.addEventListener('input', updateSpawnLabel)
  spellSearch.addEventListener('input', renderSpellPicker)
  addSpell.addEventListener('click', () => {
    const id = spellSelect.value as AbilityId
    if (!Object.hasOwn(abilities, id) || spells.length >= labEnemyLimits.spells || spells.includes(id)) return
    spells.push(id)
    renderAssignedSpells()
    if (addSpell.disabled) spellSearch.focus()
  })
  hitboxToggle.addEventListener('change', () => {
    view.showEnemyHitboxes(hitboxToggle.checked)
    renderEnemy()
  })
  function resizeHitbox() {
    const enemy = enemies.get(enemySelect.value)
    if (!enemy) return
    view.setLabHitboxScale(enemy.kind, { width: hitboxWidth.valueAsNumber, height: hitboxHeight.valueAsNumber })
    hitboxToggle.checked = true
    view.showEnemyHitboxes(true)
    renderEnemy()
  }
  hitboxWidth.addEventListener('input', resizeHitbox)
  hitboxHeight.addEventListener('input', resizeHitbox)
  resetHitbox.addEventListener('click', () => {
    const enemy = enemies.get(enemySelect.value)
    if (!enemy) return
    view.setLabHitboxScale(enemy.kind)
    renderEnemy()
    hitboxWidth.focus()
  })
  itemSelect.addEventListener('change', renderItems)
  search.addEventListener('input', filterItems)
  button('lab-catalog-left').addEventListener('click', () => preview.rotate(-1))
  button('lab-catalog-right').addEventListener('click', () => preview.rotate(1))
  spawn.addEventListener('click', async () => {
    const enemy = enemies.get(enemySelect.value)
    if (preparing || !enemy || [count, hp, armor, damage].some(field => !field.reportValidity())) return
    const quantity = count.valueAsNumber
    const build = {
      hp: hp.valueAsNumber, armor: armor.valueAsNumber, damagePercent: damage.valueAsNumber,
      nativeAttacks: native.checked, spells: [...spells],
    }
    preparing = true
    enemyPanel.inert = true
    itemTab.disabled = close.disabled = true
    try {
      await view.prepareLabEnemyVfx(build.spells, (ready, total) => {
        status.textContent = 'Preparing enemy spell effects · ' + ready + ' / ' + total
      })
    } catch (error) {
      console.error(error)
      status.textContent = 'Could not prepare enemy spell effects. Try spawning again.'
      return
    } finally {
      preparing = false
      enemyPanel.inert = false
      itemTab.disabled = close.disabled = false
    }
    const problem = game.addLabEnemy(enemy, quantity, build)
    status.textContent = problem ?? 'Spawned ' + quantity + ' × ' + enemy.name + ' and restarted the encounter.'
    if (problem) return
    restart()
    renderEnemy()
    spawn.focus({ preventScroll: true })
  })
  button('lab-clear-enemies').addEventListener('click', () => {
    game.setDefaultLabEnemies(false)
    restart()
    renderEnemy()
    status.textContent = 'Yard cleared.'
  })
  button('lab-restore-enemies').addEventListener('click', () => {
    game.setDefaultLabEnemies(true)
    restart()
    renderEnemy()
    status.textContent = 'Restored the default targets.'
  })
  equip.addEventListener('click', () => {
    const id = itemSelect.value
    if (!isItemId(id) || !canEquipItem(game.className, id)) return
    game.equipLabItem(id)
    renderItems()
    status.textContent = 'Equipped ' + itemDefinition(id).name + ' for testing.'
    itemSelect.focus()
  })
  button('lab-restore-gear').addEventListener('click', () => {
    game.restoreLabGear()
    renderItems()
    status.textContent = 'Restored the character’s starting gear.'
  })
  return dialog
}
