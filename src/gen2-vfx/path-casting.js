import { Group, Vector3 } from 'three/webgpu';
import { drawnSpellIds } from '../path-casting'
import { advancePathAbility, flightCurve, PathCastPlayback } from '../path-casting-vfx/playback.js'
import { settings } from '../path-casting-vfx/config/settings.js';
import { frame } from '../gen2-vol2-vfx/core/FrameUniforms.js';
import { LAYER } from '../gen2-vol2-vfx/core/Layers.js';
import { BurstSystem } from '../gen2-vol2-vfx/effects/BurstSphere.js';
import { CameraShake } from '../gen2-vol2-vfx/effects/CameraShake.js';
import { DecalSystem } from '../gen2-vol2-vfx/effects/GroundDecals.js';
import { LightPool } from '../gen2-vol2-vfx/effects/LightPool.js';
import { ScreenFlash } from '../gen2-vol2-vfx/effects/ScreenFlash.js';
import { ParticleEngine } from '../gen2-vol2-vfx/particles/ParticleEngine.js';
import { createDistortionMaterial } from './path-casting/DistortionMaterial.js';
import { createOceanWaterMaterial } from './path-casting/OceanWaterMaterial.js';
import { createRockMaterial } from './path-casting/RockMaterial.js';
import { createVolumetricFireMaterial } from './path-casting/VolumetricFireMaterial.js';

const postSettings = {
  ...settings.post, chromaticAberration: 0, vignette: 0, contrast: 1,
  saturation: 1, temperature: 0, lift: 0, gain: 1, grain: 0, distortion: 0.045,
};

const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));

export function createSharedPathCasting({ scene, camera, environment }) {
  return new SharedPathCastingRuntime({ scene, camera, environment });
}

class SharedPathCastingRuntime {
  constructor({ scene, camera, environment }) {
    this.suite = { frame };
    this.stage = new Group();
    this.stage.name = 'Path Casting spell effects (shared)';
    scene.add(this.stage);

    this.rig = { shakeOffset: new Vector3(), shakeRoll: 0 };
    this.manager = {};
    this.postSettings = postSettings;
    this.particles = new ParticleEngine(this.stage);
    this.decals = new DecalSystem(this.stage);
    this.bursts = new BurstSystem(this.stage);
    this.lights = new LightPool(this.stage);
    for (const entry of this.lights.lights) entry.light.layers.enable(LAYER.VFX);
    this.shake = new CameraShake(this.rig);
    this.flash = new ScreenFlash();

    const context = {
      scene: this.stage,
      camera,
      environment,
      frame,
      particles: this.particles,
      decals: this.decals,
      bursts: this.bursts,
      lights: this.lights,
      flash: this.flash,
      shake: this.shake,
      rockLayers: [LAYER.WORLD, LAYER.VFX],
      createVolumetricFire: createVolumetricFireMaterial,
      createOceanWater: createOceanWaterMaterial,
      createDistortion: createDistortionMaterial,
      createRockMaterial
    };

    this.playback = new PathCastPlayback(context)
    this.active = this.playback.active
    this.reset();
  }

  reset() {
    this.playback.reset()
    this.stage.visible = false
    this.particles.reset();
    this.decals.clear();
    this.bursts.clear();
    this.lights.reset();
    this.shake.reset();
    this.flash.reset();
  }

  update(game, dt) {
    if (game.enemies !== this.enemies) {
      this.reset();
      this.enemies = game.enemies;
    }
    const hadCasts = this.active.size > 0
    this.playback.sync(game.drawnSpellCasts)
    if (!this.active.size) {
      if (hadCasts) this.reset()
      return
    }
    this.stage.visible = true
    if (!dt) return

    this.playback.advance(game, dt)
    this.updateEffects(dt)
    if (!this.active.size) this.reset()
  }

  updateEffects(dt) {
    this.particles.flush();
    this.decals.update(dt);
    this.bursts.update(dt);
    this.lights.update(dt);
    this.shake.update(dt);
    this.flash.update(dt);
  }

  async prepare(onProgress, spells, draw, advanceClock) {
    const list = spells?.length ? spells : drawnSpellIds;
    if (this.active.size) {
      onProgress(list.length, list.length);
      return;
    }
    onProgress(0, list.length);
    await nextTask();
    const path = [{ x: 0, z: 3 }, { x: -1, z: 1 }, { x: 0, z: -1 }, { x: 2, z: -2 }];
    const drawn = new Set();
    let prepared = 0;
    let lastYield = performance.now();
    const tick = 1 / 60;
    try {
      for (const id of list) {
        const ability = this.playback.acquire(id)
        try {
          this.stage.visible = true
          ability.spawn(flightCurve(path))
          while (!ability.isFinished) {
            advanceClock(tick);
            let needsDraw = advancePathAbility(ability, tick);
            this.updateEffects(tick);
            this.stage.traverseVisible(node => {
              if (!node.isMesh || node.geometry.drawRange.count === 0 || drawn.has(node)) return;
              if (node.isInstancedMesh && node.count === 0) return;
              drawn.add(node);
              needsDraw = true;
            });
            if (needsDraw) draw();
            if (performance.now() - lastYield >= 12) {
              await nextTask();
              lastYield = performance.now();
            }
          }
        } finally {
          this.playback.release(id, ability)
        }
        this.reset();
        onProgress(++prepared, list.length);
        await nextTask();
      }
    } finally {
      this.reset();
    }
  }

  dispose() {
    this.reset();
    this.playback.dispose();
    this.particles.dispose();
    this.decals.dispose();
    this.bursts.dispose();
    this.lights.dispose();
    this.stage.removeFromParent();
  }
}
