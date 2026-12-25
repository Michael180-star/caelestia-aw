import type { DesktopApi } from '../../../electron/channels'
import { Transcript } from '../../core/voice/dictation'
import type { VoiceBridge, VoiceStatus } from '../types'
import { browserVoice } from './browser'
import { record, type Recording } from './record'

interface Speech {
  sampleRate: number
  pcm: Int16Array
}

export function desktopVoice(api: DesktopApi): VoiceBridge {
  const system = browserVoice(false)
  let recording: Recording | null = null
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
    async listen({ language, fast, continuous, onPartial, onPhase }) {
      recording?.stop()
      const write = (audio: Float32Array) => api.invoke('voice:transcribe', audio, { language, fast }) as Promise<string>
      let mic = true
      const transcript = new Transcript(write, (text, busy) => {
        onPhase?.(mic, busy)
        if (text) onPartial(text)
      })
      const rec = (recording = record(() => onPhase?.(true, false), continuous ? (audio) => transcript.add(audio) : undefined))
      // Ohne Ton lädt nur das Modell, dann steht der erste Satz schneller da.
      void write(new Float32Array(0)).catch(() => undefined)
      try {
        const rest = await rec.done
        mic = false
        onPhase?.(false, true)
        transcript.add(rest)
        return await transcript.finish()
      } finally {
        if (recording === rec) recording = null
      }
    },
    stopListening: () => recording?.stop(),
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
