import { syncProblem } from '../core/app'
import { GitHubError } from '../core/github/api'
import { RepoRefused } from '../core/github/setup'
import type { Translate } from '../i18n'

export function connectError(t: Translate, e: unknown): string {
  if (e instanceof RepoRefused) return t(`refused.${e.reason}`)
  if (e instanceof GitHubError || e instanceof TypeError) return t(`problem.${syncProblem(e)}`)
  const message = e instanceof Error ? e.message : String(e)
  return /safeStorage|encryption is not available/i.test(message) ? t('error.keyring') : message
}
