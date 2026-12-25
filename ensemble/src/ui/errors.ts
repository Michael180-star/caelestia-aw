import { syncProblem } from '../core/app'
import { GitHubError } from '../core/github/api'
import { RepoRefused } from '../core/github/setup'
import type { Translate } from '../i18n'

const UNREACHABLE = /net::ERR_|fetch failed|Failed to fetch|ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|ENETUNREACH/
const NO_KEYRING = /safeStorage|encryption is not available/i

export function plainError(t: Translate, e: unknown): string {
  const message = e instanceof Error ? e.message : String(e)
  if (NO_KEYRING.test(message)) return t('error.keyring')
  return UNREACHABLE.test(message) ? t('error.offline') : message
}

export function connectError(t: Translate, e: unknown): string {
  if (e instanceof RepoRefused) return t(`refused.${e.reason}`)
  if (e instanceof GitHubError || e instanceof TypeError) return t(`problem.${syncProblem(e)}`)
  return plainError(t, e)
}
