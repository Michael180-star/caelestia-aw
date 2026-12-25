import { beforeEach, describe, expect, it } from 'vitest'
import { appendMessage, patchMessage } from '../../core/actions'
import { MAIN_THREAD } from '../../core/defaults'
import { initialState, store } from '../../core/store'
import type { Job } from '../../core/types'
import { translate, type Key } from '../../i18n'
import { planAnswer, planRequest } from './ask'

const today = '2026-12-28'
const de = (key: Key, vars?: Record<string, string | number>) => translate('de', key, vars)
const en = (key: Key, vars?: Record<string, string | number>) => translate('en', key, vars)

describe('asking Claude to plan', () => {
  it('names the day or the week on screen', () => {
    expect(planRequest({ view: 'day', day: today, today, text: '' }, de, 'de')).toBe('Plan meinen Tag.')
    expect(planRequest({ view: 'day', day: '2026-12-29', today, text: '' }, de, 'de')).toBe('Plan meinen Tag morgen, Di, 29.12.')
    expect(planRequest({ view: 'day', day: '2026-12-31', today, text: '' }, de, 'de')).toBe('Plan meinen Tag am Do, 31.12.')
    expect(planRequest({ view: 'week', day: '2026-12-30', today, text: '' }, de, 'de')).toBe('Plan meine Woche.')
    expect(planRequest({ view: 'day', day: '2026-12-28', today: '2026-12-27', text: '' }, de, 'de')).toBe('Plan meinen Tag morgen, Mo, 28.12.')
    expect(planRequest({ view: 'week', day: '2027-01-04', today, text: '' }, de, 'de')).toBe('Plan meine Woche ab Mo, 4.1.')
    expect(planRequest({ view: 'day', day: '2026-12-31', today, text: '' }, en, 'en')).toBe('Plan my day on Thu, 12/31.')
  })

  it('passes on what was written, with the day on screen where it matters', () => {
    expect(planRequest({ view: 'day', day: today, today, text: ' Gym und Mathe verteilen ' }, de, 'de')).toBe('Für meinen Plan: Gym und Mathe verteilen')
    expect(planRequest({ view: 'day', day: '2026-12-31', today, text: 'nach dem Test Kino' }, de, 'de')).toBe('Für meinen Plan am Do, 31.12.: nach dem Test Kino')
    expect(planRequest({ view: 'week', day: '2027-01-04', today, text: 'Gym zweimal' }, de, 'de')).toBe('Für meinen Plan in der Woche ab Mo, 4.1.: Gym zweimal')
  })
})

describe('waiting for the answer', () => {
  const job = (patch: Partial<Job> = {}) => {
    const j: Job = { id: 'j1', kind: 'chat', threadId: MAIN_THREAD, prompt: 'x', state: 'pending', waitUntil: null, attempts: 0, origin: 'd', createdAt: 1, updatedAt: 1, ...patch }
    store.set((s) => ({ jobs: { ...s.jobs, j1: j } }))
  }
  const answer = (text: string, pending: boolean) => appendMessage({ threadId: MAIN_THREAD, role: 'assistant', text, pending, jobId: 'j1' })
  const now = () => planAnswer(store.get(), 'j1')
  beforeEach(() => store.set(initialState(), true))

  it('is quiet without a question', () => {
    expect(planAnswer(store.get(), null)).toBeNull()
    expect(planAnswer(store.get(), 'weg')).toBeNull()
  })

  it('works until there is an answer', () => {
    job()
    expect(now()).toEqual({ state: 'working', text: '', activity: null })
    job({ state: 'running' })
    const m = answer('', true)
    store.set({ live: { j1: { jobId: 'j1', text: 'Ich schau', activity: 'app.list_plan' } } })
    expect(now()).toEqual({ state: 'working', text: '', activity: 'app.list_plan' })
    patchMessage(m.id, { text: 'Gym liegt jetzt am Abend.', pending: false })
    job({ state: 'done' })
    expect(now()).toEqual({ state: 'done', text: 'Gym liegt jetzt am Abend.', activity: null })
  })

  it('says when it has to wait or did not work', () => {
    job({ state: 'waiting' })
    expect(now()?.state).toBe('waiting')
    job({ state: 'failed', error: 'kaputt' })
    expect(now()).toMatchObject({ state: 'failed', text: 'kaputt' })
  })

  it('sends to the chat when Claude has a question there', () => {
    job({ state: 'running' })
    appendMessage({ threadId: MAIN_THREAD, role: 'event', kind: 'approval', text: '', jobId: 'j1', approval: { id: 'a', tool: 'Bash', label: 'bash', target: 'rm', detail: '', state: 'pending' } })
    expect(now()?.state).toBe('asks')
  })
})
