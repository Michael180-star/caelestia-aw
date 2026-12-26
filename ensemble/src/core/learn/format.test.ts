import { describe, expect, it } from 'vitest'
import { coefficientsOf, draw, fill, printExercise, printSet, readExercise, readSet, solve } from './format'
import type { Calc, Exercise } from './types'

const HEAD = '# Säuren und Basen\nFach: AC\nQuellen: 03 Säuren.pdf; 04 pH-Wert.pptx\n'
const set = (body: string) => readSet(`${HEAD}\n## Grundlagen\n\n${body}`)
const one = (body: string): Exercise => {
  const { set: draft, problems } = set(body)
  expect(problems).toEqual([])
  expect(draft.tasks).toHaveLength(1)
  return draft.tasks[0]
}
const wrong = (body: string) => {
  const { set: draft, problems } = set(body)
  expect(draft.tasks).toEqual([])
  expect(problems).toHaveLength(1)
  return problems[0].text
}

const CALC = `### Rechnen schwer #k3f9
<V> mL Salzsäure mit $c = <c>$ mol/L werden auf <V2> mL verdünnt. Welche Konzentration hat die Lösung?
V = 10..50 (5)
c = 0,1..1 (0,1)
V2 = 100 | 250 | 500
= c * V / V2 [mol/L] ± 2 %
1. Die Stoffmenge bleibt gleich: $c_1 V_1 = c_2 V_2$
2. $c_2 = \\frac{<c> \\cdot <V>}{<V2>} = <ergebnis>$ mol/L
? c * V2 / V :: Du hast die Volumina vertauscht.
Probe: V = 25, c = 0,4, V2 = 100 -> 0,1
> Beim Verdünnen kommt nur Wasser dazu.
Quelle: 04 pH-Wert.pptx, Folie 12`

describe('the frame of a set', () => {
  it('reads title, subject, sources, sheet and topics', () => {
    const { set: draft, problems } = readSet(`${HEAD}\n## Merkblatt\nEin Satz.\n\n### Stark\n- $\\ce{HCl}$\n\n## Säurestärke\n\n### Karte\nWas ist pH?\n= $-\\lg c$\n\n## Salze\n\n### Karte\nWas ist NaCl?\n= Kochsalz\n`)
    expect(problems).toEqual([])
    expect(draft).toMatchObject({ title: 'Säuren und Basen', subject: 'AC', sources: ['03 Säuren.pdf', '04 pH-Wert.pptx'], sheet: 'Ein Satz.\n\n### Stark\n- $\\ce{HCl}$' })
    expect(draft.tasks.map((t) => t.topic)).toEqual(['Säurestärke', 'Salze'])
  })

  it('survives a code fence, Windows line ends, rules and chatter around it', () => {
    const text = `Hier ist das Lernset:\r\n\r\n\`\`\`markdown\r\n${HEAD.replace(/\n/g, '\r\n')}\r\n## A\r\n\r\n### Karte\r\nFrage?\r\n= Antwort\r\n\r\n---\r\n\r\n### 2. Karte (leicht)\r\nNoch eine?\r\n= Ja\r\n\`\`\`\r\nViel Erfolg!`
    const { set: draft, problems } = readSet(text)
    expect(problems).toEqual([])
    expect(draft.tasks).toMatchObject([{ ask: 'Frage?', answer: 'Antwort' }, { ask: 'Noch eine?', answer: 'Ja', level: 1 }])
  })

  it('names what is missing', () => {
    expect(readSet('nur Text').problems.map((p) => p.text)).toEqual([expect.stringContaining('# Titel'), expect.stringContaining('Fach:'), expect.stringContaining('keine Aufgabe')])
    expect(readSet(`${HEAD}\n## Merkblatt\nNur Text`).problems).toMatchObject([{ n: null, text: expect.stringContaining('keine Aufgabe') }])
  })

  it('keeps the good ones and says number, kind and line of the bad ones', () => {
    const { set: draft, problems } = set('### Karte\nFrage?\n= Antwort\n\n### Karte\nOhne Antwort\n\n### Quiz\nWas?\n\n### Karte\nZweite?\n= Ja')
    expect(draft.tasks).toHaveLength(2)
    expect(problems).toMatchObject([
      { n: 2, kind: 'Karte', line: 11, text: expect.stringContaining('=') },
      { n: 3, kind: 'Quiz', line: 14, text: expect.stringContaining('Wahl') },
    ])
  })

  it('refuses the same question twice', () => {
    const { set: draft, problems } = set('### Karte\nFrage?\n= A\n\n### Karte\nFrage?\n= A')
    expect(draft.tasks).toHaveLength(1)
    expect(problems[0].text).toContain('doppelt')
  })
})

describe('kinds', () => {
  it('Karte', () => {
    expect(one('### Karte leicht #ab12\nWelche Ladung hat Sulfat?\n= $\\ce{SO4^2-}$\nzweifach negativ\nGruppe: Ionen\n> Merke: -at hat Sauerstoff.\nTipp: Vier O.\nQuelle: Folie 3')).toEqual({
      id: 'ab12', kind: 'card', topic: 'Grundlagen', level: 1, ask: 'Welche Ladung hat Sulfat?', answer: '$\\ce{SO4^2-}$\nzweifach negativ', group: 'Ionen',
      why: 'Merke: -at hat Sauerstoff.', hint: 'Vier O.', source: 'Folie 3',
    })
    expect(wrong('### Karte\nFrage?')).toContain('=')
    expect(wrong('### Karte\n= Antwort')).toContain('Frage')
  })

  it('Wahl', () => {
    expect(one('### Wahl\nWas ist stark?\n- $\\ce{HF}$ :: schwach\n+ $\\ce{HCl}$\n- [x] $\\ce{HNO3}$\n- [ ] Wasser')).toMatchObject({
      kind: 'choice',
      options: [{ text: '$\\ce{HF}$', right: false, why: 'schwach' }, { text: '$\\ce{HCl}$', right: true }, { text: '$\\ce{HNO3}$', right: true }, { text: 'Wasser', right: false }],
    })
    expect(wrong('### Wahl\nFrage?\n- a\n- b')).toContain('richtig')
    expect(wrong('### Wahl\nFrage?\n+ a')).toContain('falsch')
    expect(wrong('### Wahl\nFrage?\n+ a\n- a')).toContain('doppelt')
  })

  it('Lücke', () => {
    expect(one('### Lücke\nBei pH 7 ist die Lösung [[neutral]], bei pH 3 [[sauer|acid]].\nFalsch: basisch; salzig')).toMatchObject({ kind: 'gap', ask: 'Bei pH 7 ist die Lösung [[neutral]], bei pH 3 [[sauer|acid]].', wrong: ['basisch', 'salzig'] })
    expect(wrong('### Lücke\nOhne Lücke')).toContain('[[')
    expect(wrong('### Lücke\nMit [[]] leer')).toContain('leer')
    expect(wrong('### Lücke\nEin [[neutral]] Wort\nFalsch: Neutral; x')).toContain('Falsch')
  })

  it('Paare', () => {
    expect(one('### Paare\nOrdne zu.\n- Salpetersäure :: $\\ce{HNO3}$\n- Phosphorsäure :: $\\ce{H3PO4}$\n- Kohlensäure :: $\\ce{H2CO3}$')).toMatchObject({ kind: 'pairs', pairs: [['Salpetersäure', '$\\ce{HNO3}$'], ['Phosphorsäure', '$\\ce{H3PO4}$'], ['Kohlensäure', '$\\ce{H2CO3}$']] })
    expect(wrong('### Paare\nOrdne zu.\n- a :: b\n- c :: d')).toContain('drei')
    expect(wrong('### Paare\nOrdne zu.\n- a :: b\n- c :: b\n- d :: e')).toContain('doppelt')
    expect(wrong('### Paare\nOrdne zu.\n- a :: b\n- c\n- d :: e')).toContain('::')
  })

  it('Sortieren', () => {
    expect(one('### Sortieren\nStark oder schwach?\n- stark :: $\\ce{HCl}$; $\\ce{HNO3}$\n- schwach :: $f(a;b)$; $\\ce{HF}$')).toMatchObject({ kind: 'sort', groups: [{ name: 'stark', items: ['$\\ce{HCl}$', '$\\ce{HNO3}$'] }, { name: 'schwach', items: ['$f(a;b)$', '$\\ce{HF}$'] }] })
    expect(wrong('### Sortieren\nWas?\n- stark :: a; b')).toContain('zwei')
    expect(wrong('### Sortieren\nWas?\n- stark :: a; b\n- schwach :: b')).toContain('doppelt')
  })

  it('Reihenfolge', () => {
    expect(one('### Reihenfolge\nTitration\n1. Bürette füllen\n2. Indikator zugeben\n3. Titrieren\n   bis zum Umschlag')).toMatchObject({ kind: 'order', steps: ['Bürette füllen', 'Indikator zugeben', 'Titrieren bis zum Umschlag'] })
    expect(wrong('### Reihenfolge\nWas?\n1. a\n2. b')).toContain('drei')
  })

  it('Gleichung', () => {
    expect(one('### Gleichung\nEisen rostet.\nFe + O2 -> Fe2O3')).toMatchObject({ kind: 'balance', ask: 'Eisen rostet.', equation: 'Fe + O2 -> Fe2O3' })
    expect(one('### Gleichung\n$\\ce{4 Fe + 3 O2 -> 2 Fe2O3}$')).toMatchObject({ ask: '', equation: 'Fe + O2 -> Fe2O3' })
    const redox = '5 H2O2 + 2 KMnO4 + 3 H2SO4 -> K2SO4 + 2 MnSO4 + 8 H2O + 5 O2'
    expect(one(`### Gleichung\n${redox}`)).toMatchObject({ equation: redox })
    expect(coefficientsOf(redox)).toEqual([5, 2, 3, 1, 2, 8, 5])
    expect(coefficientsOf('Fe + O2 -> Fe2O3')).toEqual([4, 3, 2])
    expect(wrong('### Gleichung\nFe + O2 -> CuO')).toContain('Fe')
    expect(wrong('### Gleichung\nFe + O2')).toContain('Pfeil')
    expect(wrong('### Gleichung\nFe + Xx2 -> FeXx')).toContain('Xx')
    expect(wrong('### Gleichung\nH2O2 + KMnO4 + H2SO4 -> K2SO4 + MnSO4 + H2O + O2')).toContain('mehrere')
  })

  it('Erklären', () => {
    expect(one('### Erklären\nWarum leitet Leitungswasser?\n- nennt Ionen\n- Ladungsträger beweglich\n= Gelöste Salze liefern Ionen.')).toMatchObject({ kind: 'explain', points: ['nennt Ionen', 'Ladungsträger beweglich'], answer: 'Gelöste Salze liefern Ionen.' })
    expect(wrong('### Erklären\nWarum?')).toContain('Stichpunkt')
  })

  it('reads a drawing and refuses unsafe ones', () => {
    expect(one('### Karte\nWas zeigt das?\n```svg\n<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>\n```\n= Eine Linie')).toMatchObject({ figure: '<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>', ask: 'Was zeigt das?' })
    expect(wrong('### Karte\nWas?\n```svg\n<svg><script>x</script></svg>\n```\n= A')).toContain('Zeichnung')
    expect(wrong('### Karte\nWas?\n```svg\n<p>x</p>\n```\n= A')).toContain('Zeichnung')
  })

  it('notices formulas that are not closed', () => {
    expect(wrong('### Karte\nWas ist $c?\n= Konzentration')).toContain('$')
    expect(wrong('### Karte\nWas ist $\\frac{a}{b$?\n= Konzentration')).toContain('Klammer')
  })
})

describe('calculations', () => {
  it('reads values, result, steps, slips and the check', () => {
    expect(one(CALC)).toEqual({
      id: 'k3f9', kind: 'calc', topic: 'Grundlagen', level: 3,
      ask: '<V> mL Salzsäure mit $c = <c>$ mol/L werden auf <V2> mL verdünnt. Welche Konzentration hat die Lösung?',
      values: [['V', '10..50 (5)'], ['c', '0,1..1 (0,1)'], ['V2', '100 | 250 | 500']],
      result: 'c * V / V2', unit: 'mol/L', tolerance: '2 %',
      steps: ['Die Stoffmenge bleibt gleich: $c_1 V_1 = c_2 V_2$', '$c_2 = \\frac{<c> \\cdot <V>}{<V2>} = <ergebnis>$ mol/L'],
      slips: [['c * V2 / V', 'Du hast die Volumina vertauscht.']],
      probe: 'V = 25, c = 0,4, V2 = 100 -> 0,1',
      why: 'Beim Verdünnen kommt nur Wasser dazu.', source: '04 pH-Wert.pptx, Folie 12',
    })
  })

  it('has default tolerance and works without steps', () => {
    expect(one('### Rechnen\nWas ist <a> mal zwei?\na = 1..5\n= a * 2\nProbe: a = 2 -> 4')).toMatchObject({ tolerance: '2 %', steps: [], slips: [] })
  })

  it('calculates the check and compares', () => {
    expect(wrong(CALC.replace('-> 0,1', '-> 0,25'))).toMatch(/0,25.*0,1/)
    expect(wrong(CALC.replace(/Probe.*\n/, ''))).toContain('Probe')
    expect(wrong(CALC.replace('V = 25, ', ''))).toContain('V')
  })

  it('finds values that are missing, unused or unreadable', () => {
    expect(wrong(CALC.replace('= c * V / V2', '= c * V / V3'))).toContain('V3')
    expect(wrong(CALC.replace('auf <V2> mL', 'mit Wasser'))).toContain('V2')
    expect(wrong(CALC.replace('10..50 (5)', '10 bis viel'))).toContain('V')
    expect(wrong(CALC.replace('<ergebnis>', '<x>'))).toContain('x')
    expect(wrong(CALC.replace('? c * V2 / V', '? c * W'))).toContain('W')
    expect(wrong('### Rechnen\nWas ist 1 durch <a>?\na = 0..5\n= 1 / a\nProbe: a = 2 -> 0,5')).toContain('a = 0')
  })

  it('draws from ranges, lists and formulas', () => {
    const ex = one(CALC) as Calc
    const seen = new Set<number>()
    for (let i = 0; i < 200; i++) {
      const values = draw(ex, Math.random)
      expect([10, 15, 20, 25, 30, 35, 40, 45, 50]).toContain(values.V)
      expect([100, 250, 500]).toContain(values.V2)
      expect(Number(values.c) * 10).toBeCloseTo(Math.round(Number(values.c) * 10), 9)
      seen.add(Number(values.c))
      expect(solve(ex, values)).toBeCloseTo((Number(values.c) * Number(values.V)) / Number(values.V2), 12)
    }
    expect(seen.has(0.1) && seen.has(1) && seen.has(0.3)).toBe(true)
  })

  it('knows derived values and drawn substances', () => {
    const ex = one('### Rechnen\nWie viel Gramm $\\ce{<stoff>}$ brauchst du für <V> mL mit <c> mol/L?\nstoff = NaOH | KOH\nV = 100..500 (50)\nc = 0,1 | 0,5\nn = c * V / 1000\n= n * M(stoff) [g]\n1. $n = <n>$ mol\n2. $M = <M(stoff)>$ g/mol\nProbe: stoff = NaOH; V = 500; c = 0,1 -> 2,0') as Calc
    const values = { stoff: 'NaOH', V: 500, c: 0.1, n: 0.05 }
    expect(solve(ex, values)).toBeCloseTo(1.99985, 4)
    expect(fill(ex.ask, values, 2)).toBe('Wie viel Gramm $\\ce{NaOH}$ brauchst du für 500 mL mit 0,1 mol/L?')
    expect(fill(ex.steps[0], values, 2)).toBe('$n = 0{,}05$ mol')
    expect(fill(ex.steps[1], values, 2)).toBe('$M = 40$ g/mol')
  })

  it('fills results, terms and leaves arrows and comparisons alone', () => {
    const values = { c: 0.25, V: 40 }
    expect(fill('$n = <c * V / 1000> = <ergebnis>$ mol', values, 0.01)).toBe('$n = 0{,}01 = 0{,}01$ mol')
    expect(fill('$\\ce{A <=> B}$, $a < b$ und $c > d$', values, 1)).toBe('$\\ce{A <=> B}$, $a < b$ und $c > d$')
    expect(fill('<c> und <foo>', values, 1)).toBe('0,25 und <foo>')
    expect(fill('<c>', values, 1, '.')).toBe('0.25')
  })
})

describe('printing', () => {
  const EVERYTHING = [
    CALC,
    '### Karte leicht #aaaa\nFrage?\n```svg\n<svg viewBox="0 0 1 1"></svg>\n```\n= Antwort\nzweite Zeile\nGruppe: Ionen\n> Weil.\nTipp: Denk.\nQuelle: Folie 1',
    '### Wahl #aaab\nWas?\n+ ja :: genau\n- nein',
    '### Lücke #aaac\nEin [[Wort|Begriff]].\nFalsch: a; b',
    '### Paare #aaad\nOrdne.\n- a :: 1\n- b :: 2\n- c :: 3',
    '### Sortieren #aaae\nSortier.\n- x :: a; b\n- y :: c',
    '### Reihenfolge #aaaf\nOrdne.\n1. a\n2. b\n3. c',
    '### Gleichung #aaag\nFe + O2 -> Fe2O3',
    '### Erklären #aaah\nWarum?\n- Punkt\n= Darum.',
  ]

  it('writes back what it read', () => {
    const { set: draft, problems } = readSet(`${HEAD}\n## Merkblatt\n### Kurz\nText\n\n## Eins\n\n${EVERYTHING.slice(0, 4).join('\n\n')}\n\n## Zwei\n\n${EVERYTHING.slice(4).join('\n\n')}\n`)
    expect(problems).toEqual([])
    expect(draft.tasks).toHaveLength(9)
    const again = readSet(printSet(draft))
    expect(again.problems).toEqual([])
    expect(again.set).toEqual(draft)
    expect(printSet(again.set)).toBe(printSet(draft))
  })

  it('reads a single exercise for the editor', () => {
    const task = one(CALC)
    expect(readExercise(printExercise(task), 'Grundlagen')).toEqual({ task, problem: null })
    expect(readExercise('### Karte\nFrage?', 'x')).toMatchObject({ task: null, problem: expect.stringContaining('=') })
    expect(readExercise('### Karte\nA?\n= a\n\n### Karte\nB?\n= b', 'x')).toMatchObject({ task: null, problem: expect.stringContaining('eine Aufgabe') })
  })
})
