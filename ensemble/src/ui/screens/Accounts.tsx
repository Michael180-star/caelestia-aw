import { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { ChevronRight, ChevronUp, Cloud, Plus, RefreshCw } from 'lucide-react'
import { availability, chatgpts, cloudCount, cloudReady, loginFor, onlyOn, usableFor } from '../../core/accounts'
import { spentThisMonth, spentToday } from '../../core/limits'
import { patchSettings, upsertAccount } from '../../core/actions'
import { useEnsemble } from '../../core/store'
import type { Account, AccountKind, AccountUsage, Availability, Distribution, Settings } from '../../core/types'
import { useT, type Key, type Translate } from '../../i18n'
import { Row, Section, Segmented, Toggle } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { relative, stamp, usd } from '../format'
import { useCloudCount, useNow } from '../hooks'
import { ui } from '../state'
import { AccountEditor } from './AccountEditor'
import { useCloudGap } from './Pairing'
import { UsageRow } from './Usage'

const GROUPS: { kind: AccountKind; title: Key }[] = [
  { kind: 'subscription', title: 'accounts.groupClaude' },
  { kind: 'chatgpt', title: 'accounts.groupChatgpt' },
  { kind: 'api', title: 'accounts.groupApi' },
]

export function Accounts() {
  const t = useT()
  const app = useApp()
  const accounts = useEnsemble((s) => s.accounts)
  const distribution = useEnsemble((s) => s.settings.distribution)
  const executor = useEnsemble((s) => s.settings.executor && s.accounts.some((a) => a.kind === 'chatgpt' && a.enabled && !a.deletedAt))
  const standsIn = useEnsemble((s) => s.settings.standIn && cloudCount(s, 'chatgpt').ready > 0)
  const [editing, setEditing] = useState<{ account: Account | null; cloud?: true } | null>(null)
  const live = accounts.filter((a) => !a.deletedAt).sort((a, b) => a.order - b.order)
  const role: Record<AccountKind, string> = {
    subscription: executor ? t('accounts.roleThinks') : t('accounts.roleAll'),
    chatgpt: t(standsIn ? (executor ? 'accounts.roleBoth' : 'accounts.roleStandsIn') : 'accounts.roleExecutes'),
    api: t('accounts.roleApi'),
  }

  const swap = (a: Account, b: Account) => {
    live
      .map((x) => (x.id === a.id ? b : x.id === b.id ? a : x))
      .forEach((x, order) => {
        if (x.order !== order) upsertAccount({ ...x, order })
      })
  }

  const probe = () => app.checkLogins().then(() => ui.toast(t('accounts.probed')), ui.fail)

  return (
    <Page
      title={t('screen.accounts')}
      onBack={() => ui.set({ screen: null })}
      action={
        app.platform.local && (
          <button className="round round--small" aria-label={t('accounts.probe')} onClick={() => void probe()}>
            <RefreshCw size={18} />
          </button>
        )
      }
    >
      <p className="page__intro">{t('accounts.intro')}</p>
      {GROUPS.map(({ kind, title }) => {
        const list = live.filter((a) => a.kind === kind)
        if (!list.length) return null
        return (
          <section key={kind} className="account-group">
            <header className="account-group__head">
              <h2>{t(title)}</h2>
              <span>{role[kind]}</span>
            </header>
            {kind !== 'api' && <CloudLine kind={kind} onSetup={kind === 'chatgpt' ? () => setEditing({ account: list.find((a) => a.enabled) ?? list[0], cloud: true }) : undefined} />}
            <div className="account-list">
              {list.map((a, i) => (
                <AccountCard key={a.id} account={a} onOpen={() => setEditing({ account: a })} onUp={i > 0 ? () => swap(a, list[i - 1]) : undefined} />
              ))}
            </div>
            {kind === 'chatgpt' && <ExecutorSettings />}
          </section>
        )
      })}
      <button className="add-card" onClick={() => setEditing({ account: null })}>
        <Plus size={18} /> {t('accounts.add')}
      </button>
      <Section>
        <UsageRow from="accounts" />
      </Section>
      <Section title={t('accounts.distribution')} note={t(`accounts.distribution.${distribution}`)}>
        <div className="card__pad">
          <Segmented<Distribution>
            value={distribution}
            onChange={(d) => patchSettings({ distribution: d })}
            options={[
              { value: 'subscriptions-first', label: t('accounts.subsFirst') },
              { value: 'balanced', label: t('accounts.balanced') },
              { value: 'ordered', label: t('accounts.ordered') },
            ]}
          />
        </div>
      </Section>
      <AnimatePresence>{editing && <AccountEditor key={editing.account?.id ?? 'new'} account={editing.account} start={editing.cloud && 'cloud'} onClose={() => setEditing(null)} />}</AnimatePresence>
    </Page>
  )
}

function ExecutorSettings() {
  const t = useT()
  const on = useEnsemble((s) => s.settings.executor)
  const fallback = useEnsemble((s) => s.settings.executorFallback)
  const standIn = useEnsemble((s) => s.settings.standIn)
  const cloud = useEnsemble((s) => chatgpts(s.accounts).some((a) => cloudReady(a, s.secrets)))
  return (
    <div className="card account-group__settings">
      <Row label={t('accounts.executor')} hint={t('accounts.executorHint')}>
        <Toggle on={on} onChange={(executor) => patchSettings({ executor })} />
      </Row>
      {on && (
        <Row label={t('accounts.executorFallback')} stack>
          <Segmented<Settings['executorFallback']>
            value={fallback}
            onChange={(executorFallback) => patchSettings({ executorFallback })}
            options={[
              { value: 'claude', label: t('accounts.fallbackClaude') },
              { value: 'wait', label: t('accounts.fallbackWait') },
            ]}
          />
        </Row>
      )}
      {cloud && (
        <Row label={t('accounts.standIn')} hint={t('accounts.standInHint')}>
          <Toggle on={standIn} onChange={(standIn) => patchSettings({ standIn })} />
        </Row>
      )}
    </div>
  )
}

function CloudLine({ kind, onSetup }: { kind: 'subscription' | 'chatgpt'; onSetup?: () => void }) {
  const t = useT()
  const synced = useEnsemble((s) => s.repo !== null)
  const { ready, total } = useCloudCount(kind)
  const gap = useCloudGap()
  const link = !synced ? 'accounts.cloudLineNoRepo' : ready ? null : onSetup ? 'accounts.cloudLineGpt' : gap ? 'accounts.cloudLineNoToken' : null
  if (!total) return null
  if (link)
    return (
      <button className="cloud-line" onClick={synced && onSetup ? onSetup : () => ui.set({ screen: 'sync' })}>
        <Cloud size={15} />
        <span>{t(link)}</span>
        <ChevronRight size={15} />
      </button>
    )
  return (
    <div className={`cloud-line${ready ? ' is-ready' : ''}`}>
      <Cloud size={15} />
      <span>{ready ? t('accounts.cloudLine', { n: ready, m: total }) : t('accounts.cloudLineNone')}</span>
    </div>
  )
}

function statusText(t: Translate, av: Availability, cloud: boolean, ended: boolean, device: string | undefined, gpt: AccountUsage | undefined, now: number, lang: 'de' | 'en'): string {
  const when = av.until ? stamp(av.until, now, lang, { yesterday: t('time.yesterday') }) : ''
  switch (av.reason) {
    case null:
      return t('accounts.ready')
    case 'disabled':
      return t('accounts.off')
    case 'no-secret':
      return t('accounts.noKey')
    case 'login':
      return device ? t('login.onlyOn', { device }) : t(ended ? 'login.ended' : cloud ? 'accounts.cloudOnly' : 'login.notHere')
    case 'account':
      return t('login.retry', { when })
    case 'engine':
      return t('accounts.pcOnly')
    case 'limit':
      if (gpt && av.until && av.until === gpt.cloudBlockedUntil) return t('accounts.gptSilent', { when })
      return when ? t('accounts.limitUntil', { when }) : t('accounts.limit')
    case 'weekly-reserve':
      return when ? t('accounts.reserveUntil', { when }) : t('accounts.reserve')
    case 'daily-budget':
      return t('accounts.dailyBudget')
    case 'monthly-budget':
      return t('accounts.monthlyBudget')
    case 'no-cloud':
      return t(gpt?.cloudError === 'rights' ? 'accounts.noRights' : 'accounts.noCloud')
    case 'cloud-starts':
      return t('accounts.cloudStarts')
  }
}

function AccountCard({ account, onOpen, onUp }: { account: Account; onOpen: () => void; onUp?: () => void }) {
  const t = useT()
  const app = useApp()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const usage = useEnsemble((s) => s.usage[account.id])
  const engine = app.platform.local ? 'local' : 'cloud'
  const usable = useEnsemble((s) => usableFor(engine, account, s))
  const ended = useEnsemble((s) => loginFor(account, s.logins)?.ended === true)
  const device = useEnsemble((s) => onlyOn(account, s, now)?.name)
  const cloud = useEnsemble((s) => cloudReady(account, s.secrets) && !s.usage[account.id]?.cloudError)
  const av = availability(account, usage, engine, now, usable)
  const held = engine === 'local' && usage?.cloudBlockedUntil && usage.cloudBlockedUntil > now ? usage.cloudBlockedUntil : null
  const ready = cloud && !held
  return (
    <div className={`account${av.ok || (ready && av.reason === 'login') ? '' : ' account--blocked'}`}>
      <button className="account__main" onClick={onOpen}>
        <span className="account__head">
          <span className="account__name">{account.name}</span>
          {cloud && (
            <span className="badge badge--cloud">
              <Cloud size={12} /> {held ? t('accounts.cloudPaused', { when: stamp(held, now, lang, { yesterday: t('time.yesterday') }) }) : t('output.cloud')}
            </span>
          )}
        </span>
        {account.email && <span className="account__email">{account.email}</span>}
        <span className={`account__status${av.ok ? ' is-ok' : ''}`}>{statusText(t, av, ready, ended, device, account.kind === 'chatgpt' ? usage : undefined, now, lang)}</span>
        {account.kind === 'api' ? <ApiMeters account={account} usage={usage} /> : <SubscriptionMeters account={account} usage={usage} now={now} />}
        {account.kind !== 'api' && usage?.checkedAt && <span className="account__asof">{t('accounts.asOf', { when: relative(usage.checkedAt, now, lang) })}</span>}
      </button>
      {onUp && (
        <button className="icon-btn account__up" aria-label={t('accounts.moveUp')} onClick={onUp}>
          <ChevronUp size={18} />
        </button>
      )}
    </div>
  )
}

function SubscriptionMeters({ account, usage, now }: { account: Account; usage?: AccountUsage; now: number }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const current = (w: AccountUsage['fiveHour']) => (w && (w.resetsAt === null || w.resetsAt > now) ? w : null)
  const five = current(usage?.fiveHour ?? null)
  const week = current(usage?.weekly ?? null)
  const resets = (w: typeof five) => (w?.resetsAt ? t('accounts.resets', { when: stamp(w.resetsAt, now, lang, { yesterday: t('time.yesterday') }) }) : t('accounts.noData'))
  return (
    <span className="meters">
      <Meter label={t('accounts.fiveHour')} value={five?.utilization ?? 0} sub={resets(five)} />
      <Meter label={t('accounts.week')} value={week?.utilization ?? 0} sub={resets(week)} reserve={account.weeklyReservePct} />
    </span>
  )
}

function ApiMeters({ account, usage }: { account: Account; usage?: AccountUsage }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const now = useNow()
  const day = spentToday(usage, now)
  const month = spentThisMonth(usage, now)
  const of = (spent: number, budget: number | null) => (budget === null ? usd(spent, lang) : `${usd(spent, lang)} / ${usd(budget, lang)}`)
  return (
    <span className="meters">
      <Meter label={t('accounts.today')} value={account.dailyBudgetUsd ? (day / account.dailyBudgetUsd) * 100 : 0} sub={of(day, account.dailyBudgetUsd)} />
      <Meter label={t('accounts.month')} value={account.monthlyBudgetUsd ? (month / account.monthlyBudgetUsd) * 100 : 0} sub={of(month, account.monthlyBudgetUsd)} />
    </span>
  )
}

function Meter({ label, value, sub, reserve }: { label: string; value: number; sub: string; reserve?: number }) {
  const pct = Math.max(0, Math.min(100, value))
  const limit = reserve === undefined ? 100 : 100 - reserve
  return (
    <span className="meter">
      <span className="meter__top">
        <span>{label}</span>
        <span>{Math.round(pct)} %</span>
      </span>
      <span className={`meter__bar${pct >= limit ? ' is-full' : ''}`}>
        <span className="meter__fill" style={{ width: `${pct}%` }} />
        {reserve !== undefined && reserve > 0 && <span className="meter__reserve" style={{ left: `${limit}%` }} />}
      </span>
      <span className="meter__sub">{sub}</span>
    </span>
  )
}
