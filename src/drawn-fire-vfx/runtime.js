import { CurvePath, Group, LineCurve3, Vector3 } from 'three'
import { AbilityPhase } from './abilities/Ability.js'
import { FireAbility } from './abilities/FireAbility.js'
import { settings } from './config/settings.js'
import { frame } from './core/FrameUniforms.js'
import { LAYER } from './core/Layers.js'
import { BurstSystem } from './effects/BurstSphere.js'
import { DecalSystem } from './effects/GroundDecals.js'
import { LightPool } from './effects/LightPool.js'
import { ScreenFlash } from './effects/ScreenFlash.js'
import { ParticleEngine } from './particles/ParticleEngine.js'
import { PostProcessing } from './postprocessing/PostProcessing.js'

function flightCurve(path) {
  const curve = new CurvePath()
  const points = path.map(({ x, z }) => new Vector3(x, 0, z))
  for (let i = 1; i < points.length; i++) {
    if (!points[i].equals(points[i - 1])) curve.add(new LineCurve3(points[i - 1], points[i]))
  }
  return curve
}

export async function createDrawnFireRuntime(options, onProgress) {
  const runtime = new Runtime(options)
  try {
    await runtime.prepare(onProgress)
    return runtime
  } catch (error) {
    runtime.dispose()
    throw error
  }
}

class Runtime {
  constructor({ renderer, scene, camera }) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.stage = new Group()
    this.stage.name = 'Fire Trail spell effects'
    this.particles = new ParticleEngine(this.stage)
    this.decals = new DecalSystem(this.stage)
    this.bursts = new BurstSystem(this.stage)
    this.lights = new LightPool(this.stage)
    this.flash = new ScreenFlash()
    const shake = { add: strength => { this.shake = Math.min(0.16, this.shake + strength * 0.025) } }
    this.ability = new FireAbility({
      scene: this.stage, camera, particles: this.particles, decals: this.decals,
      bursts: this.bursts, lights: this.lights, flash: this.flash, shake,
    })
    this.stage.add(this.ability.group)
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
    this.cast = undefined
    this.ability.destroy()
    this.particles.reset()
    this.decals.clear()
    this.bursts.clear()
    this.lights.reset()
    this.flash.reset()
    this.elapsed = this.tail = this.shake = 0
  }

  update(game, dt) {
    if (game.enemies !== this.enemies) {
      this.reset()
      this.enemies = game.enemies
    }
    const next = game.abilityBook.casts.find(cast => cast.id === 'fireTrail')
    if (next?.path && next !== this.cast) {
      this.reset()
      this.cast = next
      this.ability.spawn(flightCurve(next.path))
    } else if (!next && this.cast) this.reset()
    if (!dt || !this.cast) return

    if (this.simulate(dt)) game.impactDrawnFire(this.cast)
    if (this.ability.isFinished) {
      this.tail += dt
      if (this.tail >= 1.2) {
        game.abilityBook.finish(this.cast)
        this.reset()
      }
    }
  }

  simulate(dt) {
    this.elapsed += dt
    frame.uTime.value = this.elapsed
    frame.uDelta.value = dt
    frame.uShaderIntensity.value = settings.global.shaderIntensity
    frame.uGlobalGlow.value = settings.global.glow
    this.shake *= Math.exp(-12 * dt)
    const wasTravelling = this.ability.phase === AbilityPhase.TRAVEL
    this.ability.update(dt)
    this.particles.flush()
    this.decals.update(dt)
    this.bursts.update(dt)
    this.lights.update(dt)
    this.flash.update(dt)
    return wasTravelling && this.ability.phase === AbilityPhase.IMPACT
  }

  async prepare(onProgress) {
    onProgress(0, 1)
    await new Promise(resolve => setTimeout(resolve, 0))
    const { width, height } = this.renderer.domElement
    const scale = Math.min(1, 480 / Math.max(1, width), 300 / Math.max(1, height))
    this.setSize(Math.max(2, Math.round(width * scale)), Math.max(2, Math.round(height * scale)), 1)
    const path = [{ x: 0, z: 3 }, { x: -1, z: 1 }, { x: 0, z: -1 }, { x: 2, z: -2 }]
    this.ability.spawn(flightCurve(path))
    const drawn = new Set()
    let lastYield = performance.now()
    try {
      while (!this.ability.isFinished) {
        let draw = this.simulate(1 / 60)
        this.stage.traverseVisible(node => {
          if (!node.isMesh || node.geometry.drawRange.count === 0 || drawn.has(node)) return
          drawn.add(node)
          draw = true
        })
        if (draw) this.render(false)
        if (performance.now() - lastYield >= 12) {
          await new Promise(resolve => setTimeout(resolve, 0))
          lastYield = performance.now()
        }
      }
    } finally {
      this.reset()
    }
    onProgress(1, 1)
  }

  render(toScreen = true) {
    if (toScreen && !this.cast) return false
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
    this.ability.dispose()
    this.particles.dispose()
    this.decals.dispose()
    this.bursts.dispose()
    this.lights.dispose()
    this.post.dispose()
  }
}
