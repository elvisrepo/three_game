import type { Game } from './game'

export function createPortalMenu(game: Game) {
  const dialog = document.getElementById('portal-menu') as HTMLDialogElement
  const level = document.getElementById('portal-level')!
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
      dialog.showModal()
    },
  }
}
