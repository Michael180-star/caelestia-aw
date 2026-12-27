import { useMemo } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'
import { MAIN_THREAD } from '../../core/defaults'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { activityLabel } from '../chat/activity'
import { Markdown } from '../chat/Markdown'
import { linkTitles } from '../chat/titles'
import { Mascot } from '../mascot/Mascot'
import type { Activity } from '../mascot/sprites'
import { ui, useUi } from '../state'
import { planAnswer, type Answer as State } from './ask'

export const FIGURE: Record<State['state'], Activity> = { working: 'type', waiting: 'sleep', asks: 'wave', done: 'wave', failed: 'coffee' }

export function Answer() {
  const t = useT()
  const jobId = useUi((s) => s.planJob)
  const jobs = useEnsemble((s) => s.jobs)
  const messages = useEnsemble((s) => s.messages)
  const live = useEnsemble((s) => s.live)
  const tasks = useEnsemble((s) => s.tasks)
  const sets = useEnsemble((s) => s.sets)
  const moving = useEnsemble((s) => s.settings.motion === 'full')
  const answer = useMemo(() => planAnswer({ jobs, messages, live }, jobId), [jobs, messages, live, jobId])
  const said = answer && { working: t('plan.working'), waiting: t('plan.waiting'), asks: t('plan.asks'), failed: t('error.title'), done: '' }[answer.state]
  return (
    <AnimatePresence>
      {answer && (
        <motion.div key={jobId} className="plan-answer" aria-live="polite" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.18 }}>
          <Mascot activity={FIGURE[answer.state]} animate={moving && answer.state === 'working'} size={28} />
          <div className="plan-answer__body">
            {answer.state === 'done' ? (
              <Markdown text={linkTitles(answer.text, [], tasks, sets).text} />
            ) : (
              <p>
                {said}
                {answer.activity && <small>{activityLabel(t, answer.activity)}</small>}
                {answer.state === 'failed' && answer.text && <small>{answer.text}</small>}
              </p>
            )}
            {(answer.state === 'waiting' || answer.state === 'asks' || answer.state === 'failed') && (
              <button className="link-btn" onClick={() => ui.set({ screen: null, tab: 'chat', threadId: MAIN_THREAD })}>
                {t('plan.openChat')}
              </button>
            )}
          </div>
          {answer.state !== 'working' && (
            <button className="icon-btn" onClick={() => ui.set({ planJob: null })} aria-label={t('common.close')}>
              <X size={17} />
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
