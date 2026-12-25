import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useEnsemble } from '../../core/store'
import type { PlanItem } from '../../core/types'
import { useT } from '../../i18n'
import { useMedia } from '../hooks'
import { Tick } from './PlanItemRow'
import { dragItem, useDropDay } from './useDropDay'
import { useMoves } from './useMoves'
import { dayLabel, factsOf } from './words'

interface Props {
  items: PlanItem[]
  day: string
  today: string
  onOpen: (id: string) => void
}

export function Inbox(props: Props) {
  const t = useT()
  const { over, drop } = useDropDay(null, props.today)
  return (
    <section className={`inbox${over ? ' is-over' : ''}`} {...drop}>
      <h2>{t('plan.inbox')}</h2>
      {props.items.length ? <InboxRows {...props} /> : <p>{t('plan.inboxEmpty')}</p>}
    </section>
  )
}

export function FoldedInbox(props: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <section className="inbox inbox--folded">
      <button className="inbox__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t('plan.inboxCount', { n: props.items.length })} <ChevronDown size={16} />
      </button>
      {open && <InboxRows {...props} />}
    </section>
  )
}

function InboxRows({ items, day, today, onOpen }: Props) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const mouse = useMedia('(pointer: fine)')
  const { move } = useMoves(today)
  return (
    <ul>
      {items.map((item) => {
        const facts = factsOf(item, today, t, lang)
        return (
          <li key={item.id} className="inbox-row" {...(mouse ? dragItem(item.id) : {})}>
            <Tick item={item} />
            <button className="inbox-row__title" onClick={() => onOpen(item.id)}>
              {item.title}
              {facts && <small>{facts}</small>}
            </button>
            <button className="pill" onClick={() => move(item, day)}>
              {dayLabel(day, today, t, lang)}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
