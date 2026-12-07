import type { Object3D, OrthographicCamera, Scene, Vector3 } from 'three'
import type { Gen2Bank } from '../gen2-spells'
import type { LinearExtSpellId, SharedLinearExtId } from '../linear-ext-spells'
import type { CinematicLoadProgress } from '../cinematic-vfx/runtime.js'
import type { Game } from '../game'
import type { AbilityCast, AbilityId } from '../abilities'

export type PreviewValue = number | string | boolean
export type PreviewSettings = Record<string, Record<string, PreviewValue>>
export type PreviewChange = [section: string, key: string, value: PreviewValue]
export type SharedCombatId = 'frostLance' | 'stormLance' | 'cinderFall' | 'novaBeam' | 'voltaicSnare' | 'glacialCrown'
export type CombatOverlap = 'stormLance' | 'novaBeam' | 'voltaicSnare' | 'glacialCrown'

export type Gen2Runtime = {
  backend: 'WebGPU' | 'WebGL 2'
  canvas: HTMLCanvasElement
  prepare(camera: OrthographicCamera, onProgress: (prepared: number, total: number) => void, spells: readonly AbilityId[]): Promise<void>
  setNormalTerrain(normal: boolean): void
  setSize(width: number, height: number): void
  update(game: Game, delta: number, hostileCasts: readonly AbilityCast[]): void
  render(camera: OrthographicCamera, actors: Object3D[], overlay?: boolean): void
  reset(): void
  previewSettings(): PreviewSettings
  drawPreview(element: string, frame: number, revision: number, camera: OrthographicCamera, changes: readonly PreviewChange[], width: number, height: number): void
  hidesEnemy(id: string): boolean
}

export type LiveGen2Runtime = Pick<Gen2Runtime, 'backend' | 'canvas' | 'setSize' | 'hidesEnemy'> & {
  readonly hasActiveCasts: boolean
  readonly hasActiveBankCasts: boolean
  readonly hasActivePathCasts: boolean
  update(game: Game, delta: number, hostileCasts: readonly AbilityCast[], camera?: OrthographicCamera): void
  render(camera: OrthographicCamera, actors: Object3D[], overlay?: boolean): void
  preparePathCasting(camera: OrthographicCamera, onProgress: (prepared: number, total: number) => void,
    spells: readonly AbilityId[], actors?: Object3D[]): Promise<void>
  disablePathCasting(): void
  prepareLinearExt(id: SharedLinearExtId, camera: OrthographicCamera, actors: Object3D[]): Promise<void>
  prepareCinematic(camera: OrthographicCamera, onProgress: CinematicLoadProgress, spells: readonly AbilityId[],
    actors: Object3D[], handsPoint: (out: Vector3) => Vector3): Promise<void>
  isLinearExtBoostActive(id: LinearExtSpellId): boolean
  resetLinearExt(): void
  prepareCombat(id: SharedCombatId, camera: OrthographicCamera, actors: Object3D[], mainScene: Scene, drawMain: () => void): Promise<void>
  needsCombatOverlap(partner: CombatOverlap): boolean
  prepareCombatOverlap(partner: CombatOverlap, camera: OrthographicCamera, actors: Object3D[], mainScene: Scene, drawMain: () => void): void
  withCombatLights(scene: Scene, draw: () => void): void
  prepare(bank: Gen2Bank, camera: OrthographicCamera, onProgress: (prepared: number, total: number) => void,
    spells: readonly AbilityId[]): Promise<void>
}

export function createLiveGen2Runtime(width: number, height: number, forceWebGL?: boolean): Promise<LiveGen2Runtime>

export function createGen2Runtime(bank: Gen2Bank, width: number, height: number, camera: OrthographicCamera,
  onSpellsPrepared: (prepared: number, total: number) => void, spells: readonly AbilityId[], normalTerrain: boolean, preview?: boolean): Promise<Gen2Runtime>
