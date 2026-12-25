import { useEffect, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { cloudReady } from '../../core/accounts'
import { readPairing } from '../../core/pairing'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Row, Section } from '../components/Form'
import { QrCode } from '../components/QrCode'
import { useApp } from '../context'
import { connectError } from '../errors'
import { useCloudCount } from '../hooks'
import { ui } from '../state'

const SHOW_CODE_MS = 3 * 60_000

export function ShowPairing() {
  const t = useT()
  const app = useApp()
  const devices = useEnsemble((s) => s.devices)
  const { ready, total } = useCloudCount()
  const [code, setCode] = useState<string | null>(null)

  useEffect(() => {
    if (!code) return
    const timer = setTimeout(() => setCode(null), SHOW_CODE_MS)
    return () => clearTimeout(timer)
  }, [code])

  const show = async () => {
    const next = await app.pairingCode()
    if (next) setCode(next)
    else ui.toast(t('problem.token'))
  }
  const copy = async () => {
    await navigator.clipboard.writeText(code ?? '')
    ui.toast(t('pair.copied'))
  }
  const phones = Object.values(devices).filter((d) => d.kind === 'android').length
  return (
    <Section title={t('pair.title')} note={code ? t('pair.secret') : ready < total ? t('pair.cloudFirst', { n: ready, m: total }) : t('pair.note')}>
      {code ? (
        <div className="pairing">
          <QrCode text={code} label={t('pair.qrLabel')} />
          <p>{t('pair.scanThis')}</p>
          <span className="pairing__actions">
            <button className="btn btn--ghost btn--small" onClick={() => void copy().catch(ui.fail)}>
              {t('pair.copy')}
            </button>
            <button className="btn btn--ghost btn--small" onClick={() => setCode(null)}>
              {t('pair.hide')}
            </button>
          </span>
        </div>
      ) : (
        <Row label={t('pair.show')} hint={phones ? t('pair.again') : t('pair.showHint')} onClick={() => void show().catch(ui.fail)} />
      )}
    </Section>
  )
}

export function PairPhone({ onDone }: { onDone?: () => void }) {
  const t = useT()
  const app = useApp()
  const scan = app.platform.scan
  const [pasting, setPasting] = useState(!scan)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pair = async (code: string) => {
    const pairing = readPairing(code)
    if (!pairing) return setError(t('pair.invalid'))
    setBusy(true)
    setError(null)
    try {
      const problem = await app.pair(pairing)
      if (problem) return setError(t(`problem.${problem}`))
      setText('')
      ui.toast(t('pair.done'))
      onDone?.()
    } catch (e) {
      setError(connectError(t, e))
    } finally {
      setBusy(false)
    }
  }

  const scanCode = async () => {
    const code = await scan?.(t('pair.scanHint'))
    if (code) await pair(code)
  }

  return (
    <div className="pair-phone">
      {scan && (
        <button className="btn btn--primary btn--wide" disabled={busy} onClick={() => void scanCode()}>
          <ScanLine size={18} /> {busy ? t('sync.connecting') : t('pair.scan')}
        </button>
      )}
      {pasting ? (
        <>
          <textarea className="field field--mono pair-phone__code" rows={3} autoCapitalize="off" autoCorrect="off" spellCheck={false} value={text} placeholder="ensemble1.…" aria-label={t('pair.pasteLabel')} onChange={(e) => setText(e.target.value)} />
          <button className={`btn ${scan ? 'btn--ghost' : 'btn--primary'} btn--wide`} disabled={busy || !text.trim()} onClick={() => void pair(text)}>
            {busy && !scan ? t('sync.connecting') : t('pair.connect')}
          </button>
        </>
      ) : (
        <button className="link-btn" onClick={() => setPasting(true)}>
          {t('pair.paste')}
        </button>
      )}
      {error && <p className="pair-phone__error">{error}</p>}
    </div>
  )
}

export function useCloudGap(): number {
  return useEnsemble((s) => s.accounts.filter((a) => a.kind === 'subscription' && !a.deletedAt && a.cloud && (!cloudReady(a, s.secrets) || s.usage[a.id]?.cloudError === 'token')).length)
}
