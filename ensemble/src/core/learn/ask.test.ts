import { beforeEach, describe, expect, it } from 'vitest'
import { patchSettings, setThreadSession, upsertThread } from '../actions'
import { initialState, store } from '../store'
import { addSubject } from './actions'
import { explainRequest, followRequest, gradeRequest, learnThread, readGrades } from './ask'
import { readSet } from './format'
import { judge, turnOf, type Given } from './turn'
import type { StudySet } from './types'

const TEXT = `# Säuren
Fach: AC

## A

### Rechnen #aaaa
Wie viel Mol sind in <V> mL mit 0,1 mol/L?
V = 20 | 20
= V / 1000 * 0.1 [mol]
1. Liter ausrechnen
2. Mal Konzentration
Probe: V = 20 -> 0.002

### Wahl #bbbb
Was ist sauer?
+ Essig
- Seife
> Essig gibt Protonen ab.

### Erklären #cccc
Warum schmeckt Zitrone sauer?
- Zitronensäure ist drin
- Sie gibt Protonen ab
= Weil Zitronensäure Protonen abgibt.

### Karte #dddd
Was gibt eine Säure ab?
= Ein Proton

### Lücke #eeee
Eine **Säure** gibt ein [[Proton|H+]] ab.
> Merke: **H+**

### Gleichung #ffff
Eisen rostet.
4 Fe + 3 O2 -> 2 Fe2O3`

const set: StudySet = { ...readSet(TEXT).set, id: 'l1', subject: 'f1', createdAt: 1, updatedAt: 1 }
const turn = (task: string, form: 'plain' | 'flip' = 'plain') => turnOf(set, { set: 'l1', task, seed: 1, form, again: false })!
const asked = (task: string, given: Given, form: 'plain' | 'flip' = 'plain') => ({ turn: turn(task, form), given, verdict: judge(turn(task, form), given) })

describe('asking for more about a question', () => {
  it('shows question, solution and own answer in the chat and tells Claude the rest', () => {
    const { text, how } = explainRequest(asked('aaaa', { type: 'calc', text: '2' }), 'de')
    expect(text).toBe('Erklär mir bitte genauer diese Frage aus „Säuren“:\n\nWie viel Mol sind in 20 mL mit 0,1 mol/L?\n\nRichtig ist: 0,002 mol\nMeine Antwort: 2 mol')
    expect(how).toContain('Im Lernset steht dazu:\n- Liter ausrechnen\n- Mal Konzentration')
    expect(how).toContain('höchstens 120 Wörter')
  })

  it('leaves out an answer that was right, missing or only turned over', () => {
    const right = turn('bbbb').play
    const pick = right.type === 'pick' ? right.options.findIndex((o) => o.right) : 0
    const text = (...input: Parameters<typeof asked>) => explainRequest(asked(...input), 'de').text
    expect(text('bbbb', { type: 'pick', picks: [pick] })).not.toContain('Meine Antwort')
    expect(text('bbbb', { type: 'pick', picks: [] })).not.toContain('Meine Antwort')
    expect(text('dddd', { type: 'flip', rate: 1 }, 'flip')).not.toContain('Meine Antwort')
    expect(text('bbbb', { type: 'pick', picks: [1 - pick] })).toContain('Meine Antwort: Seife')
  })

  it('shows gaps as gaps and leaves out signs for bold text', () => {
    const { text, how } = explainRequest(asked('eeee', { type: 'gaps', texts: ['Elektron'] }), 'de')
    expect(text).toContain('\n\nEine Säure gibt ein ___ ab.\n\nRichtig ist: Eine Säure gibt ein Proton ab.\nMeine Antwort: Eine Säure gibt ein Elektron ab.')
    expect(how).toContain('Im Lernset steht dazu: Merke: **H+**')
    expect(followRequest(turn('eeee'), 'Warum **das**?', 'de').text).toBe('Zur Frage „Eine Säure gibt ein ___ ab.“: Warum **das**?')
    expect(explainRequest(asked('ffff', { type: 'balance', texts: ['', '', ''] }), 'de').text).not.toContain('Meine Antwort')
  })

  it('asks in English too', () => {
    const { text, how } = explainRequest(asked('bbbb', { type: 'pick', picks: [] }), 'en')
    expect(text).toContain('The answer: Essig')
    expect(how).toContain('at most 120 words')
  })

  it('says which question a follow-up is about', () => {
    expect(followRequest(turn('dddd'), ' Und bei Basen? ', 'de')).toEqual({ text: 'Zur Frage „Was gibt eine Säure ab?“: Und bei Basen?' })
  })
})

describe('letting Claude mark explanations', () => {
  const answer = (text: string) => ({ turn: turn('cccc'), given: { type: 'explain', text, had: [false, false] } as Given })

  it('numbers the questions and their points', () => {
    const { text, how } = gradeRequest([answer('Zitronensäure'), answer(' Protonen ')], 'de')
    expect(text).toBe('Prüf bitte meine 2 Antworten zu „Säuren“.\n\nFrage 1: Warum schmeckt Zitrone sauer?\nMeine Antwort: Zitronensäure\n\nFrage 2: Warum schmeckt Zitrone sauer?\nMeine Antwort: Protonen')
    expect(how).toContain('Stichpunkte zu Frage 2:\n1. Zitronensäure ist drin\n2. Sie gibt Protonen ab\nMusterantwort: Weil Zitronensäure Protonen abgibt.')
    expect(how).toContain('„Frage 1: Punkte 1, 3“')
    expect(gradeRequest([answer('x')], 'de').text).toContain('Prüf bitte meine Antwort zu „Säuren“.')
    expect(gradeRequest([answer('x')], 'en').how).toContain('Question 1: Points 1, 3')
  })

  it('reads the marks and what is said about them', () => {
    const text = 'Gerne!\n\n**Frage 1:** Punkte 1, 3\nGut erklärt. Punkt 2 fehlt.\n\nFrage 2: Punkte keine\nHier fehlt alles.\nSchau es dir noch einmal an.'
    expect(readGrades(text, [3, 2])).toEqual([
      { had: [true, false, true], text: 'Gut erklärt. Punkt 2 fehlt.' },
      { had: [false, false], text: 'Hier fehlt alles.\nSchau es dir noch einmal an.' },
    ])
  })

  it('takes what models write instead', () => {
    const had = (line: string, n = 3) => readGrades(line, [n])[0]?.had
    expect(had('Frage 1: Punkte 1 und 2')).toEqual([true, true, false])
    expect(had('- **Frage 1: Punkte 1–3**')).toEqual([true, true, true])
    expect(had('Frage 1: Punkte alle')).toEqual([true, true, true])
    expect(had('Frage 1: Punkt 2.')).toEqual([false, true, false])
    expect(had('Question 1: Points 2, 7')).toEqual([false, true, false])
    expect(had('Question 1: Points none')).toEqual([false, false, false])
    expect(had('### Frage 1: Punkte 3')).toEqual([false, false, true])
  })

  it('does not guess', () => {
    expect(readGrades('Das passt so.', [2])).toEqual([null])
    expect(readGrades('Frage 2: Punkte 1', [2, 2])).toEqual([null, { had: [true, false], text: '' }])
    expect(readGrades('Frage 1: gut gemacht', [2])).toEqual([null])
    expect(readGrades('Frage 9: Punkte 1', [2])).toEqual([null])
  })
})

describe('the channel of a subject', () => {
  beforeEach(() => {
    store.set({ ...initialState(), ready: true })
    patchSettings({ language: 'de' })
  })

  it('is made once, may be renamed and comes back after it was deleted', () => {
    const { id } = addSubject('AC')
    const first = learnThread(id)!
    expect(store.get().threads[first]).toMatchObject({ kind: 'channel', title: 'Lernen: AC' })
    upsertThread({ ...store.get().threads[first], title: 'Chemie' })
    expect(learnThread(id)).toBe(first)
    upsertThread({ ...store.get().threads[first], deletedAt: 5 })
    const second = learnThread(id)!
    expect(second).not.toBe(first)
    expect(learnThread(id)).toBe(second)
    expect(learnThread('weg')).toBeNull()
  })

  it('starts a fresh conversation after a break instead of reading everything again', () => {
    const { id } = addSubject('AC')
    const thread = learnThread(id, 1000)!
    setThreadSession(thread, 'local', { sessionId: 's1', accountId: 'a1', seenAt: 1000 })
    learnThread(id, 1000 + 50 * 60_000)
    expect(store.get().threads[thread].sessions.local?.sessionId).toBe('s1')
    learnThread(id, 1000 + 61 * 60_000)
    expect(store.get().threads[thread].sessions).toEqual({})
  })
})
