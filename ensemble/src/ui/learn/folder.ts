import { createTask } from '../../core/actions'
import type { Ensemble } from '../../core/app'
import { isOffice, MAX_BYTES } from '../../core/attachments'
import { MAIN_THREAD } from '../../core/defaults'
import { growGoal } from '../../core/learn/build'
import { withCopies, type Shelf } from '../../core/learn/material'
import type { Place, TeamsFile, TeamsProblem } from '../../core/learn/teams'
import { store } from '../../core/store'
import type { Settings } from '../../core/types'
import type { Translate } from '../../i18n'
import type { TeamsBar } from '../../platform/types'
import { relative } from '../format'

export interface Group {
  folder: string
  files: TeamsFile[]
}

const MINUTE_MS = 60_000

export const pickable = (file: TeamsFile): boolean => file.size <= MAX_BYTES || isOffice(file.name)

export function groupsOf(files: TeamsFile[]): Group[] {
  const groups = new Map<string, TeamsFile[]>()
  for (const file of files) groups.set(file.folder, [...(groups.get(file.folder) ?? []), file])
  return [...groups].map(([folder, list]) => ({ folder, files: list })).sort((a, b) => Number(!!a.folder) - Number(!!b.folder))
}

export function guessSubject(names: string[], { name, web, path }: Place): string {
  const words = new Set(`${name} ${web} ${path}`.toLowerCase().split(/[^\p{L}\p{N}]+/u))
  return names.find((x) => words.has(x.toLowerCase())) ?? ''
}

export function countFiles(n: number, t: Translate): string {
  return n ? t(n === 1 ? 'teams.file' : 'teams.files', { n }) : t('teams.empty')
}

export function folderFacts({ shelf, status }: { shelf?: Shelf; status?: TeamsProblem | 'loading' }, now: number, t: Translate, lang: Settings['language']): string {
  if (status && status !== 'loading') return t(`teams.${status}`)
  if (!shelf || status) return t('teams.looking')
  const files = countFiles(shelf.files.length, t)
  return now - shelf.at < MINUTE_MS ? t('teams.checkedNow', { files }) : t('teams.checked', { files, when: relative(shelf.at, now, lang) })
}

export function barTexts(t: Translate): TeamsBar {
  const root = document.documentElement
  return {
    title: t('teams.title'),
    back: t('common.back'),
    signIn: t('teams.signIn'),
    find: t('teams.find'),
    open: t('teams.open'),
    folder: t('teams.folder'),
    take: t('teams.take'),
    checking: t('teams.checking'),
    retry: t('teams.retry'),
    problems: { login: t('teams.login'), blocked: t('teams.blocked'), gone: t('teams.gone'), offline: t('teams.offline') },
    dark: root.dataset.theme !== 'light',
    accent: getComputedStyle(root).getPropertyValue('--accent').trim(),
  }
}

export async function grow(app: Ensemble, id: string, wanted: TeamsFile[], title: string, step?: (done: number) => void): Promise<string[]> {
  const { files, missed } = await app.material.take(id, wanted, step)
  const subject = store.get().subjects[id]
  if (!files.length || !subject) return missed
  const all = await withCopies(app.files, files)
  const task = createTask({ title, goal: growGoal({ subject: subject.name, files: all.map((f) => f.name), from: 'Teams' }), threadId: MAIN_THREAD, files: all, learn: subject.name })
  app.runner.startTask(task.id)
  app.material.seen(id, wanted.filter((f) => !missed.includes(f.name)))
  return missed
}
