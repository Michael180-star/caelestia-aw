import { useState, type ReactNode } from 'react'
import { DEFAULT_CLOUD_STARTS, routineSecret } from '../../core/accounts'
import { FireError, parseRoutineInput, ROUTINES_URL } from '../../core/cloud/fire'
import { ROUTINE_PROMPT } from '../../core/cloud/protocol'
import { DEFAULT_REPO } from '../../core/github/setup'
import { cloudStartsToday } from '../../core/limits'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Field, Slider } from '../components/Form'
import { CopyBox, Step, WebLink } from '../components/Steps'
import { useApp } from '../context'
import { useNow } from '../hooks'
import { ui } from '../state'
import { claudeStatus, type CloudStatus } from './cloudStatus'

const CODE_URL = 'https://claude.ai/code'

type Test = { since: number; url: string | null }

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

  const status = claudeStatus(t, account, usage, hasToken, test, now, lang)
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
      <StatusLine status={status} more={account.cloud && t('cloud.starts', { n: cloudStartsToday(usage, now), max: account.cloud.startsPerDay ?? DEFAULT_CLOUD_STARTS })}>
        {test?.url && <WebLink href={test.url}>{t('cloud.viewSession')}</WebLink>}
        {account.cloud && !hasToken && (
          <button className="link-btn" onClick={() => ui.set({ screen: 'sync' })}>
            {t('cloud.fetchToken')}
          </button>
        )}
      </StatusLine>
      {!repo && <NeedsRepo />}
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

export function StatusLine({ status, more, children }: { status: CloudStatus; more?: string; children?: ReactNode }) {
  return (
    <div className={`cloud-status cloud-status--${status.tone}`} role="status">
      <span className="cloud-status__dot" />
      <span className="cloud-status__text">
        {status.text}
        {more && <small>{more}</small>}
        {children}
      </span>
    </div>
  )
}

export function NeedsRepo() {
  const t = useT()
  return (
    <div className="cloud-needs">
      <p>{t('cloud.needsRepo')}</p>
      <button className="btn btn--ghost btn--small" onClick={() => ui.set({ screen: 'sync' })}>
        {t('cloud.openSync')}
      </button>
    </div>
  )
}
