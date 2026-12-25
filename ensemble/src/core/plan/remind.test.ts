import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../defaults'
import { reminder, reminderDue } from './remind'
import { feed, item, lesson, planState, series } from './testkit'

const today = '2026-12-14'
const at = (time: string, day = today) => new Date(`${day}T${time}:00`).getTime()
const settings = defaultSettings('de')
const text = { open: 'Noch {left}, dann {n} Tage', start: 'Noch {left}, dann geht es los' }
const done = at('16:00')

describe('the evening reminder', () => {
  it('is due from the chosen time until the quiet hours or midnight', () => {
    const due = (time: string, over = {}) => reminderDue({ ...settings, ...over }, at(time))
    expect(['18:59', '19:00', '21:59', '22:00', '00:10'].map((time) => due(time))).toEqual([false, true, true, false, false])
    expect(due('20:29', { planRemindAt: '20:30' })).toBe(false)
    expect(due('20:30', { planRemindAt: '20:30' })).toBe(true)
    expect(due('23:50', { quietFrom: '00:00', quietTo: '00:00' })).toBe(true)
    expect(due('19:30', { notify: { ...settings.notify, plan: false } })).toBe(false)
  })

  it('names what is still open today, in the order of the day', () => {
    const s = planState({
      items: [
        item({ title: 'Oma anrufen', day: today }),
        item({ title: 'Kino', day: today, time: '20:00' }),
        item({ title: 'Mathe HÜ', day: today, doneAt: done }),
        item({ title: 'Physik Test', day: today, kind: 'test' }),
        item({ title: 'Gestern', day: '2026-12-13' }),
        item({ title: 'Irgendwann' }),
        item({ title: 'Weg', day: today, deletedAt: done }),
      ],
      series: [series({ title: 'Müll', days: [1], part: 'evening' }), series({ title: 'Training', days: [2] })],
      feeds: [feed([lesson(today, '08:00', '08:50', 'Mathematik')])],
    })
    expect(reminder(s, at('19:00'), text)).toEqual({ title: 'Noch 3, dann geht es los', body: 'Müll, Kino, Oma anrufen' })
  })

  it('says what the streak would be', () => {
    const s = planState({ items: [item({ title: 'Gym', day: today })], streak: { '2026-12-12': 'kept', '2026-12-13': 'kept' } })
    expect(reminder(s, at('19:00'), text)).toEqual({ title: 'Noch 1, dann 3 Tage', body: 'Gym' })
  })

  it('keeps long lists short', () => {
    const s = planState({ items: ['A', 'B', 'C', 'D', 'E'].map((title) => item({ title, day: today })) })
    expect(reminder(s, at('19:00'), text)).toEqual({ title: 'Noch 5, dann geht es los', body: 'A, B, C …' })
  })

  it('has nothing to say when all is done or nothing was planned', () => {
    expect(reminder(planState({ items: [item({ title: 'Gym', day: today, doneAt: done })] }), at('19:00'), text)).toBeNull()
    expect(reminder(planState(), at('19:00'), text)).toBeNull()
  })
})
