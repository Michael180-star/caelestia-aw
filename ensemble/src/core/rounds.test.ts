import { describe, expect, it } from 'vitest'
import { feed, item, lesson, planState } from './plan/testkit'
import { builtinPrompt } from './prompts'
import { checkinNews, roundPrompt } from './rounds'
import type { FeedEvent, Routine, Schedule, Task } from './types'

const TODAY = '2026-12-28'
const TOMORROW = '2026-12-29'
const at = (time: string, day = TODAY) => Date.parse(`${day}T${time}:00`)
const EVERY: Schedule = { type: 'interval', everyHours: 3, from: '10:00', to: '19:00', days: [0, 1, 2, 3, 4, 5, 6] }

const task = (over: Partial<Task>): Task => ({ id: over.title!, goal: '', status: 'needs-you', threadId: 'main', createdAt: 1, updatedAt: 1, steps: [], ...over }) as Task
const state = (plan: Parameters<typeof planState>[0] = {}, tasks: Task[] = []) => ({ ...planState(plan), tasks: Object.fromEntries(tasks.map((t) => [t.id, t])) })
const day = (s: ReturnType<typeof state>, schedule = EVERY) => ['10:00', '13:00', '16:00', '19:00'].map((time) => checkinNews(s, schedule, at(time)))

describe('what a check-in has to say', () => {
  it('is nothing while nothing comes up, is late or stuck', () => {
    const items = [item({ title: 'Lesen', day: TODAY }), item({ title: 'Idee' }), item({ title: 'Gym', day: TODAY, part: 'evening' }), item({ title: 'Fertig', day: TODAY, time: '14:00', doneAt: 5 }), item({ title: 'Morgen', day: TOMORROW, time: '14:00' })]
    expect(day(state({ items }, [task({ title: 'Läuft', status: 'running', updatedAt: at('11:00') })]))).toEqual([[], [], [], []])
  })

  it('is an appointment once, right before it starts', () => {
    const training: FeedEvent = { id: 'e', day: TODAY, from: '17:30', to: '18:30', title: 'Training', state: 'normal', kind: 'event' }
    const s = state({ items: [item({ title: 'Zahnarzt', day: TODAY, time: '15:00', fixed: true })], feeds: [feed([training], { id: 'calendar' })] })
    expect(day(s)).toEqual([[], ['15:00: Zahnarzt'], ['17:30: Training'], []])
  })

  it('is once what should be done by now', () => {
    const items = [item({ title: 'Chemie lernen', day: TODAY, time: '11:00', minutes: 90 }), item({ title: 'Müll', day: TODAY, part: 'morning' }), item({ title: 'Referat', day: TODAY, part: 'afternoon' })]
    expect(day(state({ items }))).toEqual([['11:00: Chemie lernen'], ['noch nicht abgehakt: Chemie lernen (11:00)'], ['noch nicht abgehakt: Müll (vormittags)'], ['noch nicht abgehakt: Referat (nachmittags)']])
  })

  it('is a task that got stuck since the last check-in', () => {
    const s = state({}, [task({ title: 'Rechnung', updatedAt: at('12:00') }), task({ title: 'Flüge', status: 'failed', updatedAt: at('20:00', '2026-12-27') }), task({ title: 'Weg', deletedAt: 1, updatedAt: at('12:00') })])
    expect(day(s)).toEqual([['[[Flüge]] ist gescheitert'], ['[[Rechnung]] braucht mich'], [], []])
  })

  it('is at the end of the day what is different tomorrow', () => {
    const s = state({ items: [item({ title: 'Mathe', day: TOMORROW, kind: 'test' })], feeds: [feed([lesson(TOMORROW, '08:00', '08:50', 'Englisch', { state: 'cancelled' }), lesson(TOMORROW, '09:00', '09:50', 'Deutsch')])] })
    expect(day(s)).toEqual([[], [], [], ['morgen ist ein Test: Mathe', 'morgen ist der Stundenplan anders']])
    expect(checkinNews(s, { type: 'daily', time: '18:00', days: [1, 2, 3] }, at('18:05'))).toHaveLength(2)
  })
})

describe('the order of a routine', () => {
  const routine = (over: Partial<Routine>) => ({ id: 'r', title: 'R', prompt: 'Schau nach', schedule: EVERY, ...over }) as Routine
  const s = state({ items: [item({ title: 'Zahnarzt', day: TODAY, time: '15:00', fixed: true })] })

  it('is the one of the human for an own routine and the built-in text otherwise', () => {
    expect(roundPrompt(routine({}), s, 'Alex', at('13:00'))).toBe('Schau nach')
    expect(roundPrompt(routine({ builtin: 'brief' }), s, 'Alex', at('13:00'))).toBe(builtinPrompt('brief', 'Alex'))
  })

  it('names what a check-in is about, and asks without it when the human starts it', () => {
    expect(roundPrompt(routine({ builtin: 'checkin' }), s, 'Alex', at('13:00'))).toBe(`${builtinPrompt('checkin', 'Alex')}\n\nDarum geht es gerade:\n- 15:00: Zahnarzt`)
    expect(roundPrompt(routine({ builtin: 'checkin' }), s, 'Alex', at('10:00'))).toBe(builtinPrompt('checkin', 'Alex'))
  })
})
