import { describe, expect, it } from 'vitest'
import { isBig, sameSubject, subjectOf } from './subjects'

describe('subjects', () => {
  it.each([
    ['Mathe-Test', 'Mathe'],
    ['Mathetest', 'Mathe'],
    ['Deutsch Schularbeit', 'Deutsch'],
    ['Deutschschularbeit', 'Deutsch'],
    ['Test Englisch', 'Englisch'],
    ['Vokabeltest Latein', 'Latein'],
    ['Klausur in Physik', 'Physik'],
    ['Mathe SA', 'Mathe'],
    ['Biology exam', 'Biology'],
    ['Test', ''],
  ])('%s is about %s', (title, subject) => expect(subjectOf(title)).toBe(subject))

  it.each([
    ['M', 'Mathe-Test'],
    ['Mathematik', 'Mathe'],
    ['E', 'Englisch Schularbeit'],
    ['BU', 'Biologie'],
    ['GWK', 'Geographie'],
    ['Rechnungswesen', 'Rechnungswesen Test'],
    ['Angewandte Mathematik', 'Mathe'],
  ])('%s and %s are the same subject', (a, b) => expect(sameSubject(a, b)).toBe(true))

  it.each([
    ['Mathe', 'Musik'],
    ['Deutsch', 'Englisch'],
    ['Physik', 'Physiotherapie'],
    ['', 'Mathe'],
    ['Test', 'Test'],
  ])('%s and %s are not', (a, b) => expect(sameSubject(a, b)).toBe(false))

  it('tells a small test from a big one', () => {
    expect(['Test', 'Vokabeltest', 'LZK', 'Quiz', 'Kurztest', 'Diktat', 'Stegreifaufgabe'].map((t) => isBig(t))).toEqual(Array(7).fill(false))
    expect(['Schularbeit', 'Mathe SA', '2. Schularbeit', 'Klausur', 'Klassenarbeit', 'Mündliche Prüfung', 'Physics exam', 'KA'].map((t) => isBig(t))).toEqual(Array(8).fill(true))
  })
})
