import type { Activity } from '../../core/types'
import { de } from '../../i18n/de'
import type { Key, Translate } from '../../i18n'

export function activityLabel(t: Translate, label: string): string {
  if (label.startsWith('chatgpt.')) return t('act.chatgpt', { what: activityLabel(t, label.slice('chatgpt.'.length)) })
  const key = `act.${label}`
  if (key in de) return t(key as Key)
  return label.startsWith('app.') ? t('act.tool') : label
}

export function activityText(t: Translate, a: Pick<Activity, 'label' | 'detail'>): string {
  const label = activityLabel(t, a.label)
  return a.detail ? `${label} · ${a.detail}` : label
}

export const stepCount = (t: Translate, n: number) => t(n === 1 ? 'activity.step' : 'activity.steps', { n })
