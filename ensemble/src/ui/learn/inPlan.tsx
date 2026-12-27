import { useMemo } from 'react'
import { BookOpen } from 'lucide-react'
import { lessonFor, missingFor, readyForExam, type Lesson } from '../../core/learn/plan'
import type { Exam } from '../../core/plan/view'
import type { PlanItem } from '../../core/types'
import { useT } from '../../i18n'
import { useLearn, useNow } from '../hooks'
import { ui } from '../state'
import { study } from './play'
import { ReadyRing } from './ReadyRing'

export function useLesson(item: PlanItem): Lesson | null {
  const s = useLearn()
  const now = useNow()
  return useMemo(() => (item.doneAt === null ? lessonFor(s, item, now) : null), [s, item, now])
}

export function useReady(exam: Exam): { subject: string; ready: number } | null {
  const s = useLearn()
  const now = useNow()
  return useMemo(() => readyForExam(s, exam, now), [s, exam, now])
}

export function LearnButton({ item, lesson }: { item: PlanItem; lesson: Lesson }) {
  const t = useT()
  return (
    <button className="btn btn--ghost btn--small plan-item__learn" onClick={() => study.lesson(lesson, item.id)}>
      {t('screen.learn')}
    </button>
  )
}

export function LearnOffer({ item, onClose }: { item: PlanItem; onClose: () => void }) {
  const t = useT()
  const s = useLearn()
  const now = useNow()
  const lesson = useLesson(item)
  const missing = item.doneAt === null && !lesson ? missingFor(s, item, now) : null
  if (!lesson && !missing) return null
  const go = () => {
    onClose()
    if (lesson) study.lesson(lesson, item.id)
    else ui.openTopic(missing!)
  }
  return (
    <div className="item-learn">
      <BookOpen size={18} strokeWidth={1.7} />
      <span>{lesson ? lesson.sets.map((id) => s.sets[id].title).join(', ') : t('plan.noSet')}</span>
      <button className="btn btn--primary btn--small" onClick={go}>
        {t(lesson ? 'plan.learnNow' : 'learn.build')}
      </button>
    </div>
  )
}

export function ExamReady({ exam }: { exam: Exam }) {
  const t = useT()
  const known = useReady(exam)
  if (!known) return null
  const label = t('plan.readyFor', { share: `${Math.round(known.ready * 100)} %` })
  return (
    <button className="plan-exam__ready" title={label} aria-label={`${exam.title}, ${label}`} onClick={() => ui.openSubject(known.subject)}>
      <ReadyRing share={known.ready} size={38} />
    </button>
  )
}
