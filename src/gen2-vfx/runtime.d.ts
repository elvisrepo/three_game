import type { Object3D, OrthographicCamera } from 'three'
import type { Gen2Bank } from '../gen2-spells'
import type { Game } from '../game'

export type Gen2Runtime = {
  backend: 'WebGPU' | 'WebGL 2'
  canvas: HTMLCanvasElement
  setSize(width: number, height: number): void
  update(game: Game, delta: number): void
  render(camera: OrthographicCamera, actors: Object3D[]): void
  reset(): void
  hidesEnemy(id: string): boolean
}

export function createGen2Runtime(bank: Gen2Bank, width: number, height: number, camera: OrthographicCamera,
  onSpellsPrepared: (prepared: number, total: number) => void): Promise<Gen2Runtime>
