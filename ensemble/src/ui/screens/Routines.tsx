import { useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { ChevronDown, Plus } from 'lucide-react'
import { patchRoutine, patchSettings, removeRoutine, upsertRoutine } from '../../core/actions'
import { cloudReady } from '../../core/accounts'
import { MAIN_THREAD } from '../../core/defaults'
import { uid } from '../../core/ids'
import { parseRoutine } from '../../core/parseRoutine'
import { ALL_DAYS, nextRun } from '../../core/schedule'
import { useEnsemble } from '../../core/store'
import type { Routine, Schedule } from '../../core/types'
import { useT, type Key } from '../../i18n'
import { Field, Row, Section, Segmented, Select, Toggle } from '../components/Form'
import { Page } from '../components/Page'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { titleFrom } from '../format'
import { useNow } from '../hooks'
import { dayShort, dayTime, KINDS, kindOf, scheduleSentence, toLocalInput, WEEK_ORDER, withKind, type Kind } from '../schedule'
import { ui } from '../state'

const FALLBACK: Schedule = { type: 'daily', time: '09:00', days: ALL_DAYS }
const KIND_LABEL: Record<Kind, Key> = { daily: 'schedule.daily', weekdays: 'schedule.weekdays', weekly: 'schedule.weekly', interval: 'schedule.interval', once: 'schedule.once' }
const TEMPLATES: [Key, Key][] = [
  ['routines.tpl.review', 'routines.tplText.review'],
  ['routines.tpl.reminder', 'routines.tplText.reminder'],
  ['routines.tpl.news', 'routines.tplText.news'],
]

const HOURS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))

const useCloud = () => useEnsemble((s) => s.repo !== null && s.accounts.some((a) => cloudReady(a, s.secrets)))
const sameSchedule = (a: Schedule | null, b: Schedule | null) => JSON.stringify(a) === JSON.stringify(b)

function blankRoutine(): Routine {
  const now = Date.now()
  return { id: uid('r'), title: '', prompt: '', schedule: FALLBACK, runOn: 'auto', enabled: true, threadId: MAIN_THREAD, lastRunAt: null, createdAt: now, updatedAt: now }
}

export function Routines() {
  const t = useT()
  const now = useNow()
  const pauseAll = useEnsemble((s) => s.settings.pauseAll)
  const cloud = useCloud()
  const all = useEnsemble((s) => s.routines)
  const [editing, setEditing] = useState<Routine | null>(null)
  const brief = all.brief && !all.brief.deletedAt ? all.brief : null
  const routines = Object.values(all)
    .filter((r) => !r.deletedAt)
    .sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin) || a.createdAt - b.createdAt)

  return (
    <Page title={t('screen.routines')} onBack={() => ui.set({ screen: null })}>
      <Section>
        <Row label={t('routines.pauseAll')} hint={t('routines.pauseAllHint')}>
          <Toggle on={pauseAll} onChange={(on) => patchSettings({ pauseAll: on })} />
        </Row>
      </Section>
      <div className="routine-list">
        {routines.map((r) => (
          <RoutineCard key={r.id} routine={r} now={now} paused={pauseAll} onOpen={() => setEditing(r)} />
        ))}
      </div>
      <button className="add-card" onClick={() => setEditing(blankRoutine())}>
        <Plus size={18} /> {t('routines.new')}
      </button>
      {!cloud && <p className="form-note">{t('routines.pcOnly')}</p>}
      <AnimatePresence>
        {editing && <RoutineEditor key={editing.id} routine={editing} onClose={() => setEditing(null)} onBrief={brief ? () => setEditing(brief) : undefined} />}
      </AnimatePresence>
    </Page>
  )
}

function RoutineCard({ routine: r, now, paused, onOpen }: { routine: Routine; now: number; paused: boolean; onOpen: () => void }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const next = r.enabled && !paused ? nextRun(r.schedule, now) : null
  const meta = [
    paused ? t('routines.paused') : !r.enabled ? t('routines.off') : next ? t('routines.nextRun', { when: dayTime(next, now, t, lang) }) : t('routines.noNext'),
    r.lastRunAt && t('routines.lastRun', { when: dayTime(r.lastRunAt, now, t, lang) }),
    r.runOn === 'pc' ? t('routines.onlyPc') : r.runOn === 'cloud' ? t('routines.onlyCloud') : null,
  ]
  return (
    <div className={`routine${r.enabled && !paused ? '' : ' is-off'}`}>
      <button className="routine__main" onClick={onOpen}>
        <span className="routine__title">{r.title}</span>
        <span className="routine__when">{scheduleSentence(r.schedule, now, t, lang)}</span>
        <span className="routine__meta">{meta.filter(Boolean).join(' · ')}</span>
      </button>
      <span className="routine__switch">
        <Toggle on={r.enabled} label={r.title} onChange={(enabled) => patchRoutine(r.id, { enabled })} />
      </span>
    </div>
  )
}

function RoutineEditor({ routine, onClose, onBrief }: { routine: Routine; onClose: () => void; onBrief?: () => void }) {
  const t = useT()
  const app = useApp()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const cloud = useCloud()
  const threads = useEnsemble((s) => s.threads)
  const exists = useEnsemble((s) => !!s.routines[routine.id])
  const input = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(routine.prompt)
  const [base, setBase] = useState(routine.prompt)
  const [title, setTitle] = useState(routine.title)
  const [pinned, setPinned] = useState<Schedule | null>(exists ? routine.schedule : null)
  const [kind, setKind] = useState<Kind | null>(null)
  const [runOn, setRunOn] = useState(routine.runOn)
  const [threadId, setThreadId] = useState(threads[routine.threadId] && !threads[routine.threadId].deletedAt ? routine.threadId : MAIN_THREAD)
  const [more, setMore] = useState(false)

  const parsed = useMemo(() => parseRoutine(text, now, lang), [text, now, lang])
  const schedule = pinned ?? parsed.schedule ?? FALLBACK
  const shown = kind ?? kindOf(schedule)
  const prompt = (pinned ? text : parsed.prompt).trim()
  const name = title.trim() || titleFrom(parsed.understood ? parsed.prompt : text) || routine.title
  const retimed = schedule.type === 'once' && (routine.schedule.type !== 'once' || schedule.at !== routine.schedule.at)
  const past = retimed && schedule.at <= Date.now()
  const valid = !!name && (!!routine.builtin || !!prompt) && !past && (!!pinned || parsed.understood) && (schedule.type === 'once' || schedule.days.length > 0)
  const next = nextRun(schedule, now)
  const offerText = !!pinned && text !== base && parsed.schedule !== null && !sameSchedule(parsed.schedule, pinned)
  const note = past ? t('routines.past') : pinned ? null : !parsed.understood ? t('routines.unclear') : !parsed.schedule && text.trim() ? t('routines.noTime') : null

  const pin = (value: Schedule) => {
    if (!pinned && parsed.schedule) {
      setText(parsed.prompt)
      setBase(parsed.prompt)
    }
    setPinned(value)
  }

  const pick = (k: Kind) => {
    setKind(k)
    pin(withKind(schedule, k, Date.now()))
  }

  const toggleDay = (day: number) => {
    if (schedule.type === 'once' || (schedule.days.length === 1 && schedule.days[0] === day)) return
    pin({ ...schedule, days: schedule.days.includes(day) ? schedule.days.filter((d) => d !== day) : [...schedule.days, day] })
  }

  const fromText = () => {
    setPinned(null)
    setKind(null)
  }

  const template = (key: Key) => {
    const value = t(key)
    fromText()
    setText(value)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(value.length, value.length)
    })
  }

  const save = () => {
    const fields = { title: name, schedule, runOn: !cloud && runOn === 'cloud' ? ('auto' as const) : runOn, threadId, ...(routine.builtin ? {} : { prompt }), ...(retimed ? { enabled: true } : {}) }
    if (exists) patchRoutine(routine.id, fields)
    else upsertRoutine({ ...routine, ...fields })
    onClose()
  }

  return (
    <Sheet
      title={exists ? t('routines.edit') : t('routines.new')}
      onClose={onClose}
      footer={
        <>
          {exists && (
            <button
              className="btn btn--ghost"
              onClick={() => {
                app.runner.runRoutine(routine.id)
                ui.toast(t('routines.started'))
              }}
            >
              {t('routines.runNow')}
            </button>
          )}
          <button className="btn btn--primary" disabled={!valid} onClick={save}>
            {t('common.save')}
          </button>
        </>
      }
    >
      {routine.builtin ? (
        <p className="form-note">{t(routine.builtin === 'checkin' ? 'routines.checkinNote' : 'routines.builtinNote')}</p>
      ) : (
        <Field label={t('routines.ask')}>
          <textarea
            ref={input}
            className="field field--area routine-ask"
            rows={3}
            autoFocus={!exists && app.platform.kind === 'desktop'}
            value={text}
            placeholder={t('routines.askPlaceholder')}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
      )}
      {!exists && !text.trim() && (
        <div className="templates">
          {onBrief && (
            <button className="template" onClick={onBrief}>
              {t('routine.brief')}
            </button>
          )}
          {TEMPLATES.map(([label, body]) => (
            <button key={label} className="template" onClick={() => template(body)}>
              {t(label)}
            </button>
          ))}
        </div>
      )}
      <section className="when-card">
        <div className="when-card__head">
          {name && <span className="when-card__title">{name}</span>}
          <span className="when-card__sentence">{scheduleSentence(schedule, now, t, lang)}</span>
          <span className="when-card__next">{next ? t('routines.nextRun', { when: dayTime(next, now, t, lang) }) : t('routines.noNext')}</span>
          {note && <span className="when-card__note">{note}</span>}
          {offerText && (
            <button className="link-btn" onClick={fromText}>
              {t('routines.fromText')}
            </button>
          )}
        </div>
        <div className="when-kinds" role="radiogroup">
          {KINDS.map((k) => (
            <button key={k} role="radio" aria-checked={shown === k} className={`when-kind${shown === k ? ' is-on' : ''}`} onClick={() => pick(k)}>
              {t(KIND_LABEL[k])}
            </button>
          ))}
        </div>
        {schedule.type === 'daily' && (
          <label className="when-row">
            {t('routines.time')}
            <input className="field field--time" type="time" value={schedule.time} onChange={(e) => e.target.value && pin({ ...schedule, time: e.target.value })} />
          </label>
        )}
        {schedule.type === 'interval' && (
          <div className="field-grid">
            <Field label={t('routines.everyHours')}>
              <Select value={String(schedule.everyHours)} onChange={(n) => pin({ ...schedule, everyHours: Number(n) })} options={HOURS} />
            </Field>
            <Field label={t('routines.from')}>
              <input className="field" type="time" value={schedule.from} onChange={(e) => e.target.value && pin({ ...schedule, from: e.target.value })} />
            </Field>
            <Field label={t('routines.to')}>
              <input className="field" type="time" value={schedule.to} onChange={(e) => e.target.value && pin({ ...schedule, to: e.target.value })} />
            </Field>
          </div>
        )}
        {schedule.type === 'once' && (
          <label className="when-row">
            {t('routines.at')}
            <input className="field field--time" type="datetime-local" value={toLocalInput(schedule.at)} onChange={(e) => e.target.value && pin({ type: 'once', at: new Date(e.target.value).getTime() })} />
          </label>
        )}
        {(shown === 'weekly' || shown === 'interval') && schedule.type !== 'once' && (
          <div className="days">
            {WEEK_ORDER.map((d) => (
              <button key={d} className={`days__day${schedule.days.includes(d) ? ' is-on' : ''}`} aria-pressed={schedule.days.includes(d)} onClick={() => toggleDay(d)}>
                {dayShort(d, lang)}
              </button>
            ))}
          </div>
        )}
      </section>
      <button className="more-toggle" aria-expanded={more} onClick={() => setMore((m) => !m)}>
        {t('routines.more')} <ChevronDown size={16} />
      </button>
      {more && (
        <>
          <Field label={t('routines.title')}>
            <input className="field" value={title} placeholder={name} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={t('routines.where')} hint={cloud ? undefined : t('routines.pcOnly')}>
            <Segmented
              value={cloud ? runOn : 'pc'}
              onChange={(value) => cloud && setRunOn(value)}
              options={[
                { value: 'auto', label: t('routines.auto') },
                { value: 'pc', label: t('output.pc') },
                { value: 'cloud', label: t('output.cloud') },
              ]}
            />
          </Field>
          <Field label={t('routines.channel')}>
            <Select
              value={threadId}
              onChange={setThreadId}
              options={Object.values(threads)
                .filter((th) => !th.deletedAt)
                .map((th) => ({ value: th.id, label: th.kind === 'main' ? t('thread.main') : `# ${th.title}` }))}
            />
          </Field>
          {exists && !routine.builtin && (
            <button
              className="link-btn danger-text"
              onClick={() => {
                removeRoutine(routine.id)
                onClose()
              }}
            >
              {t('routines.delete')}
            </button>
          )}
        </>
      )}
    </Sheet>
  )
}
