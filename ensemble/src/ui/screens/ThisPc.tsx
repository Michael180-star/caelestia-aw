import { useEffect, useState } from 'react'
import { Download, FolderOpen } from 'lucide-react'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import type { BrowserStatus } from '../../platform/types'
import { Row, Section } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { plainError } from '../errors'
import { ui } from '../state'

export function ThisPc() {
  const t = useT()
  const app = useApp()
  const status = useEnsemble((s) => s.localStatus)
  const free = useEnsemble((s) => s.devices[s.deviceId]?.freeSubscription ?? false)
  const browserOn = useEnsemble((s) => s.settings.browser)
  const emails = useEnsemble((s) => [...new Set(s.logins.filter((l) => !l.ended).map((l) => l.email))].join(', '))
  const [outputDir, setOutputDir] = useState('')
  const [browser, setBrowser] = useState<BrowserStatus | null>(null)
  const [installing, setInstalling] = useState(false)
  const { local, pc } = app.platform

  useEffect(() => {
    void pc?.outputDir().then(setOutputDir)
  }, [pc])

  useEffect(() => {
    if (browserOn) void pc?.browser().then(setBrowser, ui.fail)
  }, [pc, browserOn])

  const install = async () => {
    try {
      await local?.install()
    } catch (e) {
      ui.fail(e)
    }
  }

  const installBrowser = async () => {
    setInstalling(true)
    try {
      setBrowser((await pc?.installBrowser()) ?? null)
    } catch (e) {
      ui.fail(e)
    } finally {
      setInstalling(false)
    }
  }

  return (
    <Page title={t('screen.pc')} onBack={() => ui.set({ screen: null })}>
      <Section title={t('pc.engine')} note={t('pc.engineHint')}>
        {status?.state === 'ready' && <Row label={t('pc.ready')} hint={t('pc.version', { version: status.version ?? '' })} />}
        {status?.state === 'downloading' && (
          <div className="row-item row-item--stack">
            <span className="row-item__label">{t('pc.downloading')}</span>
            <span className="meter__bar">
              <span className="meter__fill" style={{ width: `${Math.round(status.progress * 100)}%` }} />
            </span>
          </div>
        )}
        {(status?.state === 'missing' || status?.state === 'error') && (
          <Row label={status.state === 'error' ? t('pc.error') : t('pc.missing')} hint={status.error ? plainError(t, status.error) : t('pc.missingHint')}>
            <button className="btn btn--primary btn--small" onClick={() => void install()}>
              <Download size={16} /> {t('pc.install')}
            </button>
          </Row>
        )}
        <Row label={t('pc.login')} hint={emails || t('pc.notLoggedIn')} onClick={() => ui.set({ screen: 'accounts' })} />
      </Section>
      {browserOn && browser && (
        <Section title={t('pc.browser')} note={t('pc.browserHint')}>
          {browser.ready ? (
            <Row label={browser.name} hint={browser.path ?? undefined} />
          ) : (
            <Row label={t('pc.browserMissing')} hint={installing ? t('pc.downloading') : t('pc.browserMissingHint')}>
              <button className="btn btn--primary btn--small" disabled={installing} onClick={() => void installBrowser()}>
                <Download size={16} /> {t('pc.install')}
              </button>
            </Row>
          )}
        </Section>
      )}
      <Section title={t('pc.phone')} note={t('pc.phoneHint')}>
        <Row label={free ? t('pc.phoneUses') : t('pc.phoneIdle')} />
      </Section>
      {outputDir && (
        <Section title={t('pc.outputs')}>
          <Row label={outputDir} onClick={() => void pc?.openPath(outputDir)}>
            <FolderOpen size={18} />
          </Row>
        </Section>
      )}
      <Section title={t('pc.shortcut')} note={t('pc.shortcutHint')}>
        <pre className="code-line">ensemble --toggle</pre>
      </Section>
    </Page>
  )
}
