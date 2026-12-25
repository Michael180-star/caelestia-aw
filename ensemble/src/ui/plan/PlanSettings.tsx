import { patchRoutine, patchSettings } from '../../core/actions'
import { useEnsemble } from '../../core/store'
import type { FeedId } from '../../core/types'
import { useT } from '../../i18n'
import { Row, Section, Toggle } from '../components/Form'
import { Sheet } from '../components/Sheet'
import { TopicEditor } from '../components/TopicEditor'
import { useNow } from '../hooks'
import { scheduleSentence } from '../schedule'
import { feedHint } from './feeds'

export function SourceRows({ onOpen }: { onOpen: (id: FeedId) => void }) {
  const t = useT()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const feeds = useEnsemble((s) => s.feeds)
  const status = useEnsemble((s) => s.feedStatus)
  return (
    <Section title={t('plan.sources')}>
      <Row label="WebUntis" hint={feedHint('untis', feeds.untis, status.untis, now, t, lang)} onClick={() => onOpen('untis')} />
      <Row label={t('plan.calendar')} hint={feedHint('calendar', feeds.calendar, status.calendar, now, t, lang)} onClick={() => onOpen('calendar')} />
    </Section>
  )
}

export function PlanSettings({ onOpen, onClose }: { onOpen: (id: FeedId) => void; onClose: () => void }) {
  const t = useT()
  const now = useNow()
  const settings = useEnsemble((s) => s.settings)
  const week = useEnsemble((s) => s.routines.week)
  const { language: lang, notify, planRemindAt, planStudy } = settings
  return (
    <Sheet title={t('plan.settings')} onClose={onClose}>
      <SourceRows onOpen={onOpen} />
      <Section title={t('plan.automatic')}>
        <Row label={t('plan.study')} hint={t('plan.studyHint')}>
          <Toggle on={planStudy} label={t('plan.study')} onChange={(on) => patchSettings({ planStudy: on })} />
        </Row>
        <Row label={t('plan.remind')} hint={t('plan.remindHint')}>
          {notify.plan && <input className="field field--time" type="time" aria-label={t('routines.time')} value={planRemindAt} onChange={(e) => e.target.value && patchSettings({ planRemindAt: e.target.value })} />}
          <Toggle on={notify.plan} label={t('plan.remind')} onChange={(on) => patchSettings({ notify: { ...notify, plan: on } })} />
        </Row>
        {week && !week.deletedAt && (
          <Row label={week.title} hint={t('plan.weekRoutine', { when: scheduleSentence(week.schedule, now, t, lang) })}>
            <Toggle on={week.enabled} label={week.title} onChange={(enabled) => patchRoutine('week', { enabled })} />
          </Row>
        )}
      </Section>
      <TopicEditor topic="planung" title={t('plan.prefs')} note={t('plan.prefsNote')} example={t('plan.prefsExample')} />
    </Sheet>
  )
}
