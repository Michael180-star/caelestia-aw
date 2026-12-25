import { useState } from 'react'
import { patchSettings } from '../../core/actions'
import { newRepoUrl, tokenUrl } from '../../core/github/setup'
import { repoName } from '../../core/app'
import { useEnsemble } from '../../core/store'
import type { WorkWhere } from '../../core/types'
import { useT } from '../../i18n'
import { Field, Row, Section, Segmented, Slider } from '../components/Form'
import { Page } from '../components/Page'
import { Step, WebLink } from '../components/Steps'
import { useApp } from '../context'
import { connectError } from '../errors'
import { relative } from '../format'
import { useCloudCount, useNow } from '../hooks'
import { ui } from '../state'
import { PairPhone, useCloudGap } from './Pairing'

export function SyncCloud() {
  const t = useT()
  const app = useApp()
  const repo = useEnsemble((s) => s.repo)
  const [editing, setEditing] = useState(false)
  const gap = useCloudGap()
  const phone = app.platform.kind !== 'desktop'
  return (
    <Page title={t('screen.sync')} onBack={() => ui.set({ screen: null })}>
      <p className="page__intro">{t(phone ? 'sync.introPhone' : 'sync.intro')}</p>
      {!repo && <PairSection phone={phone} connected={false} gap={gap} />}
      {repo && !editing ? (
        <Connected name={repo.name} onChange={() => setEditing(true)} />
      ) : phone && !editing ? (
        <Section>
          <Row label={t('pair.manual')} hint={t('pair.manualHint')} onClick={() => setEditing(true)} />
        </Section>
      ) : (
        <Connect initial={repo?.name ?? ''} onDone={() => setEditing(false)} onCancel={repo || phone ? () => setEditing(false) : undefined} />
      )}
      {repo && <WorkPlace />}
      {repo && !phone && (
        <Section>
          <Row label={t('screen.phone')} hint={t('pair.showHint')} onClick={() => ui.set({ screen: 'phone', back: 'sync' })} />
        </Section>
      )}
      {repo && (phone || gap > 0) && <PairSection phone={phone} connected gap={gap} />}
      <Devices />
    </Page>
  )
}

function PairSection({ phone, connected, gap }: { phone: boolean; connected: boolean; gap: number }) {
  const t = useT()
  const [open, setOpen] = useState(phone && !connected)
  return (
    <Section title={t(phone ? 'pair.phoneTitle' : 'pair.pcTitle')} note={connected && gap && !open ? t('pair.gap', { n: gap }) : t(phone ? 'pair.phoneNote' : 'pair.pcNote')}>
      {open ? (
        <div className="card__pad">
          <PairPhone onDone={connected ? () => setOpen(false) : undefined} />
        </div>
      ) : (
        <Row label={t(phone ? 'pair.repair' : 'pair.pcCode')} hint={t(phone ? 'pair.repairHint' : 'pair.pcHint')} onClick={() => setOpen(true)} />
      )}
    </Section>
  )
}

function Connect({ initial, onDone, onCancel }: { initial: string; onDone: () => void; onCancel?: () => void }) {
  const t = useT()
  const app = useApp()
  const [name, setName] = useState(initial)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connect = async () => {
    setBusy(true)
    setError(null)
    try {
      await app.connectRepo(name, token)
      onDone()
    } catch (e) {
      setError(connectError(t, e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="form-section">
      <ol className="guide">
        <Step n={1} title={t('sync.step1')}>
          <p>{t('sync.step1Text')}</p>
          <WebLink href={newRepoUrl()}>{t('sync.step1Link')}</WebLink>
        </Step>
        <Step n={2} title={t('sync.step2')}>
          <p>{t('sync.step2Text')}</p>
          <WebLink href={tokenUrl(repoName(name))}>{t('sync.step2Link')}</WebLink>
        </Step>
        <Step n={3} title={t('sync.step3')}>
          <Field label={t('sync.repo')}>
            <input className="field" value={name} placeholder={t('sync.repoPlaceholder')} autoCapitalize="off" spellCheck={false} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('sync.token')}>
            <input className="field field--mono" type="password" autoComplete="off" spellCheck={false} value={token} placeholder="github_pat_…" onChange={(e) => setToken(e.target.value)} />
          </Field>
          {error && <p className="guide-step__error">{error}</p>}
          <span className="guide-step__actions">
            {onCancel && (
              <button className="btn btn--ghost" onClick={onCancel}>
                {t('common.cancel')}
              </button>
            )}
            <button className="btn btn--primary" disabled={busy || !name.trim() || !token.trim()} onClick={() => void connect()}>
              {busy ? t('sync.connecting') : t('sync.connect')}
            </button>
          </span>
        </Step>
      </ol>
    </section>
  )
}

function Connected({ name, onChange }: { name: string; onChange: () => void }) {
  const t = useT()
  const app = useApp()
  const status = useEnsemble((s) => s.syncStatus)
  const problem = useEnsemble((s) => s.syncError)
  const disconnect = async () => {
    if (!(await ui.confirm(t('sync.disconnectConfirm'), t('sync.disconnect')))) return
    await app.disconnectRepo().catch(ui.fail)
  }
  return (
    <Section title={t('sync.repo')} note={problem ? <span className="danger-text">{t(`problem.${problem}`)}</span> : undefined}>
      <Row label={name} hint={t(`sync.${status}`)}>
        <button className="btn btn--ghost btn--small" disabled={status === 'syncing'} onClick={() => void app.sync()}>
          {t('sync.now')}
        </button>
      </Row>
      <Row label={t('sync.change')} onClick={onChange} />
      <Row label={<span className="danger-text">{t('sync.disconnect')}</span>} onClick={() => void disconnect()} />
    </Section>
  )
}

function WorkPlace() {
  const t = useT()
  const where = useEnsemble((s) => s.settings.workWhere)
  const awake = useEnsemble((s) => s.settings.cloudKeepAliveMin)
  const { ready, total } = useCloudCount()
  const gap = useCloudGap()
  const accounts = total === 0 ? t('sync.noSubscription') : ready ? t('accounts.cloudLine', { n: ready, m: total }) : t(gap ? 'accounts.cloudLineNoToken' : 'accounts.cloudLineNone')
  return (
    <>
      <Section title={t('sync.where')} note={t(`sync.where.${where}`)}>
        <div className="card__pad">
          <Segmented<WorkWhere>
            value={where}
            onChange={(workWhere) => patchSettings({ workWhere })}
            options={[
              { value: 'auto', label: t('sync.whereAuto') },
              { value: 'pc', label: t('sync.wherePc') },
              { value: 'cloud', label: t('sync.whereCloud') },
            ]}
          />
        </div>
      </Section>
      <Section title={t('sync.cloud')} note={t('sync.awakeHint')}>
        <Row label={t('sync.cloudAccounts')} hint={accounts} onClick={() => ui.set({ screen: 'accounts' })} />
        <Row label={t('sync.awake')}>
          <Slider value={awake} min={0} max={30} step={5} onChange={(cloudKeepAliveMin) => patchSettings({ cloudKeepAliveMin })} format={(n) => t('sync.minutes', { n })} />
        </Row>
      </Section>
    </>
  )
}

function Devices() {
  const t = useT()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const devices = useEnsemble((s) => s.devices)
  const me = useEnsemble((s) => s.deviceId)
  const synced = useEnsemble((s) => s.repo !== null)
  const list = Object.values(devices).sort((a, b) => b.seenAt - a.seenAt)
  return (
    <Section title={t('settings.devices')} note={synced ? t('settings.devicesHint') : t('settings.noSync')}>
      {list.map((d) => (
        <Row key={d.id} label={d.id === me ? `${d.name} · ${t('settings.thisDevice')}` : d.name} hint={[relative(d.seenAt, now, lang), d.version].filter(Boolean).join(' · ')} />
      ))}
    </Section>
  )
}
