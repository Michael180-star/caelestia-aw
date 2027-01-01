import { describe, expect, it } from 'vitest'
import { needsStanding, standing } from './standing'
import { item, planState } from './plan/testkit'

const at = (time: string) => Date.parse(`2026-12-28T${time}:00`)

describe('standing', () => {
  const state = { ...planState({ items: [item({ id: 'p1', title: 'Zahnarzt', day: '2026-12-28', time: '15:00' })] }), tasks: {}, routines: {} }

  it('shows the plan and stays the same all day, so that it is sent only once', () => {
    const text = standing(state, at('10:00'))
    expect(text).toContain('Mo 28.12. (heute):\n- [p1] 15:00: Zahnarzt')
    expect(text).toContain('Kennung')
    expect(standing(state, at('11:30'))).toBe(text)
  })

  it('looks as far ahead as asked', () => {
    const far = { ...state, ...planState({ items: [item({ id: 'p2', title: 'Ausflug', day: '2027-01-08' })] }) }
    expect(standing(far, at('10:00'))).not.toContain('Ausflug')
    expect(standing(far, at('10:00'), { days: 14 })).toContain('Ausflug')
  })

  it.each(['Was steht heute an?', 'Was ist morgen?', 'Übermorgen Zahnarzt', 'Plane meine Woche', 'Verschieb das auf Donnerstag', 'Wann ist die Mathe-Schularbeit?', 'Ich muss für den Test lernen', 'Welche Aufgaben laufen gerade?', 'Trag einen Termin ein', 'Erinnere mich am Montag', 'What is on my schedule today?', 'Move my homework to Friday'])('belongs to “%s”', (text) => expect(needsStanding(text)).toBe(true))

  it.each(['Erklär mir Ionenbindungen', 'Öffne das Terminal', 'Wie groß ist der Planet Mars?', 'Was ist die Hauptstadt von Peru?', 'Schreib ein Gedicht über den Herbst', 'Translate this sentence', ''])('does not belong to “%s”', (text) => expect(needsStanding(text)).toBe(false))
})
