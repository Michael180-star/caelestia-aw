import { KeyRound, X } from 'lucide-react'
import { renewals } from '../../core/accounts'
import { useEnsemble } from '../../core/store'
import { dayKey } from '../../core/time'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { dayMonth } from '../format'
import { useNow } from '../hooks'
import { cancelSignIn, signIn } from '../signIn'
import { ui, useUi } from '../state'

export function LoginBanner() {
  const t = useT()
  const app = useApp()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const accounts = useEnsemble((s) => s.accounts)
  const secrets = useEnsemble((s) => s.secrets)
  const logins = useEnsemble((s) => s.logins)
  const chatgpt = useEnsemble((s) => s.chatgpt)
  const running = useUi((s) => s.signIn)
  const later = useUi((s) => s.signInLater)
  const today = dayKey(now)
  const due = renewals(accounts, { secrets, logins, chatgpt }, now).find((r) => r.login.ended || later !== today)
  if (!due) return null
  const { account, login } = due
  const waiting = running?.account === account.id
  const vars = { email: login.email, when: login.expiresAt ? dayMonth(login.expiresAt, lang) : '' }
  return (
    <div className="login-banner" role="status">
      <KeyRound size={16} />
      <span>{waiting ? t('login.waitingHint') : t(login.ended ? 'login.bannerEnded' : 'login.bannerSoon', vars)}</span>
      <button className="notice__action" onClick={() => (waiting ? cancelSignIn(app) : void signIn(app, t, account))}>
        {waiting ? t('common.cancel') : t('login.again')}
      </button>
      {!login.ended && !waiting && (
        <button className="icon-btn" aria-label={t('login.later')} onClick={() => ui.set({ signInLater: today })}>
          <X size={16} />
        </button>
      )}
    </div>
  )
}
