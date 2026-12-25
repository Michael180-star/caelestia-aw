import { daysBetween, weekOf } from '../../core/plan/days'
import type { State } from '../../core/store'
import type { Settings } from '../../core/types'
import type { Translate } from '../../i18n'
import { dayDate } from './words'

export interface Ask {
  view: 'day' | 'week'
  day: string
  today: string
  text: string
}

export interface Answer {
  state: 'working' | 'waiting' | 'asks' | 'done' | 'failed'
  text: string
  activity: string | null
}

export function planRequest({ view, day, today, text }: Ask, t: Translate, lang: Settings['language']): string {
  const said = text.trim()
  const start = view === 'week' ? weekOf(day)[0] : day
  const now = start === (view === 'week' ? weekOf(today)[0] : today)
  const date = dayDate(start, today, lang)
  if (said) return now ? t('plan.askText', { text: said }) : t(view === 'week' ? 'plan.askTextWeek' : 'plan.askTextDay', { date, text: said })
  if (view === 'week') return now ? t('plan.askWeek') : t('plan.askWeekFrom', { date })
  return now ? t('plan.askDay') : t(daysBetween(today, day) === 1 ? 'plan.askTomorrow' : 'plan.askDayOn', { date })
}

export function planAnswer(s: Pick<State, 'jobs' | 'messages' | 'live'>, jobId: string | null): Answer | null {
  const job = jobId ? s.jobs[jobId] : undefined
  if (!job) return null
  const own = Object.values(s.messages).filter((m) => m.jobId === job.id && !m.deletedAt)
  if (job.state === 'done') return { state: 'done', text: own.filter((m) => m.role === 'assistant').sort((a, b) => b.createdAt - a.createdAt)[0]?.text ?? '', activity: null }
  if (job.state === 'failed') return { state: 'failed', text: job.error ?? '', activity: null }
  if (job.state === 'waiting') return { state: 'waiting', text: '', activity: null }
  if (own.some((m) => m.approval?.state === 'pending')) return { state: 'asks', text: '', activity: null }
  return { state: 'working', text: '', activity: s.live[job.id]?.activity ?? null }
}
