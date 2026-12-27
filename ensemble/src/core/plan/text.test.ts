import { describe, expect, it } from 'vitest'
import { feed, item, lesson, planState, series } from './testkit'
import { planText } from './text'

const at = (text: string) => new Date(text).getTime()
const NOW = at('2026-12-28T10:00')
const MON = '2026-12-28'
const TUE = '2026-12-29'

const full = planState({
  items: [
    item({ id: 'p1', title: 'Zahnarzt', day: MON, time: '15:00', minutes: 60, fixed: true }),
    item({ id: 'p2', title: 'Vokabeln', day: MON, part: 'afternoon', minutes: 45, doneAt: at('2026-12-28T09:00') }),
    item({ id: 'p3', title: 'Müll rausbringen', day: MON, note: 'auch\nPapier' }),
    item({ id: 'p4', title: 'Zimmer streichen', minutes: 90 }),
    item({ id: 'p5', title: 'Mathe üben', day: '2026-12-26', slips: ['2026-12-25'] }),
    item({ id: 'p6', title: 'Bio-Test', day: TUE, kind: 'test' }),
    item({ id: 'p7', title: 'Bio: Üben', day: TUE, part: 'evening', minutes: 45, kind: 'study', by: 'auto', exam: 'p6', examDay: TUE }),
    item({ id: 'p8', title: 'Test Latein', day: '2027-01-20', kind: 'test' }),
  ],
  series: [
    series({ id: 's1', title: 'Training', days: [1, 3], time: '18:00', minutes: 60, fixed: true, from: '2026-12-01' }),
    series({ id: 's2', title: 'Zeitung', days: [0, 1, 2, 3, 4, 5, 6], from: '2027-01-02', until: '2027-02-01' }),
    series({ id: 's3', title: 'vorbei', days: [1], from: '2026-01-01', until: '2026-12-01' }),
  ],
  feeds: [
    feed(
      [
        lesson(MON, '08:00', '08:50', 'Mathematik'),
        lesson(MON, '08:55', '09:45', 'Mathematik'),
        lesson(MON, '09:50', '10:40', 'Deutsch', { state: 'changed', note: 'Raum 12' }),
        lesson(MON, '10:45', '11:35', 'Sport', { state: 'cancelled' }),
        lesson(TUE, '08:00', '08:50', 'Sport', { state: 'cancelled' }),
        { ...lesson('2027-01-04', '09:45', '10:35', 'Mathematik'), id: 'untis:exam-1', kind: 'exam', note: 'Schularbeit' },
      ],
      { holidays: [{ name: 'Weihnachtsferien', from: '2026-12-30', to: '2027-01-02' }], fetchedAt: at('2026-12-28T08:00') },
    ),
    feed([{ id: 'c1', day: MON, from: '19:30', to: '21:00', title: 'Chor', place: 'Pfarrsaal', state: 'normal', kind: 'event' }], { id: 'calendar', name: 'Privat', fetchedAt: at('2026-12-28T08:00') }),
  ],
  streak: { '2026-12-24': 'kept', '2026-12-25': 'kept' },
})

describe('the plan as text', () => {
  it('reads like a day, with an id for everything that can be changed', () => {
    expect(planText(full, NOW, { days: 3 })).toBe(
      `Jetzt ist Mo 28.12.2026, 10:00. In eckigen Klammern steht die Kennung für change_plan.

Mo 28.12. (heute):
- Schule 08:00–10:40: Mathematik, Deutsch (geändert: Raum 12); entfällt: Sport
- [p2] nachmittags: Vokabeln (45 min, erledigt)
- [p1] 15:00: Zahnarzt (60 min, fest)
- [s1@2026-12-28] 18:00: Training (60 min, fest)
- 19:30–21:00: Chor (Pfarrsaal, aus dem Kalender)
- [p3] Müll rausbringen (Notiz: auch Papier)
Di 29.12.:
- Schule entfällt: Sport
- [p6] Test: Bio-Test
- [p7] abends: Bio: Üben (45 min, Lernblock)
Mi 30.12. (Weihnachtsferien):
- [s1@2026-12-30] 18:00: Training (60 min, fest)

Danach:
- Mo 04.01. Test: Mathematik (Schularbeit, 09:45)
- Mi 20.01. [p8] Test: Test Latein

Ohne Tag:
- [p4] Zimmer streichen (90 min)

Liegengeblieben:
- [p5] Mathe üben (von Sa 26.12., schon 1-mal verschoben)

Jede Woche:
- [s1] Training: Mo, Mi 18:00 (60 min, fest)
- [s2] Zeitung: täglich (ab 02.01., bis 01.02.)

Streak: 2 Tage, heute 1 von 4 erledigt.`,
    )
  })

  it('stays short when nothing is planned and says what is missing', () => {
    expect(planText(planState(), NOW, {})).toBe(
      `Jetzt ist Mo 28.12.2026, 10:00. In eckigen Klammern steht die Kennung für change_plan.

Mo 28.12. (heute) bis So 03.01.: nichts eingetragen

Der Stundenplan ist nicht verbunden (Tagesplan, Zahnrad, WebUntis).
Streak: 0 Tage.`,
    )
  })

  it('has room for how learning is going', () => {
    const lines = ['AC: bereit zu 40 %, 3 fällig, 0 neu, Test am Mi 20.01.', 'Bio: bereit zu 0 %, 0 fällig, 8 neu']
    expect(planText(full, NOW, {}, lines)).toContain(`\n\nLernen:\n- ${lines[0]}\n- ${lines[1]}\n\nStreak: `)
  })

  it('starts at another day and keeps to four weeks', () => {
    expect(planText(full, NOW, { days: 1, from: '2027-01-20' })).toContain('\nMi 20.01.:\n- [p8] Test: Test Latein\n')
    expect(planText(full, NOW, { days: 400 })).toContain('So 24.01.')
    expect(planText(full, NOW, { days: 400 })).not.toContain('Mo 25.01.')
    expect(planText(full, NOW, { days: 'viel', from: 'morgen' })).toContain('Mo 28.12. (heute)')
  })

  it('says when the timetable is old', () => {
    const s = { ...full, feeds: { untis: { ...full.feeds.untis, fetchedAt: at('2026-12-24T08:00') } } }
    expect(planText(s, NOW, {})).toContain('Der Stundenplan ist vom 24.12. und seither nicht aktualisiert.')
  })
})
