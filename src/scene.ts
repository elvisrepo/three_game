import { buildPlayground } from './playground-view'
import { bossRoomEntry, playgroundBounds, waterBossEntry, waterBossId, waterSweepTiming } from './playground'
import * as THREE from 'three'
import { Game, playerMoves, type Effect, type MageEffectKind } from './game'
import { loadCharacter, loadEnemyCharacter, type Character } from './characters'
import { buildCourtyard } from './courtyard'
import { buildCity, buildCrucible, buildField } from './regions-view'
import { buildPortal } from './portal-view'
import { isMageEffect, MageEffects } from './mage-effects'
import { isDrawnSpell, pathSampleLimit } from './path-casting'
import type { PathCastingRuntime } from './path-casting-vfx/runtime.js'
import { AbilityEffects } from './ability-effects'
import { abilities, type AbilityCast, type AbilityId } from './abilities'
import { gen2BankFor, type Gen2Bank } from './gen2-spells'
import type { CombatOverlap, LiveGen2Runtime, SharedCombatId } from './gen2-vfx/runtime.js'
import type { LinearExtRuntime } from './linear-ext-vfx/runtime.js'
import { isLinearExtSpell, isSharedLinearExt, type LinearExtSpellId, type SharedLinearExtId } from './linear-ext-spells'
import type { CinematicLoadProgress, CinematicRuntime } from './cinematic-vfx/runtime.js'
import { crucibleReturnPortal, fieldBounds, regions, type EnemyKind, type Zone } from './world'
import { enemyTargetHitbox, TargetHitboxView, type TargetHitboxScale } from './target-hitbox'
import { LabEnemySpellView } from './lab-enemy-spell-view'
import { snare } from './archery'
import type { HeatLane } from './pumpworks'
import { breathHalfAngle, dragonClip, dragonTiming } from './dragon'
import { sweepHalfAngle } from './guardian'
import { crucibleBridge, crucibleChamber, crucibleTiming } from './crucible'
import { CrucibleEffects } from './crucible-effects'
import { StormDragonView, stormFlightLift } from './storm-dragon-view'
import { worldPixelRatio } from './render-resolution'
import { type Point } from './navigation'

type ArenaMap = { room: THREE.Group; update(time: number): void }

const environmentSensitiveOverlaps = ['novaBeam', 'voltaicSnare', 'glacialCrown'] as const
const sharedCombatIds = new Set<AbilityId>(['frostLance', 'stormLance', 'cinderFall', 'novaBeam', 'voltaicSnare', 'glacialCrown'] satisfies SharedCombatId[])
const combatDefaultZoom = 1.18
const playgroundDefaultZoom = 1.04

export function usesCombatViewport(game: Pick<Game, 'zone' | 'spellLab' | 'playground'>) {
  return !!game.playground || game.zone === 'crucible' || game.zone === 'field' || game.spellLab && game.zone === 'yard'
}
const material = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 })
const dark = material(0x272e27)
export type AimIndicator = { point: Point; valid: boolean; radius: number; arrowEnd?: Point; attackMove?: boolean }

const white = new THREE.Color(0xffe8c6)

function facingMarker() {
  const arrow = new THREE.Shape()
  arrow.moveTo(-0.18, 0)
  arrow.lineTo(0, 0.25)
  arrow.lineTo(0.18, 0)
  arrow.lineTo(0, 0.075)
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(arrow), new THREE.MeshBasicMaterial({
    color: 0xc0e8ff, transparent: true, opacity: 0.95, depthWrite: false,
  }))
  mesh.rotation.x = Math.PI / 2
  mesh.material.side = THREE.DoubleSide
  mesh.position.z = 0.65
  const group = new THREE.Group()
  group.add(mesh)
  return group
}

function box(parent: THREE.Object3D, surface: THREE.Material, width: number, height: number, depth: number, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), surface)
  mesh.position.set(x, y, z)
  mesh.castShadow = height > 0.2
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function marker(color: number, width = Math.PI * 2) {
  const group = new THREE.Group()
  const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 48, -width / 2, width), new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.17, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }))
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.945, 1, 48, 1, -width / 2, width), new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.92, depthWrite: false,
  }))
  for (const mesh of [fill, rim]) {
    mesh.rotation.x = -Math.PI / 2
    group.add(mesh)
  }
  rim.position.y = 0.006
  return { group, fill, rim }
}
type Marker = ReturnType<typeof marker>

const sparkShape = new THREE.OctahedronGeometry(1)
const streakShape = new THREE.BoxGeometry(1, 1, 1)
const chargeSurface = new THREE.MeshBasicMaterial({ color: 0xf7acff })

function runeCharge() {
  const group = new THREE.Group()
  for (let i = 0; i < 4; i++) {
    const mote = new THREE.Mesh(sparkShape, chargeSurface)
    mote.scale.set(0.068, 0.12, 0.068)
    group.add(mote)
  }
  group.visible = false
  return group
}

function lootChest() {
  const chest = new THREE.Group()
  const oak = material(0x745136)
  const brass = material(0xc7a562)
  const lit = new THREE.MeshBasicMaterial({ color: 0xffdb8c })
  box(chest, oak, 1.02, 0.51, 0.72, 0, 0.29, 0)
  box(chest, oak, 1.12, 0.17, 0.78, 0, 0.61, 0)
  for (const x of [-0.32, 0.32]) {
    box(chest, brass, 0.085, 0.61, 0.76, x, 0.36, 0)
    box(chest, brass, 0.094, 0.042, 0.81, x, 0.70, 0)
  }
  box(chest, lit, 0.14, 0.13, 0.042, 0, 0.48, 0.393)
  chest.rotation.y = 0.13
  return chest
}

function impactEffect() {
  const circle = marker(0xffffff)
  const group = new THREE.Group()
  const fan = marker(0xffae78, sweepHalfAngle * 2)
  const breath = marker(0xff7c48, breathHalfAngle * 2)
  group.add(circle.group, fan.group, breath.group)
  const surface = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
  const streakSurface = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
  const streak = new THREE.Mesh(streakShape, streakSurface)
  group.add(streak)
  const sparks = Array.from({ length: 10 }, (_, index) => {
    const spark = new THREE.Mesh(sparkShape, surface)
    group.add(spark)
    return { spark, angle: index * 2.39996 }
  })
  return { group, circle, fan, breath, surface, sparks, streak, streakSurface }
}

function placeMarker(item: Marker, point: Point, radius: number, y = 0.024) {
  item.group.position.set(point.x, y, point.z)
  item.group.scale.set(radius, 1, radius)
  item.group.visible = true
}

function fighter(kind: 'player' | 'mage' | 'archer' | 'storm-dragon' | EnemyKind) {
  const group = new THREE.Group()
  const rig = new THREE.Group()
  group.add(rig)
  const palette = kind === 'player' ? 0x95ce90 : kind === 'guard' ? 0xb8684b : 0xb48dc1
  const cloth = material(palette)
  const metal = material(kind === 'player' ? 0xc9d5ba : 0x927f6a)
  const legs = [-0.19, 0.19].map(x => box(rig, dark, 0.23, 0.51, 0.33, x, 0.32, 0))
  box(rig, cloth, kind === 'guard' ? 0.86 : 0.64, 0.68, 0.42, 0, 0.87, 0)
  box(rig, metal, 0.38, 0.37, 0.37, 0, 1.42, 0.035)
  box(rig, dark, 0.28, 0.078, 0.045, 0, 1.44, 0.24)
  box(rig, cloth, 0.21, 0.44, 0.27, -0.42, 0.94, 0)
  const weapon = new THREE.Group()
  weapon.position.set(0.44, 0.95, 0.11)
  rig.add(weapon)
  box(weapon, cloth, 0.22, 0.4, 0.26, 0, -0.06, 0)
  if (kind === 'caster') {
    box(weapon, dark, 0.085, 1.58, 0.085, 0.03, 0.03, 0.21)
    box(weapon, material(0xe1a7f6), 0.19, 0.24, 0.19, 0.03, 0.88, 0.21).rotation.z = Math.PI / 4
    box(rig, cloth, 0.57, 0.62, 0.11, 0, 0.79, -0.25)
  } else {
    box(weapon, metal, 0.14, 0.73, 0.085, 0, 0.2, 0.25).rotation.x = 0.26
    box(weapon, metal, 0.36, 0.08, 0.13, 0, -0.17, 0.2)
  }
  if (kind === 'guard') rig.scale.setScalar(1.16)
  const model = { group, rig, legs, weapon, cloth, palette, character: null as Character | null, fellAt: null as number | null }
  const load = kind === 'player'
    ? loadCharacter('mixamo-warrior').catch(error => {
      console.warn('Could not load Mixamo warrior', error)
      return loadCharacter('novice')
    })
    : kind === 'storm-dragon' || kind === 'archer' || kind === 'mage' ? loadCharacter(kind) : loadEnemyCharacter(kind)
  const ready = load.then(character => {
    group.remove(rig)
    group.add(character.root)
    model.character = character
  }).catch(error => console.warn('Could not load ' + kind + ' model', error))
  return Object.assign(model, { ready })
}

export class ArenaView {
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera(-16, 16, 12, -12, 0.1, 110)
  private renderer: THREE.WebGLRenderer
  private displayPixelRatio = 0
  private ray = new THREE.Raycaster()
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private warrior = fighter('player')
  private mage = fighter('mage')
  private archer = fighter('archer')
  private stormView?: StormDragonView
  private stormDragon?: ReturnType<typeof fighter>
  private player = this.warrior
  private enemyModels = new Map<string, ReturnType<typeof fighter>>()
  private enemies: ReturnType<typeof fighter>[] = []
  private priorEnemies: Game['enemies'] | null = null
  private enemyHitboxes?: THREE.Group
  private labHitboxScales = new Map<EnemyKind, TargetHitboxScale>()
  private zone: Zone | null = null
  private strikes: Marker[]
  private sweep = marker(0xff7548, sweepHalfAngle * 2)
  private breath = marker(0xff8148, breathHalfAngle * 2)
  private heatTiles = Array.from({ length: 2 }, () => {
    const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
    const group = new THREE.Group()
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    mesh.rotation.x = -Math.PI / 2
    group.add(mesh)
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry),
      new THREE.LineBasicMaterial({ color: 0xffb66c }))
    edge.rotation.x = -Math.PI / 2
    edge.position.y = 0.004
    group.add(edge)
    return { group, material, border: edge.material }
  })
  private sigils = [marker(0xff7548), marker(0xff7548)]
  private charges: THREE.Group[]
  private maps: Record<'city' | 'field' | 'yard', ArenaMap> & Partial<Record<Zone, ArenaMap>> = {
    city: buildCity(), field: buildField(), yard: buildCourtyard(),
  }
  private playgroundView?: ReturnType<typeof buildPlayground>
  private portal = buildPortal()
  private crucibleExitPortal?: ReturnType<typeof buildPortal>
  private crucibleEntranceMarker?: THREE.Group
  private crucibleGate?: THREE.Object3D
  private crucibleEffects?: CrucibleEffects
  private mageEffects = new MageEffects()
  private abilityEffects = new AbilityEffects()
  private labEnemySpellView?: LabEnemySpellView
  private facing = facingMarker()
  private selection = marker(0xf4bb7f)
  private feet = marker(0xb8edaa)
  private destination = marker(0xb8edaa)
  private aimMarker = marker(0x9addf6)
  private aimLine = new THREE.Mesh(streakShape, new THREE.MeshBasicMaterial({
    color: 0xf5d18b, transparent: true, opacity: 0.62, depthWrite: false,
  }))
  private snareMark = marker(0xa9df9e)
  private drawnPath = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    color: 0xffb175, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide,
  }))
  private pathEnd = marker(0xffa76b)
  private arrowModels: THREE.Group[] = []
  private rewardMarker = marker(0xf3bd65)
  private rewardChest = lootChest()
  private ward = marker(0x81e4e2)
  private effects: ReturnType<typeof impactEffect>[] = []
  private zoomLevel = 1
  private combatZooms = new Map<Zone, number>()
  private combatFraming = false
  private resetView = true
  private cameraFocus = new THREE.Vector3()
  private priorViewTime: number | undefined
  private readonly sharedCinematicSpells = new Set<AbilityId>()
  private cinematics: CinematicRuntime | undefined
  private linearExt: LinearExtRuntime | undefined
  private linearExtActive = false
  private pathCasting: PathCastingRuntime | undefined
  private gen2?: LiveGen2Runtime
  private gen2Loading = Promise.resolve()
  private preparingGen2 = false
  private gen2Prepared = new Set<AbilityId>()
  private sharedCombatSpells = new Set<AbilityId>()
  private sharedPathCasting = false
  private readonly sharedLinearExtSpells = new Set<AbilityId>()
  private preparingLabEnemyVfx = false
  private gen2Active: Gen2Bank | undefined
  readonly canvas: HTMLCanvasElement

  constructor(private host: HTMLElement, game: Game, private readonly useCombatFraming = true) {
    if (game.playground) {
      this.playgroundView = buildPlayground(game.playground)
      this.maps.yard = this.playgroundView
    }
    this.scene.add(this.mageEffects.group, this.abilityEffects.group, this.facing)
    if (game.spellLab) {
      this.labEnemySpellView = new LabEnemySpellView()
      this.scene.add(this.labEnemySpellView.group)
    }
    this.scene.background = new THREE.Color(0x182025)
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.canvas = this.renderer.domElement
    host.append(this.canvas)
    this.camera.position.set(5, 25, 20)
    this.camera.lookAt(0, 0, 0)
    const sun = new THREE.DirectionalLight(0xffedda, 2.12)
    sun.position.set(-8, 20, 10)
    sun.castShadow = true
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, far: 55 })
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.normalBias = 0.035
    this.scene.add(sun, new THREE.HemisphereLight(0xe5f1ff, 0x343f44, 1.75))
    for (const map of Object.values(this.maps)) this.scene.add(map.room)
    for (const [zone, region] of Object.entries(regions)) {
      for (const landmark of region.landmarks) {
        if (landmark.id === 'loot' || landmark.id === 'portal' || landmark.id === 'return-portal') continue
        const site = marker(0x9adbc0)
        site.fill.material.opacity = 0.10
        site.rim.material.opacity = 0.74
        placeMarker(site, landmark.position, 0.98, 0.018)
        this.maps[zone as Zone]?.room.add(site.group)
      }
    }
    this.maps.city?.room.add(this.portal.group)
    const markerCount = Math.max(regions.field.enemies.length + 1, game.enemies.length)
    this.strikes = Array.from({ length: markerCount }, () => marker(0xff7548))
    this.charges = Array.from({ length: markerCount }, () => runeCharge())
    this.scene.add(...this.charges, this.sweep.group, this.breath.group, ...this.sigils.map(item => item.group), ...this.heatTiles.map(tile => tile.group))
    this.scene.add(this.player.group)
    this.scene.add(this.aimLine)
    this.drawnPath.geometry.setAttribute('position',
      new THREE.BufferAttribute(new Float32Array(pathSampleLimit * 12 * 3), 3).setUsage(THREE.DynamicDrawUsage))
    this.drawnPath.frustumCulled = false
    this.drawnPath.renderOrder = 2
    this.pathEnd.fill.material.opacity = 0.12
    this.pathEnd.rim.material.opacity = 0.65
    this.scene.add(this.drawnPath, this.pathEnd.group)
    this.setDrawnPath([])
    this.scene.add(...[this.selection, this.feet, this.destination, this.aimMarker, this.ward, this.snareMark, ...this.strikes].map(item => item.group))
    this.syncWorld(game)
    new ResizeObserver(() => this.resize()).observe(host)
    this.resize()
  }

  private syncWorld(game: Game) {
    if (this.zone !== game.zone) {
      if (game.zone === 'crucible' && !this.maps.crucible) {
        const map = buildCrucible()
        this.maps.crucible = map
        this.crucibleGate = map.room.getObjectByName('CrucibleGate')
        const entrance = regions.crucible.landmarks.find(site => site.id === 'city')!
        const entranceMarker = marker(0x9adbc0)
        placeMarker(entranceMarker, entrance.position, 0.78, 0.018)
        this.crucibleEntranceMarker = entranceMarker.group
        this.crucibleExitPortal = buildPortal(crucibleReturnPortal, 'Crucible return portal')
        this.crucibleExitPortal.group.visible = false
        map.room.add(entranceMarker.group, this.crucibleExitPortal.group)
        this.scene.add(map.room)
      }
      this.zone = game.zone
      this.combatFraming = this.useCombatFraming && usesCombatViewport(game)
      const defaultZoom = game.playground ? playgroundDefaultZoom : combatDefaultZoom
      this.camera.zoom = this.combatFraming ? this.combatZooms.get(game.zone) ?? defaultZoom : this.zoomLevel
      this.camera.updateProjectionMatrix()
      for (const [zone, map] of Object.entries(this.maps)) map.room.visible = zone === game.zone
      this.scene.background = new THREE.Color(game.zone === 'crucible' ? 0x131a26 : game.zone === 'field' ? 0x252f27 : 0x182025)
      const chestSite = game.region.landmarks.find(landmark => landmark.id === 'loot')
      if (chestSite) {
        placeMarker(this.rewardMarker, chestSite.position, 0.98, 0.018)
        this.rewardChest.position.set(chestSite.position.x, 0, chestSite.position.z)
        this.maps[game.zone]?.room.add(this.rewardMarker.group, this.rewardChest)
      }
      this.resetTracking()
    }
    const player = game.appearance === 'storm-dragon' ? (this.stormDragon ??= fighter('storm-dragon'))
      : game.className === 'Mage' ? this.mage : game.className === 'Archer' ? this.archer : this.warrior
    if (this.player !== player) {
      this.scene.remove(this.player.group)
      this.player = player
      this.scene.add(player.group)
    }
    if (this.priorEnemies === game.enemies) return
    const prior = this.priorEnemies
    this.priorEnemies = game.enemies
    if (!this.crucibleEffects && game.enemies.some(enemy => enemy.kind === 'veyr')) {
      this.crucibleEffects = new CrucibleEffects()
      this.scene.add(this.crucibleEffects.group)
    }
    while (this.strikes.length < game.enemies.length) {
      const strike = marker(0xff7548)
      const charge = runeCharge()
      this.strikes.push(strike)
      this.charges.push(charge)
      this.scene.add(strike.group, charge)
    }
    for (const model of this.enemies) this.scene.remove(model.group)
    for (const item of this.strikes) item.group.visible = false
    for (const charge of this.charges) if (charge) charge.visible = false
    this.enemies = game.enemies.map((enemy, index) => {
      const key = game.zone + '/' + enemy.id + '/' + enemy.kind
      const model = this.enemyModels.get(key) ?? fighter(enemy.kind)
      this.enemyModels.set(key, model)
      if (!prior?.includes(enemy)) model.fellAt = null
      model.group.position.set(enemy.position.x, 0, enemy.position.z)
      if (enemy.kind === 'demon') model.group.scale.setScalar(0.94 + (index % 3) * 0.06)
      this.scene.add(model.group)
      return model
    })
  }

  project(point: Point, height = 0.1) {
    const screen = new THREE.Vector3(point.x, height, point.z).project(this.camera)
    return { left: (screen.x + 1) * 50, top: (1 - screen.y) * 50 }
  }

  private resize() {
    if (this.canvas.parentElement !== this.host) return
    const width = this.host.clientWidth
    const height = this.host.clientHeight
    if (!width || !height) return
    const aspect = width / height
    const vertical = Math.max(11, 15.8 / aspect)
    Object.assign(this.camera, { left: -vertical * aspect, right: vertical * aspect, top: vertical, bottom: -vertical })
    this.camera.updateProjectionMatrix()
    const ratio = worldPixelRatio(width, height, 1.65)
    this.displayPixelRatio = window.devicePixelRatio
    this.renderer.setDrawingBufferSize(width, height, ratio)
    this.pathCasting?.setSize(width, height, ratio)
    this.cinematics?.setSize(width, height, ratio)
    this.linearExt?.setSize(width, height, ratio)
    if (!this.preparingGen2) this.gen2?.setSize(width, height)
  }

  mountVfxCanvas(stage: HTMLElement) {
    stage.append(this.canvas)
  }

  restoreVfxCanvas() {
    this.host.prepend(this.canvas)
    this.resize()
  }

  renderVfxPreview(scene: THREE.Scene, camera: THREE.OrthographicCamera, width: number, height: number) {
    const ratio = worldPixelRatio(width, height, 1.65)
    const size = this.renderer.getSize(new THREE.Vector2())
    if (size.x !== width || size.y !== height || this.renderer.getPixelRatio() !== ratio) {
      this.renderer.setDrawingBufferSize(width, height, ratio)
    }
    const vertical = Math.max(6.3, 8.7 * height / width)
    const horizontal = vertical * width / height
    Object.assign(camera, { left: -horizontal, right: horizontal, top: vertical, bottom: -vertical })
    camera.updateProjectionMatrix()
    this.renderer.render(scene, camera)
  }

  gen2Backend() { return this.gen2?.backend }

  sharedCombatBackend(id: AbilityId) {
    return this.sharedCombatSpells.has(id) ? this.gen2?.backend : undefined
  }

  sharedPathBackend() {
    return this.sharedPathCasting ? this.gen2?.backend : undefined
  }

  benchmarkGraphics() {
    const gl = this.renderer.getContext()
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    const device = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : undefined
    return {
      device: typeof device === 'string' ? device : undefined,
      main: this.canvas,
      shared: this.gen2?.canvas,
    }
  }

  loadGen2(bank: Gen2Bank, onSpellsPrepared: (prepared: number, total: number) => void, spells: readonly AbilityId[]) {
    return this.queueSharedVfx(async (runtime, camera) => {
      const pending = spells.filter(id => !this.gen2Prepared.has(id))
      const cached = spells.length - pending.length
      if (!pending.length) {
        onSpellsPrepared(spells.length, spells.length)
        return
      }
      await runtime.prepare(bank, camera, prepared => onSpellsPrepared(cached + prepared, spells.length), pending)
      await this.refreshEnvironmentOverlaps(runtime, camera)
      for (const id of pending) this.gen2Prepared.add(id)
    })
  }

  private async refreshEnvironmentOverlaps(runtime: LiveGen2Runtime, camera: THREE.OrthographicCamera) {
    // The shared HDR environment changes the overlap shader cache keys.
    for (const partner of environmentSensitiveOverlaps) {
      await this.warmCombatOverlap(runtime, camera, partner).catch(error => console.warn('Combat overlap warm-up could not finish.', error))
    }
  }

  private queueSharedVfx(prepare: (runtime: LiveGen2Runtime, camera: THREE.OrthographicCamera) => Promise<void>) {
    const task = this.gen2Loading.catch(() => {}).then(() => this.prepareSharedVfx(prepare))
    this.gen2Loading = task
    return task
  }

  private async prepareSharedVfx(prepare: (runtime: LiveGen2Runtime, camera: THREE.OrthographicCamera) => Promise<void>) {
    if (!import.meta.env.DEV) return
    const camera = this.camera.clone()
    this.preparingGen2 = true
    try {
      if (!this.gen2) {
        const { createLiveGen2Runtime } = await import('./gen2-vfx/runtime.js')
        const forceWebGL = new URLSearchParams(location.search).get('spell-backend') === 'webgl'
        this.gen2 = await createLiveGen2Runtime(this.host.clientWidth, this.host.clientHeight, forceWebGL)
        this.gen2.canvas.hidden = true
        this.host.append(this.gen2.canvas)
      }
      await prepare(this.gen2, camera)
    } finally {
      this.preparingGen2 = false
      this.resize()
    }
  }

  async prepareLabEnemyVfx(spells: readonly AbilityId[], onProgress: (prepared: number, total: number) => void) {
    const pending = spells.filter(id => (gen2BankFor(id) || sharedCombatIds.has(id) || isDrawnSpell(id) || isSharedLinearExt(id)) && !this.gen2Prepared.has(id))
    if (!pending.length) return
    this.preparingLabEnemyVfx = true
    let completed = 0
    try {
      const combat = pending.filter(id => sharedCombatIds.has(id))
      if (combat.length) {
        await this.loadCombat(ready => onProgress(ready, pending.length), combat)
        completed += combat.length
      }
      const drawn = pending.filter(isDrawnSpell)
      if (drawn.length) {
        await this.loadPathCasting(ready => onProgress(completed + ready, pending.length), drawn)
        completed += drawn.length
      }
      const linear = pending.filter(isSharedLinearExt)
      if (linear.length) {
        await this.loadLinearExt(ready => onProgress(completed + ready, pending.length), linear)
        completed += linear.length
      }
      for (const bank of ['gen2', 'gen2-vol2'] as const) {
        const ids = pending.filter(id => gen2BankFor(id) === bank)
        if (!ids.length) continue
        onProgress(completed, pending.length)
        await this.loadGen2(bank, prepared => onProgress(completed + prepared, pending.length), ids)
        completed += ids.length
      }
    } finally {
      this.preparingLabEnemyVfx = false
    }
  }

  setGen2Active(bank: Gen2Bank | undefined) {
    this.gen2Active = bank
  }

  async prepareCombatOverlap(partner: CombatOverlap) {
    if (!this.gen2?.needsCombatOverlap(partner)) return
    await this.queueSharedVfx((runtime, camera) => this.warmCombatOverlap(runtime, camera, partner))
  }

  private async warmCombatOverlap(runtime: LiveGen2Runtime, camera: THREE.OrthographicCamera, partner: CombatOverlap) {
    if (!runtime.needsCombatOverlap(partner)) return
    const actors = [this.player, ...this.enemies]
    await Promise.all(actors.map(actor => actor.ready))
    runtime.prepareCombatOverlap(partner, camera, actors.map(actor => actor.group), this.scene,
      () => this.renderer.render(this.scene, camera))
    if (partner === 'stormLance') {
      // Charge the main WebGL driver's pending two-light draw work to loading.
      this.renderer.getContext().finish()
    }
  }

  async loadCombat(onProgress: (prepared: number, total: number) => void, spells: readonly AbilityId[],
    renderer: 'shared' | 'legacy' = 'shared', warmOverlap = true) {
    if (!import.meta.env.DEV) return
    await this.player.ready
    const camera = this.camera.clone()
    camera.position.sub(this.cameraFocus)
    camera.lookAt(0, 0, 0)
    camera.zoom = 1
    camera.updateProjectionMatrix()
    const shared = renderer === 'shared' ? spells.filter((id): id is SharedCombatId => sharedCombatIds.has(id)) : []
    const legacy = spells.filter(id => !shared.some(spell => spell === id))
    const drawLegacy = () => this.renderer.render(this.scene, camera)
    const report = (prepared: number) => {
      if (prepared < spells.length) onProgress(prepared, spells.length)
    }
    report(0)
    for (const [index, id] of shared.entries()) {
      if (!this.gen2Prepared.has(id)) {
        try {
          const actors = [this.player, ...this.enemies]
          await Promise.all(actors.map(actor => actor.ready))
          await this.queueSharedVfx(runtime => runtime.prepareCombat(id, camera, actors.map(actor => actor.group), this.scene, drawLegacy))
          this.sharedCombatSpells.add(id)
        } catch (error) {
          console.warn(abilities[id].name + ' is using the legacy effect after shared-renderer preparation failed.', error)
          await this.abilityEffects.prepare(drawLegacy, () => {}, [id])
        }
        this.gen2Prepared.add(id)
      }
      report(index + 1)
    }
    if (legacy.length) {
      await this.abilityEffects.prepare(drawLegacy, prepared => report(prepared + shared.length), legacy)
    }
    if (shared.length && warmOverlap) {
      for (const partner of ['stormLance', ...environmentSensitiveOverlaps] as const) {
        await this.prepareCombatOverlap(partner).catch(error => console.warn('Combat overlap warm-up could not finish.', error))
      }
    }
    onProgress(spells.length, spells.length)
  }

  async loadPathCasting(onProgress: (prepared: number, total: number) => void, spells: readonly AbilityId[]) {
    if (!import.meta.env.DEV) return
    const pending = spells.filter(id => !this.gen2Prepared.has(id))
    const cached = spells.length - pending.length
    if (!pending.length) {
      onProgress(spells.length, spells.length)
      return
    }
    const report = (prepared: number) => onProgress(cached + prepared, spells.length)
    if (!this.pathCasting) {
      try {
        await this.queueSharedVfx(async (runtime, camera) => {
          const actors = [this.player, ...this.enemies]
          await Promise.all(actors.map(actor => actor.ready))
          await runtime.preparePathCasting(camera, report, pending, actors.map(actor => actor.group))
          await this.refreshEnvironmentOverlaps(runtime, camera)
          this.sharedPathCasting = true
          for (const id of pending) this.gen2Prepared.add(id)
        })
        return
      } catch (error) {
        this.gen2?.disablePathCasting()
        this.sharedPathCasting = false
        console.warn('Path Casting is using the legacy effect after shared-renderer preparation failed.', error)
      }
    }
    if (this.pathCasting) await this.pathCasting.prepare(report, pending)
    else {
      const { createPathCastingRuntime } = await import('./path-casting-vfx/runtime.js')
      this.pathCasting = await createPathCastingRuntime({
        renderer: this.renderer, scene: this.scene, camera: this.camera,
      }, report, pending)
    }
    for (const id of pending) this.gen2Prepared.add(id)
    this.resize()
  }

  setDrawnPath(path: readonly Point[], color = 0xffa76b, radius = 0) {
    const positions = this.drawnPath.geometry.getAttribute('position')
    let count = 0
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]
      const b = path[i]
      const length = Math.hypot(b.x - a.x, b.z - a.z)
      if (length < 0.001) continue
      const x = 0.045 * (b.z - a.z) / length
      const z = 0.045 * (a.x - b.x) / length
      positions.setXYZ(count++, a.x + x, 0.06, a.z + z)
      positions.setXYZ(count++, a.x - x, 0.06, a.z - z)
      positions.setXYZ(count++, b.x + x, 0.06, b.z + z)
      positions.setXYZ(count++, b.x + x, 0.06, b.z + z)
      positions.setXYZ(count++, a.x - x, 0.06, a.z - z)
      positions.setXYZ(count++, b.x - x, 0.06, b.z - z)
    }
    positions.needsUpdate = true
    this.drawnPath.geometry.setDrawRange(0, count)
    this.drawnPath.visible = this.pathEnd.group.visible = count > 0
    if (count) {
      this.drawnPath.material.color.setHex(color)
      this.pathEnd.fill.material.color.setHex(color)
      this.pathEnd.rim.material.color.setHex(color)
      placeMarker(this.pathEnd, path[path.length - 1], radius, 0.05)
    }
  }

  async loadLinearExt(onProgress: (prepared: number, total: number) => void, spells: readonly AbilityId[]) {
    if (!import.meta.env.DEV) return
    const pending = spells.filter((id): id is SharedLinearExtId => isSharedLinearExt(id) && !this.sharedLinearExtSpells.has(id))
    for (const [index, id] of pending.entries()) {
      onProgress(index, spells.length)
      try {
        await this.queueSharedVfx(async (runtime, camera) => {
          const actors = [this.player, ...this.enemies]
          await Promise.all(actors.map(actor => actor.ready))
          if (runtime.backend !== 'WebGL 2' && id !== 'firePortal' && id !== 'verdantGate') return
          await runtime.prepareLinearExt(id, camera, actors.map(actor => actor.group))
          this.sharedLinearExtSpells.add(id)
          await this.refreshEnvironmentOverlaps(runtime, camera)
        })
      } catch (error) {
        console.warn(abilities[id].name + ' is using its original effect after shared-renderer preparation failed.', error)
      }
    }
    const legacy = spells.filter(id => !this.sharedLinearExtSpells.has(id))
    const shared = spells.length - legacy.length
    const report = (ready: number) => onProgress(shared + ready, spells.length)
    report(0)
    if (!legacy.length) {
      for (const id of pending) this.gen2Prepared.add(id)
      return
    }
    if (this.linearExt) await this.linearExt.prepare(report, legacy)
    else {
      const { createLinearExtRuntime } = await import('./linear-ext-vfx/runtime.js')
      await this.player.ready
      this.linearExt = await createLinearExtRuntime({
        renderer: this.renderer, scene: this.scene, camera: this.camera,
        player: this.player.group, rig: this.player.character?.root,
      }, report, legacy)
    }
    for (const id of spells) if (isSharedLinearExt(id)) this.gen2Prepared.add(id)
    this.resize()
  }

  sharedLinearExtBackend(id: AbilityId) {
    return this.sharedLinearExtSpells.has(id) ? this.gen2?.backend : undefined
  }

  setLinearExtActive(active: boolean, preserveCasts = false) {
    if (this.linearExtActive === active) return
    this.linearExtActive = active
    if (!active && !preserveCasts) {
      this.linearExt?.reset()
      this.gen2?.resetLinearExt()
    }
  }

  isLinearExtBoostActive(id: LinearExtSpellId) { return this.gen2?.isLinearExtBoostActive(id) || this.linearExt?.isBoostActive(id) || false }

  async loadCinematics(onProgress: CinematicLoadProgress, spells: readonly AbilityId[]) {
    if (!import.meta.env.DEV) return
    const handsPoint = (out: THREE.Vector3) => {
      const root = this.player.character?.root
      const hand = root?.getObjectByName('HandR') ?? root?.getObjectByName('R_Hand')
      if (hand) return hand.getWorldPosition(out)
      return this.player.group.getWorldPosition(out).add(new THREE.Vector3(0, 1.12, 0))
    }
    const pending = spells.filter(id => !this.sharedCinematicSpells.has(id))
    if (!pending.length) return
    try {
      await this.queueSharedVfx(async (runtime, camera) => {
        if (runtime.backend !== 'WebGL 2') return
        const actors = [this.player, ...this.enemies]
        await Promise.all(actors.map(actor => actor.ready))
        await runtime.prepareCinematic(camera, onProgress, pending, actors.map(actor => actor.group), handsPoint)
        for (const id of pending) this.sharedCinematicSpells.add(id)
      })
    } catch (error) {
      console.warn('Cinematic is using its original effects after shared-renderer preparation failed.', error)
    }
    if (pending.some(id => !this.sharedCinematicSpells.has(id))) {
      if (this.cinematics) await this.cinematics.prepare(this.scene, onProgress, pending)
      else {
        const { createCinematicRuntime } = await import('./cinematic-vfx/runtime.js')
        this.cinematics = await createCinematicRuntime({
          renderer: this.renderer, scene: this.scene, camera: this.camera, yard: this.maps.yard.room, handsPoint,
        }, onProgress, pending)
      }
    }
    this.resize()
  }

  zoom(delta: number) {
    const followsPlayer = this.zone === 'crucible' || !!this.playgroundView
    const zoom = THREE.MathUtils.clamp(this.camera.zoom * Math.exp(-delta * 0.0012), followsPlayer ? 0.72 : 0.85, 1.7)
    if (this.combatFraming && this.zone) this.combatZooms.set(this.zone, zoom)
    else this.zoomLevel = zoom
    this.camera.zoom = zoom
    this.camera.updateProjectionMatrix()
  }

  resetTracking() {
    this.resetView = true
  }

  private aimRay(event: MouseEvent) {
    const rect = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2,
    ), this.camera)
  }

  hitsPortal(event: MouseEvent) {
    const portal = this.zone === 'city' ? this.portal : this.zone === 'crucible' ? this.crucibleExitPortal : undefined
    if (!portal?.group.visible) return false
    this.aimRay(event)
    return this.ray.intersectObject(portal.hit, true).length > 0
  }

  pick(event: MouseEvent, game: Game, targetEnemies = true, attackAssist = false) {
    this.aimRay(event)
    const hit = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3())
    const actors = targetEnemies ? this.enemies.map(enemy => enemy.group) : []
    const living = actors.filter((actor, index) => actor.visible && game.enemies[index]?.hp)
    const [enemyHit] = this.ray.intersectObjects(living, true)
    let root: THREE.Object3D | null = enemyHit?.object ?? null
    while (root && root.parent !== this.scene) root = root.parent
    const enemyIndex = root ? actors.indexOf(root as THREE.Group)
      : living.length ? this.pickEnemyNearRay(actors, game, attackAssist) : -1
    return { point: hit ? { x: hit.x, z: hit.z } : null, enemyIndex }
  }

  private get worldPerPixel() {
    return this.canvas.clientHeight
      ? (this.camera.top - this.camera.bottom) / (this.camera.zoom * this.canvas.clientHeight) : 0
  }

  attackHitbox(kind: EnemyKind, worldPerPixel = this.worldPerPixel) {
    const { radius, bottom, top } = enemyTargetHitbox(kind, true, worldPerPixel)
    const scale = this.labHitboxScales.get(kind)
    return scale ? { radius: radius * scale.width, bottom, top: bottom + (top - bottom) * scale.height }
      : { radius, bottom, top }
  }

  labHitboxScale(kind: EnemyKind) {
    return this.labHitboxScales.get(kind)
  }

  setLabHitboxScale(kind: EnemyKind, scale?: TargetHitboxScale) {
    if (scale) this.labHitboxScales.set(kind, scale)
    else this.labHitboxScales.delete(kind)
  }

  showEnemyHitboxes(visible: boolean) {
    if (visible && !this.enemyHitboxes) {
      this.enemyHitboxes = new THREE.Group()
      this.scene.add(this.enemyHitboxes)
    }
    if (this.enemyHitboxes) this.enemyHitboxes.visible = visible
  }

  private renderEnemyHitboxes(game: Game) {
    const group = this.enemyHitboxes
    if (!group?.visible) return
    while (group.children.length < this.enemies.length) group.add(new TargetHitboxView())
    group.children.forEach((child, index) => {
      const hitbox = child as TargetHitboxView
      const enemy = game.enemies[index]
      hitbox.visible = !!enemy?.hp && this.enemies[index].group.visible
      if (!hitbox.visible) return
      hitbox.updateDimensions(this.attackHitbox(enemy.kind))
      hitbox.position.x = enemy.position.x
      hitbox.position.z = enemy.position.z
    })
  }

  private pickEnemyNearRay(actors: THREE.Group[], game: Game, attackAssist: boolean) {
    const worldPerPixel = this.worldPerPixel
    const feet = new THREE.Vector3()
    const head = new THREE.Vector3()
    let closest = -1
    let nearestDistanceSquared = Infinity
    for (const [index, actor] of actors.entries()) {
      const enemy = game.enemies[index]
      if (!actor.visible || !enemy?.hp) continue
      const { radius, bottom, top } = attackAssist ? this.attackHitbox(enemy.kind, worldPerPixel)
        : enemyTargetHitbox(enemy.kind, false, worldPerPixel)
      actor.getWorldPosition(feet)
      head.copy(feet).y += top
      feet.y += bottom
      const distanceSquared = this.ray.ray.distanceSqToSegment(feet, head)
      if (distanceSquared >= radius ** 2 || distanceSquared >= nearestDistanceSquared) continue
      nearestDistanceSquared = distanceSquared
      closest = index
    }
    return closest
  }

  private renderArchery(game: Game, time: number) {
    const arrows = game.projectiles.filter(projectile => projectile.kind === 'arrow')
    while (this.arrowModels.length < arrows.length) {
      const arrow = new THREE.Group()
      const shaft = new THREE.MeshBasicMaterial({ color: 0xf6ce88 })
      const tip = new THREE.MeshBasicMaterial({ color: 0xffefb9 })
      box(arrow, shaft, 0.031, 0.031, 0.66, 0, 0, -0.32)
      box(arrow, tip, 0.067, 0.048, 0.11, 0, 0, -0.01)
      box(arrow, tip, 0.10, 0.022, 0.12, 0, 0, -0.64)
      this.scene.add(arrow)
      this.arrowModels.push(arrow)
    }
    this.arrowModels.forEach((mesh, index) => {
      const arrow = arrows[index]
      mesh.visible = !!arrow
      if (!arrow) return
      mesh.position.set(arrow.position.x, 1.18, arrow.position.z)
      mesh.rotation.y = Math.atan2(arrow.direction.x, arrow.direction.z)
    })
    this.snareMark.group.visible = !!game.trap
    if (game.trap) {
      this.snareMark.fill.material.opacity = 0.07 + 0.05 * Math.sin(time * 8)
      this.snareMark.rim.material.opacity = 0.61
      placeMarker(this.snareMark, game.trap.center, snare.radius, 0.046)
    }
  }

  private renderHeat(lanes: HeatLane[], warming: boolean, time: number) {
    this.heatTiles.forEach((tile, index) => {
      const lane = lanes[index]
      tile.group.visible = !!lane
      if (!lane) return
      tile.group.position.set(lane.x, 0.028, 0)
      tile.group.scale.set(lane.width, 1, lane.depth)
      tile.border.color.setHex(warming ? 0xffbc72 : 0xff7450)
      tile.material.color.setHex(warming ? 0xee914e : 0xff5329)
      tile.material.opacity = (warming ? 0.24 : 0.46) + 0.07 * Math.sin(time * 11)
    })
  }

  render(game: Game, aim: AimIndicator | null, time: number, simulationDelta = 0) {
    if (this.preparingLabEnemyVfx) return
    if (this.displayPixelRatio !== window.devicePixelRatio) this.resize()
    this.syncWorld(game)
    const focus = game.spellLab ? 1 : Math.max(0, 0.52 * (this.zoomLevel - 1) / 0.7)
    const elapsed = THREE.MathUtils.clamp(time - (this.priorViewTime ?? time), 0, 0.1)
    const crucible = game.zone === 'crucible'
    const blend = this.resetView ? 1 : game.spellLab || this.combatFraming ? 1 - Math.exp(-11 * elapsed) : 0.11
    this.priorViewTime = time
    const followsPlayer = crucible || !!game.playground
    const waterDungeon = game.playground?.kind === 'water-dungeon'
    const bossEntry = waterDungeon ? waterBossEntry : game.playground ? bossRoomEntry : crucibleBridge.far
    const bossWidth = game.playground?.bossHalfWidth ?? crucibleChamber.halfWidth
    const { x, z } = game.player.position
    const sideFollow = z < bossEntry ? bossWidth * 0.34 : 3.2
    const field = this.combatFraming && game.zone === 'field'
    const focusX = followsPlayer ? THREE.MathUtils.clamp(x * 0.38, -sideFollow, sideFollow)
      : x * (field ? 0.65 : focus)
    const followNorth = game.playground ? playgroundBounds.minZ + 6 : crucibleChamber.back + 6
    const followSouth = game.playground ? playgroundBounds.maxZ - 6 : 32.4
    const focusZ = followsPlayer ? THREE.MathUtils.clamp(z - 3, followNorth, followSouth)
      : field ? THREE.MathUtils.clamp(z - 3, fieldBounds.minZ + 6, fieldBounds.maxZ - 5)
      : z * focus - (this.combatFraming && game.spellLab ? 2.5 : 0)
    this.cameraFocus.x += (focusX - this.cameraFocus.x) * blend
    this.cameraFocus.z += (focusZ - this.cameraFocus.z) * blend
    this.resetView = false
    this.camera.position.set((this.combatFraming ? 0 : 5) + this.cameraFocus.x, 25, 20 + this.cameraFocus.z)
    this.camera.lookAt(this.cameraFocus.x, 0, this.cameraFocus.z)
    this.maps[game.zone]?.update(time)
    if (game.zone === 'city') this.portal.update(time)
    if (this.crucibleEffects) {
      this.crucibleEffects.group.visible = crucible || game.spellLab
      if (this.crucibleEffects.group.visible) this.crucibleEffects.update(game, this.camera)
    }
    if (crucible) {
      if (this.crucibleGate) this.crucibleGate.position.y = game.crucibleGateClosed ? 0 : 3.25
      if (this.crucibleEntranceMarker) this.crucibleEntranceMarker.visible = game.phase !== 'cleared'
      if (this.crucibleExitPortal) {
        this.crucibleExitPortal.group.visible = game.phase === 'cleared'
        if (this.crucibleExitPortal.group.visible) this.crucibleExitPortal.update(time)
      }
    }
    this.renderArchery(game, time)
    this.mageEffects.update(game, time)
    const hostileCasts = game.spellLab ? game.enemies.flatMap(enemy => enemy.hp ? enemy.labSpells?.book.casts ?? [] : []) : []
    const playerCasts = game.abilityBook.casts
    const casts = hostileCasts.length ? [...playerCasts, ...hostileCasts] : playerCasts
    this.abilityEffects.update(casts.filter(cast => !this.sharedCombatSpells.has(cast.id)), time)
    this.labEnemySpellView?.update(game.enemies)
    const actors = [game.player, ...game.enemies]
    const models = [this.player, ...this.enemies]
    const waterSweep = waterDungeon ? game.waterSweep : undefined
    models.forEach((model, index) => {
      const actor = actors[index]
      const flight = index === 0 && game.playerAction?.kind === 'storm-flight' ? game.playerAction : null
      const lift = flight ? stormFlightLift(flight.elapsed / playerMoves['storm-flight'].duration) : 0
      model.group.position.set(actor.position.x, lift, actor.position.z)
      model.group.rotation.y = actor.facing
      const character = model.character
      if (actor.hp) model.fellAt = null
      else model.fellAt ??= time
      if (character) {
        const enemy = game.enemies[index - 1]
        const strike = enemy?.strike
        const warning = enemy?.labSpells?.warning
        const action = index === 0 ? game.playerAction : null
        let pose = character.loop(actor.moving ? 'Run' : 'Idle', time + index * 0.17)
        if (model.fellAt !== null) pose = { clip: 'Die', time: time - model.fellAt }
        else if (strike) {
          const sourceTime = game.enemies[index - 1].kind === 'scout' ? 1.05 : strike.duration
          const clip = dragonClip(strike.pattern, 'Windup') ?? (strike.pattern === 'heat' ? 'HeatWindup'
            : strike.pattern === 'sweep' ? 'SweepWindup' : strike.pattern === 'sigils' || strike.pattern === 'boiler' || strike.pattern === 'crucible-mark' ? 'SigilWindup' : 'Windup')
          pose = { clip, time: sourceTime * (1 - strike.remaining / strike.duration) }
        }
        else if (warning) pose = { clip: 'Windup', time: warning.duration - warning.remaining }
        else if (action) pose = {
          clip: action.kind === 'dodge' && game.appearance === 'storm-dragon' ? 'Dodge'
            : action.kind === 'mage-cast' && action.clip ? action.clip : playerMoves[action.kind].clip,
          time: action.elapsed,
        }
        else if (actor.swing) {
          const pattern = game.enemies[index - 1]?.lastPattern
          const dragonAttack = dragonClip(pattern, 'Release')
          const clip = dragonAttack ?? (pattern === 'heat' ? 'HeatRelease'
            : pattern === 'sweep' ? 'SweepRelease' : pattern === 'sigils' || pattern === 'boiler' || pattern === 'crucible-mark' ? 'SigilRelease'
              : character.runeGem || pattern === 'crucible-beam' ? 'Release' : 'Slam')
          pose = { clip, time: (dragonAttack ? dragonTiming.recovery : 0.32) - actor.swing }
        }
        else if (enemy?.kind === 'veyr' && enemy.lastPattern === 'crucible-mark' && enemy.cooldown > 0) {
          pose = { clip: 'Recover', time: (crucibleTiming.recovery - enemy.cooldown) / crucibleTiming.recovery * 1.35 }
        }
        else if (actor.flash) pose = { clip: 'Hit', time: Math.max(0, 0.17 - actor.flash) }
        else if (enemy?.id === waterBossId && waterSweep && !game.waterGateClosed) {
          if (waterSweep.phase === 'warning') pose = { clip: 'SigilWindup', time: waterSweep.age }
          else if (waterSweep.phase === 'sweeping') pose = { clip: 'SigilRelease', time: waterSweep.age - waterSweepTiming.warning }
        }
        const charge = strike?.pattern === 'crucible-beam' ? 0.8 + 2.9 * (1 - strike.remaining / strike.duration)
          : pose.clip === 'Recover' ? -0.9 : 0
        character.pose(pose, actor.flash > 0, charge)
        if (index === 0) character.equip?.(game.equipment)
        return
      }
      model.rig.rotation.z = actor.hp ? 0 : -Math.PI / 2
      model.rig.position.y = actor.hp ? (actor.moving ? Math.abs(Math.sin(time * 11)) * 0.09 : 0) : 0.22
      model.legs.forEach((leg, legIndex) => { leg.rotation.x = actor.moving ? Math.sin(time * 14 + legIndex * Math.PI) * 0.45 : 0 })
      model.weapon.rotation.x = actor.swing ? -Math.sin(actor.swing * 9) * 1.65 : 0
      model.cloth.color.setHex(model.palette).lerp(white, actor.flash ? 0.75 : 0)
    })
    if (game.hasStormKit && !this.stormView) {
      this.stormView = new StormDragonView()
      this.scene.add(this.stormView.group)
    }
    this.stormView?.update(game, this.camera, time)
    this.feet.group.visible = game.player.hp > 0
    this.facing.visible = this.feet.group.visible && game.className === 'Mage'
    if (this.facing.visible) {
      this.facing.position.set(game.player.position.x, 0.071, game.player.position.z)
      this.facing.rotation.y = game.player.facing
    }
    this.rewardMarker.group.visible = this.rewardChest.visible = !!game.lootAtChest
    if (this.rewardChest.visible) this.rewardMarker.fill.material.opacity = 0.14 + Math.sin(time * 4.5) * 0.06
    this.ward.group.visible = (game.wardHealth > 0 || game.riposteHealth > 0) && game.player.hp > 0
    if (this.ward.group.visible) {
      const color = game.riposteHealth > 0 ? 0xffd899 : 0x81e4e2
      this.ward.fill.material.color.setHex(color)
      this.ward.rim.material.color.setHex(color)
      this.ward.fill.material.opacity = 0.12
      this.ward.rim.material.opacity = 0.74
      placeMarker(this.ward, game.player.position, 0.82 + Math.sin(time * 7) * 0.06, 0.035)
    }
    if (game.player.hp) {
      const tint = game.className === 'Mage' ? 0xa9d8ff : game.className === 'Warrior' ? 0xffd298 : 0xb8edaa
      this.feet.fill.material.color.setHex(tint)
      this.feet.rim.material.color.setHex(tint)
      placeMarker(this.feet, game.player.position, 0.57)
    }
    this.selection.group.visible = !!game.target
    if (game.target) placeMarker(this.selection, game.target.position, game.target.kind === 'dragon' ? 1.54 : 0.87)
    this.destination.group.visible = !!game.destination
    if (game.destination) placeMarker(this.destination, game.destination, 0.29)
    this.aimMarker.group.visible = !!aim
    this.aimLine.visible = !!aim?.arrowEnd && !!aim.valid
    if (aim?.arrowEnd && this.aimLine.visible) {
      const origin = game.player.position
      const dx = aim.arrowEnd.x - origin.x
      const dz = aim.arrowEnd.z - origin.z
      this.aimLine.position.set(origin.x + dx / 2, 0.042, origin.z + dz / 2)
      this.aimLine.scale.set(0.065, 0.008, Math.hypot(dx, dz))
      this.aimLine.rotation.y = Math.atan2(dx, dz)
    }
    if (aim) {
      const color = aim.attackMove ? 0xffb675 : aim.valid ? 0x9addf6 : 0xf87d6c
      this.aimMarker.fill.material.color.setHex(color)
      this.aimMarker.rim.material.color.setHex(color)
      placeMarker(this.aimMarker, aim.point, aim.radius, 0.08)
    }
    this.sweep.group.visible = false
    this.breath.group.visible = false
    this.sigils.forEach(item => { item.group.visible = false })
    const warming = game.enemies.find(enemy => enemy.strike?.pattern === 'heat')?.strike
    this.playgroundView?.updateHazard(game.playgroundLane, time)
    if (waterDungeon) this.playgroundView?.updateWater(waterSweep, game.waterGateClosed, time)
    this.renderHeat(warming?.lanes ?? game.heatLanes, !!warming, time)
    game.enemies.forEach(({ strike, kind }, index) => {
      const item = this.strikes[index]
      item.group.visible = !!strike
      const charge = this.charges[index]
      if (charge) charge.visible = false
      if (!strike) return
      const progress = 1 - strike.remaining / strike.duration
      const opacity = 0.13 + progress * 0.35
      if (strike.pattern === 'heat' || strike.pattern === 'crucible-beam' || strike.pattern === 'crucible-mark') item.group.visible = false
      else if (strike.pattern === 'sweep' || strike.pattern === 'breath') {
        item.group.visible = false
        const cone = strike.pattern === 'breath' ? this.breath : this.sweep
        cone.group.rotation.y = strike.facing! - Math.PI / 2
        cone.fill.material.opacity = opacity
        placeMarker(cone, strike.center, strike.radius, 0.049)
      } else {
        item.fill.material.color.setHex(strike.pattern === 'dive' ? 0xfd9e61 : strike.pattern === 'boiler' ? 0xffa759 : kind === 'caster' || kind === 'guardian' ? 0xeb749d : 0xff7548)
        item.fill.material.opacity = opacity
        placeMarker(item, strike.center, strike.radius, 0.048 + index * 0.002)
        strike.extra?.forEach((center, index) => {
          const sigil = this.sigils[index]
          sigil.fill.material.color.setHex(strike.pattern === 'boiler' ? 0xffa759 : 0xeb749d)
          sigil.fill.material.opacity = opacity
          placeMarker(sigil, center, strike.radius, 0.050)
        })
      }
      const gem = this.enemies[index].character?.runeGem
      if (charge && gem) {
        charge.visible = true
        gem.getWorldPosition(charge.position)
        const radius = 0.21 + progress * 0.32
        charge.children.forEach((mote, moteIndex) => {
          const angle = progress * 8 + moteIndex * Math.PI / 2
          mote.position.set(Math.cos(angle) * radius, Math.sin(angle * 2) * 0.12, Math.sin(angle) * radius)
          mote.rotation.y = angle
        })
      }
    })
    const effects = game.effects.filter((effect): effect is Effect & { kind: Exclude<Effect['kind'], MageEffectKind | 'crucible-beam'> } =>
      !isMageEffect(effect) && effect.kind !== 'crucible-beam')
    while (this.effects.length < effects.length) {
      const item = impactEffect()
      this.effects.push(item)
      this.scene.add(item.group)
    }
    this.effects.forEach((item, index) => {
      const effect = effects[index]
      item.group.visible = !!effect
      if (!effect) return
      const alpha = effect.life / effect.duration
      const progress = 1 - alpha
      const color = { attack: 0xffdf9a, cleave: 0xd7f6af, burst: 0xacdefe, enemy: 0xffa273, rune: 0xf3a6ff, frost: 0x8adaff, rush: 0xffdc92, arcane: 0xcbadff, sweep: 0xffae78, slam: 0xffcf8d, blink: 0x9eeaff, summon: 0xff9c65, fire: 0xff8947, counter: 0xffdd9e, breath: 0xffa25f, 'dragon-impact': 0xffc279 }[effect.kind]
      const { circle } = item
      item.fan.group.visible = effect.kind === 'sweep'
      item.breath.group.visible = effect.kind === 'breath'
      const fan = effect.kind === 'breath' ? item.breath : item.fan
      if (fan.group.visible) {
        fan.fill.material.opacity = alpha * 0.31
        fan.rim.material.opacity = alpha
        fan.group.rotation.y = effect.facing! - Math.PI / 2
        placeMarker(fan, effect.center, effect.radius, 0.064)
      }
      circle.group.visible = effect.kind !== 'attack' && effect.kind !== 'sweep' && effect.kind !== 'breath'
      if (circle.group.visible) {
        circle.fill.material.color.setHex(color)
        circle.rim.material.color.setHex(color)
        circle.fill.material.opacity = alpha * 0.42
        circle.rim.material.opacity = alpha
        placeMarker(circle, effect.center, effect.radius * (1.08 - alpha * 0.18), 0.063)
      }
      item.surface.color.setHex(color)
      item.surface.opacity = Math.min(1, alpha * 1.65)
      const from = effect.from
      item.streak.visible = !!from && alpha > 0.48
      if (from && item.streak.visible) {
        const dx = effect.center.x - from.x
        const dz = effect.center.z - from.z
        const rush = effect.kind === 'rush'
        item.streak.position.set(from.x + dx / 2, rush ? 0.16 : 0.99, from.z + dz / 2)
        item.streak.rotation.y = Math.atan2(dx, dz)
        const width = (rush ? 0.6 : 0.12) * alpha
        item.streak.scale.set(width, rush ? 0.04 : width, Math.hypot(dx, dz))
        item.streakSurface.color.setHex(color)
        item.streakSurface.opacity = (alpha - 0.48) * 1.35
      }
      item.sparks.forEach(({ spark, angle }, sparkIndex) => {
        const spread = effect.kind === 'breath' ? breathHalfAngle : effect.kind === 'sweep' ? sweepHalfAngle : 0
        const scatter = spread ? Math.PI / 2 - effect.facing! - spread + sparkIndex * 2 * spread / 9 : angle
        const reach = effect.radius * (0.18 + progress * (0.64 + sparkIndex % 3 * 0.14))
        const height = effect.kind === 'breath' ? 2.15 : effect.kind === 'rune' || effect.kind === 'dragon-impact' ? 0.88 : 0.33
        const rise = Math.sin(Math.PI * progress) * (height + sparkIndex % 4 * 0.13)
        const originY = effect.kind === 'attack' || effect.kind === 'breath' ? 0.95 : 0.14
        spark.position.set(effect.center.x + Math.cos(scatter) * reach, originY + rise, effect.center.z + Math.sin(scatter) * reach)
        spark.rotation.set(angle, -angle, progress * 4 + angle)
        const scale = effect.kind === 'breath' ? 2.3 : 1
        spark.scale.set(0.125 * alpha * scale, 0.035 * alpha * scale, 0.04 * alpha * scale)
      })
    })
    this.renderEnemyHitboxes(game)
    const hostileGen2 = game.spellLab ? game.labGen2Casts : []
    const runtime = this.preparingGen2 ? undefined : this.gen2
    const hostileShared = [...hostileGen2, ...hostileCasts.filter(cast => this.sharedCombatSpells.has(cast.id) || this.sharedLinearExtSpells.has(cast.id))]
    runtime?.update(game, simulationDelta, hostileShared, this.camera)
    const usesSharedRenderer = (id: AbilityId) =>
      !!gen2BankFor(id) || this.sharedCombatSpells.has(id) || (this.sharedPathCasting && isDrawnSpell(id)) || this.sharedLinearExtSpells.has(id) || this.sharedCinematicSpells.has(id)

    this.enemies.forEach((model, index) => {
      if (runtime?.hidesEnemy(game.enemies[index].id)) model.group.visible = false
    })
    const sharedPathActive = runtime?.hasActivePathCasts
    const action = game.playerAction
    const mainEffects = game.stormCasts.length > 0 || game.mageFields.length > 0 || game.projectiles.length > 0
      || action?.kind === 'storm-flight' || action?.kind === 'dodge' || action?.kind === 'cleave'
      || action?.kind === 'burst' || action?.kind === 'deadeye'
      || (action?.kind === 'mage-cast' && !playerCasts.some(cast => usesSharedRenderer(cast.id)))
      || game.effects.some(effect => effect.kind === 'mage-blink' || effect.kind === 'bolt-impact' || effect.kind === 'blink')
      || !!aim || (this.drawnPath.visible && !sharedPathActive)
      || playerCasts.some(cast => !usesSharedRenderer(cast.id))
      || this.linearExt?.hasEffects
      || hostileCasts.some(cast => !usesSharedRenderer(cast.id))
      || (game.usesCustomLabEnemies && (game.enemies.some(enemy => enemy.strike)
        || game.heatLanes.length > 0 || !!game.crucibleSeal))
    // A migrated Combat effect alone should keep the current yard presentation.
    const combatOverlay = !this.gen2Active && runtime?.hasActiveCasts && !runtime.hasActiveBankCasts
    const overlay = !!mainEffects || !!combatOverlay
    const visibleGen2 = runtime && (runtime.hasActiveCasts || (!!this.gen2Active && !overlay))
    if (this.gen2) this.gen2.canvas.hidden = !visibleGen2
    if (overlay && runtime) {
      runtime.withCombatLights(this.scene, () => this.renderMainEffects(game, simulationDelta, hostileCasts))
    } else if (overlay || !visibleGen2) this.renderMainEffects(game, simulationDelta, hostileCasts)

    if (visibleGen2) {
      const actors = this.enemies.filter((model, index) => {
        if (!overlay) model.group.visible = true
        return !runtime.hidesEnemy(game.enemies[index].id)
      }).map(model => model.group)
      runtime.render(this.camera, [this.player.group, this.feet.group, this.destination.group,
        this.facing, this.selection.group, ...actors,
        ...(!overlay && this.drawnPath.visible ? [this.drawnPath, this.pathEnd.group] : []),
        ...(this.enemyHitboxes?.visible ? [this.enemyHitboxes] : []),
        ...(this.labEnemySpellView ? [this.labEnemySpellView.group] : [])], overlay)
    }
    this.camera.updateMatrixWorld()
  }

  private renderMainEffects(game: Game, simulationDelta: number, hostileCasts: readonly AbilityCast[]) {
    if (this.cinematics) {
      this.cinematics.update(game, simulationDelta, this.sharedCinematicSpells)
      this.enemies.forEach((view, index) => {
        view.group.visible = !this.cinematics!.hidesEnemy(game.enemies[index].id) && !this.gen2?.hidesEnemy(game.enemies[index].id)
      })
    }
    const paths = !this.sharedPathCasting && this.pathCasting
    const linear = this.linearExt && (this.linearExtActive || this.linearExt.hasEffects
      || [...game.abilityBook.casts, ...hostileCasts].some(cast => isLinearExtSpell(cast.id) && !this.sharedLinearExtSpells.has(cast.id)))
    if (this.linearExt && linear) this.linearExt.update(game, simulationDelta, this.sharedLinearExtSpells, hostileCasts)
    if (paths) {
      paths.update(game, simulationDelta)
      const stage = linear ? this.linearExt?.stage : undefined
      if (stage) this.scene.add(stage)
      try {
        if (paths.render()) return
      } finally {
        stage?.removeFromParent()
      }
    }
    if (linear && this.linearExt) {
      this.linearExt.render()
    } else if (!this.cinematics?.render()) this.renderer.render(this.scene, this.camera)
  }
}
