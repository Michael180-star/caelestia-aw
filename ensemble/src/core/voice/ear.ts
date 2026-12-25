import type { VoiceProblem } from './reducer'

const TRIES = 4
const AGAIN_MS = 300
const LAST_WORDS_MS = 3000
const LONGEST_MS = 60_000

// Fehlercodes von android.speech.SpeechRecognizer
const QUIET = new Set([6, 7])
const REASON: Record<number, VoiceProblem> = { 1: 'offline', 2: 'offline', 4: 'offline', 3: 'microphone', 9: 'denied', 12: 'unavailable', 13: 'unavailable' }

export interface Heard {
  text?: string
  over?: boolean
  error?: number
}

export interface Ear {
  listen(heard: (now: Heard) => void): void
  stop(): void
}

export function hear(ear: Ear, onText: (text: string) => void): { said: Promise<string>; stop(): void } {
  let last = ''
  let open = false
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let finish: () => void = () => undefined
  const after = (ms: number, then: () => void) => {
    clearTimeout(timer)
    timer = setTimeout(then, ms)
  }
  const stop = () => {
    if (stopped) return
    stopped = true
    if (!open) return finish()
    ear.stop()
    after(LAST_WORDS_MS, finish)
  }
  const said = new Promise<string>((resolve, reject) => {
    finish = () => {
      clearTimeout(timer)
      open = false
      resolve(last)
    }
    const listen = (tries: number) => {
      let mine = true
      open = true
      after(LONGEST_MS, stop)
      ear.listen(({ text, over, error }) => {
        if (!mine || !open) return
        if (text) onText((last = text))
        if (!over) return
        mine = false
        if (!error || last || stopped || QUIET.has(error)) return finish()
        open = false
        if (REASON[error] || tries === 1) {
          clearTimeout(timer)
          reject(new Error(REASON[error] ?? 'failed'))
        } else after(AGAIN_MS, () => listen(tries - 1))
      })
    }
    listen(TRIES)
  })
  return { said, stop }
}
