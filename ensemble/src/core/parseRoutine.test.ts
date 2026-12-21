import { describe, expect, it } from 'vitest'
import { parseRoutine } from './parseRoutine'
import { ALL_DAYS, WEEKDAYS } from './schedule'
import type { Schedule } from './types'

const now = new Date(2026, 11, 20, 10, 0).getTime()
const at = (month: number, day: number, hour: number, minute = 0, year = 2026) => new Date(year, month - 1, day, hour, minute).getTime()
const daily = (time: string, days: number[]): Schedule => ({ type: 'daily', time, days })
const every = (everyHours: number, from: string, to: string, days = ALL_DAYS): Schedule => ({ type: 'interval', everyHours, from, to, days })
const once = (moment: number): Schedule => ({ type: 'once', at: moment })

const german: [string, Schedule, string][] = [
  ['Fass mir jeden Freitag um 15 Uhr die Woche zusammen', daily('15:00', [5]), 'Fass mir die Woche zusammen'],
  ['Jeden Tag um 7 Uhr: Wetter und Termine', daily('07:00', ALL_DAYS), 'Wetter und Termine'],
  ['täglich um 18:30 die Nachrichten zusammenfassen', daily('18:30', ALL_DAYS), 'Die Nachrichten zusammenfassen'],
  ['Werktags um 8 meine Mails durchsehen', daily('08:00', WEEKDAYS), 'Meine Mails durchsehen'],
  ['Jeden Morgen die wichtigsten Schlagzeilen', daily('07:00', ALL_DAYS), 'Die wichtigsten Schlagzeilen'],
  ['Jeden Abend um halb 10 den Tag zusammenfassen', daily('21:30', ALL_DAYS), 'Den Tag zusammenfassen'],
  ['abends den Tag reflektieren', daily('19:00', ALL_DAYS), 'Den Tag reflektieren'],
  ['Montags und donnerstags um 10:15 die Lernziele prüfen', daily('10:15', [1, 4]), 'Die Lernziele prüfen'],
  ['jeden Montag, Mittwoch und Freitag um 6 Uhr abends Sport planen', daily('18:00', [1, 3, 5]), 'Sport planen'],
  ['Am Wochenende um 10 Ausflugsideen sammeln', daily('10:00', [0, 6]), 'Ausflugsideen sammeln'],
  ['Von Montag bis Freitag um 7:45 den Stundenplan schicken', daily('07:45', WEEKDAYS), 'Den Stundenplan schicken'],
  ['Mo–Fr 16 Uhr an die Hausaufgaben erinnern', daily('16:00', WEEKDAYS), 'An die Hausaufgaben erinnern'],
  ['Wöchentlich die Ausgaben zusammenfassen', daily('09:00', [0]), 'Die Ausgaben zusammenfassen'],
  ['jeden Sonntag um 19 Uhr die Woche planen', daily('19:00', [0]), 'Die Woche planen'],
  ['um viertel nach 7 Vokabeln wiederholen', daily('07:15', ALL_DAYS), 'Vokabeln wiederholen'],
  ['Sag mir jeden Abend, was morgen ansteht', daily('19:00', ALL_DAYS), 'Sag mir, was morgen ansteht'],
  ['jeden Tag um 18.30 Uhr lüften', daily('18:30', ALL_DAYS), 'Lüften'],
  ['Alle 2 Stunden nach neuen Mails schauen', every(2, '09:00', '18:00'), 'Nach neuen Mails schauen'],
  ['alle drei Stunden von 8 bis 20 Uhr den Kurs prüfen', every(3, '08:00', '20:00'), 'Den Kurs prüfen'],
  ['Stündlich zwischen 9 und 17 Uhr den Paketstatus prüfen', every(1, '09:00', '17:00'), 'Den Paketstatus prüfen'],
  ['Werktags alle 4 Stunden die Aufgaben prüfen', every(4, '09:00', '18:00', WEEKDAYS), 'Die Aufgaben prüfen'],
  ['Erinnere mich morgen um 9 an den Zahnarzt', once(at(12, 21, 9)), 'Erinnere mich an den Zahnarzt'],
  ['Erinnere mich morgen an den Müll', once(at(12, 21, 9)), 'Erinnere mich an den Müll'],
  ['übermorgen um 18 Uhr: Geschenke einpacken', once(at(12, 22, 18)), 'Geschenke einpacken'],
  ['Am 24.12. um 18 Uhr Bescherung vorbereiten', once(at(12, 24, 18)), 'Bescherung vorbereiten'],
  ['am 2. Januar um 8 Uhr an die Schule erinnern', once(at(1, 2, 8, 0, 2027)), 'An die Schule erinnern'],
  ['am 6. Jänner um 9 Uhr Ski packen', once(at(1, 6, 9, 0, 2027)), 'Ski packen'],
  ['Am Freitag, den 25.12. um 11 Uhr Oma anrufen', once(at(12, 25, 11)), 'Oma anrufen'],
  ['In 2 Stunden an die Wäsche erinnern', once(at(12, 20, 12)), 'An die Wäsche erinnern'],
  ['in einer halben Stunde Pizza holen', once(at(12, 20, 10, 30)), 'Pizza holen'],
  ['in 3 Tagen um 17 Uhr das Buch zurückgeben', once(at(12, 23, 17)), 'Das Buch zurückgeben'],
  ['Am Freitag um 14 Uhr an das Referat erinnern', once(at(12, 25, 14)), 'An das Referat erinnern'],
  ['heute um 20 Uhr die Vokabeln abfragen', once(at(12, 20, 20)), 'Die Vokabeln abfragen'],
  ['Erinnere mich heute Abend an die Wäsche', once(at(12, 20, 19)), 'Erinnere mich an die Wäsche'],
  ['morgen früh das Wetter', once(at(12, 21, 7)), 'Das Wetter'],
  ['Montag morgen um 8 den Wochenplan schicken', once(at(12, 21, 8)), 'Den Wochenplan schicken'],
  ['am Sonntag um 8 Uhr joggen', once(at(12, 27, 8)), 'Joggen'],
  ['Jeden Tag außer am Wochenende um 7 Uhr das Wetter', daily('07:00', WEEKDAYS), 'Das Wetter'],
  ['täglich außer sonntags um 8 die Mails', daily('08:00', [1, 2, 3, 4, 5, 6]), 'Die Mails'],
  ['jeden Werktag außer Mittwoch um 7 Uhr den Plan schicken', daily('07:00', [1, 2, 4, 5]), 'Den Plan schicken'],
  ['werktags außer mittwochs um 16 Uhr an die Hausaufgaben erinnern', daily('16:00', [1, 2, 4, 5]), 'An die Hausaufgaben erinnern'],
  ['Montag bis Freitag außer Mittwoch um 7 Vokabeln', daily('07:00', [1, 2, 4, 5]), 'Vokabeln'],
  ['jeden Tag um 9, nur nicht am Sonntag, Mails lesen', daily('09:00', [1, 2, 3, 4, 5, 6]), 'Mails lesen'],
  ['Jeden Abend ohne Samstag und Sonntag den Tag planen', daily('19:00', WEEKDAYS), 'Den Tag planen'],
  ['nicht am Wochenende um 9 Uhr Mails lesen', daily('09:00', WEEKDAYS), 'Mails lesen'],
  ['jeden Wochentag um 7 Uhr das Wetter', daily('07:00', WEEKDAYS), 'Das Wetter'],
  ['Alle 2 Stunden außer am Wochenende nach Mails schauen', every(2, '09:00', '18:00', WEEKDAYS), 'Nach Mails schauen'],
  ['Jeden Montag um 7 Uhr an die Hausaufgaben bis Freitag erinnern', daily('07:00', [1]), 'An die Hausaufgaben bis Freitag erinnern'],
]

const english: [string, Schedule, string][] = [
  ['Every Friday at 3pm summarize my week', daily('15:00', [5]), 'Summarize my week'],
  ['every weekday at 8am check my inbox', daily('08:00', WEEKDAYS), 'Check my inbox'],
  ['Every morning: news headlines', daily('07:00', ALL_DAYS), 'News headlines'],
  ['every evening at 9 review the day', daily('21:00', ALL_DAYS), 'Review the day'],
  ['daily at 7:30 plan the day', daily('07:30', ALL_DAYS), 'Plan the day'],
  ['Mondays and Thursdays at noon water the plants', daily('12:00', [1, 4]), 'Water the plants'],
  ['weekends at 10 suggest a hike', daily('10:00', [0, 6]), 'Suggest a hike'],
  ['every 2 hours from 9am to 5pm check the build', every(2, '09:00', '17:00'), 'Check the build'],
  ['remind me tomorrow at 9 to call grandma', once(at(12, 21, 9)), 'Remind me to call grandma'],
  ['on December 24 at 6pm wrap the presents', once(at(12, 24, 18)), 'Wrap the presents'],
  ['in 2 hours stretch', once(at(12, 20, 12)), 'Stretch'],
  ['Each weekday at 8 check mail', daily('08:00', WEEKDAYS), 'Check mail'],
  ['every day except weekends at 7 check the weather', daily('07:00', WEEKDAYS), 'Check the weather'],
  ['daily at 9 but not on Sundays read the news', daily('09:00', [1, 2, 3, 4, 5, 6]), 'Read the news'],
  ['weekdays except Wednesday at 4pm homework', daily('16:00', [1, 2, 4, 5]), 'Homework'],
]

const refused = [
  'jeden zweiten Dienstag um 9 den Müll rausbringen',
  'alle 30 Minuten den Server prüfen',
  'monatlich am 1. die Rechnungen prüfen',
  'am 31.02. um 9 Uhr erinnern',
  'jeden Tag um 25 Uhr',
  'Jeden Tag um 8 und um 18 Uhr lüften',
  'alle 2 Wochen das Bad putzen',
  'zweimal täglich lüften',
  'alle 2 Stunden um 9 Uhr Mails',
  'jeden Montag um 9 und morgen um 10',
  'Jeden Tag 9 am Schreibtisch arbeiten',
  'every other day at 9 water the plants',
  'every 15 minutes check the queue',
  'on 12/24 at 6pm call home',
  'jeden Tag um 9 bis Weihnachten Vokabeln lernen',
  'täglich um 7 Uhr bis Ende Januar das Wetter',
  'every day at 9 until Christmas study',
  'Jeden Montag außer in den Ferien um 7 Uhr den Plan schicken',
  'jeden Tag außer an Feiertagen um 8 lüften',
  'jeden Samstag außer am Wochenende um 9 putzen',
  'morgen um 9 außer am Wochenende anrufen',
  'täglich außer Sa und So um 7 lüften',
]

describe('parseRoutine', () => {
  it.each(german)('%s', (text, schedule, prompt) => {
    expect(parseRoutine(text, now, 'de')).toEqual({ schedule, prompt, understood: true })
  })

  it.each(english)('%s', (text, schedule, prompt) => {
    expect(parseRoutine(text, now, 'en')).toEqual({ schedule, prompt, understood: true })
  })

  it.each(refused)('leaves the schedule open for: %s', (text) => {
    expect(parseRoutine(text, now, 'de')).toEqual({ schedule: null, prompt: text, understood: false })
  })

  it('keeps a text without any time as it is', () => {
    expect(parseRoutine('Fass mir die Nachrichten zusammen', now, 'de')).toEqual({ schedule: null, prompt: 'Fass mir die Nachrichten zusammen', understood: true })
    expect(parseRoutine('Fass zusammen, was heute ansteht', now, 'de')).toEqual({ schedule: null, prompt: 'Fass zusammen, was heute ansteht', understood: true })
    expect(parseRoutine('  ', now, 'de')).toEqual({ schedule: null, prompt: '', understood: true })
  })

  it('keeps the lines of a longer instruction', () => {
    expect(parseRoutine('Jeden Montag um 8 Uhr:\n- Mails\n- Termine', now, 'de')).toEqual({ schedule: daily('08:00', [1]), prompt: '- Mails\n- Termine', understood: true })
    expect(parseRoutine('Fass zusammen:\n\n  - Mails  \n- Termine', now, 'de').prompt).toBe('Fass zusammen:\n\n  - Mails  \n- Termine')
  })
})
