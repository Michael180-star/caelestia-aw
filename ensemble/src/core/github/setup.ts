import cloudPage from 'virtual:cloud-page'
import cloudPlan from 'virtual:cloud-plan'
import cloudTeam from 'virtual:cloud-team'
import cloudGuide from '../cloud/assets/ABLAUF.md?raw'
import cloudPointer from '../cloud/assets/CLOUD.md?raw'
import cloudScript from '../cloud/assets/cloud.mjs?raw'
import cloudHooks from '../cloud/assets/hooks.mjs?raw'
import cloudRun from '../cloud/assets/run.mjs?raw'
import learnGuide from '../learn/assets/LERNEN.md?raw'
import { AGENTS, gearOf, isOwn, richest, SETTINGS_FILE, settingsFor } from '../cloud/gear'
import { PROTOCOL_VERSION, type Gear } from '../cloud/protocol'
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
const STAMP = `${PROTOCOL_VERSION} ${__APP_VERSION__}`

const parts = (stamp: string) => stamp.trim().split(/[\s.]+/).map((n) => Number(n) || 0)

export function compareStamps(a: string, b: string): number {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

export function cloudFiles(): Record<string, string> {
  return {
    [`${DIR}/CLOUD.md`]: cloudPointer,
    [`${DIR}/ABLAUF.md`]: cloudGuide,
    [`${DIR}/LERNEN.md`]: learnGuide,
    [`${DIR}/cloud.mjs`]: cloudScript,
    [`${DIR}/hooks.mjs`]: cloudHooks,
    [`${DIR}/run.mjs`]: cloudRun,
    [`${DIR}/page.mjs`]: cloudPage,
    [`${DIR}/plan.mjs`]: cloudPlan,
    [`${DIR}/team.mjs`]: cloudTeam,
    [`${DIR}/tools.json`]: `${JSON.stringify(TOOL_SPECS, null, 2)}\n`,
    ...AGENTS,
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

const isCurrent = (text: string) => text === settingsFor(gearOf(text))

export async function installCloudFiles(gh: GitHub, repo: RepoSync): Promise<boolean> {
  const files = cloudFiles()
  if ((await gh.ref(repo.branch)) === null) await gh.createFile(VERSION, files[VERSION], 'ensemble: setup')
  const present = new Map([...(await repo.list(DIR)), ...(await repo.list('.claude'))])
  const remote = present.has(VERSION) ? ((await repo.read(VERSION)) ?? '') : ''
  if (compareStamps(remote, STAMP) > 0) return false
  const changes: { path: string; content: string }[] = []
  for (const [path, content] of Object.entries(files)) if (present.get(path) !== (await gitBlobSha(content))) changes.push({ path, content })
  const settings = present.has(SETTINGS_FILE) ? ((await repo.read(SETTINGS_FILE)) ?? '') : null
  if (settings === null || (isOwn(settings) && !isCurrent(settings))) changes.push({ path: SETTINGS_FILE, content: settingsFor('lean') })
  if (!changes.length) return false
  await repo.commit(changes, 'ensemble: setup')
  return true
}

export async function equip(repo: RepoSync, need: Gear, starting: Gear[] = []): Promise<Gear> {
  const settings = await repo.read(SETTINGS_FILE)
  const ours = (await repo.list(DIR)).get(VERSION) === (await gitBlobSha(`${STAMP}\n`))
  if (!ours || settings === null || !isCurrent(settings)) return gearOf(settings ?? '')
  const gear = richest([need, ...starting])
  if (settings !== settingsFor(gear)) await repo.commit([{ path: SETTINGS_FILE, content: settingsFor(gear) }], 'ensemble: setup')
  return gear
}
