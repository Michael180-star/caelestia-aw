import type { State } from '../store'
import { SentenceSplitter } from './splitter'

export type ReplySource = Pick<State, 'jobs' | 'messages' | 'live'>
export type ReplyStatus = 'working' | 'cloud' | 'waiting' | 'done' | 'failed'

const LONG_WAIT_MS = 60_000

export class ReplyTracker {
  private ids: string[] = []
  private splitter: SentenceSplitter

  constructor(
    readonly jobId: string,
    s: ReplySource,
  ) {
    this.splitter = new SentenceSplitter(this.text(s).length)
  }

  update(s: ReplySource, now = Date.now()): { sentences: string[]; status: ReplyStatus } {
    const status = this.status(s, now)
    const text = this.text(s)
    return { sentences: status === 'done' || status === 'failed' ? this.splitter.flush(text) : this.splitter.push(text), status }
  }

  private text(s: ReplySource): string {
    for (const m of Object.values(s.messages)) if (m.jobId === this.jobId && m.role === 'assistant' && !m.deletedAt && !this.ids.includes(m.id)) this.ids.push(m.id)
    const parts = this.ids.map((id) => s.messages[id]?.text ?? '')
    parts.push(s.live[this.jobId]?.text ?? '')
    return parts.filter(Boolean).join('\n\n')
  }

  private status(s: ReplySource, now: number): ReplyStatus {
    const job = s.jobs[this.jobId]
    if (!job || job.state === 'failed') return 'failed'
    if (job.state === 'done') return 'done'
    if (job.state === 'waiting' && (job.waitUntil ?? Infinity) - now > LONG_WAIT_MS) return 'waiting'
    return job.engine === 'cloud' ? 'cloud' : 'working'
  }
}
