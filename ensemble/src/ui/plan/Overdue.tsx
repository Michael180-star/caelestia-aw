import { useState } from 'react'
import { useEnsemble } from '../../core/store'
import type { PlanItem } from '../../core/types'
import { useT } from '../../i18n'
import { Tick } from './PlanItemRow'
import { useMoves } from './useMoves'
import { dayLabel, overdueTitle } from './words'

const FIRST = 3

export function Overdue({ items, today, onOpen }: { items: PlanItem[]; today: string; onOpen: (id: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const { move, discard, allToday } = useMoves(today)
  const [all, setAll] = useState(false)
  const title = overdueTitle(items, today, t)
  const mixed = title !== t('plan.fromYesterday')
  const shown = all || items.length <= FIRST + 1 ? items : items.slice(0, FIRST)
  return (
    <section className="overdue">
      <header>
        <h2>{title}</h2>
        {items.length > 1 && (
          <button className="link-btn" onClick={() => allToday(items)}>
            {t('plan.allToday')}
          </button>
        )}
      </header>
      {shown.map((item) => (
        <div key={item.id} className="overdue__row">
          <Tick item={item} />
          <button className="overdue__title" onClick={() => onOpen(item.id)}>
            {item.title}
            {mixed && <small>{dayLabel(item.day!, today, t, lang)}</small>}
          </button>
          <div className="overdue__do">
            <button onClick={() => move(item, today)}>{t('time.today')}</button>
            <button onClick={() => move(item, null)}>{t('plan.later')}</button>
            <button onClick={() => discard(item)}>{t('plan.drop')}</button>
          </div>
        </div>
      ))}
      {shown.length < items.length && (
        <button className="link-btn overdue__more" onClick={() => setAll(true)}>
          {t('plan.moreOpen', { n: items.length - shown.length })}
        </button>
      )}
    </section>
  )
}
