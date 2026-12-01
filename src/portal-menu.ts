import type { Game } from './game'
import { dungeonDestinations } from './world'

export function createPortalMenu(game: Game, onTravel: () => void) {
  const dialog = document.getElementById('portal-menu') as HTMLDialogElement
  const list = document.getElementById('portal-destinations')!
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
      list.replaceChildren(...dungeonDestinations.map(destination => {
        const item = document.createElement('li')
        const info = document.createElement('div')
        const name = document.createElement('strong')
        const requirement = document.createElement('span')
        name.textContent = destination.name
        const locked = game.dungeonLock(destination.zone)
        requirement.textContent = locked ?? 'Ready to enter'
        info.append(name, requirement)
        const action = document.createElement('div')
        action.className = 'portal-destination-action'
        const badge = document.createElement('span')
        badge.className = 'portal-level-badge'
        badge.textContent = 'Lv. ' + destination.minLevel
        const travel = document.createElement('button')
        travel.type = 'button'
        travel.className = 'reset'
        travel.textContent = locked ? 'Locked' : 'Teleport'
        travel.disabled = !!locked
        travel.setAttribute('aria-label', 'Teleport to ' + destination.name)
        travel.addEventListener('click', () => {
          if (game.travelThroughPortal(destination.zone)) {
            dialog.close()
            onTravel()
          }
        })
        action.append(badge, travel)
        item.append(info, action)
        return item
      }))
      dialog.showModal()
    },
  }
}
