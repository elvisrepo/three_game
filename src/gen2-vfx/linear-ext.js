import { Group, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu'
import { Discard, Fn, If, atan, float, mix, select, smoothstep, step, uniform, uv, vec2, vec4 } from 'three/tsl'
import { linearExtSpells } from '../linear-ext-spells'
import { AbilityManager } from '../linear-ext-vfx/abilities/AbilityManager.js'
import { settings } from '../linear-ext-vfx/config/settings.js'
import { getColor } from '../linear-ext-vfx/utils/color.js'
import { createSharedRockMaterial } from './rock-material.js'
import { verdantGateMaterial } from './verdant-gate.js'
import { frame } from '../gen2-vol2-vfx/core/FrameUniforms.js'
import { BurstSystem } from '../gen2-vol2-vfx/effects/BurstSphere.js'
import { CameraShake } from '../gen2-vol2-vfx/effects/CameraShake.js'
import { DecalSystem } from '../gen2-vol2-vfx/effects/GroundDecals.js'
import { LAYER } from '../gen2-vol2-vfx/core/Layers.js'
import { LightPool } from '../gen2-vol2-vfx/effects/LightPool.js'
import { ScreenFlash } from '../gen2-vol2-vfx/effects/ScreenFlash.js'
import { ParticleEngine } from '../gen2-vol2-vfx/particles/ParticleEngine.js'

const tau = Math.PI * 2
const nextTask = () => new Promise(resolve => setTimeout(resolve, 0))
const postSettings = { ...settings.post, grain: 0, distortion: 0.045 }

function firePortalMaterial({ uniforms, vertexShader, fragmentShader, ...options }, ring) {
  const material = new MeshBasicNodeMaterial({ ...options, forceSinglePass: true })
  material.name = ring ? 'Fire Portal ring (TSL)' : 'Fire Portal opening (TSL)'
  const u = material.uniforms = Object.fromEntries(Object.entries(uniforms).map(([name, { value }]) =>
    [name, name === 'uGlobalGlow' ? frame.uGlobalGlow : uniform(value)]))
  // The authoring driver controls the spark tracing the rim and the opening behind it.
  material.fragmentNode = Fn(() => {
    const p = uv().sub(0.5).mul(u.uQuadSize).toVar()
    const r = p.length().toVar()
    const radius = u.uRadius.max(0.1).toVar()
    if (!ring) {
      const aperture = u.uAperture.mul(radius).toVar()
      const hole = float(1).sub(smoothstep(aperture.sub(u.uVoidFeather.max(0.02)), aperture, r))
      const alpha = hole.mul(u.uVoid).mul(u.uOpacity).toVar()
      If(aperture.lessThan(0.01).or(alpha.lessThan(0.004)), () => Discard())
      const lip = r.div(aperture.max(0.05)).clamp().pow(5).mul(u.uVoidWarm)
      return vec4(mix(u.uColorVoid, u.uColorWarm, lip), alpha)
    }

    const offset = r.sub(radius).toVar()
    const width = select(offset.greaterThanEqual(0), u.uRingWidth, u.uRingInner).max(0.02)
    const band = offset.abs().negate().div(width).exp().toVar()
    const turn = atan(p.y, p.x).add(Math.PI / 2).div(tau).fract().toVar()
    const behind = u.uScribe.sub(turn).mul(tau).mul(radius).toVar()
    const feather = u.uScribeFeather.max(0.02).add(offset.abs().mul(2.5)).toVar()
    const drawn = float(1).sub(smoothstep(0, feather, behind.negate())
      .mul(smoothstep(0, feather, float(1).sub(turn).mul(tau).mul(radius))))
    const heat = behind.max(0).negate().div(u.uTrail.max(0.05)).exp().mul(u.uTrailHeat).mul(step(0, behind)).add(1).toVar()
    const glow = band.mul(u.uRing).mul(heat).mul(drawn)
    const core = band.pow(4).mul(u.uRingHot).mul(drawn).mul(heat).toVar()
    const angle = u.uScribe.min(1).mul(tau).sub(Math.PI / 2).toVar()
    const head = p.sub(vec2(angle.cos(), angle.sin()).mul(radius)).length().negate()
      .div(u.uHeadSize.max(0.03)).exp().mul(u.uHead).toVar()
    const alpha = glow.add(core).mul(u.uOpen).add(head).add(head.pow(3).mul(0.5)).clamp().mul(u.uOpacity).toVar()
    If(alpha.lessThan(0.004), () => Discard())
    return vec4(mix(u.uColorRing, u.uColorHot, core.add(head).clamp()).mul(u.uGlobalGlow), alpha)
  })()
  return material
}

export class SharedLinearExt {
  constructor(scene, camera) {
    this.suite = { frame }
    this.stage = new Group()
    this.stage.name = 'Linear Ext spell effects (shared)'
    scene.add(this.stage)
    this.stage.visible = false
    this.postSettings = postSettings
    this.rig = { shakeOffset: new Vector3(), shakeRoll: 0 }
    this.particles = new ParticleEngine(this.stage)
    this.lights = new LightPool(this.stage)
    for (const { light } of this.lights.lights) light.layers.enable(LAYER.VFX)
    this.flash = new ScreenFlash()
    this.shake = new CameraShake(this.rig)
    this.decals = new DecalSystem(this.stage)
    this.bursts = new BurstSystem(this.stage)
    this.prepared = new Set()
    this.manager = new AbilityManager({
      scene: this.stage, camera, particles: this.particles, lights: this.lights, frame,
      flash: this.flash, shake: this.shake, decals: this.decals, bursts: this.bursts,
      createFirePortalMaterial: firePortalMaterial,
      createVerdantGateMaterial: verdantGateMaterial,
      rockInOverlay: true,
      createRockMaterial: (_environment, mossAmount) => createSharedRockMaterial({
        name: 'Verdant Gate stone (TSL)', palette: settings.portal, getColor, mossAmount,
      }),
    })
    this.records = new Map()
    this.origin = new Vector3()
    this.direction = new Vector3()
  }

  get hasEffects() { return this.manager.active.length > 0 }

  cast({ id, origin, direction, length, casterId }) {
    this.stage.visible = true
    this.origin.set(origin.x, 0, origin.z)
    this.direction.set(direction.x, 0, direction.z)
    return this.manager.cast(this.origin, this.direction, length, linearExtSpells[id].element, casterId)
  }

  simulate(dt) {
    this.manager.update(dt)
    this.particles.flush()
    this.lights.update(dt)
    this.shake.update(dt)
    this.decals.update(dt)
    this.bursts.update(dt)
    this.flash.update(dt)
  }

  update(game, dt, hostileCasts) {
    if (this.enemies !== game.enemies) {
      this.reset()
      this.enemies = game.enemies
    }
    const casts = [...game.abilityBook.casts, ...hostileCasts].filter(cast => this.prepared.has(cast.id))
    for (const cast of casts) {
      if (!this.records.has(cast)) this.records.set(cast, this.cast(cast))
    }
    if (!this.hasEffects) return
    this.simulate(dt)
    for (const [cast, ability] of this.records) {
      if (this.manager.active.includes(ability)) {
        if (casts.includes(cast)) continue
        if (ability.isPersistent) ability.dismiss()
      }
      game.finishLabSpell(cast)
      this.records.delete(cast)
    }
    if (!this.hasEffects) this.reset()
  }

  reset() {
    this.manager.clear()
    this.records.clear()
    this.particles.reset()
    this.lights.reset()
    this.flash.reset()
    this.shake.reset()
    this.decals.clear()
    this.bursts.clear()
    this.stage.visible = false
  }

  async prepare(id, draw, advanceClock) {
    if (this.hasEffects) {
      this.prepared.add(id)
      return
    }
    const drawn = new Set()
    const tick = 1 / 60
    let lastYield = performance.now()
    try {
      const ability = this.cast({ id, origin: { x: 0, z: 2 }, direction: { x: 0, z: -1 }, length: 5 })
      for (let elapsed = 0; elapsed < 8 && this.hasEffects; elapsed += tick) {
        if (elapsed >= 2 && !ability.wantsCamera) ability.dismiss()
        advanceClock(tick)
        this.simulate(tick)
        let needsDraw = false
        this.stage.traverseVisible(node => {
          if (!node.isMesh || drawn.has(node) || (node.isInstancedMesh && !node.count)) return
          drawn.add(node)
          needsDraw = true
        })
        if (needsDraw) draw()
        if (performance.now() - lastYield < 12) continue
        await nextTask()
        lastYield = performance.now()
      }
    } finally {
      this.reset()
    }
    this.prepared.add(id)
  }

  dispose() {
    this.reset()
    this.manager.dispose()
    this.particles.dispose()
    this.lights.dispose()
    this.decals.dispose()
    this.bursts.dispose()
    this.stage.removeFromParent()
  }
}
