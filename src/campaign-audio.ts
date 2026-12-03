import type { CampaignSoundCue } from './game'

const cues = [
  'guardian-sweep-windup', 'guardian-rune-windup', 'guardian-impact',
  'dodge-evade', 'passage-open', 'loot-claimed',
] as const satisfies readonly CampaignSoundCue[]

export function createCampaignAudio() {
  const clips = new Map<CampaignSoundCue, AudioBuffer>()
  const playing = new Set<AudioBufferSourceNode>()
  let context: AudioContext | undefined
  let output: GainNode | undefined
  let unlocked = false

  const assets = cues.map(async cue => {
    try {
      const response = await fetch(import.meta.env.BASE_URL + 'audio/' + cue + '.wav')
      return response.ok ? await response.arrayBuffer() : undefined
    } catch {
      return undefined
    }
  })

  async function unlock() {
    if (unlocked || !window.AudioContext || navigator.userActivation?.isActive === false) return
    unlocked = true
    try {
      const audio = context ??= new AudioContext()
      if (!output) {
        output = audio.createGain()
        output.gain.value = 0.6
        output.connect(audio.destination)
      }
      await audio.resume()
      window.removeEventListener('pointerup', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      await Promise.allSettled(assets.map(async (asset, index) => {
        const bytes = await asset
        if (bytes) clips.set(cues[index], await audio.decodeAudioData(bytes))
      }))
    } catch {
      unlocked = false
    }
  }

  window.addEventListener('pointerup', unlock, { capture: true })
  window.addEventListener('keydown', unlock, { capture: true })

  return {
    play(cue: CampaignSoundCue) {
      const clip = clips.get(cue)
      if (!clip || context?.state !== 'running' || !output) return
      const source = context.createBufferSource()
      source.buffer = clip
      source.connect(output)
      playing.add(source)
      source.onended = () => {
        source.disconnect()
        playing.delete(source)
      }
      source.start()
    },
    stop() {
      for (const source of playing) source.stop()
      playing.clear()
    },
  }
}
