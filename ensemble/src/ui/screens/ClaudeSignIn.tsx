import { useState, type FormEvent } from 'react'
import { loginFor, sameLogin } from '../../core/accounts'
import { store, useEnsemble } from '../../core/store'
import type { Account } from '../../core/types'
import { useT } from '../../i18n'
import { Field, Row } from '../components/Form'
import { useApp } from '../context'
import { dayMonth } from '../format'
import { cancelSignIn, signIn } from '../signIn'
import { ui, useUi } from '../state'

function suggestion(): string {
  const { logins, accounts } = store.get()
  return logins.find((l) => !accounts.some((a) => a.kind === 'subscription' && !a.deletedAt && sameLogin(a, l)))?.email ?? ''
}

export function ClaudeSignIn({ account, onSignedIn }: { account: Account | null; onSignedIn?: (a: Account) => void }) {
  const t = useT()
  const app = useApp()
  const lang = useEnsemble((s) => s.settings.language)
  const login = useEnsemble((s) => (account ? loginFor(account, s.logins) : undefined))
  const running = useUi((s) => s.signIn)
  const [email, setEmail] = useState(suggestion)

  if (running && running.account === (account?.id ?? null)) return <SignInProgress />

  const start = async (as?: string) => {
    const result = await signIn(app, t, account, as)
    if (result) onSignedIn?.(result)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void start(email.trim())
  }

  const signOut = async () => {
    if (!login || !account || !(await ui.confirm(t('login.signOutConfirm', { email: login.email }), t('login.signOut')))) return
    await app.signOut(account.id).catch(ui.fail)
  }

  if (login && !login.ended) {
    const until = login.expiresAt ? t('login.until', { when: dayMonth(login.expiresAt, lang) }) : t('login.signedIn')
    return (
      <div className="card">
        <Row label={login.email} hint={login.source === 'pc' ? t('login.viaPc') : until}>
          {login.source === 'pc' ? (
            <button className="btn btn--primary btn--small" onClick={() => void start()}>
              {t('login.button')}
            </button>
          ) : (
            <button className="btn btn--ghost btn--small" onClick={() => void signOut()}>
              {t('login.signOut')}
            </button>
          )}
        </Row>
      </div>
    )
  }

  if (account?.email)
    return (
      <div className="card">
        <Row label={account.email} hint={t(login ? 'login.ended' : 'login.notHere')}>
          <button className="btn btn--primary btn--small" onClick={() => void start()}>
            {t('login.button')}
          </button>
        </Row>
      </div>
    )

  return (
    <form className="login-form" onSubmit={submit}>
      <Field label={t('login.email')} hint={t('login.hint')}>
        <span className="login-form__line">
          <input className="field" type="email" name="email" autoComplete="email" required value={email} placeholder={t('login.emailPlaceholder')} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn btn--primary" type="submit">
            {t('login.button')}
          </button>
        </span>
      </Field>
    </form>
  )
}

export function SignInProgress() {
  const t = useT()
  const app = useApp()
  const install = useEnsemble((s) => s.localStatus)
  const url = useUi((s) => s.signIn?.url ?? null)
  const wrongCode = useUi((s) => s.signIn?.wrongCode ?? false)
  const [help, setHelp] = useState(false)
  const [code, setCode] = useState('')
  const pct = Math.round((install?.progress ?? 0) * 100)

  const copy = async () => {
    await navigator.clipboard.writeText(url!)
    ui.toast(t('login.linkCopied'))
  }

  const send = (e: FormEvent) => {
    e.preventDefault()
    if (code.trim()) app.platform.local?.loginCode(code)
  }

  return (
    <div className="card">
      <Row label={install?.state === 'downloading' ? t('login.installing', { pct }) : t('login.waiting')} hint={install?.state === 'downloading' ? undefined : t('login.waitingHint')}>
        <button className="btn btn--ghost btn--small" onClick={() => cancelSignIn(app)}>
          {t('common.cancel')}
        </button>
      </Row>
      {url && !help && <Row label={<span className="link-btn">{t('login.noBrowser')}</span>} onClick={() => setHelp(true)} />}
      {url && help && (
        <div className="row-item row-item--stack">
          <span className="row-item__hint">{t('login.codeHint')}</span>
          <span className="login-form__line">
            <button className="btn btn--ghost btn--small" onClick={() => void app.platform.openExternal(url)}>
              {t('login.openLink')}
            </button>
            <button className="btn btn--ghost btn--small" onClick={() => void copy().catch(ui.fail)}>
              {t('login.copyLink')}
            </button>
          </span>
          <form className="login-form__line" onSubmit={send}>
            <input className="field field--mono" autoComplete="off" spellCheck={false} aria-label={t('login.code')} placeholder={t('login.code')} value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn btn--primary" type="submit">
              {t('login.codeSend')}
            </button>
          </form>
          {wrongCode && <span className="login-form__wrong">{t('login.codeWrong')}</span>}
        </div>
      )}
    </div>
  )
}
