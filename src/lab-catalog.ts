import { CharacterPreview } from './character-preview'
import type { Game } from './game'
import { itemEffect, statsText } from './inventory'
import { canEquipItem, gearSlots, isItemId, itemDefinition, items } from './items'
import type { ArenaView } from './scene'
import { fieldGuardian, isBossEnemy, regions } from './world'

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const enemies = new Map([fieldGuardian, ...Object.values(regions).flatMap(region => region.enemies)]
  .map(enemy => [enemy.name, enemy] as const))
const enemyNames = [...enemies.keys()].sort((a, b) => a.localeCompare(b))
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
  const itemPanel = element('lab-item-panel')
  const enemySelect = element<HTMLSelectElement>('lab-enemy-select')
  const enemyDetails = element('lab-enemy-details')
  const hitboxToggle = element<HTMLInputElement>('lab-show-hitbox')
  const itemSelect = element<HTMLSelectElement>('lab-item-select')
  const search = element<HTMLInputElement>('lab-item-search')
  const equip = button('lab-equip-item')
  const status = element('lab-catalog-status')
  const roster = element('lab-enemy-roster')
  const equipped = element('lab-equipped-items')
  const previewHost = element('lab-catalog-preview')
  const preview = new CharacterPreview(previewHost)
  let showItems = false

  enemySelect.replaceChildren(...enemyNames.map(name => new Option(name)))
  enemySelect.value = 'Gate Guard'

  function renderEnemy() {
    const enemy = enemies.get(enemySelect.value)
    if (!enemy) return
    enemyDetails.textContent = (isBossEnemy(enemy.kind) ? 'Boss' : 'Enemy') + ' · ' + enemy.maxHp + ' HP'
    roster.textContent = game.labLineup.join(', ') || 'Empty'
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
  dialog.querySelector('button[data-close]')!.addEventListener('click', () => dialog.close())
  enemyTab.addEventListener('click', () => switchTo(false))
  itemTab.addEventListener('click', () => switchTo(true))
  enemySelect.addEventListener('change', renderEnemy)
  hitboxToggle.addEventListener('change', () => {
    view.showEnemyHitboxes(hitboxToggle.checked)
    renderEnemy()
  })
  itemSelect.addEventListener('change', renderItems)
  search.addEventListener('input', filterItems)
  button('lab-catalog-left').addEventListener('click', () => preview.rotate(-1))
  button('lab-catalog-right').addEventListener('click', () => preview.rotate(1))
  button('lab-spawn-enemy').addEventListener('click', () => {
    const enemy = enemies.get(enemySelect.value)
    if (!enemy) return
    const problem = game.addLabEnemy(enemy)
    status.textContent = problem ?? 'Added ' + enemy.name + ' and restarted the encounter.'
    if (problem) return
    restart()
    renderEnemy()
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
