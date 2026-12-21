import type { Activity } from '../../core/types'
import { de } from '../../i18n/de'
import type { Key, Translate } from '../../i18n'

export function activityLabel(t: Translate, label: string): string {
  if (label.startsWith('chatgpt.')) return t('act.chatgpt', { what: activityLabel(t, label.slice('chatgpt.'.length)) })
  const key = `act.${label}`
  return key in de ? t(key as Key) : t('act.tool')
}

export function activityText(t: Translate, a: Pick<Activity, 'label' | 'detail'>): string {
  const label = activityLabel(t, a.label)
  return a.detail ? `${label} · ${a.detail}` : label
}
