import { Game } from './game'
import { arena, type Point } from './navigation'
import { ArenaView } from './scene'
import './style.css'

const html = (id: string) => document.getElementById(id)!
const button = (id: string) => html(id) as HTMLButtonElement
const world = html('world')
const hud = {
  kills: html('kills'), notice: html('notice'),
  health: html('health'), healthValue: html('health-value'),
  target: html('target'), targetName: html('target-name'), targetValue: html('target-value'), targetHealth: html('target-health'),
  end: html('end'), endTitle: html('end-title'), endMessage: html('end-message'),
  retry: button('retry'), cleave: button('cleave'), cleaveState: html('cleave-state'),
  burst: button('burst'), burstState: html('burst-state'),
}
let game = new Game()
let aiming = false
let pointer: MouseEvent | null = null
let view: ArenaView

function setText(element: HTMLElement, value: string) {
  if (element.textContent !== value) element.textContent = value
}

function reset() {
  game = new Game()
  aiming = false
  view.resetTracking()
}

function toggleAim() {
  if (game.phase !== 'fighting' || game.cooldowns.burst > 0) return
  aiming = !aiming
  game.notice = aiming ? 'Choose a spot for Rune Burst. Esc cancels.' : 'Rune Burst canceled.'
}

function inArena(point: Point | null): point is Point {
  return !!point && Math.abs(point.x) <= arena.x && Math.abs(point.z) <= arena.z
}

function updateHud() {
  const { player, target, cooldowns, phase } = game
  const ended = phase !== 'fighting'
  const won = phase === 'cleared'
  if (ended) aiming = false
  world.classList.toggle('aiming', aiming)
  setText(hud.kills, game.enemies.filter(enemy => !enemy.hp).length + ' / ' + game.enemies.length)
  setText(hud.notice, game.notice)
  setText(hud.healthValue, player.hp + ' / ' + player.maxHp)
  hud.health.style.width = (player.hp / player.maxHp * 100) + '%'
  hud.health.parentElement!.setAttribute('aria-valuenow', String(player.hp))
  hud.target.hidden = !target
  if (target) {
    setText(hud.targetName, target.name)
    setText(hud.targetValue, target.hp + ' / ' + target.maxHp)
    hud.targetHealth.style.width = (target.hp / target.maxHp * 100) + '%'
  }
  hud.cleave.disabled = ended || cooldowns.cleave > 0
  hud.burst.disabled = ended || cooldowns.burst > 0
  hud.burst.setAttribute('aria-pressed', String(aiming))
  setText(hud.cleaveState, cooldowns.cleave > 0 ? cooldowns.cleave.toFixed(1) + 's' : 'Ready')
  setText(hud.burstState, aiming ? 'Choose a spot' : cooldowns.burst > 0 ? cooldowns.burst.toFixed(1) + 's' : 'Ready')
  const justEnded = ended && hud.end.hidden
  hud.end.hidden = !ended
  if (ended) {
    setText(hud.endTitle, won ? 'Yard cleared' : 'You fell')
    setText(hud.endMessage, won ? 'Every enemy in the yard is down.' : 'Respawn at the entrance and try again.')
    setText(hud.retry, won ? 'Play again' : 'Respawn')
    if (justEnded) hud.retry.focus()
  }
}

function start() {
  view = new ArenaView(world, game)
  const canvas = view.canvas
  canvas.addEventListener('contextmenu', event => event.preventDefault())
  canvas.addEventListener('pointermove', event => { pointer = event })
  canvas.addEventListener('pointerleave', () => { pointer = null })
  canvas.addEventListener('pointerdown', event => {
    if (game.phase !== 'fighting') return
    const { point, enemyIndex } = view.pick(event, game, event.button === 2)
    if (event.button === 2) {
      event.preventDefault()
      aiming = false
      const enemy = game.enemies[enemyIndex]
      if (enemy?.hp) game.select(enemy)
      else if (inArena(point)) game.move(point)
    } else if (event.button === 0 && aiming && inArena(point) && game.castBurst(point)) {
      aiming = false
    }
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
  window.addEventListener('keydown', event => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return
    switch (event.key.toLowerCase()) {
      case 'q': if (game.phase === 'fighting') game.castCleave(); break
      case 'e': toggleAim(); break
      case 'escape':
        if (aiming) toggleAim()
        break
      case 'r': reset(); break
    }
  })
  const tick = 1 / 60
  let last = performance.now()
  let accumulator = 0
  function frame(now: number) {
    accumulator += Math.min(0.1, (now - last) / 1000)
    last = now
    while (accumulator >= tick) {
      game.step(tick)
      accumulator -= tick
    }
    updateHud()
    const point = aiming && pointer ? view.pick(pointer, game, false).point : null
    view.render(game, inArena(point) ? point : null, now / 1000)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

try {
  start()
} catch (error) {
  console.error(error)
  hud.end.hidden = false
  hud.endTitle.textContent = 'Unable to load the yard'
  hud.endMessage.textContent = 'Try a desktop browser with WebGL 2 enabled.'
  hud.retry.hidden = true
}
