import { describe, expect, it } from 'vitest'
import { clockTime, fileSize, stamp } from './format'

const thursdayEvening = new Date('2026-12-10T19:05:00+01:00').getTime()

describe('chat time stamps', () => {
  it('writes English times in lower case and German ones in 24 hours', () => {
    expect(clockTime(thursdayEvening, 'en')).toBe('7:05 pm')
    expect(clockTime(thursdayEvening, 'de')).toBe('19:05')
  })

  it('names the weekday for messages from earlier in the week', () => {
    expect(stamp(thursdayEvening, thursdayEvening + 2 * 86_400_000, 'en', { yesterday: 'Yesterday' })).toBe('Thursday, 7:05 pm')
    expect(stamp(thursdayEvening, thursdayEvening + 86_400_000, 'de', { yesterday: 'Gestern' })).toBe('Gestern, 19:05')
  })
})

describe('file sizes', () => {
  it('stay short and use the language of the app', () => {
    expect(fileSize(0, 'de')).toBe('0 KB')
    expect(fileSize(400, 'de')).toBe('1 KB')
    expect(fileSize(340_400, 'de')).toBe('340 KB')
    expect(fileSize(2_450_000, 'de')).toBe('2,5 MB')
    expect(fileSize(2_450_000, 'en')).toBe('2.5 MB')
    expect(fileSize(19_600_000, 'en')).toBe('20 MB')
  })
})
