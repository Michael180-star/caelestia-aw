import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Flag, Lightbulb, RotateCcw, X } from 'lucide-react'
import { progressOf } from '../../../core/learn/round'
import { complete, type Given, type Play, type Rate, type Turn } from '../../../core/learn/turn'
import { store, useEnsemble } from '../../../core/store'
import { useT, type Key, type Translate } from '../../../i18n'
import { useBack } from '../../back'
import { Safe } from '../../components/Safe'
import { useNow } from '../../hooks'
import { Mascot } from '../../mascot/Mascot'
import { Prose, Rich } from '../../math/Rich'
import { celebrate } from '../../plan/Celebration'
import { BLANK, ui } from '../../state'
import { study } from '../play'
import { inARow, marking, stepNow, type Session } from '../session'
import { tap } from '../taps'
import { hintOf, lineOf, toldTitle } from '../words'
import * as answers from './answers'
import { Asked, useFollow } from './Asked'
import { End } from './End'
import { Figure } from './Figure'
import { useKeys } from './keys'
import { Points } from './Points'
import { Report } from './Report'
import { Told } from './Told'

const HOW: Partial<Record<Play['type'], Key>> = { pairs: 'learn.how.pairs', sort: 'learn.how.sort', order: 'learn.how.order' }
const RATES: { rate: Rate; key: Key }[] = [
  { rate: 1, key: 'learn.rate.no' },
  { rate: 2, key: 'learn.rate.nearly' },
  { rate: 3, key: 'learn.rate.yes' },
]
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

async function leave(x: Session, t: Translate) {
  const trial = x.round.mode === 'test'
  if (trial && x.stage !== 'end' && x.trail.length && !(await ui.confirm(t('learn.leaveTest'), t('learn.leave')))) return
  if (trial && marking(x, store.get()) && !(await ui.confirm(t('learn.leaveMarking'), t('learn.leaveAnyway')))) return
  const cheer = study.close()
  if (cheer) celebrate(cheer, t)
}

export function Study({ session: x }: { session: Session }) {
  const t = useT()
  const close = () => void leave(x, t)
  useBack(close)
  useFollow(x)
  return (
    <motion.div className="study" role="dialog" aria-modal aria-label={t('screen.learn')} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: 0.2, ease: [0.2, 0.7, 0.2, 1] }}>
      {x.stage === 'end' ? <End session={x} onClose={close} /> : <Question session={x} onClose={close} />}
    </motion.div>
  )
}

function Question({ session: x, onClose }: { session: Session; onClose: () => void }) {
  const t = useT()
  const now = useNow(1000)
  const lively = useEnsemble((s) => s.settings.motion !== 'off')
  const [reporting, setReporting] = useState(false)
  const lane = useRef<HTMLDivElement>(null)
  const { turn, given, stage, told, round, helped } = x
  const trial = round.mode === 'test'
  const { done, total } = progressOf(round)
  const give = useCallback((next: Given) => turn && study.give(turn, next), [turn])

  useEffect(() => ui.edit(answers.EXPLAIN, BLANK), [turn])
  useEffect(() => {
    if (stage === 'told' || stage === 'compare') lane.current?.querySelector('.told, .back')?.scrollIntoView({ block: 'nearest', behavior: lively ? 'smooth' : 'auto' })
  }, [stage, lively])

  const held = useEnsemble((s) => stage === 'compare' && given?.type === 'explain' && !given.had.some(Boolean) && marking(x, s, stepNow(x)))
  const full = !!turn && !!given && complete(turn.play, given)
  const main = () => (held ? undefined : stage === 'told' ? study.next() : stage === 'compare' ? study.settle() : full || turn?.play.type === 'flip' ? study.check() : undefined)
  useKeys((key) => {
    if (!turn || !given || reporting) return false
    if (key === 'Escape') onClose()
    else if (key === 'Enter') main()
    else if (key === ' ' && turn.play.type === 'flip' && stage === 'ask') study.check()
    else if (/^[1-9]$/.test(key) && stage === 'ask') give(tap(turn.play, given, Number(key) - 1))
    else if (/^[1-3]$/.test(key) && stage === 'compare' && turn.play.type === 'flip') study.settle({ type: 'flip', rate: Number(key) as Rate })
    else return false
    return true
  })
  if (!turn || !given) return null

  const hint = trial ? '' : hintOf(turn, t)
  const how = HOW[turn.play.type]
  const several = turn.play.type === 'pick' && turn.play.many
  const Kind = KINDS[turn.play.type] as (props: answers.Props) => ReactNode
  return (
    <>
      <header className="study__head">
        <button className="round round--small" data-own onClick={onClose} aria-label={t('common.close')}>
          <X size={19} />
        </button>
        <div className="study__bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <span style={{ width: `${(100 * done) / Math.max(1, total)}%` }} />
        </div>
        <span className="study__count">{trial ? clock(Math.max(0, now - round.startedAt)) : `${done}/${total}`}</span>
      </header>
      <div className="study__body">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div ref={lane} key={`${round.at}`} className="study__lane" initial={{ opacity: 0, x: 26 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -26 }} transition={{ duration: 0.16 }}>
            <p className="study__topic">
              {turn.slot.again && <RotateCcw size={14} />}
              {turn.slot.again ? t('learn.again') : turn.ex.topic}
            </p>
            <Safe fallback={<p className="study__how">{t('learn.broken')}</p>}>
              {turn.play.type === 'flip' ? (
                <FlipCard turn={turn} answer={turn.play.answer} open={stage === 'compare'} onFlip={study.check} />
              ) : (
                <>
                  {turn.play.type !== 'gaps' && <Prose className="study__ask" text={turn.ask} />}
                  {turn.ex.figure && <Figure svg={turn.ex.figure} label={t('learn.figure')} />}
                </>
              )}
              {(several || how) && !told && <p className="study__how">{t(several ? 'learn.how.many' : how!)}</p>}
              {helped && hint && !told && (
                <p className="study__hint">
                  <Lightbulb size={17} />
                  <span>
                    <Rich text={hint} />
                  </span>
                </p>
              )}
              {stage === 'compare' ? <Compare turn={turn} given={given} give={give} /> : <Kind turn={turn} play={turn.play} given={given} told={told} helped={helped} give={give} />}
              {turn.play.type === 'write' && turn.ex.kind === 'card' && stage === 'ask' && !trial && (
                <button className="link-btn study__instead" data-own onClick={study.turnOver}>
                  {t('learn.flipInstead')}
                </button>
              )}
            </Safe>
            {told && <Told turn={turn} told={told} />}
            {(told || stage === 'compare') && <Asked session={x} at={stepNow(x)} step={{ turn, given, verdict: told }} mark />}
          </motion.div>
        </AnimatePresence>
      </div>
      <Foot session={x} turn={turn} full={full} held={held} hint={hint} main={main} onReport={() => setReporting(true)} />
      <AnimatePresence>{reporting && <Report key="report" onClose={() => setReporting(false)} />}</AnimatePresence>
    </>
  )
}

const KINDS: { [T in Play['type']]: (props: answers.Props<T>) => ReactNode } = {
  flip: () => null,
  pick: answers.Pick,
  write: answers.Write,
  gaps: answers.Gaps,
  pairs: answers.Pairs,
  sort: answers.Sort,
  order: answers.Order,
  calc: answers.Calc,
  balance: answers.Balance,
  explain: answers.Explain,
}

function FlipCard({ turn, answer, open, onFlip }: { turn: Turn; answer: string; open: boolean; onFlip: () => void }) {
  const t = useT()
  return (
    <div className="flip">
      <motion.div className="flip__body" initial={false} animate={{ rotateY: open ? 180 : 0 }} transition={{ type: 'spring', stiffness: 230, damping: 27 }}>
        <button className="flip__side" data-own disabled={open} aria-hidden={open} aria-label={open ? undefined : `${t('learn.flip')}: ${lineOf(turn.ask)}`} onClick={onFlip}>
          <Prose className="study__ask" text={turn.ask} />
          {turn.ex.figure && <Figure svg={turn.ex.figure} label={t('learn.figure')} />}
        </button>
        <div className="flip__side flip__side--back" aria-hidden={!open} aria-live="polite">
          <Prose className="flip__ask" text={turn.ask} />
          <Prose className="flip__answer" text={answer} />
          {turn.why && <Prose className="flip__why" text={turn.why} />}
        </div>
      </motion.div>
    </div>
  )
}

function Compare({ turn, given, give }: { turn: Turn; given: Given; give: (given: Given) => void }) {
  const t = useT()
  if (turn.play.type !== 'explain' || given.type !== 'explain') return null
  const { points, answer } = turn.play
  return (
    <motion.div className="back" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
      {given.text.trim() && <p className="back__own">{given.text.trim()}</p>}
      <Points points={points} had={given.had} onChange={(had) => give({ ...given, had })} />
      {answer && (
        <details className="back__model">
          <summary data-own>{t('learn.model')}</summary>
          <Prose text={answer} />
        </details>
      )}
      {turn.why && <Prose className="told__why" text={turn.why} />}
    </motion.div>
  )
}

interface FootProps {
  session: Session
  turn: Turn
  full: boolean
  held: boolean
  hint: string
  main: () => void
  onReport: () => void
}

function Foot({ session: x, turn, full, held, hint, main, onReport }: FootProps) {
  const t = useT()
  const lively = useEnsemble((s) => s.settings.motion === 'full')
  const { stage, told, helped, unclear } = x
  const trial = x.round.mode === 'test'
  const { type } = turn.play
  if (told) {
    const typed = type === 'write' || type === 'gaps' || type === 'calc'
    return (
      <footer className={`study__foot ${told.right ? 'is-right' : 'is-wrong'}`} aria-live="assertive">
        <div className="study__row">
          <Mascot activity={told.right ? 'cheer' : 'read'} animate={lively} size={46} />
          <div className="study__said">
            <strong>{toldTitle(told, inARow(x), t)}</strong>
            <span className="study__more">
              {!told.right && typed && (
                <button className="link-btn" data-own onClick={study.overrule}>
                  {t('learn.wasRight')}
                </button>
              )}
              <button className="link-btn" data-own onClick={onReport}>
                <Flag size={13} /> {t('learn.notRight')}
              </button>
            </span>
          </div>
          <button className="btn btn--primary study__main" onClick={main}>
            {t('common.next')}
          </button>
        </div>
      </footer>
    )
  }
  if (stage === 'compare' && type === 'flip') {
    return (
      <footer className="study__foot">
        <div className="study__row study__rates">
          {RATES.map(({ rate, key }) => (
            <button key={rate} className={`rate rate--${rate}`} data-own onClick={() => study.settle({ type: 'flip', rate })}>
              {t(key)}
            </button>
          ))}
        </div>
      </footer>
    )
  }
  const label: Key = stage === 'compare' ? 'common.next' : type === 'flip' ? 'learn.flip' : trial ? 'common.next' : type === 'explain' ? 'learn.compare' : 'learn.check'
  const canPass = stage === 'ask' && type !== 'flip' && type !== 'explain' && (!full || (type === 'balance' && trial))
  return (
    <footer className="study__foot">
      {unclear && <p className="study__unclear">{t(type === 'balance' ? 'learn.unclearWhole' : 'learn.unclear')}</p>}
      <div className="study__row">
        {hint && stage === 'ask' && !helped && (
          <button className="btn btn--ghost" data-own onClick={study.hint}>
            <Lightbulb size={16} /> {t('learn.hint')}
          </button>
        )}
        {canPass && (
          <button className="btn study__pass" data-own onClick={study.pass}>
            {t(trial ? 'learn.skip' : 'learn.dontKnow')}
          </button>
        )}
        <button className="btn btn--primary study__main" disabled={held || (stage === 'ask' && type !== 'flip' && !full)} onClick={main}>
          {t(label)}
        </button>
      </div>
    </footer>
  )
}
