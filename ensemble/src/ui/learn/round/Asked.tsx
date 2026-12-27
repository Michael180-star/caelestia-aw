import { useEffect, useRef, type FormEvent } from 'react'
import { ArrowUp } from 'lucide-react'
import { explainRequest, followRequest, gradeRequest, learnThread } from '../../../core/learn/ask'
import { useEnsemble } from '../../../core/store'
import { useT } from '../../../i18n'
import { activityLabel } from '../../chat/activity'
import { Markdown } from '../../chat/Markdown'
import { useApp } from '../../context'
import { Mascot } from '../../mascot/Mascot'
import { FIGURE } from '../../plan/Answer'
import { BLANK, ui, useDraft } from '../../state'
import { DictateButton, DictateState } from '../../voice/Dictate'
import { finishDictation } from '../../voice/dictate'
import { study } from '../play'
import { replyTo, type Ask, type Session, type Step } from '../session'

const REF = /\[\[([^\]\n]+)\]\]/g

export function useFollow({ asks }: Session): void {
  const app = useApp()
  const jobs = useEnsemble((s) => s.jobs)
  const messages = useEnsemble((s) => s.messages)
  useEffect(() => study.follow((thread, { text, how }) => app.runner.send(thread, text, false, [], how)), [app, asks, jobs, messages])
}

interface Props {
  session: Session
  at: number
  step: Step
  mark?: boolean
}

export function Asked({ session: x, at, step, mark = false }: Props) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const someone = useEnsemble((s) => s.accounts.length > 0)
  const asks = x.asks.filter((a) => a.step === at)
  const { turn, given } = step
  const done = useEnsemble((s) => asks.every((a) => replyTo(x, a, s).state === 'done'))
  if (!asks.length) {
    if (!someone) return null
    return (
      <Offers
        offers={[
          mark && given.type === 'explain' && given.text.trim() ? { label: t('learn.mark'), onTake: () => study.ask([at], 'grade', gradeRequest([step], lang)) } : null,
          { label: t('learn.explain'), onTake: () => study.ask([at], 'explain', explainRequest(step, lang)) },
        ]}
      />
    )
  }
  return (
    <section className="asked" aria-live="polite">
      {asks.map((ask, i) => (
        <Reply key={i} session={x} ask={ask} subject={turn.set.subject} />
      ))}
      {done && <More at={at} onAsk={(said) => study.ask([at], 'explain', followRequest(turn, said, lang), said)} />}
    </section>
  )
}

export function Offers({ offers }: { offers: ({ label: string; onTake: () => void } | null)[] }) {
  return (
    <div className="asked__offers">
      <Mascot activity="wave" animate={false} size={22} />
      {offers.map((offer) => offer && (
        <button key={offer.label} data-own onClick={offer.onTake}>
          {offer.label}
        </button>
      ))}
    </div>
  )
}

function Reply({ session: x, ask, subject }: { session: Session; ask: Ask; subject: string }) {
  const t = useT()
  const jobs = useEnsemble((s) => s.jobs)
  const messages = useEnsemble((s) => s.messages)
  const live = useEnsemble((s) => s.live)
  const moving = useEnsemble((s) => s.settings.motion === 'full')
  const box = useRef<HTMLDivElement>(null)
  const { state, text, activity } = replyTo(x, ask, { jobs, messages, live })
  const stuck = state === 'waiting' || state === 'asks' || state === 'failed'
  const grade = ask.kind === 'grade'

  const running = x.stage !== 'end'
  useEffect(() => {
    if (running) box.current?.scrollIntoView({ block: 'nearest' })
  }, [state, running])

  const openChat = () => {
    const threadId = learnThread(subject)
    study.close()
    if (threadId) ui.set({ screen: null, tab: 'chat', threadId })
  }
  return (
    <>
      {ask.said && <p className="asked__said">{ask.said}</p>}
      <div className="asked__reply" ref={box}>
        <Mascot activity={FIGURE[state]} animate={moving && state === 'working'} size={28} />
        <div className="asked__text">
          {state === 'done' || (state === 'working' && text && !grade) ? (
            <Markdown text={text.replace(REF, '**$1**')} sure />
          ) : (
            <p>
              {{ working: t(grade ? 'learn.marking' : 'learn.thinking'), waiting: t('plan.waiting'), asks: t('plan.asks'), failed: t('error.title'), done: '' }[state]}
              {activity && <small>{activityLabel(t, activity)}</small>}
              {state === 'failed' && text && <small>{text}</small>}
              {!activity && state === 'working' && !grade && running && <small>{t('learn.goOn')}</small>}
            </p>
          )}
          {stuck && (
            <p className="asked__ways">
              {state === 'failed' && ask.job && (
                <button className="link-btn" data-own onClick={() => study.retry(ask.job!)}>
                  {t('error.retry')}
                </button>
              )}
              <button className="link-btn" data-own onClick={openChat}>
                {t('plan.openChat')}
              </button>
            </p>
          )}
        </div>
      </div>
    </>
  )
}

function More({ at, onAsk }: { at: number; onAsk: (said: string) => void }) {
  const t = useT()
  const { voice } = useApp().platform
  const key = `asked-${at}`
  const { text } = useDraft(key)
  useEffect(() => () => ui.edit(key, BLANK), [key])

  const send = async (e: FormEvent) => {
    e.preventDefault()
    await finishDictation(voice, key)
    const said = ui.draft(key).text.trim()
    if (!said) return
    ui.edit(key, BLANK)
    onAsk(said)
  }
  return (
    <form className="steer asked__more" data-own onSubmit={(e) => void send(e)}>
      <DictateState target={key} />
      <input value={text} placeholder={t('learn.askMore')} aria-label={t('learn.askMore')} onChange={(e) => ui.edit(key, { text: e.target.value })} />
      <DictateButton target={key} />
      <button className="composer__send" disabled={!text.trim()} aria-label={t('composer.send')}>
        <ArrowUp size={18} strokeWidth={2} />
      </button>
    </form>
  )
}
