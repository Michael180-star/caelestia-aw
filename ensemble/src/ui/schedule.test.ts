import { describe, expect, it } from 'vitest'
import { parseRoutine } from '../core/parseRoutine'
import { ALL_DAYS, WEEKDAYS } from '../core/schedule'
import type { Schedule, Settings } from '../core/types'
import { translate, type Key } from '../i18n'
import { dayTime, kindOf, scheduleSentence, withKind } from './schedule'

const now = new Date(2026, 11, 20, 10, 0).getTime()
const at = (month: number, day: number, hour: number, minute = 0, year = 2026) => new Date(year, month - 1, day, hour, minute).getTime()
const daily = (time: string, days: number[]): Schedule => ({ type: 'daily', time, days })
const every = (everyHours: number, from: string, to: string, days = ALL_DAYS): Schedule => ({ type: 'interval', everyHours, from, to, days })
const once = (moment: number): Schedule => ({ type: 'once', at: moment })
const tr = (lang: Settings['language']) => (key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars)

describe('schedule sentences', () => {
  it.each<[Schedule, string]>([
    [daily('07:00', ALL_DAYS), 'Täglich um 7:00'],
    [daily('08:00', WEEKDAYS), 'Werktags um 8:00'],
    [daily('10:00', [0, 6]), 'Am Wochenende um 10:00'],
    [daily('15:00', [5]), 'Jeden Freitag um 15:00'],
    [daily('09:00', [5, 1, 3]), 'Mo, Mi und Fr um 9:00'],
    [daily('09:30', [0, 1]), 'Mo und So um 9:30'],
    [every(2, '09:00', '18:00'), 'Alle 2 Stunden von 9:00 bis 18:00'],
    [every(1, '09:00', '17:00'), 'Stündlich von 9:00 bis 17:00'],
    [every(3, '10:00', '19:00', WEEKDAYS), 'Werktags alle 3 Stunden von 10:00 bis 19:00'],
    [once(at(12, 20, 18)), 'Heute um 18:00'],
    [once(at(12, 21, 9)), 'Morgen um 9:00'],
    [once(at(12, 24, 18)), 'Am Do, 24.12. um 18:00'],
    [once(at(1, 2, 8, 0, 2027)), 'Am Sa, 2.1.2027 um 8:00'],
  ])('German: %j', (schedule, sentence) => {
    expect(scheduleSentence(schedule, now, tr('de'), 'de')).toBe(sentence)
  })

  it.each<[Schedule, string]>([
    [daily('07:00', ALL_DAYS), 'Every day at 7:00 am'],
    [daily('08:00', WEEKDAYS), 'Weekdays at 8:00 am'],
    [daily('15:00', [5]), 'Every Friday at 3:00 pm'],
    [daily('09:00', [1, 3, 5]), 'Mon, Wed, and Fri at 9:00 am'],
    [every(3, '10:00', '19:00', WEEKDAYS), 'Every 3 hours from 10:00 am to 7:00 pm, weekdays'],
    [every(1, '09:00', '17:00'), 'Hourly from 9:00 am to 5:00 pm'],
    [once(at(12, 21, 9)), 'Tomorrow at 9:00 am'],
    [once(at(12, 24, 18)), 'On Thu, 12/24 at 6:00 pm'],
  ])('English: %j', (schedule, sentence) => {
    expect(scheduleSentence(schedule, now, tr('en'), 'en')).toBe(sentence)
  })

  it('names the day of a run close to now and the date of one further away', () => {
    expect(dayTime(at(12, 20, 15), now, tr('de'), 'de')).toBe('heute 15:00')
    expect(dayTime(at(12, 21, 9), now, tr('de'), 'de')).toBe('morgen 9:00')
    expect(dayTime(at(12, 19, 7, 30), now, tr('de'), 'de')).toBe('gestern 7:30')
    expect(dayTime(at(12, 25, 15), now, tr('de'), 'de')).toBe('Fr 15:00')
    expect(dayTime(at(12, 31, 9), now, tr('de'), 'de')).toBe('31.12. 9:00')
    expect(dayTime(at(1, 2, 8, 0, 2027), now, tr('de'), 'de')).toBe('2.1.2027 8:00')
    expect(dayTime(at(12, 25, 15), now, tr('en'), 'en')).toBe('Fri 3:00 pm')
  })
})

describe('schedule kinds', () => {
  it('reads the kind a schedule shows as', () => {
    expect([daily('09:00', ALL_DAYS), daily('09:00', WEEKDAYS), daily('09:00', [5]), daily('09:00', [0, 6]), every(2, '09:00', '18:00'), once(now)].map(kindOf)).toEqual([
      'daily',
      'weekdays',
      'weekly',
      'weekly',
      'interval',
      'once',
    ])
  })

  it('keeps the time and the chosen days when the kind changes', () => {
    expect(withKind(daily('15:00', [5]), 'daily', now)).toEqual(daily('15:00', ALL_DAYS))
    expect(withKind(daily('15:00', [5]), 'weekdays', now)).toEqual(daily('15:00', WEEKDAYS))
    expect(withKind(daily('07:00', ALL_DAYS), 'weekly', now)).toEqual(daily('07:00', [0]))
    expect(withKind(daily('08:00', WEEKDAYS), 'weekly', now)).toEqual(daily('08:00', WEEKDAYS))
    expect(withKind(once(at(12, 24, 18)), 'weekly', now)).toEqual(daily('18:00', [4]))
    expect(withKind(daily('08:00', WEEKDAYS), 'interval', now)).toEqual(every(2, '09:00', '18:00', WEEKDAYS))
    expect(withKind(every(3, '10:00', '19:00'), 'daily', now)).toEqual(daily('10:00', ALL_DAYS))
  })

  it('turns a time into the next moment it comes round', () => {
    expect(withKind(daily('18:00', ALL_DAYS), 'once', now)).toEqual(once(at(12, 20, 18)))
    expect(withKind(daily('09:00', ALL_DAYS), 'once', now)).toEqual(once(at(12, 21, 9)))
    expect(withKind(once(at(12, 24, 18)), 'once', now)).toEqual(once(at(12, 24, 18)))
  })
})

describe('routine templates', () => {
  it.each<[Settings['language'], Key, Schedule, string]>([
    ['de', 'routines.tplText.review', daily('16:00', [5]), 'Fass mir zusammen, was diese Woche erledigt wurde und was offen ist.'],
    ['de', 'routines.tplText.reminder', once(at(12, 21, 9)), 'Erinnere mich an'],
    ['de', 'routines.tplText.news', daily('07:00', WEEKDAYS), 'Gib mir einen kurzen Überblick über die wichtigsten Nachrichten.'],
    ['de', 'routines.askPlaceholder', daily('15:00', [5]), 'Fass mir die Woche zusammen'],
    ['en', 'routines.tplText.review', daily('16:00', [5]), 'Sum up what got done this week and what is still open.'],
    ['en', 'routines.tplText.reminder', once(at(12, 21, 9)), 'Remind me to'],
    ['en', 'routines.tplText.news', daily('07:00', WEEKDAYS), 'Give me a short overview of the most important news.'],
    ['en', 'routines.askPlaceholder', daily('15:00', [5]), 'Sum up my week'],
  ])('%s %s', (lang, key, schedule, prompt) => {
    const text = translate(lang, key).replace(/^(?:z\. B\.|e\.g\.)\s*/, '')
    expect(parseRoutine(text, now, lang)).toEqual({ schedule, prompt, understood: true })
  })
})
