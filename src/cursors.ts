import arrow from './assets/cursors/arrow.png'
import contrast from './assets/cursors/contrast.png'
import crosshair from './assets/cursors/crosshair.png'
import gauntlet from './assets/cursors/gauntlet.png'
import rune from './assets/cursors/rune.png'

export const cursorStyles = {
  crosshair: { label: 'Crosshair', image: crosshair, x: 16, y: 16, fallback: 'crosshair' },
  arrow: { label: 'Classic Arrow', image: arrow, x: 5, y: 4, fallback: 'default' },
  gauntlet: { label: 'Gold Gauntlet', image: gauntlet, x: 7, y: 4, fallback: 'default' },
  rune: { label: 'Runic Diamond', image: rune, x: 16, y: 16, fallback: 'crosshair' },
  contrast: { label: 'High Contrast', image: contrast, x: 7, y: 5, fallback: 'default' },
} as const

export type CursorStyle = keyof typeof cursorStyles

export function readCursorStyle(value: unknown): CursorStyle {
  return typeof value === 'string' && Object.hasOwn(cursorStyles, value) ? value as CursorStyle : 'crosshair'
}
