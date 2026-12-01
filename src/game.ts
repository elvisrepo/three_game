import { clearLine, distance, findPath, walkablePoint, type Point } from './navigation'

export const skills = {
  cleave: { name: 'Cleave', cooldown: 3.5, radius: 2.6, damage: 35 },
  burst: { name: 'Rune Burst', cooldown: 6, radius: 2.5, range: 9, damage: 46 },
} as const

const roomEnemies = [
  { id: 'guard-a', name: 'Gate Guard', kind: 'guard', position: { x: -0.9, z: -2.3 }, maxHp: 76 },
  { id: 'caster-a', name: 'Rune Caster', kind: 'caster', position: { x: -7.5, z: -4.4 }, maxHp: 54 },
  { id: 'guard-b', name: 'Gate Guard', kind: 'guard', position: { x: 1.6, z: -6.1 }, maxHp: 76 },
  { id: 'caster-b', name: 'Rune Caster', kind: 'caster', position: { x: 7.2, z: -6.2 }, maxHp: 54 },
] as const

type Actor = { position: Point; hp: number; maxHp: number; facing: number; flash: number; swing: number; moving: boolean }
type Strike = { center: Point; radius: number; remaining: number; duration: number; damage: number }
type Enemy = Actor & {
  id: string; name: string; kind: 'guard' | 'caster'; active: boolean
  cooldown: number; strike: Strike | null; path: Point[]; repath: number
}
export type Effect = {
  center: Point; radius: number; kind: 'attack' | 'cleave' | 'burst' | 'enemy' | 'rune'
  life: number; duration: number
}
const spawn = { x: 0, z: 6.7 }
const attackRange = 1.65
export const playerMoves = {
  attack: { clip: 'Attack', impact: 0.20, duration: 0.44 },
  cleave: { clip: 'Cleave', impact: 0.25, duration: 0.55 },
  burst: { clip: 'Cast', impact: 0.28, duration: 0.49 },
} as const
type PlayerMove =
  | { kind: 'attack'; target: Enemy }
  | { kind: 'cleave' }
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
  player: Actor = { position: { ...spawn }, hp: 100, maxHp: 100, facing: Math.PI, flash: 0, swing: 0, moving: false }
  enemies: Enemy[] = roomEnemies.map(enemy => ({
    ...enemy, position: { ...enemy.position }, hp: enemy.maxHp, facing: 0, flash: 0, swing: 0,
    moving: false, active: false, strike: null, cooldown: 0.4, path: [], repath: 0,
  }))
  target: Enemy | null = null
  destination: Point | null = null
  path: Point[] = []
  effects: Effect[] = []
  cooldowns = { attack: 0, cleave: 0, burst: 0 }
  playerAction: PlayerAction | null = null
  notice = 'Approach an enemy to begin.'
  phase: 'fighting' | 'defeated' | 'cleared' = 'fighting'
  private chaseRefresh = 0

  move(point: Point) {
    if (!this.player.hp) return
    this.cancelBasicWindup()
    this.target = null
    this.destination = walkablePoint(point)
    this.path = findPath(this.player.position, this.destination)
  }

  select(enemy: Enemy) {
    if (!this.player.hp || !enemy.hp) return
    if (enemy !== this.target) this.cancelBasicWindup()
    this.target = enemy
    enemy.active = true
    this.destination = null
    this.path = []
    this.chaseRefresh = 0
  }

  castCleave() {
    if (!this.canCast('cleave')) return
    this.cooldowns.cleave = skills.cleave.cooldown
    this.playerAction = { kind: 'cleave', elapsed: 0 }
  }

  castBurst(point: Point) {
    if (!this.canCast('burst')) return false
    if (distance(this.player.position, point) > skills.burst.range) {
      this.notice = 'That location is out of range.'
      return false
    }
    this.cooldowns.burst = skills.burst.cooldown
    face(this.player, point)
    this.playerAction = { kind: 'burst', center: { ...point }, elapsed: 0 }
    return true
  }

  canCast(skill: 'cleave' | 'burst') {
    const action = this.playerAction
    return this.phase === 'fighting' && this.cooldowns[skill] === 0
      && (!action || action.kind === 'attack' || action.elapsed >= playerMoves[action.kind].impact)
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
        if (target.hp && distance(this.player.position, target.position) <= attackRange + 0.25
          && clearLine(this.player.position, target.position)) {
          this.effect(target.position, 0.7, 'attack')
          this.hurtEnemy(target, 17)
        }
      } else {
        this.areaHit(action.kind === 'burst' ? action.center : this.player.position, action.kind)
      }
    }
    if (action.elapsed >= duration) this.playerAction = null
  }

  private areaHit(center: Point, skill: 'cleave' | 'burst') {
    const { radius, damage, name } = skills[skill]
    this.effect(center, radius, skill)
    let hits = 0
    for (const enemy of this.enemies) {
      if (!enemy.hp || distance(enemy.position, center) > radius) continue
      if (skill === 'cleave' && !clearLine(center, enemy.position)) continue
      this.hurtEnemy(enemy, damage)
      hits++
    }
    if (this.phase === 'fighting') this.notice = hits ? name + ' hit ' + hits + (hits === 1 ? ' enemy.' : ' enemies.') : name + ' missed.'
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
    if (this.enemies.every(unit => unit.hp === 0)) {
      this.phase = 'cleared'
      this.notice = 'All enemies defeated.'
    }
  }

  private effect(center: Point, radius: number, kind: Effect['kind']) {
    const duration = 0.44
    this.effects.push({ center: { ...center }, radius, kind, life: duration, duration })
  }

  step(dt: number) {
    this.effects = this.effects.filter(effect => (effect.life -= dt) > 0)
    for (const actor of [this.player, ...this.enemies]) {
      actor.flash = Math.max(0, actor.flash - dt)
      actor.swing = Math.max(0, actor.swing - dt)
      actor.moving = false
    }
    if (!this.player.hp) return
    for (const key of ['attack', 'cleave', 'burst'] as const) {
      this.cooldowns[key] = Math.max(0, this.cooldowns[key] - dt)
    }
    const player = this.player
    this.stepPlayerAction(dt)
    if (this.target) {
      const target = this.target
      if (distance(player.position, target.position) <= attackRange && clearLine(player.position, target.position)) {
        this.path = []
        if (this.playerAction?.kind !== 'burst') face(player, target.position)
        if (!this.playerAction && this.cooldowns.attack === 0) {
          this.cooldowns.attack = 0.82
          this.playerAction = { kind: 'attack', target, elapsed: 0 }
        }
      } else if ((this.chaseRefresh -= dt) <= 0) {
        this.path = findPath(player.position, target.position)
        this.chaseRefresh = 0.2
      }
    }
    walk(player, this.path, 6.1 * dt)
    if (this.path.length === 0) this.destination = null
    for (const enemy of this.enemies) {
      if (!enemy.hp || !player.hp) continue
      this.stepEnemy(enemy, dt)
    }
  }

  private stepEnemy(enemy: Enemy, dt: number) {
    const player = this.player
    const gap = distance(enemy.position, player.position)
    const guard = enemy.kind === 'guard'
    if (!enemy.active) {
      if (gap > (guard ? 5.4 : 6.5) || !clearLine(enemy.position, player.position)) return
      enemy.active = true
      this.notice = enemy.name + ' is approaching.'
    }
    if (enemy.strike) {
      const strike = enemy.strike
      strike.remaining -= dt
      if (strike.remaining > 0) return
      enemy.strike = null
      enemy.swing = 0.32
      enemy.cooldown = guard ? 1.05 : 1.55
      this.effect(strike.center, strike.radius, guard ? 'enemy' : 'rune')
      if (distance(player.position, strike.center) <= strike.radius) {
        player.hp = Math.max(0, player.hp - strike.damage)
        player.flash = 0.25
        this.notice = enemy.name + ' hit you for ' + strike.damage + '.'
        if (!player.hp) {
          this.phase = 'defeated'
          this.playerAction = null
          this.notice = 'You fell in the training yard.'
          this.destination = null
          this.target = null
          this.enemies.forEach(unit => { unit.strike = null })
        }
      }
      return
    }
    enemy.cooldown = Math.max(0, enemy.cooldown - dt)
    if (gap <= (guard ? 2.15 : 7.2) && clearLine(enemy.position, player.position)) {
      face(enemy, player.position)
      if (enemy.cooldown > 0) return
      const duration = guard ? 1.05 : 1.22
      enemy.strike = {
        center: guard ? {
          x: enemy.position.x + 0.82 * Math.sin(enemy.facing),
          z: enemy.position.z + 0.82 * Math.cos(enemy.facing),
        } : { ...player.position },
        radius: guard ? 2.15 : 1.65, duration, remaining: duration, damage: guard ? 23 : 18,
      }
      return
    }
    if ((enemy.repath -= dt) <= 0) {
      enemy.path = findPath(enemy.position, player.position)
      enemy.repath = 0.25
    }
    walk(enemy, enemy.path, (guard ? 3.05 : 2.25) * dt)
  }
}
