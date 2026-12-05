import { CurvePath, Group, LineCurve3, Vector3 } from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { isDrawnSpell } from '../path-casting'
import { AbilityPhase } from './abilities/Ability.js'
import { patchOnBeforeCompile } from '../cinematic-vfx/utils/shaderPatch.js'
import { EarthAbility } from './abilities/EarthAbility.js'
import { FireAbility } from './abilities/FireAbility.js'
import { WaterAbility } from './abilities/WaterAbility.js'
import { settings } from './config/settings.js'
import { frame } from './core/FrameUniforms.js'
import { LAYER } from './core/Layers.js'
import { BurstSystem } from './effects/BurstSphere.js'
import { DecalSystem } from './effects/GroundDecals.js'
import { LightPool } from './effects/LightPool.js'
import { ScreenFlash } from './effects/ScreenFlash.js'
import { ParticleEngine } from './particles/ParticleEngine.js'
import { PostProcessing } from './postprocessing/PostProcessing.js'

const sky = new URL('../gen2-vfx/spruit_sunrise.hdr', import.meta.url).href
const nextTask = () => new Promise(resolve => setTimeout(resolve, 0))

function flightCurve(path) {
  const curve = new CurvePath()
  const points = path.map(({ x, z }) => new Vector3(x, 0, z))
  for (let i = 1; i < points.length; i++) {
    if (!points[i].equals(points[i - 1])) curve.add(new LineCurve3(points[i - 1], points[i]))
  }
  return curve
}

export async function createPathCastingRuntime(options, onProgress, spells) {
  const hdr = await new HDRLoader().loadAsync(sky)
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
  constructor({ renderer, scene, camera }, hdr) {
    this.hdr = hdr
    frame.uEnvMap.value = hdr
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.stage = new Group()
    this.stage.name = 'Path Casting spell effects'
    this.particles = new ParticleEngine(this.stage)
    this.decals = new DecalSystem(this.stage)
    this.bursts = new BurstSystem(this.stage)
    this.lights = new LightPool(this.stage)
    this.flash = new ScreenFlash()
    const shake = {
      add: strength => { this.shake = Math.min(0.16, this.shake + strength * 0.025) },
      rumble: strength => { this.shake = Math.max(this.shake, Math.min(0.035, strength * 0.12)) },
    }
    const environment = { registerShadowCasterWithPatch: patchOnBeforeCompile }
    const context = {
      scene: this.stage, camera, environment, particles: this.particles, decals: this.decals,
      bursts: this.bursts, lights: this.lights, flash: this.flash, shake,
    }
    this.abilities = new Map([
      ['fireTrail', new FireAbility(context)],
      ['waterSurge', new WaterAbility(context)],
      ['faultLine', new EarthAbility(context)],
    ])
    this.active = new Map()
    for (const ability of this.abilities.values()) this.stage.add(ability.group)
    this.post = new PostProcessing({ gl: renderer }, scene, camera)
    // Match the yard's base color. The authored bloom, distortion and flash
    // still apply while the spell is visible.
    Object.assign(settings.post, {
      chromaticAberration: 0, vignette: 0, contrast: 1, saturation: 1,
      temperature: 0, lift: 0, gain: 1, grain: 0,
    })
    this.reset()
  }

  setSize(width, height, ratio) {
    this.post.setSize(width, height, ratio)
  }

  reset() {
    this.active.clear()
    for (const ability of this.abilities.values()) ability.destroy()
    this.particles.reset()
    this.decals.clear()
    this.bursts.clear()
    this.lights.reset()
    this.flash.reset()
    this.elapsed = this.shake = 0
  }

  update(game, dt) {
    if (game.enemies !== this.enemies) {
      this.reset()
      this.enemies = game.enemies
    }
    const book = game.abilityBook
    const casts = book.casts.filter(cast => cast.path && isDrawnSpell(cast.id))
    for (const [id, record] of this.active) {
      if (casts.includes(record.cast)) continue
      record.ability.destroy()
      this.active.delete(id)
    }
    for (const cast of casts) {
      if (this.active.has(cast.id)) continue
      const ability = this.abilities.get(cast.id)
      ability.spawn(flightCurve(cast.path))
      this.active.set(cast.id, { cast, ability, tail: 0 })
    }
    if (!dt || !this.active.size) return

    this.advanceClock(dt)
    for (const [id, record] of this.active) {
      const { cast, ability } = record
      if (this.advanceAbility(ability, dt)) game.impactDrawnSpell(cast)
      if (!ability.isFinished) continue
      record.tail += dt
      if (record.tail >= 1.2) {
        book.finish(cast)
        ability.destroy()
        this.active.delete(id)
      }
    }
    this.updateEffects(dt)
    if (!this.active.size) this.reset()
  }

  advanceClock(dt) {
    this.elapsed += dt
    frame.uTime.value = this.elapsed
    frame.uDelta.value = dt
    frame.uShaderIntensity.value = settings.global.shaderIntensity
    frame.uGlobalGlow.value = settings.global.glow
    this.shake *= Math.exp(-12 * dt)
  }

  advanceAbility(ability, dt) {
    const wasTravelling = ability.phase === AbilityPhase.TRAVEL
    ability.update(dt)
    return wasTravelling && ability.phase === AbilityPhase.IMPACT
  }

  updateEffects(dt) {
    this.particles.flush()
    this.decals.update(dt)
    this.bursts.update(dt)
    this.lights.update(dt)
    this.flash.update(dt)
  }

  async prepare(onProgress, spells = [...this.abilities.keys()]) {
    if (this.active.size) {
      onProgress(spells.length, spells.length)
      return
    }
    onProgress(0, spells.length)
    await nextTask()
    const { width, height } = this.renderer.domElement
    const scale = Math.min(1, 480 / Math.max(1, width), 300 / Math.max(1, height))
    this.setSize(Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale)), 1)
    const path = [{ x: 0, z: 3 }, { x: -1, z: 1 }, { x: 0, z: -1 }, { x: 2, z: -2 }]
    const drawn = new Set()
    let prepared = 0
    let lastYield = performance.now()
    const tick = 1 / 60
    try {
      for (const id of spells) {
        const ability = this.abilities.get(id)
        ability.spawn(flightCurve(path))
        while (!ability.isFinished) {
          this.advanceClock(tick)
          let draw = this.advanceAbility(ability, tick)
          this.updateEffects(tick)
          this.stage.traverseVisible(node => {
            if (!node.isMesh || node.geometry.drawRange.count === 0 || drawn.has(node)) return
            if (node.isInstancedMesh && node.count === 0) return
            drawn.add(node)
            draw = true
          })
          if (draw) this.render(false)
          if (performance.now() - lastYield >= 12) {
            await nextTask()
            lastYield = performance.now()
          }
        }
        this.reset()
        onProgress(++prepared, spells.length)
        await nextTask()
      }
    } finally {
      this.reset()
    }
  }

  render(toScreen = true) {
    if (toScreen && !this.active.size) return false
    const { camera, scene, renderer } = this
    const mask = camera.layers.mask
    const { shadowMap } = renderer
    const autoUpdate = shadowMap.autoUpdate
    const x = toScreen ? Math.sin(this.elapsed * 93) * this.shake : 0
    const y = toScreen ? Math.cos(this.elapsed * 67) * this.shake * 0.48 : 0
    scene.add(this.stage)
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
      this.stage.removeFromParent()
    }
    return true
  }

  dispose() {
    this.reset()
    for (const ability of this.abilities.values()) ability.dispose()
    this.hdr.dispose()
    frame.uEnvMap.value = null
    this.particles.dispose()
    this.decals.dispose()
    this.bursts.dispose()
    this.lights.dispose()
    this.post.dispose()
  }
}
