import type { PluginListenerHandle } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'
import { TextToSpeech, type SpeechSynthesisVoice as TtsVoice } from '@capacitor-community/text-to-speech'
import { sentences } from '../../core/voice/dictation'
import type { VoiceBridge, VoiceStatus } from '../types'
import { speechTag } from './tag'

const FINAL_MS = 1500
const MAX_MS = 60_000

async function allowed(): Promise<boolean> {
  if ((await SpeechRecognition.checkPermissions()).speechRecognition === 'granted') return true
  return (await SpeechRecognition.requestPermissions()).speechRecognition === 'granted'
}

export function androidVoice(): VoiceBridge {
  let finish: (() => void) | null = null
  let halt: (() => void) | null = null
  let quiet: (() => void) | null = null
  let voices: Promise<TtsVoice[]> | null = null
  const list = () => (voices ??= TextToSpeech.getSupportedVoices().then((r) => r.voices, () => []))

  const status = async (): Promise<VoiceStatus> => {
    const [listen, all] = await Promise.all([SpeechRecognition.available().then((r) => r.available, () => false), list()])
    return { listen, speak: true, voices: all.map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang })) }
  }

  const hear = (language: string, onPartial: (text: string) => void) =>
    new Promise<string>((resolve) => {
      let last = ''
      let ending = false
      let settled = false
      let poll: ReturnType<typeof setInterval> | undefined
      const timers: ReturnType<typeof setTimeout>[] = []
      const done = () => {
        if (settled) return
        settled = true
        if (finish === end) finish = null
        timers.forEach(clearTimeout)
        clearInterval(poll)
        for (const h of handles) void h.then((x) => x.remove())
        resolve(last)
      }
      const ended = () => {
        if (ending || settled) return
        ending = true
        timers.push(setTimeout(done, FINAL_MS))
      }
      const end = () => {
        if (settled) return
        void SpeechRecognition.stop().catch(() => undefined)
        ended()
      }
      const handles: Promise<PluginListenerHandle>[] = [
        SpeechRecognition.addListener('partialResults', (d) => {
          const text = d.matches?.[0]
          if (!text || settled) return
          last = text
          onPartial(text)
          if (ending) done()
        }),
        SpeechRecognition.addListener('listeningState', (d) => {
          if (d.status === 'stopped') ended()
        }),
      ]
      finish = end
      timers.push(setTimeout(end, MAX_MS))
      void Promise.all(handles)
        .then(() => (ending ? undefined : SpeechRecognition.start({ language: speechTag(language), partialResults: true, popup: false })))
        .then(() => {
          if (!ending) poll = setInterval(() => void SpeechRecognition.isListening().then((r) => !r.listening && ended(), () => undefined), 1000)
        }, done)
    })

  const stopListening = () => {
    halt?.()
    finish?.()
  }

  return {
    status,
    async prepare() {
      await allowed().catch(() => false)
      return status()
    },
    async listen({ language, continuous, onPartial, onPhase }) {
      stopListening()
      if (!(await SpeechRecognition.available()).available) throw new Error('unavailable')
      if (!(await allowed())) throw new Error('denied')
      if (!continuous) return hear(language, onPartial)
      let over = false
      const stop = () => {
        over = true
        onPhase?.(false, true)
      }
      halt = stop
      onPhase?.(true, false)
      try {
        return await sentences((part) => hear(language, part), () => over, onPartial)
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
