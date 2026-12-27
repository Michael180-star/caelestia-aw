import cloudPlan from 'virtual:cloud-plan'
import cloudTeam from 'virtual:cloud-team'
import cloudGuide from '../cloud/assets/CLOUD.md?raw'
import cloudScript from '../cloud/assets/cloud.mjs?raw'
import learnGuide from '../learn/assets/LERNEN.md?raw'
import { PROTOCOL_VERSION } from '../cloud/protocol'
import { TOOL_SPECS } from '../toolSpecs'
import { GitHubError, gitBlobSha, REPO_NAME, type GitHub, type RepoInfo } from './api'
import type { RepoSync } from './sync'

export type RefusedReason = 'name' | 'missing' | 'token' | 'public' | 'readonly'

export class RepoRefused extends Error {
  constructor(readonly reason: RefusedReason) {
    super(`repository refused: ${reason}`)
  }
}

export const DEFAULT_REPO = 'ensemble-daten'
export const newRepoUrl = () => `https://github.com/new?name=${DEFAULT_REPO}&visibility=private`

export function tokenUrl(repo: string, now = Date.now()): string {
  const params = new URLSearchParams({ name: `Ensemble ${new Date(now).toISOString().slice(0, 10)}`, description: `Ensemble: ${repo || DEFAULT_REPO}`, expires_in: '366', contents: 'write', pull_requests: 'write' })
  if (REPO_NAME.test(repo)) params.set('target_name', repo.split('/')[0])
  return `https://github.com/settings/personal-access-tokens/new?${params}`
}

const DIR = '.ensemble'
const VERSION = `${DIR}/VERSION`
const HOOKS = '.claude/settings.json'
const BEAT = 'node "$CLAUDE_PROJECT_DIR/.ensemble/cloud.mjs" beat'
const SETTINGS = `${JSON.stringify({ hooks: { PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: BEAT, timeout: 30 }] }] } }, null, 2)}\n`
const STAMP = `${PROTOCOL_VERSION} ${__APP_VERSION__}`

const parts = (stamp: string) => stamp.trim().split(/[\s.]+/).map((n) => Number(n) || 0)

export function compareStamps(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

export function cloudFiles(): Record<string, string> {
  return {
    [`${DIR}/CLOUD.md`]: cloudGuide,
    [`${DIR}/LERNEN.md`]: learnGuide,
    [`${DIR}/cloud.mjs`]: cloudScript,
    [`${DIR}/plan.mjs`]: cloudPlan,
    [`${DIR}/team.mjs`]: cloudTeam,
    [`${DIR}/tools.json`]: `${JSON.stringify(TOOL_SPECS, null, 2)}\n`,
    [VERSION]: `${STAMP}\n`,
  }
}

export async function checkRepo(gh: GitHub): Promise<RepoInfo> {
  if (!REPO_NAME.test(gh.repo)) throw new RepoRefused('name')
  let info: RepoInfo
  try {
    info = await gh.repoInfo()
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) throw new RepoRefused('missing')
    if (e instanceof GitHubError && (e.status === 401 || e.status === 403)) throw new RepoRefused('token')
    throw e
  }
  if (!info.private) throw new RepoRefused('public')
  if (!info.canPush) throw new RepoRefused('readonly')
  return info
}

export async function installCloudFiles(gh: GitHub, repo: RepoSync): Promise<boolean> {
  const files = cloudFiles()
  if ((await gh.ref(repo.branch)) === null) await gh.createFile(VERSION, files[VERSION], 'ensemble: setup')
  const present = await repo.list(DIR)
  const remote = present.has(VERSION) ? ((await repo.read(VERSION)) ?? '') : ''
  if (compareStamps(remote, STAMP) > 0) return false
  const changes: { path: string; content: string }[] = []
  for (const [path, content] of Object.entries(files)) if (present.get(path) !== (await gitBlobSha(content))) changes.push({ path, content })
  const settings = (await repo.list('.claude')).get(HOOKS)
  const mine = !settings || /\.ensemble\/cloud\.mjs"? beat/.test((await repo.read(HOOKS)) ?? '')
  if (mine && settings !== (await gitBlobSha(SETTINGS))) changes.push({ path: HOOKS, content: SETTINGS })
  if (!changes.length) return false
  await repo.commit(changes, 'ensemble: setup')
  return true
}
