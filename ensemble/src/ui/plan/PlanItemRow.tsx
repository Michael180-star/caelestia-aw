import { BookOpen } from 'lucide-react'
import { tickPlan } from '../../core/plan/actions'
import { useEnsemble } from '../../core/store'
import type { PlanItem } from '../../core/types'
import { useT } from '../../i18n'
import { CheckIcon } from '../icons'
import { Mascot } from '../mascot/Mascot'
import { factsOf } from './words'

export function Tick({ item }: { item: PlanItem }) {
  const done = item.doneAt !== null
  return (
    <button className="tick" role="checkbox" aria-checked={done} aria-label={item.title} onClick={() => tickPlan(item.id, !done)}>
      <span>
        <CheckIcon size={16} strokeWidth={2.6} />
      </span>
    </button>
  )
}

export function PlanItemRow({ item, today, onOpen }: { item: PlanItem; today: string; onOpen: (id: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const facts = factsOf(item, today, t, lang)
  return (
    <div className={`plan-item${item.doneAt === null ? '' : ' is-done'}`}>
      <Tick item={item} />
      <button className="plan-item__main" onClick={() => onOpen(item.id)}>
        <span className="plan-item__text">
          <span className="plan-item__title">{item.title}</span>
          {facts && <span className="plan-item__sub">{facts}</span>}
        </span>
        {item.kind === 'study' ? <BookOpen size={17} strokeWidth={1.7} className="plan-item__icon" /> : item.by === 'claude' && <Mascot activity="wave" animate={false} size={18} />}
      </button>
    </div>
  )
}
