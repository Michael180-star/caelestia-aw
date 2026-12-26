import { availability, chatgpts, cloudReady } from '../accounts'
import type { Account, AccountUsage, Settings } from '../types'

export { pullComment } from '../github/api'
export { helperBranch, helperOrder, readAnswer } from './chatgpt'

type Docs = Record<'state/accounts.json' | 'state/settings.json', string | null>

export function helper(docs: Docs, now: number): string | null {
  const { accounts, usage } = JSON.parse(docs['state/accounts.json'] ?? '{"accounts":[],"usage":{}}') as { accounts: Account[]; usage: Record<string, AccountUsage> }
  const { executor } = JSON.parse(docs['state/settings.json'] ?? '{}') as Partial<Settings>
  return executor ? (chatgpts(accounts).find((a) => availability(a, usage[a.id], 'cloud', now, cloudReady(a, {})).ok)?.id ?? null) : null
}
