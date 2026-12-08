import {
  ACESFilmicToneMapping, Color, DirectionalLight, EquirectangularReflectionMapping,
  HemisphereLight, OrthographicCamera, PlaneGeometry, Scene, Vector3,
  WebGPURenderer,
} from 'three/webgpu'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { GPUFeatureName } from 'three/src/renderers/webgpu/utils/WebGPUConstants.js'
import { abilities } from '../abilities'
import { buildCourtyard } from '../courtyard'
import { gen2BankFor } from '../gen2-spells'
import { worldPixelRatio } from '../render-resolution'
import { LAYER } from './core/Layers.js'
import { LiveCombatEffect } from './live-combat-effect.js'
import { Dummies } from './world/Dummies.js'
import { PlanarReflection } from './world/PlanarReflection.js'

const sky = new URL('./spruit_sunrise.hdr', import.meta.url).href
const craterAges = [abilities.cinderFall.flight + 0.15]
const combatOverlaps = {
  stormLance: { other: 'cinderFall', ages: [0.18], otherAges: [0.55, 0.73], drawMain: true },
  novaBeam: { other: 'cinderFall', ages: [0.06], otherAges: craterAges },
  voltaicSnare: { other: 'cinderFall', ages: [0.06], otherAges: craterAges },
  glacialCrown: { other: 'voltaicSnare', ages: [0.08, 0.48], otherAges: [0.12] },
}

const combatModules = {
  frostLance: () => import('./frost-lance.js'),
  stormLance: () => import('./storm-lance.js'),
  cinderFall: () => import('./cinder-fall.js'),
  novaBeam: () => import('./nova-beam.js'),
  voltaicSnare: () => import('./voltaic-snare.js'),
  glacialCrown: () => import('./glacial-crown.js'),
}

class EncounterDummies extends Dummies {
  bind(game, cast, radius) {
    this.game = game
    const candidates = cast ? game.enemies.filter(enemy =>
      enemy.hp && Math.hypot(enemy.position.x - cast.end.x, enemy.position.z - cast.end.z) <= radius,
    ) : []
    for (const entry of this._entries.values()) {
      const { spec } = entry
      const x = (cast?.end.x ?? 0) + entry.ringX
      const z = (cast?.end.z ?? 0) + entry.ringZ
      candidates.sort((a, b) => (
        Math.hypot(a.position.x - x, a.position.z - z) - Math.hypot(b.position.x - x, b.position.z - z)
      ))
      entry.enemy = candidates.shift()
      spec.x = entry.enemy?.position.x ?? x
      spec.z = entry.enemy?.position.z ?? z
    }
  }

  constructor(environment, minimumHitStrength = 0) {
    super(environment)
    this.minimumHitStrength = minimumHitStrength
    for (const entry of this._entries.values()) {
      entry.ringX = entry.spec.x
      entry.ringZ = entry.spec.z
    }
    this.resetAll()
  }

  hidesEnemy(id) {
    return [...this._entries.values()].some(entry => entry.enemy?.id === id)
  }

  resetAll() {
    super.resetAll()
    this.hideUnused()
  }

  hideUnused() {
    for (const entry of this._entries.values()) if (!entry.enemy) entry.root.visible = false
  }

  trackEnemies() {
    for (const entry of this._entries.values()) {
      if (entry.enemy?.hp) {
        const { x, z } = entry.enemy.position
        entry.root.position.x = x
        entry.root.position.z = z
      }
    }
  }

  hit(name, options) {
    super.hit(name, options)
    const strength = options?.strength ?? 0.7
    if (strength === 0 || strength < this.minimumHitStrength) return
    for (const { enemy } of this._resolveTargets(name)) {
      if (enemy?.hp) this.game.hitCinematicTarget(enemy)
    }
  }
}

const loadBank = bank => bank === 'gen2' ? import('./suite.js') : import('../gen2-vol2-vfx/suite.js')

async function createRenderer(width, height, exposure, initialize, forceWebGL = false) {
  const gpu = forceWebGL ? undefined : navigator.gpu
  let device
  if (gpu) {
    try {
      const adapter = await gpu.requestAdapter() ?? await gpu.requestAdapter({ featureLevel: 'compatibility' })
      if (adapter) {
        const requiredFeatures = Object.values(GPUFeatureName).filter(feature => adapter.features.has(feature))
        device = await adapter.requestDevice({ requiredFeatures })
      }
    } catch (error) {
      console.warn('Gen 2 is trying WebGL 2 after WebGPU initialization failed.', error)
    }
  }
  const renderer = new WebGPURenderer({ antialias: true, device, forceWebGL: !device })
  try {
    await renderer.init()
    const isWebGL = !renderer.backend.isWebGPUBackend
    if (isWebGL) device?.destroy()
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = exposure
    renderer.shadowMap.enabled = true
    const w = Math.max(1, width), h = Math.max(1, height)
    renderer.setDrawingBufferSize(w, h, worldPixelRatio(w, h, 1.5))
    return await initialize(renderer)
  } catch (error) {
    try {
      await renderer.dispose()
    } finally {
      device?.destroy()
    }
    throw error
  }
}

async function loadEnvironment(scene) {
  const hdr = await new HDRLoader().loadAsync(sky)
  hdr.mapping = EquirectangularReflectionMapping
  scene.environment = hdr
}

async function drawChecked(renderer, draw) {
  if (renderer.backend.isWebGPUBackend) {
    const device = renderer.backend.device
    device.pushErrorScope('validation')
    try {
      draw()
    } finally {
      const error = await device.popErrorScope()
      if (error) throw new Error(error.message)
    }
    return
  }
  const previous = renderer.debug.onShaderError
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    throw new Error([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)]
      .filter(Boolean).join('\n'))
  }
  try {
    return draw()
  } finally {
    renderer.debug.onShaderError = previous
  }
}

export async function createGen2Runtime(bank, width, height, sourceCamera, onSpellsPrepared, ids, normalTerrain, preview = false) {
  const suite = await loadBank(bank)
  const { frame, settings } = suite
  return createRenderer(width, height, settings.post.exposure, async renderer => {
    const runtime = preview
      ? withFrame(frame, () => {
        const isolated = new Runtime(renderer, bank, suite)
        isolated.previewDepth = frame.uSceneDepth.value
        return isolated
      })
      : new Runtime(renderer, bank, suite)
    runtime.setNormalTerrain(normalTerrain)
    await loadEnvironment(runtime.scene)
    if (preview) runtime.previewState = { frame: 0, revision: -1, element: '', seed: 0 }
    else {
      frame.uEnvMap.value = runtime.scene.environment
      await runtime.prepare(sourceCamera, onSpellsPrepared, ids)
    }
    return runtime
  })
}

export async function createLiveGen2Runtime(width, height, forceWebGL) {
  const [{ PostProcessing }, { settings }, { frame }] = await Promise.all([
    import('../gen2-vol2-vfx/postprocessing/PostProcessing.js'),
    import('../gen2-vol2-vfx/config/settings.js'),
    import('../gen2-vol2-vfx/core/FrameUniforms.js'),
  ])
  return createRenderer(width, height, settings.post.exposure, renderer => {
    const primary = new Runtime(renderer, undefined, { frame }, undefined, PostProcessing)
    primary.syncLiveFrame()
    return new LiveRuntime(primary)
  }, forceWebGL)
}

class LiveRuntime {
  constructor(primary) {
    this.primary = primary
    this.backend = primary.backend
    this.canvas = primary.canvas
    this.banks = new Map()
    this.combat = new Map()
    this.pathCasting = undefined
    this.warmedCombatOverlaps = new Map()
    this.elapsed = 0
  }

  async authoredCompiler() {
    if (!this.primary.renderer.backend.isWebGPUBackend) return undefined
    this.authoredWGSL ??= import('./authored-wgsl.js').then(({ createAuthoredWGSL }) => createAuthoredWGSL())
    return this.authoredWGSL
  }

  async prepare(bank, camera, onProgress, spells) {
    if (!this.primary.scene.environment) await loadEnvironment(this.primary.scene)
    let runtime = this.banks.get(bank)
    if (!runtime) {
      const suite = await loadBank(bank)
      runtime = new Runtime(this.primary.renderer, bank, suite, this.primary)
      runtime.syncLiveFrame()
      this.banks.set(bank, runtime)
    }
    await runtime.prepare(camera, onProgress, spells, this.hasActiveCasts)
  }

  async preparePathCasting(camera, onProgress, spells, actors = []) {
    if (!this.primary.scene.environment) await loadEnvironment(this.primary.scene)
    this.primary.syncLiveFrame()
    if (!this.pathCasting) {
      const { createSharedPathCasting } = await import('./path-casting.js')
      this.pathCasting = createSharedPathCasting({
        scene: this.primary.scene,
        camera: this.primary.camera,
        environment: this.primary.environment,
      })
    }
    if (this.hasActiveCasts) {
      onProgress(spells.length, spells.length)
      return
    }
    const { width, height } = this.canvas
    const scale = Math.min(1, 480 / Math.max(1, width), 300 / Math.max(1, height))
    if (scale < 1) this.setSize(Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale)))
    const { frame } = this.primary.suite
    const time = frame.uTime.value
    const delta = frame.uDelta.value
    let previewTime = this.elapsed
    try {
      await this.pathCasting.prepare(
        onProgress,
        spells,
        () => {
          this.primary.render(camera, actors, false, [this.pathCasting], previewTime)
          this.primary.render(camera, actors, true, [this.pathCasting], previewTime)
        },
        tick => {
          previewTime += tick
          frame.uTime.value = previewTime
          frame.uDelta.value = tick
        },
      )
    } finally {
      frame.uTime.value = time
      frame.uDelta.value = delta
    }
  }

  disablePathCasting() {
    this.pathCasting?.dispose()
    this.pathCasting = undefined
  }

  async prepareLinearExt(id, camera, actors) {
    if (this.linearExt?.prepared.has(id)) return
    if (!this.primary.scene.environment) await loadEnvironment(this.primary.scene)
    this.primary.syncLiveFrame()
    const { SharedLinearExt } = await import('./linear-ext.js')
    const runtime = this.linearExt ?? new SharedLinearExt(this.primary.scene, this.primary.camera, await this.authoredCompiler())
    const { frame } = this.primary.suite
    const time = frame.uTime.value
    const delta = frame.uDelta.value
    let previewTime = this.elapsed
    const { width, height } = this.canvas
    const scale = Math.min(1, 480 / width, 300 / height)
    if (scale < 1) this.setSize(Math.round(width * scale), Math.round(height * scale))
    try {
      await runtime.prepare(id, () =>
        drawChecked(this.primary.renderer, () => this.primary.render(camera, actors, false, [runtime], previewTime)), tick => {
        previewTime += tick
        frame.uTime.value = previewTime
        frame.uDelta.value = tick
      })
      this.linearExt = runtime
    } catch (error) {
      if (!this.linearExt) runtime.dispose()
      throw error
    } finally {
      frame.uTime.value = time
      frame.uDelta.value = delta
      if (scale < 1) this.setSize(width, height)
    }
  }

  async prepareCinematic(camera, onProgress, spells, actors, handsPoint) {
    const { scene, renderer } = this.primary
    const { frame } = this.primary.suite
    if (!scene.environment) await loadEnvironment(scene)
    this.primary.syncLiveFrame()
    const settings = {
      sync: () => {
        cinematicFrame.uCameraNear.value = frame.uCameraNear.value
        cinematicFrame.uCameraFar.value = frame.uCameraFar.value
        cinematicFrame.uResolution.value.copy(frame.uResolution.value)
        cinematicFrame.uEnvMap.value = scene.environment
        cinematicFrame.uLightDir.value.copy(frame.uLightDir.value)
      },
      preview: bank => drawChecked(renderer, () => this.primary.render(camera, actors, false, [bank], this.elapsed)),
    }
    const [{ createCinematicRuntime }, { frame: cinematicFrame }, { AuthoredShaderPasses }, { installCinematicFloorHoles }] = await Promise.all([
      import('../cinematic-vfx/runtime.js'), import('../cinematic-vfx/core/FrameUniforms.js'), import('./legacy-shader.js'),
      import('./cinematic-floor.js'),
    ])
    const pending = spells.filter(id => !this.cinematic?.prepared.has(id))
    if (!pending.length) return
    if (!this.cinematicFloorInstalled && pending.includes('abyssalMaw')) {
      installCinematicFloorHoles(this.primary)
      this.cinematicFloorInstalled = true
    }
    if (this.cinematic) {
      const shared = this.cinematic.shared
      Object.assign(shared, settings, { preparing: true })
      try {
        await this.cinematic.prepare(scene, onProgress, pending)
      } finally {
        shared.preparing = false
      }
    } else {
      const shaderPasses = new AuthoredShaderPasses(frame, await this.authoredCompiler())
      const shared = { ...settings, shaderPasses, preparing: true }
      try {
        this.cinematic = await createCinematicRuntime({
          scene, camera: this.primary.camera, renderer, shared, handsPoint,
        }, onProgress, pending)
      } catch (error) {
        shaderPasses.dispose()
        throw error
      } finally {
        shared.preparing = false
      }
    }
    for (const id of pending) this.cinematic.prepared.add(id)
  }

  isLinearExtBoostActive(id) { return this.linearExt?.isBoostActive(id) ?? false }

  resetLinearExt() {
    this.linearExt?.reset()
  }

  async prepareCombat(id, camera, actors, mainScene, drawMain) {
    if (this.combat.has(id)) return
    const { createCombatEffect } = await combatModules[id]()
    const effect = new LiveCombatEffect(this.primary.scene, createCombatEffect)
    this.combat.set(id, effect)
    try {
      effect.prepare(id, () => {
        this.primary.render(camera, actors, false, [])
        this.primary.render(camera, actors, true, [])
        if (effect.hasLight) this.withCombatLights(mainScene, drawMain)
      })
    } catch (error) {
      this.combat.delete(id)
      effect.dispose()
      throw error
    }
  }

  needsCombatOverlap(partner) {
    const overlap = combatOverlaps[partner]
    return this.combat.has(partner) && this.combat.has(overlap.other) && (
      !this.warmedCombatOverlaps.has(partner) ||
      (!overlap.drawMain && this.warmedCombatOverlaps.get(partner) !== this.primary.scene.environment)
    )
  }

  prepareCombatOverlap(partner, camera, actors, mainScene, drawMain) {
    if (!this.needsCombatOverlap(partner)) return
    const effect = this.combat.get(partner)
    const { other, ages, otherAges, drawMain: needsMain } = combatOverlaps[partner]
    const otherEffect = this.combat.get(other)
    // First use can occur while a player or enemy cast is already active.
    // Keep its timeline and temporarily draw only the preview effects.
    const activeGroups = [...this.combat.values()].flatMap(effect =>
      Array.from(effect.casts.values(), visual => visual.group)).filter(group => group.visible)
    for (const group of activeGroups) group.visible = false
    try {
      effect.prepare(partner, () => {
        otherEffect.prepare(other, () => {
          if (needsMain) this.withCombatLights(mainScene, drawMain)
          this.primary.render(camera, actors, true, [])
        }, otherAges)
      }, ages)
      this.warmedCombatOverlaps.set(partner, this.primary.scene.environment)
    } finally {
      for (const group of activeGroups) group.visible = true
    }
  }

  withCombatLights(scene, draw) {
    const lights = []
    for (const combat of this.combat.values()) {
      for (const { effect, group } of combat.casts.values()) {
        if (group.visible && effect.light && effect.light.intensity > 0) lights.push({ light: effect.light, group })
      }
    }
    try {
      // Some casts position their light relative to a translated effect group.
      for (const { light } of lights) scene.attach(light)
      draw()
    } finally {
      for (const { light, group } of lights) group.attach(light)
    }
  }

  setSize(width, height) {
    this.primary.setSize(width, height)
    for (const runtime of this.banks.values()) runtime.syncLiveFrame()
    if (this.pathCasting || this.linearExt) this.primary.syncLiveFrame()
  }

  update(game, delta, hostileCasts, camera) {
    this.elapsed += delta
    const { frame } = this.primary.suite
    for (const runtime of this.banks.values()) {
      if ((this.pathCasting || this.linearExt) && runtime.suite.frame === frame) runtime.elapsed = this.elapsed - delta
      runtime.update(game, delta, hostileCasts)
    }
    if (this.pathCasting || this.linearExt) {
      frame.uTime.value = this.elapsed
      frame.uDelta.value = delta
      if (camera) this.primary.updateCamera(camera, false, [])
      this.pathCasting?.update(game, delta)
      this.linearExt?.update(game, delta, hostileCasts)
    }
    if (this.cinematic && (this.cinematic.hasEffects || game.abilityBook.casts.some(cast => this.cinematic.prepared.has(cast.id)))) {
      this.cinematic.update(game, delta)
    }
    const casts = [...game.abilityBook.casts, ...hostileCasts]
    for (const [id, effect] of this.combat) effect.update(casts.filter(cast => cast.id === id))
  }

  get hasActiveCasts() {
    return [...this.combat.values()].some(effect => effect.casts.size > 0) || this.hasActiveBankCasts
  }

  get hasActiveBankCasts() {
    return [...this.banks.values()].some(runtime => runtime.casts.size > 0) || this.hasActivePathCasts || !!this.linearExt?.hasEffects || !!this.cinematic?.hasEffects
  }

  get hasActivePathCasts() {
    return !!this.pathCasting?.active.size
  }

  hidesEnemy(id) {
    return !!this.cinematic?.hidesEnemy(id) || [...this.banks.values()].some(runtime => runtime.hidesEnemy(id))
  }

  render(camera, actors, overlay) {
    const activeBanks = [
      ...Array.from(this.banks.values()).filter(runtime => runtime.casts.size),
      ...(this.pathCasting?.active.size ? [this.pathCasting] : []),
      ...(this.linearExt?.hasEffects ? [this.linearExt] : []),
      ...(this.cinematic?.hasEffects ? [this.cinematic] : []),
    ]
    this.primary.render(camera, actors, overlay, activeBanks, this.elapsed)
  }
}

function withFrame(frame, action) {
  const nodes = Object.values(frame).map(node => {
    const { value } = node
    return [node, value?.isVector2 || value?.isVector3 ? value.clone() : value]
  })
  try {
    return action()
  } finally {
    for (const [node, value] of nodes) {
      if (value?.isVector2 || value?.isVector3) node.value.copy(value)
      else node.value = value
    }
  }
}

class Runtime {
  constructor(renderer, bank, suite, sharedWorld, SharedPost) {
    const { frame, AbilityManager, Ground, RuneCircle, ParticleEngine, LightPool, DecalSystem,
      FissureSystem, BurstSystem, CameraShake, ScreenFlash, PostProcessing } = suite
    this.bank = bank
    this.suite = suite
    this.renderer = renderer
    this.backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2'
    this.canvas = renderer.domElement
    this.canvas.className = 'gen2-canvas'
    this.canvas.dataset.backend = this.backend
    this.canvas.setAttribute('aria-hidden', 'true')
    this.rig = { shakeOffset: new Vector3(), shakeRoll: 0 }
    if (sharedWorld) {
      const { scene, camera, yard, tiles, ground, runes, reflection, reflectionExclusions, environment, sunDirection, post } = sharedWorld
      Object.assign(this, { scene, camera, yard, tiles, ground, runes, reflection, reflectionExclusions, environment, sunDirection, post })
    } else {
      this.createWorld(renderer, Ground, RuneCircle, SharedPost)
    }
    this.sharedDepth = !!(sharedWorld || SharedPost)
    this.elapsed = 0
    frame.uLightDir.value.copy(this.sunDirection)
    if (!bank) {
      this.flash = { color: new Color(0xffffff), strength: 0 }
      return
    }

    this.dummies = new EncounterDummies(this.environment, suite.LETHAL_HIT_STRENGTH)
    this.scene.add(this.dummies.group)
    this.particles = new ParticleEngine(this.scene)
    this.lights = new LightPool(this.scene)
    this.decals = new DecalSystem(this.scene)
    this.fissures = new FissureSystem(this.scene)
    this.bursts = new BurstSystem(this.scene)
    this.shake = new CameraShake(this.rig)
    this.flash = new ScreenFlash()
    this.manager = new AbilityManager({
      scene: this.scene, camera: this.camera, environment: this.environment, particles: this.particles,
      lights: this.lights, decals: this.decals, fissures: this.fissures, bursts: this.bursts,
      shake: this.shake, flash: this.flash, runes: this.runes, dummies: this.dummies,
    })
    this.post ??= new PostProcessing({ gl: renderer }, this.scene, this.camera)
    this.casts = new Map()
    this.dummyPool = []
  }

  createWorld(renderer, Ground, RuneCircle, SharedPost) {
    this.scene = new Scene()
    this.scene.background = new Color(0x111826)
    this.scene.environmentIntensity = 0.6

    this.camera = new OrthographicCamera()
    this.camera.coordinateSystem = renderer.coordinateSystem
    this.camera.layers.enable(LAYER.VFX)
    const sun = new DirectionalLight(0xffedda, 2.3)
    sun.position.set(-8, 20, 10)
    sun.castShadow = true
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, far: 55 })
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.normalBias = 0.035
    this.scene.add(sun, new HemisphereLight(0xe5f1ff, 0x343f44, 1.35))
    this.sunDirection = sun.position.clone().normalize()

    const nativeRenderer = { gl: renderer }
    const environment = { renderer: nativeRenderer, scene: this.scene, registerShadowCaster: material => material }
    this.environment = environment
    const { room, tiles } = buildCourtyard()
    this.yard = room
    this.tiles = tiles
    this.reflection = new PlanarReflection(nativeRenderer)
    this.reflectionExclusions = [this.yard]
    this.scene.add(this.yard)
    if (Ground && RuneCircle) {
      this.runes = new RuneCircle(renderer.getMaxAnisotropy())
      this.ground = new Ground(environment, this.runes, this.reflection)
      this.ground.mesh.geometry.dispose()
      this.ground.mesh.geometry = new PlaneGeometry(26.6, 20.55)
      this.ground.mesh.position.y = 0.001
      this.ground.mesh.updateMatrix()
      this.reflectionExclusions.push(this.ground.mesh)
      this.scene.add(this.ground.mesh)
    }
    if (SharedPost) this.post = new SharedPost(nativeRenderer, this.scene, this.camera, true)
  }

  syncLiveFrame() {
    const { frame } = this.suite
    const { depthTarget } = this.post
    frame.uSceneDepth.value = this.bank === 'gen2' ? depthTarget.depthTexture : depthTarget.texture
    if (this.scene.environment) frame.uEnvMap.value = this.scene.environment
    this.renderer.getDrawingBufferSize(frame.uResolution.value)
  }

  setNormalTerrain(normal = false) {
    this.tiles.visible = normal
    this.ground.mesh.visible = !normal
  }

  async prepare(sourceCamera, onProgress, ids, liveCasts = false) {
    const elements = ids ? ids.map(id => abilities[id].element) : this.manager.elements
    await this.suite.preloadModels?.(elements)
    if (liveCasts || this.casts.size) {
      onProgress(elements.length, elements.length)
      return
    }
    if (this.backend !== 'WebGL 2' && this.bank === 'gen2') return
    const { width, height } = this.canvas
    const scale = this.bank === 'gen2-vol2' ? Math.min(1, 480 / Math.max(1, width), 300 / Math.max(1, height)) : 1
    if (scale < 1) this.setSize(Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale)))
    await this.prepareFirstCasts(sourceCamera, onProgress, elements)
  }

  previewSettings() {
    return structuredClone(this.suite.settings)
  }

  drawPreview(element, targetFrame, revision, sourceCamera, changes, width, height) {
    const state = this.previewState
    if (!state) return
    const { settings, frame, rng } = this.suite
    const original = changes.map(([section, key]) => settings[section][key])
    const liveSeed = rng.getState()
    try {
      for (const [section, key, value] of changes) settings[section][key] = value
      withFrame(frame, () => {
        frame.uEnvMap.value = this.scene.environment
        if (state.width !== width || state.height !== height || state.dpr !== devicePixelRatio) {
          this.setSize(width, height)
          Object.assign(state, { width, height, dpr: devicePixelRatio,
            size: frame.uResolution.value.clone() })
        }
        frame.uResolution.value.copy(state.size)
        frame.uSceneDepth.value = this.previewDepth
        frame.uDelta.value = targetFrame ? 1 / 60 : 0
        if (state.element !== element || state.revision !== revision || targetFrame < state.frame) {
          rng.seed(element)
          this.reset()
          this.elapsed = frame.uTime.value = frame.uDelta.value = 0
          this.ground.update(0)
          this.ground.uniforms.uRuneCentre.value.set(0, 0)
          this.manager.cast(new Vector3(), new Vector3(0, 0, 1), 0, element)
          state.frame = 0
          state.element = element
          state.revision = revision
        } else rng.restoreState(state.seed)
        frame.uTime.value = this.elapsed
        frame.uShaderIntensity.value = settings.global.shaderIntensity
        frame.uGlobalGlow.value = settings.global.glow
        for (; state.frame < targetFrame; state.frame++) this.advanceEffects(1 / 60)
        state.seed = rng.getState()
        this.renderer.toneMappingExposure = settings.post.exposure
        this.updateCamera(sourceCamera)
        this.draw()
      })
    } finally {
      rng.restoreState(liveSeed)
      changes.forEach(([section, key], index) => { settings[section][key] = original[index] })
    }
  }

  setSize(width, height) {
    const ratio = worldPixelRatio(width, height, 1.5)
    this.renderer.setDrawingBufferSize(width, height, ratio)
    this.reflection.setSize(width, height, ratio)
    this.post.setSize(width, height, ratio)
    if (this.sharedDepth) this.syncLiveFrame()
  }

  async prepareFirstCasts(sourceCamera, onSpellsPrepared, elements) {
    const { frame, rng } = this.suite
    const origin = new Vector3()
    const direction = new Vector3(0, 0, 1)
    const tick = 1 / 60
    const drawn = new Set()
    let prepared = 0
    let lastYield = performance.now()
    try {
      onSpellsPrepared(0, elements.length)
      for (const element of elements) {
        this.reset()
        this.updateCamera(sourceCamera)
        // No gameplay encounter is bound during preparation. The dummy rigs
        // still exercise shadows and every spell's target-specific effects.
        this.manager.cast(origin, direction, 0, element)
        this.dummies.setVisible(true)
        while (this.manager.focus) {
          let newMesh = false
          this.scene.traverseVisible(object => {
            if (!object.isMesh || drawn.has(object)) return
            drawn.add(object)
            newMesh = true
          })
          // A mesh can debut in a later phase or in a separate render pass.
          // Draw those frames on the detached canvas using the live passes.
          if (newMesh) this.draw()
          this.advanceEffects(tick)
          if (performance.now() - lastYield >= 12) {
            await new Promise(resolve => setTimeout(resolve, 0))
            lastYield = performance.now()
          }
        }
        onSpellsPrepared(++prepared, elements.length)
      }
    } finally {
      this.reset()
      this.elapsed = frame.uTime.value = frame.uDelta.value = 0
      this.ground?.update(0)
      rng.seed()
    }
    this.updateCamera(sourceCamera)
    this.draw()
  }

  hidesEnemy(id) {
    return [...this.casts.values()].some(({ dummies }) => dummies.hidesEnemy(id))
  }

  reset() {
    this.manager.clear()
    for (const cast of this.casts.keys()) this.release(cast)
    this.dummies.bind(null, null, 0)
    this.runes?.reset()
    this.particles.reset()
    this.lights.reset()
    this.decals.clear()
    this.fissures.clear()
    this.bursts.clear()
    this.shake.reset()
    this.flash.reset()
  }

  release(cast) {
    const { ability, dummies } = this.casts.get(cast)
    this.manager.retire(ability)
    dummies.bind(null, null, 0)
    dummies.resetAll()
    dummies.group.removeFromParent()
    this.dummyPool.push(dummies)
    this.casts.delete(cast)
  }

  update(game, delta, hostileCasts) {
    const casts = [...game.abilityBook.casts, ...hostileCasts].filter(cast => gen2BankFor(cast.id) === this.bank)
    const hadCasts = this.casts.size > 0
    if (this.enemies !== game.enemies) {
      this.reset()
      this.enemies = game.enemies
    }
    for (const cast of this.casts.keys()) {
      if (!casts.includes(cast)) this.release(cast)
    }
    for (const cast of casts) {
      if (this.casts.has(cast)) continue
      const { element } = abilities[cast.id]
      const dummies = this.dummyPool.pop() ?? new EncounterDummies(this.environment, this.suite.LETHAL_HIT_STRENGTH)
      // Hostile visuals get their own target points without executing yard enemies.
      dummies.bind(cast.casterId ? { enemies: [] } : game, cast, this.suite.zoneRadiusOf(element))
      this.scene.add(dummies.group)
      const ability = this.manager.cast(new Vector3(cast.end.x, 0, cast.end.z),
        new Vector3(cast.direction.x, 0, cast.direction.z), 0, element, dummies)
      this.casts.set(cast, { ability, dummies })
    }

    for (const { dummies } of this.casts.values()) dummies.trackEnemies()
    if (!this.casts.size) {
      if (hadCasts) this.reset()
      return
    }
    if (!delta) return
    this.advanceEffects(delta)
    for (const [cast, { ability, dummies }] of this.casts) {
      dummies.hideUnused()
      if (this.manager.active.includes(ability)) continue
      if (cast.casterId) game.finishLabGen2(cast)
      else game.abilityBook.finish(cast)
      this.release(cast)
    }
    if (!this.casts.size) this.reset()
  }

  advanceEffects(delta) {
    const { frame, settings } = this.suite
    this.elapsed += delta
    frame.uTime.value = this.elapsed
    frame.uDelta.value = delta
    frame.uShaderIntensity.value = settings.global.shaderIntensity
    frame.uGlobalGlow.value = settings.global.glow
    this.runes?.update(this.elapsed)
    this.ground?.update(this.elapsed)
    this.manager.update(delta)
    this.particles.flush()
    this.decals.update(delta)
    this.fissures.update(delta)
    this.bursts.update(delta)
    this.lights.update(delta)
    this.shake.update(delta)
    this.flash.update(delta)
  }

  updateCamera(source, overlay = false, banks = [this]) {
    const { camera } = this
    const { left, right, top, bottom, near, far, zoom } = source
    Object.assign(camera, { left, right, top, bottom, near, far, zoom })
    camera.position.copy(source.position)
    camera.quaternion.copy(source.quaternion)
    if (!overlay) {
      for (const bank of banks) {
        camera.position.add(bank.rig.shakeOffset)
        camera.rotateZ(bank.rig.shakeRoll)
      }
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    for (const { suite: { frame } } of banks) {
      frame.uCameraNear.value = near
      frame.uCameraFar.value = far
    }
  }

  render(source, actors, overlay = false, banks = [this], postTime = this.elapsed) {
    this.updateCamera(source, overlay, banks)
    // Both renderers use the same courtyard coordinates and live character poses.
    const parents = actors.map(actor => actor.parent)
    this.scene.add(...actors)
    try {
      const adapted = banks.filter(bank => bank.draw)
      const draw = () => this.draw(overlay, banks, postTime)
      adapted.reduceRight((next, bank) => () => bank.draw(next), draw)()
    } finally {
      actors.forEach((actor, index) => parents[index].add(actor))
    }
  }

  draw(overlay = false, banks = [this], postTime = this.elapsed) {
    const { camera } = this
    if (!banks.length) {
      this.drawDirect(overlay)
      return
    }
    this.post.renderDepth()
    let flash = this.flash
    this.reflection.updateCamera(camera)
    for (const bank of banks) {
      bank.manager.preRender?.(this.renderer, camera, this.reflection.reflectCamera)
      if (bank.flash.strength > flash.strength) flash = bank.flash
    }
    this.reflection.render(this.scene, camera, this.reflectionExclusions)
    this.post.sync(postTime, flash, banks.length === 1 ? banks[0].postSettings : undefined)
    this.composite(overlay, () => this.post.render(overlay))
  }

  drawDirect(overlay = false) {
    this.renderer.setRenderTarget(null)
    this.composite(overlay, () => this.renderer.render(this.scene, this.camera))
  }

  composite(overlay, draw) {
    if (!overlay) {
      draw()
      return
    }
    const { scene, renderer, camera } = this
    const background = scene.background
    const mask = camera.layers.mask
    const color = renderer.getClearColor(new Color())
    const alpha = renderer.getClearAlpha()
    scene.background = null
    // The world still participates in the depth and reflection passes above.
    camera.layers.set(LAYER.VFX)
    scene.traverse(object => { if (object.isLight) object.layers.enable(LAYER.VFX) })
    renderer.setClearColor(0, 0)
    try {
      draw()
    } finally {
      renderer.setClearColor(color, alpha)
      scene.background = background
      camera.layers.mask = mask
    }
  }
}
