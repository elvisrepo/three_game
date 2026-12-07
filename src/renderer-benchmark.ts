import type { Game } from './game'
import { abilities, type AbilityId } from './abilities'
import { ArenaView } from './scene'
import { regions } from './world'
import { drawnSpellIds, type DrawnSpellId } from './path-casting'
import { isSharedLinearExt, type SharedLinearExtId } from './linear-ext-spells'
import type { CombatOverlap, SharedCombatId } from './gen2-vfx/runtime.js'

type Scenario = {
  name: string
  spells: readonly AbilityId[]
  prepare?: SharedCombatId | SharedLinearExtId
  drawn?: DrawnSpellId
  legacy?: true
  hostile?: 'prismCathedral'
  meteorLead?: number
  warmOverlap?: CombatOverlap
}
const lances = ['frostLance', 'stormLance'] as const
const scenarios: Scenario[] = [
  { name: 'Frost Lance · legacy', spells: ['frostLance'], prepare: 'frostLance', legacy: true },
  { name: 'Frost Lance · shared', spells: ['frostLance'], prepare: 'frostLance' },
  { name: 'Frost Lance + Storm Lance', spells: lances, prepare: 'stormLance' },
  { name: 'Frost Lance + hostile Prism Cathedral', spells: ['frostLance'], hostile: 'prismCathedral' },
  { name: 'Cinder Fall · shared', spells: ['cinderFall'], prepare: 'cinderFall' },
  { name: 'Cinder Fall + both lances', spells: lances, meteorLead: abilities.cinderFall.flight - 0.1, warmOverlap: 'stormLance' },
  { name: 'Nova Beam · shared', spells: ['novaBeam'], prepare: 'novaBeam' },
  { name: 'Nova Beam + Cinder Fall crater', spells: ['novaBeam'], meteorLead: abilities.cinderFall.flight + 0.15, warmOverlap: 'novaBeam' },
  { name: 'Voltaic Snare · shared', spells: ['voltaicSnare'], prepare: 'voltaicSnare' },
  { name: 'Voltaic Snare + Cinder Fall crater', spells: ['voltaicSnare'], meteorLead: abilities.cinderFall.flight + 0.15, warmOverlap: 'voltaicSnare' },
  { name: 'Glacial Crown · shared', spells: ['glacialCrown'], prepare: 'glacialCrown' },
  { name: 'Glacial Crown + Voltaic Snare', spells: ['glacialCrown', 'voltaicSnare'], warmOverlap: 'glacialCrown' },
  ...drawnSpellIds.map(drawn => ({ name: abilities[drawn].name + ' · shared', spells: [drawn], drawn })),
  { name: 'Fire Portal · shared', spells: ['firePortal'], prepare: 'firePortal' },
  { name: 'Verdant Gate · shared', spells: ['verdantGate'], prepare: 'verdantGate' },
  { name: 'Verdant Gate + Fire Portal', spells: ['verdantGate', 'firePortal'] },
]
const repetitions = 3
const tick = 1 / 60
const sampleSeconds = 0.5
const target = { x: 0, z: -1.5 }
const stroke = [{ x: -0.8, z: 1.15 }, { x: 0.7, z: -0.2 }, target]

function nextFrame(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<number>((resolve, reject) => {
    const frame = requestAnimationFrame(now => {
      signal.removeEventListener('abort', cancel)
      resolve(now)
    })
    function cancel() {
      cancelAnimationFrame(frame)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

function percentile(values: readonly number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * fraction) - 1]
}

function setupEncounter(game: Game, hostile: boolean) {
  game.setDefaultLabEnemies(false)
  const error = game.addLabEnemy(regions.yard.enemies[0], 1, {
    hp: 500, armor: 0, damagePercent: 0, nativeAttacks: false,
    spells: hostile ? ['prismCathedral'] : [],
  })
  if (error) throw new Error(error)
  game.returnToSpawn()
  game.player.position = { x: 0, z: 2 }
  game.enemies[0].position = { ...target }
  if (!hostile) game.enemies[0].rooted = 10
}

async function sampleCast(game: Game, view: ArenaView, scenario: Scenario, signal: AbortSignal) {
  const hostile = !!scenario.hostile
  setupEncounter(game, hostile)
  view.resetTracking()
  let now = await nextFrame(signal)
  view.render(game, null, now / 1000)
  if (hostile) {
    let elapsed = 0
    while (!game.labGen2Casts.length && elapsed < 2) {
      game.step(tick)
      elapsed += tick
    }
    if (!game.labGen2Casts.some(cast => cast.id === 'prismCathedral')) {
      throw new Error('The enemy could not cast Prism Cathedral.')
    }
    now = await nextFrame(signal)
    view.render(game, null, now / 1000, elapsed)
  }

  if (scenario.meteorLead) {
    if (!game.useAbility('cinderFall', target)) throw new Error('The benchmark could not cast Cinder Fall.')
    const lead = Math.round(scenario.meteorLead / tick)
    for (let step = 0; step < lead; step++) {
      now = await nextFrame(signal)
      game.step(tick)
      view.render(game, null, now / 1000, tick)
    }
  }
  const start = performance.now()
  const castFailed = scenario.drawn ? !game.useDrawnSpell(scenario.drawn, stroke)
    : scenario.spells.some(id => !game.useAbility(id, id === 'firePortal' && scenario.spells.includes('verdantGate')
      ? { x: 4, z: -2 } : target))
  if (castFailed) {
    throw new Error('The benchmark could not cast a player spell.')
  }
  now = await nextFrame(signal)
  game.step(tick)
  view.render(game, null, now / 1000, tick)
  const firstFrame = performance.now() - start
  const frames = []
  const drawnCast = game.abilityBook.casts.find(cast => cast.id === scenario.drawn)
  let duration = drawnCast ? drawnCast.lifetime : scenario.spells.includes('novaBeam') ? abilities.novaBeam.duration
    : scenario.spells.includes('verdantGate') ? 3.25 : scenario.prepare === 'firePortal' ? 1.5
      : scenario.spells.some(id => id === 'voltaicSnare' || id === 'glacialCrown') ? 1.2
      : sampleSeconds + (scenario.spells.includes('cinderFall') ? abilities.cinderFall.flight : 0)
  let elapsed = tick
  let impactSeen = false
  let accumulator = 0
  while (elapsed < duration) {
    const previous = now
    now = await nextFrame(signal)
    frames.push(now - previous)
    accumulator += Math.min(0.1, (now - previous) / 1000)
    let delta = 0
    while (accumulator >= tick && elapsed < duration) {
      game.step(tick)
      accumulator -= tick
      delta += tick
      elapsed += tick
    }
    view.render(game, null, now / 1000, delta)
    if (drawnCast?.touched.has(game.enemies[0].id) && !impactSeen) {
      impactSeen = true
      duration = elapsed + sampleSeconds
    }
  }
  if (scenario.drawn && !impactSeen) {
    throw new Error('The benchmark did not reach the target with ' + abilities[scenario.drawn].name + '.')
  }
  return { firstFrame, frames }
}

export function createRendererBenchmark(game: Game, world: HTMLElement) {
  const element = (id: string) => document.getElementById(id)!
  const status = element('benchmark-status')
  const rows = element('benchmark-rows')
  const castDetails = element('benchmark-casts') as HTMLDetailsElement
  const castRows = element('benchmark-cast-rows') as HTMLTableSectionElement
  const run = element('reset') as HTMLButtonElement
  element('game-shell').classList.add('benchmark-layout')
  element('renderer-benchmark').hidden = false
  element('zone-title').textContent = 'Renderer Benchmark'
  element('zone-subtitle').textContent = 'Keep this tab visible and the window size fixed during the run.'
  element('reset-label').textContent = 'Run benchmark'
  element('reset-shortcut').hidden = true
  const back = element('spell-lab-link')
  back.textContent = 'Spell Lab'
  back.hidden = false
  for (const id of ['open-inventory', 'open-saves', 'open-settings']) element(id).hidden = true

  let view: ArenaView | undefined
  const measurements = scenarios.map(scenario => {
    const row = document.createElement('tr')
    const name = document.createElement('th')
    name.scope = 'row'
    name.textContent = scenario.name
    row.append(name)
    const cells = Array.from({ length: 7 }, () => {
      const cell = document.createElement('td')
      cell.textContent = '—'
      row.append(cell)
      return cell
    })
    rows.append(row)
    return { scenario, cells }
  })
  const milliseconds = (value: number) => value.toFixed(1)

  run.addEventListener('click', async () => {
    if (view) {
      location.reload()
      return
    }
    run.disabled = true
    const controller = new AbortController()
    const { signal } = controller
    const width = world.clientWidth
    const height = world.clientHeight
    const pixelRatio = devicePixelRatio
    const checkDisplay = () => {
      if (document.hidden || world.clientWidth !== width || world.clientHeight !== height || devicePixelRatio !== pixelRatio) {
        controller.abort(new Error('Keep the tab visible and the window size fixed, then start a fresh run.'))
      }
    }
    document.addEventListener('visibilitychange', checkDisplay)
    window.addEventListener('resize', checkDisplay)
    const castTimings: { scenario: string; cast: number; firstFrame: number; slowest: number; samples: number }[] = []
    try {
      setupEncounter(game, false)
      // Preserve the benchmark camera so old runs remain comparable.
      view = new ArenaView(world, game, false)
      view.render(game, null, performance.now() / 1000)
      for (const { scenario, cells } of measurements) {
        checkDisplay()
        signal.throwIfAborted()
        setupEncounter(game, !!scenario.hostile)
        view.resetTracking()
        view.render(game, null, performance.now() / 1000)
        status.textContent = 'Preparing ' + scenario.name + '…'
        await nextFrame(signal)
        const start = performance.now()
        if (scenario.drawn) {
          await view.loadPathCasting(() => {}, [scenario.drawn])
        } else if (scenario.prepare && isSharedLinearExt(scenario.prepare)) {
          await view.loadLinearExt(() => {}, [scenario.prepare])
        } else if (scenario.prepare) {
          await view.loadCombat(() => {}, [scenario.prepare], scenario.legacy ? 'legacy' : 'shared', false)
        } else if (scenario.hostile) {
          await view.prepareLabEnemyVfx([scenario.hostile], () => {})
        } else if (scenario.warmOverlap) {
          await view.prepareCombatOverlap(scenario.warmOverlap)
        }
        const preparation = scenario.drawn || scenario.prepare || scenario.hostile || scenario.warmOverlap ? milliseconds(performance.now() - start) : '—'
        const graphics = view.benchmarkGraphics()
        const measured = scenario.meteorLead ? [...scenario.spells, 'cinderFall' as const] : scenario.spells
        const arena = view
        const backendFor = (id: AbilityId) => isSharedLinearExt(id) ? arena.sharedLinearExtBackend(id)
          : scenario.drawn ? arena.sharedPathBackend() : arena.sharedCombatBackend(id)
        const backend = scenario.legacy ? 'WebGL 2' : backendFor(measured[0])
        if (!scenario.legacy) {
          for (const id of measured) {
            if (!backendFor(id)) throw new Error('The shared renderer is unavailable for ' + abilities[id].name + '.')
          }
        }
        if (!backend) throw new Error('The benchmark could not identify the renderer.')
        const size = (canvas: HTMLCanvasElement) => canvas.width + ' × ' + canvas.height
        element('benchmark-display').textContent = [
          graphics.device ? 'WebGL device ' + graphics.device : undefined,
          'Main buffer ' + size(graphics.main),
          graphics.shared ? 'Shared buffer ' + size(graphics.shared) : undefined,
        ].filter(Boolean).join(' · ')
        const casts: Awaited<ReturnType<typeof sampleCast>>[] = []
        for (let repeat = 0; repeat < repetitions; repeat++) {
          checkDisplay()
          status.textContent = scenario.name + ' · Cast ' + (repeat + 1) + ' of ' + repetitions
          const sample = await sampleCast(game, view, scenario, signal)
          casts.push(sample)
          castTimings.push({
            scenario: scenario.name, cast: repeat + 1, firstFrame: sample.firstFrame,
            slowest: Math.max(...sample.frames), samples: sample.frames.length,
          })
        }
        const samples = casts.flatMap(cast => cast.frames)
        const values = [backend, preparation, milliseconds(casts[0].firstFrame), milliseconds(percentile(samples, 0.5)),
          milliseconds(percentile(samples, 0.95)), milliseconds(Math.max(...samples)), String(samples.length)]
        cells.forEach((cell, index) => cell.textContent = values[index])
      }
      game.returnToSpawn()
      view.render(game, null, performance.now() / 1000)
      status.textContent = 'Benchmark complete.'
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'The renderer benchmark failed.'
    } finally {
      document.removeEventListener('visibilitychange', checkDisplay)
      window.removeEventListener('resize', checkDisplay)
      for (const timing of castTimings) {
        const row = castRows.insertRow()
        const label = document.createElement('th')
        label.scope = 'row'
        label.textContent = timing.scenario
        row.append(label)
        for (const value of [String(timing.cast), milliseconds(timing.firstFrame), milliseconds(timing.slowest), String(timing.samples)]) {
          row.insertCell().textContent = value
        }
      }
      if (castTimings.length) {
        castDetails.hidden = false
        castDetails.open = true
      }
      element('reset-label').textContent = view ? 'Reset benchmark' : 'Run benchmark'
      run.disabled = false
    }
  })
}
