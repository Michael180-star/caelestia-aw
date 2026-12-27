import { report, saveReview } from '../../core/learn/actions'
import { goalOf } from '../../core/learn/progress'
import type { Mode } from '../../core/learn/round'
import { judge, type Given, type Turn } from '../../core/learn/turn'
import { store } from '../../core/store'
import { ui } from '../state'
import { begin, check, gradeOf, next, overrule, pass, settle, turnOver, type Session } from './session'

const last = (x: Session) => x.round.answers.at(-1)!

function keep(x: Session): void {
  const trial = x.round.mode === 'test'
  const answers = trial ? (x.stage === 'end' ? x.round.answers : []) : [last(x)]
  const waits = (slot: number) => trial && x.trail.some(({ turn, given }) => given.type === 'explain' && turn.slot === x.round.slots[slot])
  for (const a of answers) if (!a.again && !waits(a.slot)) saveReview(a.set, a.task, gradeOf(a), a.before)
}

const move = (change: (x: Session) => Session) => {
  const { study } = ui.get()
  if (!study) return
  const after = change(study)
  ui.set({ study: after })
  if (after.round.answers.length > study.round.answers.length) keep(after)
}

export const study = {
  start(sets: string[], mode: Mode): boolean {
    const s = store.get()
    const now = Date.now()
    const exam = goalOf(s, sets.flatMap((id) => s.sets[id] ?? []), now)?.day ?? null
    const session = begin(s, { sets, mode, exam, now, seed: Math.floor(Math.random() * 1e6) })
    if (session) ui.set({ study: session })
    return session !== null
  },
  give: (turn: Turn, given: Given) => move((x) => (x.turn === turn ? { ...x, given, unclear: false } : x)),
  hint: () => move((x) => ({ ...x, helped: true })),
  check: () => move((x) => check(x, store.get())),
  pass: () => move((x) => pass(x, store.get())),
  turnOver: () => move(turnOver),
  settle: (given?: Given) => move((x) => settle(given ? { ...x, given } : x, store.get())),
  next: () => move((x) => next(x, store.get(), Date.now())),
  overrule() {
    move(overrule)
    const { study: x } = ui.get()
    const a = x && last(x)
    if (a && !a.again) saveReview(a.set, a.task, gradeOf(a), a.before)
  },
  report(note: string) {
    const turn = ui.get().study?.turn
    if (turn) report(turn.slot.set, turn.slot.task, note)
  },
  points: (step: number, had: boolean[]) => move((x) => ({ ...x, trail: x.trail.map((one, i) => (i === step && one.given.type === 'explain' ? { ...one, given: { ...one.given, had } } : one)) })),
  close() {
    const { study: x } = ui.get()
    if (x?.stage === 'end' && x.round.mode === 'test') {
      for (const { turn, given } of x.trail) {
        if (given.type !== 'explain' || (given.text.trim() && !given.had.some(Boolean))) continue
        const answer = x.round.answers.find((a) => x.round.slots[a.slot] === turn.slot)
        if (answer) saveReview(answer.set, answer.task, given.text.trim() ? gradeOf(judge(turn, given)!) : 1, answer.before)
      }
    }
    ui.set({ study: null })
  },
}
