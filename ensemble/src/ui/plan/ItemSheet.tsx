import { useRef, useState } from 'react'
import { CalendarSearch } from 'lucide-react'
import { daysFrom, weekday } from '../../core/plan/days'
import { useEnsemble } from '../../core/store'
import type { DayPart, PlanItem } from '../../core/types'
import { useT } from '../../i18n'
import { Field, Row, Segmented, Select, Toggle } from '../components/Form'
import { Sheet } from '../components/Sheet'
import { LearnOffer } from '../learn/inPlan'
import { dayShort, WEEK_ORDER } from '../schedule'
import { draftOf, saveDraft, type Draft, type Scope } from './moves'
import { useMoves } from './useMoves'
import { dayLabel, minutesLabel, partLabel } from './words'

const PARTS: DayPart[] = ['morning', 'afternoon', 'evening']
const LENGTHS = [15, 30, 45, 60, 90, 120, 180]

export function ItemSheet({ item, today, onClose }: { item: PlanItem; today: string; onClose: () => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const { move, discard, end } = useMoves(today)
  const [draft, setDraft] = useState(() => draftOf(item))
  const [scope, setScope] = useState<Scope>('once')
  const picker = useRef<HTMLInputElement>(null)
  const repeats = !!item.series
  const weekly = repeats ? scope === 'always' : draft.days.length > 0
  const edit = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const near = daysFrom(today, 7)
  const far = item.day && !near.includes(item.day) ? dayLabel(item.day, today, t, lang) : null
  const lengths = [...new Set([...LENGTHS, ...(draft.minutes ? [draft.minutes] : [])])].sort((a, b) => a - b)

  const goTo = (day: string | null) => {
    saveDraft(item, draft, scope)
    move(item, day)
    onClose()
  }

  const save = () => {
    saveDraft(item, draft, scope)
    onClose()
  }

  const remove = () => {
    if (repeats && scope === 'always') end(item)
    else discard(item)
    onClose()
  }

  const toggleDay = (day: number) => {
    const days = draft.days.includes(day) ? draft.days.filter((d) => d !== day) : [...draft.days, day]
    if (days.length) edit({ days })
  }

  return (
    <Sheet
      title={t('plan.edit')}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost btn--danger item-sheet__remove" onClick={remove}>
            {t(repeats && scope === 'always' ? 'plan.stop' : 'common.delete')}
          </button>
          <button className="btn btn--primary" onClick={save}>
            {t('common.save')}
          </button>
        </>
      }
    >
      <LearnOffer item={item} onClose={onClose} />
      {repeats && (
        <Segmented
          value={scope}
          onChange={setScope}
          options={[
            { value: 'once', label: t('plan.once') },
            { value: 'always', label: t('plan.always') },
          ]}
        />
      )}
      {!weekly && (
        <div className="item-days">
          <div className="day-strip">
            {near.map((d) => (
              <button key={d} className={`day-strip__day${d === item.day ? ' is-on' : ''}${d === today ? ' is-today' : ''}`} aria-pressed={d === item.day} aria-label={dayLabel(d, today, t, lang)} onClick={() => goTo(d)}>
                <span className="day-strip__name">{d === today ? t('time.today') : dayShort(weekday(d), lang)}</span>
                <span className="day-strip__number">{Number(d.slice(8))}</span>
              </button>
            ))}
          </div>
          <div className="item-days__else">
            <button className={`when-kind${item.day ? '' : ' is-on'}`} aria-pressed={!item.day} onClick={() => goTo(null)}>
              {t('plan.noDay')}
            </button>
            <span>
              <input ref={picker} type="date" tabIndex={-1} aria-hidden min={today} value={item.day ?? ''} onChange={(e) => e.target.value && goTo(e.target.value)} />
              <button className={`when-kind${far ? ' is-on' : ''}`} aria-pressed={!!far} onClick={() => picker.current?.showPicker()}>
                <CalendarSearch size={16} strokeWidth={1.8} /> {far ?? t('plan.otherDay')}
              </button>
            </span>
          </div>
        </div>
      )}
      <input className="field item-sheet__title" value={draft.title} aria-label={t('routines.title')} onChange={(e) => edit({ title: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
      <Field label={t('plan.when')}>
        <div className="when-kinds when-kinds--plain" role="radiogroup">
          <button role="radio" aria-checked={!draft.part && !draft.time} className={`when-kind${draft.part || draft.time ? '' : ' is-on'}`} onClick={() => edit({ part: null, time: null, fixed: false })}>
            {t('plan.anyPart')}
          </button>
          {PARTS.map((p) => (
            <button key={p} role="radio" aria-checked={draft.part === p && !draft.time} className={`when-kind${draft.part === p && !draft.time ? ' is-on' : ''}`} onClick={() => edit({ part: p, time: null, fixed: false })}>
              {partLabel(p, t)}
            </button>
          ))}
          <input className={`field field--time${draft.time ? ' is-on' : ''}`} type="time" aria-label={t('routines.time')} value={draft.time ?? ''} onChange={(e) => edit(e.target.value ? { time: e.target.value, fixed: true } : { time: null, fixed: false })} />
        </div>
      </Field>
      <div className="card">
        <Row label={t('plan.length')}>
          <Select value={String(draft.minutes ?? '')} onChange={(n) => edit({ minutes: n ? Number(n) : null })} options={[{ value: '', label: t('plan.noLength') }, ...lengths.map((n) => ({ value: String(n), label: minutesLabel(n) }))]} />
        </Row>
        {!repeats && draft.kind === 'todo' && (
          <Row label={t('plan.weekly')}>
            <Toggle on={weekly} label={t('plan.weekly')} onChange={(on) => edit({ days: on ? [weekday(draft.day ?? today)] : [] })} />
          </Row>
        )}
        {weekly && (
          <div className="row-item">
            <div className="days item-sheet__days">
              {WEEK_ORDER.map((d) => (
                <button key={d} className={`days__day${draft.days.includes(d) ? ' is-on' : ''}`} aria-pressed={draft.days.includes(d)} onClick={() => toggleDay(d)}>
                  {dayShort(d, lang)}
                </button>
              ))}
            </div>
          </div>
        )}
        <Row label={t('plan.fixed')} hint={t('plan.fixedHint')}>
          <Toggle on={draft.fixed} label={t('plan.fixed')} onChange={(fixed) => edit({ fixed })} />
        </Row>
        {!repeats && !weekly && item.day && draft.kind !== 'study' && (
          <Row label={t('plan.isTest')} hint={t('plan.isTestHint')}>
            <Toggle on={draft.kind === 'test'} label={t('plan.isTest')} onChange={(on) => edit({ kind: on ? 'test' : 'todo' })} />
          </Row>
        )}
      </div>
      <textarea className="field field--area" rows={2} value={draft.note} placeholder={t('plan.note')} aria-label={t('plan.note')} onChange={(e) => edit({ note: e.target.value })} />
    </Sheet>
  )
}
