import { App } from '@capacitor/app'
import { registerPlugin, type PermissionState } from '@capacitor/core'
import { TextToSpeech, type SpeechSynthesisVoice as TtsVoice } from '@capacitor-community/text-to-speech'
import { sentences } from '../../core/voice/dictation'
import { hear, type Heard } from '../../core/voice/ear'
import { follow, type Tape } from '../../core/voice/follow'
import { problemOf } from '../../core/voice/reducer'
import type { ListenOptions, VoiceBridge, VoiceStatus } from '../types'
import { speechTag } from './tag'

interface EarPlugin {
  available(): Promise<{ available: boolean; own: boolean }>
  checkPermissions(): Promise<{ microphone: PermissionState }>
  requestPermissions(): Promise<{ microphone: PermissionState }>
  listen(options: { language: string }, heard: (now: Heard | null) => void): Promise<string>
  stop(): Promise<void>
  open(): Promise<void>
  read(options: { from: number; last: boolean }): ReturnType<Tape['hear']>
  halt(): Promise<void>
  close(): Promise<void>
}

const Ear = registerPlugin<EarPlugin>('Ear')

const allowed = async () => (await Ear.checkPermissions()).microphone === 'granted' || (await Ear.requestPermissions()).microphone === 'granted'

export function androidVoice(): VoiceBridge {
  let finish: (() => void) | null = null
  let halt: (() => void) | null = null
  let quiet: (() => void) | null = null
  let broken = false
  let voices: Promise<TtsVoice[]> | null = null
  const list = () => (voices ??= TextToSpeech.getSupportedVoices().then((r) => r.voices, () => []))

  const ears = async (language: string) => {
    const { available, own } = await Ear.available().catch(() => ({ available: false, own: false }))
    return { available, own: own && !broken && language === 'de' }
  }

  const status = async ({ language }: { language: string }): Promise<VoiceStatus> => {
    const [{ available, own }, all] = await Promise.all([ears(language), list()])
    return { listen: available || own, speak: true, system: available && own, voices: all.map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang })) }
  }

  const ours = ({ continuous, onPartial, onPhase }: ListenOptions) => {
    const opened = Ear.open().then(() => onPhase?.(true, false))
    opened.catch(() => undefined)
    const tape: Tape = {
      async hear(from, last) {
        await opened
        return Ear.read({ from, last })
      },
      halt: () => Ear.halt(),
      close: () => void Ear.close(),
    }
    const ear = follow(tape, { continuous, onText: onPartial })
    const stop = (halt = () => {
      onPhase?.(false, true)
      ear.stop()
    })
    return ear.said.finally(() => {
      if (halt === stop) halt = null
    })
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
    async prepare(want) {
      await allowed().catch(() => false)
      return status(want)
    },
    async listen(opts) {
      const { language, system, continuous, onPartial, onPhase } = opts
      stopListening()
      const { available, own } = await ears(language)
      if (!available && !own) throw new Error('unavailable')
      if (!(await allowed())) throw new Error('denied')
      if (own && !(system && available)) {
        try {
          return await ours(opts)
        } catch (e) {
          if (!available || problemOf(e) !== 'failed') throw e
          broken = true
        }
      }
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
