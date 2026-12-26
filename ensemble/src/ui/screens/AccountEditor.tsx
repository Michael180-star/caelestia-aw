import { useEffect, useRef, useState } from 'react'
import { Bot, CreditCard, Sparkles } from 'lucide-react'
import { loginFor, newAccount, routineSecret } from '../../core/accounts'
import { removeAccount, upsertAccount } from '../../core/actions'
import { useEnsemble } from '../../core/store'
import type { Account, AccountKind } from '../../core/types'
import type { ChatgptLogin, CodexInstall } from '../../platform/types'
import { useT, type Key } from '../../i18n'
import { Field, Row, Slider, Toggle } from '../components/Form'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { useNow } from '../hooks'
import { ui } from '../state'
import { ChatgptCloud } from './ChatgptCloud'
import { ClaudeSignIn } from './ClaudeSignIn'
import { CloudSetup } from './CloudSetup'
import { cloudHint } from './cloudStatus'

const CONSOLE_URL = 'https://console.anthropic.com/settings/keys'

const NAMES: Record<AccountKind, Key> = { subscription: 'accounts.defaultSubName', api: 'accounts.defaultApiName', chatgpt: 'accounts.defaultChatgptName' }

const budget = (value: string) => (value.trim() === '' ? null : Math.max(0, Number(value.replace(',', '.')) || 0))

type View = 'form' | 'cloud'

export function AccountEditor({ account, start = 'form', onClose }: { account: Account | null; start?: View; onClose: () => void }) {
  const t = useT()
  const app = useApp()
  const accounts = useEnsemble((s) => s.accounts)
  const [draft, setDraft] = useState(account)
  if (!draft) {
    const pick = (kind: AccountKind) => setDraft(newAccount(kind, t(NAMES[kind]), accounts))
    return (
      <Sheet title={t('accounts.add')} onClose={onClose}>
        <div className="kind-pick">
          <button onClick={() => pick('subscription')}>
            <Sparkles size={22} />
            <strong>{t('accounts.subscription')}</strong>
            <span>{t('accounts.subscriptionHint')}</span>
          </button>
          <button onClick={() => pick('api')}>
            <CreditCard size={22} />
            <strong>{t('accounts.api')}</strong>
            <span>{t('accounts.apiHint')}</span>
          </button>
          {(app.platform.codex || !app.platform.local) && (
            <button onClick={() => pick('chatgpt')}>
              <Bot size={22} />
              <strong>{t('accounts.chatgpt')}</strong>
              <span>{t('accounts.chatgptHint')}</span>
            </button>
          )}
        </div>
      </Sheet>
    )
  }
  return <EditForm draft={draft} isNew={!account} start={start} onChange={setDraft} onClose={onClose} />
}

function EditForm({ draft, isNew, start, onChange, onClose }: { draft: Account; isNew: boolean; start: View; onChange: (a: Account) => void; onClose: () => void }) {
  const t = useT()
  const app = useApp()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const hasSecret = useEnsemble((s) => s.secrets[draft.id] === true)
  const distribution = useEnsemble((s) => s.settings.distribution)
  const stored = useEnsemble((s) => s.accounts.find((a) => a.id === draft.id))
  const usage = useEnsemble((s) => s.usage[draft.id])
  const hasRoutineToken = useEnsemble((s) => s.secrets[routineSecret(draft.id)] === true)
  const signedIn = useEnsemble((s) => !!stored && loginFor(stored, s.logins)?.ended === false)
  const [secret, setSecret] = useState('')
  const [byToken, setByToken] = useState(hasSecret)
  const [view, setView] = useState<View>(start)
  const set = (patch: Partial<Account>) => onChange({ ...draft, ...patch })
  const latest = useRef(draft)
  latest.current = draft
  const sub = draft.kind === 'subscription'
  const gpt = draft.kind === 'chatgpt'
  const here = !!app.platform.local
  const askSecret = here && !gpt && (!sub || (byToken && !signedIn))
  const valid = draft.name.trim() && (stored || !here || gpt || secret.trim())

  const fields = (a: Account) => ({ name: a.name.trim(), enabled: a.enabled, weeklyReservePct: a.weeklyReservePct, dailyBudgetUsd: a.dailyBudgetUsd, monthlyBudgetUsd: a.monthlyBudgetUsd, share: a.share })

  const current = () => {
    const known = useEnsemble.getState().accounts.find((a) => a.id === draft.id)
    return known ?? { ...latest.current, ...fields(latest.current) }
  }

  const persist = async () => {
    upsertAccount({ ...(stored ?? draft), ...fields(draft) })
    if (askSecret && secret.trim()) await app.saveSecret(draft.id, secret)
  }

  const save = async () => {
    try {
      await persist()
      onClose()
    } catch (e) {
      ui.fail(e)
    }
  }

  const openCloud = async () => {
    if (!valid) return ui.toast(t('cloud.saveFirst'))
    try {
      await persist()
      setView('cloud')
    } catch (e) {
      ui.fail(e)
    }
  }

  if (view === 'cloud')
    return (
      <Sheet
        title={t('cloud.title')}
        onClose={onClose}
        footer={
          <button className="btn btn--ghost" onClick={() => setView('form')}>
            {t('common.back')}
          </button>
        }
      >
        {gpt ? <ChatgptCloud accountId={draft.id} /> : <CloudSetup accountId={draft.id} />}
      </Sheet>
    )

  return (
    <Sheet
      title={isNew ? t('accounts.add') : draft.name}
      onClose={onClose}
      footer={
        <>
          {!isNew && (
            <button
              className="btn btn--ghost btn--danger"
              onClick={async () => {
                if (!(await ui.confirm(t('accounts.removeConfirm', { name: draft.name }), t('common.remove')))) return
                if (stored?.cloud) await app.removeCloudAccess(draft.id).catch(() => undefined)
                removeAccount(draft.id)
                void app.platform.secrets.remove(draft.id)
                if (gpt) void app.platform.codex?.forget(draft.id).catch(() => undefined)
                onClose()
              }}
            >
              {t('common.delete')}
            </button>
          )}
          <button className="btn btn--primary" disabled={!valid} onClick={() => void save()}>
            {t('common.save')}
          </button>
        </>
      }
    >
      <Field label={t('accounts.name')}>
        <input className="field" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <div className="card">
        <Row label={t('accounts.enabled')}>
          <Toggle on={draft.enabled} onChange={(enabled) => set({ enabled })} />
        </Row>
      </div>
      {sub && here && <ClaudeSignIn account={stored ?? { ...draft, ...fields(draft) }} onSignedIn={(a) => a.id !== draft.id && onClose()} />}
      {sub && here && !byToken && !signedIn && (
        <button className="link-btn" onClick={() => setByToken(true)}>
          {t('login.byToken')}
        </button>
      )}
      {askSecret && (
        <Field label={sub ? t('accounts.token') : t('accounts.key')} hint={sub ? t('accounts.tokenHint') : undefined}>
          <input
            className="field field--mono"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={secret}
            placeholder={hasSecret ? t('accounts.secretSaved') : sub ? 'sk-ant-oat01-…' : 'sk-ant-api03-…'}
            onChange={(e) => setSecret(e.target.value)}
          />
        </Field>
      )}
      {gpt && <ChatgptSignIn account={stored ?? draft} current={current} />}
      {!sub && !gpt && here && (
        <button className="link-btn" onClick={() => void app.platform.openExternal(CONSOLE_URL)}>
          {t('accounts.getKey')}
        </button>
      )}
      {!here && <p className="form-note">{t(gpt ? 'accounts.chatgptOnPc' : 'accounts.secretOnPc')}</p>}
      {sub || gpt ? (
        <Field label={t('accounts.allowLabel')} hint={t('accounts.allowHint', { pct: 100 - draft.weeklyReservePct })}>
          <Slider value={100 - draft.weeklyReservePct} min={10} max={100} step={5} onChange={(v) => set({ weeklyReservePct: 100 - v })} format={(pct) => t('accounts.allowValue', { pct })} />
        </Field>
      ) : (
        <div className="field-grid">
          <Field label={t('accounts.dailyBudgetLabel')}>
            <input className="field" inputMode="decimal" placeholder="—" defaultValue={draft.dailyBudgetUsd ?? ''} onChange={(e) => set({ dailyBudgetUsd: budget(e.target.value) })} />
          </Field>
          <Field label={t('accounts.monthlyBudgetLabel')}>
            <input className="field" inputMode="decimal" placeholder="—" defaultValue={draft.monthlyBudgetUsd ?? ''} onChange={(e) => set({ monthlyBudgetUsd: budget(e.target.value) })} />
          </Field>
        </div>
      )}
      {distribution === 'balanced' && !gpt && (
        <Field label={t('accounts.share')} hint={t('accounts.shareHint')}>
          <Slider value={draft.share} min={0} max={100} step={5} onChange={(share) => set({ share })} />
        </Field>
      )}
      {(sub || gpt) && (
        <div className="card">
          <Row label={t('cloud.title')} hint={cloudHint(t, stored ?? draft, usage, hasRoutineToken, gpt ? app.cloudTest(draft.id) : null, now, lang)} onClick={() => void openCloud()} />
        </div>
      )}
    </Sheet>
  )
}

function ChatgptSignIn({ account, current }: { account: Account; current: () => Account }) {
  const t = useT()
  const app = useApp()
  const { codex } = app.platform
  const here = useEnsemble((s) => s.chatgpt.includes(account.id))
  const [who, setWho] = useState<ChatgptLogin | null>(null)
  const [busy, setBusy] = useState(false)
  const [install, setInstall] = useState<CodexInstall | null>(null)

  useEffect(() => codex?.onStatus(setInstall), [codex])
  useEffect(() => {
    if (codex && here) void codex.account(account.id).then(setWho, () => setWho(null))
  }, [codex, here, account.id])

  if (!codex) return null

  const login = async () => {
    setBusy(true)
    try {
      const login = await codex.login(account.id)
      await app.chatgptSignedIn(current(), login.email)
      setWho(login)
    } catch (e) {
      ui.fail(e)
    } finally {
      setBusy(false)
    }
  }

  const logout = async () => {
    try {
      await codex.logout(account.id)
      setWho(null)
      await app.refreshLogins(false)
    } catch (e) {
      ui.fail(e)
    }
  }

  const loading = busy && install?.state === 'downloading'
  return (
    <div className="card">
      {loading ? (
        <div className="row-item row-item--stack">
          <span className="row-item__label">{t('accounts.chatgptDownloading', { pct: Math.round(install.progress * 100) })}</span>
          <span className="meter__bar">
            <span className="meter__fill" style={{ width: `${Math.round(install.progress * 100)}%` }} />
          </span>
        </div>
      ) : busy ? (
        <Row label={t('accounts.chatgptWaiting')} hint={t('accounts.chatgptWaitingHint')}>
          <button className="btn btn--ghost btn--small" onClick={() => codex.cancelLogin(account.id)}>
            {t('common.cancel')}
          </button>
        </Row>
      ) : here && who ? (
        <Row label={who.email ?? t('accounts.chatgptSignedIn')} hint={who.plan === 'unknown' ? t('accounts.chatgpt') : t('accounts.chatgptPlan', { plan: who.plan.charAt(0).toUpperCase() + who.plan.slice(1) })}>
          <button className="btn btn--ghost btn--small" onClick={() => void logout()}>
            {t('accounts.chatgptLogout')}
          </button>
        </Row>
      ) : (
        <Row label={t('accounts.chatgptLogin')} hint={t('accounts.chatgptLoginHint')} onClick={() => void login()} />
      )}
    </div>
  )
}
