import { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { Plus } from 'lucide-react'
import { patchRoutine, patchSettings, removeRoutine, upsertRoutine } from '../../core/actions'
import { cloudReady } from '../../core/accounts'
import { MAIN_THREAD } from '../../core/defaults'
import { uid } from '../../core/ids'
import { nextRun, WEEKDAYS } from '../../core/schedule'
import { useEnsemble } from '../../core/store'
import type { Routine, Schedule } from '../../core/types'
import { useT } from '../../i18n'
import { Field, Row, Section, Segmented, Select, Toggle } from '../components/Form'
import { Page } from '../components/Page'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { stamp } from '../format'
import { useNow } from '../hooks'
import { dayShort, describeSchedule, toLocalInput, WEEK_ORDER } from '../schedule'
import { ui } from '../state'

function blankRoutine(runOn: Routine['runOn']): Routine {
  const now = Date.now()
  return {
    id: uid('r'),
    title: '',
    prompt: '',
    schedule: { type: 'daily', time: '09:00', days: WEEKDAYS },
    runOn,
    enabled: true,
    threadId: MAIN_THREAD,
    lastRunAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

export function Routines() {
  const t = useT()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const pauseAll = useEnsemble((s) => s.settings.pauseAll)
  const cloud = useEnsemble((s) => s.repo !== null && s.accounts.some((a) => cloudReady(a, s.secrets)))
  const all = useEnsemble((s) => s.routines)
  const [editing, setEditing] = useState<Routine | null>(null)
  const routines = Object.values(all)
    .filter((r) => !r.deletedAt)
    .sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin) || a.createdAt - b.createdAt)

  return (
    <Page
      title={t('screen.routines')}
      onBack={() => ui.set({ screen: null })}
      action={
        <button className="round round--small" onClick={() => setEditing(blankRoutine('auto'))} aria-label={t('routines.new')}>
          <Plus size={20} />
        </button>
      }
    >
      <Section>
        <Row label={t('routines.pauseAll')} hint={t('routines.pauseAllHint')}>
          <Toggle on={pauseAll} onChange={(on) => patchSettings({ pauseAll: on })} />
        </Row>
      </Section>
      <Section>
        {routines.map((r) => {
          const next = r.enabled && !pauseAll ? nextRun(r.schedule, now) : null
          return (
            <Row
              key={r.id}
              label={r.title}
              hint={[describeSchedule(r.schedule, t, lang), r.runOn === 'cloud' ? t('output.cloud') : r.runOn === 'pc' ? t('output.pc') : t('routines.auto'), next && t('routines.next', { when: stamp(next, now, lang, { yesterday: t('time.yesterday') }) })].filter(Boolean).join(' · ')}
              onClick={() => setEditing(r)}
            >
              <Toggle on={r.enabled} onChange={(on) => patchRoutine(r.id, { enabled: on })} />
            </Row>
          )
        })}
      </Section>
      {!cloud && <p className="form-note">{t('routines.pcOnly')}</p>}
      <AnimatePresence>{editing && <RoutineEditor key={editing.id} routine={editing} onClose={() => setEditing(null)} />}</AnimatePresence>
    </Page>
  )
}

function RoutineEditor({ routine, onClose }: { routine: Routine; onClose: () => void }) {
  const t = useT()
  const app = useApp()
  const lang = useEnsemble((s) => s.settings.language)
  const cloud = useEnsemble((s) => s.repo !== null && s.accounts.some((a) => cloudReady(a, s.secrets)))
  const threads = useEnsemble((s) => s.threads)
  const exists = useEnsemble((s) => !!s.routines[routine.id])
  const [draft, setDraft] = useState(routine)
  const set = (patch: Partial<Routine>) => setDraft((d) => ({ ...d, ...patch }))
  const setSchedule = (schedule: Schedule) => set({ schedule })
  const s = draft.schedule
  const retimed = s.type === 'once' && (routine.schedule.type !== 'once' || s.at !== routine.schedule.at)
  const past = retimed && s.at <= Date.now()
  const valid = draft.title.trim() && (draft.builtin || draft.prompt.trim()) && (s.type === 'once' ? !past : s.days.length > 0)

  const toggleDay = (day: number) => {
    if (s.type === 'once') return
    setSchedule({ ...s, days: s.days.includes(day) ? s.days.filter((d) => d !== day) : [...s.days, day] })
  }

  const changeType = (type: Schedule['type']) => {
    const days = s.type === 'once' ? WEEKDAYS : s.days
    if (type === 'daily') setSchedule({ type, time: s.type === 'daily' ? s.time : '09:00', days })
    if (type === 'interval') setSchedule({ type, everyHours: 3, from: '09:00', to: '18:00', days })
    if (type === 'once') setSchedule({ type, at: Date.now() + 3_600_000 })
  }

  const save = () => {
    upsertRoutine({ ...draft, title: draft.title.trim(), prompt: draft.prompt.trim(), runOn: !cloud && draft.runOn === 'cloud' ? 'auto' : draft.runOn, enabled: retimed || draft.enabled })
    onClose()
  }

  return (
    <Sheet
      title={exists ? draft.title || t('routines.edit') : t('routines.new')}
      onClose={onClose}
      footer={
        <>
          {exists && !draft.builtin && (
            <button
              className="btn btn--ghost btn--danger"
              onClick={() => {
                removeRoutine(draft.id)
                onClose()
              }}
            >
              {t('common.delete')}
            </button>
          )}
          {exists && (
            <button
              className="btn btn--ghost"
              onClick={() => {
                app.runner.runRoutine(draft.id)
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
      <Field label={t('routines.title')}>
        <input className="field" value={draft.title} placeholder={t('routines.titlePlaceholder')} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      {draft.builtin ? (
        <p className="form-note">{t('routines.builtinNote')}</p>
      ) : (
        <Field label={t('routines.prompt')}>
          <textarea className="field field--area" rows={4} value={draft.prompt} placeholder={t('routines.promptPlaceholder')} onChange={(e) => set({ prompt: e.target.value })} />
        </Field>
      )}
      <Field label={t('routines.when')}>
        <Segmented
          value={s.type}
          onChange={changeType}
          options={[
            { value: 'daily', label: t('schedule.daily') },
            { value: 'interval', label: t('schedule.interval') },
            { value: 'once', label: t('schedule.once') },
          ]}
        />
      </Field>
      {s.type === 'daily' && (
        <Field label={t('routines.time')}>
          <input className="field" type="time" value={s.time} onChange={(e) => e.target.value && setSchedule({ ...s, time: e.target.value })} />
        </Field>
      )}
      {s.type === 'interval' && (
        <div className="field-grid">
          <Field label={t('routines.everyHours')}>
            <input className="field" type="number" min={1} max={12} value={s.everyHours} onChange={(e) => setSchedule({ ...s, everyHours: Math.min(12, Math.max(1, Number(e.target.value) || 1)) })} />
          </Field>
          <Field label={t('routines.from')}>
            <input className="field" type="time" value={s.from} onChange={(e) => e.target.value && setSchedule({ ...s, from: e.target.value })} />
          </Field>
          <Field label={t('routines.to')}>
            <input className="field" type="time" value={s.to} onChange={(e) => e.target.value && setSchedule({ ...s, to: e.target.value })} />
          </Field>
        </div>
      )}
      {s.type === 'once' ? (
        <Field label={t('routines.at')} hint={past ? t('routines.past') : undefined}>
          <input className="field" type="datetime-local" value={toLocalInput(s.at)} onChange={(e) => e.target.value && setSchedule({ type: 'once', at: new Date(e.target.value).getTime() })} />
        </Field>
      ) : (
        <div className="days">
          {WEEK_ORDER.map((d) => (
            <button key={d} className={`days__day${s.days.includes(d) ? ' is-on' : ''}`} onClick={() => toggleDay(d)}>
              {dayShort(d, lang)}
            </button>
          ))}
        </div>
      )}
      <Field label={t('routines.where')} hint={cloud ? undefined : t('routines.pcOnly')}>
        <Segmented
          value={cloud ? draft.runOn : 'pc'}
          onChange={(runOn) => cloud && set({ runOn })}
          options={[
            { value: 'auto', label: t('routines.auto') },
            { value: 'pc', label: t('output.pc') },
            { value: 'cloud', label: t('output.cloud') },
          ]}
        />
      </Field>
      <Field label={t('routines.channel')}>
        <Select
          value={threads[draft.threadId] && !threads[draft.threadId].deletedAt ? draft.threadId : MAIN_THREAD}
          onChange={(threadId) => set({ threadId })}
          options={Object.values(threads)
            .filter((th) => !th.deletedAt)
            .map((th) => ({ value: th.id, label: th.kind === 'main' ? t('thread.main') : `# ${th.title}` }))}
        />
      </Field>
    </Sheet>
  )
}
