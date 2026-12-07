import { ACESFilmicToneMapping, EquirectangularReflectionMapping, Group, Vector3 } from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { isLinearExtSpell, linearExtSpells, linearExtSpellIds } from '../linear-ext-spells'
import { patchOnBeforeCompile } from '../cinematic-vfx/utils/shaderPatch.js'
import { AbilityManager } from './abilities/AbilityManager.js'
import { settings } from './config/settings.js'
import { frame } from './core/FrameUniforms.js'
import { LAYER } from './core/Layers.js'
import { BurstSystem } from './effects/BurstSphere.js'
import { ElectricBoost } from './effects/ElectricBoost.js'
import { FireBoost } from './effects/FireBoost.js'
import { DecalSystem } from './effects/GroundDecals.js'
import { LightPool } from './effects/LightPool.js'
import { MagicBoost } from './effects/MagicBoost.js'
import { ScreenFlash } from './effects/ScreenFlash.js'
import { applyFresnelAura } from './materials/FresnelAura.js'
import { ParticleEngine } from './particles/ParticleEngine.js'
import { PostProcessing } from './postprocessing/PostProcessing.js'

const sky = new URL('../gen2-vfx/spruit_sunrise.hdr', import.meta.url).href
const environment = { registerShadowCasterWithPatch: patchOnBeforeCompile }
const auraMaterials = new WeakSet()
const nextTask = () => new Promise(resolve => setTimeout(resolve, 0))

function makeCharacter(group, rig) {
  const height = 1.8
  const joint = new Vector3()
  const widths = {
    Chest: 0.09, Head: 0.055, ArmL: 0.052, ArmR: 0.052, ElbowL: 0.043, ElbowR: 0.043,
    HandL: 0.034, HandR: 0.034, LegL: 0.058, LegR: 0.058, KneeL: 0.056, KneeR: 0.056,
    BootL: 0.045, BootR: 0.045,
  }
  const segments = []
  rig?.traverse(node => {
    if (node.isMesh && node.material.isMeshStandardMaterial && !auraMaterials.has(node.material)) {
      applyFresnelAura(node.material, environment)
      node.material.needsUpdate = true
      auraMaterials.add(node.material)
    }
    if (widths[node.name] && node.parent) segments.push({ node, radius: widths[node.name] * height })
  })
  return {
    position: group.position,
    height,
    get facing() { return group.rotation.y },
    writeBoneSegments(a, b) {
      const count = Math.min(segments.length, a.length, b.length)
      if (count) group.updateMatrixWorld(true)
      for (let i = 0; i < count; i++) {
        const { node, radius } = segments[i]
        joint.setFromMatrixPosition(node.parent.matrixWorld)
        a[i].set(joint.x, joint.y, joint.z, radius)
        joint.setFromMatrixPosition(node.matrixWorld)
        b[i].set(joint.x, joint.y, joint.z, 0)
      }
      return count
    },
  }
}

export async function createLinearExtRuntime(options, onProgress, spells) {
  const hdr = await new HDRLoader().loadAsync(sky)
  hdr.mapping = EquirectangularReflectionMapping
  frame.uEnvMap.value = hdr
  const runtime = new Runtime(options, hdr)
  try {
    await runtime.prepare(onProgress, spells)
    return runtime
  } catch (error) {
    runtime.dispose()
    throw error
  }
}

class Runtime {
  constructor({ scene, camera, renderer, player, rig }, hdr) {
    this.scene = scene
    this.camera = camera
    this.renderer = renderer
    this.hdr = hdr
    this.stage = new Group()
    this.stage.name = 'Linear Ext spell effects'
    this.character = makeCharacter(player, rig)
    this.particles = new ParticleEngine(this.stage)
    this.decals = new DecalSystem(this.stage)
    this.bursts = new BurstSystem(this.stage)
    this.flash = new ScreenFlash()
    this.lights = new LightPool(this.stage)
    const shake = {
      add: strength => { this.shakeAmount = Math.min(0.18, this.shakeAmount + strength * 0.024) },
      rumble: strength => { this.shakeAmount = Math.max(this.shakeAmount, Math.min(0.035, strength * 0.12)) },
    }
    const context = {
      scene: this.stage, camera, environment, character: this.character, shake, flash: this.flash,
      particles: this.particles, decals: this.decals, bursts: this.bursts, lights: this.lights,
    }
    this.manager = new AbilityManager(context)
    this.boosts = new Map([
      ['boost', new ElectricBoost(context)],
      ['magic', new MagicBoost(context)],
      ['fire', new FireBoost(context)],
    ])
    this.records = new Map()
    this.origin = new Vector3()
    this.direction = new Vector3()
    this.elapsed = 0
    this.shakeAmount = 0
    this.post = new PostProcessing({ gl: renderer }, scene, camera)
    // Keep the yard clear of film grain while retaining the spell post effects.
    settings.post.grain = 0
  }

  setSize(width, height, ratio) {
    this.post.setSize(width, height, ratio)
  }

  cast({ id, origin, direction, length, casterId }) {
    const { element } = linearExtSpells[id]
    const boost = this.boosts.get(element)
    if (boost) {
      // AbilityBook owns the single, editable cooldown in Floodgate.
      boost.cooldown = 0
      if (boost.active) boost.cancel()
      else boost.activate()
      return
    }
    this.origin.set(origin.x, 0, origin.z)
    this.direction.set(direction.x, 0, direction.z)
    return this.manager.cast(this.origin, this.direction, length, element, casterId)
  }

  simulate(dt) {
    this.elapsed += dt
    frame.uTime.value = this.elapsed
    frame.uDelta.value = dt
    frame.uShaderIntensity.value = settings.global.shaderIntensity
    frame.uGlobalGlow.value = settings.global.glow
    this.shakeAmount *= Math.exp(-12 * dt)
    this.manager.update(dt)
    for (const boost of this.boosts.values()) boost.update(dt)
    this.particles.flush()
    this.decals.update(dt)
    this.bursts.update(dt)
    this.lights.update(dt)
    this.flash.update(dt)
  }

  update(game, dt, sharedSpells, hostileCasts = []) {
    if (this.enemies !== game.enemies) {
      this.reset()
      this.enemies = game.enemies
    }
    const casts = [...game.abilityBook.casts, ...hostileCasts]
    for (const cast of casts) {
      if (!isLinearExtSpell(cast.id) || sharedSpells?.has(cast.id) || this.records.has(cast)) continue
      const ability = this.cast(cast)
      if (ability) this.records.set(cast, ability)
      else game.finishLabSpell(cast)
    }
    this.simulate(dt)
    for (const [cast, ability] of this.records) {
      if (this.manager.active.includes(ability)) {
        if (casts.includes(cast)) continue
        if (ability.isPersistent) ability.dismiss()
      }
      game.finishLabSpell(cast)
      this.records.delete(cast)
    }
  }

  isBoostActive(id) {
    return !!this.boosts.get(linearExtSpells[id].element)?.active
  }

  get hasEffects() {
    return this.manager.active.length > 0 || [...this.boosts.values()].some(boost => boost.active)
  }

  async prepare(onProgress, spells = linearExtSpellIds) {
    if (this.hasEffects) {
      onProgress(spells.length, spells.length)
      return
    }
    // Warm the same passes at a smaller size. ArenaView restores the viewport
    // before the first ready frame so full-size targets are allocated under the loader.
    const size = this.renderer.domElement
    const scale = Math.min(1, 480 / Math.max(1, size.width), 300 / Math.max(1, size.height))
    this.setSize(Math.max(2, Math.round(size.width * scale)), Math.max(2, Math.round(size.height * scale)), 1)
    const tick = 1 / 60
    const drawn = new Set()
    onProgress(0, spells.length)
    await nextTask()
    for (const [index, id] of spells.entries()) {
      let standing = 'persistent' in linearExtSpells[id]
      const ability = this.cast({ id, origin: { x: 0, z: 2 }, direction: { x: 0, z: -1 }, length: 5 })
      let lastYield = performance.now()
      for (let elapsed = 0; elapsed < 20; elapsed += tick) {
        if (standing && !ability.wantsCamera) {
          standing = false
          ability.dismiss()
        }
        this.simulate(tick)
        let draw = elapsed === 0
        this.stage.traverseVisible(node => {
          if (!node.isMesh || drawn.has(node)) return
          drawn.add(node)
          draw = true
        })
        if (draw) this.render(false)
        if (performance.now() - lastYield >= 12) {
          await nextTask()
          lastYield = performance.now()
        }
        if (!this.manager.active.length && !this.isBoostActive(id)) break
      }
      this.reset()
      onProgress(index + 1, spells.length)
      await nextTask()
    }
  }

  render(toScreen = true) {
    const { camera, scene, renderer } = this
    const mask = camera.layers.mask
    const { environment, environmentIntensity } = scene
    const { toneMapping, toneMappingExposure, shadowMap } = renderer
    const autoUpdate = shadowMap.autoUpdate
    const x = toScreen ? Math.sin(this.elapsed * 93) * this.shakeAmount : 0
    const y = toScreen ? Math.cos(this.elapsed * 67) * this.shakeAmount * 0.48 : 0
    scene.add(this.stage)
    scene.environment = this.hdr
    scene.environmentIntensity = settings.environment.envIntensity
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = settings.post.exposure
    shadowMap.autoUpdate = false
    shadowMap.needsUpdate = true
    camera.layers.enable(LAYER.VFX)
    camera.position.x += x
    camera.position.y += y
    this.post.composer.renderToScreen = toScreen
    try {
      this.post.sync(this.elapsed, this.flash)
      this.post.render()
    } finally {
      camera.position.x -= x
      camera.position.y -= y
      camera.layers.mask = mask
      camera.updateMatrixWorld(true)
      shadowMap.autoUpdate = autoUpdate
      renderer.toneMapping = toneMapping
      renderer.toneMappingExposure = toneMappingExposure
      scene.environment = environment
      scene.environmentIntensity = environmentIntensity
      this.stage.removeFromParent()
    }
  }

  reset() {
    this.manager.clear()
    this.records.clear()
    for (const boost of this.boosts.values()) {
      boost.cancel()
      boost.update(0)
    }
    this.decals.clear()
    this.bursts.clear()
    this.particles.reset()
    this.lights.reset()
    this.flash.reset()
    this.shakeAmount = 0
    this.elapsed = frame.uTime.value = frame.uDelta.value = 0
  }

  dispose() {
    this.reset()
    this.manager.dispose()
    for (const boost of this.boosts.values()) boost.dispose()
    this.particles.dispose()
    this.decals.dispose()
    this.bursts.dispose()
    this.lights.dispose()
    this.post.dispose()
    this.hdr.dispose()
    frame.uEnvMap.value = null
  }
}
