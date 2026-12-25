import type { Access } from '../../core/school/feeds'
import { FeedError } from '../../core/school/problem'
import { fromBase32 } from '../../core/school/totp'
import { readSchoolCode, type School } from '../../core/school/untis'
import type { Feed, FeedId, FeedProblem, Settings } from '../../core/types'
import type { Translate } from '../../i18n'
import { connectError } from '../errors'
import { dayTime } from '../schedule'

export type Way = 'password' | 'key' | 'link'
export interface SchoolForm {
  way: Way
  school: School | null
  user: string
  password: string
  key: string
  url: string
}

const WAITING: FeedProblem[] = ['many', 'busy', 'offline', 'broken']

export const needsYou = (problem: FeedProblem): boolean => !WAITING.includes(problem)

export function problemText(problem: FeedProblem, name: string, t: Translate, byKey = false): string {
  return t(problem === 'login' && byKey ? 'feed.problem.loginKey' : `feed.problem.${problem}`, { name })
}

export function connectProblem(err: unknown, name: string, t: Translate, byKey = false): string {
  return err instanceof FeedError ? problemText(err.reason, name, t, byKey) : connectError(t, err)
}

export function feedHint(id: FeedId, feed: Feed | undefined, status: FeedProblem | 'loading' | undefined, now: number, t: Translate, lang: Settings['language']): string {
  const own = feed && !feed.off ? feed : undefined
  if (status === 'loading') return t('feed.loading')
  if (status) return problemText(status, own?.name ?? (id === 'untis' ? 'WebUntis' : t('plan.calendar')), t)
  if (!own) return t(id === 'untis' ? 'plan.untisHint' : 'plan.calendarHint')
  return t('feed.asOf', { name: own.name, when: dayTime(own.fetchedAt, now, t, lang) })
}

export function feedFacts(feed: Feed, t: Translate): string {
  const count = (kind: Feed['events'][number]['kind']) => feed.events.filter((e) => e.kind === kind && e.state !== 'cancelled').length
  const [lessons, exams, events] = [count('lesson'), count('exam'), count('event')]
  if (feed.id === 'calendar') return events === 1 ? t('feed.event') : t('feed.events', { n: events })
  return [lessons === 1 ? t('feed.lesson') : t('feed.lessons', { n: lessons }), !exams ? t('feed.noExams') : exams === 1 ? t('feed.exam') : t('feed.exams', { n: exams })].join(', ')
}

export function formOf(access: Access | null, way: Way): SchoolForm {
  const form: SchoolForm = { way, school: null, user: '', password: '', key: '', url: '' }
  if (!access) return form
  if ('url' in access) return { ...form, way: 'link', url: access.url }
  const { server, school, name, user } = access
  return { ...form, way: access.key ? 'key' : 'password', school: { server, school, name, address: '' }, user }
}

export function accessOf({ way, school, password, ...form }: SchoolForm): Access | null {
  const user = form.user.trim()
  if (way === 'link') return form.url.trim() ? { url: form.url.trim() } : null
  if (way === 'key') {
    const code = readSchoolCode(form.key)
    if (code) return school && school.server === code.server && school.school === code.school ? { ...code, name: school.name } : code
  }
  if (!school || !user) return null
  const login = { server: school.server, school: school.school, name: school.name, user }
  if (way === 'password') return password ? { ...login, password } : null
  const key = form.key.replace(/[\s-]/g, '').toUpperCase()
  return fromBase32(key) ? { ...login, key } : null
}
