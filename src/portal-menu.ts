import type { Game } from './game'

export function createPortalMenu(game: Game) {
  const dialog = document.getElementById('portal-menu') as HTMLDialogElement
  const level = document.getElementById('portal-level')!
  const status = document.getElementById('crucible-portal-status')!
  const enter = document.getElementById('enter-crucible') as HTMLButtonElement
  enter.addEventListener('click', () => {
    if (game.enterCrucible()) dialog.close()
  })
  dialog.querySelector('[data-close]')!.addEventListener('click', () => {
    game.closePortal()
    dialog.close()
  })
  dialog.addEventListener('cancel', () => game.closePortal())

  return {
    update() {
      if (!game.portalOpen) {
        if (dialog.open) dialog.close()
        return
      }
      if (dialog.open) return
      level.textContent = 'Your level ' + game.level
      enter.disabled = !game.crucibleUnlocked
      enter.textContent = enter.disabled ? 'Locked' : 'Enter'
      status.textContent = enter.disabled ? 'Defeat the Stone Guardian in Briarfields.' : 'Defeat Veyr, the Crucible Mage.'
      dialog.showModal()
    },
  }
}
