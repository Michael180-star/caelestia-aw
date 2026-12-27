import { report, saveReview } from '../../core/learn/actions'
import { afterRound, type Lesson } from '../../core/learn/plan'
import { goalOf } from '../../core/learn/progress'
import { summaryOf, type Mode } from '../../core/learn/round'
import { judge, type Given, type Turn } from '../../core/learn/turn'
import { findPlan, putPlan } from '../../core/plan/actions'
import { store } from '../../core/store'
import { translate } from '../../i18n'
import { cheerFor, tick, type Cheer } from '../plan/cheer'
import { ui } from '../state'
import { begin, check, gradeOf, levelNow, next, overrule, pass, settle, turnOver, type Session } from './session'

const MINUTES_MAX = 180

const last = (x: Session) => x.round.answers.at(-1)!

function keep(x: Session): void {
  const trial = x.round.mode === 'test'
  const answers = trial ? (x.stage === 'end' ? x.round.answers : []) : [last(x)]
  const waits = (slot: number) => trial && x.trail.some(({ turn, given }) => given.type === 'explain' && turn.slot === x.round.slots[slot])
  for (const a of answers) if (!a.again && !waits(a.slot)) saveReview(a.set, a.task, gradeOf(a), a.before)
}

function inPlan(x: Session): Session {
  const s = store.get()
  const subject = s.subjects[s.sets[x.round.sets[0]]?.subject ?? '']
  if (!subject || x.endedAt === null) return x
  const { fresh, due } = levelNow(s, x.round.sets, x.endedAt)
  const minutes = Math.min(MINUTES_MAX, Math.max(1, Math.round((x.endedAt - x.round.startedAt) / 60_000)))
  const title = translate(s.settings.language, 'learn.learnSubject', { subject: subject.name })
  const change = afterRound(s, { subject: subject.id, mode: x.round.mode, tasks: summaryOf(x.round).total, left: fresh + due, minutes, block: x.block }, title, x.endedAt)
  if (!change) return x
  if ('add' in change) return { ...x, cheer: cheerFor(() => putPlan([change.add])) ?? x.cheer }
  return { ...x, ticked: findPlan(change.tick)?.title ?? null, cheer: tick(change.tick, true) ?? x.cheer }
}

const move = (change: (x: Session) => Session) => {
  const { study } = ui.get()
  if (!study) return
  const after = change(study)
  ui.set({ study: after })
  if (after.round.answers.length > study.round.answers.length) keep(after)
  if (after.stage === 'end' && study.stage !== 'end') ui.set({ study: inPlan(after) })
}

export const study = {
  start(sets: string[], mode: Mode, block?: string): boolean {
    const s = store.get()
    const now = Date.now()
    const exam = goalOf(s, sets.flatMap((id) => s.sets[id] ?? []), now)?.day ?? null
    const session = begin(s, { sets, mode, exam, now, seed: Math.floor(Math.random() * 1e6) }, block)
    if (session) ui.set({ study: session })
    return session !== null
  },
  lesson: ({ sets, mode }: Lesson, block: string): boolean => study.start(sets, mode, block) || study.start(sets, 'learn', block),
  again(): void {
    const { study: x } = ui.get()
    if (!x) return
    const cheer = study.close()
    const { sets, mode } = x.round
    if (!study.start(sets, mode === 'test' ? 'weak' : mode)) study.start(sets, 'learn')
    const { study: fresh } = ui.get()
    if (fresh) ui.set({ study: { ...fresh, cheer } })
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
  close(): Cheer | null {
    const { study: x } = ui.get()
    if (x?.stage === 'end' && x.round.mode === 'test') {
      for (const { turn, given } of x.trail) {
        if (given.type !== 'explain' || (given.text.trim() && !given.had.some(Boolean))) continue
        const answer = x.round.answers.find((a) => x.round.slots[a.slot] === turn.slot)
        if (answer) saveReview(answer.set, answer.task, given.text.trim() ? gradeOf(judge(turn, given)!) : 1, answer.before)
      }
    }
    ui.set({ study: null })
    return x?.cheer ?? null
  },
}
