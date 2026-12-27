import type { Level } from '../../core/learn/progress'
import type { Exam } from '../../core/plan/view'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { study } from './play'
import { ReadyRing } from './ReadyRing'
import { examDay, factsOf } from './words'

const TRIAL_FROM = 5

export function Ready({ level, exam, sets, first = sets, now }: { level: Level; exam: Exam | null; sets: string[]; first?: string[]; now: number }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const day = exam && examDay(exam, dayKey(now), t, lang)
  return (
    <div className="ready">
      <ReadyRing share={level.ready} size={96} />
      <div className="ready__text">
        <h2>{day ? t('learn.readyExam', { day }) : t('learn.readyNow')}</h2>
        <p>{factsOf({ exam: null, due: level.due, fresh: level.fresh }, t)}</p>
      </div>
      <div className="ready__do">
        <button className="btn btn--primary" onClick={() => study.start(first, 'learn')}>
          {t(level.due || level.fresh ? 'learn.go' : 'learn.anyway')}
        </button>
        {level.weak > 0 && (
          <button className="btn btn--ghost" onClick={() => study.start(sets, 'weak')}>
            {t('learn.weak')}
          </button>
        )}
        {level.total >= TRIAL_FROM && (
          <button className="btn btn--ghost" onClick={() => study.start(sets, 'test')}>
            {t('learn.trial')}
          </button>
        )}
      </div>
    </div>
  )
}
