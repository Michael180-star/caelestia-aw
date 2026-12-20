import { store } from '../../core/store'
import type { VoiceEvent } from '../../core/voice/reducer'
import { ReplyTracker } from '../../core/voice/reply'
import type { VoiceBridge } from '../../platform/types'

interface Reply {
  tracker: ReplyTracker
  queue: string[]
  busy: boolean
  ended: boolean
  spoke: boolean
}

export interface ConversationTexts {
  failed: string
  waiting: string
}

export class Conversation {
  private reply: Reply | null = null
  private queued = false

  constructor(
    private voice: VoiceBridge,
    private dispatch: (e: VoiceEvent) => void,
    private texts: () => ConversationTexts,
  ) {}

  follow(jobId: string): void {
    this.reply = { tracker: new ReplyTracker(jobId, store.get()), queue: [], busy: false, ended: false, spoke: false }
    this.check()
  }

  schedule(): void {
    if (this.queued) return
    this.queued = true
    queueMicrotask(() => {
      this.queued = false
      this.check()
    })
  }

  check(): void {
    const r = this.reply
    if (!r || r.ended) return
    const { sentences, status } = r.tracker.update(store.get())
    r.queue.push(...sentences)
    if (status === 'cloud') this.dispatch({ type: 'cloud' })
    if (status === 'waiting') r.queue.push(this.texts().waiting)
    if (status === 'failed' && !r.spoke && !r.queue.length) r.queue.push(this.texts().failed)
    r.ended = status === 'waiting' || status === 'done' || status === 'failed'
    this.pump(r)
  }

  interrupt(): void {
    this.reply = null
    this.voice.stopSpeaking()
  }

  private pump(r: Reply): void {
    if (r.busy || this.reply !== r) return
    const next = r.queue.shift()
    if (next === undefined) {
      if (!r.ended) return
      this.reply = null
      return this.dispatch({ type: 'done' })
    }
    r.busy = r.spoke = true
    this.dispatch({ type: 'speak', text: next })
    const s = store.get().settings
    void this.voice
      .speak(next, { language: s.language, rate: s.voiceRate, voice: s.voiceName })
      .catch(() => undefined)
      .then(() => {
        r.busy = false
        this.pump(r)
      })
  }
}
