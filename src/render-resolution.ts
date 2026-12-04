const maxWorldPixels = 2560 * 1440

export function worldPixelRatio(width: number, height: number, maxRatio: number) {
  return Math.min(window.devicePixelRatio, maxRatio, Math.sqrt(maxWorldPixels / (width * height)))
}
