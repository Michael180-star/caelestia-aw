import { goalOf, type LearnState } from '../../core/learn/progress'
import type { Round } from '../../core/learn/round'
import type { Note, Turn, Verdict } from '../../core/learn/turn'
import { daysBetween } from '../../core/plan/days'
import type { Exam } from '../../core/plan/view'
import { store } from '../../core/store'
import { dayKey } from '../../core/time'
import type { Settings } from '../../core/types'
import type { Translate } from '../../i18n'
import { dayWord, longDate, weekdayName } from '../plan/words'

type Lang = Settings['language']

export const percent = (share: number) => `${Math.round(share * 100)} %`
export const wide = (share: number) => `${Math.round(share * 100)}%`

export function noteText(note: Note, t: Translate): string {
  switch (note.type) {
    case 'own':
      return note.text
    case 'power':
      return t(note.by > 0 ? 'learn.slip.big' : 'learn.slip.small', { n: 10 ** Math.abs(note.by) })
    case 'typo':
      return t('learn.slip.typo', { wanted: note.wanted })
    case 'atoms': {
      const { what, left, right } = note.off
      return what === 'charge' ? t('learn.slip.charge', { left, right }) : t('learn.slip.atoms', { what, left, right })
    }
    default:
      return t(`learn.slip.${note.type}`)
  }
}

export function toldTitle({ right, soft }: Verdict, row: number, t: Translate): string {
  if (!right) return t('learn.wrong')
  if (soft) return t('learn.nearly')
  return row >= 3 ? t('learn.inARow', { n: row }) : t('learn.right')
}

export function hintOf({ hint, ex }: Turn, t: Translate): string {
  return hint || (ex.kind === 'balance' ? t('learn.countAtoms') : '')
}

const WEEK = 6

export function examDay(exam: Exam, today: string, t: Translate, lang: Lang): string {
  const days = daysBetween(today, exam.day)
  if (days <= 1) return dayWord(exam.day, today, t, lang)
  return t('when.date', { date: days <= WEEK ? weekdayName(exam.day, lang) : longDate(exam.day, today, lang) })
}

export function readyFor(s: LearnState, round: Round, now: number, t: Translate): string {
  const exam = goalOf(s, round.sets.flatMap((id) => s.sets[id] ?? []), now)
  return exam ? t('learn.readyExam', { day: examDay(exam, dayKey(now), t, store.get().settings.language) }) : t('learn.readyNow')
}

export function factsOf({ exam, due, fresh }: { exam: string | null; due: number; fresh: number }, t: Translate): string {
  const count = (text: string) => text.replace(' ', '\u00a0')
  return [exam && t('learn.exam', { day: exam }), due > 0 && count(t('learn.due', { n: due })), fresh > 0 && count(t('learn.fresh', { n: fresh }))].filter(Boolean).join(', ') || t('learn.allGood')
}

export const lineOf = (text: string) => text.replace(/\[\[.*?\]\]/g, '…').split('\n')[0]
