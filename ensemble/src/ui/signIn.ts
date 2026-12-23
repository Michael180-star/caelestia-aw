import { sameLogin } from '../core/accounts'
import type { Ensemble } from '../core/app'
import type { Account } from '../core/types'
import type { Translate } from '../i18n'
import { connectError } from './errors'
import { ui } from './state'

let attempt = 0

export async function signIn(app: Ensemble, t: Translate, account: Account | null, email = account?.email ?? ''): Promise<Account | null> {
  const id = ++attempt
  const off = app.platform.local!.onLoginProgress((p) => id === attempt && ui.set((s) => ({ signIn: s.signIn && { ...s.signIn, ...p } })))
  ui.set({ signIn: { account: account?.id ?? null, url: null, wrongCode: false } })
  try {
    const result = await app.signIn(account, email)
    if (id === attempt) ui.toast(t(!email || sameLogin({ email }, result) ? 'login.done' : 'login.other', { email: result.email ?? '' }))
    return result
  } catch (e) {
    if (id === attempt) ui.toast(connectError(t, e))
    return null
  } finally {
    off()
    if (id === attempt) ui.set({ signIn: null })
  }
}

export function cancelSignIn(app: Ensemble) {
  attempt++
  ui.set({ signIn: null })
  app.platform.local?.cancelLogin()
}
