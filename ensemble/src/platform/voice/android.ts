import { App } from '@capacitor/app'
import { registerPlugin, type PermissionState } from '@capacitor/core'
import { TextToSpeech, type SpeechSynthesisVoice as TtsVoice } from '@capacitor-community/text-to-speech'
import { sentences } from '../../core/voice/dictation'
import { hear, type Heard } from '../../core/voice/ear'
import type { VoiceBridge, VoiceStatus } from '../types'
import { speechTag } from './tag'

interface EarPlugin {
  available(): Promise<{ available: boolean }>
  checkPermissions(): Promise<{ microphone: PermissionState }>
  requestPermissions(): Promise<{ microphone: PermissionState }>
  listen(options: { language: string }, heard: (now: Heard | null) => void): Promise<string>
  stop(): Promise<void>
}

const Ear = registerPlugin<EarPlugin>('Ear')

const allowed = async () => (await Ear.checkPermissions()).microphone === 'granted' || (await Ear.requestPermissions()).microphone === 'granted'

export function androidVoice(): VoiceBridge {
  let finish: (() => void) | null = null
  let halt: (() => void) | null = null
  let quiet: (() => void) | null = null
  let voices: Promise<TtsVoice[]> | null = null
  const list = () => (voices ??= TextToSpeech.getSupportedVoices().then((r) => r.voices, () => []))

  const status = async (): Promise<VoiceStatus> => {
    const [listen, all] = await Promise.all([Ear.available().then((r) => r.available, () => false), list()])
    return { listen, speak: true, voices: all.map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang })) }
  }

  const sentence = (language: string, onPartial: (text: string) => void) => {
    const ear = {
      listen: (heard: (now: Heard) => void) => void Ear.listen({ language: speechTag(language) }, (now) => heard(now ?? { over: true, error: -1 })),
      stop: () => void Ear.stop(),
    }
    const { said, stop } = hear(ear, onPartial)
    finish = stop
    return said.finally(() => {
      if (finish === stop) finish = null
    })
  }

  const stopListening = () => {
    halt?.()
    finish?.()
  }
  void App.addListener('pause', () => halt && stopListening())

  return {
    status,
    async prepare() {
      await allowed().catch(() => false)
      return status()
    },
    async listen({ language, continuous, onPartial, onPhase }) {
      stopListening()
      if (!(await Ear.available()).available) throw new Error('unavailable')
      if (!(await allowed())) throw new Error('denied')
      if (!continuous) return sentence(language, onPartial)
      let over = false
      const stop = () => {
        over = true
        onPhase?.(false, true)
      }
      halt = stop
      onPhase?.(true, false)
      try {
        return await sentences((part) => sentence(language, part), () => over, onPartial)
      } finally {
        if (halt === stop) halt = null
      }
    },
    stopListening,
    async speak(text, { language, rate, voice }) {
      quiet?.()
      const index = voice ? (await list()).findIndex((v) => v.voiceURI === voice) : -1
      return new Promise<void>((resolve, reject) => {
        let settled = false
        const settle = (error?: unknown) => {
          if (settled) return
          settled = true
          if (quiet === stop) quiet = null
          if (error === undefined) resolve()
          else reject(error instanceof Error ? error : new Error(String(error)))
        }
        const stop = () => settle()
        quiet = stop
        TextToSpeech.speak({ text, lang: speechTag(language), rate, voice: index }).then(stop, (e: unknown) => settle(e ?? 'failed'))
      })
    },
    stopSpeaking() {
      const stop = quiet
      void TextToSpeech.stop().catch(() => undefined)
      stop?.()
    },
  }
}
