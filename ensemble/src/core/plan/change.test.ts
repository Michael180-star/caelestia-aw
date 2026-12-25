import { describe, expect, it } from 'vitest'
import { changePlan } from './change'
import { feed, item, lesson, planState, series } from './testkit'
import { itemsOn, type PlanState } from './view'

const at = (text: string) => new Date(text).getTime()
const NOW = at('2026-12-28T10:00')
const MON = '2026-12-28'
const TUE = '2026-12-29'
const start = planState({
  items: [
    item({ id: 'p1', title: 'Zahnarzt', day: MON, time: '15:00', fixed: true }),
    item({ id: 'p2', title: 'Gym', day: MON, part: 'afternoon' }),
    item({ id: 'p3', title: 'Mathe üben', day: '2026-12-26' }),
    item({ id: 'p4', title: 'Bio: Üben', day: TUE, part: 'afternoon', kind: 'study', by: 'auto', exam: 'x', examDay: '2026-12-31', updatedAt: 1 }),
  ],
  series: [series({ id: 's1', title: 'Training', days: [1, 3], time: '18:00', from: '2026-12-01' })],
  feeds: [feed([lesson(TUE, '08:00', '08:50', 'Mathematik')])],
})
const run = (changes: unknown, s: PlanState = start) => changePlan(s, typeof changes === 'string' ? changes : JSON.stringify(changes), NOW)
const only = (changes: unknown) => run(changes).items[0]

describe('changing the plan', () => {
  it('adds, moves, ticks and removes in one go and says so', () => {
    const { items, text } = run([
      { do: 'add', title: ' Oma  anrufen ', day: TUE, part: 'evening', minutes: 15, note: 'Geburtstag' },
      { do: 'set', id: 'p2', day: '2026-12-30', part: 'evening' },
      { do: 'done', id: 'p3' },
      { do: 'remove', id: 'p4' },
    ])
    expect(items).toMatchObject([
      { title: 'Oma anrufen', day: TUE, part: 'evening', time: null, minutes: 15, note: 'Geburtstag', kind: 'todo', fixed: false, by: 'claude', doneAt: null, createdAt: NOW },
      { id: 'p2', day: '2026-12-30', part: 'evening', by: 'me', updatedAt: NOW },
      { id: 'p3', day: '2026-12-26', doneAt: NOW, tickAt: NOW },
      { id: 'p4', deletedAt: NOW },
    ])
    expect(text).toBe(
      `Geändert:
- neu [${items[0].id}]: Oma anrufen, Di 29.12. abends
- [p2] Gym: jetzt Mi 30.12. abends (vorher Mo 28.12. nachmittags)
- [p3] Mathe üben: erledigt
- [p4] Bio: Üben: gelöscht`,
    )
  })

  it('leaves fixed things alone unless told otherwise', () => {
    for (const change of [{ do: 'set', id: 'p1', day: TUE }, { do: 'set', id: 'p1', time: '16:00' }, { do: 'remove', id: 'p1' }]) {
      const { items, text } = run([change])
      expect(items).toEqual([])
      expect(text).toBe('Nicht geändert:\n- „Zahnarzt“ ist fest. Nur mit "force": true, und nur, wenn der Mensch genau das will.')
    }
    expect(only([{ do: 'set', id: 'p1', day: TUE, force: true }])).toMatchObject({ id: 'p1', day: TUE, time: '15:00', fixed: true })
    expect(only([{ do: 'set', id: 'p1', title: 'Zahnarzt Kontrolle', note: 'e-card' }])).toMatchObject({ title: 'Zahnarzt Kontrolle', note: 'e-card', day: MON })
    expect(only([{ do: 'done', id: 'p1' }])).toMatchObject({ doneAt: NOW })
  })

  it('school cannot be changed, unknown ids and past days are refused', () => {
    expect(run([{ do: 'remove', id: `${TUE}-08:00-Mathematik` }]).text).toContain('kommt aus dem Stundenplan oder Kalender und lässt sich hier nicht ändern')
    expect(run([{ do: 'set', id: 'p99', day: TUE }]).text).toContain('[p99] gibt es nicht (mehr)')
    expect(run([{ do: 'add', title: 'Alt', day: '2026-12-27' }]).text).toContain('„Alt“: 2026-12-27 ist schon vorbei')
    expect(run([{ do: 'set', id: 'p2', day: '2026-12-27' }]).items).toEqual([])
  })

  it('names what is wrong with a value and still does the rest', () => {
    const { items, text } = run([{ do: 'add', title: 'A', day: '2026-02-30' }, { do: 'add', title: 'B', time: '25:00' }, { do: 'add', title: 'C', part: 'nachts' }, { do: 'add', title: 'D', minutes: 0 }, { do: 'add' }, { do: 'fly', id: 'p2' }, { do: 'set', id: 'p2' }, 'x', { do: 'add', title: 'E' }])
    expect(items).toMatchObject([{ title: 'E', day: null }])
    expect(text).toContain('neu [' + items[0].id + ']: E, ohne Tag')
    for (const part of ['„A“: day muss ein Datum wie 2026-12-29 oder null sein', '„B“: time muss eine Uhrzeit wie 15:00 oder null sein', '„C“: part muss morning, afternoon, evening oder null sein', '„D“: minutes muss zwischen 1 und 1440 liegen', 'title fehlt', '„Gym“: do muss add, set, done, open oder remove sein', '„Gym“: keine neuen Werte', 'keine Änderung']) expect(text).toContain(part)
  })

  it('reads only a JSON list', () => {
    expect(run('Gym auf Dienstag').text).toMatch(/^Fehler: changes muss eine JSON-Liste sein/)
    expect(run('[]').text).toMatch(/^Fehler: changes ist leer/)
    expect(run({ do: 'done', id: 'p2' }).items).toMatchObject([{ id: 'p2', doneAt: NOW }])
  })

  it('a time replaces the part of the day and the other way round', () => {
    expect(only([{ do: 'set', id: 'p2', time: '7:30' }])).toMatchObject({ time: '07:30', part: null, fixed: false })
    expect(only([{ do: 'set', id: 'p1', part: 'evening', force: true }])).toMatchObject({ time: null, part: 'evening' })
  })

  it('something new with a time is fixed, unless Claude picked the time itself', () => {
    expect(only([{ do: 'add', title: 'Arzt', day: TUE, time: '09:00' }])).toMatchObject({ time: '09:00', fixed: true })
    expect(only([{ do: 'add', title: 'Laufen', day: TUE, time: '18:00', fixed: false }])).toMatchObject({ time: '18:00', fixed: false })
  })

  it('remembers the missed day, and a study block it moved is no longer automatic', () => {
    expect(only([{ do: 'set', id: 'p3', day: TUE }])).toMatchObject({ day: TUE, slips: ['2026-12-26'] })
    expect(only([{ do: 'set', id: 'p4', day: '2026-12-30' }])).toMatchObject({ by: 'claude', exam: 'x' })
  })

  it('does not enter the same thing twice', () => {
    const { items, text } = run([{ do: 'add', title: 'gym', day: MON }, { do: 'add', title: 'Kino', day: TUE }, { do: 'add', title: 'Kino', day: TUE }])
    expect(items).toMatchObject([{ title: 'Kino' }])
    expect(text).toContain('„gym“ steht am Mo 28.12. schon im Plan [p2]')
    expect(text).toContain(`„Kino“ steht am Di 29.12. schon im Plan [${items[0].id}]`)
  })

  it('works with weekly things and with single days of them', () => {
    const made = run([{ do: 'add', title: 'Gitarre', repeat: '2,4', time: '17:00', until: '2027-06-30' }])
    expect(made.series).toMatchObject([{ title: 'Gitarre', days: [2, 4], time: '17:00', from: MON, until: '2027-06-30', by: 'claude', fixed: true }])
    expect(made.text).toContain('Gitarre, jeden Di, Do 17:00, bis 30.06.2027')
    expect(run([{ do: 'set', id: 's1', repeat: [2, 7], time: '19:00' }]).series).toMatchObject([{ id: 's1', days: [0, 2], time: '19:00' }])
    const one = run([{ do: 'set', id: `s1@${MON}`, day: TUE }])
    expect(one).toMatchObject({ series: [], items: [{ id: `s1@${MON}`, series: 's1', day: TUE }] })
    expect(run([{ do: 'set', id: 's1', day: TUE }]).text).toContain('„Training“ gilt jede Woche. Nimm repeat, oder für einen einzelnen Tag die Kennung s1@JJJJ-MM-TT')
    expect(run([{ do: 'done', id: 's1' }]).text).toContain('Nimm die Kennung s1@JJJJ-MM-TT')
    expect(run([{ do: 'set', id: 'p2', repeat: '1' }]).text).toContain('„Gym“: repeat geht nur bei add und bei Einträgen, die jede Woche gelten')
  })

  it('ending a weekly thing takes its coming days along, the past stays', () => {
    const touched = item({ id: 's1@2026-12-30', title: 'Training', series: 's1', day: '2026-12-31' })
    const past = item({ id: 's1@2026-12-23', title: 'Training', series: 's1', day: '2026-12-23', doneAt: 5 })
    const s = { ...start, plan: { ...start.plan, [touched.id]: touched, [past.id]: past } }
    const { series: ended, items } = run([{ do: 'remove', id: 's1' }], s)
    expect(ended).toMatchObject([{ id: 's1', until: '2026-12-27' }])
    expect(items).toMatchObject([{ id: touched.id, deletedAt: NOW }])
    expect(itemsOn({ ...s, series: { s1: ended[0] } }, '2027-01-04')).toEqual([])
  })

  it('the same list twice changes nothing the second time', () => {
    const list = [{ do: 'add', title: 'Kino', day: TUE }, { do: 'set', id: 'p2', day: TUE }, { do: 'done', id: 'p3' }]
    const first = run(list)
    const s = { ...start, plan: { ...start.plan, ...Object.fromEntries(first.items.map((i) => [i.id, i])) } }
    expect(run(list, s).items).toEqual([])
  })

  it('never does more than sixty things at once', () => {
    const many = Array.from({ length: 70 }, (_, n) => ({ do: 'add', title: `T${n}` }))
    expect(run(many)).toMatchObject({ items: [], text: expect.stringMatching(/^Fehler: höchstens 60 Änderungen/) })
  })
})
