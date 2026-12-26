import { useCallback, useEffect, useRef, useState } from 'react'
import { setupMessage } from '../../core/cloud/chatgpt'
import { FireError } from '../../core/cloud/fire'
import { useEnsemble } from '../../core/store'
import type { Account } from '../../core/types'
import { useT } from '../../i18n'
import { CopyBox, Step, WebLink } from '../components/Steps'
import { useApp } from '../context'
import { useNow } from '../hooks'
import { ui } from '../state'
import { NeedsRepo, StatusLine } from './CloudSetup'
import { GPT_HINT_MS, gptStatus } from './cloudStatus'

const CHATGPT_URL = 'https://chatgpt.com'
const TOKENS_URL = 'https://github.com/settings/personal-access-tokens'
const TOO_SMALL = new Set(['free', 'go'])

export function ChatgptCloud({ accountId }: { accountId: string }) {
  const account = useEnsemble((s) => s.accounts.find((a) => a.id === accountId))
  const repo = useEnsemble((s) => s.repo?.name ?? null)
  return account ? <Setup account={account} repo={repo} /> : null
}

function Setup({ account, repo }: { account: Account; repo: string | null }) {
  const t = useT()
  const app = useApp()
  const now = useNow(5_000)
  const lang = useEnsemble((s) => s.settings.language)
  const usage = useEnsemble((s) => s.usage[account.id])
  const plan = useSmallPlan(account.id)
  const ready = !!account.cloud?.testedAt
  const [guide, setGuide] = useState(!ready)
  const [right, setRight] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const test = app.cloudTest(account.id)
  const waiting = !!test && now - test.since < GPT_HINT_MS
  const lacking = usage?.cloudError === 'rights'
  const open = guide || lacking
  const status = gptStatus(t, account, usage, test, now, lang)

  const result = useRef<HTMLDivElement>(null)
  const since = test?.since

  useEffect(() => setGuide(!ready), [ready])
  useEffect(() => {
    if (since) result.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [since])

  const runTest = async () => {
    setBusy(true)
    try {
      await app.testCloud(account.id)
    } catch (e) {
      if (e instanceof FireError && e.status === 403) setRight(false)
      else ui.fail(e)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!(await ui.confirm(t('cloud.gptRemoveConfirm', { name: account.name }), t('common.remove')))) return
    await app.removeCloudAccess(account.id).catch(ui.fail)
  }

  const line = <StatusLine status={status}>{test?.url && <WebLink href={test.url}>{t('cloud.gptView')}</WebLink>}</StatusLine>
  const testButton = (
    <span className="guide-step__actions">
      <button className="btn btn--primary" disabled={busy || waiting || right === false} onClick={() => void runTest()}>
        {t(test || ready ? 'cloud.testAgain' : 'cloud.test')}
      </button>
    </span>
  )

  return (
    <div className="cloud-setup">
      <p className="cloud-setup__intro">{t('cloud.gptIntro')}</p>
      {plan && (
        <div className="cloud-needs">
          <p>{t('cloud.gptPlan', { plan })}</p>
        </div>
      )}
      {(!repo || !open || lacking) && line}
      {!repo ? (
        <NeedsRepo />
      ) : open ? (
        <ol className="guide">
          <TokenStep repo={repo} right={right} onChecked={setRight} />
          <Step n={2} title={t('cloud.gptStep2')}>
            <p>{t('cloud.gptStep2Text', { repo })}</p>
            <WebLink href={CHATGPT_URL}>{t('cloud.gptOpen')}</WebLink>
          </Step>
          <Step n={3} title={t('cloud.gptStep3')}>
            <p>{t('cloud.gptStep3Text')}</p>
            <CopyBox text={setupMessage(repo)} long />
            <WebLink href={CHATGPT_URL}>{t('cloud.gptOpen')}</WebLink>
          </Step>
          <Step n={4} title={t('cloud.gptStep4')}>
            <p>{t('cloud.gptStep4Text')}</p>
            <div className="guide-step__result" ref={result}>
              {status.tone !== 'off' && !lacking && line}
              {testButton}
            </div>
          </Step>
        </ol>
      ) : (
        <div className="cloud-setup__form">
          {testButton}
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

function TokenStep({ repo, right, onChecked }: { repo: string; right: boolean | null; onChecked: (right: boolean | null) => void }) {
  const t = useT()
  const app = useApp()
  const [state, setState] = useState<'first' | 'again' | 'checked' | 'asked'>('first')

  const check = useCallback(
    async (asked: boolean) => {
      if (asked) setState('again')
      onChecked(await app.mayOpenPulls().catch(() => null))
      setState(asked ? 'asked' : 'checked')
    },
    [app, onChecked],
  )

  useEffect(() => void check(false), [repo, check])

  const again = (
    <span className="guide-step__actions">
      <button className="btn btn--ghost" disabled={state === 'again'} onClick={() => void check(true)}>
        {t('cloud.gptStep1Check')}
      </button>
    </span>
  )

  return (
    <Step n={1} title={t('cloud.gptStep1')} done={right === true}>
      {right === true ? (
        <p>{t('cloud.gptStep1Done')}</p>
      ) : right === false ? (
        <>
          <p>{t('cloud.gptStep1Text')}</p>
          <WebLink href={TOKENS_URL}>{t('cloud.gptStep1Link')}</WebLink>
          {state === 'asked' && (
            <>
              <p className="guide-step__error">{t('cloud.gptStep1Missing')}</p>
              <button className="link-btn" onClick={() => ui.set({ screen: 'sync' })}>
                {t('cloud.gptStep1New')}
              </button>
            </>
          )}
          {again}
        </>
      ) : state === 'first' ? (
        <p>{t('cloud.gptStep1Checking')}</p>
      ) : (
        <>
          <p>{t('cloud.gptStep1Unknown')}</p>
          {again}
        </>
      )}
    </Step>
  )
}

function useSmallPlan(accountId: string): string | null {
  const { codex } = useApp().platform
  const here = useEnsemble((s) => s.chatgpt.includes(accountId))
  const [plan, setPlan] = useState('')
  useEffect(() => {
    if (codex && here) void codex.account(accountId).then(
      (who) => setPlan(who?.plan ?? ''),
      () => undefined,
    )
  }, [codex, here, accountId])
  return TOO_SMALL.has(plan) ? plan.charAt(0).toUpperCase() + plan.slice(1) : null
}
