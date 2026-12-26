import { expect, it } from 'vitest'
import type { CloudTest } from '../../core/cloud/hub'
import { account, usage } from '../../core/testkit'
import type { Translate } from '../../i18n'
import { cloudHint, gptStatus } from './cloudStatus'

const now = Date.parse('2026-12-26T12:00:00Z')
const MIN = 60_000
const t: Translate = (key) => key
const fresh = account({ id: 'gpt', kind: 'chatgpt' })
const ready = account({ id: 'gpt', kind: 'chatgpt', cloud: { testedAt: now - MIN } })
const test = (minutes: number, started = false): CloudTest => ({ since: now - minutes * MIN, url: null, started })
const paused = usage({ cloudBlockedUntil: now + 60 * MIN })

it('says where ChatGPT stands in the cloud', () => {
  expect(gptStatus(t, fresh, undefined, null, now, 'de')).toEqual({ text: 'cloud.statusOff', tone: 'off' })
  expect(gptStatus(t, fresh, undefined, test(1), now, 'de')).toEqual({ text: 'cloud.gptTesting', tone: 'wait' })
  expect(gptStatus(t, fresh, undefined, test(6), now, 'de')).toEqual({ text: 'cloud.gptSlow', tone: 'wait' })
  expect(gptStatus(t, fresh, undefined, test(6, true), now, 'de')).toEqual({ text: 'cloud.gptStarted', tone: 'wait' })
  expect(gptStatus(t, ready, undefined, null, now, 'de')).toEqual({ text: 'cloud.statusTested', tone: 'ok' })
})

it('says what to do when ChatGPT stays silent or a right is missing', () => {
  expect(gptStatus(t, fresh, paused, null, now, 'de')).toEqual({ text: 'cloud.gptNoAnswer', tone: 'bad' })
  expect(gptStatus(t, ready, paused, null, now, 'de')).toEqual({ text: 'cloud.gptPaused', tone: 'bad' })
  expect(gptStatus(t, ready, paused, test(1), now, 'de').text).toBe('cloud.gptTesting')
  expect(gptStatus(t, ready, paused, null, now + 61 * MIN, 'de').tone).toBe('ok')
  expect(gptStatus(t, ready, usage({ cloudError: 'rights' }), test(1), now, 'de')).toEqual({ text: 'cloud.gptRights', tone: 'bad' })
})

it('invites to the setup until there is something to report', () => {
  const claude = account({ id: 'pro' })
  expect(cloudHint(t, claude, undefined, false, null, now, 'de')).toBe('cloud.offHint')
  expect(cloudHint(t, { ...claude, cloud: { routineId: 'trig_1' } }, undefined, true, null, now, 'de')).toBe('cloud.statusUntested')
  expect(cloudHint(t, fresh, undefined, false, null, now, 'de')).toBe('cloud.gptOffHint')
  expect(cloudHint(t, fresh, undefined, false, test(1), now, 'de')).toBe('cloud.gptTesting')
  expect(cloudHint(t, fresh, paused, false, null, now, 'de')).toBe('cloud.gptNoAnswer')
  expect(cloudHint(t, ready, undefined, false, null, now, 'de')).toBe('cloud.statusTested')
})
