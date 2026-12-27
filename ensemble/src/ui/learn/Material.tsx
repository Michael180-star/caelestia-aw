import { useEffect, useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { useEnsemble } from '../../core/store'
import type { TeamsProblem } from '../../core/learn/teams'
import { useT } from '../../i18n'
import { Row, Section } from '../components/Form'
import { useApp } from '../context'
import { MAX_FILES } from '../files/attach'
import { useNow } from '../hooks'
import { ui } from '../state'
import { folderFacts, grow, pickable } from './folder'
import { useFolder } from './useFolder'

const LOOK_AGAIN_MS = 5 * 60_000
const NAMED = 3

export function MaterialSection({ id }: { id: string }) {
  const t = useT()
  const app = useApp()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const { subject, shelf, status, connect } = useFolder(id)
  const { folder } = subject
  useEffect(() => void app.material.refresh(LOOK_AGAIN_MS, id), [app, id])
  if (!app.material.here) {
    const n = folder?.told?.length ?? 0
    const hint = !folder ? t('teams.atPc') : n ? t(n === 1 ? 'teams.atPcOne' : 'teams.atPcNew', { n }) : t('teams.atPcLooks')
    return (
      <Section title={t('teams.title')}>
        <Row label={folder?.name ?? t('teams.none')} hint={hint} />
      </Section>
    )
  }
  return (
    <Section title={t('teams.title')}>
      <Row label={folder?.name ?? t('teams.connect')} hint={folder ? folderFacts({ shelf, status }, now, t, lang) : t('teams.connectHint')} onClick={() => (folder ? ui.set({ folder: { id } }) : connect(null))}>
        <ChevronRight size={18} className="row-item__icon" />
      </Row>
    </Section>
  )
}

export function Trouble({ id, problem }: { id: string; problem: TeamsProblem }) {
  const t = useT()
  const app = useApp()
  const { subject, connect } = useFolder(id)
  const again = () => void app.material.refresh(0, id)
  const [label, run] = problem === 'login' ? [t('teams.signInAgain'), () => connect(subject.folder!)] : problem === 'offline' ? [t('teams.retry'), again] : [t('teams.other'), () => connect(null)]
  return (
    <div className="learn-open">
      <p>{t(`teams.${problem}`)}</p>
      <button className="btn btn--primary btn--small" onClick={run}>
        {label}
      </button>
    </div>
  )
}

export function MaterialNews({ id }: { id: string }) {
  const t = useT()
  const app = useApp()
  const [done, setDone] = useState<number | null>(null)
  const { subject, problem, fresh } = useFolder(id)
  if (!app.material.here || !subject.folder) return null
  if (problem && problem !== 'offline') return <Trouble id={id} problem={problem} />
  if (!fresh.length) return null
  const names = fresh.slice(0, NAMED).map((f) => f.name).join(', ')
  const simple = fresh.length <= MAX_FILES && fresh.every(pickable)
  const build = async () => {
    if (!simple) return ui.set({ folder: { id } })
    setDone(0)
    try {
      const missed = await grow(app, id, fresh, t('teams.taskTitle', { subject: subject.name }), setDone)
      if (missed.length) ui.toast(t('teams.missed', { names: missed.join(', ') }))
    } catch (e) {
      ui.fail(e)
    } finally {
      setDone(null)
    }
  }
  return (
    <div className="learn-open">
      <p>
        <strong>{t(fresh.length === 1 ? 'teams.newOne' : 'teams.newMany', { n: fresh.length })}</strong> {fresh.length > NAMED ? t('note.more', { names, n: fresh.length - NAMED }) : names}
      </p>
      <button className="btn btn--primary btn--small" disabled={done !== null} onClick={() => void build()}>
        {done === null ? t('teams.build') : t('teams.loading', { n: Math.min(done + 1, fresh.length), total: fresh.length })}
      </button>
      <button className="icon-btn learn-open__hide" disabled={done !== null} onClick={() => app.material.seen(id, fresh)} aria-label={t('teams.ignore')} title={t('teams.ignore')}>
        <X size={18} />
      </button>
    </div>
  )
}
