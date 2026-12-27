import { describe, expect, it } from 'vitest'
import { readExercise } from './format'
import type { Form, Slot } from './round'
import { blank, complete, givenText, judge, openAsk, pointsFor, solutionOf, turnOf, worth, type Given, type Play, type Turn } from './turn'
import type { StudySet } from './types'

const task = (text: string) => {
  const { task, problem } = readExercise(text, 'A')
  if (!task) throw new Error(problem)
  return { ...task, id: 'aaaa' }
}

function play(text: string, form: Form = 'plain', others: string[] = [], seed = 3): Turn {
  const set: StudySet = { id: 'l1', subject: 'f1', title: 'T', sources: [], sheet: '', tasks: [task(text), ...others.map((o, i) => ({ ...task(o), id: `b${i}` }))], createdAt: 1, updatedAt: 1 }
  const slot: Slot = { set: 'l1', task: 'aaaa', seed, form, again: false }
  return turnOf(set, slot)!
}
const of = <T extends Play['type']>(turn: Turn, type: T) => {
  if (turn.play.type !== type) throw new Error(`${turn.play.type} statt ${type}`)
  return turn.play as Extract<Play, { type: T }>
}
const given = <T extends Given['type']>(turn: Turn, type: T, rest: Omit<Extract<Given, { type: T }>, 'type'>) => judge(turn, { type, ...rest } as unknown as Given)

const CARD = '### Karte\nWas gibt eine Säure ab?\n= Ein Proton (H+)'
const CHOICE = '### Wahl\nWas ist sauer?\n+ Essig\n- Seife :: Seife ist basisch.\n- Wasser'
const MANY = '### Wahl\nWas ist sauer?\n+ Essig\n+ Zitrone\n- Seife'
const GAP = '### Lücke\nEine Säure gibt ein [[Proton|H+]] ab, übrig bleibt die [[konjugierte]] Base.\nFalsch: Elektron; starke'
const PAIRS = '### Paare\nWer gehört zu wem?\n- HCl :: Salzsäure\n- HNO3 :: Salpetersäure\n- H2SO4 :: Schwefelsäure'
const SORT = '### Sortieren\nSauer oder basisch?\n- sauer :: Essig; Zitrone\n- basisch :: Seife'
const ORDER = '### Reihenfolge\nOrdne.\n1. eins\n2. zwei\n3. drei'
const CALC = '### Rechnen\n<V> mL mit c = <c> mol/L. Wie viel Mol?\nV = 10..50 (5)\nc = 0,1 | 0,2\n= c * V / 1000 [mol]\n1. $n = <c> \\cdot <V> = <ergebnis>$\n? c * V :: mL noch in L umrechnen.\nProbe: V = 10, c = 0,1 -> 0,001'
const BALANCE = '### Gleichung\nEisen rostet.\nFe + O2 -> Fe2O3'
const EXPLAIN = '### Erklären\nWarum?\n- Erstens\n- Zweitens\n- Drittens\n= Weil.'

describe('a turn', () => {
  it('is gone when the exercise is gone', () => {
    const { set, slot } = play(CARD)
    expect(turnOf({ ...set, tasks: [] }, slot)).toBeNull()
  })

  it('rates a flipped card by hand', () => {
    const turn = play(CARD, 'flip')
    expect(of(turn, 'flip').answer).toBe('Ein Proton (H+)')
    expect(complete(turn.play, blank(turn.play))).toBe(false)
    expect(given(turn, 'flip', { rate: 1 })).toMatchObject({ right: false, soft: false })
    expect(given(turn, 'flip', { rate: 2 })).toMatchObject({ right: true, soft: true })
    expect(given(turn, 'flip', { rate: 3 })).toMatchObject({ right: true, soft: false })
  })

  it('accepts a typed answer with a small slip and says so', () => {
    const turn = play('### Karte\nWie heißt der Vorgang?\n= Neutralisation', 'type')
    expect(complete(turn.play, { type: 'write', text: ' ' })).toBe(false)
    expect(given(turn, 'write', { text: 'neutralisation' })).toEqual({ right: true, soft: false })
    expect(given(turn, 'write', { text: 'Neutralsation' })).toEqual({ right: true, soft: true, note: { type: 'typo', wanted: 'Neutralisation' } })
    expect(given(turn, 'write', { text: 'Protolyse' })).toEqual({ right: false, soft: false })
  })

  it('takes one of several answers to a card', () => {
    const turn = play('### Karte\nA?\n= $\\ce{NH3}$\nGruppe: Basen', 'pick', ['### Karte\nB?\n= $\\ce{H2O}$\nGruppe: Basen', '### Karte\nC?\n= $\\ce{OH-}$\nGruppe: Basen'])
    const { options, many } = of(turn, 'pick')
    expect(many).toBe(false)
    expect(options.map((o) => o.text).sort()).toEqual(['$\\ce{H2O}$', '$\\ce{NH3}$', '$\\ce{OH-}$'])
    expect(given(turn, 'pick', { picks: [options.findIndex((o) => o.right)] })?.right).toBe(true)
  })

  it('wants exactly the right options', () => {
    const one = play(CHOICE)
    expect(of(one, 'pick').many).toBe(false)
    const turn = play(MANY)
    const { options, many } = of(turn, 'pick')
    const right = options.flatMap((o, i) => (o.right ? [i] : []))
    expect(many).toBe(true)
    expect(given(turn, 'pick', { picks: right.toReversed() })?.right).toBe(true)
    expect(given(turn, 'pick', { picks: [right[0]] })).toMatchObject({ right: false, each: options.map((o, i) => o.right === (i === right[0])) })
    expect(given(turn, 'pick', { picks: [0, 1, 2] })?.right).toBe(false)
  })

  it('fills gaps by typing or from bricks', () => {
    const bricks = play(GAP, 'bricks')
    expect(of(bricks, 'gaps').bricks!.toSorted()).toEqual(['Elektron', 'Proton', 'konjugierte', 'starke'])
    const turn = play(GAP, 'type')
    expect(of(turn, 'gaps').bricks).toBeNull()
    expect(complete(turn.play, { type: 'gaps', texts: ['Proton', ''] })).toBe(false)
    expect(given(turn, 'gaps', { texts: ['H+', 'konjugierte'] })).toMatchObject({ right: true, each: [true, true] })
    expect(given(turn, 'gaps', { texts: ['Elektron', 'konjugierte'] })).toMatchObject({ right: false, each: [false, true] })
  })

  it('checks pairs, groups and orders place by place', () => {
    const pairs = play(PAIRS)
    const p = of(pairs, 'pairs')
    expect(p.wanted.map((to, i) => [p.left[i], p.right[to]]).toSorted()).toEqual([['H2SO4', 'Schwefelsäure'], ['HCl', 'Salzsäure'], ['HNO3', 'Salpetersäure']])
    expect(complete(p, { type: 'pairs', to: [0, null, 1] })).toBe(false)
    expect(given(pairs, 'pairs', { to: p.wanted })).toMatchObject({ right: true })
    const swapped = [p.wanted[1], p.wanted[0], p.wanted[2]]
    expect(given(pairs, 'pairs', { to: swapped })).toMatchObject({ right: false, each: [false, false, true] })

    const sort = play(SORT)
    const s = of(sort, 'sort')
    expect(s.groups).toEqual(['sauer', 'basisch'])
    expect(s.wanted.map((g, i) => `${s.items[i]}: ${s.groups[g]}`).toSorted()).toEqual(['Essig: sauer', 'Seife: basisch', 'Zitrone: sauer'])
    expect(given(sort, 'sort', { to: s.wanted })?.right).toBe(true)

    const order = play(ORDER)
    const o = of(order, 'order')
    expect(o.wanted.map((i) => o.steps[i])).toEqual(['eins', 'zwei', 'drei'])
    expect(given(order, 'order', { order: o.wanted })?.right).toBe(true)
    expect(given(order, 'order', { order: o.wanted.toReversed() })).toMatchObject({ right: false, each: [false, true, false] })
  })

  it('never shows steps in the right order from the start', () => {
    for (let seed = 0; seed < 60; seed++) expect(of(play(ORDER, 'plain', [], seed), 'order').steps).not.toEqual(['eins', 'zwei', 'drei'])
  })

  it('draws numbers for a calculation, the same ones for the same slot', () => {
    const turn = play(CALC)
    const { values, wanted, unit } = of(turn, 'calc')
    expect(of(play(CALC), 'calc').values).toEqual(values)
    expect(turn.ask).toBe(`${values.V} mL mit c = ${String(values.c).replace('.', ',')} mol/L. Wie viel Mol?`)
    expect(turn.steps[0]).toContain(`${values.V}`)
    expect(unit).toBe('mol')
    expect(given(turn, 'calc', { text: String(wanted) })).toEqual({ right: true, soft: false })
    expect(given(turn, 'calc', { text: String(wanted * 1000) })).toMatchObject({ right: false, note: { type: 'own', text: 'mL noch in L umrechnen.' } })
    expect(given(turn, 'calc', { text: 'weiß nicht' })).toBeNull()
  })

  it('reads coefficients, an empty field means 1', () => {
    const turn = play(BALANCE)
    const p = of(turn, 'balance')
    expect(p).toMatchObject({ parts: ['Fe', 'O2', 'Fe2O3'], left: 2, wanted: [4, 3, 2] })
    expect(complete(p, blank(p))).toBe(true)
    expect(given(turn, 'balance', { texts: ['4', '3', '2'] })).toEqual({ right: true, soft: false })
    expect(given(turn, 'balance', { texts: ['8', '6', '4'] })).toMatchObject({ right: true, soft: true, note: { type: 'reduce' } })
    expect(given(turn, 'balance', { texts: ['', '', ''] })).toMatchObject({ right: false, note: { type: 'atoms', off: { what: 'Fe', left: 1, right: 2 } } })
    expect(given(turn, 'balance', { texts: ['x', '', ''] })).toBeNull()
  })

  it('goes by the ticked points when something is explained', () => {
    const turn = play(EXPLAIN)
    const had = (...had: boolean[]) => given(turn, 'explain', { text: 'Weil …', had })
    expect(complete(turn.play, blank(turn.play))).toBe(true)
    expect(had(true, true, true)).toMatchObject({ right: true, soft: false })
    expect(had(true, false, true)).toMatchObject({ right: true, soft: true })
    expect(had(true, false, false)).toMatchObject({ right: false })
  })
})

describe('texts for a turn', () => {
  it('names the solution', () => {
    expect(solutionOf(play(CARD, 'flip'))).toBe('Ein Proton (H+)')
    expect(solutionOf(play(MANY)).split('\n').toSorted()).toEqual(['- Essig', '- Zitrone'])
    expect(solutionOf(play(GAP, 'type'))).toBe('Eine Säure gibt ein **Proton** ab, übrig bleibt die **konjugierte** Base.')
    expect(solutionOf(play(PAIRS)).split('\n').toSorted()).toEqual(['- H2SO4: Schwefelsäure', '- HCl: Salzsäure', '- HNO3: Salpetersäure'])
    expect(solutionOf(play(SORT))).toBe('- sauer: Essig, Zitrone\n- basisch: Seife')
    expect(solutionOf(play(ORDER))).toBe('1. eins\n2. zwei\n3. drei')
    expect(solutionOf(play(BALANCE))).toBe('$\\ce{4 Fe + 3 O2 -> 2 Fe2O3}$')
    expect(solutionOf(play(EXPLAIN))).toBe('Weil.')
    expect(solutionOf(play(CALC))).toMatch(/^0,\d+ mol$/)
  })

  it('names what was answered', () => {
    const choice = play(CHOICE)
    const seife = of(choice, 'pick').options.findIndex((o) => o.text === 'Seife')
    expect(givenText(choice, { type: 'pick', picks: [seife] })).toBe('- Seife')
    expect(givenText(play(CARD, 'flip'), { type: 'flip', rate: 1 })).toBe('')
    expect(givenText(play(GAP, 'type'), { type: 'gaps', texts: ['Elektron', ''] })).toBe('Eine Säure gibt ein **Elektron** ab, übrig bleibt die **___** Base.')
    expect(givenText(play(BALANCE), { type: 'balance', texts: ['2', '', '1'] })).toBe('$\\ce{2 Fe + O2 -> Fe2O3}$')
    expect(givenText(play(CALC), { type: 'calc', text: '3,5' })).toBe('3,5 mol')
    expect(givenText(play(EXPLAIN), { type: 'explain', text: 'Darum', had: [true, false, false] })).toBe('Darum')
  })

  it('has no answer to show when nothing was entered', () => {
    for (const text of [CHOICE, GAP, BALANCE, CALC, EXPLAIN, PAIRS, SORT, ORDER]) expect(givenText(play(text), blank(play(text).play))).toBe('')
    expect(openAsk(play(GAP).ask)).toBe('Eine Säure gibt ein ___ ab, übrig bleibt die ___ Base.')
  })
})

describe('points in a trial exam', () => {
  const points = (turn: Turn, g: Given) => pointsFor(turn, g, judge(turn, g))

  it('gives more for more work', () => {
    expect([CARD, CHOICE, GAP, PAIRS, SORT, ORDER, CALC, BALANCE, EXPLAIN].map((t) => worth(task(t)))).toEqual([1, 1, 2, 2, 2, 2, 2, 2, 3])
  })

  it('gives part of them for a part', () => {
    const calc = play(CALC)
    const { wanted } = of(calc, 'calc')
    expect(points(calc, { type: 'calc', text: String(wanted) })).toBe(2)
    expect(points(calc, { type: 'calc', text: String(wanted * 1000) })).toBe(1)
    expect(points(calc, { type: 'calc', text: String(wanted * 1.7) })).toBe(0)
    expect(points(calc, { type: 'calc', text: '' })).toBe(0)
    expect(points(play(GAP, 'type'), { type: 'gaps', texts: ['Proton', 'schwache'] })).toBe(1)
    expect(points(play(EXPLAIN), { type: 'explain', text: 'x', had: [true, false, false] })).toBe(1)
    expect(points(play(BALANCE), { type: 'balance', texts: ['8', '6', '4'] })).toBe(1)
  })
})
