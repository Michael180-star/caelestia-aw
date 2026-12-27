import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSet } from '../../core/learn/actions'
import { readSet } from '../../core/learn/format'
import type { Given } from '../../core/learn/turn'
import { patchSettings } from '../../core/actions'
import { addPlan } from '../../core/plan/actions'
import { initialState, store } from '../../core/store'
import { dayKey } from '../../core/time'
import type { Job, Message } from '../../core/types'
import { ui } from '../state'
import { study } from './play'
import { marking, openSteps, replyTo } from './session'

const begin = (body: string) => saveSet(readSet(`# Test\nFach: AC\n\n## A\n\n${body}`).set).set
const CHOICE = '### Wahl #aaaa\nWas ist sauer?\n+ Essig\n- Seife'
const CALC = '### Rechnen #bbbb\n<a> mal 2?\na = 3 | 3\n= a * 2\nProbe: a = 2 -> 4'
const EXPLAIN = '### Erklären #cccc\nWarum?\n- Erstens\n- Zweitens'
const picks = (right: boolean): Given => {
  const { play } = ui.get().study!.turn!
  return { type: 'pick', picks: play.type === 'pick' ? play.options.flatMap((o, i) => (o.right === right ? [i] : [])) : [] }
}
const give = (given: Given) => study.give(ui.get().study!.turn!, given)
const reviews = (id: string) => store.get().reviews[id] ?? {}

beforeEach(() => {
  store.set({ ...initialState(), ready: true })
  ui.set({ study: null })
})

describe('playing a round', () => {
  it('keeps the first answer of each exercise, not the repeats', () => {
    const set = begin(CHOICE)
    expect(study.start([set.id], 'learn')).toBe(true)
    give(picks(false))
    study.check()
    expect(reviews(set.id).aaaa).toMatchObject({ reps: 1, hits: 0, lapses: 1 })
    study.next()
    give(picks(true))
    study.check()
    expect(reviews(set.id).aaaa).toMatchObject({ reps: 1, hits: 0 })
    study.next()
    expect(ui.get().study!.stage).toBe('end')
  })

  it('takes back a miss', () => {
    const set = begin(CALC)
    study.start([set.id], 'learn')
    give({ type: 'calc', text: '7' })
    study.check()
    expect(reviews(set.id).bbbb.hits).toBe(0)
    study.overrule()
    expect(reviews(set.id).bbbb).toMatchObject({ reps: 1, hits: 1, lapses: 0 })
  })

  it('keeps a trial exam only when it is over, explanations later', () => {
    const set = begin([CHOICE, CALC, EXPLAIN].join('\n\n'))
    study.start([set.id], 'test')
    while (ui.get().study!.stage !== 'end') {
      expect(reviews(set.id)).toEqual({})
      const { type } = ui.get().study!.turn!.play
      give(type === 'pick' ? picks(true) : type === 'calc' ? { type: 'calc', text: '6' } : { type: 'explain', text: 'Darum', had: [false, false] })
      study.check()
    }
    expect(Object.keys(reviews(set.id)).sort()).toEqual(['aaaa', 'bbbb'])
    const at = ui.get().study!.trail.findIndex((step) => step.given.type === 'explain')
    study.points(at, [true, false])
    study.close()
    expect(ui.get().study).toBeNull()
    expect(reviews(set.id).cccc).toMatchObject({ reps: 1, hits: 0 })
  })

  it('does not take an answer that comes after its question is gone', () => {
    const set = begin([CALC, EXPLAIN].join('\n\n'))
    study.start([set.id], 'test')
    const late = ui.get().study!.turn!
    study.pass()
    const { given } = ui.get().study!
    study.give(late, { type: 'explain', text: '', had: [] })
    expect(ui.get().study!.given).toEqual(given)
  })

  it('has nothing to start without weak ones', () => {
    const set = begin(CHOICE)
    expect(study.start([set.id], 'weak')).toBe(false)
    expect(ui.get().study).toBeNull()
  })
})

describe('a finished round and the plan', () => {
  const NOW = new Date(2027, 0, 12, 16).getTime()
  const today = dayKey(NOW)
  const plan = () => Object.values(store.get().plan)
  const play = (minutes: number) => {
    study.give(ui.get().study!.turn!, picks(true))
    vi.setSystemTime(Date.now() + minutes * 60_000)
    study.check()
    study.next()
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    patchSettings({ language: 'de' })
  })
  afterEach(() => void vi.useRealTimers())

  it('ticks the block it belongs to and cheers when the page is closed', () => {
    const set = begin(CHOICE)
    const block = addPlan({ title: 'AC üben', day: today, kind: 'study' })
    addPlan({ title: 'AC lernen', day: today })
    study.start([set.id], 'learn', block.id)
    expect(store.get().plan[block.id].doneAt).toBeNull()
    play(3)
    expect(store.get().plan[block.id].doneAt).toBe(NOW + 180_000)
    expect(ui.get().study).toMatchObject({ stage: 'end', ticked: 'AC üben' })
    expect(plan().filter((i) => i.doneAt !== null)).toHaveLength(1)
    expect(study.close()).toBeNull()
  })

  it('writes down what was not planned, with the minutes of all rounds, and cheers once', () => {
    const set = begin(CHOICE)
    study.start([set.id], 'learn')
    play(4)
    expect(plan()).toEqual([expect.objectContaining({ title: 'AC lernen', day: today, kind: 'study', by: 'auto', minutes: 4, doneAt: NOW + 240_000 })])
    expect(ui.get().study).toMatchObject({ ticked: null })
    expect(study.close()).toEqual({ days: 1, milestone: null, late: false })
    study.start([set.id], 'learn')
    play(0)
    expect(plan()).toEqual([expect.objectContaining({ minutes: 5 })])
    expect(study.close()).toBeNull()
  })

  it('leaves the plan alone when a round is given up', () => {
    const set = begin([CHOICE, CALC].join('\n\n'))
    const block = addPlan({ title: 'AC lernen', day: today, kind: 'study' })
    study.start([set.id], 'learn', block.id)
    study.pass()
    expect(study.close()).toBeNull()
    expect(plan().every((i) => i.doneAt === null)).toBe(true)
  })
})

describe('asking Claude during a round', () => {
  let sent: string[] = []
  const send = (thread: string, { text }: { text: string }) => {
    expect(store.get().threads[thread].title).toBe('Lernen: AC')
    const id = `j${sent.push(text)}`
    store.set((s) => ({ jobs: { ...s.jobs, [id]: { id, state: 'pending' } as Job } }))
    return id
  }
  const job = (id: string, state: Job['state'], text = '') => {
    const said = { id, jobId: id, role: 'assistant', text, createdAt: 1, updatedAt: 1, threadId: 'c' } as Message
    store.set((s) => ({ jobs: { ...s.jobs, [id]: { id, state } as Job }, messages: text ? { ...s.messages, [id]: said } : s.messages }))
    study.follow(send)
  }
  const ask = (steps: number[], kind: 'explain' | 'grade', text: string, said?: string) => {
    study.ask(steps, kind, { text }, said)
    study.follow(send)
  }
  const now = () => ui.get().study!
  const said: Given = { type: 'explain', text: 'Darum', had: [false, false] }

  beforeEach(() => {
    sent = []
    patchSettings({ language: 'de' })
  })

  it('sends one question at a time, so every answer stays with its question', () => {
    const set = begin([CHOICE, CALC].join('\n\n'))
    study.start([set.id], 'learn')
    study.pass()
    ask([0], 'explain', 'Warum?')
    study.follow(send)
    expect(sent).toEqual(['Warum?'])
    job('j1', 'running')
    study.next()
    study.pass()
    ask([1], 'explain', 'Und das?')
    ask([1], 'explain', 'Zur Frage: noch genauer', 'noch genauer')
    expect(sent).toEqual(['Warum?'])
    job('j1', 'done', 'Darum.')
    expect(sent).toEqual(['Warum?', 'Und das?'])
    job('j2', 'failed')
    expect(now().asks.map((a) => [a.step, a.job, a.said])).toEqual([[0, 'j1', undefined], [1, 'j2', undefined], [1, 'j3', 'noch genauer']])
  })

  it('asks again after an error', () => {
    const set = begin(CHOICE)
    study.start([set.id], 'learn')
    study.pass()
    ask([0], 'explain', 'Warum?')
    job('j1', 'failed')
    study.retry('j1')
    study.follow(send)
    expect(sent).toEqual(['Warum?', 'Warum?'])
    expect(now().asks).toMatchObject([{ step: 0, job: 'j2' }])
  })

  it('shows what is going on with each question', () => {
    const set = begin([CHOICE, CALC].join('\n\n'))
    study.start([set.id], 'learn')
    study.pass()
    ask([0], 'explain', 'Warum?')
    ask([0], 'explain', 'Zur Frage: genauer', 'genauer')
    const replies = () => now().asks.map((a) => replyTo(now(), a, store.get()))
    store.set({ live: { j1: { jobId: 'j1', text: 'Weil', activity: null } } })
    job('j1', 'running')
    expect(replies()).toMatchObject([{ state: 'working', text: 'Weil' }, { state: 'working', text: '' }])
    job('j1', 'waiting')
    expect(replies().map((r) => r.state)).toEqual(['waiting', 'waiting'])
    job('j1', 'done', 'Weil es so ist.')
    expect(replies()).toMatchObject([{ state: 'done', text: 'Weil es so ist.' }, { state: 'working' }])
    job('j2', 'done')
    expect(replies()[1].state).toBe('failed')
  })

  it('takes over marks once and leaves later changes alone', () => {
    const set = begin(EXPLAIN)
    study.start([set.id], 'learn')
    give(said)
    study.check()
    ask([0], 'grade', 'Prüf das')
    expect(marking(now(), store.get())).toBe(true)
    job('j1', 'done', 'Frage 1: Punkte 2\nErstens fehlt.')
    expect(now().given).toEqual({ ...said, had: [false, true] })
    expect(now().asks[0].mark).toEqual({ had: [false, true], text: 'Erstens fehlt.' })
    expect(replyTo(now(), now().asks[0], store.get())).toMatchObject({ state: 'done', text: 'Erstens fehlt.' })
    expect(marking(now(), store.get())).toBe(false)
    give({ ...said, had: [true, true] })
    study.follow(send)
    expect(now().given).toMatchObject({ had: [true, true] })
  })

  it('leaves the boxes to the person when an answer has no marks', () => {
    const set = begin(EXPLAIN)
    study.start([set.id], 'learn')
    give({ ...said, had: [true, false] })
    study.check()
    ask([0], 'grade', 'Prüf das')
    job('j1', 'done', 'Passt schon.')
    expect(now().given).toMatchObject({ had: [true, false] })
    expect(now().asks[0].mark).toBeNull()
    expect(marking(now(), store.get())).toBe(false)
  })

  it('does not change an answer that is already counted', () => {
    const set = begin(EXPLAIN)
    study.start([set.id], 'learn')
    give({ ...said, had: [true, true] })
    study.check()
    ask([0], 'grade', 'Prüf das')
    study.settle()
    job('j1', 'done', 'Frage 1: Punkte keine\nFalsch.')
    expect(now().trail[0].given).toMatchObject({ had: [true, true] })
    expect(now().asks[0].mark?.text).toBe('Falsch.')
  })

  it('marks all explanations of a trial with one answer', () => {
    const set = begin([EXPLAIN, CHOICE, EXPLAIN.replace('#cccc', '#dddd').replace('Warum?', 'Wieso?')].join('\n\n'))
    study.start([set.id], 'test')
    while (now().stage !== 'end') {
      give(now().turn!.play.type === 'pick' ? picks(true) : said)
      study.check()
    }
    const steps = openSteps(now())
    expect(steps).toHaveLength(2)
    ask(steps, 'grade', 'Prüf beide')
    expect(sent).toEqual(['Prüf beide'])
    job('j1', 'done', 'Frage 1: Punkte 1, 2\nGut.\n\nFrage 2: Punkte keine\nNichts dabei.')
    expect(steps.map((i) => (now().trail[i].given as { had: boolean[] }).had)).toEqual([[true, true], [false, false]])
    expect(openSteps(now())).toEqual([])
    study.close()
    expect(Object.keys(reviews(set.id)).sort()).toEqual(['aaaa', 'cccc', 'dddd'])
  })
})
