export type Grade = 1 | 2 | 3 | 4

export interface Review {
  s: number
  d: number
  last: number
  reps: number
  lapses: number
  hits: number
}

const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]
const DECAY = -W[20]
const FACTOR = 0.9 ** (1 / DECAY) - 1
const DAY = 86_400_000

const clamp = (x: number, from: number, to: number) => Math.min(to, Math.max(from, x))
const firstDifficulty = (grade: Grade) => clamp(W[4] - Math.exp((grade - 1) * W[5]) + 1, 1, 10)

const dayOf = (ms: number) => new Date(ms).toDateString()

export function recall(state: Pick<Review, 's' | 'last'>, at: number): number {
  return (1 + (FACTOR * Math.max(0, at - state.last)) / DAY / state.s) ** DECAY
}

function strength(state: Review, grade: Grade, now: number): number {
  const { s, d } = state
  if (dayOf(state.last) === dayOf(now)) {
    const x = s ** -W[19] * Math.exp(W[17] * (grade - 3 + W[18]))
    return s * (grade > 1 ? Math.max(1, x) : x)
  }
  const r = recall(state, now)
  if (grade === 1) return Math.min(s / Math.exp(W[17] * W[18]), W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]))
  const by = Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1)
  return s * (1 + by * (grade === 2 ? W[15] : grade === 4 ? W[16] : 1))
}

export function review(state: Review | null, grade: Grade, now: number): Review {
  const right = grade > 1
  if (!state) return { s: W[grade - 1], d: firstDifficulty(grade), last: now, reps: 1, lapses: right ? 0 : 1, hits: right ? 1 : 0 }
  const next = state.d - (W[6] * (grade - 3) * (10 - state.d)) / 9
  return {
    s: clamp(strength(state, grade, now), 0.001, 36_500),
    d: clamp(W[7] * (W[4] - Math.exp(3 * W[5]) + 1) + (1 - W[7]) * next, 1, 10),
    last: now,
    reps: state.reps + 1,
    lapses: state.lapses + (right ? 0 : 1),
    hits: right ? state.hits + (state.hits && dayOf(state.last) === dayOf(now) ? 0 : 1) : 0,
  }
}

export const interval = (state: Pick<Review, 's'>): number => Math.max(1, Math.round(state.s))
