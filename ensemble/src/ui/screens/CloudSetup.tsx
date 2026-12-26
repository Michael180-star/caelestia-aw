import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { DEFAULT_CLOUD_STARTS, routineSecret } from '../../core/accounts'
import { FireError, parseRoutineInput, ROUTINES_URL } from '../../core/cloud/fire'
import { ROUTINE_PROMPT } from '../../core/cloud/protocol'
import { DEFAULT_REPO } from '../../core/github/setup'
import { cloudStartsToday } from '../../core/limits'
import { useEnsemble } from '../../core/store'
import type { Account, AccountUsage } from '../../core/types'
import { useT, type Translate } from '../../i18n'
import { Field, Slider } from '../components/Form'
import { Step, WebLink } from '../components/Steps'
import { useApp } from '../context'
import { relative, stamp } from '../format'
import { useNow } from '../hooks'
import { ui } from '../state'

const CODE_URL = 'https://claude.ai/code'
const TEST_PATIENCE_MS = 6 * 60_000
const CLOCK_SLACK_MS = 60_000

type Test = { since: number; url: string | null }
type Tone = 'ok' | 'wait' | 'bad' | 'off'

function cloudStatus(t: Translate, account: Account, usage: AccountUsage | undefined, hasToken: boolean, test: Test | null, now: number, lang: 'de' | 'en'): { text: string; tone: Tone } {
  const cloud = account.cloud
  const tested = cloud?.testedAt
  if (!cloud) return { text: t('cloud.statusOff'), tone: 'off' }
  if (!hasToken) return { text: t('cloud.statusNoToken'), tone: 'off' }
  if (usage?.cloudError === 'token') return { text: t('cloud.statusToken'), tone: 'bad' }
  if (usage?.cloudError === 'routine') return { text: t('cloud.statusRoutine'), tone: 'bad' }
  if (test && !(tested && tested > test.since - CLOCK_SLACK_MS)) return now - test.since > TEST_PATIENCE_MS ? { text: t('cloud.statusNoAnswer'), tone: 'bad' } : { text: t('cloud.statusTesting'), tone: 'wait' }
  if (usage?.cloudBlockedUntil && usage.cloudBlockedUntil > now) return { text: t('cloud.statusLimit', { when: stamp(usage.cloudBlockedUntil, now, lang, { yesterday: t('time.yesterday') }) }), tone: 'wait' }
  if (tested) return { text: t('cloud.statusTested', { when: relative(tested, now, lang) }), tone: 'ok' }
  return { text: t('cloud.statusUntested'), tone: 'wait' }
}

export function cloudHint(t: Translate, account: Account, usage: AccountUsage | undefined, hasToken: boolean, now: number, lang: 'de' | 'en'): string {
  return account.cloud ? cloudStatus(t, account, usage, hasToken, null, now, lang).text : t('cloud.offHint')
}

export function CloudSetup({ accountId }: { accountId: string }) {
  const t = useT()
  const app = useApp()
  const now = useNow(5_000)
  const lang = useEnsemble((s) => s.settings.language)
  const account = useEnsemble((s) => s.accounts.find((a) => a.id === accountId))
  const usage = useEnsemble((s) => s.usage[accountId])
  const hasToken = useEnsemble((s) => s.secrets[routineSecret(accountId)] === true)
  const repo = useEnsemble((s) => s.repo?.name ?? null)
  const [routine, setRoutine] = useState(account?.cloud?.routineId ?? '')
  const [token, setToken] = useState('')
  const [starts, setStarts] = useState(account?.cloud?.startsPerDay ?? DEFAULT_CLOUD_STARTS)
  const [problem, setProblem] = useState<'id' | 'token' | null>(null)
  const [test, setTest] = useState<Test | null>(null)
  const [busy, setBusy] = useState(false)
  const [guide, setGuide] = useState(!account?.cloud)
  if (!account) return null

  const status = cloudStatus(t, account, usage, hasToken, test, now, lang)
  const testing = status.tone === 'wait' && test !== null
  const ready = !!account.cloud && hasToken
  const changed = !ready || routine.trim() !== account.cloud?.routineId || token.trim() !== '' || starts !== account.cloud?.startsPerDay

  const take = (text: string, field: 'id' | 'token') => {
    const found = parseRoutineInput(text)
    if (found.id && found.token) {
      setRoutine(found.id)
      setToken(found.token)
    } else if (field === 'token') setToken(found.token ?? text)
    else if (found.token) {
      setToken(found.token)
      setRoutine('')
    } else setRoutine(found.id ?? text)
  }

  const runTest = async () => {
    const since = Date.now()
    setTest({ since, url: null })
    try {
      setTest({ since, url: await app.testCloud(accountId) })
    } catch (e) {
      setTest(null)
      if (!(e instanceof FireError) || e.reason === 'other') ui.fail(e)
    }
  }

  const save = async () => {
    setProblem(null)
    const id = parseRoutineInput(routine).id
    if (!id) return setProblem('id')
    if (!token.trim() && !hasToken) return setProblem('token')
    setBusy(true)
    const retest = !ready || id !== account.cloud?.routineId || token.trim() !== ''
    try {
      await app.saveCloudAccess(accountId, id, token, starts)
      setRoutine(id)
      setToken('')
      setGuide(false)
      if (repo && retest) await runTest()
    } catch (e) {
      ui.fail(e)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!(await ui.confirm(t('cloud.removeConfirm', { name: account.name }), t('common.remove')))) return
    try {
      await app.removeCloudAccess(accountId)
      setRoutine('')
      setTest(null)
      setGuide(true)
    } catch (e) {
      ui.fail(e)
    }
  }

  const fields = (
    <>
      <Field label={t('cloud.routineId')} hint={t('cloud.routineIdHint')}>
        <input className="field field--mono" value={routine} placeholder="trig_…" autoCapitalize="off" spellCheck={false} onChange={(e) => take(e.target.value, 'id')} />
      </Field>
      <Field label={t('cloud.token')}>
        <input
          className="field field--mono"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          placeholder={hasToken ? t('cloud.tokenSaved') : 'sk-ant-oat01-…'}
          onChange={(e) => take(e.target.value, 'token')}
        />
      </Field>
      <Field label={t('cloud.startsPerDay')} hint={t('cloud.startsHint')}>
        <Slider value={starts} min={1} max={25} onChange={setStarts} />
      </Field>
      {problem && <p className="guide-step__error">{t(problem === 'id' ? 'cloud.badId' : 'cloud.noToken')}</p>}
      <span className="guide-step__actions">
        {ready && repo && (
          <button className="btn btn--ghost" disabled={busy || testing} onClick={() => void runTest()}>
            {t('cloud.test')}
          </button>
        )}
        <button className="btn btn--primary" disabled={busy || !routine.trim() || !changed} onClick={() => void save()}>
          {repo && !ready ? t('cloud.saveTest') : t('common.save')}
        </button>
      </span>
    </>
  )

  return (
    <div className="cloud-setup">
      <p className="cloud-setup__intro">{t('cloud.intro')}</p>
      <div className={`cloud-status cloud-status--${status.tone}`}>
        <span className="cloud-status__dot" />
        <span className="cloud-status__text">
          {status.text}
          {account.cloud && <small>{t('cloud.starts', { n: cloudStartsToday(usage, now), max: account.cloud.startsPerDay ?? DEFAULT_CLOUD_STARTS })}</small>}
        </span>
        {test?.url && <WebLink href={test.url}>{t('cloud.viewSession')}</WebLink>}
        {account.cloud && !hasToken && (
          <button className="link-btn" onClick={() => ui.set({ screen: 'sync' })}>
            {t('cloud.fetchToken')}
          </button>
        )}
      </div>
      {!repo && (
        <div className="cloud-needs">
          <p>{t('cloud.needsRepo')}</p>
          <button className="btn btn--ghost btn--small" onClick={() => ui.set({ screen: 'sync' })}>
            {t('cloud.openSync')}
          </button>
        </div>
      )}
      {guide ? (
        <ol className="guide">
          <Step n={1} title={t('cloud.step1')}>
            <p>{t('cloud.step1Text', { repo: repo ?? DEFAULT_REPO })}</p>
            <WebLink href={CODE_URL}>{t('cloud.step1Link')}</WebLink>
          </Step>
          <Step n={2} title={t('cloud.step2')}>
            <p>{t('cloud.step2Text', { repo: repo ?? DEFAULT_REPO })}</p>
            <CopyBox text={ROUTINE_PROMPT} />
            <WebLink href={ROUTINES_URL}>{t('cloud.step2Link')}</WebLink>
          </Step>
          <Step n={3} title={t('cloud.step3')}>
            <p>{t('cloud.step3Text')}</p>
          </Step>
          <Step n={4} title={t('cloud.step4')}>
            {fields}
          </Step>
        </ol>
      ) : (
        <div className="cloud-setup__form">
          {fields}
          <button className="link-btn" onClick={() => setGuide(true)}>
            {t('cloud.showGuide')}
          </button>
        </div>
      )}
      {account.cloud && (
        <button className="link-btn danger-text" onClick={() => void remove()}>
          {t('cloud.remove')}
        </button>
      )}
    </div>
  )
}

function CopyBox({ text }: { text: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      ui.toast(t('common.copyFailed'))
    }
  }
  return (
    <div className="copy-box">
      <p>{text}</p>
      <button className="btn btn--ghost btn--small" onClick={() => void copy()}>
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? t('cloud.copied') : t('cloud.copy')}
      </button>
    </div>
  )
}
