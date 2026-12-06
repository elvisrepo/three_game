import type { Group, Object3D, OrthographicCamera, Scene, WebGLRenderer } from 'three'
import type { Game } from '../game'
import type { AbilityId } from '../abilities'
import type { LinearExtSpellId } from '../linear-ext-spells'

export interface LinearExtRuntime {
  readonly stage: Group
  readonly hasEffects: boolean
  prepare(onProgress: (prepared: number, total: number) => void, spells: readonly AbilityId[]): Promise<void>
  update(game: Game, dt: number, sharedFirePortal?: boolean): void
  isBoostActive(id: LinearExtSpellId): boolean
  render(): void
  reset(): void
  setSize(width: number, height: number, ratio: number): void
}

export function createLinearExtRuntime(options: {
  scene: Scene
  camera: OrthographicCamera
  renderer: WebGLRenderer
  player: Group
  rig?: Object3D
}, onProgress: (prepared: number, total: number) => void, spells: readonly AbilityId[]): Promise<LinearExtRuntime>
