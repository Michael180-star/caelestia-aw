import type { VoiceBridge, VoiceStatus } from '../types'
import { speechTag } from './tag'

interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
}

type RecognitionClass = new () => Recognition

const DENIED = new Set(['not-allowed', 'service-not-allowed'])
const SILENT = new Set(['no-speech', 'aborted'])

export function browserVoice(recognize: boolean): VoiceBridge | undefined {
  const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass }
  const Rec = recognize ? (w.SpeechRecognition ?? w.webkitSpeechRecognition) : undefined
  if (!synth && !Rec) return undefined
  let finish: (() => void) | null = null
  let quiet: (() => void) | null = null
  let utterance: SpeechSynthesisUtterance | null = null

  const status = async (): Promise<VoiceStatus> => ({ listen: !!Rec, speak: !!synth, voices: (synth?.getVoices() ?? []).map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang })) })

  return {
    status,
    prepare: status,
    onStatus(cb) {
      if (!synth) return () => undefined
      const changed = () => void status().then(cb)
      synth.addEventListener('voiceschanged', changed)
      return () => synth.removeEventListener('voiceschanged', changed)
    },
    listen({ language, continuous, onPartial, onPhase }) {
      finish?.()
      if (!Rec) return Promise.reject(new Error('unavailable'))
      return new Promise<string>((resolve, reject) => {
        const rec = new Rec()
        let last = ''
        let failure: Error | null = null
        const end = () => {
          onPhase?.(false, true)
          rec.stop()
        }
        rec.lang = speechTag(language)
        rec.interimResults = true
        rec.continuous = !!continuous
        rec.onresult = (e) => {
          last = Array.from(e.results, (r) => r[0]?.transcript ?? '').join('')
          onPartial(last)
        }
        rec.onerror = (e) => {
          if (!SILENT.has(e.error)) failure = new Error(DENIED.has(e.error) ? 'denied' : e.error === 'network' ? 'unavailable' : 'failed')
        }
        rec.onend = () => {
          if (finish === end) finish = null
          if (failure && !last) reject(failure)
          else resolve(last)
        }
        finish = end
        rec.start()
        onPhase?.(true, false)
      })
    },
    stopListening: () => finish?.(),
    speak(text, { language, rate, voice }) {
      quiet?.()
      if (!synth) return Promise.resolve()
      return new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(text)
        const timer = setTimeout(() => stop(), 4000 + (text.length * 120) / rate)
        const stop = () => {
          clearTimeout(timer)
          if (quiet === stop) quiet = null
          if (utterance === u) utterance = null
          resolve()
        }
        u.lang = speechTag(language)
        u.rate = rate
        u.voice = synth.getVoices().find((v) => v.voiceURI === voice) ?? null
        u.onend = u.onerror = stop
        quiet = stop
        utterance = u
        synth.speak(u)
      })
    },
    stopSpeaking() {
      const stop = quiet
      synth?.cancel()
      stop?.()
    },
  }
}
