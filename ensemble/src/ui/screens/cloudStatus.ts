import type { CloudTest } from '../../core/cloud/hub'
import type { Account, AccountUsage } from '../../core/types'
import type { Translate } from '../../i18n'
import { relative, stamp } from '../format'

export type Tone = 'ok' | 'wait' | 'bad' | 'off'

export interface CloudStatus {
  text: string
  tone: Tone
}

type Lang = 'de' | 'en'

export const GPT_HINT_MS = 5 * 60_000
const TEST_PATIENCE_MS = 6 * 60_000
const CLOCK_SLACK_MS = 60_000

const later = (t: Translate, at: number, now: number, lang: Lang) => stamp(at, now, lang, { yesterday: t('time.yesterday') })

export function claudeStatus(t: Translate, account: Account, usage: AccountUsage | undefined, hasToken: boolean, test: { since: number } | null, now: number, lang: Lang): CloudStatus {
  const tested = account.cloud?.testedAt
  if (!account.cloud) return { text: t('cloud.statusOff'), tone: 'off' }
  if (!hasToken) return { text: t('cloud.statusNoToken'), tone: 'off' }
  if (usage?.cloudError === 'token') return { text: t('cloud.statusToken'), tone: 'bad' }
  if (usage?.cloudError === 'routine') return { text: t('cloud.statusRoutine'), tone: 'bad' }
  if (test && !(tested && tested > test.since - CLOCK_SLACK_MS)) return now - test.since > TEST_PATIENCE_MS ? { text: t('cloud.statusNoAnswer'), tone: 'bad' } : { text: t('cloud.statusTesting'), tone: 'wait' }
  if (usage?.cloudBlockedUntil && usage.cloudBlockedUntil > now) return { text: t('cloud.statusLimit', { when: later(t, usage.cloudBlockedUntil, now, lang) }), tone: 'wait' }
  if (tested) return { text: t('cloud.statusTested', { when: relative(tested, now, lang) }), tone: 'ok' }
  return { text: t('cloud.statusUntested'), tone: 'wait' }
}

export function gptStatus(t: Translate, account: Account, usage: AccountUsage | undefined, test: CloudTest | null, now: number, lang: Lang): CloudStatus {
  const tested = account.cloud?.testedAt
  if (usage?.cloudError === 'rights') return { text: t('cloud.gptRights'), tone: 'bad' }
  if (test) return { text: t(test.started ? 'cloud.gptStarted' : now - test.since > GPT_HINT_MS ? 'cloud.gptSlow' : 'cloud.gptTesting'), tone: 'wait' }
  if (usage?.cloudBlockedUntil && usage.cloudBlockedUntil > now) return { text: t(tested ? 'cloud.gptPaused' : 'cloud.gptNoAnswer', { when: later(t, usage.cloudBlockedUntil, now, lang) }), tone: 'bad' }
  return tested ? { text: t('cloud.statusTested', { when: relative(tested, now, lang) }), tone: 'ok' } : { text: t('cloud.statusOff'), tone: 'off' }
}

export function cloudHint(t: Translate, account: Account, usage: AccountUsage | undefined, hasToken: boolean, test: CloudTest | null, now: number, lang: Lang): string {
  if (account.kind !== 'chatgpt') return account.cloud ? claudeStatus(t, account, usage, hasToken, null, now, lang).text : t('cloud.offHint')
  const status = gptStatus(t, account, usage, test, now, lang)
  return status.tone === 'off' ? t('cloud.gptOffHint') : status.text
}
