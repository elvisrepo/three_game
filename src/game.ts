import { bossRoomEntry, dungeonWaterSweep, playgroundHazard, waterBossEntry, waterBossId, waterSweepTiming, type PlaygroundMap } from './playground'
import { isDrawnSpell, type DrawnSpellId } from './path-casting'
import { distance, type Point } from './navigation'
import { dungeonXp, hasGuardianClear, kits, levelFor, mastery, masteryLevel, maxXp, firstDungeonXp,
  specializationLevel, specializations, type ClassName, type Specialization } from './progression'
import { bossDungeons, cityPortal, crucibleClearSpawn, fieldCamps, fieldGuardian, inDungeon, isBossEnemy, isBossRoom, regions, sealedCrucible,
  type EnemyDefinition, type LandmarkId, type Zone } from './world'
import { guardianStrike, strikeContains, type Strike } from './guardian'
import { dragonStrike, dragonTiming, flightPosition } from './dragon'
import { beamContains, crucibleBeam, crucibleBeamWidth, crucibleBridge, crucibleDamage, crucibleFireLane, crucibleMarkRadius, crucibleTiming, inCrucibleFireLane, nearestCruciblePier } from './crucible'
import { campaignId, canEquipItem, equipmentForInventory, gearStats, isItemId, itemDefinition, lootClaimKey, rollDungeonLoot, ward, type Equipment, type GearSlot, type Inventory, type ItemId, type Loot } from './items'
import { chooseHeatLanes, heat, laneContains, type HeatLane } from './pumpworks'
import { contactDistance, deadeyeRange, direction, project, snare, travelDistance, type Projectile, type Trap } from './archery'
import { blinkLanding, frostField, heading, wildfire, type MageField } from './mage'
import { abilities, AbilityBook, type AbilityCast, type AbilityId } from './abilities'
import { labEnemyLimits, LabEnemySpells, type LabEnemyBuild } from './lab-enemy-spells'
import { stormKeys, stormPower, stormRun, stormSkills, type StormCast, type StormSkill } from './storm-dragon'
import type { Snapshot, XpRate } from './saves'

type Actor = { position: Point; hp: number; maxHp: number; facing: number; flash: number; swing: number; moving: boolean }
type LabEnemyDefinition = EnemyDefinition & { build?: LabEnemyBuild }
type Enemy = Actor & LabEnemyDefinition & {
  active: boolean
  cooldown: number; strike: Strike | null; path: Point[]; repath: number; slowed: number; stagger: number
  lastPattern?: Strike['pattern']
  burn: number; burnTicks: number; burnClock: number; rooted: number
  labSpells?: LabEnemySpells
}
export type MageEffectKind = 'arcane-cast' | 'bolt-impact' | 'mage-blink'
type StandardEffectKind = 'attack' | 'cleave' | 'burst' | 'enemy' | 'rune' | 'frost' | 'rush' | 'arcane' | 'sweep' | 'slam'
  | 'blink' | 'summon' | 'fire' | 'counter' | 'breath' | 'dragon-impact'
export type Effect = ({ kind: MageEffectKind } | { kind: StandardEffectKind | 'crucible-beam' }) & {
  center: Point; radius: number
  facing?: number
  from?: Point
  life: number; duration: number
}
const fieldClearXp = 50
export const manaRules = { maximum: 100, regeneration: 6, cost: { cleave: 15, burst: 25, mastery: 30, specialization: 35 } } as const
export const dodgeRules = { range: 3.4, duration: 0.24, cooldown: 2.5 } as const
const makeEnemy = (definition: LabEnemyDefinition): Enemy => ({
  ...definition, position: { ...definition.position }, hp: definition.maxHp, facing: 0,
  flash: 0, swing: 0, moving: false, active: false, strike: null, cooldown: 0.4, path: [],
  repath: 0, slowed: 0, stagger: 0, burn: 0, burnTicks: 0, burnClock: 0, rooted: 0,
  labSpells: definition.build?.spells.length ? new LabEnemySpells(definition.id, definition.build.spells) : undefined,
})
const labSpawnPoints: Point[] = [
  { x: 0, z: -4.5 }, { x: -7.5, z: -4.5 }, { x: 7.5, z: -4.5 }, { x: 0, z: -7.7 },
  { x: -9, z: 0 }, { x: 8.5, z: 1 }, { x: -7, z: 3 }, { x: 5, z: -7.5 },
]
export const playerMoves = {
  attack: { clip: 'Attack', impact: 0.20, duration: 0.44 },
  cleave: { clip: 'Cleave', impact: 0.25, duration: 0.55 },
  burst: { clip: 'Cast', impact: 0.28, duration: 0.49 },
  deadeye: { clip: 'Cleave', impact: 0.25, duration: 0.55 },
  'mage-cast': { clip: 'QuickCast', impact: 0, duration: 0.36 },
  channel: { clip: abilities.novaBeam.animation, impact: 0, duration: abilities.novaBeam.duration },
  'storm-beam': { clip: 'Channel', impact: 0, duration: stormSkills.q.duration },
  'storm-flight': { clip: 'Flight', impact: 0, duration: stormSkills.w.duration },
  dodge: { clip: 'Run', impact: 0, duration: dodgeRules.duration },
} as const
type PlayerMove =
  | { kind: 'attack'; target: Enemy }
  | { kind: 'cleave'; target?: Enemy }
  | { kind: 'burst'; center: Point }
  | { kind: 'deadeye'; target: Enemy }
  | { kind: 'mage-cast'; clip?: string }
  | { kind: 'channel' }
  | { kind: 'storm-beam' }
  | { kind: 'storm-flight'; origin: Point; end: Point }
  | { kind: 'dodge'; origin: Point; end: Point; evadedHit?: boolean }
type PlayerAction = PlayerMove & { elapsed: number }
export type CampaignSoundCue = 'guardian-sweep-windup' | 'guardian-rune-windup' | 'guardian-impact'
  | 'dodge-evade' | 'passage-open' | 'loot-claimed'

function walk(actor: Actor, path: Point[], travel: number) {
  while (path.length && travel > 0) {
    const next = path[0]
    const length = distance(actor.position, next)
    if (length > 0.001) {
      face(actor, next)
      actor.moving = true
    }
    if (travel >= length) {
      actor.position = { ...next }
      travel -= length
      path.shift()
    } else {
      actor.position.x += (next.x - actor.position.x) * travel / length
      actor.position.z += (next.z - actor.position.z) * travel / length
      return
    }
  }
}

function face(actor: Actor, point: Point) {
  actor.facing = Math.atan2(point.x - actor.position.x, point.z - actor.position.z)
}

export class Game {
  zone: Zone = 'city'
  className: ClassName = 'Warrior'
  appearance: Snapshot['appearance']
  xp = 0
  xpRate: XpRate = 1
  mana: number = manaRules.maximum
  dodgeCooldown = 0
  player: Actor = { position: { ...regions.city.spawn }, hp: this.kit.maxHp, maxHp: this.kit.maxHp, facing: Math.PI, flash: 0, swing: 0, moving: false }
  enemies: Enemy[] = []
  target: Enemy | null = null
  private attackMoveDestination: Point | null = null
  destination: Point | null = null
  path: Point[] = []
  effects: Effect[] = []
  projectiles: Projectile[] = []
  mageFields: MageField[] = []
  starFragments = 0
  stormCasts: StormCast[] = []
  stormCooldowns = { q: 0, w: 0, e: 0, r: 0 }
  readonly abilityBook = new AbilityBook()
  trap: Trap | null = null
  cooldowns = { attack: 0, cleave: 0, burst: 0 }
  playerAction: PlayerAction | null = null
  notice = 'Follow the Briarfields Gate to start earning XP.'
  phase: 'fighting' | 'defeated' | 'cleared' = 'fighting'
  pendingLandmark: Exclude<LandmarkId, 'portal' | 'return-portal'> | null = null
  specializationOpen = false
  portalOpen = false
  dungeonClears = 0
  pumpworksClears = 0
  heroicClears = 0
  dragonClears = 0
  crucibleClears = 0
  specialization: Specialization | null = null
  specializationCooldown = 0
  riposteHealth = 0
  private riposteTime = 0
  private counterReady = false
  heatLanes: HeatLane[] = []
  heatRemaining = 0
  crucibleSeal: { center: Point; remaining: number; nextPulse: number; source?: Enemy } | null = null
  private crucibleFireTime = 0
  private crucibleFirePulse = 0
  private crucibleArenaEntered = false
  masteryCooldown = 0
  private heatTick = 0
  private heatSource?: Enemy
  private wardenWaves = 0
  inventory: Inventory = {}
  characterId = campaignId()
  pendingLootClaims: Loot[] = []
  equipment: Equipment = {}
  private labStartingEquipment: Equipment = {}
  private labEnemies: LabEnemyDefinition[] = regions.yard.enemies
  private labSlow = 0
  private labRoot = 0
  unclaimedLoot: Loot[] = []
  gearRevision = 0
  trinketCooldown = 0
  wardHealth = 0
  wardRemaining = 0
  private chaseRefresh = 0
  private retreatHold = 0
  private playgroundClock = -1
  private playgroundDamageCooldown = 0
  private waterSweepClock = -1
  private waterSweepHit = false
  private waterBossStarted = false
  private guardianSequence = 0
  private defeatedField = new Set<string>()

  get crucibleGateClosed() {
    return this.zone === 'crucible' && this.enemies.some(enemy => enemy.kind === 'demon' && enemy.hp > 0)
  }
  get crucibleFireAge() {
    if (!this.crucibleGateClosed || this.phase !== 'fighting' || this.crucibleFireTime <= 0) return
    if (this.crucibleFireTime < crucibleFireLane.warning + crucibleFireLane.burn) return this.crucibleFireTime
  }
  get waterGateClosed() {
    return this.playground?.kind === 'water-dungeon' && this.enemies.some(enemy => enemy.id !== waterBossId && enemy.hp > 0)
  }
  get waterSweep() {
    if (this.playground?.kind !== 'water-dungeon' || this.phase !== 'fighting') return
    if (!this.waterGateClosed && !this.waterBossStarted) return
    return dungeonWaterSweep(this.waterSweepClock, this.waterBossStarted)
  }
  get region() {
    if (this.playground?.kind === 'water-dungeon' && this.waterGateClosed) return this.playground.sealedRegion
    return this.playground?.region ?? (this.crucibleGateClosed ? sealedCrucible : regions[this.zone])
  }
  get playgroundLane() {
    if (this.playground?.kind !== 'combat' || this.phase !== 'fighting') return
    return playgroundHazard(this.playground.element, this.playgroundClock, this.playground.bossHalfWidth)
  }
  get lootAtChest() {
    if (this.zone === 'field') return this.unclaimedLoot[0]
    if (this.zone === 'crucible' && this.phase === 'cleared') return this.unclaimedLoot.find(reward => reward.dungeon === 'crucible')
    if (!isBossRoom(this.zone) || this.phase !== 'cleared') return undefined
    const dungeon = bossDungeons[this.zone]
    return this.unclaimedLoot.find(reward => reward.clear === this.dungeonClears && reward.dungeon === dungeon)
  }
  get landmarks() {
    if (this.spellLab || this.playground) return []
    return this.region.landmarks.filter(site => {
      if (site.id === 'loot') return !!this.lootAtChest
      if (site.id === 'return-portal') return this.phase === 'cleared'
      if (site.id === 'city' && this.zone === 'crucible') return this.phase !== 'cleared'
      return true
    })
  }
  private get fieldClearedBefore() { return this.defeatedField.size === regions.field.enemies.length }
  get fieldObjective() {
    if (this.phase === 'cleared') return this.lootAtChest
      ? 'Briarfields clear. Collect your reward from the chest or Inventory.'
      : 'Briarfields clear. Return to Floodgate City or restart the encounter.'
    const campIndex = fieldCamps.findIndex(camp => this.enemies.some(enemy =>
      enemy.hp > 0 && camp.enemies.some(member => member.id === enemy.id)))
    return campIndex < 0 ? 'Stone Guardian · Dodge the hammer sweep and rune circles, then attack during recovery.'
      : (campIndex + 1) + ' / ' + fieldCamps.length + ' · ' + fieldCamps[campIndex].hint
  }
  get kit() { return kits[this.className] }
  get hasStormKit() { return this.appearance === 'storm-dragon' }
  get stormPower() { return stormPower(this.starFragments) }
  private get stormAnchored() { return this.playerAction?.kind === 'storm-beam' || this.playerAction?.kind === 'storm-flight' }
  get level() { return levelFor(this.xp) }
  get canSpecialize() { return this.level >= specializationLevel && !this.specialization }
  get specializationSkill() { return this.specialization && specializations[this.specialization] }
  get canUseSpecialization() {
    return !this.hasStormKit && !!this.specialization && this.zone !== 'city' && this.phase === 'fighting'
      && this.specializationCooldown === 0 && !this.dodging && this.mana >= manaRules.cost.specialization
  }
  get masterySkill() { return this.level < masteryLevel ? null : mastery[this.className] }
  get canUseMastery() {
    return !this.hasStormKit && !!this.masterySkill && this.zone !== 'city' && this.phase === 'fighting'
      && this.masteryCooldown === 0 && !this.dodging && this.mana >= manaRules.cost.mastery
  }
  get dodging() { return this.playerAction?.kind === 'dodge' }
  get canDodge() {
    return this.player.hp > 0 && !this.specializationOpen && !this.portalOpen && !this.dodging
      && this.playerAction?.kind !== 'storm-flight' && this.dodgeCooldown === 0
  }
  get gearBonuses() { return gearStats(this.equipment) }

  constructor(readonly spellLab = false, private readonly playCue?: (cue: CampaignSoundCue) => void, private readonly crucibleClass?: ClassName,
    readonly playground?: PlaygroundMap & { className: ClassName; stormDragon?: boolean }) {
    if (playground) {
      this.className = playground.className
      if (playground.stormDragon) this.appearance = 'storm-dragon'
      this.xp = firstDungeonXp
      this.player.maxHp = this.kit.maxHp
      this.enter('yard')
      return
    }
    if (crucibleClass) {
      this.className = crucibleClass
      this.xp = firstDungeonXp
      this.player.maxHp = this.kit.maxHp
      this.enter('crucible')
      return
    }
    if (!spellLab) return
    this.configureLabCharacter('Mage')
  }

  configureLabCharacter(character: ClassName | Pick<Snapshot, 'className' | 'xp' | 'specialization' | 'equipment' | 'appearance'>) {
    if (!this.spellLab) return
    const build = typeof character === 'string' ? undefined : character
    this.className = typeof character === 'string' ? character : character.className
    this.appearance = build?.appearance
    this.xp = build?.xp ?? 0
    this.specialization = build?.specialization ?? null
    this.labStartingEquipment = { ...build?.equipment }
    this.equipment = { ...this.labStartingEquipment }
    this.gearRevision++
    this.player.maxHp = this.kit.maxHp
    this.enter('yard')
  }

  get usesCampaignSaves() { return !this.spellLab && !this.crucibleClass && !this.playground }

  get labLineup() { return this.labEnemies.map(enemy => enemy.name) }
  get labRoster() { return this.labEnemies.map(({ name, maxHp, build }) => ({ name, maxHp, build })) }
  get usesCustomLabEnemies() { return this.spellLab && this.labEnemies !== regions.yard.enemies }
  get labGen2Casts() {
    return this.enemies.flatMap(enemy => {
      const cast = enemy.labSpells?.gen2Cast
      return cast ? [cast] : []
    })
  }

  finishLabGen2(cast: AbilityCast) {
    this.enemies.find(enemy => enemy.id === cast.casterId)?.labSpells?.finishGen2(cast)
  }

  addLabEnemy(definition: EnemyDefinition, count = 1, stats?: LabEnemyBuild & { hp: number }) {
    if (!this.spellLab) return 'Enemy spawning is available in Spell Lab.'
    if (!Number.isInteger(count) || count < 1 || count + this.labEnemies.length > labSpawnPoints.length) {
      return 'The yard holds up to eight enemies. Choose a smaller group or clear the yard.'
    }
    if (isBossEnemy(definition.kind) && (count > 1 || this.labEnemies.some(enemy => isBossEnemy(enemy.kind)))) {
      return 'The yard supports one boss at a time.'
    }
    const valid = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max
    if (stats && (!valid(stats.hp, 1, labEnemyLimits.hp) || !valid(stats.armor, 0, labEnemyLimits.armor)
      || !valid(stats.damagePercent, 0, labEnemyLimits.damagePercent) || stats.spells.length > labEnemyLimits.spells
      || stats.spells.some(id => !Object.hasOwn(abilities, id)))) return 'Enter valid stats and spells before spawning.'
    const build = stats && { armor: stats.armor, damagePercent: stats.damagePercent,
      nativeAttacks: stats.nativeAttacks, spells: [...new Set(stats.spells)] }
    const lineup = [...this.labEnemies]
    const points = labSpawnPoints.map(point => this.region.navigation.walkablePoint(point))
    for (let i = 0; i < count; i++) {
      const position = points.find(point => lineup.every(enemy => distance(point, enemy.position) > 1.2))
      if (!position) return 'There are too few open spawn points for that group.'
      lineup.push({ ...definition, id: 'lab-' + lineup.length, position, xp: 0, maxHp: stats?.hp ?? definition.maxHp, build })
    }
    this.labEnemies = lineup
    return null
  }

  setDefaultLabEnemies(useDefaults: boolean) {
    if (this.spellLab) this.labEnemies = useDefaults ? regions.yard.enemies : []
  }

  equipLabItem(item: ItemId) {
    if (this.spellLab) this.wearItem(item)
  }

  restoreLabGear() {
    if (!this.spellLab) return
    if (this.equipment.trinket !== this.labStartingEquipment.trinket) this.unequip('trinket')
    this.equipment = { ...this.labStartingEquipment }
    this.gearRevision++
  }

  canUseAbility(id: AbilityId) {
    return !this.dodging && !this.stormAnchored && this.zone !== 'city' && (this.phase === 'fighting' || this.spellLab && this.phase === 'cleared')
      && this.abilityBook.cooldown(id) === 0
  }

  useAbility(id: AbilityId, cursor?: Point, targetId?: string) {
    if (!this.canUseAbility(id)) return false
    const skill = abilities[id]
    if (skill.shape === 'drawn-path') return false
    if ((skill.shape === 'cinematic' || skill.shape === 'gen2' || skill.shape === 'linear-ext') && !this.spellLab) return false
    if (skill.aim === 'self') {
      if (!this.abilityBook.cast(id, this.player.position, this.player.facing, undefined, this.abilityWorld)) return false
      this.notice = skill.name + '.'
      return true
    }
    this.stopChannel()
    if (this.spellLab) {
      this.stopPlayerMovement()
      if (cursor && distance(this.player.position, cursor) > 0.08) face(this.player, cursor)
    }
    if (!this.abilityBook.cast(id, this.player.position, this.player.facing, cursor, this.abilityWorld, targetId)) return false
    this.notice = skill.name + '.'
    if (skill.shape === 'beam') {
      this.stopPlayerMovement()
      this.playerAction = { kind: 'channel', elapsed: 0 }
    } else this.beginMageCast(skill.animation)
    return true
  }

  beginDrawnSpell(id: DrawnSpellId) {
    if (!this.spellLab || !this.canUseAbility(id)) return false
    this.stopChannel()
    this.stopPlayerMovement()
    return true
  }

  useDrawnSpell(id: DrawnSpellId, stroke: readonly Point[]) {
    if (!this.spellLab || !this.canUseAbility(id)) return false
    const cast = this.abilityBook.castDrawnSpell(id, this.player.position, stroke, this.abilityWorld)
    if (!cast || !cast.path) return false
    face(this.player, cast.path[1])
    this.beginMageCast(abilities[id].animation)
    this.notice = abilities[id].name + '.'
    return true
  }

  get drawnSpellCasts() {
    const player = this.abilityBook.casts.filter(cast => isDrawnSpell(cast.id))
    const hostile = this.enemies.flatMap(enemy =>
      enemy.hp ? enemy.labSpells?.book.casts.filter(cast => isDrawnSpell(cast.id)) ?? [] : [])
    return [...player, ...hostile]
  }

  impactDrawnSpell(cast: Parameters<AbilityBook['impactDrawnSpell']>[0]) {
    if (!this.spellLab) return
    if (!cast.casterId) {
      this.abilityBook.impactDrawnSpell(cast, this.abilityWorld)
      return
    }
    const source = this.enemies.find(enemy => enemy.id === cast.casterId && enemy.hp)
    source?.labSpells?.book.impactDrawnSpell(cast, this.labSpellWorld(source))
  }

  finishLabSpell(cast: Parameters<AbilityBook['finish']>[0]) {
    const book = cast.casterId
      ? this.enemies.find(enemy => enemy.id === cast.casterId)?.labSpells?.book
      : this.abilityBook
    book?.finish(cast)
  }

  hitCinematicTarget(enemy: Game['enemies'][number]) {
    if (this.spellLab && this.enemies.includes(enemy) && enemy.hp) this.hurtEnemy(enemy, enemy.hp, false, true)
  }

  private stopChannel() {
    if (!this.abilityBook.channeling) return
    this.abilityBook.interruptChannel()
    if (this.playerAction?.kind === 'channel') this.playerAction = null
  }

  private readonly abilityWorld: Parameters<AbilityBook['cast']>[4] = {
    clearShot: (from, to) => this.region.navigation.clearShot(from, to),
    walkablePoint: point => this.region.navigation.walkablePoint(point),
    enemies: () => this.enemies.map(enemy => ({ id: enemy.id, hp: enemy.hp, position: enemy.position,
      radius: isBossEnemy(enemy.kind) ? 0.85 : 0.3 })),
    hit: (id, damage, status) => {
      const enemy = this.enemies.find(unit => unit.id === id)
      if (!enemy?.hp) return
      this.hurtEnemy(enemy, damage + this.damageBonus(true))
      if (!enemy.hp || !status) return
      enemy.slowed = Math.max(enemy.slowed, status.slow ?? 0)
      if (!isBossEnemy(enemy.kind)) enemy.rooted = Math.max(enemy.rooted, status.root ?? 0)
    },
  }
  get trinketSkill() { return this.equipment.trinket && itemDefinition(this.equipment.trinket).skill }
  private get passive() { return this.equipment.trinket && itemDefinition(this.equipment.trinket).passive }
  get canUseTrinket() {
    return !!this.trinketSkill && this.zone !== 'city' && this.phase === 'fighting' && this.trinketCooldown === 0 && !this.dodging
  }
  get defeats() {
    if (this.zone === 'field') {
      const campsLeft = this.enemies.filter(enemy => enemy.kind !== 'guardian' && enemy.hp > 0).length
      return this.region.enemies.length - campsLeft + Number(this.phase === 'cleared')
    }
    return this.enemies.length ? this.enemies.filter(enemy => !enemy.hp).length
      : this.phase === 'cleared' ? this.region.enemies.length : 0
  }

  get encounterSize() {
    if (this.spellLab) return this.enemies.length
    return this.zone === 'field' ? this.region.enemies.length + 1 : Math.max(this.region.enemies.length, this.enemies.length)
  }

  snapshot(): Snapshot {
    const zone = this.phase === 'defeated' && this.zone !== 'crucible' && !inDungeon(this.zone) ? 'city' : this.zone
    return { version: 5, characterId: this.characterId, ...(this.appearance ? { appearance: this.appearance } : {}),
      zone, className: this.className, xp: this.xp, fieldDefeats: [...this.defeatedField],
      roomCleared: (zone === 'crucible' || inDungeon(zone)) && this.phase === 'cleared', dungeonClears: this.dungeonClears,
      pumpworksClears: this.pumpworksClears, heroicClears: this.heroicClears, dragonClears: this.dragonClears, crucibleClears: this.crucibleClears, specialization: this.specialization,
      inventory: { ...this.inventory }, equipment: { ...this.equipment },
      unclaimedLoot: this.unclaimedLoot.map(reward => ({ ...reward })) }
  }

  restore(snapshot: Snapshot) {
    this.starFragments = 0
    if (snapshot.characterId) this.characterId = snapshot.characterId
    this.pendingLootClaims = []
    this.className = snapshot.className
    this.appearance = snapshot.appearance
    this.xp = snapshot.xp
    this.defeatedField = new Set(snapshot.fieldDefeats)
    this.dungeonClears = snapshot.dungeonClears
    this.pumpworksClears = snapshot.pumpworksClears
    this.heroicClears = snapshot.heroicClears
    this.dragonClears = snapshot.dragonClears
    this.crucibleClears = snapshot.crucibleClears
    this.specialization = snapshot.specialization
    this.inventory = { ...snapshot.inventory }
    this.equipment = { ...snapshot.equipment }
    this.unclaimedLoot = snapshot.unclaimedLoot.map(reward => ({ ...reward }))
    this.gearRevision++
    this.player.maxHp = this.kit.maxHp
    const zone = snapshot.zone === 'field' ? 'field'
      : snapshot.zone === 'crucible' && hasGuardianClear(snapshot) ? 'crucible' : 'city'
    this.enter(zone, zone === 'crucible' && snapshot.roomCleared)
    this.player.position = { ...(zone === 'crucible' && snapshot.roomCleared ? crucibleClearSpawn : this.region.spawn) }
  }

  claimLoot(clear: number) {
    const reward = this.unclaimedLoot.find(drop => drop.clear === clear)
    if (!reward) return false
    const count = this.inventory[reward.item] ?? 0
    this.inventory[reward.item] = count + 1
    this.pendingLootClaims.push(reward)
    this.unclaimedLoot = this.unclaimedLoot.filter(drop => drop !== reward)
    this.gearRevision++
    this.notice = 'Collected ' + itemDefinition(reward.item).name + '. Open Inventory to equip it.'
    this.playCue?.('loot-claimed')
    return true
  }

  syncBackpack(inventory: Inventory, claimed: ReadonlySet<string>) {
    this.pendingLootClaims = this.pendingLootClaims.filter(reward => !claimed.has(lootClaimKey(reward)))
    const owned = { ...inventory }
    for (const reward of this.pendingLootClaims) owned[reward.item] = (owned[reward.item] ?? 0) + 1
    const inventoryChanged = Object.keys(owned).length !== Object.keys(this.inventory).length
      || Object.entries(owned).some(([id, count]) => isItemId(id) && this.inventory[id] !== count)
    const rewards = this.unclaimedLoot.filter(reward => !claimed.has(lootClaimKey(reward)))
    if (!inventoryChanged && rewards.length === this.unclaimedLoot.length) return
    const equipment = equipmentForInventory(this.equipment, owned)
    if (this.equipment.trinket && !equipment.trinket) this.unequip('trinket')
    this.inventory = owned
    this.equipment = equipment
    this.unclaimedLoot = rewards
    this.gearRevision++
  }

  equip(id: ItemId) {
    if (this.inventory[id]) this.wearItem(id)
  }

  private wearItem(id: ItemId) {
    const { slot } = itemDefinition(id)
    if (this.equipment[slot] === id || !canEquipItem(this.className, id)) return
    if (slot === 'trinket') this.wardHealth = this.wardRemaining = 0
    this.equipment[slot] = id
    this.gearRevision++
  }

  unequip(slot: GearSlot) {
    if (!this.equipment[slot]) return
    if (slot === 'trinket') this.wardHealth = this.wardRemaining = 0
    delete this.equipment[slot]
    this.gearRevision++
  }

  useTrinket() {
    if (!this.canUseTrinket) return
    this.wardHealth = ward.capacity
    this.wardRemaining = ward.duration
    this.trinketCooldown = ward.cooldown
    this.notice = 'Tide Ward will absorb up to ' + ward.capacity + ' damage.'
  }

  specialize(choice: Specialization) {
    if (!this.specializationOpen || !this.canSpecialize || specializations[choice].className !== this.className) return
    this.specialization = choice
    this.closeSpecialization()
    this.notice = 'Learned ' + specializations[choice].skill + '.'
      + (this.pumpworksClears ? ' The Heroic Furnace is open.' : '')
  }

  useSpecialization(point?: Point, hovered = this.target) {
    const skill = this.specializationSkill
    if (!skill || !this.canUseSpecialization) return false
    if (this.specialization === 'Warden') {
      if (!point || !this.canPlaceSnare(point)) {
        this.notice = 'Choose open ground within Snare Trap range.'
        return false
      }
      this.trap = { center: { ...point }, remaining: snare.duration }
    }
    if (this.specialization === 'Marksman') {
      const target = hovered
      if (!target || !this.reachableEnemy(target, deadeyeRange)) {
        this.notice = 'Aim Deadeye at a visible enemy in range.'
        return false
      }
      face(this.player, target.position)
      this.playerAction = { kind: 'deadeye', target, elapsed: 0 }
    }
    this.specializationCooldown = skill.cooldown
    this.mana -= manaRules.cost.specialization
    this.notice = skill.skill + '.'
    if (this.className === 'Archer') return true
    if (this.specialization === 'Pyromancer') {
      this.placeMageField('wildfire', point)
      return true
    }
    if (this.specialization === 'Vanguard') {
      this.riposteHealth = 48
      this.riposteTime = 4
      this.counterReady = true
      return true
    }
    const melee = this.specialization === 'Berserker'
    const target = !melee && hovered && this.reachableEnemy(hovered, 8.5) ? hovered : null
    const center = target?.position ?? this.player.position
    const radius = melee ? 3.35 : 3.1
    this.effect(center, radius, melee ? 'slam' : 'frost')
    for (const enemy of this.enemies) {
      if (!enemy.hp || distance(center, enemy.position) > radius
        || !this.region.navigation.clearLine(center, enemy.position)) continue
      if (melee) {
        const missing = 1 - this.player.hp / this.player.maxHp
        this.hurtEnemy(enemy, Math.round(45 + missing * 65) + this.damageBonus(false))
      } else {
        this.hurtEnemy(enemy, 43 + this.damageBonus(true))
        enemy.slowed = Math.max(enemy.slowed, 4)
        if (!isBossEnemy(enemy.kind)) {
          enemy.strike = null
          enemy.stagger = 1.6
        }
      }
    }
    return true
  }

  canPlaceSnare(point: Point) {
    return distance(this.player.position, point) <= snare.range
      && distance(point, this.region.navigation.walkablePoint(point)) < 0.05
      && this.region.navigation.clearLine(this.player.position, point)
  }

  useMastery(point?: Point) {
    if (!this.canUseMastery) return false
    const origin = { ...this.player.position }
    if (this.className === 'Archer') {
      const away = this.target ? direction(this.target.position, origin) : null
      const vector = away ?? { x: -Math.sin(this.player.facing), z: -Math.cos(this.player.facing) }
      const { walkablePoint, clearLine } = this.region.navigation
      for (let length = mastery.Archer.range; length >= 0.45; length -= 0.25) {
        const end = project(origin, vector, length)
        if (distance(end, walkablePoint(end)) > 0.03 || !clearLine(origin, end)) continue
        this.masteryCooldown = mastery.Archer.cooldown
        this.mana -= manaRules.cost.mastery
        this.cancelBasicWindup()
        this.player.position = end
        this.pendingLandmark = null
        this.destination = null
        this.path = []
        this.retreatHold = 0.7
        this.chaseRefresh = 0
        this.effect(end, 0.55, 'rush', origin)
        this.notice = 'Backstep.'
        return true
      }
      this.notice = 'There is no room to Backstep.'
      return false
    }
    if (this.className === 'Mage') {
      const landing = this.blinkAim(point)
      if (!landing) {
        this.notice = 'There is no open ground in that direction.'
        return false
      }
      this.masteryCooldown = mastery.Mage.cooldown
      this.mana -= manaRules.cost.mastery
      this.turnToward(landing)
      this.player.position = landing
      this.beginMageCast()
      this.effect(landing, 1.18, 'mage-blink', origin)
      this.notice = 'Blink.'
      return true
    }
    this.masteryCooldown = mastery.Warrior.cooldown
    this.mana -= manaRules.cost.mastery
    this.effect(origin, mastery.Warrior.radius, 'slam')
    this.notice = 'Seismic Slam.'
    for (const enemy of this.enemies) {
      if (!this.reachableEnemy(enemy, mastery.Warrior.radius)) continue
      if (!isBossEnemy(enemy.kind)) {
        enemy.strike = null
        enemy.stagger = 1.5
      }
      this.hurtEnemy(enemy, mastery.Warrior.damage + this.damageBonus(false))
    }
    return true
  }

  approach(id: LandmarkId) {
    if (!this.player.hp || this.specializationOpen || this.portalOpen || this.dodging) return
    const landmark = this.landmarks.find(item => item.id === id)
    if (!landmark) return
    if (id === 'portal') {
      this.openPortal()
      return
    }
    if (id === 'return-portal') {
      this.enter('city')
      this.effect(this.player.position, 1.45, 'blink')
      return
    }
    const locked = this.landmarkLock(id)
    if (locked) {
      this.notice = locked
      return
    }
    this.move(landmark.position)
    this.pendingLandmark = id
  }

  landmarkLock(id: LandmarkId) {
    if ((id === 'cistern' || id === 'guardian' || id === 'furnace' || id === 'roost') && this.phase !== 'cleared') return 'Clear this room to open the passage.'
    return null
  }

  openPortal() {
    if (this.zone !== 'city' || !this.player.hp || this.specializationOpen || this.portalOpen || this.dodging) return
    this.path = []
    this.destination = null
    this.pendingLandmark = null
    this.portalOpen = true
  }

  closePortal() { this.portalOpen = false }

  get crucibleUnlocked() { return hasGuardianClear(this) }

  enterCrucible() {
    if (!this.portalOpen || this.zone !== 'city' || !this.player.hp || !this.usesCampaignSaves || !this.crucibleUnlocked) return false
    this.enter('crucible')
    this.effect(this.player.position, 1.45, 'blink')
    return true
  }

  get crucibleObjective() {
    if (this.phase === 'cleared') return this.lootAtChest
      ? 'Veyr defeated. Collect his loot and use the portal to return to Floodgate City.'
      : 'Veyr defeated. Use the portal to return to Floodgate City.'
    if (this.crucibleGateClosed) return this.region.subtitle
    return this.crucibleArenaEntered ? 'Defeat Veyr, the Crucible Mage.' : 'Cross the lava bridge to reach Veyr.'
  }

  openSpecialization() {
    if (!this.usesCampaignSaves || this.zone !== 'city' || !this.canSpecialize || !this.player.hp
      || this.portalOpen || this.dodging) return
    this.path = []
    this.destination = null
    this.pendingLandmark = null
    this.specializationOpen = true
  }

  closeSpecialization() { this.specializationOpen = false }

  returnToSpawn() {
    if (this.zone === 'crucible') {
      this.enter('crucible')
      return
    }
    if (this.spellLab || this.playground) {
      this.enter('yard')
      return
    }
    this.enter(this.phase === 'defeated' && !inDungeon(this.zone) ? 'city' : this.zone,
      isBossRoom(this.zone) && this.phase === 'cleared')
  }

  private enter(zone: Zone, roomCleared = false) {
    const previous = this.zone
    if (this.spellLab || this.playground || stormRun(zone) !== stormRun(previous)) this.starFragments = 0
    this.stormCasts = []
    this.stormCooldowns = { q: 0, w: 0, e: 0, r: 0 }
    const arriving = this.phase !== 'defeated' && previous !== zone
    this.zone = zone
    const spawn = zone === 'city' && arriving
      ? previous === 'field' ? { x: 0, z: -6.5 }
        : previous === 'crucible' ? { x: cityPortal.x + 2.15, z: cityPortal.z } : { x: 7.3, z: 5.6 }
      : this.region.spawn
    Object.assign(this.player, { position: { ...spawn }, hp: this.player.maxHp, facing: Math.PI, flash: 0, swing: 0, moving: false })
    this.mana = manaRules.maximum
    this.dodgeCooldown = 0
    this.labSlow = this.labRoot = 0
    const resumeFirstFieldClear = zone === 'field' && !this.fieldClearedBefore
    this.enemies = (this.spellLab && zone === 'yard' ? this.labEnemies : this.region.enemies)
      .filter(enemy => !roomCleared && (!resumeFirstFieldClear || !this.defeatedField.has(enemy.id)))
      .map(makeEnemy)
    this.phase = roomCleared ? 'cleared' : 'fighting'
    this.playgroundClock = -1
    this.playgroundDamageCooldown = 0
    this.waterSweepClock = -1
    this.waterSweepHit = this.waterBossStarted = false
    this.guardianSequence = 0
    this.wardenWaves = 0
    this.heatLanes = []
    this.heatSource = undefined
    this.crucibleSeal = null
    this.crucibleArenaEntered = false
    this.crucibleFireTime = this.crucibleFirePulse = 0
    this.heatRemaining = this.heatTick = this.masteryCooldown = 0
    this.specializationCooldown = this.riposteTime = this.riposteHealth = 0
    this.counterReady = false
    this.pendingLandmark = null
    this.specializationOpen = false
    this.portalOpen = false
    this.target = null
    this.attackMoveDestination = null
    this.destination = null
    this.path = []
    this.effects = []
    this.projectiles = []
    this.mageFields = []
    this.abilityBook.clear()
    this.trap = null
    this.retreatHold = 0
    this.playerAction = null
    this.cooldowns = { attack: 0, cleave: 0, burst: 0 }
    this.trinketCooldown = this.wardRemaining = this.wardHealth = 0
    this.notice = zone === 'city'
      ? this.canSpecialize ? 'Open Specialization to choose an advanced skill.' : 'Follow the Briarfields Gate north.'
      : zone === 'field' ? this.phase === 'cleared' ? 'The Briarfields are clear.' : 'Follow the trail between the campfires.'
        : zone === 'crucible' && roomCleared ? 'Veyr falls. The Sunken Crucible is clear.'
        : roomCleared ? (isBossRoom(zone) ? this.lootAtChest
          ? 'Dungeon cleared. Collect the chest.' : 'Dungeon cleared. Return to Floodgate City.'
          : 'Passage opened. Continue through the north gate.')
            : this.playground || inDungeon(zone) || zone === 'crucible' ? this.region.subtitle : 'Approach an enemy to begin.'
  }

  move(point: Point) {
    if (!this.player.hp || this.specializationOpen || this.portalOpen || this.dodging || this.stormAnchored) return false
    this.stopChannel()
    this.cancelBasicWindup()
    this.pendingLandmark = null
    this.target = null
    this.attackMoveDestination = null
    this.destination = this.region.navigation.walkablePoint(point)
    this.path = this.region.navigation.findPath(this.player.position, this.destination)
    return true
  }

  attackMove(point: Point) {
    if (this.move(point)) this.attackMoveDestination = this.destination
  }

  dodge(point?: Point) {
    if (!this.canDodge) return false
    const origin = { ...this.player.position }
    const vector = (point && direction(origin, point)) || heading(this.player.facing)
    const { clearLine, walkablePoint } = this.region.navigation
    const length = travelDistance({ position: origin, direction: vector }, dodgeRules.range,
      (from, to) => distance(to, walkablePoint(to)) < 0.001 && clearLine(from, to))
    if (length < 0.35) {
      this.notice = 'There is no room to dodge in that direction.'
      return false
    }
    const end = project(origin, vector, length)
    this.stopChannel()
    this.stopPlayerMovement()
    face(this.player, end)
    this.playerAction = { kind: 'dodge', elapsed: 0, origin, end }
    this.dodgeCooldown = dodgeRules.cooldown
    this.effect(end, 0.52, 'rush', origin)
    this.notice = 'Dodge.'
    return true
  }

  turnToward(point: Point) {
    if (!this.player.hp || this.specializationOpen || this.portalOpen || distance(this.player.position, point) < 0.08) return
    this.stopChannel()
    this.cancelBasicWindup()
    this.stopPlayerMovement()
    face(this.player, point)
  }

  private stopPlayerMovement() {
    this.target = null
    this.attackMoveDestination = null
    this.pendingLandmark = null
    this.path = []
    this.destination = null
    this.player.moving = false
  }

  select(enemy: Enemy) {
    if (!this.player.hp || !enemy.hp || this.dodging || this.stormAnchored || this.specializationOpen || this.portalOpen) return
    this.attackMoveDestination = null
    this.targetEnemy(enemy)
  }

  private targetEnemy(enemy: Enemy) {
    this.stopChannel()
    this.pendingLandmark = null
    if (enemy !== this.target) this.cancelBasicWindup()
    this.target = enemy
    enemy.active = true
    this.destination = null
    this.path = []
    this.chaseRefresh = 0
    this.retreatHold = 0
  }

  castCleave(point?: Point, hovered = this.target) {
    if (!this.canCast('cleave')) return false
    if (this.className === 'Mage') {
      const skill = this.kit.cleave
      if (point && distance(this.player.position, point) > 0.08) face(this.player, point)
      this.cooldowns.cleave = skill.cooldown
      this.mana -= manaRules.cost.cleave
      this.beginMageCast()
      this.projectiles.push({
        kind: 'arcane', speed: 22, position: { ...this.player.position }, direction: heading(this.player.facing),
        remaining: skill.range!, radius: skill.radius, damage: skill.damage + this.damageBonus(true),
        pierce: false, slow: 0, hit: new Set(),
      })
      return true
    }
    const targeted = this.className === 'Archer'
    const target = targeted ? hovered : null
    if (targeted && (!target || !this.reachableEnemy(target, this.kit.cleave.range!))) {
      this.notice = 'Aim ' + this.kit.cleave.name + ' at a visible enemy in range.'
      return false
    }
    if (target) face(this.player, target.position)
    this.cooldowns.cleave = this.kit.cleave.cooldown
    this.mana -= manaRules.cost.cleave
    this.playerAction = { kind: 'cleave', elapsed: 0, target: target ?? undefined }
    return true
  }

  castBurst(point?: Point) {
    if (!this.canCast('burst')) return false
    if (this.className === 'Mage') {
      this.cooldowns.burst = this.kit.burst.cooldown
      this.mana -= manaRules.cost.burst
      this.placeMageField('frost', point)
      return true
    }
    if (!point || !this.canAimAt(point)) {
      this.notice = this.className === 'Warrior' ? 'Choose a clear route within rush range.' : 'That location is out of range.'
      return false
    }
    this.cooldowns.burst = this.kit.burst.cooldown
    this.mana -= manaRules.cost.burst
    face(this.player, point)
    this.playerAction = { kind: 'burst', center: { ...point }, elapsed: 0 }
    return true
  }

  canCast(skill: 'cleave' | 'burst') {
    const action = this.playerAction
    return !this.hasStormKit && this.zone !== 'city' && this.phase === 'fighting' && this.cooldowns[skill] === 0
      && !this.dodging && this.mana >= manaRules.cost[skill]
      && (!action || action.kind === 'attack' || action.elapsed >= playerMoves[action.kind].impact)
  }

  canAimAt(point: Point) {
    const target = this.region.navigation.walkablePoint(point)
    const gap = distance(this.player.position, point)
    if (this.className === 'Archer') return gap > 0.1 && this.region.navigation.contains(point)
    return gap <= this.kit.burst.range!
      && (this.className !== 'Warrior' || (distance(point, target) < 0.05
        && this.region.navigation.clearLine(this.player.position, target)))
  }

  projectileAimEnd(point: Point, range: number) {
    const origin = this.player.position
    const vector = direction(origin, point)
    if (!vector) return origin
    const length = travelDistance({ position: origin, direction: vector }, range, this.region.navigation.clearShot)
    return project(origin, vector, length)
  }

  reachableEnemy(enemy: Enemy, range: number) {
    const { clearLine, clearShot } = this.region.navigation
    const clear = this.className === 'Archer' ? clearShot : clearLine
    return enemy.hp > 0 && distance(this.player.position, enemy.position) <= range + (enemy.kind === 'dragon' ? 0.75 : 0)
      && clear(this.player.position, enemy.position)
  }

  blinkAim(point?: Point) {
    return blinkLanding(this.player.position, this.player.facing, point, mastery.Mage.range, this.region.navigation.walkablePoint)
  }

  canUseStormSkill(skill: StormSkill) {
    return this.hasStormKit && this.zone !== 'city' && this.phase === 'fighting' && !!this.player.hp
      && !this.dodging && !this.stormAnchored && this.stormCooldowns[skill] === 0 && this.mana >= stormSkills[skill].mana
  }

  stormAim(skill: StormSkill, point: Point) {
    const origin = this.player.position
    const gap = distance(origin, point)
    const vector = direction(origin, point) ?? heading(this.player.facing)
    const power = this.stormPower
    const { clearShot, clearLine, walkablePoint } = this.region.navigation
    const range = skill === 'q' ? power.beamRange : Math.min(gap, skill === 'w' ? power.flightRange : 9)
    const clear = skill === 'w' ? (from: Point, to: Point) => distance(to, walkablePoint(to)) < 0.001 && clearLine(from, to) : clearShot
    const length = travelDistance({ position: origin, direction: vector }, range, clear)
    const end = project(origin, vector, length)
    return {
      point: end,
      radius: skill === 'q' ? stormSkills.q.radius : skill === 'w' ? 0.48 : skill === 'e' ? power.wellRadius : power.starRadius,
      valid: skill === 'w' || skill === 'q' ? length > 0.35 : true,
    }
  }

  useStormSkill(skill: StormSkill, point?: Point) {
    if (!this.canUseStormSkill(skill) || !point) return false
    const aim = this.stormAim(skill, point)
    if (!aim.valid) {
      this.notice = 'Aim into a clear route.'
      return false
    }
    const origin = { ...this.player.position }
    if (distance(origin, aim.point) > 0.08) face(this.player, aim.point)
    this.mana -= stormSkills[skill].mana
    this.stormCooldowns[skill] = stormSkills[skill].cooldown
    this.notice = stormSkills[skill].name + '.'
    this.stopPlayerMovement()
    if (skill === 'w') {
      this.playerAction = { kind: 'storm-flight', elapsed: 0, origin, end: aim.point }
      return true
    }
    const power = this.stormPower
    this.stormCasts.push({ skill, origin, center: aim.point, radius: aim.radius,
      damage: (skill === 'q' ? power.beamDamage : skill === 'e' ? stormSkills.e.damage : power.starDamage)
        + Math.round(this.damageBonus(true) * (skill === 'r' ? 1 : 0.25)),
      elapsed: 0, nextHit: skill === 'q' ? stormSkills.q.windup : skill === 'e' ? stormSkills.e.pulse : stormSkills.r.impact,
      credited: new Set() })
    if (skill === 'q') this.playerAction = { kind: 'storm-beam', elapsed: 0 }
    else this.beginMageCast(skill === 'r' ? 'ThrowCast' : 'GroundCast')
    return true
  }

  private stepStormSkills(dt: number) {
    for (const key of stormKeys) this.stormCooldowns[key] = Math.max(0, this.stormCooldowns[key] - dt)
    if (!this.stormCasts.length) return
    const { clearLine, clearShot } = this.region.navigation
    this.stormCasts = this.stormCasts.filter(cast => {
      const { skill, center, origin, radius } = cast
      if (skill === 'q' && this.playerAction?.kind !== 'storm-beam') return false
      cast.elapsed += dt
      const expires = stormSkills[skill].duration
      const pulse = cast.nextHit <= Math.min(cast.elapsed, expires) + 1e-8
      if (pulse) cast.nextHit += skill === 'q' ? stormSkills.q.pulse : skill === 'e' ? stormSkills.e.pulse : Infinity
      const beamDirection = skill === 'q' ? direction(origin, center) : null
      const beam = beamDirection && { position: origin, direction: beamDirection }
      for (const enemy of this.enemies) {
        if (!enemy.hp) continue
        const gap = distance(center, enemy.position)
        if (beam ? contactDistance(beam, enemy.position, distance(origin, center), radius) === null || !clearShot(origin, enemy.position)
          : gap > radius || !clearShot(center, enemy.position)) continue
        const boss = isBossEnemy(enemy.kind)
        if (skill === 'e' && !boss && gap > 0.38) {
          const toward = direction(enemy.position, center)
          if (toward) {
            const next = project(enemy.position, toward, Math.min(gap - 0.38, stormSkills.e.pull * dt))
            if (clearLine(enemy.position, next)) {
              enemy.position = next
              enemy.path = []
              enemy.slowed = Math.max(enemy.slowed, 0.18)
            }
          }
        }
        if (!pulse) continue
        this.hurtEnemy(enemy, cast.damage)
        if (!cast.credited.has(enemy.id)) {
          cast.credited.add(enemy.id)
          this.starFragments++
        }
        if (skill === 'r' && enemy.hp) {
          enemy.strike = null
          enemy.swing = 0
          enemy.path = []
          enemy.stagger = Math.max(enemy.stagger, boss ? stormSkills.r.bossStun : stormSkills.r.stun)
        }
      }
      return cast.elapsed < expires
    })
  }

  private acquireAttackMoveTarget() {
    const destination = this.attackMoveDestination
    if (!destination || this.target) return
    const origin = this.player.position
    const range = Math.max(4.2, this.kit.attackRange)
    let nearest: Enemy | undefined
    let closest = Infinity
    for (const enemy of this.enemies) {
      const gap = distance(origin, enemy.position)
      if (gap < closest && this.reachableEnemy(enemy, range)) {
        nearest = enemy
        closest = gap
      }
    }
    if (nearest) this.targetEnemy(nearest)
    else if (!this.path.length) {
      if (distance(origin, destination) >= 0.08) this.path = this.region.navigation.findPath(origin, destination)
      if (this.path.length) this.destination = destination
      else this.attackMoveDestination = null
    }
  }

  private cancelBasicWindup() {
    if (this.playerAction?.kind === 'attack' && this.playerAction.elapsed < playerMoves.attack.impact) {
      this.playerAction = null
    }
  }

  private stepPlayerAction(dt: number) {
    const action = this.playerAction
    if (!action) return
    const previous = action.elapsed
    const { impact, duration } = playerMoves[action.kind]
    action.elapsed += dt
    if (action.kind === 'dodge' || action.kind === 'storm-flight') {
      const progress = Math.min(1, action.elapsed / duration)
      this.player.position = {
        x: action.origin.x + (action.end.x - action.origin.x) * progress,
        z: action.origin.z + (action.end.z - action.origin.z) * progress,
      }
      this.player.moving = true
      if (progress === 1) this.playerAction = null
      return
    }
    if (action.kind === 'mage-cast' || action.kind === 'channel' || action.kind === 'storm-beam') {
      if (action.elapsed >= duration) this.playerAction = null
      return
    }
    if (previous < impact && action.elapsed >= impact) {
      if (this.className === 'Archer') this.releaseArrow(action)
      else if (action.kind === 'attack') {
        const target = action.target
        if (this.reachableEnemy(target, this.kit.attackRange + 0.25)) {
          const ranged = this.className === 'Mage'
          this.effect(target.position, 0.7, ranged ? 'arcane' : 'attack', ranged ? this.player.position : undefined)
          this.hurtEnemy(target, this.kit.attackDamage + this.damageBonus(ranged))
        }
      } else if (action.kind === 'burst' && this.className === 'Warrior') {
        if (this.canAimAt(action.center)) {
          const from = this.player.position
          this.player.position = { ...action.center }
          this.target = null
          this.pendingLandmark = null
          this.path = []
          this.destination = null
          this.areaHit(action.center, 'burst', from)
        }
      } else if (action.kind === 'cleave') {
        this.areaHit(this.player.position, 'cleave')
      }
    }
    if (action.elapsed >= duration) this.playerAction = null
  }

  private releaseArrow(action: Extract<PlayerAction, { kind: 'attack' | 'cleave' | 'burst' | 'deadeye' }>) {
    const center = action.kind === 'burst' ? action.center : action.target?.position
    if (!center) return
    const vector = direction(this.player.position, center)
    if (!vector) return
    face(this.player, center)
    const shot = action.kind === 'attack' ? { radius: 0.48, range: this.kit.attackRange + 0.8, damage: this.kit.attackDamage }
      : action.kind === 'deadeye' ? { radius: 0.60, range: 10.5, damage: 83 } : this.kit[action.kind]
    this.projectiles.push({
      kind: 'arrow', speed: 24, position: { ...this.player.position }, direction: vector, remaining: shot.range!,
      radius: shot.radius, damage: shot.damage + this.damageBonus(false), pierce: action.kind === 'cleave',
      slow: action.kind === 'burst' ? 3.6 : 0, hit: new Set(),
    })
  }

  private updateProjectiles(dt: number) {
    if (!this.projectiles.length) return
    const { clearShot } = this.region.navigation
    this.projectiles = this.projectiles.filter(arrow => {
      const requested = Math.min(arrow.speed * dt, arrow.remaining)
      const length = travelDistance(arrow, requested, clearShot)
      const targets = this.enemies.flatMap(enemy => {
        if (!enemy.hp || arrow.hit.has(enemy.id)) return []
        const radius = enemy.kind === 'dragon' ? 1.4 : isBossEnemy(enemy.kind) ? 1.12 : arrow.radius
        const contact = contactDistance(arrow, enemy.position, length, radius)
        return contact === null || !clearShot(arrow.position, enemy.position) ? [] : [{ enemy, contact }]
      }).sort((a, b) => a.contact - b.contact)
      for (const { enemy, contact } of targets) {
        if (!enemy.hp) continue
        if (arrow.kind === 'arcane') this.effect(project(arrow.position, arrow.direction, contact), 0.94, 'bolt-impact')
        else this.effect(enemy.position, 0.57, 'attack')
        this.hurtEnemy(enemy, arrow.damage)
        if (arrow.slow) enemy.slowed = Math.max(enemy.slowed, arrow.slow)
        if (!arrow.pierce) return false
        arrow.hit.add(enemy.id)
      }
      arrow.position = project(arrow.position, arrow.direction, length)
      arrow.remaining -= length
      const traveling = length === requested && arrow.remaining > 0
      if (!traveling && arrow.kind === 'arcane') this.effect(arrow.position, 0.53, 'bolt-impact')
      return traveling
    })
  }

  private beginMageCast(clip?: string) {
    this.playerAction = { kind: 'mage-cast', elapsed: 0, clip }
    this.effect(this.player.position, 0.91, 'arcane-cast')
  }

  mageFieldCenter(kind: MageField['kind'], point?: Point) {
    const parameters = kind === 'frost' ? frostField : wildfire
    const origin = this.player.position
    const vector = (point && direction(origin, point)) || heading(this.player.facing)
    const range = point ? Math.min(parameters.distance, distance(origin, point)) : parameters.distance
    const clear = travelDistance({ position: origin, direction: vector }, range, this.region.navigation.clearShot)
    return project(origin, vector, Math.max(0, clear - (clear < range ? 0.12 : 0)))
  }

  private placeMageField(kind: MageField['kind'], point?: Point) {
    const parameters = kind === 'frost' ? frostField : wildfire
    const center = this.mageFieldCenter(kind, point)
    if (distance(this.player.position, center) > 0.08) face(this.player, center)
    const bonus = this.damageBonus(true)
    const field: MageField = {
      kind, center, duration: parameters.duration, remaining: parameters.duration, touched: new Set(),
      radius: kind === 'frost' ? this.kit.burst.radius : wildfire.radius,
      damage: (kind === 'frost' ? this.kit.burst.damage : wildfire.damage) + bonus,
      burn: 12 + Math.floor(bonus / 2),
    }
    this.mageFields.push(field)
    this.beginMageCast()
    this.applyMageField(field)
  }

  private applyMageField(field: MageField) {
    for (const enemy of this.enemies) {
      if (!enemy.hp || distance(enemy.position, field.center) > field.radius
        || !this.region.navigation.clearShot(field.center, enemy.position)) continue
      if (!field.touched.has(enemy.id)) {
        field.touched.add(enemy.id)
        this.hurtEnemy(enemy, field.damage)
        if (field.kind === 'wildfire' && enemy.hp) {
          enemy.burn = field.burn
          enemy.burnTicks = 4
          enemy.burnClock = 0.8
        }
      }
      if (field.kind === 'frost' && enemy.hp) enemy.slowed = Math.max(enemy.slowed, frostField.slow)
    }
  }

  private updateTrap(dt: number) {
    const trap = this.trap
    if (!trap) return
    trap.remaining -= dt
    if (trap.remaining <= 0) {
      this.trap = null
      return
    }
    const victims = this.enemies.filter(enemy => enemy.hp && distance(enemy.position, trap.center) <= snare.radius
      && this.region.navigation.clearLine(trap.center, enemy.position))
    if (!victims.length) return
    this.trap = null
    this.effect(trap.center, snare.radius, 'slam')
    this.notice = 'Snare Trap triggered.'
    for (const enemy of victims) {
      this.hurtEnemy(enemy, snare.damage + this.damageBonus(false))
      enemy.slowed = Math.max(enemy.slowed, snare.slow)
      if (enemy.hp && !isBossEnemy(enemy.kind)) {
        enemy.stagger = 1.35
        enemy.strike = null
      }
    }
  }

  private areaHit(center: Point, skill: 'cleave' | 'burst', from?: Point) {
    const { radius, damage, name } = this.kit[skill]
    const bonus = this.damageBonus(false)
    this.effect(center, radius, skill === 'burst' ? 'rush' : skill, from)
    let hits = 0
    const level = this.level
    const gateWasClosed = this.crucibleGateClosed
    for (const enemy of this.enemies) {
      if (!enemy.hp || distance(enemy.position, center) > radius) continue
      if (!this.region.navigation.clearLine(center, enemy.position)) continue
      this.hurtEnemy(enemy, damage + bonus)
      hits++
    }
    if (this.phase === 'fighting' && this.level === level && gateWasClosed === this.crucibleGateClosed
      && (this.zone !== 'field' || hits === 0)) {
      this.notice = hits ? name + ' hit ' + hits + (hits === 1 ? ' enemy.' : ' enemies.') : name + ' missed.'
    }
  }

  private damageBonus(spell: boolean) {
    return this.gearBonuses[spell ? 'Intelligence' : 'Strength']
  }

  private hurtEnemy(enemy: Enemy, damage: number, direct = true, ignoresArmor = false) {
    if (!enemy.hp) return
    if (this.playground?.kind === 'water-dungeon' && enemy.id === waterBossId && !this.waterBossStarted) return
    enemy.active = true
    enemy.flash = 0.17
    const extra = direct && this.passive === 'Chill damage' && enemy.slowed > 0 ? 7 : 0
    const armor = (enemy.build?.armor ?? 0) + (enemy.labSpells?.buff?.id === 'magicBoost' ? 12 : 0)
    enemy.hp = Math.max(0, enemy.hp - (armor && !ignoresArmor && damage > 0 ? Math.max(1, damage - armor) : damage) - extra)
    if (enemy.kind === 'warden') {
      if (enemy.hp) this.summonCinderlings(enemy)
      else {
        this.heatLanes = []
        this.heatRemaining = 0
      }
    }
    if (enemy.hp) return
    enemy.strike = null
    if (enemy.labSpells) enemy.labSpells.warning = null
    enemy.moving = false
    if (this.target === enemy) {
      this.target = null
      this.path = []
    }
    this.notice = enemy.name + ' defeated.'
    if (this.playground?.kind === 'water-dungeon' && enemy.id !== waterBossId && !this.waterGateClosed) {
      this.waterSweepClock = -1
      this.waterSweepHit = false
      this.notice = 'Gate open. Enter the Tide Warden’s arena.'
      this.playCue?.('passage-open')
    }
    if (this.zone === 'crucible' && enemy.kind === 'demon' && !this.crucibleGateClosed) {
      this.notice = 'The bridge gate is open. Cross the lava channel to reach Veyr.'
      this.playCue?.('passage-open')
    }
    const firstFieldDefeat = this.zone === 'field' && enemy.kind !== 'guardian' && !this.defeatedField.has(enemy.id)
    if (firstFieldDefeat) {
      const level = this.level
      this.defeatedField.add(enemy.id)
      const earned = this.awardXp(enemy.xp, firstDungeonXp)
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 14)
      this.notice = this.level > level ? 'Level ' + this.level + ' reached.'
        : (earned ? '+' + earned + ' XP · ' : '') + enemy.name + ' defeated.'
    }
    if (this.enemies.every(unit => unit.hp === 0)) {
      this.phase = 'cleared'
      if (this.zone === 'crucible') {
        this.crucibleSeal = null
        if (this.usesCampaignSaves) this.awardBossReward('crucible', 'Veyr defeated')
        else this.notice = 'Veyr falls. The Sunken Crucible is clear.'
        this.playCue?.('passage-open')
      } else if (this.zone === 'field') {
        if (enemy.kind === 'guardian') {
          this.awardBossReward('floodgate', 'Stone Guardian defeated')
        } else {
          if (firstFieldDefeat) this.awardXp(fieldClearXp, firstDungeonXp)
          this.phase = 'fighting'
          this.enemies = [...this.enemies, makeEnemy(fieldGuardian)]
          this.player.hp = this.player.maxHp
          this.mana = manaRules.maximum
          this.notice = 'The Stone Guardian has awakened in the northern clearing.'
          this.playCue?.('passage-open')
        }
      } else if (isBossRoom(this.zone)) {
        this.awardBossReward(bossDungeons[this.zone], 'Dungeon cleared')
      } else if (inDungeon(this.zone)) {
        this.notice = 'Passage opened. Continue through the north gate.'
        this.playCue?.('passage-open')
      } else this.notice = this.playground?.kind === 'water-dungeon' ? 'Tide Warden defeated.'
        : this.playground ? 'Playground clear. Press R to repeat the test.' : 'Yard cleared. Restart the encounter or return to the city.'
    }
  }

  private awardBossReward(dungeon: keyof typeof dungeonXp, message: string) {
    const priorLevel = this.level
    const earned = this.awardXp(dungeonXp[dungeon], maxXp)
    this.dungeonClears++
    if (dungeon === 'pumpworks') this.pumpworksClears++
    if (dungeon === 'heroic') this.heroicClears++
    if (dungeon === 'embervault') this.dragonClears++
    if (dungeon === 'crucible') this.crucibleClears++
    this.unclaimedLoot.push({ id: campaignId(), clear: this.dungeonClears, item: rollDungeonLoot(dungeon, Math.random(), this.className), dungeon })
    this.gearRevision++
    const learned = this.masterySkill
    this.notice = message + (earned ? ' · +' + earned + ' XP.' : '.')
      + (priorLevel < specializationLevel && this.canSpecialize ? ' Choose a specialization in the city.'
        : priorLevel < masteryLevel && learned ? ' Learned ' + learned.name + '.' : ' Collect the chest.')
  }

  private awardXp(amount: number, cap: number) {
    const earned = Math.max(0, Math.min(cap - this.xp, amount * this.xpRate))
    this.xp += earned
    return earned
  }

  private summonCinderlings(warden: Enemy) {
    const fraction = warden.hp / warden.maxHp
    const waves = Number(fraction <= 0.72) + Number(fraction <= 0.38)
    while (this.wardenWaves < waves) {
      const wave = this.wardenWaves++
      const summons = [-1, 1].map((direction, index) => {
        const point = this.region.navigation.walkablePoint({ x: direction * (wave ? 4.8 : 3.7), z: wave ? 1.3 : -1.1 })
        this.effect(point, 0.9, 'summon')
        return makeEnemy({
          id: 'cinderling-' + wave + '-' + index, name: 'Cinderling', kind: 'scout',
          position: point, maxHp: this.zone === 'heroic' ? 42 : 32, xp: 0,
        })
      })
      this.enemies = [...this.enemies, ...summons]
      this.notice = 'The Furnace Warden summons Cinderlings.'
    }
  }

  private updatePlaygroundHazard(dt: number) {
    if (this.playground?.kind !== 'combat' || this.phase !== 'fighting' || this.player.position.z >= bossRoomEntry) return
    if (this.playgroundClock < 0) {
      this.playgroundClock = 0
      this.player.hp = this.player.maxHp
      this.mana = manaRules.maximum
    }
    this.playgroundClock += dt
    this.playgroundDamageCooldown -= dt
    const lane = this.playgroundLane
    if (!lane || lane.warning || this.playgroundDamageCooldown > 0 || this.dodging) return
    const { x, z } = this.player.position
    if (Math.abs(x - lane.x) > lane.width / 2 || Math.abs(z - lane.z) > lane.depth / 2) return
    this.playgroundDamageCooldown = 0.65
    this.injurePlayer(12, this.playground.element === 'fire' ? 'The fire lane' : 'The water sweep')
  }

  private updateWaterSweep(dt: number) {
    if (this.playground?.kind !== 'water-dungeon' || this.phase !== 'fighting') return
    const { x, z } = this.player.position
    if (!this.waterGateClosed && !this.waterBossStarted) {
      if (z >= waterBossEntry) return
      this.waterBossStarted = true
      this.player.hp = this.player.maxHp
      this.mana = manaRules.maximum
    }
    if (this.waterSweepClock < 0 && !this.waterBossStarted && z > 11) return
    const priorPhase = this.waterSweep?.phase
    const { warning, travel, recovery } = waterSweepTiming
    this.waterSweepClock = Math.max(0, this.waterSweepClock) + dt
    if (this.waterSweepClock >= warning + travel + recovery) {
      this.waterSweepClock = 0
      this.waterSweepHit = false
    }
    const sweep = this.waterSweep!
    if (sweep.phase === 'warning' && priorPhase !== 'warning') {
      this.notice = this.waterBossStarted ? 'The Tide Warden is gathering water.' : 'A current is building in the hall.'
    } else if (sweep.phase === 'recovery' && priorPhase !== 'recovery' && this.waterBossStarted) {
      this.notice = 'The Tide Warden is recovering.'
    }
    if (sweep.phase !== 'sweeping' || this.waterSweepHit) return
    if (Math.abs(x - sweep.x) > sweep.width / 2 || Math.abs(z - sweep.z) > sweep.depth / 2) return
    this.waterSweepHit = true
    this.injurePlayer(this.waterBossStarted ? 22 : 12, 'The water sweep')
  }

  private updateCrucibleFire(dt: number) {
    if (!this.crucibleGateClosed || this.phase !== 'fighting') return
    const lane = crucibleFireLane
    const inside = inCrucibleFireLane(this.player.position)
    if (!this.crucibleFireTime) {
      if (!inside) return
      this.notice = 'The floor is heating up. Step off the marked lane.'
    }
    this.crucibleFireTime += dt
    if (this.crucibleFireTime >= lane.warning + lane.burn + lane.recovery) {
      this.crucibleFireTime = this.crucibleFirePulse = 0
    } else if (this.crucibleFireTime >= lane.warning && this.crucibleFireTime < lane.warning + lane.burn) {
      this.crucibleFirePulse -= dt
      if (this.crucibleFirePulse > 0) return
      this.crucibleFirePulse += lane.pulse
      if (inside) this.injurePlayer(lane.damage, 'The fire lane')
    }
  }

  private updateHeat(dt: number) {
    if (!this.heatLanes.length) return
    this.heatRemaining = Math.max(0, this.heatRemaining - dt)
    if (!this.heatRemaining) {
      this.heatLanes = []
      return
    }
    this.heatTick -= dt
    if (this.heatTick > 0) return
    this.heatTick = heat.interval
    if (this.heatLanes.some(lane => laneContains(lane, this.player.position))) {
      this.injurePlayer(heat.damage, 'The heated floor', this.heatSource)
    }
  }

  private injurePlayer(rawDamage: number, source: string, attacker?: Enemy) {
    if (attacker?.build) {
      const boost = attacker.labSpells?.buff?.id === 'fireBoost' ? 1.3 : 1
      rawDamage *= attacker.build.damagePercent / 100 * boost
      if (rawDamage <= 0) return
      rawDamage = Math.max(1, Math.round(rawDamage))
    }
    const action = this.playerAction
    if (action?.kind === 'dodge') {
      if (!action.evadedHit) this.playCue?.('dodge-evade')
      action.evadedHit = true
      return
    }
    const armoredDamage = Math.max(1, rawDamage - this.gearBonuses.Armor)
    const blocked = Math.min(this.riposteHealth, armoredDamage)
    this.riposteHealth -= blocked
    const absorbed = Math.min(this.wardHealth, armoredDamage - blocked)
    this.wardHealth -= absorbed
    const damage = armoredDamage - absorbed - blocked
    this.player.hp = Math.max(0, this.player.hp - damage)
    if (damage) this.player.flash = 0.25
    this.notice = damage ? source + ' hit you for ' + damage + '.' : blocked ? 'Riposte blocked the hit.' : 'Tide Ward blocked the hit.'
    if (absorbed && damage) this.notice += ' Tide Ward absorbed ' + absorbed + '.'
    if (this.player.hp) {
      if (attacker?.hp && blocked + absorbed > 0) {
        const counter = blocked && this.counterReady ? 44 + this.damageBonus(false) : 0
        if (counter) this.counterReady = false
        const retaliation = counter + (this.passive === 'Counter' ? 8 : 0)
        if (retaliation) {
          this.effect(attacker.position, 0.8, 'counter', this.player.position)
          this.hurtEnemy(attacker, retaliation, false)
        }
      }
      return
    }
    this.phase = 'defeated'
    this.stormCasts = []
    this.stopChannel()
    this.playerAction = null
    this.notice = 'You fell in ' + this.region.name + '.'
    this.destination = null
    this.target = null
    this.attackMoveDestination = null
    this.heatLanes = []
    this.heatRemaining = 0
    this.crucibleSeal = null
    this.enemies.forEach(unit => { unit.strike = null })
  }

  private effect(center: Point, radius: number, kind: Effect['kind'], from?: Point, facing?: number) {
    const duration = kind === 'frost' ? 1.15 : kind === 'mage-blink' ? 0.67 : 0.44
    this.effects.push({ center: { ...center }, radius, kind, facing, from: from && { ...from }, life: duration, duration })
  }

  step(dt: number) {
    this.effects = this.effects.filter(effect => (effect.life -= dt) > 0)
    for (const actor of [this.player, ...this.enemies]) {
      actor.flash = Math.max(0, actor.flash - dt)
      actor.swing = Math.max(0, actor.swing - dt)
      actor.moving = false
    }
    if (!this.player.hp) return
    this.mana = Math.min(manaRules.maximum, this.mana + manaRules.regeneration * dt)
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt)
    this.abilityBook.step(dt, this.abilityWorld)
    this.labSlow = Math.max(0, this.labSlow - dt)
    this.labRoot = Math.max(0, this.labRoot - dt)
    this.retreatHold = Math.max(0, this.retreatHold - dt)
    this.specializationCooldown = Math.max(0, this.specializationCooldown - dt)
    this.riposteTime = Math.max(0, this.riposteTime - dt)
    if (!this.riposteTime) this.riposteHealth = 0
    this.masteryCooldown = Math.max(0, this.masteryCooldown - dt)
    this.trinketCooldown = Math.max(0, this.trinketCooldown - dt)
    this.wardRemaining = Math.max(0, this.wardRemaining - dt)
    if (!this.wardRemaining) this.wardHealth = 0
    for (const key of ['attack', 'cleave', 'burst'] as const) {
      this.cooldowns[key] = Math.max(0, this.cooldowns[key] - dt)
    }
    const player = this.player
    const navigation = this.region.navigation
    this.stepStormSkills(dt)
    this.stepPlayerAction(dt)
    if (!this.dodging) this.acquireAttackMoveTarget()
    if (this.target) {
      const target = this.target
      if (this.reachableEnemy(target, this.kit.attackRange)) {
        this.path = []
        if (!this.playerAction || this.playerAction.kind === 'attack') face(player, target.position)
        if (!this.playerAction && this.cooldowns.attack === 0) {
          this.cooldowns.attack = Math.max(0.55, 0.82 - this.gearBonuses.Agility * 0.015)
          this.playerAction = { kind: 'attack', target, elapsed: 0 }
        }
      } else if (this.retreatHold === 0 && (this.chaseRefresh -= dt) <= 0) {
        this.path = navigation.findPath(player.position, target.position)
        this.chaseRefresh = 0.2
      }
    }
    if (!this.labRoot) walk(player, this.path, 6.1 * (this.labSlow ? 0.6 : 1) * dt)
    if (this.zone === 'crucible' && this.phase === 'fighting' && !this.crucibleArenaEntered && !this.crucibleGateClosed
      && player.position.z < crucibleBridge.far) {
      this.crucibleArenaEntered = true
      player.hp = player.maxHp
      this.mana = manaRules.maximum
      this.notice = 'Veyr’s arena · Use a pier to block his beam.'
    }
    this.updateProjectiles(dt)
    this.mageFields = this.mageFields.filter(field => (field.remaining -= dt) > 0)
    for (const field of this.mageFields) this.applyMageField(field)
    this.updateTrap(dt)
    this.updateHeat(dt)
    this.updateCrucibleFire(dt)
    this.updatePlaygroundHazard(dt)
    this.updateWaterSweep(dt)
    const seal = this.crucibleSeal
    if (seal) {
      seal.remaining -= dt
      seal.nextPulse -= dt
      if (seal.remaining <= 0) this.crucibleSeal = null
      else if (seal.nextPulse <= 0) {
        seal.nextPulse += crucibleTiming.pulse
        if (distance(player.position, seal.center) <= crucibleMarkRadius) this.injurePlayer(crucibleDamage.pulse, 'The burning seal', seal.source)
      }
    }
    if (!player.hp) return
    const pending = this.pendingLandmark
    const landmark = pending ? this.landmarks.find(item => item.id === pending) : undefined
    if (pending && landmark && distance(player.position, landmark.position) <= 0.6) {
      if (pending === 'loot') {
        const reward = this.lootAtChest
        if (reward) this.claimLoot(reward.clear)
        this.pendingLandmark = null
        this.path = []
        this.destination = null
      } else this.enter(pending)
      return
    }
    if (this.path.length === 0) this.destination = null
    for (const enemy of this.enemies) {
      if (!enemy.hp || !player.hp) continue
      this.stepEnemy(enemy, dt)
    }
  }

  private stepEnemy(enemy: Enemy, dt: number) {
    const player = this.player
    const gap = distance(enemy.position, player.position)
    const caster = enemy.kind === 'caster'
    const scout = enemy.kind === 'scout'
    const demon = enemy.kind === 'demon'
    const warden = enemy.kind === 'warden'
    const dragon = enemy.kind === 'dragon'
    const guardian = isBossEnemy(enemy.kind)
    const { clearLine, findPath, walkablePoint } = this.region.navigation
    if (enemy.burnTicks > 0) {
      enemy.burnClock -= dt
      if (enemy.burnClock <= 0) {
        enemy.burnTicks--
        enemy.burnClock += 1
        this.effect(enemy.position, 0.55, 'fire')
        this.hurtEnemy(enemy, enemy.burn, false)
        if (!enemy.hp) return
      }
    }
    enemy.slowed = Math.max(0, enemy.slowed - dt)
    enemy.rooted = Math.max(0, enemy.rooted - dt)
    enemy.stagger = Math.max(0, enemy.stagger - dt)
    if (enemy.labSpells && this.stepLabEnemySpells(enemy, dt)) return
    if (enemy.stagger > 0 || !player.hp) return
    if (this.playground?.kind === 'water-dungeon' && enemy.id === waterBossId) {
      if (this.waterBossStarted && this.waterSweep?.phase === 'warning') face(enemy, player.position)
      return
    }
    const nativeAttacks = enemy.build?.nativeAttacks !== false
    if (nativeAttacks && enemy.kind === 'veyr') {
      this.stepVeyr(enemy, dt, gap)
      return
    }
    if (!enemy.active) {
      if (this.playground && guardian && player.position.z >= bossRoomEntry) return
      if (gap > (dragon ? 10 : guardian ? 8 : caster ? 6.5 : demon ? 5.1 : 5.4) || !clearLine(enemy.position, player.position)) return
      enemy.active = true
      this.notice = enemy.name + ' is approaching.'
    }
    if (enemy.strike) {
      const strike = enemy.strike
      strike.remaining -= dt
      if (strike.pattern === 'dive') enemy.position = flightPosition(strike)
      if (strike.remaining > 0) return
      enemy.strike = null
      if (enemy.kind === 'guardian') this.playCue?.('guardian-impact')
      enemy.swing = dragon ? dragonTiming.recovery : 0.32
      enemy.cooldown = dragon ? 1.72 : guardian ? 1.65 : caster ? 1.55 : demon ? 1.28 : 1.05
      enemy.lastPattern = strike.pattern
      if (strike.pattern === 'heat' && strike.lanes) {
        this.heatLanes = strike.lanes
        this.heatSource = enemy.build ? enemy : undefined
        this.heatRemaining = heat.duration
        this.heatTick = 0.22
        this.notice = 'The marked lanes are burning.'
        return
      }
      const impact = strike.pattern === 'breath' ? 'breath'
        : strike.pattern === 'tail' || strike.pattern === 'dive' ? 'dragon-impact'
          : strike.pattern === 'boiler' ? 'fire' : caster || guardian ? 'rune' : 'enemy'
      this.effect(strike.center, strike.radius, strike.pattern === 'sweep' ? 'sweep' : impact, undefined, strike.facing)
      for (const center of strike.extra ?? []) this.effect(center, strike.radius, impact)
      if (strikeContains(strike, player.position) && (strike.pattern !== 'breath'
        || this.region.navigation.clearShot(strike.center, player.position))) this.injurePlayer(strike.damage, enemy.name, enemy)
      return
    }
    enemy.cooldown = Math.max(0, enemy.cooldown - dt)
    if (gap <= (nativeAttacks ? (dragon ? 9.3 : guardian ? 6.7 : caster ? 7.2 : scout ? 1.6 : 2.15) : 2.15)
      && clearLine(enemy.position, player.position)) {
      face(enemy, player.position)
      if (!nativeAttacks || enemy.cooldown > 0) return
      if (guardian) {
        if (dragon) {
          enemy.strike = dragonStrike(enemy.position, enemy.facing, player.position, this.guardianSequence++, walkablePoint)
          this.notice = enemy.strike.pattern === 'breath' ? 'Fire Breath · Leave the cone.'
            : enemy.strike.pattern === 'tail' ? 'Tail Sweep · Move away from Ashwing.' : 'Dive Bomb · Leave the landing circle.'
          return
        }
        if (warden) {
          const sequence = this.guardianSequence
          if (this.zone === 'heroic' && sequence % 3 === 1) {
            this.guardianSequence++
            enemy.strike = { ...guardianStrike(enemy.position, enemy.facing, player.position, 1, walkablePoint),
              pattern: 'boiler', radius: 1.76, damage: 32 }
            this.notice = 'Boiler Burst · Leave the marked circles.'
            return
          }
          const vents = sequence % (this.zone === 'heroic' ? 3 : 2) === 0 || gap > 5.25
          if (vents && this.heatLanes.length) return
          this.guardianSequence++
          if (vents) {
            enemy.strike = { pattern: 'heat', lanes: chooseHeatLanes(player.position, sequence),
              center: { ...player.position }, radius: 0, damage: 0, duration: heat.warning, remaining: heat.warning }
            this.notice = 'Furnace Vent · Leave the orange lanes.'
          } else {
            enemy.strike = guardianStrike(enemy.position, enemy.facing, player.position, 0, walkablePoint)
            this.notice = 'Hammer Sweep · Move outside the fan.'
          }
          return
        }
        enemy.strike = guardianStrike(enemy.position, enemy.facing, player.position, this.guardianSequence++, walkablePoint)
        this.playCue?.(enemy.strike.pattern === 'sweep' ? 'guardian-sweep-windup' : 'guardian-rune-windup')
        this.notice = enemy.strike.pattern === 'sweep' ? 'Hammer Sweep · Move outside the fan.' : 'Runic Eruption · Leave the marked circles.'
        return
      }
      const duration = caster ? 1.22 : scout ? 0.76 : demon ? 0.93 : 1.05
      enemy.strike = {
        center: !caster ? {
          x: enemy.position.x + 0.82 * Math.sin(enemy.facing),
          z: enemy.position.z + 0.82 * Math.cos(enemy.facing),
        } : { ...player.position },
        radius: caster ? 1.65 : scout ? 1.45 : demon ? 1.8 : 2.15, duration, remaining: duration,
        damage: caster ? 18 : scout ? 12 : demon ? 14 : 23,
      }
      return
    }
    if (enemy.rooted > 0) return
    if ((enemy.repath -= dt) <= 0) {
      enemy.path = findPath(enemy.position, player.position)
      enemy.repath = 0.25
    }
    const haste = enemy.labSpells?.buff?.id === 'electricBoost' ? 1.35 : 1
    walk(enemy, enemy.path, (guardian ? 1.9 : caster ? 2.25 : scout || demon ? 3.9 : 3.05) * (enemy.slowed > 0 ? 0.45 : 1) * haste * dt)
  }

  private labSpellWorld(enemy: Enemy): Parameters<AbilityBook['cast']>[4] {
    const { player } = this
    const { clearShot, walkablePoint } = this.region.navigation
    return {
      clearShot, walkablePoint,
      enemies: () => [{ id: 'player', hp: player.hp, position: player.position, radius: 0 }],
      hit: (_, damage, status) => {
        if (!player.hp || enemy.build?.damagePercent === 0) return
        const dodging = this.dodging
        this.injurePlayer(damage, enemy.name, enemy)
        if (!dodging && player.hp) {
          this.labSlow = Math.max(this.labSlow, status?.slow ?? 0)
          this.labRoot = Math.max(this.labRoot, status?.root ?? 0)
        }
      },
    }
  }

  private stepLabEnemySpells(enemy: Enemy, dt: number) {
    const spells = enemy.labSpells!
    const { player } = this
    const world = this.labSpellWorld(enemy)
    spells.step(dt, world)
    if (enemy.stagger > 0 || !player.hp) {
      spells.warning = null
      return false
    }
    if (spells.warning) {
      if (spells.release(dt, world)) enemy.swing = 0.32
      return true
    }
    if (spells.book.channeling || spells.gen2Cast) return true
    if (enemy.strike || enemy.swing > 0 || !spells.begin(enemy.position, player.position, world)) return false
    enemy.active = true
    face(enemy, player.position)
    this.notice = enemy.name + ' is casting ' + abilities[spells.warning!.id].name + '.'
    return true
  }

  private stepVeyr(enemy: Enemy, dt: number, gap: number) {
    if (this.crucibleGateClosed) return
    if (!enemy.active) {
      if (gap > 10.5) return
      enemy.active = true
    }
    const player = this.player.position
    const { clearShot } = this.region.navigation
    const strike = enemy.strike
    if (strike) {
      strike.remaining -= dt
      if (strike.remaining > 0) return
      enemy.strike = null
      enemy.lastPattern = strike.pattern
      enemy.swing = crucibleTiming.release
      const source = enemy.build ? enemy : undefined
      if (strike.beam) {
        enemy.cooldown = crucibleTiming.afterBeam
        this.effect(strike.beam.end, strike.radius, 'crucible-beam', strike.beam.origin)
        if (beamContains(strike.beam, player) && clearShot(strike.beam.origin, player)) this.injurePlayer(strike.damage, 'Crucible Beam', source)
      } else {
        enemy.cooldown = crucibleTiming.recovery
        this.crucibleSeal = { center: strike.center, remaining: crucibleTiming.recovery, nextPulse: crucibleTiming.pulse, source }
        this.notice = 'Veyr is recovering. The marked pier is still burning.'
        if (strikeContains(strike, player)) this.injurePlayer(strike.damage, 'Burning Seal', source)
      }
      return
    }
    enemy.cooldown = Math.max(0, enemy.cooldown - dt)
    if (enemy.cooldown > 0) return
    if (enemy.lastPattern === 'crucible-beam') {
      const center = nearestCruciblePier(player)
      face(enemy, center)
      enemy.strike = { pattern: 'crucible-mark', center, radius: crucibleMarkRadius,
        remaining: crucibleTiming.mark, duration: crucibleTiming.mark, damage: crucibleDamage.seal }
      this.notice = 'Burning Seal · Move away from the marked pier.'
    } else {
      face(enemy, player)
      const beam = crucibleBeam(enemy.position, enemy.facing, clearShot)
      enemy.strike = { pattern: 'crucible-beam', center: enemy.position, radius: crucibleBeamWidth, beam,
        remaining: crucibleTiming.beam, duration: crucibleTiming.beam, damage: crucibleDamage.beam }
      this.notice = 'Crucible Beam · Move behind a stone pier.'
    }
  }
}
