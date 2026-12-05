import type { Game } from './game'
import { baseStats, canEquipItem, dungeonNames, gearSlots, isItemId, itemDefinition, passiveText, possibleDungeonDrops, statNames, ward, type Stats } from './items'
import { CharacterPreview } from './character-preview'

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const titleCase = (name: string) => name[0].toUpperCase() + name.slice(1)
const dropChance = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })

export function itemEffect(item: ReturnType<typeof itemDefinition>) {
  if (item.skill) return ward.name + ' · Absorbs up to ' + ward.capacity + ' damage for ' + ward.duration + ' s'
  return item.passive ? passiveText[item.passive] : undefined
}

export function statsText(stats: Partial<Stats>) {
  return statNames.filter(stat => stats[stat])
    .map(stat => (stats[stat]! > 0 ? '+' + stats[stat] : '−' + Math.abs(stats[stat]!)) + ' ' + stat).join(' · ')
}

function row(title: string, lines: (string | undefined)[]) {
  const li = document.createElement('li')
  const info = document.createElement('div')
  info.className = 'gear-info'
  const name = document.createElement('strong')
  name.textContent = title
  info.append(name)
  for (const line of lines) {
    if (!line) continue
    const detail = document.createElement('small')
    detail.textContent = line
    if (line.startsWith('vs ')) detail.className = 'gear-compare'
    info.append(detail)
  }
  li.append(info)
  return li
}

export function createInventory(game: Game, onChange: () => void) {
  const dialog = element<HTMLDialogElement>('inventory')
  const opener = element<HTMLButtonElement>('open-inventory')
  const status = element('inventory-status')
  const statsList = element('gear-stats')
  const equipment = element('equipped-gear')
  const backpack = element('backpack')
  const pending = element('pending-loot')
  const rewardSection = element('reward-section')
  const guardianDrops = element('guardian-drops')
  const guardianDropsNote = element('guardian-drops-note')
  const previewHost = element('gear-preview')
  const preview = new CharacterPreview(previewHost)
  let badgeCount = -1
  function action(label: string, itemName: string, click: () => void) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'reset'
    button.textContent = label
    button.setAttribute('aria-label', label + ' ' + itemName)
    button.addEventListener('click', () => {
      click()
      onChange()
      render()
      status.focus()
    })
    return button
  }

  function render() {
    const worn = Object.values(game.equipment).map(id => itemDefinition(id).name)
    const wearer = game.appearance === 'storm-dragon' ? 'Storm Dragon' : game.specialization ?? game.className
    previewHost.setAttribute('aria-label', wearer
      + (worn.length ? ' with ' + worn.join(', ') + ' equipped' : ' with empty equipment slots'))
    preview.update(game.className, game.equipment, game.appearance)
    const bonuses = game.gearBonuses
    statsList.replaceChildren(...statNames.map(stat => {
      const item = document.createElement('div')
      const label = document.createElement('dt')
      const value = document.createElement('dd')
      label.textContent = stat
      value.textContent = String(baseStats[game.className][stat] + bonuses[stat])
      if (bonuses[stat]) {
        const bonus = document.createElement('small')
        bonus.textContent = '(+' + bonuses[stat] + ')'
        value.append(bonus)
      }
      item.append(label, value)
      return item
    }))

    equipment.replaceChildren(...gearSlots.map(slot => {
      const id = game.equipment[slot]
      if (!id) return row(titleCase(slot), ['Empty'])
      const item = itemDefinition(id)
      const node = row(item.name, [titleCase(slot), statsText(item.stats), item.skill ? 'Active · ' + item.skill : undefined,
        item.passive ? passiveText[item.passive] : undefined])
      node.append(action('Unequip', item.name, () => {
        game.unequip(slot)
        status.textContent = 'Unequipped ' + item.name + '.'
      }))
      return node
    }))

    const items = Object.entries(game.inventory).flatMap(([id, count]) => {
      if (!isItemId(id) || !count) return []
      const item = itemDefinition(id)
      const equipped = game.equipment[item.slot]
      const canEquip = canEquipItem(game.className, id)
      const current = equipped && itemDefinition(equipped)
      const comparison = Object.fromEntries(statNames.map(stat => {
        return [stat, (item.stats[stat] ?? 0) - ((current && current.stats[stat]) || 0)]
      }))
      const delta = statsText(comparison)
      const summary = current && equipped !== id && canEquip ? 'vs ' + current.name + ' · ' + (delta || 'Same stats') : undefined
      const node = row(item.name + (count > 1 ? ' ×' + count : ''), [
        titleCase(item.slot) + (equipped === id ? ' · Equipped' : ''),
        statsText(item.stats),
        itemEffect(item),
        canEquip ? undefined : item.bow ? 'Archer weapon' : 'Archers equip bows',
        summary,
      ])
      if (equipped !== id && canEquip) node.append(action('Equip', item.name, () => {
        game.equip(id)
        status.textContent = 'Equipped ' + item.name + '.'
      }))
      return [node]
    })
    backpack.replaceChildren(...(items.length ? items : [row('No gear yet', ['Defeat the Stone Guardian to earn a drop.'])]))
    rewardSection.hidden = game.unclaimedLoot.length === 0
    pending.replaceChildren(...game.unclaimedLoot.map(reward => {
      const item = itemDefinition(reward.item)
      const node = row(item.name, [dungeonNames[reward.dungeon], statsText(item.stats)])
      node.append(action('Collect', item.name, () => {
        if (game.claimLoot(reward.clear)) status.textContent = 'Collected ' + item.name + '.'
      }))
      return node
    }))
  }

  function renderCodex() {
    guardianDropsNote.textContent = game.className + ' · One item per clear in Briarfields'
    guardianDrops.replaceChildren(...possibleDungeonDrops('floodgate', game.className).map(({ item, chance }) => {
      const definition = itemDefinition(item)
      const node = row(definition.name, [definition.bow ? 'Bow' : titleCase(definition.slot),
        statsText(definition.stats), itemEffect(definition)])
      const odds = document.createElement('span')
      odds.className = 'loot-chance'
      odds.textContent = dropChance.format(chance)
      node.append(odds)
      return node
    }))
  }

  status.tabIndex = -1
  function open() {
    if (dialog.open) return
    status.textContent = ''
    dialog.showModal()
    render()
    renderCodex()
  }
  opener.addEventListener('click', open)
  element('close-inventory').addEventListener('click', () => dialog.close())
  element('preview-left').addEventListener('click', () => preview.rotate(-1))
  element('preview-right').addEventListener('click', () => preview.rotate(1))

  return {
    open,
    get paused() { return dialog.open },
    updateBadge() {
      const count = game.unclaimedLoot.length
      if (count === badgeCount) return
      badgeCount = count
      opener.toggleAttribute('data-pending', count > 0)
      opener.setAttribute('aria-label', count ? 'Inventory · ' + count + ' unclaimed reward' + (count === 1 ? '' : 's') : 'Inventory')
    },
  }
}
