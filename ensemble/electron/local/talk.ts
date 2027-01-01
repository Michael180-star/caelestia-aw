import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'

export class Inbox implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = []
  private wake: (() => void) | null = null
  private closed = false

  push(text: string) {
    if (this.closed) return
    this.items.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null })
    this.wake?.()
  }

  close() {
    this.closed = true
    this.wake?.()
  }

  async *[Symbol.asyncIterator]() {
    for (;;) {
      const next = this.items.shift()
      if (next) yield next
      else if (this.closed) return
      else await new Promise<void>((resolve) => (this.wake = resolve))
    }
  }
}

export interface Talk {
  inbox: Inbox
  held: string[]
  more: boolean
  full: boolean
}

export const LOADED = 'Jetzt ist alles geladen: Browser, Verbindungen, Plugins, Skills und Unter-Agenten, soweit es sie hier gibt. Mach mit dem Auftrag weiter.'

export async function* stages(t: Talk, open: (full: boolean) => Promise<AsyncIterable<unknown>>, stopped?: AbortSignal): AsyncGenerator<unknown> {
  yield* await open(t.full)
  if (!t.more || t.full || stopped?.aborted) return
  t.full = true
  t.more = false
  t.inbox = new Inbox()
  t.inbox.push([LOADED, ...t.held.splice(0)].join('\n\n'))
  yield* await open(true)
}
