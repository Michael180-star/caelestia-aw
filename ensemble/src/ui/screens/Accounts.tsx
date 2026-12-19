import { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { ChevronUp, Cloud, Plus, RefreshCw } from 'lucide-react'
import { availability, cloudReady, usableHere } from '../../core/accounts'
import { spentThisMonth, spentToday } from '../../core/limits'
import { patchSettings, upsertAccount } from '../../core/actions'
import { useEnsemble } from '../../core/store'
import type { Account, AccountUsage, Availability, Distribution } from '../../core/types'
import { useT, type Translate } from '../../i18n'
import { Section, Segmented } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { stamp, usd } from '../format'
import { useNow } from '../hooks'
import { ui } from '../state'
import { AccountEditor } from './AccountEditor'

export function Accounts() {
  const t = useT()
  const app = useApp()
  const accounts = useEnsemble((s) => s.accounts)
  const distribution = useEnsemble((s) => s.settings.distribution)
  const [editing, setEditing] = useState<{ account: Account | null } | null>(null)
  const live = accounts.filter((a) => !a.deletedAt).sort((a, b) => a.order - b.order)

  const moveUp = (i: number) => {
    const next = [...live.slice(0, i - 1), live[i], live[i - 1], ...live.slice(i + 1)]
    next.forEach((a, order) => {
      if (a.order !== order) upsertAccount({ ...a, order })
    })
  }

  const probe = () => app.probeLimits().then(() => ui.toast(t('accounts.probed')), ui.fail)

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
      <div className="account-list">
        {live.map((a, i) => (
          <AccountCard key={a.id} account={a} onOpen={() => setEditing({ account: a })} onUp={distribution === 'ordered' && i > 0 ? () => moveUp(i) : undefined} />
        ))}
        <button className="add-card" onClick={() => setEditing({ account: null })}>
          <Plus size={18} /> {t('accounts.add')}
        </button>
      </div>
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
      <AnimatePresence>{editing && <AccountEditor key={editing.account?.id ?? 'new'} account={editing.account} onClose={() => setEditing(null)} />}</AnimatePresence>
    </Page>
  )
}

function statusText(t: Translate, av: Availability, account: Account, now: number, lang: 'de' | 'en'): string {
  const when = av.until ? stamp(av.until, now, lang, { yesterday: t('time.yesterday') }) : ''
  switch (av.reason) {
    case null:
      return t('accounts.ready')
    case 'disabled':
      return t('accounts.off')
    case 'no-secret':
      return account.kind === 'api' ? t('accounts.noKey') : t('accounts.noToken')
    case 'elsewhere':
      return t('accounts.otherPc')
    case 'account':
      return t('accounts.loginNeeded')
    case 'engine':
      return t('accounts.pcOnly')
    case 'limit':
      return when ? t('accounts.limitUntil', { when }) : t('accounts.limit')
    case 'weekly-reserve':
      return when ? t('accounts.reserveUntil', { when }) : t('accounts.reserve')
    case 'daily-budget':
      return t('accounts.dailyBudget')
    case 'monthly-budget':
      return t('accounts.monthlyBudget')
    case 'no-cloud':
      return t('accounts.noCloud')
    case 'cloud-starts':
      return t('accounts.cloudStarts')
  }
}

function AccountCard({ account, onOpen, onUp }: { account: Account; onOpen: () => void; onUp?: () => void }) {
  const t = useT()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const usage = useEnsemble((s) => s.usage[account.id])
  const usable = useEnsemble((s) => usableHere(account, s.secrets, s.deviceId))
  const cloud = useEnsemble((s) => cloudReady(account, s.secrets))
  const av = availability(account, usage, 'local', now, usable)
  return (
    <div className={`account${av.ok ? '' : ' account--blocked'}`}>
      <button className="account__main" onClick={onOpen}>
        <span className="account__head">
          <span className="account__name">{account.name}</span>
          <span className="badge">{account.kind === 'subscription' ? t('accounts.subscription') : t('accounts.api')}</span>
          {cloud && (
            <span className="badge badge--cloud">
              <Cloud size={12} /> {t('output.cloud')}
            </span>
          )}
        </span>
        <span className={`account__status${av.ok ? ' is-ok' : ''}`}>{statusText(t, av, account, now, lang)}</span>
        {account.kind === 'subscription' ? <SubscriptionMeters account={account} usage={usage} now={now} /> : <ApiMeters account={account} usage={usage} />}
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

