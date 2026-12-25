import { beforeEach, describe, expect, it } from 'vitest'
import type { ListenOptions, VoiceBridge, VoiceStatus } from '../../platform/types'
import { CHAT, NEW, PLAN, ui } from '../state'
import { dictate, finishDictation } from './dictate'

const ready: VoiceStatus = { listen: true, speak: true, voices: [] }

function bridge(status: VoiceStatus = ready) {
  const calls: { opts: ListenOptions; say(text: string): void; end(text: string): void; fail(message: string): void }[] = []
  let stops = 0
  const voice = {
    status: async () => status,
    listen: (opts: ListenOptions) =>
      new Promise<string>((resolve, reject) => {
        calls.push({ opts, say: (text) => opts.onPartial(text), end: resolve, fail: (message) => reject(new Error(message)) })
      }),
    stopListening: () => void stops++,
    stopSpeaking: () => undefined,
  } as unknown as VoiceBridge
  return { voice, calls, stops: () => stops }
}

const soon = () => new Promise((r) => setTimeout(r))

beforeEach(async () => {
  ui.set({ drafts: {}, dictation: null, dictateSetup: null })
})

describe('dictate', () => {
  it('writes into its field, behind what is already there', async () => {
    const { voice, calls } = bridge()
    ui.edit(CHAT, { text: 'Morgen:' })
    const done = dictate(voice, CHAT)
    expect(ui.get().dictation).toEqual({ key: CHAT, mic: false, writing: false })
    await soon()
    expect(calls[0].opts.continuous).toBe(true)
    calls[0].opts.onPhase?.(true, false)
    expect(ui.get().dictation).toEqual({ key: CHAT, mic: true, writing: false })
    calls[0].say('Zahn')
    expect(ui.draft(CHAT).text).toBe('Morgen: Zahn')
    calls[0].end('Zahnarzt.')
    expect(await done).toBeNull()
    expect(ui.draft(CHAT).text).toBe('Morgen: Zahnarzt.')
    expect(ui.get().dictation).toBeNull()
  })

  it('writes one text, but a line for everything said into the plan', async () => {
    const said = async (key: string) => {
      const { voice, calls } = bridge()
      const done = dictate(voice, key)
      await soon()
      calls[0].say('Gym heute.')
      calls[0].end('Gym heute. Müll.\nOma anrufen')
      await done
      return ui.draft(key).text
    }
    expect(await said(CHAT)).toBe('Gym heute. Müll. Oma anrufen')
    expect(await said(PLAN)).toBe('Gym heute.\nMüll.\nOma anrufen')
    expect(await said(PLAN)).toBe('Gym heute.\nMüll.\nOma anrufen\nGym heute.\nMüll.\nOma anrufen')
  })

  it('leads through the download first when this PC cannot listen yet', async () => {
    const { voice, calls } = bridge({ ...ready, listen: false, download: { state: 'missing', progress: 0, error: null, size: 1 } })
    expect(await dictate(voice, CHAT)).toBeNull()
    expect(ui.get().dictateSetup).toBe(CHAT)
    expect(ui.get().dictation).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('stops with a second tap and keeps the words', async () => {
    const { voice, calls, stops } = bridge()
    const done = dictate(voice, CHAT)
    await soon()
    calls[0].say('Gym')
    expect(await dictate(voice, CHAT)).toBeNull()
    expect(stops()).toBe(1)
    calls[0].end('Gym heute')
    await done
    expect(ui.draft(CHAT).text).toBe('Gym heute')
    expect(calls).toHaveLength(1)
  })

  it('does not open the microphone when it was stopped before it started', async () => {
    const { voice, calls } = bridge()
    const done = dictate(voice, CHAT)
    await dictate(voice, CHAT)
    expect(await done).toBeNull()
    expect(calls).toHaveLength(0)
    expect(ui.get().dictation).toBeNull()
  })

  it('has the last words before a message goes out', async () => {
    const { voice, calls } = bridge()
    void dictate(voice, CHAT)
    await soon()
    calls[0].say('Erster Satz.')
    let sent = ''
    const sending = finishDictation(voice).then(() => (sent = ui.draft(CHAT).text))
    await soon()
    expect(sent).toBe('')
    calls[0].end('Erster Satz. Zweiter Satz.')
    await sending
    expect(sent).toBe('Erster Satz. Zweiter Satz.')
    await finishDictation(voice)
  })

  it('says what went wrong, and that nothing was heard', async () => {
    const { voice, calls } = bridge()
    const run = async (end: (call: (typeof calls)[number]) => void) => {
      const done = dictate(voice, CHAT)
      await soon()
      end(calls.at(-1)!)
      return done
    }
    expect(await run((c) => c.fail('denied'))).toBe('denied')
    expect(await run((c) => c.fail('microphone'))).toBe('microphone')
    expect(await run((c) => c.fail('irgendwas'))).toBe('failed')
    expect(await run((c) => c.end(''))).toBe('nothing')
    expect(ui.get().dictation).toBeNull()
    expect(await dictate(bridge({ ...ready, listen: false }).voice, CHAT)).toBe('unavailable')
  })

  it('lets the first field finish when another one starts', async () => {
    const { voice, calls } = bridge()
    const first = dictate(voice, CHAT)
    await soon()
    calls[0].say('Hallo')
    const second = dictate(voice, NEW)
    await soon()
    expect(ui.get().dictation?.key).toBe(NEW)
    calls[0].opts.onPhase?.(false, true)
    expect(ui.get().dictation).toEqual({ key: NEW, mic: false, writing: false })
    calls[0].end('Hallo Claude')
    await first
    expect(ui.get().dictation?.key).toBe(NEW)
    calls[1].end('Referat')
    await second
    expect(ui.draft(CHAT).text).toBe('Hallo Claude')
    expect(ui.draft(NEW).text).toBe('Referat')
  })
})
