import { Game } from './game'
import { arena, type Point } from './navigation'
import { ArenaView } from './scene'
import { createMenu } from './menu'
import { createInventory } from './inventory'
import { xpProgress } from './progression'
import { inDungeon, type Zone } from './world'
import './style.css'

const html = (id: string) => document.getElementById(id)!
const button = (id: string) => html(id) as HTMLButtonElement
const world = html('world')
const trainer = html('trainer') as HTMLDialogElement
const hud = {
  encounter: html('encounter'), kills: html('kills'), notice: html('notice'),
  title: html('zone-title'), subtitle: html('zone-subtitle'), resetLabel: html('reset-label'),
  character: html('class-label'), level: html('level-label'), xpProgress: html('xp-progress'), xpValue: html('xp-value'),
  health: html('health'), healthValue: html('health-value'),
  target: html('target'), targetName: html('target-name'), targetValue: html('target-value'), targetHealth: html('target-health'),
  end: html('end'), endTitle: html('end-title'), endMessage: html('end-message'),
  retry: button('retry'), cleave: button('cleave'), cleaveState: html('cleave-state'), cleaveName: html('cleave-name'),
  burst: button('burst'), burstState: html('burst-state'), burstName: html('burst-name'),
  trinket: button('trinket-skill'), trinketState: html('trinket-state'),
  landmarks: html('landmarks'), trainerNote: html('trainer-note'), classOptions: html('class-options'),
}
const game = new Game()
let aiming = false
let pointer: MouseEvent | null = null
let view: ArenaView
let zone: Zone | null = null
let landmarkKey = ''
let landmarkButtons: HTMLButtonElement[] = []

function setText(element: HTMLElement, value: string) {
  if (element.textContent !== value) element.textContent = value
}

function reset() {
  game.returnToSpawn()
  aiming = false
  view.resetTracking()
}

function toggleAim() {
  if (aiming) {
    aiming = false
    game.notice = game.kit.burst.name + ' canceled.'
  } else if (game.canCast('burst')) {
    aiming = true
    game.notice = 'Choose a spot for ' + game.kit.burst.name + '. Esc cancels.'
  }
}

function inArena(point: Point | null): point is Point {
  return !!point && Math.abs(point.x) <= arena.x && Math.abs(point.z) <= arena.z
}

function updateLandmarks() {
  const sites = game.landmarks
  const key = sites.map(site => site.id).join('|')
  if (zone !== game.zone || key !== landmarkKey) {
    zone = game.zone
    landmarkKey = key
    landmarkButtons = sites.map(site => {
      const node = document.createElement('button')
      node.type = 'button'
      node.className = 'landmark'
      node.dataset.id = site.id
      node.textContent = site.label
      node.addEventListener('click', () => {
        aiming = false
        game.approach(site.id)
      })
      return node
    })
    hud.landmarks.replaceChildren(...landmarkButtons)
  }
  sites.forEach((site, index) => {
    const node = landmarkButtons[index]
    const { left, top } = view.project(site.position, site.id === 'trainer' ? 1.6 : site.id === 'loot' ? 0.86 : 0.55)
    node.style.left = Math.max(9, Math.min(91, left)) + '%'
    node.style.top = Math.max(7, Math.min(86, top)) + '%'
    node.setAttribute('aria-current', String(game.pendingLandmark === site.id))
    const locked = game.landmarkLock(site.id)
    node.setAttribute('aria-disabled', String(!!locked))
    node.title = locked ?? ''
    setText(node, site.id === 'trainer' && game.canPromote ? 'Class Trainer · Promotion Ready'
      : locked ? site.label + ' · Locked' : site.label)
  })
}

function updateHud() {
  const { player, cooldowns, phase } = game
  const target = game.target ?? game.enemies.find(enemy => enemy.kind === 'guardian' && enemy.active && enemy.hp > 0)
  const defeated = phase === 'defeated'
  if (phase !== 'fighting' || game.zone === 'city') aiming = false
  world.classList.toggle('aiming', aiming)
  hud.encounter.hidden = game.zone === 'city'
  setText(hud.title, game.region.name)
  setText(hud.subtitle, game.region.subtitle)
  setText(hud.resetLabel, game.zone === 'guardian' && phase === 'cleared' ? 'Return to entrance'
    : inDungeon(game.zone) ? 'Restart room' : game.zone === 'yard' ? 'Restart encounter' : 'Return to spawn')
  setText(hud.kills, game.defeats + ' / ' + game.region.enemies.length)
  setText(hud.notice, game.notice)
  setText(hud.character, game.className)
  setText(hud.level, 'Lv. ' + game.level)
  const xp = xpProgress(game.xp)
  const xpLabel = xp.needed ? xp.current + ' / ' + xp.needed + ' XP' : 'Level cap'
  setText(hud.xpValue, game.xpRate === 1 ? xpLabel : xpLabel + ' · ×' + game.xpRate)
  hud.xpProgress.style.width = (xp.needed ? xp.current / xp.needed * 100 : 100) + '%'
  hud.xpProgress.parentElement!.setAttribute('aria-valuemax', String(xp.needed || 100))
  hud.xpProgress.parentElement!.setAttribute('aria-valuenow', String(xp.needed ? xp.current : 100))
  setText(hud.healthValue, player.hp + ' / ' + player.maxHp)
  hud.health.style.width = (player.hp / player.maxHp * 100) + '%'
  hud.health.parentElement!.setAttribute('aria-valuemax', String(player.maxHp))
  hud.health.parentElement!.setAttribute('aria-valuenow', String(player.hp))
  hud.target.hidden = !target
  if (target) {
    setText(hud.targetName, target.name)
    setText(hud.targetValue, target.hp + ' / ' + target.maxHp)
    hud.targetHealth.style.width = (target.hp / target.maxHp * 100) + '%'
  }
  hud.cleave.disabled = !game.canCast('cleave')
  hud.burst.disabled = !game.canCast('burst')
  hud.cleave.title = game.kit.cleave.description
  hud.burst.title = game.kit.burst.description
  hud.burst.setAttribute('aria-pressed', String(aiming))
  setText(hud.cleaveName, game.kit.cleave.name)
  setText(hud.burstName, game.kit.burst.name)
  setText(hud.cleaveState, cooldowns.cleave > 0 ? cooldowns.cleave.toFixed(1) + 's' : 'Ready')
  setText(hud.burstState, aiming ? 'Choose a spot' : cooldowns.burst > 0 ? cooldowns.burst.toFixed(1) + 's' : 'Ready')
  hud.trinket.hidden = !game.trinketSkill
  hud.trinket.disabled = !game.canUseTrinket
  setText(hud.trinketState, game.wardHealth ? game.wardHealth + ' shield'
    : game.trinketCooldown > 0 ? game.trinketCooldown.toFixed(1) + 's' : 'Ready')
  const justEnded = defeated && hud.end.hidden
  hud.end.hidden = !defeated
  if (defeated) {
    setText(hud.endTitle, 'You fell')
    setText(hud.endMessage, inDungeon(game.zone) ? 'Retry this room from its entrance with full health.'
      : 'Respawn in Floodgate City. Your earned XP is kept.')
    setText(hud.retry, inDungeon(game.zone) ? 'Retry room' : 'Respawn in City')
    if (justEnded) hud.retry.focus()
  }
  if (game.trainerOpen) {
    const note = game.canPromote ? 'Choose your class. You’ll learn both abilities immediately.'
      : game.className === 'Novice' ? 'Reach level 10 in the Briarfields, then return for promotion.'
        : 'The Training Yard is open for practicing your ' + game.className + ' skills.'
    setText(hud.trainerNote, note)
    hud.classOptions.hidden = !game.canPromote
    if (!trainer.open) trainer.showModal()
  } else if (trainer.open) trainer.close()
}

async function start() {
  const menu = await createMenu(game, () => {
    aiming = false
    view?.resetTracking()
  })
  const inventory = createInventory(game, menu.keepProgress)
  view = new ArenaView(world, game)
  const canvas = view.canvas
  canvas.addEventListener('contextmenu', event => event.preventDefault())
  canvas.addEventListener('pointermove', event => { pointer = event })
  canvas.addEventListener('pointerleave', () => { pointer = null })
  canvas.addEventListener('pointerdown', event => {
    if (game.phase === 'defeated') return
    const { point, enemyIndex } = view.pick(event, game, event.button === 2)
    if (event.button === 2) {
      event.preventDefault()
      aiming = false
      const enemy = game.enemies[enemyIndex]
      if (enemy?.hp) game.select(enemy)
      else if (inArena(point)) game.move(point)
    } else if (event.button === 0 && aiming && inArena(point) && game.castBurst(point)) aiming = false
  })
  canvas.addEventListener('wheel', event => {
    event.preventDefault()
    view.zoom(event.deltaY)
  }, { passive: false })
  button('zoom-out').addEventListener('click', () => view.zoom(150))
  button('zoom-in').addEventListener('click', () => view.zoom(-150))
  button('reset').addEventListener('click', reset)
  hud.retry.addEventListener('click', reset)
  hud.cleave.addEventListener('click', () => game.castCleave())
  hud.burst.addEventListener('click', toggleAim)
  hud.trinket.addEventListener('click', () => game.useTrinket())
  button('close-trainer').addEventListener('click', () => game.closeTrainer())
  button('choose-warrior').addEventListener('click', () => game.promote('Warrior'))
  button('choose-mage').addEventListener('click', () => game.promote('Mage'))
  trainer.addEventListener('close', () => game.closeTrainer())
  window.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || trainer.open || menu.paused || inventory.paused) return
    switch (event.key.toLowerCase()) {
      case 'q': game.castCleave(); break
      case 'e': toggleAim(); break
      case 'f': game.useTrinket(); break
      case 'i': aiming = false; inventory.open(); break
      case 'escape': if (aiming) toggleAim(); break
      case 'r': reset(); break
    }
  })
  const tick = 1 / 60
  let last = performance.now()
  let accumulator = 0
  function frame(now: number) {
    accumulator = menu.paused || inventory.paused ? 0 : accumulator + Math.min(0.1, (now - last) / 1000)
    last = now
    while (accumulator >= tick) {
      game.step(tick)
      accumulator -= tick
    }
    updateHud()
    menu.keepProgress()
    inventory.updateBadge()
    const point = aiming && pointer ? view.pick(pointer, game, false).point : null
    view.render(game, inArena(point) ? point : null, now / 1000)
    updateLandmarks()
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

start().catch(error => {
  console.error(error)
  hud.end.hidden = false
  hud.endTitle.textContent = 'Unable to load Floodgate'
  hud.endMessage.textContent = 'Try a desktop browser with WebGL 2 enabled.'
  hud.retry.hidden = true
})
