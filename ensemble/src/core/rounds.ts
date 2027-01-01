import { addDays } from './plan/days'
import { timeText } from './plan/text'
import { eventsOn, examsBetween, itemsOn, minutesOf, PART_START, schoolOn, type PlanState } from './plan/view'
import { builtinPrompt } from './prompts'
import { nextRun, previousRun } from './schedule'
import { dayKey, nextMidnight } from './time'
import type { DayPart, PlanItem, Routine, Schedule, Task, TaskStatus } from './types'

type RoundState = PlanState & { tasks: Record<string, Task> }

export const WEEK_DAYS = 14
const DAY_MS = 86_400_000
const PART_END: Record<DayPart, number> = { morning: PART_START.afternoon, afternoon: PART_START.evening, evening: 24 * 60 }
const STUCK: Partial<Record<TaskStatus, string>> = { 'needs-you': 'braucht mich', failed: 'ist gescheitert' }

const endOf = (i: PlanItem) => (i.time ? minutesOf(i.time) + (i.minutes ?? 0) : i.part ? PART_END[i.part] : null)

export function checkinNews(s: RoundState, schedule: Schedule, now: number): string[] {
  const due = previousRun(schedule, now) ?? now
  const since = previousRun(schedule, due - 1) ?? due - DAY_MS
  const next = nextRun(schedule, now)
  const last = next === null || dayKey(next) !== dayKey(now)
  const until = last ? nextMidnight(now) : next
  const at = (minutes: number) => new Date(now).setHours(0, minutes, 0, 0)
  const fresh = (time: number) => time > since && time <= now

  const open = itemsOn(s, dayKey(now)).filter((i) => i.kind !== 'test' && i.doneAt === null)
  const late = open.filter((i) => !i.fixed && endOf(i) !== null && fresh(at(endOf(i)!)))
  const soon = [...open.map((i) => ({ from: i.time, title: i.title })), ...eventsOn(s, dayKey(now))]
    .filter((e) => e.from && at(minutesOf(e.from)) >= now && at(minutesOf(e.from)) < until)
    .sort((a, b) => a.from!.localeCompare(b.from!))
  const stuck = Object.values(s.tasks).filter((t) => !t.deletedAt && STUCK[t.status] && fresh(t.updatedAt))
  const tomorrow = addDays(dayKey(now), 1)
  const school = last ? schoolOn(s, tomorrow) : null
  return [
    ...stuck.map((t) => `[[${t.title}]] ${STUCK[t.status]}`),
    ...late.map((i) => `noch nicht abgehakt: ${i.title} (${timeText(i)})`),
    ...soon.map((e) => `${e.from}: ${e.title}`),
    ...(last ? examsBetween(s, tomorrow, tomorrow).map((e) => `morgen ist ein Test: ${e.title}`) : []),
    ...(school && (school.off.length || school.lessons.some((l) => l.state !== 'normal')) ? ['morgen ist der Stundenplan anders'] : []),
  ]
}

export const withNews = (prompt: string, news: string[]) => (news.length ? `${prompt}\n\nDarum geht es gerade:\n${news.map((line) => `- ${line}`).join('\n')}` : prompt)

export function roundPrompt(r: Routine, s: RoundState, name: string, now: number): string {
  if (!r.builtin) return r.prompt
  return withNews(builtinPrompt(r.builtin, name), r.builtin === 'checkin' ? checkinNews(s, r.schedule, now) : [])
}
