import type { DesktopApi } from '../../../electron/channels'
import { follow } from '../../core/voice/follow'
import type { Piece } from '../../core/voice/words'
import type { VoiceBridge, VoiceStatus } from '../types'
import { browserVoice } from './browser'
import { microphone } from './microphone'

interface Speech {
  sampleRate: number
  pcm: Int16Array
}

export function desktopVoice(api: DesktopApi): VoiceBridge {
  const system = browserVoice(false)
  let finish: (() => void) | null = null
  let ctx: AudioContext | null = null
  let playing: AudioBufferSourceNode | null = null
  let turn = 0

  const play = async (speech: Speech, at: number) => {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') await ctx.resume()
    if (at !== turn || !speech.pcm.length) return
    const buffer = ctx.createBuffer(1, speech.pcm.length, speech.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < speech.pcm.length; i++) data[i] = speech.pcm[i] / 32768
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    playing = source
    await new Promise<void>((resolve) => {
      source.onended = () => resolve()
      source.start()
    })
    if (playing === source) playing = null
  }

  return {
    status: (want) => api.invoke('voice:status', want) as Promise<VoiceStatus>,
    prepare: (want) => api.invoke('voice:prepare', want) as Promise<VoiceStatus>,
    onStatus: (cb) => api.on('voice:status', (s: VoiceStatus) => cb(s)),
    async listen({ language, continuous, onPartial, onPhase }) {
      finish?.()
      const hear = (audio: Float32Array) => api.invoke('voice:hear', audio, language) as Promise<Piece[]>
      const ear = follow(microphone(hear, () => onPhase?.(true, false)), { continuous, onText: onPartial })
      const stop = (finish = () => {
        onPhase?.(false, true)
        ear.stop()
      })
      return ear.said.finally(() => {
        if (finish === stop) finish = null
      })
    },
    stopListening: () => finish?.(),
    async speak(text, { language, rate, voice }) {
      const at = turn
      const speech = (await api.invoke('voice:speak', text, { language, voice, rate }).catch(() => null)) as Speech | null
      if (at !== turn) return
      if (!speech) return system?.speak(text, { language, rate, voice: '' })
      return play(speech, at)
    },
    stopSpeaking() {
      turn++
      playing?.stop()
      playing = null
      system?.stopSpeaking()
    },
  }
}
