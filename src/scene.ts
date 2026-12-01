import * as THREE from 'three'
import { Game, playerMoves, skills } from './game'
import { loadCharacter, type Character } from './characters'
import { arena, distance, obstacles, type Point } from './navigation'

const material = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 })
const stone = material(0x393e35)
const stoneTop = material(0x5c5f4f)
const dark = material(0x272e27)
const tileMaterials = [0x3d4539, 0x424a3d, 0x3b4338, 0x3f473a, 0x40483b].map(material)
const white = new THREE.Color(0xffe8c6)

function box(parent: THREE.Object3D, surface: THREE.Material, width: number, height: number, depth: number, x: number, y: number, z: number) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), surface)
  mesh.position.set(x, y, z)
  mesh.castShadow = height > 0.2
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function marker(color: number) {
  const group = new THREE.Group()
  const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.17, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  }))
  const rim = new THREE.Mesh(new THREE.RingGeometry(0.945, 1, 48), new THREE.MeshBasicMaterial({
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

function impactEffect() {
  const circle = marker(0xffffff)
  const group = new THREE.Group()
  group.add(circle.group)
  const surface = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
  const sparks = Array.from({ length: 10 }, (_, index) => {
    const spark = new THREE.Mesh(sparkShape, surface)
    group.add(spark)
    return { spark, angle: index * 2.39996 }
  })
  return { group, circle, surface, sparks }
}

function placeMarker(item: Marker, point: Point, radius: number, y = 0.024) {
  item.group.position.set(point.x, y, point.z)
  item.group.scale.set(radius, 1, radius)
  item.group.visible = true
}

function fighter(kind: 'player' | 'guard' | 'caster') {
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
  if (kind !== 'caster') {
    const load = kind === 'player'
      ? loadCharacter('mixamo-warrior').catch(error => {
        console.warn('Could not load Mixamo warrior', error)
        return loadCharacter('novice')
      })
      : loadCharacter('gate-guard')
    load.then(character => {
      group.remove(rig)
      group.add(character.root)
      model.character = character
    }).catch(error => console.warn('Could not load ' + kind + ' model', error))
  }
  return model
}

export class ArenaView {
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera(-16, 16, 12, -12, 0.1, 110)
  private renderer: THREE.WebGLRenderer
  private ray = new THREE.Raycaster()
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private player = fighter('player')
  private enemies: ReturnType<typeof fighter>[]
  private strikes: Marker[]
  private selection = marker(0xf4bb7f)
  private feet = marker(0xb8edaa)
  private destination = marker(0xb8edaa)
  private aimMarker = marker(0x9addf6)
  private effects: ReturnType<typeof impactEffect>[] = []
  private zoomLevel = 1
  private resetView = true
  private cameraFocus = new THREE.Vector3()
  readonly canvas: HTMLCanvasElement

  constructor(private host: HTMLElement, game: Game) {
    this.scene.background = new THREE.Color(0x171e18)
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(1.65, devicePixelRatio))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.canvas = this.renderer.domElement
    host.append(this.canvas)
    this.camera.position.set(5, 25, 20)
    this.camera.lookAt(0, 0, 0)
    const sun = new THREE.DirectionalLight(0xffebcd, 2.05)
    sun.position.set(-8, 20, 10)
    sun.castShadow = true
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, far: 55 })
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.normalBias = 0.035
    this.scene.add(sun, new THREE.HemisphereLight(0xf4f3d9, 0x262f25, 1.8))
    this.buildRoom()
    this.enemies = game.enemies.map(enemy => fighter(enemy.kind))
    this.strikes = game.enemies.map(() => marker(0xff7548))
    this.scene.add(this.player.group, ...this.enemies.map(enemy => enemy.group))
    this.scene.add(...[this.selection, this.feet, this.destination, this.aimMarker, ...this.strikes].map(item => item.group))
    new ResizeObserver(() => this.resize()).observe(host)
    this.resize()
  }

  private buildRoom() {
    box(this.scene, dark, 26.9, 0.64, 20.9, 0, -0.37, 0)
    const tiles = tileMaterials.map(surface => new THREE.InstancedMesh(new THREE.BoxGeometry(1.965, 0.09, 1.965), surface, 130))
    const counts = tiles.map(() => 0)
    const tile = new THREE.Matrix4()
    for (let x = 0; x < 13; x++) {
      for (let z = 0; z < 10; z++) {
        const index = (x * 17 + z * 11 + x * z) % tiles.length
        tiles[index].setMatrixAt(counts[index]++, tile.makeTranslation(x * 2 - 12, -0.045, z * 2 - 9))
      }
    }
    tiles.forEach((mesh, index) => {
      mesh.count = counts[index]
      mesh.receiveShadow = true
      this.scene.add(mesh)
    })
    for (const x of [-arena.x, arena.x]) {
      box(this.scene, stone, 0.48, 0.84, 20.4, x, 0.42, 0)
      for (let z = -8; z <= 8; z += 4) box(this.scene, stoneTop, 0.76, 1.25, 0.77, x, 0.625, z)
    }
    for (const z of [-arena.z, arena.z]) {
      for (const x of [-7.4, 7.4]) box(this.scene, stone, 11.15, z < 0 ? 1.15 : 0.43, 0.54, x, z < 0 ? 0.575 : 0.215, z)
      for (const x of [-2, 2]) box(this.scene, stoneTop, 0.84, 1.48, 0.91, x, 0.74, z)
    }
    for (const { x, z, width, depth } of obstacles) {
      box(this.scene, stone, width, 0.9, depth, x, 0.45, z)
      box(this.scene, stoneTop, width + 0.06, 0.15, depth + 0.06, x, 0.975, z)
      box(this.scene, dark, width * 0.74, 0.08, depth * 0.67, x, 1.07, z)
    }
    const spawnSeal = marker(0x94c992)
    spawnSeal.fill.material.opacity = 0.065
    spawnSeal.rim.material.opacity = 0.42
    placeMarker(spawnSeal, { x: 0, z: 6.7 }, 1.3, 0.009)
    this.scene.add(spawnSeal.group)
  }

  private resize() {
    const width = this.host.clientWidth
    const height = this.host.clientHeight
    if (!width || !height) return
    const aspect = width / height
    const vertical = Math.max(11, 15.8 / aspect)
    Object.assign(this.camera, { left: -vertical * aspect, right: vertical * aspect, top: vertical, bottom: -vertical })
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
  }

  zoom(delta: number) {
    this.zoomLevel = THREE.MathUtils.clamp(this.zoomLevel * Math.exp(-delta * 0.0012), 0.85, 1.7)
    this.camera.zoom = this.zoomLevel
    this.camera.updateProjectionMatrix()
  }

  resetTracking() {
    this.resetView = true
  }

  pick(event: MouseEvent, game: Game, targetEnemies = true) {
    const rect = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2,
    ), this.camera)
    const hit = this.ray.ray.intersectPlane(this.plane, new THREE.Vector3())
    const actors = this.enemies.map(enemy => enemy.group)
    const living = actors.filter((_, index) => game.enemies[index].hp > 0)
    const enemyHit = targetEnemies ? this.ray.intersectObjects(living, true)[0] : undefined
    let root = enemyHit?.object
    while (root && root.parent !== this.scene) root = root.parent ?? undefined
    return { point: hit ? { x: hit.x, z: hit.z } : null, enemyIndex: root ? actors.indexOf(root as THREE.Group) : -1 }
  }

  render(game: Game, aim: Point | null, time: number) {
    const focus = this.zoomLevel > 1 ? 0.52 * (this.zoomLevel - 1) / 0.7 : 0
    const blend = this.resetView ? 1 : 0.11
    this.cameraFocus.x += (game.player.position.x * focus - this.cameraFocus.x) * blend
    this.cameraFocus.z += (game.player.position.z * focus - this.cameraFocus.z) * blend
    this.resetView = false
    this.camera.position.set(5 + this.cameraFocus.x, 25, 20 + this.cameraFocus.z)
    this.camera.lookAt(this.cameraFocus.x, 0, this.cameraFocus.z)
    const actors = [game.player, ...game.enemies]
    const models = [this.player, ...this.enemies]
    models.forEach((model, index) => {
      const actor = actors[index]
      model.group.position.set(actor.position.x, 0, actor.position.z)
      model.group.rotation.y = actor.facing
      const character = model.character
      if (actor.hp) model.fellAt = null
      else model.fellAt ??= time
      if (character) {
        const strike = game.enemies[index - 1]?.strike
        const action = index === 0 ? game.playerAction : null
        let pose = character.loop(actor.moving ? 'Run' : 'Idle', time + index * 0.17)
        if (model.fellAt !== null) pose = { clip: 'Die', time: time - model.fellAt }
        else if (strike) pose = { clip: 'Windup', time: strike.duration - strike.remaining }
        else if (action) pose = { clip: playerMoves[action.kind].clip, time: action.elapsed }
        else if (actor.swing) pose = { clip: 'Slam', time: 0.32 - actor.swing }
        else if (actor.flash) pose = { clip: 'Hit', time: Math.max(0, 0.17 - actor.flash) }
        character.pose(pose, actor.flash > 0)
        return
      }
      model.rig.rotation.z = actor.hp ? 0 : -Math.PI / 2
      model.rig.position.y = actor.hp ? (actor.moving ? Math.abs(Math.sin(time * 11)) * 0.09 : 0) : 0.22
      model.legs.forEach((leg, legIndex) => { leg.rotation.x = actor.moving ? Math.sin(time * 14 + legIndex * Math.PI) * 0.45 : 0 })
      model.weapon.rotation.x = actor.swing ? -Math.sin(actor.swing * 9) * 1.65 : 0
      model.cloth.color.setHex(model.palette).lerp(white, actor.flash ? 0.75 : 0)
    })
    this.feet.group.visible = game.player.hp > 0
    if (game.player.hp) placeMarker(this.feet, game.player.position, 0.57)
    this.selection.group.visible = !!game.target
    if (game.target) placeMarker(this.selection, game.target.position, 0.87)
    this.destination.group.visible = !!game.destination
    if (game.destination) placeMarker(this.destination, game.destination, 0.29)
    this.aimMarker.group.visible = !!aim
    if (aim) {
      const color = distance(aim, game.player.position) <= skills.burst.range ? 0x9addf6 : 0xf87d6c
      this.aimMarker.fill.material.color.setHex(color)
      this.aimMarker.rim.material.color.setHex(color)
      placeMarker(this.aimMarker, aim, skills.burst.radius, 0.08)
    }
    game.enemies.forEach(({ strike }, index) => {
      const item = this.strikes[index]
      item.group.visible = !!strike
      if (!strike) return
      const progress = 1 - strike.remaining / strike.duration
      item.fill.material.opacity = 0.12 + progress * 0.34
      placeMarker(item, strike.center, strike.radius, 0.048 + index * 0.002)
    })
    while (this.effects.length < game.effects.length) {
      const item = impactEffect()
      this.effects.push(item)
      this.scene.add(item.group)
    }
    this.effects.forEach((item, index) => {
      const effect = game.effects[index]
      item.group.visible = !!effect
      if (!effect) return
      const alpha = effect.life / effect.duration
      const progress = 1 - alpha
      const color = { attack: 0xffdf9a, cleave: 0xd7f6af, burst: 0xacdefe, enemy: 0xffa273 }[effect.kind]
      const { circle } = item
      circle.group.visible = effect.kind !== 'attack'
      if (circle.group.visible) {
        circle.fill.material.color.setHex(color)
        circle.rim.material.color.setHex(color)
        circle.fill.material.opacity = alpha * 0.42
        circle.rim.material.opacity = alpha
        placeMarker(circle, effect.center, effect.radius * (1.08 - alpha * 0.18), 0.063)
      }
      item.surface.color.setHex(color)
      item.surface.opacity = Math.min(1, alpha * 1.65)
      item.sparks.forEach(({ spark, angle }, sparkIndex) => {
        const reach = effect.radius * (0.18 + progress * (0.64 + sparkIndex % 3 * 0.14))
        const rise = Math.sin(Math.PI * progress) * (0.33 + sparkIndex % 4 * 0.13)
        const originY = effect.kind === 'attack' ? 0.95 : 0.14
        spark.position.set(effect.center.x + Math.cos(angle) * reach, originY + rise, effect.center.z + Math.sin(angle) * reach)
        spark.rotation.set(angle, -angle, progress * 4 + angle)
        spark.scale.set(0.125 * alpha, 0.035 * alpha, 0.04 * alpha)
      })
    })
    this.renderer.render(this.scene, this.camera)
  }
}
