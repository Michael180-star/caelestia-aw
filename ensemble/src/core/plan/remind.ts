import { dayKey, inQuietHours } from '../time'
import type { Settings } from '../types'
import { streakOf } from './streak'
import { minutesOf, rowsOn, type PlanState } from './view'

export interface ReminderText {
  open: string
  start: string
}

const SHOWN = 3

export function reminderDue({ notify, planRemindAt, quietFrom, quietTo }: Pick<Settings, 'notify' | 'planRemindAt' | 'quietFrom' | 'quietTo'>, now: number): boolean {
  const d = new Date(now)
  return notify.plan && d.getHours() * 60 + d.getMinutes() >= minutesOf(planRemindAt) && !inQuietHours(quietFrom, quietTo, now)
}

export function reminder(s: PlanState, now: number, text: ReminderText): { title: string; body: string } | null {
  const open = rowsOn(s, dayKey(now)).flatMap((row) => (row.type === 'item' && row.item.doneAt === null ? [row.item.title] : []))
  if (!open.length) return null
  const { current } = streakOf(s, now)
  const title = (current ? text.open : text.start).replace('{left}', String(open.length)).replace('{n}', String(current + 1))
  return { title, body: `${open.slice(0, SHOWN).join(', ')}${open.length > SHOWN ? ' …' : ''}` }
}
