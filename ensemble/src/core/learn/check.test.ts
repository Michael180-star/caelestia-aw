import { describe, expect, it } from 'vitest'
import { checkBalance, checkCalc, checkGap, sameText, wordsOf } from './check'
import { readSet } from './format'
import type { Calc } from './types'

const NONE = new Set<string>()

describe('typed text', () => {
  it('ignores case, spaces, punctuation and how umlauts are written', () => {
    for (const given of ['neutralisation', ' Neutralisation ', 'Neutralisation.', 'NEUTRALISATION']) expect(sameText(given, ['Neutralisation'], NONE)).toBe('right')
    expect(sameText('Saeure', ['Säure'], NONE)).toBe('right')
    expect(sameText('saure Loesung', ['saure Lösung'], NONE)).toBe('right')
    expect(sameText('Eisen(II)-sulfat', ['Eisen(II)sulfat'], NONE)).toBe('right')
    expect(sameText('Eisen (III) oxid', ['Eisen(III)-oxid'], NONE)).toBe('right')
    expect(sameText('die Bürette', ['Bürette'], NONE)).toBe('right')
    expect(sameText('Strasse', ['Straße'], NONE)).toBe('right')
    expect(sameText('', ['x'], NONE)).toBe('wrong')
  })

  it('takes every listed answer', () => {
    expect(sameText('Oxonium', ['Hydronium', 'Oxonium'], NONE)).toBe('right')
  })

  it('forgives one slip in the middle of a longer word', () => {
    expect(sameText('Neutralsation', ['Neutralisation'], NONE)).toBe('typo')
    expect(sameText('Neutarlisation', ['Neutralisation'], NONE)).toBe('typo')
    expect(sameText('Neuttralisation', ['Neutralisation'], NONE)).toBe('typo')
    expect(sameText('Neutrakisation', ['Neutralisation'], NONE)).toBe('typo')
    expect(sameText('Metal', ['Metall'], NONE)).toBe('typo')
    expect(sameText('verdünte Säure', ['verdünnte Säure'], NONE)).toBe('typo')
    expect(sameText('Losung', ['Lösung'], NONE)).toBe('typo')
    expect(sameText('Nutralsation', ['Neutralisation'], NONE)).toBe('wrong')
  })

  it('is strict where one letter changes the meaning', () => {
    for (const [given, wanted] of [
      ['Sulfit', 'Sulfat'],
      ['Sulfid', 'Sulfat'],
      ['Ethen', 'Ethan'],
      ['Lactose', 'Lactase'],
      ['Eisen(II)-oxid', 'Eisen(III)-oxid'],
      ['Hypertonie', 'Hypotonie'],
      ['endotherm', 'exotherm'],
      ['Methan', 'Methanol'],
      ['Nitrit', 'Nitrat'],
      ['Chlorit', 'Chlorid'],
      ['Propan', 'Propen'],
      ['Propenol', 'Propanol'],
      ['Propensäure', 'Propansäure'],
      ['Molalität', 'Molarität'],
      ['Adsorption', 'Absorption'],
      ['Nukleotide', 'Nukleoside'],
      ['Protolyse', 'Proteolyse'],
      ['Proteolyse', 'Protolyse'],
      ['auxotroph', 'autotroph'],
      ['Plastiden', 'Plasmiden'],
      ['Kupfer(I)-chlorid', 'Kupfer(II)-chlorid'],
      ['2-Propanol', '1-Propanol'],
    ])
      expect(sameText(given, [wanted], NONE), `${given} / ${wanted}`).toBe('wrong')
  })

  it('takes no word as a slip that means something else in the set', () => {
    expect(sameText('Adhäsion und Kohäsion', ['Adhäsion'], NONE)).toBe('wrong')
    expect(sameText('Interphrase', ['Interphase'], NONE)).toBe('typo')
    expect(sameText('Interphrase', ['Interphase'], new Set(['interphrase']))).toBe('wrong')
  })

  it('compares formulas letter by letter', () => {
    for (const given of ['SO42-', 'SO4^2-', 'SO₄²⁻', 'SO4 2-']) expect(sameText(given, ['$\\ce{SO4^2-}$'], NONE)).toBe('right')
    expect(sameText('Co', ['$\\ce{CO}$'], NONE)).toBe('wrong')
    expect(sameText('CO', ['CO'], NONE)).toBe('right')
    expect(sameText('co', ['CO'], NONE)).toBe('wrong')
    expect(sameText('H2SO3', ['H2SO4'], NONE)).toBe('wrong')
    expect(sameText('nacl', ['NaCl'], NONE)).toBe('wrong')
    expect(sameText('csb', ['CSB'], NONE)).toBe('right')
    expect(sameText('CoS', ['COS'], NONE)).toBe('wrong')
    expect(sameText('1s² 2s²', ['1s2 2s2'], NONE)).toBe('right')
  })

  it('compares numbers as numbers', () => {
    for (const given of ['0,001', '0.001', '1e-3', '1*10^-3', '10⁻³']) expect(sameText(given, ['0,001'], NONE)).toBe('right')
    expect(sameText('0,01', ['0,001'], NONE)).toBe('wrong')
    expect(sameText('7', ['7'], NONE)).toBe('right')
    expect(sameText('7,0', ['7'], NONE)).toBe('right')
    expect(sameText('-1', ['−1'], NONE)).toBe('right')
    expect(sameText('1', ['−1'], NONE)).toBe('wrong')
    expect(sameText('25 mL', ['25 mL'], NONE)).toBe('right')
    expect(sameText('25', ['25 mL'], NONE)).toBe('right')
    expect(sameText('25 L', ['25 mL'], NONE)).toBe('wrong')
    expect(sameText('25ml', ['25 mL'], NONE)).toBe('right')
    expect(sameText('3', ['3d'], NONE)).toBe('wrong')
    expect(sameText('3p', ['3d'], NONE)).toBe('wrong')
    expect(sameText('1000', ['1.000'], NONE)).toBe('right')
  })

  it('compares small symbols exactly but forgives case where there is no other meaning', () => {
    expect(sameText('ph', ['pH'], NONE)).toBe('right')
    expect(sameText('kation', ['Kation'], NONE)).toBe('right')
    expect(sameText('Anion', ['Kation'], NONE)).toBe('wrong')
  })

  it('knows both spellings of c, k and z', () => {
    for (const [given, wanted] of [['Kalzium', 'Calcium'], ['Karbonat', 'Carbonat'], ['Zitrat', 'Citrat'], ['Glukose', 'Glucose'], ['Zytoplasma', 'Cytoplasma'], ['Kobalt', 'Cobalt'], ['Cation', 'Kation']]) expect(sameText(given, [wanted], NONE)).toBe('right')
    expect(sameText('Vitamin K', ['Vitamin C'], NONE)).toBe('wrong')
  })
})

describe('gaps', () => {
  const task = readSet('# x\nFach: x\n\n## a\n\n### Lücke\nBei pH 7 [[neutral]], bei pH 3 [[sauer|acid]].').set.tasks[0]
  if (task.kind !== 'gap') throw new Error()

  it('judges each gap', () => {
    expect(checkGap(task, ['neutral', 'Sauer'], NONE)).toEqual({ verdict: 'right', each: ['right', 'right'] })
    expect(checkGap(task, ['basisch', 'sauer'], NONE)).toEqual({ verdict: 'wrong', each: ['wrong', 'right'] })
    expect(checkGap(task, ['neuttral', 'sauer'], NONE)).toEqual({ verdict: 'typo', each: ['typo', 'right'] })
    expect(checkGap(task, ['neutral'], NONE)).toEqual({ verdict: 'wrong', each: ['right', 'wrong'] })
  })

  it('collects the words of a set', () => {
    const words = wordsOf(readSet('# x\nFach: x\n\n## a\n\n### Karte\nWas ist Sulfit?\n= Das Anion $\\ce{SO3^2-}$\n\n### Lücke\nDas ist [[Sulfat]].\nFalsch: Sulfid').set.tasks)
    expect(words.has('sulfit') && words.has('sulfat') && words.has('sulfid') && words.has('anion')).toBe(true)
  })
})

describe('calculations', () => {
  const calc = (body: string): Calc => {
    const { set, problems } = readSet(`# x\nFach: x\n\n## a\n\n### Rechnen\n${body}`)
    if (problems.length) throw new Error(problems[0].text)
    return set.tasks[0] as Calc
  }
  const dilute = calc('<V> mL mit <c> mol/L auf <V2> mL?\nV = 10..50 (5)\nc = 0,1..1 (0,1)\nV2 = 100 | 250\n= c * V / V2 [mol/L]\n? c * V2 / V :: Du hast die Volumina vertauscht.\nProbe: V = 25, c = 0,4, V2 = 100 -> 0,1')
  const values = { V: 25, c: 0.4, V2: 100 }

  it('accepts the result with rounding', () => {
    for (const given of ['0,1', '0.1', '0,1 mol/L', '1*10^-1', '0,099', '0,1015']) expect(checkCalc(dilute, values, given).verdict).toBe('right')
    expect(checkCalc(dilute, values, '0,11')).toMatchObject({ verdict: 'wrong', wanted: 0.1 })
    expect(checkCalc(dilute, values, 'keine Ahnung')).toMatchObject({ verdict: 'unreadable' })
  })

  it('works out what is typed as a calculation', () => {
    for (const given of ['25*0,4/100', '0,4 · 25 : 100', '=(25*0.4)/100', '10^-1', '-lg(10^-0,1)', 'M(NaOH)/399,97']) expect(checkCalc(dilute, values, given)).toMatchObject({ verdict: 'right' })
    expect(checkCalc(dilute, values, '25*0,4*10')).toMatchObject({ verdict: 'wrong', slip: { type: 'power', by: 3 } })
    for (const given of ['25*', '1/0', 'V*c', 'M(Xx)']) expect(checkCalc(dilute, values, given)).toMatchObject({ verdict: 'unreadable' })
  })

  it('recognises the slips the set names', () => {
    expect(checkCalc(dilute, values, '1,6')).toMatchObject({ verdict: 'wrong', slip: { type: 'own', text: 'Du hast die Volumina vertauscht.' } })
  })

  it('recognises usual slips', () => {
    expect(checkCalc(dilute, values, '100')).toMatchObject({ slip: { type: 'power', by: 3 } })
    expect(checkCalc(dilute, values, '0,0001')).toMatchObject({ slip: { type: 'power', by: -3 } })
    expect(checkCalc(dilute, values, '10')).toMatchObject({ slip: { type: 'upside' } })
    expect(checkCalc(dilute, values, '-0,1')).toMatchObject({ slip: { type: 'sign' } })
    expect(checkCalc(dilute, values, '0,25').slip).toBeUndefined()
  })

  it('says when it was only rounded too much', () => {
    const ph = calc('pH von <c> mol/L?\nc = 0,02 | 0,03\n= -log(c) ± 0,02\nProbe: c = 0,02 -> 1,70')
    expect(checkCalc(ph, { c: 0.02 }, '1,7').verdict).toBe('right')
    expect(checkCalc(ph, { c: 0.02 }, '1,75')).toMatchObject({ verdict: 'wrong', slip: { type: 'near' } })
    expect(checkCalc(ph, { c: 0.02 }, '2')).toMatchObject({ verdict: 'wrong' })
  })

  it('works with a result of zero', () => {
    const zero = calc('Differenz von <a> und <a>?\na = 1..5\n= a - a ± 0,01\nProbe: a = 2 -> 0')
    expect(checkCalc(zero, { a: 3 }, '0').verdict).toBe('right')
    expect(checkCalc(zero, { a: 3 }, '1').verdict).toBe('wrong')
  })
})

describe('equations', () => {
  const eq = 'Fe + O2 -> Fe2O3'

  it('accepts the smallest whole numbers, empty means one', () => {
    expect(checkBalance(eq, ['4', '3', '2'])).toEqual({ verdict: 'right', wanted: [4, 3, 2] })
    expect(checkBalance('Ba^2+ + SO4^2- -> BaSO4', ['', '', ''])).toMatchObject({ verdict: 'right' })
  })

  it('says what is missing', () => {
    expect(checkBalance(eq, ['2', '1', '1'])).toEqual({ verdict: 'wrong', wanted: [4, 3, 2], off: { what: 'O', left: 2, right: 3 } })
    expect(checkBalance(eq, ['8', '6', '4'])).toEqual({ verdict: 'reduce', wanted: [4, 3, 2] })
    expect(checkBalance(eq, ['x', '1', '1'])).toMatchObject({ verdict: 'unreadable' })
    expect(checkBalance(eq, ['0', '3', '2'])).toMatchObject({ verdict: 'unreadable' })
  })

  it('takes any balanced answer where several exist', () => {
    const redox = '5 H2O2 + 2 KMnO4 + 3 H2SO4 -> K2SO4 + 2 MnSO4 + 8 H2O + 5 O2'
    expect(checkBalance(redox, ['5', '2', '3', '1', '2', '8', '5'])).toMatchObject({ verdict: 'right' })
    expect(checkBalance(redox, ['1', '2', '3', '1', '2', '4', '3'])).toMatchObject({ verdict: 'right' })
  })
})
