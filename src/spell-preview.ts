import { abilities, type AbilityId } from './abilities'

const clips: Partial<Record<AbilityId, string>> = import.meta.env.DEV ? {
  stormLance: 'storm-lance.webm',
  fireTrail: 'fire-trail.webm',
  dragonfireCircle: 'dragonfire-circle.webm',
  thousandBlades: 'thousand-blades.webm',
} : {}

export function createSpellPreview(dialog: HTMLDialogElement) {
  const video = dialog.querySelector<HTMLVideoElement>('#test-preview-video')!
  const title = dialog.querySelector<HTMLElement>('#test-preview-title')!
  const message = dialog.querySelector<HTMLElement>('#test-preview-message')!
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let timer: number | undefined
  let active: AbilityId | undefined

  function cancelHover() {
    window.clearTimeout(timer)
  }

  function showHint() {
    if (active) return
    message.textContent = reducedMotion.matches
      ? 'Select a Preview button to play its clip.'
      : 'Hover over a spell with a Preview button, or select the button.'
  }
  reducedMotion.addEventListener('change', showHint)
  showHint()

  function play(id: AbilityId, source: string) {
    cancelHover()
    if (active !== id || video.error) {
      active = id
      title.textContent = abilities[id].name
      video.setAttribute('aria-label', abilities[id].name + ' cast preview')
      video.src = import.meta.env.BASE_URL + 'src/spell-previews/' + source
      video.hidden = false
      message.hidden = true
    } else {
      video.currentTime = 0
    }
    void video.play().catch(() => {})
  }

  video.addEventListener('error', () => {
    if (!active) return
    video.hidden = true
    message.hidden = false
    message.textContent = 'Preview unavailable. Select Preview to try again.'
  })

  dialog.addEventListener('close', () => {
    cancelHover()
    active = undefined
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.hidden = true
    title.textContent = 'Spell preview'
    showHint()
    message.hidden = false
  })

  return {
    addControl(id: AbilityId, row: HTMLElement) {
      const source = clips[id]
      if (!source) return
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'reset spell-preview-button'
      button.textContent = 'Preview'
      button.setAttribute('aria-label', 'Preview ' + abilities[id].name)
      button.addEventListener('click', () => play(id, source))
      row.append(button)
      row.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'mouse' || reducedMotion.matches || active === id) return
        cancelHover()
        timer = window.setTimeout(() => {
          if (dialog.open && !reducedMotion.matches) play(id, source)
        }, 200)
      })
      row.addEventListener('pointerleave', cancelHover)
    },
  }
}
