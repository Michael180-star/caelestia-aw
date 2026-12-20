import { useEffect } from 'react'
import type { Ensemble } from '../core/app'
import { readSetupFile } from '../core/setupFile'
import { store } from '../core/store'
import { translate, type Translate } from '../i18n'
import { useApp } from './context'
import { connectError } from './errors'
import { ui } from './state'

const SHOW_MS = 9000

let running = false
let again = false

async function importOnce(app: Ensemble): Promise<void> {
  const pc = app.platform.pc!
  const request = await pc.takeSetup()
  if (!request) return
  const t: Translate = (key, vars) => translate(store.get().settings.language, key, vars)
  const read = request.text === null ? null : readSetupFile(request.text)
  let ok = false
  let message: string
  if (!read) message = t('setup.unreadable')
  else if ('error' in read) message = t('setup.invalid', { error: read.error })
  else {
    try {
      const result = await app.importSetup(read.file)
      ok = true
      message = [t('setup.imported', { n: result.accounts, m: result.cloud }), result.problem && t(`problem.${result.problem}`)].filter(Boolean).join(' ')
    } catch (e) {
      message = t('setup.failed', { error: connectError(t, e) })
    }
  }
  await pc.setupDone(request.path, ok)
  ui.toast(message, SHOW_MS)
  if (ok && store.get().settings.onboarded) ui.set({ screen: 'settings' })
}

async function take(app: Ensemble): Promise<void> {
  if (running) return void (again = true)
  running = true
  try {
    do {
      again = false
      await importOnce(app).catch(ui.fail)
    } while (again)
  } finally {
    running = false
  }
}

export function useSetupFile(ready: boolean) {
  const app = useApp()
  useEffect(() => {
    if (!ready || !app.platform.pc) return
    const off = app.platform.pc.onSetup(() => void take(app))
    void take(app)
    return off
  }, [app, ready])
}
