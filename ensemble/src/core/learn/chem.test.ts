import { describe, expect, it } from 'vitest'
import { balance, flat, formulaOf, isFormula, MASSES, molarMass, readEquation, tally } from './chem'

const atoms = (text: string) => formulaOf(text).atoms
const charge = (text: string) => formulaOf(text).charge
const coefficients = (text: string) => balance(readEquation(text))

describe('formulas', () => {
  it('counts atoms through brackets and hydrates', () => {
    expect(atoms('H2SO4')).toEqual({ H: 2, S: 1, O: 4 })
    expect(atoms('Ca3(PO4)2')).toEqual({ Ca: 3, P: 2, O: 8 })
    expect(atoms('K4[Fe(CN)6]')).toEqual({ K: 4, Fe: 1, C: 6, N: 6 })
    expect(atoms('CuSO4·5H2O')).toEqual({ Cu: 1, S: 1, O: 9, H: 10 })
    expect(atoms('CuSO4 * 5 H2O')).toEqual({ Cu: 1, S: 1, O: 9, H: 10 })
    expect(atoms('CH3COOH')).toEqual({ C: 2, H: 4, O: 2 })
  })

  it('reads charges in every usual notation', () => {
    expect(charge('Na+')).toBe(1)
    expect(charge('SO4^2-')).toBe(-2)
    expect(charge('SO4^{2-}')).toBe(-2)
    expect(charge('SO₄²⁻')).toBe(-2)
    expect(charge('Fe^3+')).toBe(3)
    expect(charge('Fe^+3')).toBe(3)
    expect(charge('NH4+')).toBe(1)
    expect(charge('[Cu(NH3)4]^2+')).toBe(2)
    expect(charge('H3O^+')).toBe(1)
    expect(formulaOf('e-')).toEqual({ atoms: {}, charge: -1 })
    expect(formulaOf('e^−')).toEqual({ atoms: {}, charge: -1 })
  })

  it('takes LaTeX wrappers, states and arrows off', () => {
    expect(atoms('$\\ce{H2O}$')).toEqual({ H: 2, O: 1 })
    expect(atoms('CO2(g)')).toEqual({ C: 1, O: 2 })
    expect(atoms('AgCl(s)')).toEqual({ Ag: 1, Cl: 1 })
    expect(charge('Na+(aq)')).toBe(1)
    expect(atoms('CO2 ↑')).toEqual({ C: 1, O: 2 })
  })

  it('says what is wrong', () => {
    expect(() => formulaOf('Fe3+')).toThrow('Fe^3+')
    expect(() => formulaOf('Xy2')).toThrow('Xy')
    expect(() => formulaOf('Ca(OH2')).toThrow('Klammer')
    expect(() => formulaOf('')).toThrow('leer')
    expect(() => formulaOf('Wasser')).toThrow()
    expect(isFormula('NaOH')).toBe(true)
    expect(isFormula('Natronlauge')).toBe(false)
  })

  it('calculates molar masses', () => {
    expect(molarMass('H2O')).toBeCloseTo(18.015, 3)
    expect(molarMass('NaOH')).toBeCloseTo(39.997, 3)
    expect(molarMass('H2SO4')).toBeCloseTo(98.072, 2)
    expect(molarMass('CuSO4·5H2O')).toBeCloseTo(249.68, 1)
    expect(molarMass('C6H12O6')).toBeCloseTo(180.156, 3)
    expect(Object.keys(MASSES)).toHaveLength(118)
  })

  it('compares notations of the same formula', () => {
    for (const text of ['SO4^2-', 'SO42-', 'SO₄²⁻', '$\\ce{SO4^{2-}}$', 'SO4 2-', 'SO4²−']) expect(flat(text)).toBe('SO42-')
    expect(flat('CO')).not.toBe(flat('Co'))
    expect(flat('(NH4)2SO4')).toBe('(NH4)2SO4')
  })
})

describe('equations', () => {
  it('finds the smallest whole numbers', () => {
    expect(coefficients('Fe + O2 -> Fe2O3')).toEqual([4, 3, 2])
    expect(coefficients('N2 + H2 <=> NH3')).toEqual([1, 3, 2])
    expect(coefficients('C3H8 + O2 → CO2 + H2O')).toEqual([1, 5, 3, 4])
    expect(coefficients('KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2')).toEqual([2, 16, 2, 2, 8, 5])
    expect(coefficients('H2SO4 + NaOH -> Na2SO4 + H2O')).toEqual([1, 2, 1, 2])
  })

  it('balances charges as well', () => {
    expect(coefficients('MnO4- + Fe^2+ + H+ -> Mn^2+ + Fe^3+ + H2O')).toEqual([1, 5, 8, 1, 5, 4])
    expect(coefficients('Cr2O7^2- + H+ + e- -> Cr^3+ + H2O')).toEqual([1, 14, 6, 2, 7])
    expect(coefficients('Ba^2+ + SO4^2- -> BaSO4')).toEqual([1, 1, 1])
  })

  it('ignores given numbers and conditions on the arrow', () => {
    expect(coefficients('2 H2 + O2 ->[Pt] 2 H2O')).toEqual([2, 1, 2])
    expect(readEquation('2 H2 + O2 -> 2 H2O').left.map((s) => s.n)).toEqual([2, null])
    expect(readEquation('\\ce{2H2 + O2 -> 2H2O}').left[0]).toMatchObject({ text: 'H2', n: 2 })
  })

  it('refuses what cannot be balanced or has several solutions', () => {
    expect(coefficients('Fe + O2 -> CuO')).toBeNull()
    expect(coefficients('H2O2 + KMnO4 + H2SO4 -> K2SO4 + MnSO4 + H2O + O2')).toBeNull()
    expect(() => readEquation('Fe + O2')).toThrow('Pfeil')
    expect(() => readEquation('Fe+O2 -> Fe2O3')).toThrow()
    expect(() => readEquation('Fe + Sauerstoff -> Fe2O3')).toThrow('Sauerstoff')
  })

  it('counts both sides for the feedback', () => {
    const eq = readEquation('Fe + O2 -> Fe2O3')
    expect(tally(eq, [2, 1, 1])).toEqual([{ what: 'Fe', left: 2, right: 2 }, { what: 'O', left: 2, right: 3 }])
    expect(tally(readEquation('Fe^2+ -> Fe^3+ + e-'), [1, 1, 1])).toEqual([{ what: 'Fe', left: 1, right: 1 }, { what: 'charge', left: 2, right: 2 }])
  })
})
