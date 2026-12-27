import { describe, expect, it } from 'vitest'
import { initialState, type State } from '../store'
import type { PlanItem } from '../types'
import { readSet } from './format'
import type { Review } from './recall'
import { guideText, learningText, learnLines, savedText } from './text'
import type { Card, Exercise, StudySet, StudySubject } from './types'

const DAY = 86_400_000
const NOW = new Date(2026, 0, 12, 16, 5).getTime()
const rev = (patch: Partial<Review> = {}): Review => ({ s: 10, d: 5, last: NOW, reps: 3, lapses: 0, hits: 3, ...patch })
const card = (id: string, topic = 'Grundlagen'): Card => ({ id, topic, kind: 'card', ask: `Frage ${id}?`, answer: `Antwort ${id}` })
const set = (id: string, subject: string, title: string, tasks: Exercise[], patch: Partial<StudySet> = {}): StudySet => ({ id, subject, title, sources: [], sheet: '', tasks, createdAt: NOW - 5 * DAY, updatedAt: NOW, ...patch })
const subject = (id: string, name: string, patch: Partial<StudySubject> = {}): StudySubject => ({ id, name, createdAt: 1, updatedAt: 1, ...patch })
const test = (id: string, day: string, title: string): PlanItem => ({ id, day, title, kind: 'test', by: 'me', doneAt: null, createdAt: 1, updatedAt: 1 }) as PlanItem
const byId = <T extends { id: string }>(...list: T[]) => Object.fromEntries(list.map((x) => [x.id, x]))

const s: State = {
  ...initialState(),
  subjects: byId(subject('f1', 'AC', { long: 'Anorganische Chemie' }), subject('f2', 'Bio')),
  sets: byId(set('l1', 'f1', 'Säuren und Basen', [card('aaaa'), card('bbbb'), card('cccc', 'Rechnen'), card('dddd', 'Rechnen')], { sources: ['03 Säuren.pdf'], sheet: 'Kurz.', reported: { bbbb: 'Lösung stimmt nicht' } })),
  reviews: { l1: { aaaa: rev(), bbbb: rev({ hits: 0, lapses: 2 }) } },
  plan: byId(test('p1', '2026-01-20', 'AC-Test'), test('p2', '2026-01-23', 'Mathe Test')),
}

describe('what the model sees of learning', () => {
  it('gives subjects, sets, levels, weak spots, reports and exams without a set', () => {
    const text = learningText(s, NOW, {})
    expect(text).toContain('AC (Anorganische Chemie), Test am Di 20.01.: bereit zu ')
    expect(text).toMatch(/- \[l1\] Säuren und Basen: 4 Aufgaben, 2 schon geübt, 0 fällig, bereit zu \d+ %/)
    expect(text).toContain('Abschnitte: Grundlagen (2), Rechnen (2)')
    expect(text).toContain('Quellen: 03 Säuren.pdf')
    expect(text).toContain('Schwach: „Frage bbbb?“')
    expect(text).toContain('Gemeldet: #bbbb „Frage bbbb?“ (Lösung stimmt nicht)')
    expect(text).toContain('Bio: noch kein Lernset')
    expect(text).toMatch(/Tests ohne Lernset:\n- Fr 23\.01\.: Mathe Test$/)
  })

  it('knows where the material is and who can fetch it', () => {
    const folder = { host: 'testschule.sharepoint.com', web: '/sites/ac', path: '/sites/ac/Dokumente', name: '2A Chemie', seen: [] }
    const text = learningText({ ...s, subjects: byId({ ...s.subjects.f2, folder }) }, NOW, {})
    expect(text).toContain('Bio: noch kein Lernset\nStoff: Teams-Ordner „2A Chemie“, holen kann ihn Claude am PC mit study_material')
  })

  it('says so when there is nothing yet', () => {
    expect(learningText(initialState(), NOW, {})).toContain('Noch keine Lernsets.')
  })

  it('gives one set in the format, with ids, so it can be changed and saved again', () => {
    const text = learningText(s, NOW, { set: 'l1' })
    const fence = /````lernset\n([\s\S]*?)\n````/.exec(text)![1]
    expect(readSet(fence)).toMatchObject({ problems: [], set: { subject: 'AC', title: 'Säuren und Basen', tasks: s.sets.l1.tasks } })
    expect(text).toMatch(/#aaaa: sicher zu 100 %/)
    expect(text).toContain('#bbbb: sitzt noch nicht, 2-mal falsch')
    expect(text).toContain('Gemeldet:\n- #bbbb: Lösung stimmt nicht')
    expect(learningText(s, NOW, { set: 'weg' })).toMatch(/^Fehler: Das Lernset weg gibt es nicht/)
  })

  it('has a short version for the plan', () => {
    const lines = learnLines(s, NOW)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^AC: bereit zu \d+ %, 0 fällig, 2 neu, Test am Di 20\.01\.$/)
    expect(learnLines(initialState(), NOW)).toEqual([])
  })
})

describe('the guide', () => {
  it('comes with the wishes and the subjects', () => {
    expect(guideText('# LERNEN.md\n', s, '# Lernen\n- Kurze Sätze (2026-01-02)\n')).toBe('# LERNEN.md\n\n## Eigene Wünsche deines Menschen (gehen vor)\n\n- Kurze Sätze (2026-01-02)\n\nFächer in Ensemble: AC (Anorganische Chemie), Bio')
    expect(guideText('# LERNEN.md\n', initialState(), '')).toBe('# LERNEN.md')
  })
})

describe('the answer to saving', () => {
  const saved = { set: s.sets.l1, added: 3, changed: 1, kept: 0, removed: 0 }

  it('counts, and names what has to be fixed', () => {
    expect(savedText('AC', saved, [])).toBe('Lernset „Säuren und Basen“ (AC) gespeichert, Kennung l1: 3 neu, 1 geändert, jetzt 4 Aufgaben. Es liegt unter „Lernen“, nenn es deinem Menschen als [[Säuren und Basen]].')
    const text = savedText('AC', saved, [{ line: 12, n: 4, kind: 'Rechnen', text: 'Die Probe fehlt.' }, { line: 1, n: null, kind: '', text: 'Merkblatt: Ein $ ist nicht geschlossen.' }])
    expect(text).toContain('Bessere nur diese aus und speichere noch einmal.')
    expect(text).toMatch(/Nicht übernommen:\n- Aufgabe 4 \(Rechnen, Zeile 12\): Die Probe fehlt\.\n- Merkblatt: Ein \$ ist nicht geschlossen\.$/)
  })
})
