import { describe, expect, it } from 'vitest'
import { applyDoc, buildDoc, paths } from './docs'
import { mergeLines, mergeMessage, mergeRecords, mergeTask, mergeUsage } from './merge'
import { initialState } from '../store'
import { builtinRoutines, mainThread } from '../defaults'
import type { Message, Task } from '../types'
import { usage } from '../testkit'
import { spentToday } from '../limits'

const at = new Date('2026-12-11T09:00:00').getTime()
const msg = (id: string, text: string, updatedAt = at): Message => ({ id, threadId: 'main', role: 'user', text, createdAt: at, updatedAt })

describe('merge', () => {
  it('concurrent appends to the same day chunk keep both messages', () => {
    const phone = { ...initialState(), messages: { a: msg('a', 'vom Handy') } }
    const pc = { ...initialState(), messages: { b: msg('b', 'vom PC') } }
    const path = paths.messages('main', at)
    const merged = { ...pc, ...applyDoc(path, buildDoc(path, phone)!, pc) }
    expect(Object.keys(merged.messages).sort()).toEqual(['a', 'b'])
  })

  it('newer task status wins', () => {
    const task = (status: Task['status'], updatedAt: number): Task => ({
      id: 't1', title: 'x', goal: 'x', status, threadId: 'main', createdAt: at, updatedAt, costUsd: 0, steps: [],
    })
    const local = { ...initialState(), tasks: { t1: task('running', at + 5) } }
    expect(applyDoc(paths.task('t1'), JSON.stringify(task('done', at + 9)), local).tasks!.t1.status).toBe('done')
    expect(applyDoc(paths.task('t1'), JSON.stringify(task('queued', at + 1)), local).tasks!.t1.status).toBe('running')
  })

  it('tombstone removes a routine', () => {
    const r: { id: string; updatedAt: number; deletedAt?: number } = { id: 'r1', updatedAt: at }
    expect(mergeRecords([r], [{ ...r, updatedAt: at + 1, deletedAt: at + 1 }])[0]).toMatchObject({ deletedAt: at + 1 })
  })

  it('equal timestamps resolve the same way on both devices', () => {
    const a = { id: 'x', updatedAt: at, v: 'a' }
    const b = { id: 'x', updatedAt: at, v: 'b' }
    expect(mergeRecords([a], [b])).toEqual(mergeRecords([b], [a]))
  })

  it('usage keeps the latest spend of each device and adds the devices up', () => {
    const pc = usage({ spend: { pc: { day: '2026-12-11', dayUsd: 2, month: '2026-12', monthUsd: 9 }, phone: { day: '2026-12-10', dayUsd: 1, month: '2026-12', monthUsd: 1 } } })
    const phone = usage({ spend: { pc: { day: '2026-12-11', dayUsd: 1, month: '2026-12', monthUsd: 8 }, phone: { day: '2026-12-11', dayUsd: 3, month: '2026-12', monthUsd: 4 } } })
    const merged = mergeUsage(pc, phone)
    expect(merged.spend).toEqual({ pc: { day: '2026-12-11', dayUsd: 2, month: '2026-12', monthUsd: 9 }, phone: { day: '2026-12-11', dayUsd: 3, month: '2026-12', monthUsd: 4 } })
    expect(spentToday(merged, at)).toBe(5)
  })

  it('a refused login stays with the device it happened on', () => {
    const refused = usage({ error: 'authentication_failed', errorUntil: at + 60_000, errors: 2, checkedAt: at })
    const free = usage({ weekly: { utilization: 20, resetsAt: null }, checkedAt: at + 5 })
    const doc = buildDoc(paths.accounts, { ...initialState(), usage: { pro: refused } })!
    expect(JSON.parse(doc).usage.pro).toEqual(usage({ checkedAt: at }))
    expect(mergeUsage(refused, free)).toMatchObject({ error: 'authentication_failed', errorUntil: at + 60_000, errors: 2, weekly: { utilization: 20 } })
    expect(mergeUsage(free, { ...refused, checkedAt: at + 9 }).error).toBeNull()
    expect(mergeUsage(undefined, refused)).toEqual(usage({ checkedAt: at }))
  })

  it('a refused cloud token stays with the device that holds it, a routine that is gone concerns everyone', () => {
    const fine = usage({ cloudCheckedAt: at })
    const refused = usage({ cloudCheckedAt: at + 5, cloudError: 'token' })
    const gone = { ...refused, cloudError: 'routine' }
    const pushed = (u: typeof fine) => JSON.parse(buildDoc(paths.accounts, { ...initialState(), usage: { pro: u } })!).usage.pro.cloudError
    expect([pushed(refused), pushed(gone)]).toEqual([null, 'routine'])
    expect(mergeUsage(fine, refused).cloudError).toBeNull()
    expect(mergeUsage(undefined, refused).cloudError).toBeNull()
    expect(mergeUsage(refused, { ...fine, cloudCheckedAt: at + 9 }).cloudError).toBe('token')
    expect(mergeUsage(fine, gone).cloudError).toBe('routine')
    expect(mergeUsage(gone, { ...fine, cloudCheckedAt: at + 9 }).cloudError).toBeNull()
  })

  it('a cloud pause that ended is not brought back by an older copy', () => {
    const paused = usage({ cloudCheckedAt: at, cloudBlockedUntil: at + 60_000 })
    const free = usage({ cloudCheckedAt: at + 5, cloudBlockedUntil: null })
    expect(mergeUsage(free, paused).cloudBlockedUntil).toBeNull()
    expect(mergeUsage(paused, free).cloudBlockedUntil).toBeNull()
    expect(mergeUsage(free, { ...paused, cloudCheckedAt: at + 9 }).cloudBlockedUntil).toBe(at + 60_000)
  })

  it('memory lines from both sides survive', () => {
    expect(mergeLines('- a\n- c\n', '- a\n- b\n')).toBe('- a\n- b\n- c\n')
    expect(mergeLines('- a\n', '- a\n- b\n')).toBe('- a\n- b\n')
  })

  it('a line forgotten on one side stays forgotten when the other side changed too', () => {
    expect(mergeLines('- a\n- b\n- c\n', '- a\n', '- a\n- b\n')).toBe('- a\n- c\n')
    expect(mergeLines('- a\n', '- a\n- b\n- d\n', '- a\n- b\n')).toBe('- a\n- d\n')
  })

  it('a delete survives a later edit from another device', () => {
    const r = { id: 'r1', updatedAt: at, title: 'x' }
    expect(mergeRecords([{ ...r, deletedAt: at + 1, updatedAt: at + 1 }], [{ ...r, title: 'y', updatedAt: at + 5 }])[0]).toMatchObject({ title: 'y', deletedAt: at + 1 })
  })

  it('a cancel from one device wins over progress from the device running the task', () => {
    const base: Task = { id: 't1', title: 'x', goal: 'x', status: 'running', threadId: 'main', createdAt: at, updatedAt: at, costUsd: 0, steps: [], startedAt: at }
    const cancelled = { ...base, status: 'cancelled' as const, cancelledAt: at + 2, updatedAt: at + 2 }
    const progress = { ...base, costUsd: 0.4, updatedAt: at + 7 }
    expect(mergeTask(progress, cancelled)).toMatchObject({ status: 'cancelled', costUsd: 0.4, cancelledAt: at + 2 })
    const restarted = { ...cancelled, status: 'queued' as const, startedAt: at + 9, updatedAt: at + 9 }
    expect(mergeTask(restarted, cancelled).status).toBe('queued')
  })

  it('a finished run is never undone by a stale copy of the same run, but a new start wins', () => {
    const base: Task = { id: 't1', title: 'x', goal: 'x', status: 'running', threadId: 'main', createdAt: at, updatedAt: at, costUsd: 0, steps: [], startedAt: at }
    const done = { ...base, status: 'done' as const, summary: 'Bericht', finishedAt: at + 5, updatedAt: at + 5 }
    const stale = { ...base, steps: [{ id: 's1', label: 'Fasse zusammen', status: 'running' as const, at: at + 4 }], updatedAt: at + 8 }
    expect(mergeTask(stale, done)).toMatchObject({ status: 'done', summary: 'Bericht' })
    expect(mergeTask(done, stale)).toMatchObject({ status: 'done', summary: 'Bericht' })
    expect(mergeTask({ ...stale, status: 'needs-you' }, done).status).toBe('done')
    const again = { ...done, status: 'queued' as const, startedAt: at + 9, updatedAt: at + 9 }
    expect(mergeTask(again, done).status).toBe('queued')
  })

  it('a settled reply is never replaced by a stale pending bubble', () => {
    const reply: Message = { ...msg('m1', 'Hier ist die Antwort', at + 5), role: 'assistant', pending: false }
    const stale: Message = { ...msg('m1', '', at + 8), role: 'assistant', pending: true }
    expect(mergeMessage(stale, reply)).toMatchObject({ text: 'Hier ist die Antwort', pending: false })
    expect(mergeMessage(reply, stale)).toMatchObject({ text: 'Hier ist die Antwort', pending: false })
    expect(mergeMessage(msg('m2', 'alt', at), msg('m2', 'neu', at + 1)).text).toBe('neu')
    const path = paths.messages('main', at)
    const local = { ...initialState(), messages: { m1: reply } }
    expect(applyDoc(path, buildDoc(path, { ...initialState(), messages: { m1: stale } })!, local).messages!.m1.text).toBe('Hier ist die Antwort')
  })

  it('a device that is not set up yet takes over the settings of one that is', () => {
    const fresh = initialState()
    const local = { ...fresh, settings: { ...fresh.settings, name: '', onboarded: false, updatedAt: at + 50 } }
    const remote = buildDoc(paths.settings, { ...fresh, settings: { ...fresh.settings, name: 'Alex', onboarded: true, updatedAt: at } })!
    expect(applyDoc(paths.settings, remote, local).settings).toMatchObject({ name: 'Alex', onboarded: true })
    const setUp = { ...local, settings: { ...local.settings, onboarded: true }, synced: { [paths.settings]: { id: paths.settings, sha: 'a' } } }
    expect(applyDoc(paths.settings, remote, setUp)).toEqual({})
  })

  it('a set-up device that connects an existing repo takes over its settings, routines and main thread', () => {
    const fresh = initialState()
    const [brief] = builtinRoutines(at, { brief: 'Briefing', checkin: 'Check-in', week: '' })
    const shared = {
      ...fresh,
      settings: { ...fresh.settings, instructions: 'Antworte kurz', rules: ['Nie ohne Rückfrage Mails senden'], onboarded: true, updatedAt: at },
      routines: { brief: { ...brief, schedule: { type: 'daily' as const, time: '06:00', days: [1, 2, 3, 4, 5] } } },
      threads: { main: mainThread(at, 'Hauptchat') },
    }
    const laptop = { ...fresh, settings: { ...fresh.settings, onboarded: true, updatedAt: at + 50 }, routines: { brief: { ...brief, createdAt: at + 50, updatedAt: at + 50 } }, threads: { main: mainThread(at + 50, 'Chat') } }
    expect(applyDoc(paths.threads, buildDoc(paths.threads, shared)!, laptop).threads!.main.title).toBe('Hauptchat')
    expect(applyDoc(paths.settings, buildDoc(paths.settings, shared)!, laptop).settings).toMatchObject({ instructions: 'Antworte kurz', rules: ['Nie ohne Rückfrage Mails senden'] })
    expect(applyDoc(paths.routines, buildDoc(paths.routines, shared)!, laptop).routines!.brief.schedule).toMatchObject({ time: '06:00' })
    const synced = { ...laptop, synced: { [paths.settings]: { id: paths.settings, sha: 'a' }, [paths.routines]: { id: paths.routines, sha: 'b' } } }
    expect(applyDoc(paths.settings, buildDoc(paths.settings, shared)!, synced)).toEqual({})
    expect(applyDoc(paths.routines, buildDoc(paths.routines, shared)!, synced).routines!.brief.schedule).toMatchObject({ time: '07:30' })
  })

  it('a memory doc changed on both sides merges against the last synced version', () => {
    const path = 'memory:/vorlieben.md'
    const s = {
      ...initialState(),
      memory: { '/vorlieben.md': { path: '/vorlieben.md', content: '- Jazz\n- Kaffee schwarz\n- Bergsteigen\n', updatedAt: at } },
      synced: { [path]: { id: 'm1', sha: 'x', base: '- Jazz\n- Kaffee schwarz\n' } },
      dirty: [path],
    }
    expect(applyDoc(path, '- Jazz\n', s).memory!['/vorlieben.md'].content).toBe('- Jazz\n- Bergsteigen\n')
  })
})
