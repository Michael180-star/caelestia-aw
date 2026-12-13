import { useEffect, useState } from 'react'
import { Download, FolderOpen } from 'lucide-react'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Row, Section } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { ui } from '../state'

export function ThisPc() {
  const t = useT()
  const app = useApp()
  const status = useEnsemble((s) => s.localStatus)
  const free = useEnsemble((s) => s.devices[s.deviceId]?.freeSubscription ?? false)
  const [outputDir, setOutputDir] = useState('')
  const { local, pc } = app.platform

  useEffect(() => {
    void pc?.outputDir().then(setOutputDir)
  }, [pc])

  const install = async () => {
    try {
      await local?.install()
    } catch (e) {
      ui.toast(e instanceof Error ? e.message : String(e))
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
          <Row label={status.state === 'error' ? t('pc.error') : t('pc.missing')} hint={status.error ?? t('pc.missingHint')}>
            <button className="btn btn--primary btn--small" onClick={() => void install()}>
              <Download size={16} /> {t('pc.install')}
            </button>
          </Row>
        )}
        <Row label={t('pc.login')} hint={status?.loggedIn ? t('pc.loggedIn') : t('pc.notLoggedIn')} />
      </Section>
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
        <pre className="code-line">bind = SUPER, A, exec, ensemble --toggle</pre>
      </Section>
    </Page>
  )
}
