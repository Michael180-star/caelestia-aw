import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowUp, X } from 'lucide-react'
import { MAIN_THREAD } from '../../core/defaults'
import type { Chip } from '../../core/plan/parse'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { SpinnerIcon } from '../icons'
import { Mascot } from '../mascot/Mascot'
import { BLANK, PLAN, ui, useDraft, useUi } from '../state'
import { DictateButton, DictateState } from '../voice/Dictate'
import { finishDictation } from '../voice/dictate'
import { Answer } from './Answer'
import { planRequest, type Ask } from './ask'
import { addEntries, readEntry, undoEntries } from './entry'
import { addedText, chipsOf, dayLabel } from './words'

interface Props {
  view: Ask['view']
  day: string
  target: string | null
  now: number
  onClearTarget?: () => void
}

// Der Fokus bleibt im Feld, sonst klappt am Handy nach jedem Eintrag die Tastatur zu.
const stay = (e: MouseEvent) => e.preventDefault()

export function Entry({ view, day, target, now, onClearTarget }: Props) {
  const t = useT()
  const app = useApp()
  const { voice } = app.platform
  const lang = useEnsemble((s) => s.settings.language)
  const { text } = useDraft(PLAN)
  const dictating = useUi((s) => s.dictation?.key === PLAN)
  const [ignore, setIgnore] = useState<Chip[]>([])
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const today = dayKey(now)
  const full = !!text.trim()
  const { lines, entry, more } = useMemo(() => readEntry(text, now, lang, ignore, target), [text, now, lang, ignore, target])
  const chips = entry && !more ? chipsOf(entry, today, t, lang) : []
  const place = entry?.day || entry?.repeat ? null : target ? dayLabel(target, today, t, lang) : t('plan.noDay')

  useEffect(() => {
    if (!full) setIgnore([])
  }, [full])

  useEffect(() => {
    if (view === 'week' && target) input.current?.focus()
  }, [view, target])

  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`
  }, [text])

  const take = async (use: (said: string) => void) => {
    if (busy) return
    if (dictating) {
      setBusy(true)
      await finishDictation(voice, PLAN)
      setBusy(false)
    }
    const said = ui.draft(PLAN).text
    ui.edit(PLAN, BLANK)
    use(said)
  }

  const add = () =>
    take((said) => {
      const added = addEntries(said, lang, ignore, target)
      const told = addedText(added, view === 'day' ? target : null, today, t, lang)
      if (told) ui.toast(told, { label: t('common.undo'), run: () => undoEntries(added) })
    })

  const ask = () => take((said) => ui.set({ planJob: app.runner.send(MAIN_THREAD, planRequest({ view, day: target ?? day, today, text: said }, t, lang)) }))

  const claude = <Mascot activity="wave" animate={false} size={20} />
  return (
    <div className="plan-dock">
      <Answer />
      <AnimatePresence initial={false}>
        {full && (
          <motion.div className="plan-chips" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.16 }}>
            {more ? (
              <>
                <span className="plan-chips__say">{t('plan.forClaude')}</span>
                <button className="link-btn" onMouseDown={stay} onClick={() => void add()}>
                  {t('plan.addAnyway')}
                </button>
              </>
            ) : lines > 1 ? (
              <span className="plan-chips__say">{t('plan.entries', { n: lines })}</span>
            ) : (
              <>
                {place &&
                  (target && onClearTarget ? (
                    <button className="plan-chip" onMouseDown={stay} onClick={onClearTarget} aria-label={t('plan.leaveOut', { what: place })}>
                      {place} <X size={13} />
                    </button>
                  ) : (
                    <span className="plan-chip plan-chip--given">{place}</span>
                  ))}
                {chips.map(({ chip, label }) => (
                  <button key={chip} className="plan-chip" onMouseDown={stay} onClick={() => setIgnore((i) => [...i, chip])} aria-label={t('plan.leaveOut', { what: label })}>
                    {label} <X size={13} />
                  </button>
                ))}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <div className="composer plan-entry">
        <DictateState target={PLAN} />
        <textarea
          ref={input}
          rows={1}
          value={text}
          placeholder={dictating ? '' : target && view === 'week' ? `${dayLabel(target, today, t, lang)}: ${t('plan.placeholder')}` : t('plan.placeholder')}
          readOnly={busy}
          enterKeyHint="done"
          onChange={(e) => ui.edit(PLAN, { text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (full) void (more ? ask() : add())
          }}
        />
        <DictateButton target={PLAN} />
        {!full ? (
          <button className="plan-entry__plan" onClick={() => void ask()} disabled={busy} aria-label={t(view === 'day' ? 'plan.planDay' : 'plan.planWeek')}>
            {claude} {t('plan.plan')}
          </button>
        ) : (
          <>
            {!more && (
              <button className="icon-btn" onClick={() => void ask()} disabled={busy} aria-label={t('plan.toClaude')} title={t('plan.toClaude')}>
                {claude}
              </button>
            )}
            <button className="composer__send" onMouseDown={more ? undefined : stay} onClick={() => void (more ? ask() : add())} disabled={busy} aria-label={t(more ? 'plan.toClaude' : 'plan.add')}>
              {busy ? <SpinnerIcon size={18} className="spin" /> : more ? claude : <ArrowUp size={18} strokeWidth={2} />}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
