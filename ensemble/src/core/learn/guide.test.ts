import { describe, expect, it } from 'vitest'
import { checkCalc } from './check'
import { draw, fill, KIND_NAMES, printSet, readSet, solve } from './format'
import example from './examples/saeuren-und-basen.md?raw'
import guide from './assets/LERNEN.md?raw'
import { randomFrom } from './round'
import type { Calc, Kind } from './types'

const KINDS = Object.keys(KIND_NAMES) as Kind[]
const blocks = [...guide.matchAll(/^````lernset\n([\s\S]*?)\n````$/gm)].map((m) => m[1])

describe('LERNEN.md', () => {
  it('shows every kind, and Ensemble accepts every example', () => {
    expect(blocks.length).toBeGreaterThan(0)
    const read = blocks.map(readSet)
    expect(read.flatMap((r) => r.problems)).toEqual([])
    expect(new Set(read.flatMap((r) => r.set.tasks.map((t) => t.kind)))).toEqual(new Set(KINDS))
  })

  it('names every kind in the overview and stays short enough to be read each time', () => {
    for (const name of Object.values(KIND_NAMES)) expect(guide).toContain(`| ${name} |`)
    expect(guide.length).toBeLessThan(15_000)
  })
})

describe('the example set', () => {
  const { set, problems } = readSet(example)

  it('passes the check and uses every kind', () => {
    expect(problems).toEqual([])
    expect(new Set(set.tasks.map((t) => t.kind))).toEqual(new Set(KINDS))
    expect(set.tasks.length).toBeGreaterThanOrEqual(24)
    expect(set.tasks.every((t) => t.why || t.kind === 'explain' || (t.kind === 'choice' && t.options.some((o) => o.why)) || (t.kind === 'calc' && t.steps.length))).toBe(true)
  })

  it('survives being printed and read again', () => {
    expect(readSet(printSet(set))).toEqual({ set, problems: [] })
  })

  it('has calculations whose own rounded result counts as right, whatever numbers come up', () => {
    const random = randomFrom(11)
    for (const ex of set.tasks.filter((t): t is Calc => t.kind === 'calc'))
      for (let i = 0; i < 100; i++) {
        const values = draw(ex, random)
        const shown = fill('<ergebnis>', values, solve(ex, values))
        expect({ ask: ex.ask, values, shown, verdict: checkCalc(ex, values, shown).verdict }).toMatchObject({ verdict: 'right' })
        for (const step of ex.steps) expect(fill(step, values, solve(ex, values))).not.toMatch(/<[^<>]+>/)
      }
  })
})
