import { useMemo } from 'react'
import { useEnsemble } from '../../core/store'
import type { PlanItem } from '../../core/types'
import { useT } from '../../i18n'
import { ui } from '../state'
import { drop, moveTo, stop } from './moves'
import { dayWord } from './words'

export function useMoves(today: string) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  return useMemo(() => {
    const offer = (text: string, undo: (() => void) | null) => void (undo && ui.toast(text, { label: t('common.undo'), run: undo }))
    return {
      move: (item: PlanItem, day: string | null) => offer(day ? t('plan.moved', { day: dayWord(day, today, t, lang) }) : t('plan.movedInbox'), moveTo(item.id, day)),
      discard: (item: PlanItem) => offer(t('plan.removed', { title: item.title }), drop(item.id)),
      end: (item: PlanItem) => offer(t('plan.ended', { title: item.title }), item.series ? stop(item.series) : null),
      allToday(items: PlanItem[]) {
        const undos = items.map((i) => moveTo(i.id, today))
        offer(t('plan.movedMany', { n: items.length }), () => undos.forEach((undo) => undo?.()))
      },
    }
  }, [t, lang, today])
}
