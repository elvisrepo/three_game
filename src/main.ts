import { createPlayground, createWaterDungeon, playgroundRoom, waterBossEntry } from './playground'
import { dodgeRules, Game, manaRules } from './game'
import type { Point } from './navigation'
import { ArenaView, usesCombatViewport, type AimIndicator } from './scene'
import type { CastMode } from './saves'
import { createMenu } from './menu'
import { createPortalMenu } from './portal-menu'
import { createInventory } from './inventory'
import { createVault } from './vault'
import { createCampaignAudio } from './campaign-audio'
import { kits, levelFor, specializations, xpProgress, type ClassName, type Specialization } from './progression'
import { deadeyeRange, snare } from './archery'
import { wildfire } from './mage'
import { isBossEnemy, type Zone } from './world'
import { abilities, abilityIds, combatAbilityIds, type AbilityId } from './abilities'
import { cinematicSpellIds, isCinematicSpell } from './cinematic-spells'
import { drawnSpellIds, isDrawnSpell, pathSampleLimit, pathSampleSpacing, prepareDrawnPath, type DrawnSpellId } from './path-casting'
import { linearExtSpellIds, isLinearExtSpell } from './linear-ext-spells'
import { gen2BankFor, gen2SpellIds, gen2Vol2SpellIds, isGen2Bank, type Gen2Bank } from './gen2-spells'
import { createSpellPreview } from './spell-preview'
import { crucibleDamage, crucibleTiming } from './crucible'
import { stormKeys, stormSkills, type StormSkill } from './storm-dragon'

const html = (id: string) => document.getElementById(id)!
const button = (id: string) => html(id) as HTMLButtonElement
const world = html('world')
const loadingProgress = html('spell-loading-progress') as HTMLProgressElement
const loadingStatus = html('spell-loading-status')
const loadingRetry = html('spell-loading-retry') as HTMLAnchorElement
const specializationDialog = html('specialization-dialog') as HTMLDialogElement
const openSpecialization = button('open-specialization')
const hud = {
  encounter: html('encounter'), kills: html('kills'), notice: html('notice'),
  title: html('zone-title'), subtitle: html('zone-subtitle'), resetLabel: html('reset-label'),
  character: html('class-label'), level: html('level-label'), xpProgress: html('xp-progress'), xpValue: html('xp-value'),
  health: html('health'), healthValue: html('health-value'),
  mana: html('mana'), manaValue: html('mana-value'), manaPanel: html('mana-panel'),
  dodge: button('dodge'), dodgeState: html('dodge-state'),
  target: html('target'), targetName: html('target-name'), targetValue: html('target-value'), targetHealth: html('target-health'),
  end: html('end'), endTitle: html('end-title'), endMessage: html('end-message'),
  retry: button('retry'), cleave: button('cleave'), cleaveState: html('cleave-state'), cleaveName: html('cleave-name'),
  burst: button('burst'), burstState: html('burst-state'), burstName: html('burst-name'),
  trinket: button('trinket-skill'), trinketState: html('trinket-state'),
  mastery: button('mastery-skill'), masteryName: html('mastery-name'), masteryState: html('mastery-state'),
  specialization: button('specialization-skill'), specializationName: html('specialization-name'), specializationState: html('specialization-state'),
  specializationOptions: html('specialization-options'),
  leftClickAction: html('left-click-action'),
  landmarks: html('landmarks'),
}
const labAvailable = import.meta.env.DEV
const labQuery = new URLSearchParams(location.search)
const playgroundClass = labQuery.get('class')
const playgroundRoute = labQuery.get('playground')
const playground = labAvailable && labQuery.has('playground')
  ? {
    ...(playgroundRoute === 'water-dungeon' ? createWaterDungeon()
      : createPlayground(playgroundRoute === 'narrow' ? 'narrow' : 'wide', labQuery.get('element') === 'water' ? 'water' : 'fire')),
    className: (Object.keys(kits) as ClassName[]).find(name => name === playgroundClass) ?? 'Mage',
    stormDragon: playgroundClass === 'storm-dragon',
  } : undefined
const spellLab = labAvailable && !playground && labQuery.has('spell-lab')
const campaignAudio = spellLab ? undefined : createCampaignAudio()
const game = new Game(spellLab, campaignAudio?.play, undefined, playground)
const labSpells: Record<LabBank, readonly AbilityId[]> = {
  combat: combatAbilityIds, 'path-casting': drawnSpellIds, cinematic: cinematicSpellIds, 'linear-ext': linearExtSpellIds, gen2: gen2SpellIds, 'gen2-vol2': gen2Vol2SpellIds,
}
type LabBank = 'path-casting' | 'combat' | 'cinematic' | 'linear-ext' | Gen2Bank
const requestedBank = labQuery.get('spell-lab')
let labBank: LabBank = isGen2Bank(requestedBank) || requestedBank === 'cinematic' || requestedBank === 'linear-ext' || requestedBank === 'path-casting' ? requestedBank : 'combat'
const loadingBankNames = { combat: 'Combat', 'path-casting': 'Path Casting', cinematic: 'Cinematic', 'linear-ext': 'Linear Ext', gen2: 'Gen 2', 'gen2-vol2': 'Gen 2 · Vol. 2' } as const
const preparedSpells = new Set<AbilityId>()
const bankProgress: Partial<Record<LabBank, { loaded: number; total: number; stage: 'models' | 'spells' }>> = {}
const labClasses = Object.keys(kits) as ClassName[]
type LabRoster = Awaited<ReturnType<Awaited<ReturnType<typeof createMenu>>['readLabCharacters']>>

function bankFor(id: AbilityId): LabBank {
  if (isDrawnSpell(id)) return 'path-casting'
  if (isCinematicSpell(id)) return 'cinematic'
  if (isLinearExtSpell(id)) return 'linear-ext'
  return gen2BankFor(id) ?? 'combat'
}
type Skill = 'cleave' | 'burst' | 'mastery' | 'specialization' | StormSkill
const isStormSkill = (skill: string): skill is StormSkill => stormKeys.some(key => key === skill)
const stormControls = stormKeys.map(key => {
  const skill = stormSkills[key]
  const control = document.createElement('button')
  control.id = 'storm-' + key
  control.type = 'button'
  control.hidden = true
  control.className = 'ability storm-ability storm-' + key
  const icon = document.createElement('span')
  icon.className = 'ability-icon'
  icon.textContent = skill.icon
  icon.setAttribute('aria-hidden', 'true')
  const text = document.createElement('span')
  text.className = 'ability-text'
  const name = document.createElement('strong')
  name.textContent = skill.name
  const status = document.createElement('small')
  const shortcut = document.createElement('kbd')
  shortcut.textContent = key.toUpperCase()
  text.append(name, status)
  control.append(icon, text, shortcut)
  hud.trinket.before(control)
  return { key, control, status }
})
type Aim = Skill | 'attack-move'
let aiming: Aim | null = null
let pointer: MouseEvent | null = null
let labCursor: Point | undefined
let labTarget: string | undefined
let pathDrawing: { id: DrawnSpellId; mode: 'key' | 'armed' | 'drag'; samples: Point[]; pointerId?: number; key?: string } | undefined
let view: ArenaView
let zone: Zone | null = null
let landmarkKey = ''
let landmarkButtons: HTMLButtonElement[] = []

function spellLoadingVisible() {
  return document.documentElement.hasAttribute('data-spell-loading')
}

function showSpellLoading(bank?: LabBank) {
  html('game-shell').inert = !!bank
  if (!bank) {
    document.documentElement.removeAttribute('data-spell-loading')
    return
  }
  document.documentElement.dataset.spellLoading = bank
  const retry = new URL(location.href)
  retry.searchParams.set('spell-lab', bank)
  loadingRetry.href = retry.href
  loadingRetry.hidden = true
  loadingProgress.hidden = false
  updateLoadingProgress(bank)
  html('spell-loading-title').focus({ preventScroll: true })
}

function updateLoadingProgress(bank: LabBank) {
  const progress = bankProgress[bank]
  if (!progress) {
    loadingProgress.removeAttribute('value')
    setText(loadingStatus, 'Loading spell assets…')
    return
  }
  loadingProgress.max = progress.total
  loadingProgress.value = progress.loaded
  const stage = progress.stage === 'spells' ? 'Preparing spells' : 'Loading models'
  setText(loadingStatus, `${stage}… ${progress.loaded} of ${progress.total}`)
}

function showSpellLoadError(bank: LabBank) {
  setText(loadingStatus, 'Could not start ' + loadingBankNames[bank] + '.')
  loadingProgress.hidden = true
  loadingRetry.hidden = false
  loadingRetry.focus({ preventScroll: true })
}

function setText(element: HTMLElement, value: string) {
  if (element.textContent !== value) element.textContent = value
}

function reset() {
  campaignAudio?.stop()
  game.returnToSpawn()
  resetEncounterInput()
}

function resetEncounterInput() {
  cancelPathDrawing()
  labCursor = undefined
  labTarget = undefined
  aiming = null
  view.resetTracking()
}

function configureLabCharacter(character: string, roster: LabRoster) {
  const saved = roster.find(entry => entry.id === character)
  if (saved) game.configureLabCharacter(saved.snapshot)
  else if (character === 'storm-dragon') game.configureLabCharacter({
    className: 'Mage', xp: 0, specialization: null, equipment: {}, appearance: 'storm-dragon',
  })
  else game.configureLabCharacter(labClasses.find(name => name === character) ?? 'Mage')
}

function cancelPathDrawing() {
  if (!pathDrawing) return
  const { pointerId } = pathDrawing
  pathDrawing = undefined
  if (pointerId !== undefined && view.canvas.hasPointerCapture(pointerId)) view.canvas.releasePointerCapture(pointerId)
  view.setDrawnPath([])
}

function startPathDrawing(id: DrawnSpellId, mode: 'key' | 'armed', key?: string) {
  if (labBank !== 'path-casting' || !preparedSpells.has(id) || !game.beginDrawnSpell(id)) return
  cancelPathDrawing()
  pathDrawing = { id, mode, key, samples: [] }
  game.notice = mode === 'key' ? "Draw a path, then release the spell key to cast." : 'Drag on the ground to cast.'
}

function addPathPoint(event: PointerEvent) {
  if (!pathDrawing || pathDrawing.mode === 'armed' || pathDrawing.samples.length >= pathSampleLimit) return
  const { point } = view.pick(event, game, false)
  if (!point) return
  const previous = pathDrawing.samples.at(-1) ?? game.player.position
  if (Math.hypot(point.x - previous.x, point.z - previous.z) < pathSampleSpacing) return
  pathDrawing.samples.push(point)
  const { color, radius, range } = abilities[pathDrawing.id]
  view.setDrawnPath(prepareDrawnPath(game.player.position, pathDrawing.samples, game.region.navigation, range), color, radius)
}

function finishPathDrawing() {
  if (!pathDrawing) return
  const { id, samples } = pathDrawing
  cancelPathDrawing()
  if (!game.useDrawnSpell(id, samples)) game.notice = 'Draw a longer path on open ground.'
}

function skillName(skill: Skill) {
  if (isStormSkill(skill)) return stormSkills[skill].name
  if (skill === 'mastery') return game.masterySkill?.name ?? 'Mastery'
  if (skill === 'specialization') return game.specializationSkill?.skill ?? 'Specialization'
  return game.kit[skill].name
}

function skillAim(skill: Skill) {
  if (isStormSkill(skill)) return skill === 'q' ? 'direction' : 'ground'
  if (skill === 'cleave') return game.className === 'Archer' ? 'enemy' : game.className === 'Mage' ? 'direction' : 'self'
  if (skill === 'burst') return game.className === 'Archer' ? 'direction' : 'ground'
  if (skill === 'mastery') return game.className === 'Mage' ? 'ground' : 'self'
  if (game.specialization === 'Marksman' || game.specialization === 'Frostweaver') return 'enemy'
  return game.specialization === 'Warden' || game.specialization === 'Pyromancer' ? 'ground' : 'self'
}

function updateAimButton(control: HTMLButtonElement, skill: Skill) {
  if (skillAim(skill) === 'self') control.removeAttribute('aria-pressed')
  else control.setAttribute('aria-pressed', String(aiming === skill))
}

function cancelAim() {
  if (!aiming) return
  game.notice = aiming === 'attack-move' ? 'Attack-move canceled.' : skillName(aiming) + ' canceled.'
  aiming = null
}

function castSkill(skill: Skill, point?: Point, enemy: Game['target'] = null) {
  if (isStormSkill(skill)) {
    if (!point) game.notice = 'Aim ' + stormSkills[skill].name + ' in the arena.'
    return game.useStormSkill(skill, point)
  }
  if (skillAim(skill) === 'ground' && !point && !(skill === 'mastery' && game.className === 'Mage')) {
    game.notice = 'Aim ' + skillName(skill) + ' at the ground.'
    return false
  }
  if (skill === 'cleave') return game.castCleave(point, enemy)
  if (skill === 'burst') return game.castBurst(point)
  if (skill === 'mastery') return game.useMastery(point)
  if (game.specialization === 'Frostweaver' && enemy && !game.reachableEnemy(enemy, 8.5)) {
    game.notice = 'Aim Deep Freeze at a visible enemy in range or at open ground to cast around yourself.'
    return false
  }
  return game.useSpecialization(point, enemy)
}

function requestCast(skill: Skill, mode: CastMode) {
  const ready = isStormSkill(skill) ? game.canUseStormSkill(skill) : skill === 'mastery' ? game.canUseMastery : skill === 'specialization' ? game.canUseSpecialization : game.canCast(skill)
  if (!ready) return
  const aim = skillAim(skill)
  if (aim === 'self') {
    aiming = null
    castSkill(skill)
  } else if (mode === 'normal') {
    if (aiming === skill) cancelAim()
    else {
      aiming = skill
      game.notice = 'Aim ' + skillName(skill) + ' and left-click to confirm. Esc cancels.'
    }
  } else {
    aiming = null
    const picked = pointer && view.pick(pointer, game, aim === 'enemy')
    const point = picked && inArena(picked.point) ? picked.point : undefined
    castSkill(skill, point, picked ? game.enemies[picked.enemyIndex] ?? null : null)
  }
}

function aimPreview(aim: Aim, point: Point, enemy: Game['target']): AimIndicator {
  if (aim === 'attack-move') return { point: enemy?.position ?? game.region.navigation.walkablePoint(point), radius: 0.55, valid: true, attackMove: true }
  if (isStormSkill(aim)) {
    const preview = game.stormAim(aim, point)
    return aim === 'q' || aim === 'w' ? { ...preview, arrowEnd: preview.point } : preview
  }
  const kind = skillAim(aim)
  if (kind === 'direction') {
    const range = aim === 'cleave' ? game.kit.cleave.range! : game.kit.burst.range!
    const end = game.projectileAimEnd(point, range)
    return { point: end, radius: aim === 'cleave' ? game.kit.cleave.radius : game.kit.burst.radius,
      valid: aim === 'cleave' || game.canAimAt(point), arrowEnd: end }
  }
  if (kind === 'enemy') {
    const freeze = game.specialization === 'Frostweaver' && aim === 'specialization'
    const range = aim === 'cleave' ? game.kit.cleave.range! : freeze ? 8.5 : deadeyeRange
    const valid = enemy ? game.reachableEnemy(enemy, range) : freeze
    return { point: enemy?.position ?? (freeze ? game.player.position : point), radius: freeze ? 3.1 : 0.88, valid }
  }
  if (aim === 'mastery') {
    const landing = game.blinkAim(point)
    return { point: landing ?? point, radius: 0.65, valid: !!landing }
  }
  if (aim === 'specialization') {
    if (game.specialization === 'Pyromancer') return { point: game.mageFieldCenter('wildfire', point), radius: wildfire.radius, valid: true }
    return { point, radius: snare.radius, valid: game.canPlaceSnare(point) }
  }
  if (game.className === 'Mage') return { point: game.mageFieldCenter('frost', point), radius: game.kit.burst.radius, valid: true }
  return { point, radius: game.kit.burst.radius, valid: game.canAimAt(point) }
}

function dodge() {
  const point = pointer && view.pick(pointer, game, false).point
  if (game.dodge(point ?? undefined)) aiming = null
}

function manaStatus(skill: keyof typeof manaRules.cost, cooldown: number) {
  const cost = manaRules.cost[skill]
  if (cooldown > 0) return cooldown.toFixed(1) + 's'
  return game.mana < cost ? 'Need ' + cost + ' mana' : cost + ' mana'
}

function inArena(point: Point | null): point is Point {
  return !!point && game.region.navigation.contains(point)
}

function updateLandmarks() {
  const sites = game.landmarks
  const edgeToEdge = usesCombatViewport(game)
  const key = sites.map(site => site.id).join('|')
  if (zone !== game.zone || key !== landmarkKey) {
    if (zone !== game.zone && zone !== null) campaignAudio?.stop()
    zone = game.zone
    landmarkKey = key
    landmarkButtons = sites.map(site => {
      const node = document.createElement('button')
      node.type = 'button'
      node.className = 'landmark'
      node.dataset.id = site.id
      node.textContent = site.label
      if (site.id === 'portal') node.setAttribute('aria-haspopup', 'dialog')
      node.addEventListener('click', () => {
        aiming = null
        game.approach(site.id)
      })
      return node
    })
    hud.landmarks.replaceChildren(...landmarkButtons)
  }
  sites.forEach((site, index) => {
    const node = landmarkButtons[index]
    const labelHeight = site.id === 'portal' || site.id === 'return-portal' ? 3.42 : site.id === 'loot' ? 0.86 : 0.55
    const { left, top } = view.project(site.position, labelHeight)
    node.hidden = edgeToEdge && (left < 0 || left > 100 || top < 0 || top > 100)
    node.style.left = (edgeToEdge ? left : Math.max(9, Math.min(91, left))) + '%'
    node.style.top = (edgeToEdge ? top : Math.max(7, Math.min(86, top))) + '%'
    node.setAttribute('aria-current', String(game.pendingLandmark === site.id))
    const locked = game.landmarkLock(site.id)
    node.setAttribute('aria-disabled', String(!!locked))
    node.title = locked ?? ''
    setText(node, locked ? site.label + ' · Locked' : site.label)
  })
}

function updateHud(testLoadout = false) {
  const { player, cooldowns, phase } = game
  const target = game.target ?? game.enemies.find(enemy => isBossEnemy(enemy.kind) && enemy.active && enemy.hp > 0)
  const defeated = phase === 'defeated'
  if (defeated || (aiming !== 'attack-move' && (phase !== 'fighting' || game.zone === 'city'))) aiming = null
  world.classList.toggle('aiming', !!aiming || game.spellLab && !defeated)
  hud.encounter.hidden = game.zone === 'city'
  setText(hud.title, game.spellLab ? 'Training Yard · Spell Lab' : game.region.name)
  setText(hud.subtitle, game.spellLab ? (testLoadout
    ? 'Aim with the cursor and cast an equipped test spell. Left-click to move.'
    : labBank === 'cinematic'
    ? 'Left-click to move. Aim at the ground or hover a foe, then press 1–9 to cast.'
    : labBank === 'path-casting' ? 'Hold ' + drawnSpellIds.map((_, index) => index + 1).join(', ')
      + ' and draw from your character, then release to cast. Esc cancels.'
    : labBank === 'linear-ext' ? 'Aim with the cursor and press 1–7 to cast. Press 8, 9, or 0 to toggle a self-buff.'
    : isGen2Bank(labBank) ? 'Aim at the ground and press 1–9 or 0 to cast. Left-click to move.'
    : 'Left-click to move. Aim with the cursor and press 1–6 to cast. Right-click an enemy to auto-attack.')
    : game.zone === 'crucible' ? game.crucibleObjective : game.zone === 'field' ? game.fieldObjective : game.region.subtitle)
  if (game.playground?.kind === 'water-dungeon') {
    const phase = game.waterSweep?.phase
    const objective = game.phase === 'cleared' ? 'Tide Warden defeated.'
      : game.waterGateClosed ? 'Flooded hall · Clear the defenders to open the gate.'
        : player.position.z >= waterBossEntry ? 'Gate open · Enter the arena.'
          : phase === 'recovery' ? 'Tide Warden · Recovering' : 'Defeat the Tide Warden.'
    setText(hud.subtitle, objective)
  } else if (game.playground) {
    const room = playgroundRoom(player.position)
    const hazard = game.playground.element === 'fire' ? 'step outside the marked fire lane' : 'dodge through the water sweep'
    const hint = room === 'Open yard' ? 'Use the distance marks to test attack range and Dodge.'
      : room === 'Cover room' ? 'Use the pillar to block shots and choose a route.'
        : 'Read the Guardian’s windup and ' + hazard + '.'
    setText(hud.subtitle, room + ' · ' + hint)
  }
  button('open-veyr-guide').hidden = game.zone !== 'crucible'
  setText(hud.resetLabel, game.playground?.kind === 'water-dungeon' ? 'Reset Water Dungeon'
    : game.playground ? 'Reset playground' : game.spellLab || game.zone === 'yard' ? 'Restart encounter'
    : game.zone === 'crucible' ? 'Restart Sunken Crucible' : game.zone === 'field' ? 'Restart Briarfields' : 'Return to spawn')
  setText(hud.kills, game.defeats + ' / ' + game.encounterSize)
  setText(hud.notice, game.notice)
  const classLabel = game.specialization ?? game.className
  setText(hud.character, game.hasStormKit ? 'Storm Dragon' : game.appearance === 'storm-dragon' ? 'Storm Dragon · ' + classLabel : classLabel)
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
  {
    const mana = Math.floor(game.mana)
    setText(hud.manaValue, mana + ' / ' + manaRules.maximum)
    hud.mana.style.width = (mana / manaRules.maximum * 100) + '%'
    hud.mana.parentElement!.setAttribute('aria-valuenow', String(mana))
    hud.dodge.disabled = !game.canDodge
    setText(hud.dodgeState, game.dodging ? 'Dodging' : game.dodgeCooldown > 0 ? game.dodgeCooldown.toFixed(1) + 's' : 'Ready')
  }
  hud.target.hidden = !target
  if (target) {
    setText(hud.targetName, target.name)
    setText(hud.targetValue, target.hp + ' / ' + target.maxHp)
    hud.targetHealth.style.width = (target.hp / target.maxHp * 100) + '%'
  }
  hud.cleave.hidden = hud.burst.hidden = game.hasStormKit
  html('star-fragments').hidden = !game.hasStormKit
  setText(html('star-fragment-count'), String(game.starFragments))
  setText(html('reset-shortcut'), game.hasStormKit ? 'Shift+R' : 'R')
  const power = game.stormPower
  const details = {
    q: power.beamDamage + ' damage per pulse. ' + power.beamRange.toFixed(1) + ' range.',
    w: 'Fly up to ' + power.flightRange.toFixed(1) + ' units along a clear route.',
    e: 'Pull enemies into a ' + (2 * power.wellRadius).toFixed(1) + '-unit field.',
    r: power.starDamage + ' damage and a stun in a ' + (2 * power.starRadius).toFixed(1) + '-unit impact.',
  }
  for (const { key, control, status } of stormControls) {
    const { mana, cooldown } = stormSkills[key]
    const remaining = game.stormCooldowns[key]
    control.hidden = !game.hasStormKit
    control.disabled = !game.canUseStormSkill(key)
    updateAimButton(control, key)
    control.title = details[key] + ' ' + mana + ' mana. ' + cooldown + 's cooldown.'
    setText(status, aiming === key ? 'Confirm aim' : remaining > 0 ? remaining.toFixed(1) + 's' : mana + ' mana')
  }
  hud.cleave.disabled = !game.canCast('cleave')
  hud.burst.disabled = !game.canCast('burst')
  hud.cleave.title = game.kit.cleave.description + ' Costs ' + manaRules.cost.cleave + ' mana.'
  hud.burst.title = game.kit.burst.description + ' Costs ' + manaRules.cost.burst + ' mana.'
  updateAimButton(hud.cleave, 'cleave')
  updateAimButton(hud.burst, 'burst')
  setText(hud.leftClickAction, aiming === 'attack-move' ? 'Confirm attack-move' : aiming ? 'Cast aimed skill' : 'Interact or confirm')
  setText(hud.cleaveName, game.kit.cleave.name)
  setText(hud.burstName, game.kit.burst.name)
  setText(hud.cleaveState, aiming === 'cleave' ? 'Confirm aim' : manaStatus('cleave', cooldowns.cleave))
  setText(hud.burstState, aiming === 'burst' ? 'Choose a spot' : manaStatus('burst', cooldowns.burst))
  hud.trinket.hidden = !game.trinketSkill
  hud.trinket.disabled = !game.canUseTrinket
  setText(hud.trinketState, game.wardHealth ? game.wardHealth + ' shield'
    : game.trinketCooldown > 0 ? game.trinketCooldown.toFixed(1) + 's' : 'Ready')
  const unlocked = game.masterySkill
  hud.mastery.hidden = game.hasStormKit || !unlocked
  hud.mastery.disabled = !game.canUseMastery
  if (unlocked) {
    hud.mastery.title = unlocked.description + ' Costs ' + manaRules.cost.mastery + ' mana.'
    setText(hud.masteryName, unlocked.name)
    updateAimButton(hud.mastery, 'mastery')
    setText(hud.masteryState, aiming === 'mastery' ? 'Confirm aim' : manaStatus('mastery', game.masteryCooldown))
  }
  const advanced = game.specializationSkill
  hud.specialization.hidden = game.hasStormKit || !advanced
  hud.specialization.disabled = !game.canUseSpecialization
  if (advanced) {
    hud.specialization.title = advanced.description + ' Costs ' + manaRules.cost.specialization + ' mana.'
    updateAimButton(hud.specialization, 'specialization')
    setText(hud.specializationName, advanced.skill)
    setText(hud.specializationState, aiming === 'specialization' ? 'Confirm aim' : game.riposteHealth ? game.riposteHealth + ' shield'
      : manaStatus('specialization', game.specializationCooldown))
  }
  const justEnded = defeated && hud.end.hidden
  hud.end.hidden = !defeated
  if (defeated) {
    setText(hud.endTitle, 'You fell')
    setText(hud.endMessage, game.spellLab ? 'Reset the encounter to restore health and clear spell cooldowns.'
      : game.zone === 'crucible' ? 'Retry from the dungeon entrance with full health.'
        : 'Respawn in Floodgate City. Your earned XP is kept.')
    setText(hud.retry, game.spellLab ? 'Reset encounter' : game.zone === 'crucible' ? 'Retry dungeon' : 'Respawn in City')
    if (justEnded) hud.retry.focus()
  }
  openSpecialization.hidden = !game.usesCampaignSaves || game.zone !== 'city' || !game.canSpecialize
  if (game.specializationOpen) {
    for (const option of Array.from(hud.specializationOptions.children)) {
      const control = option as HTMLButtonElement
      control.hidden = control.dataset.className !== game.className
    }
    if (!specializationDialog.open) specializationDialog.showModal()
  } else if (specializationDialog.open) specializationDialog.close()
}

async function start() {
  if (import.meta.env.DEV && game.spellLab && labQuery.has('renderer-benchmark')) {
    const { createRendererBenchmark } = await import('./renderer-benchmark')
    createRendererBenchmark(game, world)
    return
  }
  if (game.spellLab) showSpellLoading(labBank)
  const fullscreen = html('toggle-fullscreen') as HTMLButtonElement
  const fullscreenStatus = html('fullscreen-status')
  const root = document.documentElement
  fullscreen.hidden = !document.fullscreenEnabled
  document.addEventListener('fullscreenchange', () => {
    fullscreen.textContent = document.fullscreenElement === root ? 'Exit fullscreen' : 'Fullscreen'
  })
  fullscreen.addEventListener('click', async () => {
    fullscreenStatus.hidden = true
    try {
      if (document.fullscreenElement === root) await document.exitFullscreen()
      else await root.requestFullscreen()
    } catch {
      fullscreenStatus.textContent = 'The browser couldn’t switch fullscreen mode.'
      fullscreenStatus.hidden = false
    }
  })
  const menu = await createMenu(game, () => {
    aiming = null
    campaignAudio?.stop()
    view?.resetTracking()
  })
  const roster = game.spellLab ? await menu.readLabCharacters().catch(() => []) : []
  const requestedCharacter = labQuery.get('test-character') ?? 'Mage'
  const testCharacter = requestedCharacter === 'storm-dragon' || labClasses.some(name => name === requestedCharacter)
    || roster.some(character => character.id === requestedCharacter) ? requestedCharacter : 'Mage'
  if (game.spellLab && testCharacter !== 'Mage') configureLabCharacter(testCharacter, roster)
  const inventory = createInventory(game, menu.keepProgress)
  const vault = createVault(game, menu)
  const shell = html('game-shell')
  const headingBar = shell.querySelector<HTMLElement>('.heading')!
  const combatBar = shell.querySelector<HTMLElement>('.combat-bar')!
  const updateCombatHudBounds = () => {
    if (!shell.classList.contains('combat-viewport')) return
    const { top, bottom } = shell.getBoundingClientRect()
    shell.style.setProperty('--combat-status-top', headingBar.getBoundingClientRect().bottom - top + 'px')
    shell.style.setProperty('--combat-status-bottom', bottom - combatBar.getBoundingClientRect().top + 'px')
  }
  const hudObserver = new ResizeObserver(updateCombatHudBounds)
  for (const element of [shell, headingBar, combatBar]) hudObserver.observe(element)
  shell.classList.toggle('combat-viewport', usesCombatViewport(game))
  updateCombatHudBounds()
  view = new ArenaView(world, game)
  const portal = createPortalMenu(game)
  const veyrGuide = createVeyrGuide()
  const canvas = view.canvas
  const labLink = html('spell-lab-link') as HTMLAnchorElement
  labLink.hidden = !labAvailable
  html('open-combat-playground').hidden = !game.spellLab
  html('open-water-dungeon').hidden = !game.spellLab
  if (playground) {
    html('open-saves').hidden = true
    const task = html('playtest-task')
    task.hidden = false
    if (playground.kind === 'water-dungeon') {
      setText(task, 'After the fight, note when you moved and when you found time to attack.')
    }
    const controls = {
      class: [html('playground-class') as HTMLSelectElement, playground.stormDragon ? 'storm-dragon' : playground.className],
      ...(playground.kind === 'combat' ? {
        playground: [html('playground-layout') as HTMLSelectElement, playground.layout],
        element: [html('playground-element') as HTMLSelectElement, playground.element],
      } as const : {}),
    } as const
    for (const [key, [control, value]] of Object.entries(controls)) {
      control.value = value
      control.hidden = false
      control.addEventListener('change', () => {
        const destination = new URL(location.href)
        destination.searchParams.delete('spell-lab')
        destination.searchParams.set(key, control.value)
        location.assign(destination)
      })
    }
  }
  const lab = game.spellLab ? createSpellLab(labLink, testCharacter, roster) : null
  const cooldownDialog = game.spellLab ? createLabCooldownDialog() : null
  const catalog = import.meta.env.DEV && game.spellLab
    ? (await import('./lab-catalog')).createLabCatalog(game, view, reset) : null
  const editorTrigger = button('open-vfx-editor')
  const vfxEditor = import.meta.env.DEV && game.spellLab
    ? (await import('./vfx-editor')).createVfxEditor(view, editorTrigger) : null
  editorTrigger.hidden = !vfxEditor
  canvas.addEventListener('pointermove', event => {
    if (vfxEditor?.dialog.open) return
    pointer = event
    if (pathDrawing?.mode === 'key' || pathDrawing?.pointerId === event.pointerId) addPathPoint(event)
    world.classList.toggle('portal-hover', view.hitsPortal(event))
  })
  canvas.addEventListener('pointerleave', () => {
    if (game.spellLab && pointer) rememberLabAim(pointer, true)
    pointer = null
    world.classList.remove('portal-hover')
  })
  function handleWorldClick(event: MouseEvent, rightClick: boolean) {
    if (vfxEditor?.dialog.open) return
    pointer = event
    if (game.phase === 'defeated') return
    if ((rightClick || !aiming) && view.hitsPortal(event)) {
      event.preventDefault()
      aiming = null
      if (game.zone === 'city') {
        game.openPortal()
        portal.update()
      } else game.approach('return-portal')
      return
    }
    const touch = event instanceof PointerEvent && event.pointerType === 'touch'
    const { point, enemyIndex } = view.pick(event, game, rightClick || touch || !!aiming, rightClick)
    const enemy = game.enemies[enemyIndex]
    if (rightClick) {
      event.preventDefault()
      aiming = null
      if (enemy?.hp) game.select(enemy)
      else if (inArena(point)) game.move(point)
    } else if (inArena(point)) {
      if (aiming === 'attack-move') {
        if (enemy?.hp) game.select(enemy)
        else game.attackMove(point)
        aiming = null
      } else if (aiming) {
        if (castSkill(aiming, point, enemy ?? null)) aiming = null
      } else if (touch && enemy?.hp) game.select(enemy)
      else if (game.spellLab || touch) game.move(point)
    }
  }
  canvas.addEventListener('pointerdown', event => {
    if (vfxEditor?.dialog.open) return
    if (event.button !== 0) return
    if (!pathDrawing) {
      handleWorldClick(event, false)
      return
    }
    event.preventDefault()
    if (pathDrawing.mode === 'armed') {
      pathDrawing.mode = 'drag'
      pathDrawing.pointerId = event.pointerId
      canvas.setPointerCapture(event.pointerId)
    }
  })
  canvas.addEventListener('pointerup', event => {
    if (pathDrawing?.pointerId === event.pointerId) finishPathDrawing()
  })
  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, event => {
      if (pathDrawing?.pointerId === event.pointerId) cancelPathDrawing()
    })
  }
  window.addEventListener('blur', () => {
    cancelPathDrawing()
    aiming = null
  })
  let secondaryPress: number | undefined
  function handleSecondaryClick(event: MouseEvent) {
    // Chrome can send a mouse context-menu event with placeholder coordinates.
    const lostPosition = event instanceof PointerEvent && event.pointerType === 'mouse'
      && event.type === 'contextmenu' && event.button === -1 && event.clientX <= 1 && event.clientY <= 1
    const click = lostPosition ? pointer : event
    if (!click || (!lostPosition && event.button !== 2) || spellLoadingVisible() || specializationDialog.open
      || game.portalOpen || menu.paused || inventory.paused || vault.paused || veyrGuide.open || lab?.dialog.open || catalog?.open || cooldownDialog?.open || vfxEditor?.dialog.open) return
    if (click.target instanceof Element && click.target.closest('button, a, dialog, input, select, textarea')) return
    const { clientX, clientY } = click
    const { timeStamp } = event
    const { left, right, top, bottom } = canvas.getBoundingClientRect()
    if (clientX < left || clientX >= right || clientY < top || clientY >= bottom) return
    if (event.type === 'contextmenu') {
      const press = secondaryPress
      secondaryPress = undefined
      // A context-menu event can follow the mouse press with different coordinates.
      event.preventDefault()
      if (press !== undefined && timeStamp - press < 750) return
    } else {
      secondaryPress = timeStamp
    }
    if (pathDrawing) cancelPathDrawing()
    else handleWorldClick(click, true)
  }
  window.addEventListener('pointerdown', handleSecondaryClick, { capture: true })
  window.addEventListener('contextmenu', handleSecondaryClick, { capture: true })
  canvas.addEventListener('wheel', event => {
    if (vfxEditor?.dialog.open) return
    event.preventDefault()
    view.zoom(event.deltaY)
  }, { passive: false })
  button('zoom-out').addEventListener('click', () => view.zoom(150))
  button('zoom-in').addEventListener('click', () => view.zoom(-150))
  button('reset').addEventListener('click', reset)
  hud.retry.addEventListener('click', reset)
  for (const { key, control } of stormControls) control.addEventListener('click', () => requestCast(key, 'normal'))
  hud.cleave.addEventListener('click', () => requestCast('cleave', 'normal'))
  hud.burst.addEventListener('click', () => requestCast('burst', 'normal'))
  hud.trinket.addEventListener('click', () => game.useTrinket())
  hud.mastery.addEventListener('click', () => requestCast('mastery', 'normal'))
  hud.specialization.addEventListener('click', () => requestCast('specialization', 'normal'))
  hud.dodge.title = 'Dodge toward the cursor or straight ahead and avoid damage briefly. ' + dodgeRules.cooldown + 's cooldown.'
  hud.dodge.addEventListener('click', dodge)
  for (const [choice, detail] of Object.entries(specializations)) {
    const control = document.createElement('button')
    control.className = 'class-option ' + detail.className.toLowerCase()
    control.type = 'button'
    control.dataset.className = detail.className
    const name = document.createElement('strong')
    name.textContent = choice
    const skill = document.createElement('span')
    skill.textContent = detail.skill
    const description = document.createElement('small')
    description.textContent = detail.description
    control.append(name, skill, description)
    control.addEventListener('click', () => game.specialize(choice as Specialization))
    hud.specializationOptions.append(control)
  }
  openSpecialization.addEventListener('click', () => game.openSpecialization())
  button('close-specialization').addEventListener('click', () => specializationDialog.close())
  specializationDialog.addEventListener('close', () => game.closeSpecialization())
  window.addEventListener('keydown', event => {
    if (spellLoadingVisible() || event.ctrlKey || event.altKey || event.metaKey || specializationDialog.open
      || event.target instanceof Element && (event.target.closest('#lab-character, .lab-toolbar-menu[open]')
        || event.key === ' ' && event.target.closest('.lab-toolbar-menu summary'))
      || game.portalOpen || menu.paused || inventory.paused || vault.paused || veyrGuide.open || lab?.dialog.open || catalog?.open || cooldownDialog?.open || vfxEditor?.dialog.open) return
    if (event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) dodge()
      return
    }
    if (event.repeat) return
    if (event.key.toLowerCase() === 'a' && game.phase !== 'defeated') {
      event.preventDefault()
      cancelPathDrawing()
      if (aiming === 'attack-move') cancelAim()
      else {
        aiming = 'attack-move'
        game.notice = 'Left-click to attack-move. Esc cancels.'
      }
      return
    }
    if (aiming && event.key === 'Escape') {
      cancelAim()
      return
    }
    const key = event.key.toLowerCase()
    if (game.spellLab) {
      if (pathDrawing && event.key === 'Escape') {
        const { name } = abilities[pathDrawing.id]
        cancelPathDrawing()
        game.notice = name + ' canceled.'
        return
      }
      if (lab?.castTestShortcut(event.key, event.code || event.key)) {
        event.preventDefault()
        return
      }
      const id = /^[0-9]$/.test(event.key) ? labSpells[labBank][event.key === '0' ? 9 : Number(event.key) - 1] : undefined
      if (id && !lab?.loadout) {
        event.preventDefault()
        lab?.castFromBar(id, event.code || event.key)
        return
      }
      if (key === 'z') { requestCast('mastery', menu.castMode); return }
      if (key === 'x') { requestCast('specialization', menu.castMode); return }
      if (key === 'i' || key === '3' || key === '4') return
    }
    if (game.hasStormKit && isStormSkill(key) && !(key === 'r' && event.shiftKey)) {
      event.preventDefault()
      requestCast(key, menu.castMode)
      return
    }
    switch (key) {
      case 'q': requestCast('cleave', menu.castMode); break
      case 'e': requestCast('burst', menu.castMode); break
      case 'f': game.useTrinket(); break
      case 'i': aiming = null; inventory.open(); break
      case '3': requestCast('mastery', menu.castMode); break
      case '4': requestCast('specialization', menu.castMode); break
      case 'r': reset(); break
    }
  })
  window.addEventListener('keyup', event => {
    if (pathDrawing?.mode !== 'key' || (event.code || event.key) !== pathDrawing.key) return
    event.preventDefault()
    if (spellLoadingVisible() || specializationDialog.open || game.portalOpen || menu.paused || inventory.paused || vault.paused || veyrGuide.open || catalog?.open || cooldownDialog?.open) {
      cancelPathDrawing()
    } else finishPathDrawing()
  })
  const tick = 1 / 60
  let last = performance.now()
  let accumulator = 0
  const fpsCounter = html('fps-counter')
  let sampleStart: number | undefined
  let frames = 0
  function resetFps() {
    sampleStart = undefined
    frames = 0
    setText(fpsCounter, '— FPS')
  }
  document.addEventListener('visibilitychange', resetFps)
  function frame(now: number) {
    const loading = spellLoadingVisible()
    if (loading && lab?.loading) {
      last = now
      accumulator = 0
      if (sampleStart !== undefined) resetFps()
      requestAnimationFrame(frame)
      return
    }
    const paused = loading || game.portalOpen || menu.paused || inventory.paused || vault.paused || veyrGuide.open || lab?.dialog.open || catalog?.open || cooldownDialog?.open || vfxEditor?.dialog.open
    if (paused) aiming = null
    if (pathDrawing && (paused || game.phase === 'defeated')) cancelPathDrawing()
    accumulator = paused ? 0 : accumulator + Math.min(0.1, (now - last) / 1000)
    last = now
    let simulationDelta = 0
    while (accumulator >= tick) {
      game.step(tick)
      accumulator -= tick
      simulationDelta += tick
    }
    const edgeToEdge = usesCombatViewport(game)
    const layoutChanged = edgeToEdge !== shell.classList.contains('combat-viewport')
    if (layoutChanged) shell.classList.toggle('combat-viewport', edgeToEdge)
    updateHud(lab?.loadout)
    if (layoutChanged) updateCombatHudBounds()
    lab?.update()
    portal.update()
    menu.keepProgress()
    inventory.updateBadge()
    vault.update()
    const pick = aiming && pointer ? view.pick(pointer, game, aiming === 'attack-move' || skillAim(aiming) === 'enemy') : null
    const indicator = aiming && pick && inArena(pick.point) ? aimPreview(aiming, pick.point, game.enemies[pick.enemyIndex] ?? null) : null
    if (vfxEditor?.dialog.open) vfxEditor.draw(now)
    else view.render(game, indicator, now / 1000, simulationDelta)
    if (loading) {
      showSpellLoading()
      lab?.reveal()
    }
    const showFps = menu.showFps
    if (fpsCounter.hidden === showFps) {
      fpsCounter.hidden = !showFps
      resetFps()
    }
    if (showFps && !document.hidden) {
      if (sampleStart === undefined) sampleStart = now
      else {
        frames++
        const elapsed = now - sampleStart
        if (elapsed >= 500) {
          setText(fpsCounter, Math.round(frames * 1000 / elapsed) + ' FPS')
          sampleStart = now
          frames = 0
        }
      }
    }
    updateLandmarks()
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

function createVeyrGuide() {
  const dialog = html('veyr-guide') as HTMLDialogElement
  const open = button('open-veyr-guide')
  const ticks = Math.ceil(crucibleTiming.recovery / crucibleTiming.pulse) - 1
  setText(html('veyr-beam-damage'), crucibleDamage.beam + ' damage')
  setText(html('veyr-seal-damage'), crucibleDamage.seal + ' on eruption · ' + crucibleDamage.pulse + ' every ' + crucibleTiming.pulse + ' s')
  setText(html('veyr-beam-windup'), String(crucibleTiming.beam))
  setText(html('veyr-seal-windup'), String(crucibleTiming.mark))
  setText(html('veyr-seal-recovery'), String(crucibleTiming.recovery))
  setText(html('veyr-seal-total'), String(crucibleDamage.seal + crucibleDamage.pulse * ticks))
  open.addEventListener('click', () => dialog.showModal())
  dialog.querySelector('button[data-close]')!.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => open.focus({ preventScroll: true }))
  return dialog
}

function castLabAbility(id: AbilityId) {
  const targeted = abilities[id].aim === 'target'
  if (bankFor(id) !== labBank || !preparedSpells.has(id)) return
  if (pointer) rememberLabAim(pointer, targeted)
  game.useAbility(id, labCursor, targeted ? labTarget : undefined)
}

function rememberLabAim(event: MouseEvent, pickEnemy: boolean) {
  const { point, enemyIndex } = view.pick(event, game, pickEnemy)
  labCursor = point ?? labCursor
  labTarget = game.enemies[enemyIndex]?.id
}

function createLabCooldownDialog() {
  const dialog = html('lab-cooldowns') as HTMLDialogElement
  const open = button('open-lab-cooldowns')
  const values = html('lab-cooldown-values')
  const inputs = abilityIds.map(id => {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'number'
    input.min = '0'
    input.step = '0.1'
    input.required = true
    label.append(abilities[id].name, input)
    values.append(label)
    return { id, input }
  })
  const fill = (seconds: (id: AbilityId) => number) => {
    for (const { id, input } of inputs) input.value = String(seconds(id))
  }
  open.hidden = false
  open.addEventListener('click', () => {
    fill(id => game.abilityBook.cooldownDuration(id))
    dialog.showModal()
  })
  button('lab-cooldown-zero').addEventListener('click', () => fill(() => 0))
  button('lab-cooldown-defaults').addEventListener('click', () => fill(id => abilities[id].cooldown))
  dialog.querySelector('button[data-close]')!.addEventListener('click', () => dialog.close())
  dialog.querySelector('form')!.addEventListener('submit', event => {
    event.preventDefault()
    for (const { id, input } of inputs) game.abilityBook.setCooldownDuration(id, input.valueAsNumber)
    dialog.close()
  })
  return dialog
}

function createSpellLab(link: HTMLAnchorElement, testCharacter: string, roster: LabRoster) {
  const spellIds = new Map<string, AbilityId>(abilityIds.map(id => [id, id]))
  const readSpells = (values: string[]) => [...new Set(values)].flatMap(value => {
    const id = spellIds.get(value)
    return id ? [id] : []
  })
  let testSpells = readSpells(labQuery.getAll('test-spell'))
  let loadout = testSpells.length > 0 || labQuery.has('test-loadout')
  const testShortcuts = ['T', 'Y', 'U', 'G', 'H', 'J']
  const url = new URL(location.href)
  url.searchParams.delete('spell-lab')
  url.searchParams.delete('test-character')
  url.searchParams.delete('test-spell')
  url.searchParams.delete('test-loadout')
  link.href = url.href
  link.textContent = 'Exit Spell Lab'
  for (const id of ['open-inventory', 'open-saves']) html(id).hidden = true
  html('game-shell').classList.add('lab-layout')
  hud.mastery.querySelector('kbd')!.textContent = 'Z'
  hud.specialization.querySelector('kbd')!.textContent = 'X'
  for (const id of ['level-label', 'xp-value', 'xp-progress']) html(id).parentElement!.hidden = true
  document.querySelector<HTMLElement>('.controls')!.hidden = true
  const bar = html('spell-lab-bar')
  const bankMenu = html('spell-lab-banks') as HTMLDetailsElement
  const toolsMenu = html('spell-lab-tools') as HTMLDetailsElement
  const bankTrigger = bankMenu.querySelector('summary')!
  const activeBank = html('active-spell-bank')
  toolsMenu.hidden = false
  html('open-renderer-benchmark').hidden = false
  for (const menu of [bankMenu, toolsMenu]) {
    const trigger = menu.querySelector('summary')!
    menu.addEventListener('click', event => {
      if (!(event.target instanceof Element) || !event.target.closest('.lab-toolbar-options :is(button, a)')) return
      menu.open = false
      trigger.focus({ preventScroll: true })
    }, { capture: true })
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !menu.open) return
      event.preventDefault()
      event.stopPropagation()
      menu.open = false
      trigger.focus({ preventScroll: true })
    })
    menu.addEventListener('focusout', event => {
      if (event.relatedTarget instanceof Node && !menu.contains(event.relatedTarget)) menu.open = false
    })
    document.addEventListener('click', event => {
      if (event.target instanceof Node && !menu.contains(event.target)) menu.open = false
    })
  }
  const showBanks = button('show-spell-banks')
  const backFromLoading = html('spell-loading-back')
  const testBar = html('test-spell-bar')
  const testSlots = html('test-spell-slots')
  const banks = (Object.keys(labSpells) as LabBank[]).map(bank => ({
    bank, control: button('spell-lab-' + bank),
  }))
  const inFlight = new Map<LabBank, Promise<void>>()
  let loadingRequest: object | undefined
  let afterReveal: (() => void) | undefined
  let retryPreparation: (() => void) | undefined
  html('spell-lab-panel').hidden = false
  function spellIcon(id: AbilityId) {
    const { icon, color } = abilities[id]
    const symbol = document.createElement('span')
    symbol.className = 'ability-icon'
    symbol.style.setProperty('--spell', '#' + color.toString(16).padStart(6, '0'))
    symbol.setAttribute('aria-hidden', 'true')
    symbol.textContent = icon
    return symbol
  }
  function makeControl(id: AbilityId, hotkey: string | undefined, cast: () => void) {
    const { name, description, range } = abilities[id]
    const control = document.createElement('button')
    control.type = 'button'
    control.className = 'ability'
    control.title = range ? description + ' Range ' + range + '.' : description
    const label = document.createElement('span')
    label.className = 'ability-text'
    const title = document.createElement('strong')
    title.textContent = name
    const status = document.createElement('small')
    label.append(title, status)
    control.append(spellIcon(id), label)
    if (hotkey) {
      const key = document.createElement('kbd')
      key.textContent = hotkey
      control.setAttribute('aria-keyshortcuts', hotkey)
      control.append(key)
    }
    control.addEventListener('click', cast)
    return { id, control, status, hotkey }
  }
  function castFromBar(id: AbilityId, key?: string) {
    if (!isDrawnSpell(id)) castLabAbility(id)
    else if (key) startPathDrawing(id, 'key', key)
    else if (pathDrawing?.id === id) cancelPathDrawing()
    else startPathDrawing(id, 'armed')
  }
  const controls = abilityIds.map(id => {
    const hotkey = String((labSpells[bankFor(id)].indexOf(id) + 1) % 10)
    const item = makeControl(id, hotkey, () => castFromBar(id))
    bar.append(item.control)
    return item
  })
  let slots: (ReturnType<typeof makeControl> & { remove: HTMLButtonElement })[] = []

  function castTestSpell(id: AbilityId, key?: string) {
    if (!game.canUseAbility(id)) return
    const bank = bankFor(id)
    if (!preparedSpells.has(id)) {
      if (pointer) rememberLabAim(pointer, abilities[id].aim === 'target')
      selectBank(bank, [id], isDrawnSpell(id) && key ? undefined : () => castFromBar(id), true)
      return
    }
    if (bank !== labBank) selectBank(bank, [], undefined, true)
    castFromBar(id, key)
  }

  function loadoutUrl(character: string, spells: AbilityId[], useLoadout = true) {
    const url = new URL(location.href)
    url.searchParams.set('spell-lab', labBank)
    url.searchParams.set('test-character', character)
    if (useLoadout) url.searchParams.set('test-loadout', '')
    else url.searchParams.delete('test-loadout')
    url.searchParams.delete('test-spell')
    for (const id of spells) url.searchParams.append('test-spell', id)
    return url
  }

  function updateSlots() {
    bar.hidden = bankMenu.hidden = loadout
    testBar.hidden = showBanks.hidden = !loadout
    html('test-loadout-empty').hidden = testSpells.length > 0
    backFromLoading.textContent = loadout ? 'Back to Test Loadout' : 'Back to Combat'
    slots = []
    testSlots.replaceChildren(...testSpells.map((id, index) => {
      const slot = makeControl(id, testShortcuts[index], () => castTestSpell(id))
      slot.control.setAttribute('aria-label', 'Cast test spell ' + abilities[id].name)
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'reset test-spell-remove'
      remove.textContent = '×'
      remove.title = 'Remove ' + abilities[id].name
      remove.setAttribute('aria-label', remove.title + ' from test loadout')
      remove.addEventListener('click', () => {
        if (pathDrawing?.id === id) cancelPathDrawing()
        testSpells = testSpells.filter(spell => spell !== id)
        history.replaceState(history.state, '', loadoutUrl(testCharacter, testSpells))
        updateSlots()
        const next = slots[Math.min(index, slots.length - 1)]?.remove ?? openLoadout
        next.focus()
      })
      const card = document.createElement('div')
      card.className = 'test-spell-slot'
      card.append(slot.control, remove)
      slots.push({ ...slot, remove })
      return card
    }))
  }

  function updateControl({ id, control, status, hotkey }: ReturnType<typeof makeControl>, equipped = false) {
    const remaining = game.abilityBook.cooldown(id)
    const bank = bankFor(id)
    const loading = !preparedSpells.has(id)
    control.disabled = (!equipped && loading) || !game.canUseAbility(id)
    const boosted = isLinearExtSpell(id) && view.isLinearExtBoostActive(id)
    setText(status, loading ? equipped ? 'Prepare spell' : 'Loading…' : remaining > 0 ? remaining.toFixed(1) + 's'
      : isDrawnSpell(id) ? pathDrawing?.id === id
        ? pathDrawing.mode === 'armed' ? 'Drag on the ground' : 'Drawing…'
        : hotkey ? 'Hold ' + hotkey + ' to draw' : 'Click, then drag'
      : boosted ? 'Active' : abilities[id].aim === 'self' ? 'Self-buff' : abilities[id].aim === 'facing' ? 'Line shot' : abilities[id].aim === 'target' ? 'Enemy target' : 'Ground target')
  }
  function announceReady(bank: LabBank) {
    const backend = isGen2Bank(bank) ? view.gen2Backend() : bank === 'path-casting' ? view.sharedPathBackend() : undefined
    game.notice = loadingBankNames[bank] + ' spells ready' + (backend ? ' on ' + backend : '') + '.'
  }

  function selectBank(bank: LabBank, spells = labSpells[bank], onReveal?: () => void, preserveCasts = false) {
    const pending = spells.filter(id => !preparedSpells.has(id))
    const changedBank = bank !== labBank
    if (changedBank) cancelPathDrawing()
    const usesSeparateEffects = (value: LabBank) => isGen2Bank(value) || value === 'linear-ext' || value === 'path-casting'
    if (!preserveCasts && (pending.length || changedBank && (usesSeparateEffects(bank) || usesSeparateEffects(labBank)))) {
      for (const cast of game.abilityBook.casts) game.abilityBook.finish(cast)
    }
    labBank = bank
    setText(activeBank, loadingBankNames[bank])
    for (const { bank: name, control } of banks) control.setAttribute('aria-pressed', String(bank === name))
    bar.classList.toggle('extended', bank !== 'combat')
    for (const { id, control } of controls) control.hidden = bankFor(id) !== bank
    view.setGen2Active(isGen2Bank(bank) ? bank : undefined)
    view.setLinearExtActive(bank === 'linear-ext', preserveCasts)
    loadingRequest = undefined
    afterReveal = undefined
    retryPreparation = undefined
    if (!pending.length) {
      if (bank !== 'combat' && changedBank && !loadout) announceReady(bank)
      return
    }
    const request = {}
    loadingRequest = request
    if (loadout) retryPreparation = () => selectBank(bank, spells, onReveal, preserveCasts)
    delete bankProgress[bank]
    showSpellLoading(bank)
    const onProgress = (loaded: number, total: number, stage: 'models' | 'spells' = 'spells') => {
      if (loadingRequest !== request) return
      bankProgress[bank] = { loaded, total, stage }
      updateLoadingProgress(bank)
    }
    const load = async () => {
      if (loadingRequest !== request) return
      const ids = pending.filter(id => !preparedSpells.has(id))
      if (!ids.length) return
      if (isGen2Bank(bank)) await view.loadGen2(bank, onProgress, ids)
      else if (bank === 'combat') await view.loadCombat(onProgress, ids)
      else if (bank === 'path-casting') await view.loadPathCasting(onProgress, ids)
      else if (bank === 'linear-ext') await view.loadLinearExt(onProgress, ids)
      else await view.loadCinematics(onProgress, ids)
      for (const id of ids) preparedSpells.add(id)
    }
    const prior = inFlight.get(bank)
    const task = prior ? prior.catch(() => {}).then(load) : load()
    inFlight.set(bank, task)
    task.then(() => {
      if (loadingRequest !== request) return
      loadingRequest = undefined
      afterReveal = onReveal
      if (loadout) game.notice = abilities[pending[0]].name + ' ready.'
      else announceReady(bank)
    }, error => {
      console.error(error)
      if (loadingRequest === request) showSpellLoadError(bank)
    }).finally(() => {
      if (inFlight.get(bank) === task) inFlight.delete(bank)
    })
  }
  backFromLoading.addEventListener('click', event => {
    event.preventDefault()
    selectBank('combat', loadout ? [] : undefined)
  })
  loadingRetry.addEventListener('click', event => {
    if (!retryPreparation) return
    event.preventDefault()
    retryPreparation()
  })
  for (const { bank, control } of banks) control.addEventListener('click', () => selectBank(bank))
  const dialog = html('test-loadout') as HTMLDialogElement
  const preview = createSpellPreview(dialog)
  const openLoadout = button('open-test-loadout')
  showBanks.addEventListener('click', () => {
    loadout = false
    const url = loadoutUrl(testCharacter, [])
    url.searchParams.delete('test-loadout')
    url.searchParams.set('spell-lab', 'combat')
    history.replaceState(history.state, '', url)
    updateSlots()
    selectBank('combat')
    if (!loadingRequest) bankTrigger.focus()
  })
  const characterSelect = html('test-character') as HTMLSelectElement
  const labCharacter = html('lab-character') as HTMLSelectElement
  const search = html('test-spell-search') as HTMLInputElement
  const list = html('test-spell-list')
  const form = dialog.querySelector('form')!
  const group = (label: string, options: HTMLOptionElement[]) => {
    const element = document.createElement('optgroup')
    element.label = label
    element.append(...options)
    return element
  }
  characterSelect.append(group('Presets', [...labClasses.map(name => new Option(name, name)),
    new Option('Storm Dragon', 'storm-dragon')]))
  if (roster.length) characterSelect.append(group('Saved characters', roster.map(({ id, label, snapshot }) =>
    new Option(label + (snapshot.appearance === 'storm-dragon' ? ' · Storm Dragon' : '') +
      ' · Lv. ' + levelFor(snapshot.xp) + ' ' + (snapshot.specialization ?? snapshot.className), id))))
  labCharacter.append(...Array.from(characterSelect.children, option => option.cloneNode(true)))
  labCharacter.value = testCharacter
  labCharacter.hidden = false

  function swapCharacter(character: string) {
    if (character === testCharacter) return
    configureLabCharacter(character, roster)
    resetEncounterInput()
    testCharacter = labCharacter.value = character
  }

  labCharacter.addEventListener('change', () => {
    swapCharacter(labCharacter.value)
    history.replaceState(history.state, '', loadoutUrl(testCharacter, loadout ? testSpells : [], loadout))
  })
  const spellGroups = banks.map(({ bank }) => {
    const section = document.createElement('section')
    const heading = document.createElement('h3')
    heading.textContent = loadingBankNames[bank]
    const choices = document.createElement('div')
    choices.className = 'test-spell-choices'
    const spells = labSpells[bank].map(id => {
      const { name, description } = abilities[id]
      const row = document.createElement('div')
      row.className = 'test-spell-choice'
      const label = document.createElement('label')
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.name = 'test-spell'
      input.value = id
      const copy = document.createElement('span')
      const title = document.createElement('strong')
      title.textContent = name
      const detail = document.createElement('small')
      detail.textContent = description
      copy.append(title, detail)
      label.append(input, spellIcon(id), copy)
      row.append(label)
      preview.addControl(id, row)
      choices.append(row)
      return { id, row, input, terms: [name, description, loadingBankNames[bank]].join(' ').toLowerCase() }
    })
    section.append(heading, choices)
    list.append(section)
    return { section, spells }
  })
  function filterSpells() {
    const words = search.value.toLowerCase().trim().split(/\s+/)
    for (const { section, spells } of spellGroups) {
      for (const { row, terms } of spells) row.hidden = !words.every(word => terms.includes(word))
      section.hidden = spells.every(({ row }) => row.hidden)
    }
    html('test-spell-empty').hidden = spellGroups.some(({ section }) => !section.hidden)
    list.scrollTop = 0
  }
  function updateCount() {
    const count = new FormData(form).getAll('test-spell').length
    setText(html('test-spell-count'), count + ' selected')
  }
  search.addEventListener('input', filterSpells)
  list.addEventListener('change', updateCount)
  openLoadout.hidden = false
  openLoadout.addEventListener('click', () => {
    cancelPathDrawing()
    characterSelect.value = testCharacter
    for (const { spells } of spellGroups) {
      for (const { id, input } of spells) input.checked = testSpells.includes(id)
    }
    search.value = ''
    filterSpells()
    updateCount()
    dialog.showModal()
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) search.focus({ preventScroll: true })
  })
  dialog.querySelector('button[data-close]')!.addEventListener('click', () => dialog.close())
  form.addEventListener('submit', event => {
    event.preventDefault()
    const selected = readSpells(new FormData(form).getAll('test-spell').map(String))
    const next = [...testSpells.filter(id => selected.includes(id)), ...selected.filter(id => !testSpells.includes(id))]
    swapCharacter(characterSelect.value)
    history.replaceState(history.state, '', loadoutUrl(testCharacter, next))
    testSpells = next
    if (!loadout) selectBank('combat', [])
    loadout = true
    updateSlots()
    dialog.close()
  })
  updateSlots()
  if (loadout) selectBank('combat', [])
  else selectBank(labBank)
  return {
    dialog, castFromBar,
    get loadout() { return loadout },
    get loading() { return !!loadingRequest },
    castTestShortcut(key: string, code: string) {
      if (!loadout) return false
      const id = testSpells[testShortcuts.indexOf(key.toUpperCase())]
      if (!id) return false
      castTestSpell(id, code)
      return true
    },
    reveal() {
      const focus = loadout ? showBanks : bankTrigger
      focus.focus({ preventScroll: true })
      const action = afterReveal
      afterReveal = undefined
      action?.()
    },
    update() {
      for (const item of controls) updateControl(item)
      for (const slot of slots) updateControl(slot, true)
    },
  }
}

start().catch(error => {
  console.error(error)
  if (spellLoadingVisible()) {
    showSpellLoadError(labBank)
    return
  }
  hud.end.hidden = false
  hud.endTitle.textContent = 'Unable to load Floodgate'
  hud.endMessage.textContent = 'Try a desktop browser with WebGL 2 enabled.'
  hud.retry.hidden = true
})
