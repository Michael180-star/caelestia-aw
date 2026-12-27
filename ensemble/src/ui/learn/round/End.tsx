import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Check, ChevronDown, Minus, X } from 'lucide-react'
import { gradeRequest } from '../../../core/learn/ask'
import { summaryOf } from '../../../core/learn/round'
import { givenText, worth } from '../../../core/learn/turn'
import { useEnsemble } from '../../../core/store'
import { useT } from '../../../i18n'
import { useApp } from '../../context'
import { useLearn } from '../../hooks'
import { Mascot } from '../../mascot/Mascot'
import { Prose, Rich } from '../../math/Rich'
import { study } from '../play'
import { levelNow, marking, missedOf, openSteps, pointsOf, scoreOf, topicsOf, type Session, type Step } from '../session'
import { lineOf, percent, readyFor, wide } from '../words'
import { Asked, Offers } from './Asked'
import { useKeys } from './keys'
import { Points } from './Points'
import { Reasons, Solution } from './Told'

const DAY = 86_400_000

export function End({ session: x, onClose }: { session: Session; onClose: () => void }) {
  const t = useT()
  const app = useApp()
  const trial = x.round.mode === 'test'
  useEffect(() => app.hurry(), [app])
  useKeys((key) => {
    if (key === 'Escape') onClose()
    return key === 'Escape'
  })
  return (
    <>
      <div className="study__body">
        <div className="study__lane study__lane--end">
          {trial ? <TrialResult session={x} /> : <RoundResult session={x} />}
        </div>
      </div>
      <footer className="study__foot">
        <div className="study__row">
          <More session={x} />
          <button className="btn btn--primary study__main" autoFocus onClick={onClose}>
            {t('learn.done')}
          </button>
        </div>
      </footer>
    </>
  )
}

function More({ session: x }: { session: Session }) {
  const t = useT()
  return (
    <button className="btn btn--ghost" onClick={study.again}>
      {t(x.round.mode === 'test' ? 'learn.weak' : 'learn.oneMore')}
    </button>
  )
}

function Ticked({ session: { ticked } }: { session: Session }) {
  const t = useT()
  return ticked === null ? null : (
    <p className="end__ticked">
      <Check size={17} strokeWidth={2.6} /> {t('learn.ticked', { title: ticked })}
    </p>
  )
}

function RoundResult({ session: x }: { session: Session }) {
  const t = useT()
  const s = useLearn()
  const lively = useEnsemble((st) => st.settings.motion === 'full')
  const at = x.endedAt ?? Date.now()
  const { right, total } = summaryOf(x.round)
  const level = levelNow(s, x.round.sets, at)
  const tomorrow = levelNow(s, x.round.sets, at + DAY).due
  const left = level.fresh + level.due
  const missed = missedOf(x)
  const asked = [...new Set(x.asks.map((a) => x.trail[a.step]))].filter((step) => !missed.includes(step))
  return (
    <>
      <Mascot activity={right * 2 >= total ? 'cheer' : 'coffee'} animate={lively} size={124} />
      <h1 className="end__title">{t(right === total ? 'learn.allRight' : 'learn.firstTry', { right, total })}</h1>
      <div className="end__ready">
        <div className="end__bar" role="img" aria-label={`${percent(x.ready)} ${percent(level.ready)}`}>
          <span className="end__before" style={{ width: wide(x.ready) }} />
          <motion.span initial={{ width: wide(x.ready) }} animate={{ width: wide(level.ready) }} transition={{ duration: 0.9, delay: 0.25, ease: [0.2, 0.7, 0.2, 1] }} />
        </div>
        <p>
          {readyFor(s, x.round, at, t)} <strong>{percent(level.ready)}</strong>
        </p>
      </div>
      <Ticked session={x} />
      <p className="end__next">{left ? t(left === 1 ? 'learn.leftTodayOne' : 'learn.leftToday', { n: left }) : tomorrow ? t(tomorrow === 1 ? 'learn.tomorrowOne' : 'learn.tomorrow', { n: tomorrow }) : t('learn.nothingTomorrow')}</p>
      {[{ title: t('learn.missed'), steps: missed }, { title: t('learn.explained'), steps: asked }].map(({ title, steps }) => steps.length > 0 && (
        <section key={title} className="review">
          <h2>{title}</h2>
          {steps.map((step) => (
            <Reviewed key={x.trail.indexOf(step)} session={x} step={step} />
          ))}
        </section>
      ))}
    </>
  )
}

function TrialResult({ session: x }: { session: Session }) {
  const t = useT()
  const { points, total } = scoreOf(x)
  const open = openSteps(x)
  const topics = topicsOf(x)
  const minutes = Math.max(1, Math.round(((x.endedAt ?? 0) - x.round.startedAt) / 60_000))
  const wrong = (step: Step) => pointsOf(step) < worth(step.turn.ex)
  const [at] = useState(() => x.trail.map((step, i) => ({ i, late: wrong(step) || step.given.type === 'explain' })))
  const order = useMemo(() => [...at.filter((a) => a.late), ...at.filter((a) => !a.late)], [at])
  return (
    <>
      <h1 className="end__title end__title--score">{t('learn.score', { points, total })}</h1>
      <p className="end__next">{t(minutes === 1 ? 'learn.trialMinute' : 'learn.trialMinutes', { share: percent(points / total), n: minutes })}</p>
      <Ticked session={x} />
      <Unmarked session={x} steps={open} />
      {topics.length > 1 && (
        <ul className="topics">
          {topics.map((topic) => (
            <li key={topic.topic}>
              <span>{topic.topic}</span>
              <span className="topics__bar">
                <span style={{ width: wide(topic.points / topic.total) }} />
              </span>
              <span className="topics__points">
                {topic.points}/{topic.total}
              </span>
            </li>
          ))}
        </ul>
      )}
      <section className="review">
        {order.map(({ i, late }) => (
          <Reviewed key={i} session={x} step={x.trail[i]} scored open={late && x.trail[i].given.type === 'explain'} onPoints={(had) => study.points(i, had)} />
        ))}
      </section>
    </>
  )
}

function Unmarked({ session: x, steps }: { session: Session; steps: number[] }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const someone = useEnsemble((s) => s.accounts.length > 0)
  const busy = useEnsemble((s) => marking(x, s))
  if (busy) return <p className="end__open">{t('learn.marking')}</p>
  if (!steps.length) return null
  return (
    <div className="end__open">
      <p>{t(steps.length === 1 ? 'learn.openOne' : 'learn.open', { n: steps.length })}</p>
      {someone && <Offers offers={[{ label: t('learn.mark'), onTake: () => study.ask(steps, 'grade', gradeRequest(steps.map((i) => x.trail[i]), lang)) }]} />}
    </div>
  )
}

function Reviewed({ session: x, step, scored, open = false, onPoints }: { session: Session; step: Step; scored?: boolean; open?: boolean; onPoints?: (had: boolean[]) => void }) {
  const t = useT()
  const { turn, given, verdict } = step
  const at = x.trail.indexOf(step)
  const asked = x.asks.some((a) => a.step === at)
  const [points, all] = [pointsOf(step), worth(turn.ex)]
  const right = scored ? points === all : !!verdict?.right
  const Icon = right ? Check : points && scored ? Minus : X
  const said = givenText(turn, given)
  return (
    <details className="review__one" open={open}>
      <summary>
        <span className={`review__mark ${right ? 'is-right' : points && scored ? 'is-part' : 'is-wrong'}`}>
          <Icon size={15} strokeWidth={2.6} />
        </span>
        <span className="review__ask">
          <Rich text={lineOf(turn.ask || turn.ex.topic)} />
        </span>
        {scored && (
          <span className="review__points">
            {points}/{all}
          </span>
        )}
        {asked && <Mascot activity="wave" animate={false} size={20} />}
        <ChevronDown size={17} className="review__more" />
      </summary>
      <div className="review__body">
        {given.type === 'explain' && turn.play.type === 'explain' && onPoints ? (
          <>
            {said ? <p className="back__own">{said}</p> : <p className="told__source">{t('learn.noAnswer')}</p>}
            {said && <Points points={turn.play.points} had={given.had} onChange={onPoints} />}
            {turn.play.answer && <Prose className="told__why" text={turn.play.answer} />}
          </>
        ) : (
          <>
            <Solution turn={turn} given={right || given.type === 'flip' ? undefined : said || t('learn.noAnswer')} />
            <Reasons turn={turn} />
          </>
        )}
        <Asked session={x} at={at} step={step} />
      </div>
    </details>
  )
}
