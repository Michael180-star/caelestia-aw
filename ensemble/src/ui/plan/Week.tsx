import { CalendarDays, Lock, PencilLine, Plus } from 'lucide-react'
import { weekday } from '../../core/plan/days'
import { markOf, type Streak } from '../../core/plan/streak'
import { holidayOn, progressOn, rowsOn, type PlanRow, type PlanState } from '../../core/plan/view'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { useMedia } from '../hooks'
import { dayShort } from '../schedule'
import { Tick } from './PlanItemRow'
import { Ring } from './Ring'
import { dragItem, useDropDay } from './useDropDay'
import { dayLabel, dayTitle, markLabel, weekLine } from './words'

const ICONS = { school: Lock, exam: PencilLine, event: CalendarDays }

interface Props {
  plan: PlanState
  streak: Streak
  now: number
  wide: boolean
  target: string | null
  onAdd: (day: string) => void
  onShow: (day: string) => void
  onOpen: (id: string) => void
}

export function Week({ days, ...props }: Props & { days: string[] }) {
  return (
    <div className={`week${props.wide ? ' week--wide' : ''}`}>
      {days.map((day) => (
        <WeekDay key={day} day={day} {...props} />
      ))}
    </div>
  )
}

function WeekDay({ day, plan, streak, now, wide, target, onAdd, onShow, onOpen }: Props & { day: string }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const today = dayKey(now)
  const { over, drop } = useDropDay(day, today)
  const [past, rows, progress, mark] = [day < today, rowsOn(plan, day), progressOn(plan, day), markOf(plan, streak, day, now)]
  const facts = [holidayOn(plan, day), mark !== 'planned' && markLabel(mark, progress, t)].filter(Boolean).join(', ')
  const name = dayTitle(day, today, t, lang).title
  const state = `${day === today ? ' is-today' : ''}${past ? ' is-past' : ''}${over ? ' is-over' : ''}${target === day ? ' is-target' : ''}`
  return (
    <section className={`week-day${state}`} aria-label={name} {...drop}>
      <header>
        <button className="week-day__head" onClick={() => onShow(day)} title={facts || undefined}>
          <Ring mark={mark} progress={progress}>
            {Number(day.slice(8))}
          </Ring>
          <span>
            <strong>{wide ? dayShort(weekday(day), lang) : name}</strong>
            {!wide && facts && <small>{facts}</small>}
          </span>
        </button>
        {!past && (
          <button className="icon-btn week-day__add" onClick={() => onAdd(day)} aria-label={`${dayLabel(day, today, t, lang)}: ${t('plan.add')}`} title={t('plan.add')}>
            <Plus size={18} />
          </button>
        )}
      </header>
      {(wide || !past) && rows.length > 0 && (
        <ul>
          {rows.map((row) => (
            <WeekRow key={row.id} row={row} onOpen={onOpen} onShow={() => onShow(day)} />
          ))}
        </ul>
      )}
    </section>
  )
}

function WeekRow({ row, onOpen, onShow }: { row: PlanRow; onOpen: (id: string) => void; onShow: () => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const mouse = useMedia('(pointer: fine)')
  const { title, sub } = weekLine(row, t, lang)
  const own = row.type === 'item' ? row.item : null
  const Icon = own ? null : ICONS[row.type as keyof typeof ICONS]
  const open = own ? () => onOpen(own.id) : row.type === 'exam' && row.exam.item ? () => onOpen(row.exam.item!) : onShow
  return (
    <li className={`week-row week-row--${row.type}${own && own.doneAt !== null ? ' is-done' : ''}`} {...(own && mouse ? dragItem(own.id) : {})}>
      {own ? <Tick item={own} /> : Icon && <Icon size={15} strokeWidth={1.8} />}
      <button onClick={open}>
        <span className="week-row__title">{title}</span>
        {sub && <span className="week-row__sub">{sub}</span>}
      </button>
    </li>
  )
}
