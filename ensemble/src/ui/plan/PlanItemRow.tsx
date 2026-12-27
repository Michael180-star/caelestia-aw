import { BookOpen } from 'lucide-react'
import { useEnsemble } from '../../core/store'
import type { PlanItem } from '../../core/types'
import { useT } from '../../i18n'
import { CheckIcon } from '../icons'
import { LearnButton, useLesson } from '../learn/inPlan'
import { Mascot } from '../mascot/Mascot'
import { celebrate } from './Celebration'
import { tick } from './cheer'
import { factsOf } from './words'

export function Tick({ item }: { item: PlanItem }) {
  const t = useT()
  const done = item.doneAt !== null
  const toggle = () => {
    const cheer = tick(item.id, !done)
    if (cheer) celebrate(cheer, t)
  }
  return (
    <button className="tick" role="checkbox" aria-checked={done} aria-label={item.title} onClick={toggle}>
      <span>
        <CheckIcon size={16} strokeWidth={2.6} />
      </span>
    </button>
  )
}

export function PlanItemRow({ item, today, onOpen }: { item: PlanItem; today: string; onOpen: (id: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const lesson = useLesson(item)
  const facts = factsOf(item, today, t, lang)
  return (
    <div className={`plan-item${item.doneAt === null ? '' : ' is-done'}`}>
      <Tick item={item} />
      <button className="plan-item__main" onClick={() => onOpen(item.id)}>
        <span className="plan-item__text">
          <span className="plan-item__title">{item.title}</span>
          {facts && <span className="plan-item__sub">{facts}</span>}
        </span>
        {lesson ? null : item.kind === 'study' ? <BookOpen size={17} strokeWidth={1.7} className="plan-item__icon" /> : item.by === 'claude' && <Mascot activity="wave" animate={false} size={18} />}
      </button>
      {lesson && <LearnButton item={item} lesson={lesson} />}
    </div>
  )
}
