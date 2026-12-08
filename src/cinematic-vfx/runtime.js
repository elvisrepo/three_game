import { Box3, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { AbilityManager } from './abilities/AbilityManager.js'
import { buildAmethystRig } from './assets/AmethystRig.js'
import { buildGyroscopeRig } from './assets/GyroscopeRig.js'
import { buildReliquaryRig } from './assets/ReliquaryRig.js'
import { buildTomeRig } from './assets/TomeRig.js'
import { Dummy } from './combat/Dummy.js'
import { settings } from './config/settings.js'
import { frame } from './core/FrameUniforms.js'
import { LAYER } from './core/Layers.js'
import { BurstSystem } from './effects/BurstSphere.js'
import { DecalSystem } from './effects/GroundDecals.js'
import { LightPool } from './effects/LightPool.js'
import { ScreenFlash } from './effects/ScreenFlash.js'
import { ParticleEngine } from './particles/ParticleEngine.js'
import { PostProcessing } from './postprocessing/PostProcessing.js'
import { patchOnBeforeCompile } from './utils/shaderPatch.js'
import { floorHoles, MAX_FLOOR_HOLES } from './world/FloorHoles.js'
import { makeAshwingRig, makeSharkRig, makeWolfRig } from './creatures.js'
import { frame as localFrame } from '../spell-vfx/handcastFrame'
import { cinematicSpells, isCinematicSpell } from '../cinematic-spells'

const names = [
  ['gyro', new URL('./models/magical_gyroscope.glb', import.meta.url).href, model => buildGyroscopeRig(model, { height: settings.gyro.size })],
  ['amethyst', new URL('./models/amethyst_stones.glb', import.meta.url).href, buildAmethystRig],
  ['tome', new URL('./models/arcane_tome.glb', import.meta.url).href, buildTomeRig],
  ['reliquary', new URL('./models/wildroot_reliquary.glb', import.meta.url).href, buildReliquaryRig],
  ['dragon', import.meta.env.BASE_URL + 'models/ashwing.glb', makeAshwingRig],
]

function patchFloor(material) {
  patchOnBeforeCompile(material, shader => {
    shader.uniforms.uFloodgateHoles = floorHoles.uniform
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloorPoint;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 floodgatePoint = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          floodgatePoint = instanceMatrix * floodgatePoint;
        #endif
        vFloorPoint = (modelMatrix * floodgatePoint).xyz;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFloorPoint;
        uniform vec4 uFloodgateHoles[${MAX_FLOOR_HOLES}];`)
      .replace('void main() {', `void main() {
        if (vFloorPoint.y < 0.035) {
          for (int i = 0; i < ${MAX_FLOOR_HOLES}; i++) {
            vec4 hole = uFloodgateHoles[i];
            vec2 d = vFloorPoint.xz - hole.xy;
            if (hole.z > 0.0 && dot(d, d) < hole.z * hole.z) discard;
          }
        }`)
  }, 'floodgate-water-rifts')
}

const boneName = name => name.replace(/_\d+$/, '')
function normalizeDummy(model) {
  // The local warrior export duplicates identical skeletons across the skin meshes.
  // Rebinding to one skeleton keeps its armor and body together in the authored solver.
  let shared
  model.scene.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return
    if (!shared) {
      shared = mesh.skeleton
      return
    }
    const bones = mesh.skeleton.bones
    if (bones.length === shared.bones.length && bones.every((bone, index) => boneName(bone.name) === boneName(shared.bones[index].name))) {
      mesh.bind(shared, mesh.bindMatrix)
    }
  })
  const box = new Box3().setFromObject(model.scene)
  const dims = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  const scale = 1.85 / Math.max(0.03, dims.y)
  return { source: model.scene, clip: model.animations.find(clip => clip.name === 'Idle'), scale,
    offset: { x: -center.x * scale, y: -box.min.y * scale, z: -center.z * scale }, forwardYaw: 0 }
}

export async function createCinematicRuntime(options, onProgress, spells) {
  const loader = new GLTFLoader()
  const dummy = await loader.loadAsync(import.meta.env.BASE_URL + 'models/mixamo-warrior.glb')
  const runtime = new Runtime(options, {}, normalizeDummy(dummy))
  try {
    await runtime.prepare(options.scene, onProgress, spells)
  } catch (error) {
    runtime.dispose()
    throw error
  }
  options.scene.add(runtime.stage)
  return runtime
}

class Runtime {
  constructor({ scene, camera, renderer, yard, handsPoint, shared }, models, dummyRig) {
    this.camera = camera
    this.renderer = renderer
    this.shared = shared
    if (shared) {
      // Match the shared bank interface while retaining the Cinematic cast driver.
      this.suite = { frame }
      this.rig = { shakeOffset: new Vector3(), shakeRoll: 0 }
      this.postSettings = { ...settings.post, contrast: 1, saturation: 1, vignette: 0, grain: 0,
        bloomStrength: 0, bloomRadius: 0.6, bloomThreshold: 0.88 }
      this.prepared = new Set()
    }
    camera.layers.enable(LAYER.VFX)
    if (!shared) camera.layers.enable(LAYER.SHAPED)
    this.stage = new Group()
    this.stage.name = 'Cinematic spell effects'
    this.elapsed = 0
    this.records = new Map()
    this.castsByInstance = new WeakMap()
    this.targets = new Map()
    this.previousEnemies = null
    this.point = new Vector3()
    this.origin = new Vector3()
    this.heading = new Vector3()
    this.particles = new ParticleEngine(this.stage)
    this.decals = new DecalSystem(this.stage)
    this.bursts = new BurstSystem(this.stage)
    this.flash = new ScreenFlash()
    this.lights = new LightPool(this.stage)
    this.shake = {
      add: (strength) => { this.shakeAmount = Math.min(0.18, (this.shakeAmount ?? 0) + strength * 0.024) },
      rumble: (strength) => { this.shakeAmount = Math.max(this.shakeAmount ?? 0, Math.min(0.035, strength * 0.12)) },
    }
    const environment = { registerShadowCasterWithPatch: patchOnBeforeCompile }
    this.dummyOptions = { ...dummyRig, environment }
    const context = {
      scene: this.stage, camera, environment, models, particles: this.particles, decals: this.decals,
      bursts: this.bursts, flash: this.flash, lights: this.lights, shake: this.shake,
      dummies: {
        findTargets: (x, z, radius, out) => this.find(x, z, radius, out, true),
        findBodies: (x, z, radius, out) => this.find(x, z, radius, out, false),
      },
      character: { handsPoint },
    }
    this.manager = new AbilityManager(context)
    if (!shared) this.post = new PostProcessing({ gl: renderer }, scene, camera)
    if (!shared) this.setSize(renderer.domElement.clientWidth || 1, renderer.domElement.clientHeight || 1, renderer.getPixelRatio())
    frame.uEnvMap.value = localFrame.uEnvMap.value
    frame.uLightDir.value.copy(localFrame.uLightDir.value)
    settings.post.contrast = 1
    settings.post.saturation = 1
    settings.post.vignette = 0
    settings.post.grain = 0
    settings.dummies.height = 1.85

    if (shared) return
    const materials = new Set()
    yard.traverse(node => {
      if (!node.isMesh) return
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material)
    })
    for (const material of materials) patchFloor(material)
    patchFloor(this.post.depthMaterial)
  }

  setSize(width, height, ratio) {
    this.post.setSize(width, height, ratio)
  }

  async prepare(scene, onProgress, spells = Object.keys(cinematicSpells)) {
    const models = this.manager.ctx.models
    const elements = new Set(spells.map(id => cinematicSpells[id].element))
    if (elements.has('shark')) models.shark ??= makeSharkRig()
    if (elements.has('wolf')) models.wolf ??= makeWolfRig()
    const pending = names.filter(([id]) => elements.has(id) && !models[id])
    const loader = new GLTFLoader()
    let loaded = 0
    onProgress(loaded, pending.length + 1, 'models')
    const entries = await Promise.all(pending.map(async ([id, url, build]) => {
      const model = await loader.loadAsync(url)
      onProgress(++loaded, pending.length + 1, 'models')
      return [id, build(model)]
    }))
    Object.assign(models, Object.fromEntries(entries))
    onProgress(pending.length + 1, pending.length + 1, 'models')
    if (this.records.size) {
      onProgress(spells.length, spells.length, 'spells')
      return
    }
    const parent = this.stage.parent
    try {
      await this.prepareFirstCasts(scene, onProgress, spells)
    } finally {
      parent?.add(this.stage)
    }
  }

  async prepareFirstCasts(scene, onProgress, spells) {
    const origin = { x: 0, z: 2 }
    const target = { x: 0, z: -2 }
    const tick = 1 / 60
    const liveHoles = floorHoles.uniform.value
    const previewHoles = liveHoles.map(hole => hole.clone())
    let prepared = 0
    let lastYield = performance.now()
    try {
      onProgress(0, spells.length, 'spells')
      // Give the loader a paint before the first heavy draw.
      await new Promise(resolve => setTimeout(resolve, 0))
      for (const id of spells) {
        const enemies = [
          { id: 'preview-centre', position: target, facing: 0, hp: 1 },
          { id: 'preview-left', position: { x: -1.6, z: -2 }, facing: 0, hp: 1 },
          { id: 'preview-right', position: { x: 1.6, z: -2 }, facing: 0, hp: 1 },
        ]
        const cast = { id, origin, direction: { x: 0, z: -1 }, end: target, length: 4, targetId: enemies[0].id }
        const preview = {
          enemies,
          abilityBook: { casts: [cast], finish() { this.casts = [] } },
          hitCinematicTarget(enemy) { enemy.hp = 0 },
        }
        const drawn = new Set()
        let firstFrame = true
        while (preview.abilityBook.casts.length) {
          let drawComplete
          floorHoles.uniform.value = previewHoles
          try {
            this.update(preview, tick)
            let draw = firstFrame
            this.stage.traverseVisible(object => {
              if (!object.isMesh || drawn.has(object)) return
              drawn.add(object)
              draw = true
            })
            if (draw) {
              scene.add(this.stage)
              try {
                if (this.shared) drawComplete = this.shared.preview(this)
                else this.render(false)
              } finally {
                this.stage.removeFromParent()
              }
            }
            firstFrame = false
          } finally {
            floorHoles.uniform.value = liveHoles
          }
          if (drawComplete) await drawComplete
          if (performance.now() - lastYield >= 12) {
            await new Promise(resolve => setTimeout(resolve, 0))
            lastYield = performance.now()
          }
        }
        onProgress(++prepared, spells.length, 'spells')
      }
    } finally {
      floorHoles.uniform.value = previewHoles
      try {
        this.reset()
      } finally {
        floorHoles.uniform.value = liveHoles
      }
      this.previousEnemies = null
      this.elapsed = frame.uTime.value = frame.uDelta.value = 0
    }
  }

  find(x, z, radius, out, living) {
    out.length = 0
    const reach = radius + settings.dummies.bodyRadius
    for (const { enemy, body } of this.targets.values()) {
      if (living && (!enemy.hp || !body.alive) || body.state === 'gone') continue
      if (this.targetId !== undefined && enemy.id !== this.targetId) continue
      const point = body.alive ? body.position : body.bodyPoint(this.point) ?? body.position
      const distance = (point.x - x) ** 2 + (point.z - z) ** 2
      if (this.targetId === undefined && distance > reach ** 2) continue
      body.searchDistance = distance
      out.push(body)
    }
    return out.sort((a, b) => a.searchDistance - b.searchDistance)
  }

  /** Use one of the same ragdolls for all casts at a given living enemy. */
  syncTargets(game) {
    if (this.previousEnemies !== game.enemies) {
      if (this.previousEnemies) this.reset()
      this.previousEnemies = game.enemies
      for (const enemy of game.enemies) {
        const body = new Dummy(this.dummyOptions)
        body.place(enemy.position.x, enemy.position.z, enemy.facing)
        body.root.visible = false
        const knockDown = body.kill.bind(body)
        body.kill = (...args) => {
          if (!enemy.hp || !knockDown(...args)) return false
          body.root.visible = true
          game.hitCinematicTarget(enemy)
          return true
        }
        this.stage.add(body.root)
        this.targets.set(enemy.id, { enemy, body })
      }
    }
    for (const { enemy, body } of this.targets.values()) {
      if (body.alive) {
        body.facing = enemy.facing
        body.root.rotation.y = enemy.facing - body.forwardYaw
        body.root.position.set(enemy.position.x, 0, enemy.position.z)
      }
    }
  }

  hidesEnemy(id) {
    const target = this.targets.get(id)
    return Boolean(target && !target.body.alive)
  }

  get hasEffects() {
    return this.manager.active.length > 0 || this.particles.live || this.bursts.active.length > 0
      || this.decals.active.length > 0 || this.flash.strength >= 0.001
      || [...this.targets.values()].some(({ body }) => !body.alive && body.root.visible && body.state !== 'gone')
  }

  draw(draw) { this.shared.shaderPasses.draw(this.stage, draw, LAYER.SHAPED) }

  update(game, dt, sharedSpells) {
    if (this.shared) this.shared.sync()
    this.elapsed += dt
    frame.uTime.value = this.elapsed
    frame.uDelta.value = dt
    frame.uShaderIntensity.value = settings.global.shaderIntensity
    frame.uGlobalGlow.value = settings.global.glow
    this.syncTargets(game)

    const casts = game.abilityBook.casts.filter(cast => isCinematicSpell(cast.id)
      && !sharedSpells?.has(cast.id) && (!this.shared || this.shared.preparing || this.prepared.has(cast.id)))
    for (const [cast, ability] of this.records) {
      if (casts.includes(cast)) continue
      this.retire(cast, ability)
    }

    for (const cast of casts) {
      if (this.records.has(cast)) continue
      const spell = cinematicSpells[cast.id]
      this.origin.set(cast.origin.x, 0, cast.origin.z)
      this.heading.set(cast.direction.x, 0, cast.direction.z)
      this.targetId = spell.aim === 'target' ? cast.targetId ?? '' : undefined
      const ability = this.manager.cast(this.origin, this.heading, cast.length, spell.element)
      this.targetId = undefined
      this.records.set(cast, ability)
      this.castsByInstance.set(ability, cast)
    }
    this.manager.update(dt, ability => {
      const cast = this.castsByInstance.get(ability)
      this.targetId = cast && cinematicSpells[cast.id].aim === 'target' ? cast.targetId ?? '' : undefined
    })
    this.targetId = undefined
    for (const { body } of this.targets.values()) {
      if (!body.alive) body.update(dt)
    }
    this.manager.lateUpdate(dt)
    for (const [cast, ability] of this.records) {
      if (!this.manager.active.includes(ability)) {
        game.abilityBook.finish(cast)
        this.records.delete(cast)
      }
    }
    this.particles.flush(this.elapsed)
    this.decals.update(dt)
    this.bursts.update(dt)
    this.lights.update(dt)
    this.flash.update(dt)
    this.shakeAmount = (this.shakeAmount ?? 0) * Math.exp(-11 * dt)
  }

  retire(cast, ability) {
    const index = this.manager.active.indexOf(ability)
    if (index >= 0) {
      this.manager.active.splice(index, 1)
      ability.destroy()
      this.manager.pools.get(ability.element).release(ability)
    }
    this.records.delete(cast)
  }

  reset() {
    this.manager.clear()
    this.records.clear()
    for (const { body } of this.targets.values()) body.dispose()
    this.targets.clear()
    this.decals.clear()
    this.bursts.clear()
    this.particles.reset()
    this.lights.reset()
    this.flash.reset()
    this.shakeAmount = 0
  }

  dispose() {
    this.reset()
    this.stage.removeFromParent()
    this.manager.dispose()
    this.particles.dispose()
    this.decals.dispose()
    this.bursts.dispose()
    this.lights.dispose()
    this.post?.dispose()
  }

  render(toScreen = true) {
    if (!this.manager.active.length && !this.particles.live && !this.bursts.active.length
      && !this.decals.active.length && this.flash.strength < 0.001) return false
    const { camera } = this
    const shadows = this.renderer.shadowMap
    const autoUpdate = shadows.autoUpdate
    const shake = this.shakeAmount ?? 0
    const x = Math.sin(this.elapsed * 93) * shake
    const y = Math.cos(this.elapsed * 67) * shake * 0.48
    camera.position.x += x
    camera.position.y += y
    shadows.autoUpdate = false
    shadows.needsUpdate = true
    try {
      this.post.sync(this.elapsed, this.flash)
      this.post.render(true, toScreen)
    } finally {
      camera.position.x -= x
      camera.position.y -= y
      camera.updateMatrixWorld(true)
      shadows.autoUpdate = autoUpdate
    }
    return true
  }
}
