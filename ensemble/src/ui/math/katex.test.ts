import { describe, expect, it } from 'vitest'
import { draw, fill, readSet, solve } from '../../core/learn/format'
import { randomFrom } from '../../core/learn/round'
import type { Exercise } from '../../core/learn/types'
import { splitMath } from '../../core/math'
import example from '../../core/learn/examples/saeuren-und-basen.md?raw'
import guide from '../../core/learn/assets/LERNEN.md?raw'
import { typeset } from './katex'

const texts = (t: Exercise): string[] => {
  const all = Object.values(t).flatMap((v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flat().flatMap((x) => (typeof x === 'string' ? [x] : Object.values(x as object).flat())) : [])).filter((x) => typeof x === 'string')
  if (t.kind !== 'calc') return all
  const values = draw(t, randomFrom(7))
  return [t.ask, t.why ?? '', t.hint ?? '', ...t.steps].map((x) => fill(x, values, solve(t, values)))
}
const formulas = (list: string[]) => list.flatMap((text) => splitMath(text, true)).flatMap((p) => ('tex' in p ? [p.tex] : []))

describe('typesetting', () => {
  it('sets chemistry and fractions', () => {
    expect(typeset('\\ce{H2SO4}', false)).toContain('katex')
    expect(typeset('\\frac{1}{2}', true)).toContain('katex-display')
    expect(typeset('0,25', false)).toContain('mpunct')
  })

  it('gives up quietly on something broken', () => {
    expect(typeset('\\frac{1}', false)).toBeNull()
    expect(typeset('\\gibtsnicht{x}', false)).toBeNull()
  })

  it('can set every formula of the example', () => {
    const { set, problems } = readSet(example)
    expect(problems).toEqual([])
    const all = formulas([set.sheet, ...set.tasks.flatMap(texts)])
    expect(all.length).toBeGreaterThan(80)
    expect(all.filter((tex) => typeset(tex, false) === null)).toEqual([])
  })

  it('can set every formula of the guide', () => {
    const { set } = readSet(/```\n(# [\s\S]*?)\n```/.exec(guide)?.[1] ?? '')
    const all = formulas(set.tasks.flatMap(texts))
    expect(all.filter((tex) => typeset(tex, false) === null)).toEqual([])
  })
})
