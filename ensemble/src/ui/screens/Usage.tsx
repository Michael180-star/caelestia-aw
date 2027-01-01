import { useMemo, useState, type CSSProperties } from 'react'
import { ChevronRight } from 'lucide-react'
import { byKind, byThing, cached, lastDays, total, type Share } from '../../core/spend'
import { useEnsemble } from '../../core/store'
import type { JobKind } from '../../core/types'
import { useT, type Key } from '../../i18n'
import { Row, Section } from '../components/Form'
import { Page } from '../components/Page'
import { amount, dayName, dayShort } from '../format'
import { useNow } from '../hooks'
import { ui, type Screen } from '../state'

const KINDS: JobKind[] = ['chat', 'task', 'routine']
const MOST = 5
const NAMES: Record<JobKind, { one: Key; many: Key }> = {
  chat: { one: 'usage.chatOne', many: 'usage.chatMany' },
  task: { one: 'usage.taskOne', many: 'usage.taskMany' },
  routine: { one: 'usage.routineOne', many: 'usage.routineMany' },
}

const inOrder = (shares: Share[]) => KINDS.flatMap((kind) => shares.filter((share) => share.kind === kind))

export function UsageRow({ from }: { from: Screen }) {
  const t = useT()
  return (
    <Row label={t('screen.usage')} hint={t('usage.open')} onClick={() => ui.set({ screen: 'usage', back: from })}>
      <ChevronRight size={18} className="row-item__icon" />
    </Row>
  )
}

export function Usage() {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const spent = useEnsemble((s) => s.spent)
  const now = useNow()
  const [picked, setPicked] = useState<number | null>(null)
  const days = useMemo(() => lastDays(Object.values(spent), now), [spent, now])
  const day = days.find((d) => d.at === picked)
  const runs = day?.runs ?? days.flatMap((d) => d.runs)
  const highest = Math.max(...days.map((d) => total(d.runs)))
  const name = (at: number) => dayName(at, now, lang, { today: t('time.today'), yesterday: t('time.yesterday') })
  const tokens = (n: number) => t('usage.tokens', { n: amount(n, lang) })
  return (
    <Page title={t('screen.usage')} onBack={() => ui.set({ screen: ui.get().back, back: null })}>
      {!highest ? (
        <p className="page__intro">{t('usage.none')}</p>
      ) : (
        <>
          <section className="card usage">
            <header className="usage__head">
              <span>{day ? name(day.at) : t('usage.week')}</span>
              <strong>{tokens(total(runs))}</strong>
            </header>
            <div className="usage__days">
              {days.map((d) => {
                const sum = total(d.runs)
                return (
                  <button key={d.at} className="usage__day" disabled={!sum} aria-pressed={d.at === picked} aria-label={`${name(d.at)}: ${tokens(sum)}`} onClick={() => setPicked(d.at === picked ? null : d.at)}>
                    <span className="usage__column">
                      {sum === highest && <span className="usage__peak">{amount(sum, lang)}</span>}
                      {inOrder(byKind(d.runs)).map((share) => (
                        <i key={share.kind} className={`is-${share.kind}`} style={{ '--part': share.weight / highest } as CSSProperties} />
                      ))}
                    </span>
                    {dayShort(d.at, lang)}
                  </button>
                )
              })}
            </div>
            {inOrder(byKind(runs)).map(({ kind, runs: n, weight }) => (
              <Row key={kind} label={<span className={`usage__kind is-${kind}`}>{t(`usage.${kind}`)}</span>} hint={t(n === 1 ? NAMES[kind].one : NAMES[kind].many, { n, each: amount(weight / n, lang) })}>
                <span className="usage__figure">{amount(weight, lang)}</span>
              </Row>
            ))}
          </section>
          <Most shares={byThing(runs)} />
          <p className="form-note">{t('usage.how', { percent: Math.round(cached(runs) * 100) })}</p>
        </>
      )}
    </Page>
  )
}

function Most({ shares }: { shares: Share[] }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const task = useEnsemble((s) => s.tasks)
  const chat = useEnsemble((s) => s.threads)
  const routine = useEnsemble((s) => s.routines)
  const all = { task, chat, routine }
  const known = shares.flatMap((share) => {
    const thing = all[share.kind][share.of]
    return thing && !thing.deletedAt ? [{ ...share, title: thing.title }] : []
  })
  const open = ({ kind, of }: Share) => {
    if (kind === 'task') ui.set({ taskId: of })
    else if (kind === 'routine') ui.set({ screen: 'routines', back: null })
    else ui.set({ threadId: of, tab: 'chat', screen: null, back: null })
  }
  if (known.length < 2) return null
  return (
    <Section title={t('usage.most')}>
      {known.slice(0, MOST).map((share) => (
        <Row key={`${share.kind} ${share.of}`} label={<span className={`usage__kind is-${share.kind}`}>{share.title}</span>} onClick={() => open(share)}>
          <span className="usage__figure">{amount(share.weight, lang)}</span>
        </Row>
      ))}
    </Section>
  )
}
