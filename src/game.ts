import { distance, type Point } from './navigation'
import { kits, levelFor, maxXp, promotionLevel, type ClassName, type Promotion } from './progression'
import { inDungeon, regions, type EnemyKind, type LandmarkId, type Zone } from './world'
import { guardianStrike, strikeContains, type Strike } from './guardian'
import { gearStats, itemDefinition, rollGuardianLoot, ward, type Equipment, type GearSlot, type Inventory, type ItemId, type Loot } from './items'
import type { Snapshot, XpRate } from './saves'

type Actor = { position: Point; hp: number; maxHp: number; facing: number; flash: number; swing: number; moving: boolean }
type Enemy = Actor & {
  id: string; name: string; kind: EnemyKind; xp: number; active: boolean
  cooldown: number; strike: Strike | null; path: Point[]; repath: number; slowed: number
  lastPattern?: Strike['pattern']
}
export type Effect = {
  center: Point; radius: number; kind: 'attack' | 'cleave' | 'burst' | 'enemy' | 'rune' | 'frost' | 'rush' | 'arcane' | 'sweep'
  facing?: number
  from?: Point
  life: number; duration: number
}
const fieldClearXp = 50
export const playerMoves = {
  attack: { clip: 'Attack', impact: 0.20, duration: 0.44 },
  cleave: { clip: 'Cleave', impact: 0.25, duration: 0.55 },
  burst: { clip: 'Cast', impact: 0.28, duration: 0.49 },
} as const
type PlayerMove =
  | { kind: 'attack'; target: Enemy }
  | { kind: 'cleave'; target?: Enemy }
  | { kind: 'burst'; center: Point }
type PlayerAction = PlayerMove & { elapsed: number }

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
  className: ClassName = 'Novice'
  xp = 0
  xpRate: XpRate = 1
  player: Actor = { position: { ...regions.city.spawn }, hp: 100, maxHp: 100, facing: Math.PI, flash: 0, swing: 0, moving: false }
  enemies: Enemy[] = []
  target: Enemy | null = null
  destination: Point | null = null
  path: Point[] = []
  effects: Effect[] = []
  cooldowns = { attack: 0, cleave: 0, burst: 0 }
  playerAction: PlayerAction | null = null
  notice = 'Follow the Briarfields Gate to start earning XP.'
  phase: 'fighting' | 'defeated' | 'cleared' = 'fighting'
  pendingLandmark: LandmarkId | null = null
  trainerOpen = false
  dungeonClears = 0
  inventory: Inventory = {}
  equipment: Equipment = {}
  unclaimedLoot: Loot[] = []
  gearRevision = 0
  trinketCooldown = 0
  wardHealth = 0
  wardRemaining = 0
  private chaseRefresh = 0
  private guardianSequence = 0
  private defeatedField = new Set<string>()

  get region() { return regions[this.zone] }
  get lootAtChest() {
    return this.zone === 'guardian' && this.phase === 'cleared'
      ? this.unclaimedLoot.find(reward => reward.clear === this.dungeonClears) : undefined
  }
  get landmarks() { return this.region.landmarks.filter(site => site.id !== 'loot' || !!this.lootAtChest) }
  get kit() { return kits[this.className] }
  get level() { return levelFor(this.xp) }
  get canPromote() { return this.className === 'Novice' && this.level >= promotionLevel }
  get gearBonuses() { return gearStats(this.equipment) }
  get trinketSkill() { return this.equipment.trinket && itemDefinition(this.equipment.trinket).skill }
  get canUseTrinket() {
    return !!this.trinketSkill && this.zone !== 'city' && this.phase === 'fighting' && this.trinketCooldown === 0
  }
  get defeats() {
    if (this.zone === 'field') return this.defeatedField.size
    return this.phase === 'cleared' ? this.region.enemies.length : this.enemies.filter(enemy => !enemy.hp).length
  }

  snapshot(): Snapshot {
    const zone = this.phase === 'defeated' && !inDungeon(this.zone) ? 'city' : this.zone
    return { version: 2, zone, className: this.className, xp: this.xp, fieldDefeats: [...this.defeatedField],
      roomCleared: inDungeon(zone) && this.phase === 'cleared', dungeonClears: this.dungeonClears,
      inventory: { ...this.inventory }, equipment: { ...this.equipment },
      unclaimedLoot: this.unclaimedLoot.map(reward => ({ ...reward })) }
  }

  restore(snapshot: Snapshot) {
    this.className = snapshot.className
    this.xp = snapshot.xp
    this.defeatedField = new Set(snapshot.fieldDefeats)
    this.dungeonClears = snapshot.dungeonClears
    this.inventory = { ...snapshot.inventory }
    this.equipment = { ...snapshot.equipment }
    this.unclaimedLoot = snapshot.unclaimedLoot.map(reward => ({ ...reward }))
    this.gearRevision++
    this.player.maxHp = this.kit.maxHp
    this.enter(snapshot.zone, snapshot.roomCleared)
    this.player.position = { ...this.region.spawn }
  }

  claimLoot(clear: number) {
    const reward = this.unclaimedLoot.find(drop => drop.clear === clear)
    if (!reward) return false
    const count = this.inventory[reward.item] ?? 0
    this.inventory[reward.item] = count + 1
    this.unclaimedLoot = this.unclaimedLoot.filter(drop => drop !== reward)
    this.gearRevision++
    this.notice = 'Collected ' + itemDefinition(reward.item).name + '. Open Inventory to equip it.'
    return true
  }

  equip(id: ItemId) {
    const { slot } = itemDefinition(id)
    if (!this.inventory[id] || this.equipment[slot] === id) return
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

  approach(id: LandmarkId) {
    if (!this.player.hp || this.trainerOpen) return
    const landmark = this.landmarks.find(item => item.id === id)
    if (!landmark) return
    const locked = this.landmarkLock(id)
    if (locked) {
      this.notice = locked
      return
    }
    this.move(landmark.position)
    this.pendingLandmark = id
  }

  landmarkLock(id: LandmarkId) {
    if (id === 'sluice' && this.className === 'Novice') return 'Choose Warrior or Mage before entering the Ruined Floodgate.'
    if ((id === 'cistern' || id === 'guardian') && this.phase !== 'cleared') return 'Clear this room to open the passage.'
    return null
  }

  promote(className: Promotion) {
    if (!this.trainerOpen || !this.canPromote || this.zone !== 'city') return
    this.className = className
    this.player.maxHp = this.kit.maxHp
    this.player.hp = this.kit.maxHp
    this.closeTrainer()
    this.notice = 'Promoted to ' + className + '. The Ruined Floodgate is open.'
  }

  closeTrainer() { this.trainerOpen = false }

  returnToSpawn() {
    this.enter(this.phase === 'defeated' && !inDungeon(this.zone) ? 'city' : this.zone,
      this.zone === 'guardian' && this.phase === 'cleared')
  }

  private enter(zone: Zone, roomCleared = false) {
    const previous = this.zone
    const arriving = this.phase !== 'defeated' && previous !== zone
    this.zone = zone
    const spawn = zone === 'city' && arriving
      ? previous === 'field' ? { x: 0, z: -6.5 } : inDungeon(previous) ? { x: 8.4, z: -6.9 } : { x: 7.3, z: 5.6 }
      : this.region.spawn
    Object.assign(this.player, { position: { ...spawn }, hp: this.player.maxHp, facing: Math.PI, flash: 0, swing: 0, moving: false })
    this.enemies = this.region.enemies
      .filter(enemy => !roomCleared && (zone !== 'field' || !this.defeatedField.has(enemy.id)))
      .map(enemy => ({
        ...enemy, position: { ...enemy.position }, hp: enemy.maxHp, facing: 0, flash: 0, swing: 0,
        moving: false, active: false, strike: null, cooldown: 0.4, path: [], repath: 0, slowed: 0,
      }))
    this.phase = roomCleared || (zone === 'field' && !this.enemies.length) ? 'cleared' : 'fighting'
    this.guardianSequence = 0
    this.pendingLandmark = null
    this.trainerOpen = false
    this.target = null
    this.destination = null
    this.path = []
    this.effects = []
    this.playerAction = null
    this.cooldowns = { attack: 0, cleave: 0, burst: 0 }
    this.trinketCooldown = this.wardRemaining = this.wardHealth = 0
    this.notice = zone === 'city'
      ? this.canPromote ? 'Visit the Class Trainer to choose your class.' : this.className === 'Novice'
        ? 'Follow the Briarfields Gate to earn XP.' : 'Practice in the Training Yard or enter the Ruined Floodgate.'
      : zone === 'field' ? this.phase === 'cleared' ? 'The Briarfields are clear.' : 'Clear the camps to reach level 10.'
        : roomCleared ? (zone === 'guardian' ? this.lootAtChest
          ? 'Stone Guardian defeated. Collect the guardian loot.' : 'Stone Guardian defeated. Return to Floodgate City.'
          : 'Passage opened. Continue through the north gate.')
          : inDungeon(zone) ? this.region.subtitle : 'Approach an enemy to begin.'
  }

  move(point: Point) {
    if (!this.player.hp || this.trainerOpen) return
    this.cancelBasicWindup()
    this.pendingLandmark = null
    this.target = null
    this.destination = this.region.navigation.walkablePoint(point)
    this.path = this.region.navigation.findPath(this.player.position, this.destination)
  }

  select(enemy: Enemy) {
    if (!this.player.hp || !enemy.hp) return
    this.pendingLandmark = null
    if (enemy !== this.target) this.cancelBasicWindup()
    this.target = enemy
    enemy.active = true
    this.destination = null
    this.path = []
    this.chaseRefresh = 0
  }

  castCleave() {
    if (!this.canCast('cleave')) return
    const target = this.className === 'Mage' ? this.target : null
    if (this.className === 'Mage' && (!target || !this.reachableEnemy(target, this.kit.cleave.range!))) {
      this.notice = 'Right-click an enemy in range before using Arcane Bolt.'
      return
    }
    if (target) face(this.player, target.position)
    this.cooldowns.cleave = this.kit.cleave.cooldown
    this.playerAction = { kind: 'cleave', elapsed: 0, target: target ?? undefined }
  }

  castBurst(point: Point) {
    if (!this.canCast('burst')) return false
    if (!this.canAimAt(point)) {
      this.notice = this.className === 'Warrior' ? 'Choose a clear route within rush range.' : 'That location is out of range.'
      return false
    }
    this.cooldowns.burst = this.kit.burst.cooldown
    face(this.player, point)
    this.playerAction = { kind: 'burst', center: { ...point }, elapsed: 0 }
    return true
  }

  canCast(skill: 'cleave' | 'burst') {
    const action = this.playerAction
    return this.zone !== 'city' && this.phase === 'fighting' && this.cooldowns[skill] === 0
      && (!action || action.kind === 'attack' || action.elapsed >= playerMoves[action.kind].impact)
  }

  canAimAt(point: Point) {
    const target = this.region.navigation.walkablePoint(point)
    return distance(this.player.position, point) <= this.kit.burst.range!
      && (this.className !== 'Warrior' || (distance(point, target) < 0.05
        && this.region.navigation.clearLine(this.player.position, target)))
  }

  private reachableEnemy(enemy: Enemy, range: number) {
    return enemy.hp > 0 && distance(this.player.position, enemy.position) <= range
      && this.region.navigation.clearLine(this.player.position, enemy.position)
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
    if (previous < impact && action.elapsed >= impact) {
      if (action.kind === 'attack') {
        const target = action.target
        if (this.reachableEnemy(target, this.kit.attackRange + 0.25)) {
          const ranged = this.className === 'Mage'
          this.effect(target.position, 0.7, ranged ? 'arcane' : 'attack', ranged ? this.player.position : undefined)
          this.hurtEnemy(target, this.kit.attackDamage + this.damageBonus(ranged))
        }
      } else if (action.kind === 'cleave' && action.target) {
        if (this.reachableEnemy(action.target, this.kit.cleave.range!)) {
          this.effect(action.target.position, this.kit.cleave.radius, 'arcane', this.player.position)
          this.hurtEnemy(action.target, this.kit.cleave.damage + this.damageBonus(true))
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
      } else {
        const center = action.kind === 'burst' ? action.center : this.player.position
        this.areaHit(center, action.kind)
      }
    }
    if (action.elapsed >= duration) this.playerAction = null
  }

  private areaHit(center: Point, skill: 'cleave' | 'burst', from?: Point) {
    const { radius, damage, name } = this.kit[skill]
    const frost = skill === 'burst' && this.className === 'Mage'
    const rush = skill === 'burst' && this.className === 'Warrior'
    const bonus = this.damageBonus(skill === 'burst' && !rush)
    this.effect(center, radius, frost ? 'frost' : rush ? 'rush' : skill, from)
    let hits = 0
    const level = this.level
    for (const enemy of this.enemies) {
      if (!enemy.hp || distance(enemy.position, center) > radius) continue
      if ((skill === 'cleave' || rush) && !this.region.navigation.clearLine(center, enemy.position)) continue
      if (frost) enemy.slowed = 2.8
      this.hurtEnemy(enemy, damage + bonus)
      hits++
    }
    if (this.phase === 'fighting' && this.level === level && (this.zone !== 'field' || hits === 0)) {
      this.notice = hits ? name + ' hit ' + hits + (hits === 1 ? ' enemy.' : ' enemies.') : name + ' missed.'
    }
  }

  private damageBonus(spell: boolean) {
    return this.gearBonuses[spell ? 'Intelligence' : 'Strength']
  }

  private hurtEnemy(enemy: Enemy, damage: number) {
    enemy.active = true
    enemy.flash = 0.17
    enemy.hp = Math.max(0, enemy.hp - damage)
    if (enemy.hp) return
    enemy.strike = null
    enemy.moving = false
    if (this.target === enemy) {
      this.target = null
      this.path = []
    }
    this.notice = enemy.name + ' defeated.'
    if (this.zone === 'field' && !this.defeatedField.has(enemy.id)) {
      const level = this.level
      this.defeatedField.add(enemy.id)
      const earned = Math.min(maxXp - this.xp, enemy.xp * this.xpRate)
      this.xp += earned
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 14)
      this.notice = this.level > level ? 'Level ' + this.level + ' reached.'
        : (earned ? '+' + earned + ' XP · ' : '') + enemy.name + ' defeated.'
    }
    if (this.enemies.every(unit => unit.hp === 0)) {
      this.phase = 'cleared'
      if (this.zone === 'field') {
        const earned = Math.min(maxXp - this.xp, fieldClearXp * this.xpRate)
        this.xp += earned
        this.notice = 'Briarfields cleared' + (earned ? ' · +' + earned + ' XP.' : '.')
          + (this.canPromote ? ' Return to the city for promotion.' : '')
      } else if (this.zone === 'guardian') {
        this.dungeonClears++
        this.unclaimedLoot.push({ clear: this.dungeonClears, item: rollGuardianLoot() })
        this.gearRevision++
        this.notice = 'Stone Guardian defeated. Collect the guardian loot.'
      } else if (inDungeon(this.zone)) this.notice = 'Passage opened. Continue through the north gate.'
      else this.notice = 'Yard cleared. Restart the encounter or return to the city.'
    }
  }

  private effect(center: Point, radius: number, kind: Effect['kind'], from?: Point, facing?: number) {
    const duration = kind === 'frost' ? 1.15 : 0.44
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
    this.trinketCooldown = Math.max(0, this.trinketCooldown - dt)
    this.wardRemaining = Math.max(0, this.wardRemaining - dt)
    if (!this.wardRemaining) this.wardHealth = 0
    for (const key of ['attack', 'cleave', 'burst'] as const) {
      this.cooldowns[key] = Math.max(0, this.cooldowns[key] - dt)
    }
    const player = this.player
    const navigation = this.region.navigation
    this.stepPlayerAction(dt)
    if (this.target) {
      const target = this.target
      if (this.reachableEnemy(target, this.kit.attackRange)) {
        this.path = []
        if (this.playerAction?.kind !== 'burst') face(player, target.position)
        if (!this.playerAction && this.cooldowns.attack === 0) {
          this.cooldowns.attack = Math.max(0.55, 0.82 - this.gearBonuses.Agility * 0.015)
          this.playerAction = { kind: 'attack', target, elapsed: 0 }
        }
      } else if ((this.chaseRefresh -= dt) <= 0) {
        this.path = navigation.findPath(player.position, target.position)
        this.chaseRefresh = 0.2
      }
    }
    walk(player, this.path, 6.1 * dt)
    const landmark = this.pendingLandmark ? this.landmarks.find(item => item.id === this.pendingLandmark) : undefined
    if (landmark && distance(player.position, landmark.position) <= 0.6) {
      if (landmark.id === 'trainer') {
        this.pendingLandmark = null
        this.path = []
        this.trainerOpen = true
        this.destination = null
        face(player, landmark.position)
      } else if (landmark.id === 'loot') {
        const reward = this.lootAtChest
        if (reward) this.claimLoot(reward.clear)
        this.pendingLandmark = null
        this.path = []
        this.destination = null
      } else this.enter(landmark.id)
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
    const guardian = enemy.kind === 'guardian'
    const { clearLine, findPath, walkablePoint } = this.region.navigation
    enemy.slowed = Math.max(0, enemy.slowed - dt)
    if (!enemy.active) {
      if (gap > (guardian ? 8 : caster ? 6.5 : 5.4) || !clearLine(enemy.position, player.position)) return
      enemy.active = true
      this.notice = enemy.name + ' is approaching.'
    }
    if (enemy.strike) {
      const strike = enemy.strike
      strike.remaining -= dt
      if (strike.remaining > 0) return
      enemy.strike = null
      enemy.swing = 0.32
      enemy.cooldown = guardian ? 1.65 : caster ? 1.55 : 1.05
      enemy.lastPattern = strike.pattern
      this.effect(strike.center, strike.radius, strike.pattern === 'sweep' ? 'sweep' : caster || guardian ? 'rune' : 'enemy', undefined, strike.facing)
      for (const center of strike.extra ?? []) this.effect(center, strike.radius, 'rune')
      if (strikeContains(strike, player.position)) {
        const armoredDamage = Math.max(1, strike.damage - this.gearBonuses.Armor)
        const absorbed = Math.min(this.wardHealth, armoredDamage)
        this.wardHealth -= absorbed
        const damage = armoredDamage - absorbed
        player.hp = Math.max(0, player.hp - damage)
        if (damage) player.flash = 0.25
        this.notice = damage ? enemy.name + ' hit you for ' + damage + '.' : 'Tide Ward blocked the hit.'
        if (absorbed && damage) this.notice += ' Tide Ward absorbed ' + absorbed + '.'
        if (!player.hp) {
          this.phase = 'defeated'
          this.playerAction = null
          this.notice = 'You fell in ' + this.region.name + '.'
          this.destination = null
          this.target = null
          this.enemies.forEach(unit => { unit.strike = null })
        }
      }
      return
    }
    enemy.cooldown = Math.max(0, enemy.cooldown - dt)
    if (gap <= (guardian ? 6.7 : caster ? 7.2 : scout ? 1.6 : 2.15) && clearLine(enemy.position, player.position)) {
      face(enemy, player.position)
      if (enemy.cooldown > 0) return
      if (guardian) {
        enemy.strike = guardianStrike(enemy.position, enemy.facing, player.position, this.guardianSequence++, walkablePoint)
        this.notice = enemy.strike.pattern === 'sweep' ? 'Hammer Sweep · Move outside the fan.' : 'Runic Eruption · Leave the marked circles.'
        return
      }
      const duration = caster ? 1.22 : scout ? 0.76 : 1.05
      enemy.strike = {
        center: !caster ? {
          x: enemy.position.x + 0.82 * Math.sin(enemy.facing),
          z: enemy.position.z + 0.82 * Math.cos(enemy.facing),
        } : { ...player.position },
        radius: caster ? 1.65 : scout ? 1.45 : 2.15, duration, remaining: duration, damage: caster ? 18 : scout ? 12 : 23,
      }
      return
    }
    if ((enemy.repath -= dt) <= 0) {
      enemy.path = findPath(enemy.position, player.position)
      enemy.repath = 0.25
    }
    walk(enemy, enemy.path, (guardian ? 1.9 : caster ? 2.25 : scout ? 3.9 : 3.05) * (enemy.slowed > 0 ? 0.45 : 1) * dt)
  }
}
