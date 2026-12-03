import type { OrthographicCamera, Scene, WebGLRenderer } from 'three'
import type { Game } from '../game'

export interface PathCastingRuntime {
  update(game: Game, dt: number): void
  render(): boolean
  reset(): void
  setSize(width: number, height: number, ratio: number): void
}

export function createPathCastingRuntime(options: {
  scene: Scene
  camera: OrthographicCamera
  renderer: WebGLRenderer
}, onProgress: (prepared: number, total: number) => void): Promise<PathCastingRuntime>
