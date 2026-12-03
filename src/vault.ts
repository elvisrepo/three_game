import type { Game } from './game'
import { isItemId, itemDefinition, type Inventory, type ItemId } from './items'
import type { createMenu } from './menu'
import type { VaultMove } from './saves'

export function createVault(game: Game, storage: Pick<Awaited<ReturnType<typeof createMenu>>, 'readVault' | 'moveVaultItem'>) {
  const dialog = document.querySelector<HTMLDialogElement>('#vault')!
  const opener = document.querySelector<HTMLButtonElement>('#open-vault')!
  const close = document.querySelector<HTMLButtonElement>('#close-vault')!
  const backpack = document.getElementById('vault-backpack')!
  const stored = document.getElementById('vault-stored')!
  const status = document.getElementById('vault-status')!
  let vault: Inventory = {}
  let busy = false

  function setBusy(value: boolean) {
    busy = value
    close.disabled = value
    dialog.querySelectorAll<HTMLButtonElement>('[data-vault-move]').forEach(button => {
      button.disabled = value || button.hasAttribute('data-equipped')
    })
  }

  function itemRow(id: ItemId, count: number, direction: VaultMove['direction']) {
    const item = itemDefinition(id)
    const row = document.createElement('li')
    const info = document.createElement('div')
    info.className = 'gear-info'
    const name = document.createElement('strong')
    name.textContent = item.name + (count > 1 ? ' ×' + count : '')
    const detail = document.createElement('small')
    const equipped = direction === 'deposit' && game.equipment[item.slot] === id
    detail.textContent = equipped && count === 1 ? 'Equipped · Unequip to deposit'
      : [item.bow ? 'Archer weapon' : item.slot, ...Object.entries(item.stats).map(([stat, value]) => '+' + value + ' ' + stat)].join(' · ')
    const action = document.createElement('button')
    action.type = 'button'
    action.className = 'reset'
    action.textContent = direction === 'deposit' ? 'Deposit' : 'Withdraw'
    action.setAttribute('aria-label', action.textContent + ' ' + item.name)
    action.dataset.vaultMove = direction
    action.toggleAttribute('data-equipped', equipped && count === 1)
    action.addEventListener('click', () => { void move({ item: id, direction }) })
    info.append(name, detail)
    row.append(info, action)
    return row
  }

  function renderList(list: HTMLElement, inventory: Inventory, direction: VaultMove['direction'], empty: string) {
    const rows = Object.entries(inventory).flatMap(([id, count]) => isItemId(id) && count ? [itemRow(id, count, direction)] : [])
    const placeholder = document.createElement('li')
    placeholder.textContent = empty
    list.replaceChildren(...(rows.length ? rows : [placeholder]))
  }

  function render() {
    renderList(backpack, game.inventory, 'deposit', 'Your backpack is empty.')
    renderList(stored, vault, 'withdraw', 'The vault is empty.')
  }

  async function move(transfer: VaultMove) {
    if (busy) return
    status.textContent = ''
    setBusy(true)
    try {
      const result = await storage.moveVaultItem(transfer)
      vault = result.vault
      render()
      const item = itemDefinition(transfer.item).name
      status.textContent = result.moved
        ? item + (transfer.direction === 'deposit' ? ' deposited.' : ' withdrawn.')
        : 'That item is no longer available to move.'
    } catch {
      status.textContent = 'The transfer could not be saved. Try again.'
    } finally {
      setBusy(false)
      status.focus()
    }
  }

  opener.addEventListener('click', async () => {
    if (game.spellLab || game.zone !== 'city' || dialog.open) return
    status.textContent = 'Loading vault…'
    backpack.replaceChildren()
    stored.replaceChildren()
    dialog.showModal()
    status.focus()
    setBusy(true)
    try {
      vault = await storage.readVault()
      render()
      status.textContent = ''
    } catch {
      status.textContent = 'The vault could not be opened. Close it and try again.'
    } finally {
      setBusy(false)
    }
  })
  close.addEventListener('click', () => dialog.close())
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault() })
  return {
    get paused() { return dialog.open },
    update() { opener.hidden = game.spellLab || game.zone !== 'city' },
  }
}
