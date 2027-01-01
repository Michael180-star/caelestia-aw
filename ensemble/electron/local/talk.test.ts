import { describe, expect, it } from 'vitest'
import { Inbox, LOADED, stages, type Talk } from './talk'

const texts = async (inbox: Inbox) => {
  const out: unknown[] = []
  for await (const m of inbox) out.push(m.message.content)
  return out
}

function setup(calls: (full: boolean, t: Talk) => unknown[]) {
  const t: Talk = { inbox: new Inbox(), held: [], more: false, full: false }
  const opened: { full: boolean; heard: Promise<unknown[]> }[] = []
  const open = async (full: boolean) => {
    const heard = texts(t.inbox)
    opened.push({ full, heard })
    return (async function* () {
      for (const m of calls(full, t)) yield m
      await heard
    })()
  }
  return { t, opened, open }
}

describe('a talk that can load more', () => {
  it('is one session when nothing more is needed', async () => {
    const { t, opened, open } = setup(() => ['a', 'b'])
    t.inbox.push('Hallo')
    const seen: unknown[] = []
    for await (const m of stages(t, open)) {
      seen.push(m)
      if (m === 'b') t.inbox.close()
    }
    expect(seen).toEqual(['a', 'b'])
    expect(opened.map((o) => o.full)).toEqual([false])
  })

  it('goes on in a second session with everything, and hands over what was said meanwhile', async () => {
    const { t, opened, open } = setup((full, t) => (full ? ['c'] : ((t.more = true), ['a'])))
    t.inbox.push('Schau in meine Mails')
    const seen: unknown[] = []
    for await (const m of stages(t, open)) {
      seen.push([m, t.full])
      if (m === 'a') t.held.push('Und in den Kalender')
      t.inbox.close()
    }
    expect(seen).toEqual([['a', false], ['c', true]])
    expect(await Promise.all(opened.map((o) => o.heard))).toEqual([['Schau in meine Mails'], [`${LOADED}\n\nUnd in den Kalender`]])
    expect(opened.map((o) => o.full)).toEqual([false, true])
    expect(t.held).toEqual([])
  })

  it('starts with everything when that is known from the start', async () => {
    const { t, opened, open } = setup(() => ['a'])
    t.full = true
    for await (const _ of stages(t, open)) t.inbox.close()
    expect(opened.map((o) => o.full)).toEqual([true])
  })

  it('does not open a second session once it was stopped', async () => {
    const { t, opened, open } = setup((_, t) => ((t.more = true), ['a']))
    const stop = new AbortController()
    for await (const _ of stages(t, open, stop.signal)) {
      stop.abort()
      t.inbox.close()
    }
    expect(opened).toHaveLength(1)
  })
})
