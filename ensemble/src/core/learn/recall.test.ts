import { describe, expect, it } from 'vitest'
import { recall, review, type Review } from './recall'

const DAY = 86_400_000
const START = Date.UTC(2026, 0, 1, 12)

const RUNS: [day: number, grade: 1 | 2 | 3 | 4, stability: number, difficulty: number][][] = [
  [[0, 3, 2.3065, 2.118104]],
  [[0, 1, 0.212, 6.4133]],
  [[0, 2, 1.2931, 5.112171]],
  [[0, 4, 8.2956, 1]],
  [[0, 3, 2.3065, 2.118104], [2, 3, 10.964332, 2.111214], [9, 3, 36.123636, 2.104331], [30, 3, 99.273242, 2.097455]],
  [[0, 1, 0.212, 6.4133], [1, 3, 1.886788, 6.402115], [4, 3, 7.638231, 6.390941], [10, 1, 1.160203, 8.798955], [11, 3, 2.364967, 8.785385]],
  [[0, 2, 1.2931, 5.112171], [1, 2, 3.249412, 6.74046], [3, 3, 7.50072, 6.728947], [20, 3, 28.411169, 6.717447]],
]

describe('repetition (FSRS-6)', () => {
  it.each(RUNS)('matches ts-fsrs, run %#', (...run) => {
    let state: Review | null = null
    for (const [day, grade, stability, difficulty] of run) {
      state = review(state, grade, START + day * DAY)
      expect(state.s).toBeCloseTo(stability, 3)
      expect(state.d).toBeCloseTo(difficulty, 3)
    }
  })

  it('knows how likely you still remember', () => {
    const state = { s: 2.3065, d: 5, last: START, reps: 1, lapses: 0, hits: 1 }
    const at = (day: number) => recall(state, START + day * DAY)
    expect(at(0)).toBe(1)
    expect(at(1)).toBeCloseTo(0.9468475, 6)
    expect(at(5)).toBeCloseTo(0.83886143, 6)
    expect(at(30)).toBeCloseTo(0.66752633, 6)
    expect(at(-1)).toBe(1)
  })

  it('counts days with a right answer, not answers', () => {
    let state = review(null, 3, START)
    state = review(state, 3, START + 3_600_000)
    expect(state).toMatchObject({ reps: 2, hits: 1, lapses: 0 })
    state = review(state, 2, START + DAY)
    expect(state).toMatchObject({ reps: 3, hits: 2 })
    state = review(state, 1, START + 3 * DAY)
    expect(state).toMatchObject({ reps: 4, hits: 0, lapses: 1 })
  })

  it('never lets one evening of cramming look like weeks of knowing', () => {
    let state = review(null, 3, START)
    for (let i = 1; i <= 10; i++) state = review(state, 3, START + i * 600_000)
    expect(state.s).toBeLessThan(6)
  })
})
