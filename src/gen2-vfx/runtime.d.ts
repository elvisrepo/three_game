import type { Object3D, OrthographicCamera } from 'three'
import type { Gen2Bank } from '../gen2-spells'
import type { Game } from '../game'
import type { AbilityCast, AbilityId } from '../abilities'

export type PreviewValue = number | string | boolean
export type PreviewSettings = Record<string, Record<string, PreviewValue>>
export type PreviewChange = [section: string, key: string, value: PreviewValue]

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

export function createGen2Runtime(bank: Gen2Bank, width: number, height: number, camera: OrthographicCamera,
  onSpellsPrepared: (prepared: number, total: number) => void, spells: readonly AbilityId[], normalTerrain: boolean, preview?: boolean): Promise<Gen2Runtime>
