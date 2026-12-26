import { useEffect, useState } from 'react'
import { older, phoneVersion } from '../../core/pairing'
import { useEnsemble } from '../../core/store'
import { useT, type Key } from '../../i18n'
import type { PhoneLink, PhoneProblem } from '../../platform/types'
import { Page } from '../components/Page'
import { QrCode } from '../components/QrCode'
import { Step } from '../components/Steps'
import { useApp } from '../context'
import { useCloudCount, useNow } from '../hooks'
import { ui } from '../state'
import { megabytes } from '../voice/VoiceSetup'

const SHOW_CODE_MS = 3 * 60_000
const RENEW_MS = 45_000
const SHORTEST_MS = 30_000

const ASKS: { does: Key; why: Key }[] = [
  { does: 'phone.keep', why: 'phone.keepWhy' },
  { does: 'phone.allow', why: 'phone.allowWhy' },
  { does: 'phone.install', why: 'phone.installWhy' },
]

interface App {
  version: string
  size: number
}

export function PhoneSetup() {
  const t = useT()
  const app = useApp()
  const connected = useEnsemble((s) => s.repo !== null)
  const has = useEnsemble((s) => phoneVersion(s.devices))
  const [apk, setApk] = useState<App | null>()
  const [pairing, setPairing] = useState(false)
  const old = has !== null && !!apk && older(has, apk.version)

  useEffect(() => void app.platform.phone?.app().then(setApk, ui.fail), [app])

  return (
    <Page title={t('screen.phone')} onBack={() => ui.set({ screen: ui.get().back, back: null })}>
      {connected ? (
        <>
          <p className="page__intro">{t('phone.intro')}</p>
          <ol className="guide phone-guide">
            <Step n={1} title={t('phone.load')}>
              {apk !== undefined && <LoadApp apk={apk} has={has} old={old} open={!pairing} onOpen={() => setPairing(false)} />}
            </Step>
            <Step n={2} title={t('phone.connect')}>
              <Connect has={has} old={old} open={pairing} setOpen={setPairing} />
            </Step>
          </ol>
        </>
      ) : (
        <>
          <p className="page__intro">{t('phone.needsRepo')}</p>
          <p>
            <button className="btn btn--primary" onClick={() => ui.set({ screen: 'sync' })}>
              {t('phone.toSync')}
            </button>
          </p>
        </>
      )}
    </Page>
  )
}

function LoadApp({ apk, has, old, open, onOpen }: { apk: App | null; has: string | null; old: boolean; open: boolean; onOpen: () => void }) {
  const t = useT()
  const [anyway, setAnyway] = useState(false)
  const current = has !== null && apk !== null && !old

  if (current && !anyway)
    return (
      <>
        <p>{t('phone.current', { version: has })}</p>
        <button
          className="btn btn--ghost btn--small"
          onClick={() => {
            setAnyway(true)
            onOpen()
          }}
        >
          {t('phone.again')}
        </button>
      </>
    )

  if (!open)
    return (
      <button className="btn btn--ghost btn--small" onClick={onOpen}>
        {t('phone.showLoad')}
      </button>
    )

  return (
    <>
      {old && <p>{has ? t('phone.update', { version: has }) : t('phone.updateOld')}</p>}
      <Download apk={apk} />
    </>
  )
}

function Download({ apk }: { apk: App | null }) {
  const t = useT()
  const app = useApp()
  const now = useNow(5_000)
  const [link, setLink] = useState<PhoneLink | null>(null)
  const [problem, setProblem] = useState<PhoneProblem | null>(null)
  const [share, setShare] = useState<number | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => app.platform.phone?.onProgress(setShare), [app])

  useEffect(() => {
    let left = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      const result = await app.phoneLink()
      if (left || !result) return
      setShare(null)
      if ('problem' in result) return setProblem(result.problem)
      setLink(result)
      timer = setTimeout(() => void load(), Math.max(SHORTEST_MS, result.until - Date.now() - RENEW_MS))
    }
    setProblem(null)
    void load()
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [app, round])

  if (problem) return <Trouble problem={problem} onRetry={() => setRound((n) => n + 1)} />

  const pct = Math.round((share ?? 0) * 100)
  if (!link || link.until <= now)
    return (
      <div className="phone-progress">
        <span className="progress">
          <span style={{ width: `${pct}%` }} />
        </span>
        {share === null ? t('phone.getting') : t('phone.uploading', { pct })}
      </div>
    )

  return (
    <>
      <QrCode text={link.url} label={t('phone.qrLabel')} />
      <p>{t('phone.scan', { version: apk?.version ?? '', size: megabytes(apk?.size ?? 0) })}</p>
      <p>{t('phone.short')}</p>
      <span className="phone-step__head">{t('phone.asks')}</span>
      <ul className="phone-asks">
        {ASKS.map(({ does, why }) => (
          <li key={does}>
            <strong>{t(does)}</strong>
            <span>{t(why)}</span>
          </li>
        ))}
      </ul>
      <ByHand />
    </>
  )
}

function Trouble({ problem, onRetry }: { problem: PhoneProblem; onRetry: () => void }) {
  const t = useT()
  return (
    <>
      <p className="guide-step__error">{t(`phone.problem.${problem}`)}</p>
      <span className="phone-actions">
        {problem === 'token' && (
          <button className="btn btn--ghost btn--small" onClick={() => ui.set({ screen: 'sync' })}>
            {t('screen.sync')}
          </button>
        )}
        {problem !== 'missing' && (
          <button className="btn btn--ghost btn--small" onClick={onRetry}>
            {t('phone.retry')}
          </button>
        )}
      </span>
      {problem !== 'missing' && <ByHand />}
    </>
  )
}

function ByHand() {
  const t = useT()
  const app = useApp()

  const show = async () => {
    const path = await app.platform.phone!.saveApp()
    ui.toast(t('phone.fileShown', { name: path.split(/[\\/]/).at(-1)! }))
  }

  return (
    <>
      <p>{t('phone.fileHint')}</p>
      <button className="btn btn--ghost btn--small" onClick={() => void show().catch(ui.fail)}>
        {t('phone.file')}
      </button>
    </>
  )
}

function Connect({ has, old, open, setOpen }: { has: string | null; old: boolean; open: boolean; setOpen: (open: boolean) => void }) {
  const t = useT()
  const app = useApp()
  const devices = useEnsemble((s) => s.devices)
  const { ready, total } = useCloudCount('subscription')
  const [shown, setShown] = useState<{ code: string; known: string[] } | null>(null)
  const phones = Object.values(devices).filter((d) => d.kind === 'android').map((d) => d.id)
  const joined = !!shown && phones.some((id) => !shown.known.includes(id))

  useEffect(() => {
    if (!open) return setShown(null)
    const timer = setTimeout(() => setOpen(false), SHOW_CODE_MS)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!joined) return
    setOpen(false)
    ui.toast(t('phone.joined'))
  }, [joined])

  const show = async () => {
    const code = await app.pairingCode()
    if (!code) return ui.toast(t('problem.token'))
    setShown({ code, known: phones })
    setOpen(true)
  }

  const copy = async () => {
    await navigator.clipboard.writeText(shown!.code)
    ui.toast(t('pair.copied'))
  }

  if (!open || !shown)
    return (
      <>
        <p>{t(has === null ? 'phone.open' : 'phone.connected')}</p>
        {old && <p>{t('phone.loadFirst')}</p>}
        {has === null && <p>{ready < total ? t('pair.cloudFirst', { n: ready, m: total }) : t('pair.note')}</p>}
        <button className="btn btn--ghost btn--small" onClick={() => void show().catch(ui.fail)}>
          {t('phone.showPair')}
        </button>
      </>
    )

  return (
    <>
      <QrCode text={`${t('pair.camera')} ${shown.code}`} label={t('pair.qrLabel')} />
      <p>{t('pair.scanThis')}</p>
      <p>{t('pair.secret')}</p>
      <span className="phone-actions">
        <button className="btn btn--ghost btn--small" onClick={() => void copy().catch(ui.fail)}>
          {t('pair.copy')}
        </button>
        <button className="btn btn--ghost btn--small" onClick={() => setOpen(false)}>
          {t('pair.hide')}
        </button>
      </span>
    </>
  )
}
