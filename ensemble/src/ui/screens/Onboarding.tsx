import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Plus } from 'lucide-react'
import { newAccount } from '../../core/accounts'
import { appendMessage, patchRoutine, patchSettings, upsertAccount } from '../../core/actions'
import { MAIN_THREAD } from '../../core/defaults'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Field, Segmented } from '../components/Form'
import { Orb } from '../components/Orb'
import { useApp } from '../context'
import { ui } from '../state'
import { AccountEditor } from './AccountEditor'
import { PairPhone } from './Pairing'

type Step = 'welcome' | 'accounts' | 'pair' | 'you'

export function Onboarding() {
  const app = useApp()
  const [step, setStep] = useState<Step>('welcome')
  const pc = !!app.platform.local
  const steps: Step[] = pc ? ['welcome', 'accounts', 'you'] : step === 'you' ? ['welcome', 'pair', 'you'] : ['welcome', 'pair']
  return (
    <div className="onboarding">
      <AnimatePresence mode="wait">
        <motion.div key={step} className="onboarding__step" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.22 }}>
          {step === 'welcome' && <Welcome onNext={() => setStep(pc ? 'accounts' : 'pair')} />}
          {step === 'accounts' && <Accounts onNext={() => setStep('you')} />}
          {step === 'pair' && <Pair onNext={() => setStep('you')} />}
          {step === 'you' && <You />}
        </motion.div>
      </AnimatePresence>
      <div className="onboarding__dots">
        {steps.map((s) => (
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
    if (status?.state !== 'ready') await local?.install().catch(ui.fail)
    upsertAccount({ ...newAccount('subscription', t('accounts.defaultSubName'), all), existingLogin: true, device: useEnsemble.getState().deviceId })
  }

  return (
    <>
      <h1 className="onboarding__title">{t('onboarding.accountsTitle')}</h1>
      <p className="onboarding__lead">{t('onboarding.accountsLead')}</p>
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

function Pair({ onNext }: { onNext: () => void }) {
  const t = useT()
  return (
    <>
      <h1 className="onboarding__title">{t('onboarding.pairTitle')}</h1>
      <p className="onboarding__lead">{t('onboarding.pairLead')}</p>
      <PairPhone onDone={() => !useEnsemble.getState().settings.onboarded && onNext()} />
    </>
  )
}

function You() {
  const t = useT()
  const app = useApp()
  const settings = useEnsemble((s) => s.settings)
  const [name, setName] = useState(settings.name)
  const [briefAt, setBriefAt] = useState('07:30')
  const [busy, setBusy] = useState(false)

  const finish = async () => {
    setBusy(true)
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
      <button className="btn btn--primary btn--wide" disabled={busy} onClick={() => void finish()}>
        {busy ? t('accounts.settingUp') : t('onboarding.finish')}
      </button>
    </>
  )
}
