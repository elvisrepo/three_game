import type { Group, OrthographicCamera, Scene, Vector3, WebGLRenderer } from 'three'
import type { Game } from '../game'
import type { AbilityId } from '../abilities'

export type CinematicLoadProgress = (loaded: number, total: number, stage: 'models' | 'spells') => void

export interface CinematicRuntime {
  prepare(scene: Scene, onProgress: CinematicLoadProgress, spells: readonly AbilityId[]): Promise<void>
  update(game: Game, dt: number, sharedSpells?: ReadonlySet<AbilityId>): void
  render(): boolean
  hidesEnemy(id: string): boolean
  setSize(width: number, height: number, ratio: number): void
}

export function createCinematicRuntime(options: {
  scene: Scene
  camera: OrthographicCamera
  renderer: WebGLRenderer
  yard: Group
  handsPoint(out: Vector3): Vector3
}, onProgress: CinematicLoadProgress, spells: readonly AbilityId[]): Promise<CinematicRuntime>
