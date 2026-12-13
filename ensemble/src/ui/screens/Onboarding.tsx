import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Plus } from 'lucide-react'
import { appendMessage, patchRoutine, patchSettings, upsertAccount } from '../../core/actions'
import { MAIN_THREAD } from '../../core/defaults'
import { uid } from '../../core/ids'
import { useEnsemble } from '../../core/store'
import type { Account } from '../../core/types'
import { useT } from '../../i18n'
import { Field, Segmented } from '../components/Form'
import { Orb } from '../components/Orb'
import { useApp } from '../context'
import { ui } from '../state'
import { AccountEditor } from './AccountEditor'

type Step = 'welcome' | 'accounts' | 'you'

export function Onboarding() {
  const [step, setStep] = useState<Step>('welcome')
  return (
    <div className="onboarding">
      <AnimatePresence mode="wait">
        <motion.div key={step} className="onboarding__step" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.22 }}>
          {step === 'welcome' && <Welcome onNext={() => setStep('accounts')} />}
          {step === 'accounts' && <Accounts onNext={() => setStep('you')} />}
          {step === 'you' && <You />}
        </motion.div>
      </AnimatePresence>
      <div className="onboarding__dots">
        {(['welcome', 'accounts', 'you'] as Step[]).map((s) => (
          <span key={s} className={s === step ? 'is-active' : ''} />
        ))}
      </div>
    </div>
  )
}

function Welcome({ onNext }: { onNext: () => void }) {
  const t = useT()
  const language = useEnsemble((s) => s.settings.language)
  return (
    <>
      <Orb state="idle" size={96} />
      <h1 className="onboarding__title">Ensemble</h1>
      <p className="onboarding__lead">{t('onboarding.lead')}</p>
      <Segmented value={language} onChange={(l) => patchSettings({ language: l })} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} />
      <button className="btn btn--primary btn--wide" onClick={onNext}>
        {t('onboarding.start')}
      </button>
    </>
  )
}

function Accounts({ onNext }: { onNext: () => void }) {
  const t = useT()
  const app = useApp()
  const all = useEnsemble((s) => s.accounts)
  const accounts = all.filter((a) => !a.deletedAt)
  const status = useEnsemble((s) => s.localStatus)
  const [adding, setAdding] = useState(false)
  const local = app.platform.local
  const hasLocalLogin = accounts.some((a) => a.existingLogin)

  const addLocalLogin = async () => {
    if (status?.state !== 'ready') await local?.install().catch((e: unknown) => ui.toast(e instanceof Error ? e.message : String(e)))
    const account: Account = { id: uid('acc'), name: t('accounts.defaultSubName'), kind: 'subscription', enabled: true, order: accounts.length, share: 50, weeklyReservePct: 10, dailyBudgetUsd: null, monthlyBudgetUsd: null, existingLogin: true, device: useEnsemble.getState().deviceId, createdAt: Date.now(), updatedAt: 0 }
    upsertAccount(account)
  }

  return (
    <>
      <h1 className="onboarding__title">{t('onboarding.accountsTitle')}</h1>
      <p className="onboarding__lead">{local ? t('onboarding.accountsLead') : t('onboarding.accountsLeadPhone')}</p>
      <div className="onboarding__list">
        {accounts.map((a) => (
          <div key={a.id} className="onboarding__account">
            <Check size={18} />
            <span>{a.name}</span>
            <small>{a.kind === 'subscription' ? t('accounts.subscription') : t('accounts.api')}</small>
          </div>
        ))}
        {local && !hasLocalLogin && (
          <button className="onboarding__option" onClick={() => void addLocalLogin()} disabled={status?.state === 'downloading'}>
            <strong>{t('onboarding.localLogin')}</strong>
            <span>{status?.state === 'downloading' ? t('pc.downloadingPct', { pct: Math.round(status.progress * 100) }) : status?.loggedIn ? t('accounts.localLoginFound') : t('onboarding.localLoginHint')}</span>
          </button>
        )}
        <button className="onboarding__option" onClick={() => setAdding(true)}>
          <strong>
            <Plus size={16} /> {t('onboarding.addAccount')}
          </strong>
          <span>{t('onboarding.addAccountHint')}</span>
        </button>
      </div>
      <button className="btn btn--primary btn--wide" disabled={!accounts.length} onClick={onNext}>
        {t('common.next')}
      </button>
      <AnimatePresence>{adding && <AccountEditor account={null} onClose={() => setAdding(false)} />}</AnimatePresence>
    </>
  )
}

function You() {
  const t = useT()
  const app = useApp()
  const settings = useEnsemble((s) => s.settings)
  const apiAccount = useEnsemble((s) => s.accounts.find((a) => a.kind === 'api' && !a.deletedAt && s.secrets[a.id]))
  const [name, setName] = useState(settings.name)
  const [briefAt, setBriefAt] = useState('07:30')
  const [cloud, setCloud] = useState(!!apiAccount)
  const [busy, setBusy] = useState(false)

  const finish = async () => {
    setBusy(true)
    if (cloud && apiAccount) await app.setupCloud(apiAccount.id).catch((e: unknown) => ui.toast(e instanceof Error ? e.message : String(e)))
    if (useEnsemble.getState().settings.onboarded) return
    patchSettings({ name: name.trim() })
    app.finishOnboarding()
    const brief = useEnsemble.getState().routines.brief
    if (brief?.schedule.type === 'daily') patchRoutine('brief', { schedule: { ...brief.schedule, time: briefAt } })
    appendMessage({ threadId: MAIN_THREAD, role: 'assistant', text: t('onboarding.firstMessage', { name: name.trim() || t('onboarding.you'), time: briefAt }) })
  }

  return (
    <>
      <h1 className="onboarding__title">{t('onboarding.youTitle')}</h1>
      <Field label={t('settings.name')}>
        <input className="field" autoFocus value={name} placeholder={t('settings.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t('settings.address')}>
        <Segmented value={settings.address} onChange={(address) => patchSettings({ address })} options={[{ value: 'du', label: 'Du' }, { value: 'sie', label: 'Sie' }]} />
      </Field>
      <Field label={t('onboarding.briefAt')} hint={t('onboarding.briefHint')}>
        <input className="field" type="time" value={briefAt} onChange={(e) => e.target.value && setBriefAt(e.target.value)} />
      </Field>
      {apiAccount && (
        <label className="check">
          <input type="checkbox" checked={cloud} onChange={(e) => setCloud(e.target.checked)} />
          <span>
            <strong>{t('onboarding.cloud')}</strong>
            <small>{t('onboarding.cloudHint')}</small>
          </span>
        </label>
      )}
      <button className="btn btn--primary btn--wide" disabled={busy} onClick={() => void finish()}>
        {busy ? t('accounts.settingUp') : t('onboarding.finish')}
      </button>
    </>
  )
}
