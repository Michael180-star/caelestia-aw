import { flushSync } from 'react-dom'
import { store } from '../../core/store'
import { Field, linePerSentence } from '../../core/voice/dictation'
import { problemOf, type VoiceProblem } from '../../core/voice/reducer'
import type { VoiceBridge } from '../../platform/types'
import { PLAN, ui } from '../state'

interface Run {
  key: string
  stopped: boolean
  quiet: boolean
  over: Promise<unknown>
}

let running: Run | null = null

function stop(voice: VoiceBridge, run: Run): void {
  if (run.stopped) return
  run.stopped = true
  voice.stopListening()
}

// Setzt React den Text neu, springt der Cursor ans Ende. Wer gerade mittendrin ausbessert, soll dort bleiben.
function put(key: string, text: string): void {
  const before = ui.draft(key).text
  if (text === before) return
  const field = globalThis.document?.activeElement as HTMLTextAreaElement | null
  if (!before || field?.value !== before || field.selectionEnd === before.length) return ui.edit(key, { text })
  const { selectionStart, selectionEnd } = field
  flushSync(() => ui.edit(key, { text }))
  field.setSelectionRange(selectionStart, selectionEnd)
}

async function listen(voice: VoiceBridge, run: Run): Promise<VoiceProblem | 'nothing' | null> {
  const { language, voiceName, voiceSystem: system } = store.get().settings
  const { key } = run
  voice.stopSpeaking()
  const status = await voice.status({ language, voice: voiceName })
  if (run.stopped) return null
  if (!status.listen) {
    if (status.download) ui.set({ dictateSetup: key })
    return status.download ? null : 'unavailable'
  }
  const list = key === PLAN
  const field = new Field(ui.draft(key).text, list ? '\n' : ' ')
  const write = (heard: string) => put(key, field.next(ui.draft(key).text, list ? linePerSentence(heard) : heard.replace(/\n/g, ' ')))
  const onPhase = (mic: boolean, writing: boolean) => void (running === run && ui.set({ dictation: { key, mic, writing } }))
  const heard = await voice.listen({ language, system, continuous: true, onPartial: write, onPhase })
  write(heard)
  return heard || run.quiet ? null : 'nothing'
}

export function dictate(voice: VoiceBridge, key: string): Promise<VoiceProblem | 'nothing' | null> {
  if (running?.key === key) {
    stop(voice, running)
    return Promise.resolve(null)
  }
  const run: Run = { key, stopped: false, quiet: false, over: Promise.resolve() }
  running = run
  ui.set({ dictation: { key, mic: false, writing: false }, dictateSetup: null })
  const result = listen(voice, run)
    .catch(problemOf)
    .finally(() => {
      if (running !== run) return
      running = null
      ui.set({ dictation: null })
    })
  run.over = result
  return result
}

export async function finishDictation(voice: VoiceBridge | undefined, key?: string): Promise<void> {
  const run = running
  if (!run || !voice || (key && run.key !== key)) return
  run.quiet = true
  stop(voice, run)
  await run.over
}
