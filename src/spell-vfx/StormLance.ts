/**
 * Storm Lance bolt — Cryomancer/Pyromancer extra skill visuals + flight driver.
 *
 * MIT License — Copyright (c) 2026 mohamedachrefelouafi
 * Exact port of the LinearAbiltyCastingThreeJS Thunder ability
 * (`ThunderAbility.js` + `LightningMaterial.js`): the same two-pass filament
 * bundle (hot core over wide halo), strike-front travel, guttering hold,
 * cubic blow-out, quantised light stutter, hand offsets and sag. The vendored
 * material and frozen settings live in `./`.
 *
 * Adaptations for this codebase (no equivalent upstream):
 * - Fixed parameters (no live editor); travel length follows our combat
 *   ranges (`STORM_LANCE_LENGTH`, point-to-point for chain forks).
 * - Sparks/motes/smoke/debris (his GPU particle engine panels) are
 *   approximated by two small pooled CPU sprite systems: same placement
 *   language (shed along the drawn bolt, bursts at both ends), same palette,
 *   emission thinned ~8x.
 * - Ground arc-burn decals are skipped (our damage circles already scorch
 *   the line); muzzle/impact shells go through the pools.
 * - Damage stays Game-side; this owns the bolt, sparks and light.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import * as THREE from 'three';
import { createBoltRibbonGeometry } from './RibbonGeometry';
import { BoltPass, createLightningMaterial } from './LightningMaterial';
import { THUNDER, GLOBAL } from './legacySettings';
import { getColor, lerp, saturate } from './handcastMath';

export interface StormPalette {
  core: number;
  inner: number;
  outer: number;
  halo: number;
}

const STORM_BLUE: StormPalette = { core: 0xffffff, inner: 0xc7ebff, outer: 0x389eff, halo: 0x0a3dc7 };

export interface StormBoltState {
  origin: THREE.Vector3;
  target: THREE.Vector3;
  side: THREE.Vector3;
  progress: number;
  fade: number;
  seed: number;
  strands: number;
  age: number;
}

interface StormBoltPass {
  material: THREE.Material;
  sync(state: StormBoltState, palette: StormPalette): void;
}

function legacyBoltPass(pass: number): StormBoltPass {
  const material = createLightningMaterial(pass);
  return {
    material,
    sync(state, palette) {
      material.userData.sync(state);
      (material.uniforms.uColorCore.value as THREE.Color).setHex(palette.core);
      (material.uniforms.uColorInner.value as THREE.Color).setHex(palette.inner);
      (material.uniforms.uColorOuter.value as THREE.Color).setHex(palette.outer);
      (material.uniforms.uColorHalo.value as THREE.Color).setHex(palette.halo);
    },
  };
}

const NODES = 72;
const MAX_STRANDS = 24;
/** Particle garnish thinning vs the sandbox. */
const THIN = 8;
const ADD_POOL = 48;
const ALPHA_POOL = 48;

interface Slot {
  meshes: THREE.Mesh[];
  passes: StormBoltPass[];
  active: boolean;
  age: number;
  front: number;
  len: number;
  travel: number;
  lifetime: number;
  boost: number;
  seed: number;
  impacted: boolean;
  palette: StormPalette;
  from: THREE.Vector3;
  to: THREE.Vector3;
  side: THREE.Vector3;
  sparkAcc: number;
  moteAcc: number;
  smokeAcc: number;
  debrisAcc: number;
  light: THREE.PointLight;
}

interface Puff {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  grow: number;
  gravity: number;
  drag: number;
  opacity: number;
  active: boolean;
}

const _pos = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();

function softTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2d canvas not supported');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Storm Lance bolt: strike front, guttering hold, cubic blow-out. */
export class StormLance {
  private readonly slot: Slot;
  private addPuffs: Puff[] = [];
  private addCursor = 0;
  private alphaPuffs: Puff[] = [];
  private alphaCursor = 0;

  constructor(scene: THREE.Group, createPass: (pass: number) => StormBoltPass = legacyBoltPass) {
    const geometry = createBoltRibbonGeometry(NODES, MAX_STRANDS);
    geometry.instanceCount = Math.max(1, Math.min(MAX_STRANDS, Math.round(THUNDER.strands)));
    const meshes: THREE.Mesh[] = [];
    const passes: StormBoltPass[] = [];
    for (const pass of [BoltPass.GLOW, BoltPass.CORE]) {
      const boltPass = createPass(pass);
      const mesh = new THREE.Mesh(geometry, boltPass.material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = pass === BoltPass.GLOW ? 11 : 13;
      scene.add(mesh);
      meshes.push(mesh);
      passes.push(boltPass);
    }
    const light = new THREE.PointLight(getColor(THUNDER.lightColor).clone(), 0, THUNDER.lightRadius, 2);
    scene.add(light);
    this.slot = {
      meshes, passes, active: false, age: 0, front: 0, len: 1, travel: 0, lifetime: 0, boost: 0,
      seed: 0, impacted: false, palette: STORM_BLUE,
      from: new THREE.Vector3(), to: new THREE.Vector3(), side: new THREE.Vector3(1, 0, 0),
      sparkAcc: 0, moteAcc: 0, smokeAcc: 0, debrisAcc: 0, light,
    };
    const tex = softTexture();
    const mkPool = (n: number, additive: boolean): Puff[] => {
      const arr: Puff[] = [];
      for (let i = 0; i < n; i++) {
        const mat = new THREE.SpriteMaterial({
          map: tex, transparent: true, opacity: 0, depthWrite: false,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        });
        const sprite = new THREE.Sprite(mat);
        sprite.visible = false;
        sprite.renderOrder = 14;
        scene.add(sprite);
        arr.push({
          sprite, mat, vel: new THREE.Vector3(),
          life: 0, maxLife: 1, size: 0.2, grow: 1, gravity: 0, drag: 0, opacity: 0.5, active: false,
        });
      }
      return arr;
    };
    this.addPuffs = mkPool(ADD_POOL, true);
    this.alphaPuffs = mkPool(ALPHA_POOL, false);
  }

  get light() { return this.slot.light; }

  /** Match the clipped end point and the simulation's strike front. */
  cast(origin: THREE.Vector3, dir: THREE.Vector3, length: number, speed: number, lifetime: number): void {
    if (length < 0.04) return;
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const hand = Math.min(THUNDER.handForward, length * 0.3);
    const from = origin.clone().addScaledVector(dir, hand).addScaledVector(side, THUNDER.handSide);
    from.y = THUNDER.handHeight;
    const to = origin.clone().addScaledVector(dir, length);
    to.y = THUNDER.endHeight;
    const slot = this.slot;
    const flat = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const len = Math.max(0.5, flat.length());
    slot.from.copy(from);
    slot.to.copy(to);
    slot.side.set(-flat.z, 0, flat.x);
    if (slot.side.lengthSq() < 1e-6) slot.side.set(1, 0, 0);
    else slot.side.normalize();
    slot.len = len;
    slot.travel = length / speed;
    slot.lifetime = lifetime;
    slot.age = 0;
    slot.front = 0;
    slot.seed = Math.random() * 100;
    slot.impacted = false;
    slot.palette = STORM_BLUE;
    slot.sparkAcc = 0;
    slot.moteAcc = 0;
    slot.smokeAcc = 0;
    slot.debrisAcc = 0;
    this.syncSlot(slot, 1);
    // Muzzle flash at the hand.
    this.axisPoint(slot, 0, _pos);
    this.spawnAdd(_pos, _dir.copy(slot.to).sub(slot.from).setY(0).normalize(), 1, 0.2, THUNDER.sparkLifetime, 0, 1.4, 0.9, THUNDER.colorSparkA, 5);
    slot.boost = THUNDER.lightIntensity * 0.8 * GLOBAL.explosionIntensity;
    for (const mesh of slot.meshes) mesh.visible = true;
    slot.active = true;
  }

  /** A point on the bolt's axis at `s` along it, 0..1 (mirrors the shader). */
  private axisPoint(slot: Slot, s: number, out: THREE.Vector3): THREE.Vector3 {
    const t = saturate(s);
    out.lerpVectors(slot.from, slot.to, t);
    const dy = slot.to.y - slot.from.y;
    out.y = slot.from.y + dy * t + THUNDER.sag * Math.sin(t * Math.PI);
    return out;
  }

  /** Half-width of the bundle at `s` — how far sparks may be thrown. */
  private bundleRadius(s: number): number {
    return lerp(THUNDER.spreadNear, THUNDER.spread, Math.pow(saturate(s), Math.max(0.01, THUNDER.spreadCurve)));
  }

  /** Lightning gutters: a hard, quantised stutter on the flicker clock. */
  private shimmer(age: number): number {
    const step = Math.floor(age * Math.max(1, THUNDER.lightFlickerSpeed));
    const noise = Math.abs(Math.sin(step * 127.1) * 43758.5453) % 1;
    return 1 - saturate(THUNDER.lightFlicker) * noise;
  }

  update(dt: number): void {
    const slot = this.slot;
    if (slot.active) {
      slot.age += dt;
      const travelT = slot.travel;
      const fadeT = Math.min(0.21, slot.lifetime - travelT);
      const fadeStart = slot.lifetime - fadeT;
      slot.front = slot.len * saturate(slot.age / travelT);
      const progress = saturate(slot.front / slot.len);
      const fade = 1 - Math.pow(saturate((slot.age - fadeStart) / fadeT), 2);
      this.syncSlot(slot, Math.max(0, fade));
      // The light rides the tip.
      this.axisPoint(slot, progress, slot.light.position);
      slot.light.color.copy(getColor(THUNDER.lightColor));
      slot.light.intensity = (THUNDER.lightIntensity * this.shimmer(slot.age) + slot.boost) * fade * 0.56;
      slot.boost = Math.max(0, slot.boost - slot.boost * 4.5 * dt - 0.5 * dt);
      if (!slot.impacted && progress >= 1) {
        slot.impacted = true;
        this.impactFx(slot);
      }
      // Thinning as it dies, but sparks until it lets go.
      const scale = fade * (slot.age > fadeStart ? 0.35 : 1);
      this.boltFx(slot, dt, progress, scale);
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        slot.light.intensity = 0;
        for (const mesh of slot.meshes) mesh.visible = false;
      }
    }
    this.updatePool(this.addPuffs, dt);
    this.updatePool(this.alphaPuffs, dt);
  }

  private syncSlot(slot: Slot, fade: number): void {
    const strands = Math.max(1, Math.min(MAX_STRANDS, Math.round(THUNDER.strands)));
    const state = {
      origin: slot.from,
      target: slot.to,
      side: slot.side,
      progress: saturate(slot.front / slot.len),
      fade,
      seed: slot.seed,
      strands,
      age: slot.age,
    };
    for (const pass of slot.passes) pass.sync(state, slot.palette);
  }

  /** Sparks, motes, smoke and debris shed along the drawn bolt. */
  private boltFx(slot: Slot, dt: number, progress: number, scale: number): void {
    if (scale <= 0) return;
    const c = THUNDER;
    const reach = Math.max(0.02, progress);
    slot.sparkAcc += ((c.sparkRate * scale) / THIN) * dt;
    while (slot.sparkAcc >= 1) {
      slot.sparkAcc -= 1;
      const s = (0.05 + Math.random() * 0.95) * reach;
      this.axisPoint(slot, s, _pos);
      _dir.copy(slot.to).sub(slot.from).setY(0).normalize().multiplyScalar(0.45).setY(0.55).normalize();
      this.spawnAdd(_pos, _vel.copy(_dir).multiplyScalar(c.sparkSpeed), 1, 0.16, c.sparkLifetime, -c.sparkGravity, 1.4, 0.9, c.colorSparkA, 2);
    }
    slot.moteAcc += ((c.moteRate * scale) / THIN) * dt;
    while (slot.moteAcc >= 1) {
      slot.moteAcc -= 1;
      const s = Math.random() * reach;
      this.axisPoint(slot, s, _pos);
      this.spawnAdd(_pos, _dir.set(0, 1, 0), 1, 0.08, c.moteLifetime, -c.moteRise, 1.6, 0.9, c.colorMoteA, 1);
    }
    slot.smokeAcc += ((c.smokeRate * scale) / THIN) * dt;
    while (slot.smokeAcc >= 1) {
      slot.smokeAcc -= 1;
      const s = Math.random() * reach;
      _pos.lerpVectors(slot.from, slot.to, s).setY(0.15);
      this.spawnAlpha(_pos, _dir.set(0, 1, 0), 1, 0.8, c.smokeLifetime, -c.smokeRise, 1.8, c.smokeOpacity, c.colorSmokeA, 1);
    }
    slot.debrisAcc += ((c.debrisRate * scale) / THIN) * dt;
    while (slot.debrisAcc >= 1) {
      slot.debrisAcc -= 1;
      const s = Math.random() * reach;
      _pos.lerpVectors(slot.from, slot.to, s).setY(0.06);
      _dir.copy(slot.to).sub(slot.from).setY(0).normalize().multiplyScalar(0.3).setY(1).normalize();
      this.spawnAlpha(_pos, _vel.copy(_dir).multiplyScalar(c.debrisSpeed), 1, 0.1, c.debrisLifetime, -c.debrisGravity, 0.25, 0.9, THUNDER.colorDebrisA, 1);
    }
  }

  /** Shell of ionised air + blown-out sparks where it grounded. */
  private impactFx(slot: Slot): void {
    const c = THUNDER;
    this.axisPoint(slot, 1, _pos);
    this.spawnAdd(_pos, _dir.copy(slot.to).sub(slot.from).setY(0).normalize().multiplyScalar(0.5).setY(0.7).normalize(), 1, 0.22, c.sparkLifetime * 1.5, -c.sparkGravity, 1.4, 0.9, c.colorSparkA, Math.round(c.burstSparks / THIN));
    this.spawnAlpha(_pos, _dir.set(0, 1, 0), 1, 0.14, c.debrisLifetime * 1.3, -c.debrisGravity, 0.25, 0.9, c.colorDebrisA, Math.round(c.burstDebris / THIN));
    this.spawnAlpha(_pos, _dir.set(0, 1, 0), 1, 1.5, c.smokeLifetime * 1.3, -c.smokeRise, 1.8, 0.5, c.colorSmokeA, 6);
    slot.boost = c.lightIntensity * 1.5 * GLOBAL.explosionIntensity;
  }

  private spawnAdd(
    at: THREE.Vector3, vel: THREE.Vector3, speed: number, size: number, life: number,
    gravity: number, drag: number, opacity: number, hex: string, n: number,
  ): void {
    for (let i = 0; i < n; i++) {
      const p = this.addPuffs[this.addCursor];
      this.addCursor = (this.addCursor + 1) % this.addPuffs.length;
      const r = this.bundleRadius(0.5);
      p.sprite.position.set(
        at.x + (Math.random() - 0.5) * r,
        at.y + (Math.random() - 0.5) * 0.3,
        at.z + (Math.random() - 0.5) * r,
      );
      p.vel.copy(vel).multiplyScalar(speed * (0.5 + Math.random() * 0.8));
      p.maxLife = p.life = life * (0.7 + Math.random() * 0.6);
      p.size = size * (0.7 + Math.random() * 0.6);
      p.grow = 1.1;
      p.gravity = gravity;
      p.drag = drag;
      p.opacity = opacity;
      p.mat.color.copy(getColor(hex));
      p.active = true;
      p.sprite.visible = true;
    }
  }

  private spawnAlpha(
    at: THREE.Vector3, vel: THREE.Vector3, speed: number, size: number, life: number,
    gravity: number, drag: number, opacity: number, hex: string, n: number,
  ): void {
    for (let i = 0; i < n; i++) {
      const p = this.alphaPuffs[this.alphaCursor];
      this.alphaCursor = (this.alphaCursor + 1) % this.alphaPuffs.length;
      p.sprite.position.set(
        at.x + (Math.random() - 0.5) * 0.5,
        at.y + (Math.random() - 0.5) * 0.4,
        at.z + (Math.random() - 0.5) * 0.5,
      );
      p.vel.copy(vel).multiplyScalar(speed * (0.5 + Math.random() * 0.8));
      p.maxLife = p.life = life * (0.7 + Math.random() * 0.6);
      p.size = size * (0.7 + Math.random() * 0.6);
      p.grow = 1.5;
      p.gravity = gravity;
      p.drag = drag;
      p.opacity = opacity;
      p.mat.color.copy(getColor(hex));
      p.active = true;
      p.sprite.visible = true;
    }
  }

  private updatePool(pool: Puff[], dt: number): void {
    for (const p of pool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      p.vel.y -= p.gravity * dt;
      if (p.drag > 0) p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.sprite.position.addScaledVector(p.vel, dt);
      if (p.sprite.position.y < 0.05) {
        p.sprite.position.y = 0.05;
        p.vel.y *= -0.3;
      }
      const t = p.life / p.maxLife;
      p.mat.opacity = Math.min(1, p.opacity * Math.min(1, (1 - t) * 8) * t);
      p.sprite.scale.setScalar(Math.max(0.01, p.size * (1 + (1 - t) * p.grow)));
    }
  }

  clear(): void {
    for (const puff of [...this.addPuffs, ...this.alphaPuffs]) {
      puff.active = false;
      puff.sprite.visible = false;
    }
    this.slot.active = false;
    this.slot.light.intensity = 0;
    for (const mesh of this.slot.meshes) mesh.visible = false;
  }
}
