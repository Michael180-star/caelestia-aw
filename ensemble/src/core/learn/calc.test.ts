import { describe, expect, it } from 'vitest'
import { evaluate, namesIn, readNumber, readNumbers, showNumber } from './calc'

describe('numbers as people write them', () => {
  it.each([
    ['0,1', 0.1],
    ['0.1', 0.1],
    ['-3,5', -3.5],
    ['−3,5', -3.5],
    ['1e-3', 1e-3],
    ['1,2E-3', 1.2e-3],
    ['10^-3', 1e-3],
    ['10⁻³', 1e-3],
    ['1,2·10^-3', 1.2e-3],
    ['1,2 * 10^-3', 1.2e-3],
    ['1,2x10-3', 1.2e-3],
    ['1,2 × 10⁻³', 1.2e-3],
    ['3/4', 0.75],
    ['1 000', 1000],
    ['1.234,5', 1234.5],
    ['0,1 mol/L', 0.1],
    ['25 °C', 25],
    ['5 %', 5],
    ['+7', 7],
  ])('%s', (text, value) => expect(readNumber(text)).toBeCloseTo(value, 12))

  it('refuses text', () => {
    for (const text of ['', 'abc', '1,2,3', '--1', 'x=5']) expect(readNumber(text)).toBeNull()
  })

  it('knows that 1.000 may mean a thousand', () => {
    expect(readNumbers('1.000')).toEqual([1, 1000])
    expect(readNumbers('0.100')).toEqual([0.1])
    expect(readNumbers('0,5')).toEqual([0.5])
  })
})

describe('expressions', () => {
  it('follows the usual order', () => {
    expect(evaluate('2 + 3 * 4', {})).toBe(14)
    expect(evaluate('(2 + 3) * 4', {})).toBe(20)
    expect(evaluate('2^3^2', {})).toBe(512)
    expect(evaluate('-2^2', {})).toBe(-4)
    expect(evaluate('2 · 3 / 4', {})).toBe(1.5)
    expect(evaluate('10^-3', {})).toBeCloseTo(0.001, 12)
    expect(evaluate('0,5 * 4', {})).toBe(2)
    expect(evaluate('8 : 2', {})).toBe(4)
  })

  it('uses values, functions and constants', () => {
    expect(evaluate('c * V / 1000', { c: 0.2, V: 50 })).toBeCloseTo(0.01, 12)
    expect(evaluate('-log(c)', { c: 0.001 })).toBeCloseTo(3, 12)
    expect(evaluate('ln(exp(2))', {})).toBeCloseTo(2, 12)
    expect(evaluate('sqrt(c1^2 + c2^2)', { c1: 3, c2: 4 })).toBe(5)
    expect(evaluate('n * R * T / p', { n: 1, T: 273.15, p: 101325 })).toBeCloseTo(0.022414, 6)
    expect(evaluate('ΔH - T*ΔS', { ΔH: -100, T: 298, ΔS: -0.1 })).toBeCloseTo(-70.2, 9)
    expect(evaluate('max(1; 2,5; 2)', {})).toBe(2.5)
    expect(evaluate('R', { R: 5 })).toBe(5)
  })

  it('knows molar masses, also of a drawn substance', () => {
    expect(evaluate('c * V * M(NaOH)', { c: 1, V: 1 })).toBeCloseTo(39.997, 3)
    expect(evaluate('M(stoff)', { stoff: 'KOH' })).toBeCloseTo(56.105, 2)
    expect(evaluate('M(Ca(OH)2)', {})).toBeCloseTo(74.092, 2)
  })

  it('says what is wrong', () => {
    expect(() => evaluate('c * V', { c: 1 })).toThrow('V')
    expect(() => evaluate('2 c', { c: 1 })).toThrow('Rechenzeichen')
    expect(() => evaluate('(1 + 2', {})).toThrow('Klammer')
    expect(() => evaluate('1 +', {})).toThrow()
    expect(() => evaluate('M(Wasser)', {})).toThrow('Wasser')
    expect(() => evaluate('foo(1)', {})).toThrow('foo')
    expect(() => evaluate('', {})).toThrow()
    expect(() => evaluate('constructor', {})).toThrow('constructor')
  })

  it('names what an expression needs', () => {
    expect([...namesIn('c * V / M(NaOH) + ln(T) + M(stoff)')].sort()).toEqual(['T', 'V', 'c', 'stoff'])
  })
})

describe('showing numbers', () => {
  it('rounds to significant digits with a comma', () => {
    expect(showNumber(0.1 + 0.2)).toBe('0,3')
    expect(showNumber(12.34567)).toBe('12,35')
    expect(showNumber(1234.567)).toBe('1235')
    expect(showNumber(0.0123456)).toBe('0,01235')
    expect(showNumber(-2.5)).toBe('−2,5')
    expect(showNumber(0)).toBe('0')
    expect(showNumber(98000)).toBe('98000')
    expect(showNumber(1 / 3, { digits: 2 })).toBe('0,33')
    expect(showNumber(0.5, { point: '.' })).toBe('0.5')
  })

  it('uses powers of ten where zeros would be unreadable', () => {
    expect(showNumber(0.000123)).toBe('1,23 · 10⁻⁴')
    expect(showNumber(1e-7)).toBe('10⁻⁷')
    expect(showNumber(6.022e23)).toBe('6,022 · 10²³')
    expect(showNumber(0.000123, { tex: true })).toBe('1{,}23 \\cdot 10^{-4}')
    expect(showNumber(0.4, { tex: true })).toBe('0{,}4')
    expect(showNumber(-2.5, { tex: true })).toBe('-2{,}5')
  })
})
