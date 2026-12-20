import { beforeEach, expect, it } from 'vitest'
import { appendMessage, patchJob, patchMessage, setLive, upsertJob } from '../../core/actions'
import { initialState, store } from '../../core/store'
import type { VoiceEvent } from '../../core/voice/reducer'
import type { Job } from '../../core/types'
import type { VoiceBridge } from '../../platform/types'
import { Conversation } from './conversation'

const flush = () => new Promise((r) => setTimeout(r, 0))
const job = (id: string, patch: Partial<Job> = {}): Job => ({ id, kind: 'chat', threadId: 'main', prompt: 'Hallo', state: 'running', waitUntil: null, attempts: 0, origin: 'pc', createdAt: 1, updatedAt: 1, voice: true, ...patch })

function setup() {
  const spoken: string[] = []
  const finish: (() => void)[] = []
  let stops = 0
  const voice: VoiceBridge = {
    status: async () => ({ listen: true, speak: true, voices: [] }),
    prepare: async () => ({ listen: true, speak: true, voices: [] }),
    listen: async () => '',
    stopListening: () => undefined,
    speak: (text) => new Promise<void>((resolve) => (spoken.push(text), finish.push(resolve))),
    stopSpeaking: () => void stops++,
  }
  const events: VoiceEvent[] = []
  const conversation = new Conversation(voice, (e) => events.push(e), () => ({ failed: 'Fehler.', waiting: 'Limit.' }))
  const unsubscribe = store.subscribe(() => conversation.schedule())
  const next = async () => {
    finish.shift()?.()
    await flush()
  }
  return { conversation, spoken, events, next, stops: () => stops, unsubscribe }
}

beforeEach(() => {
  store.set({ ...initialState(), deviceId: 'pc' }, true)
  upsertJob(job('j1'))
})

it('speaks the reply sentence by sentence while it streams and listens again at the end', async () => {
  const c = setup()
  c.conversation.follow('j1')
  setLive('j1', { text: 'Hallo Alex. Heute' })
  await flush()
  expect(c.spoken).toEqual(['Hallo Alex.'])
  setLive('j1', { text: 'Hallo Alex. Heute ist Montag. Und' })
  await flush()
  expect(c.spoken).toEqual(['Hallo Alex.'])
  await c.next()
  expect(c.spoken).toEqual(['Hallo Alex.', 'Heute ist Montag.'])
  setLive('j1', { text: '' })
  const bubble = appendMessage({ threadId: 'main', role: 'assistant', text: '', pending: true, jobId: 'j1' })
  patchMessage(bubble.id, { text: 'Hallo Alex. Heute ist Montag. Und frei.' })
  patchJob('j1', { state: 'done' })
  setLive('j1', null)
  await c.next()
  expect(c.spoken).toEqual(['Hallo Alex.', 'Heute ist Montag.', 'Und frei.'])
  expect(c.events.at(-1)).toEqual({ type: 'speak', text: 'Und frei.' })
  await c.next()
  expect(c.events.at(-1)).toEqual({ type: 'done' })
  c.unsubscribe()
})

it('says why when the reply failed or waits for a limit', async () => {
  const c = setup()
  c.conversation.follow('j1')
  patchJob('j1', { state: 'failed' })
  await flush()
  expect(c.spoken).toEqual(['Fehler.'])
  await c.next()
  expect(c.events.at(-1)).toEqual({ type: 'done' })
  upsertJob(job('j2'))
  c.conversation.follow('j2')
  patchJob('j2', { state: 'waiting', waitUntil: Date.now() + 3_600_000 })
  await flush()
  setLive('j2', { text: 'Später. Noch später.' })
  await c.next()
  expect(c.spoken).toEqual(['Fehler.', 'Limit.'])
  expect(c.events.at(-1)).toEqual({ type: 'done' })
  c.unsubscribe()
})

it('shows the cloud wait and stays silent after an interruption', async () => {
  const c = setup()
  c.conversation.follow('j1')
  patchJob('j1', { engine: 'cloud' })
  await flush()
  expect(c.events).toEqual([{ type: 'cloud' }])
  setLive('j1', { text: 'Erster Satz. Zweiter' })
  await flush()
  c.conversation.interrupt()
  expect(c.stops()).toBe(1)
  setLive('j1', { text: 'Erster Satz. Zweiter Satz. Dritter' })
  patchJob('j1', { state: 'done' })
  await c.next()
  expect(c.spoken).toEqual(['Erster Satz.'])
  expect(c.events.map((e) => e.type)).toEqual(['cloud', 'cloud', 'speak'])
  c.unsubscribe()
})
