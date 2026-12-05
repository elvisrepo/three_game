import { PrismAbility } from './shots/PrismAbility.js';
import { MercuryAbility } from './shots/MercuryAbility.js';
import { SolarAbility } from './shots/SolarAbility.js';
import { ChronoAbility } from './shots/ChronoAbility.js';
import { AuroraAbility } from './shots/AuroraAbility.js';
import { DjinnAbility } from './shots/DjinnAbility.js';
import { CryoAbility } from './shots/CryoAbility.js';
import { SporeAbility } from './shots/SporeAbility.js';
import { OrbitalAbility } from './shots/OrbitalAbility.js';
import { BansheeAbility } from './shots/BansheeAbility.js';
import { ELEMENTS } from '../config/settings.js';
import { ObjectPool } from '../utils/ObjectPool.js';

/** Registry: one shot class per id in `ELEMENTS`. */
const ABILITY_TYPES = {
  prism: PrismAbility,
  mercury: MercuryAbility,
  solar: SolarAbility,
  chrono: ChronoAbility,
  aurora: AuroraAbility,
  djinn: DjinnAbility,
  cryo: CryoAbility,
  spore: SporeAbility,
  orbital: OrbitalAbility,
  banshee: BansheeAbility
};

const MAX_CONCURRENT = 4;

/**
 * Spawns, updates and recycles shot abilities.
 *
 * Instances are pooled per type so repeated casts reuse existing meshes and
 * materials rather than allocating mid-session. `MAX_CONCURRENT` is shared
 * across types, retiring the oldest cast when exceeded.
 */
export class AbilityManager {
  /**
   * @param {object} context shared systems handed to every ability:
   *   { scene, camera, environment, particles, lights, decals, fissures, bursts, shake, flash, runes, dummies }
   */
  constructor(context) {
    this.ctx = context;
    this.active = [];
    this.selected = ELEMENTS[0];

    this.pools = new Map();
    for (const [element, Type] of Object.entries(ABILITY_TYPES)) {
      this.pools.set(
        element,
        new ObjectPool(() => {
          const ability = new Type({ ...this.ctx });
          this.ctx.scene.add(ability.group);
          ability.group.visible = false;
          return ability;
        })
      );
    }
  }

  select(element) {
    if (!ABILITY_TYPES[element]) return;
    this.selected = element;
  }

  /** Registered ability ids, in the order the HUD lists them. */
  get elements() {
    return ELEMENTS.filter((element) => ABILITY_TYPES[element]);
  }

  /**
   * Build pooled instances so the first cast can reuse their meshes and materials.
   *
   * @returns {import('./Ability.js').Ability[]}
   */
  prewarm(element, count = MAX_CONCURRENT) {
    const pool = this.pools.get(element);
    if (!pool) return [];
    const warmed = [];
    for (let i = 0; i < count; i++) warmed.push(pool.acquire());
    for (const ability of warmed) pool.release(ability);
    return warmed;
  }

  /**
   * Cast the selected ability.
   *
   * @param {THREE.Vector3} origin     on the floor
   * @param {THREE.Vector3} direction  unit, flat
   * @param {number} distance          metres (0 in showcase mode)
   * @param {string} [element]
   * @returns {import('./Ability.js').Ability|null}
   */
  cast(origin, direction, distance, element = this.selected, dummies) {
    if (!ABILITY_TYPES[element]) return null;

    if (!dummies && this.active.length >= MAX_CONCURRENT) this.retire(this.active[0]);

    if (!dummies) {
      this.ctx.dummies?.resetAll();
      this.ctx.runes?.reset();
    }

    const ability = this.pools.get(element).acquire();
    ability.ctx.dummies = dummies ?? this.ctx.dummies;
    ability.ctx.runes = dummies ? undefined : this.ctx.runes;
    ability.spawn(origin, direction, distance);
    this.active.push(ability);
    ability.ctx.dummies?.update?.(ability.t ?? 0);
    return ability;
  }

  update(dt) {
    let retiredAny = false;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const ability = this.active[i];
      ability.update(dt);
      if (ability.ctx.dummies !== this.ctx.dummies) ability.ctx.dummies?.update?.(ability.t ?? ability.age ?? 0);
      if (ability.isFinished) {
        this.retire(ability);
        retiredAny = true;
      }
    }

    const focus = this.focus;
    if (focus && focus.ctx.dummies === this.ctx.dummies) {
      this.ctx.dummies?.update?.(focus.t ?? focus.age ?? 0);
    } else if (retiredAny) {
      this.ctx.dummies?.resetAll?.();
    }
  }

  retire(ability) {
    const index = this.active.indexOf(ability);
    if (index < 0) return;
    this.active.splice(index, 1);
    ability.destroy();
    this.pools.get(ability.element).release(ability);
  }

  /**
   * Run offscreen render-target pre-passes for active abilities before the
   * reflection and main render passes begin (prevents mid-pass RT switches in WebGPU).
   */
  preRender(gl, mainCamera, reflCamera) {
    for (let i = 0; i < this.active.length; i++) {
      const ability = this.active[i];
      if (ability.isActive) ability.preRender?.(gl, mainCamera, reflCamera);
    }
  }

  /** Cancel everything currently in flight. */
  clear() {
    for (const ability of [...this.active]) this.retire(ability);
    this.ctx.dummies?.resetAll?.();
  }

  /** The most recent still-running cast — used to frame the camera in MOBA mode. */
  get focus() {
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (this.active[i].isActive) return this.active[i];
    }
    return null;
  }

  dispose() {
    this.clear();
    for (const pool of this.pools.values()) pool.dispose((ability) => ability.dispose());
    this.pools.clear();
  }
}
