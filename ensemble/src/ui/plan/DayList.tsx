import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CalendarDays, ChevronDown, Lock, PencilLine } from 'lucide-react'
import type { Exam, PlanRow, School } from '../../core/plan/view'
import { useEnsemble } from '../../core/store'
import type { FeedEvent } from '../../core/types'
import { useT } from '../../i18n'
import { ExamReady } from '../learn/inPlan'
import { PlanItemRow } from './PlanItemRow'
import { gutters, lessonBlocks, schoolWords, timeLabel } from './words'

const FOLD = { initial: { height: 0, opacity: 0 }, animate: { height: 'auto', opacity: 1 }, exit: { height: 0, opacity: 0 }, transition: { duration: 0.2 } }

export function DayList({ rows, today, onOpen }: { rows: PlanRow[]; today: string; onOpen: (id: string) => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const labels = gutters(rows, t, lang)
  const bare = labels.every((l) => !l)
  return (
    <ul className={`plan-list${bare ? ' plan-list--bare' : ''}`}>
      <AnimatePresence initial={false}>
        {rows.map((row, i) => (
          <motion.li key={row.id} {...FOLD}>
            <div className="plan-row">
              {!bare && <span className="plan-row__at">{labels[i]}</span>}
              {row.type === 'item' ? (
                <PlanItemRow item={row.item} today={today} onOpen={onOpen} />
              ) : row.type === 'school' ? (
                <SchoolRow school={row.school} />
              ) : row.type === 'exam' ? (
                <ExamRow exam={row.exam} onOpen={onOpen} />
              ) : (
                <EventRow event={row.event} />
              )}
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  )
}

function SchoolRow({ school }: { school: School }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const [open, setOpen] = useState(false)
  const { title, sub } = schoolWords(school, t, lang)
  return (
    <div className="plan-school">
      <button className="plan-school__head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Lock size={16} strokeWidth={1.8} />
        <span className="plan-item__text">
          <span className="plan-item__title">{title}</span>
          {sub && <span className="plan-item__sub">{sub}</span>}
        </span>
        <ChevronDown size={17} className="plan-school__chev" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul className="plan-school__lessons" {...FOLD}>
            {lessonBlocks([...school.lessons, ...school.off]).map((l) => (
              <li key={l.id} className={`is-${l.state}`}>
                <span>{l.from && timeLabel(l.from, lang)}</span>
                <span>{l.title}</span>
                <span>{[l.place, l.state !== 'normal' && t(`plan.state.${l.state}`)].filter(Boolean).join(', ')}</span>
                {l.note && <small>{l.note}</small>}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}

function ExamRow({ exam, onOpen }: { exam: Exam; onOpen: (id: string) => void }) {
  const Tag = exam.item ? 'button' : 'div'
  return (
    <div className="plan-exam">
      <Tag className="plan-exam__main" onClick={exam.item ? () => onOpen(exam.item!) : undefined}>
        <PencilLine size={17} strokeWidth={1.8} />
        <span className="plan-item__text">
          <span className="plan-item__title">{exam.title}</span>
          {exam.note && <span className="plan-item__sub">{exam.note}</span>}
        </span>
      </Tag>
      <ExamReady exam={exam} />
    </div>
  )
}

function EventRow({ event }: { event: FeedEvent }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const sub = [event.from && event.to && t('plan.schoolUntil', { time: timeLabel(event.to, lang) }), event.place].filter(Boolean).join(', ')
  return (
    <div className="plan-event">
      <CalendarDays size={17} strokeWidth={1.8} />
      <span className="plan-item__text">
        <span className="plan-item__title">{event.title}</span>
        {sub && <span className="plan-item__sub">{sub}</span>}
      </span>
    </div>
  )
}
