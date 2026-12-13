import { useState } from 'react'
import { CreditCard, Sparkles } from 'lucide-react'
import { removeAccount, upsertAccount } from '../../core/actions'
import { uid } from '../../core/ids'
import { useEnsemble } from '../../core/store'
import type { Account, AccountKind } from '../../core/types'
import { useT } from '../../i18n'
import { Field, Row, Slider, Toggle } from '../components/Form'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { ui } from '../state'

const CONSOLE_URL = 'https://console.anthropic.com/settings/keys'

function blankAccount(kind: AccountKind, order: number, name: string): Account {
  return { id: uid('acc'), name, kind, enabled: true, order, share: 50, weeklyReservePct: 10, dailyBudgetUsd: null, monthlyBudgetUsd: null, existingLogin: false, createdAt: Date.now(), updatedAt: 0 }
}

const budget = (value: string) => (value.trim() === '' ? null : Math.max(0, Number(value.replace(',', '.')) || 0))

export function AccountEditor({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const t = useT()
  const accounts = useEnsemble((s) => s.accounts)
  const [draft, setDraft] = useState(account)
  if (!draft) {
    const order = Math.max(-1, ...accounts.map((a) => a.order)) + 1
    const pick = (kind: AccountKind) => setDraft(blankAccount(kind, order, kind === 'subscription' ? t('accounts.defaultSubName') : t('accounts.defaultApiName')))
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
        </div>
      </Sheet>
    )
  }
  return <EditForm draft={draft} isNew={!account} onChange={setDraft} onClose={onClose} />
}

function EditForm({ draft, isNew, onChange, onClose }: { draft: Account; isNew: boolean; onChange: (a: Account) => void; onClose: () => void }) {
  const t = useT()
  const app = useApp()
  const hasSecret = useEnsemble((s) => s.secrets[draft.id] === true)
  const localLogin = useEnsemble((s) => s.localStatus?.loggedIn ?? false)
  const cloud = useEnsemble((s) => s.cloud)
  const distribution = useEnsemble((s) => s.settings.distribution)
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<Account>) => onChange({ ...draft, ...patch })
  const sub = draft.kind === 'subscription'
  const canUseLocalLogin = sub && !!app.platform.local
  const needsSecret = !(sub && draft.existingLogin)
  const valid = draft.name.trim() && (!needsSecret || hasSecret || secret.trim())

  const persist = async () => {
    upsertAccount({ ...draft, name: draft.name.trim() })
    if (needsSecret && secret.trim()) await app.saveSecret(draft.id, secret)
  }

  const save = async () => {
    try {
      await persist()
      onClose()
    } catch (e) {
      ui.fail(e)
    }
  }

  const enableCloud = async () => {
    setBusy(true)
    try {
      await persist()
      await app.setupCloud(draft.id)
      ui.toast(t('accounts.cloudReady'))
      onClose()
    } catch (e) {
      ui.fail(e)
      setBusy(false)
    }
  }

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
                removeAccount(draft.id)
                void app.platform.secrets.remove(draft.id)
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
        {canUseLocalLogin && (
          <Row label={t('accounts.useLocalLogin')} hint={localLogin ? t('accounts.localLoginFound') : t('accounts.localLoginMissing')}>
            <Toggle on={draft.existingLogin} onChange={(existingLogin) => set({ existingLogin, device: existingLogin ? useEnsemble.getState().deviceId : undefined })} />
          </Row>
        )}
      </div>
      {needsSecret && (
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
      {!sub && (
        <button className="link-btn" onClick={() => void app.platform.openExternal(CONSOLE_URL)}>
          {t('accounts.getKey')}
        </button>
      )}
      {sub ? (
        <Field label={t('accounts.reserveLabel')} hint={t('accounts.reserveHint', { pct: draft.weeklyReservePct })}>
          <Slider value={draft.weeklyReservePct} min={0} max={60} step={5} onChange={(weeklyReservePct) => set({ weeklyReservePct })} format={(v) => `${v} %`} />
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
      {distribution === 'balanced' && (
        <Field label={t('accounts.share')} hint={t('accounts.shareHint')}>
          <Slider value={draft.share} min={0} max={100} step={5} onChange={(share) => set({ share })} />
        </Field>
      )}
      {!sub &&
        (cloud?.accountId === draft.id ? (
          <p className="form-note">{t('accounts.isCloud')}</p>
        ) : (
          <div className="cloud-offer">
            <p>{cloud ? t('accounts.moveCloud') : t('accounts.offerCloud')}</p>
            <button className="btn btn--ghost" disabled={busy || !valid} onClick={() => void enableCloud()}>
              {busy ? t('accounts.settingUp') : t('accounts.useForCloud')}
            </button>
          </div>
        ))}
    </Sheet>
  )
}
