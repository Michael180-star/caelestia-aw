import { describe, expect, it } from 'vitest'
import { applyDoc, buildDoc, paths } from './docs'
import { mergeLines, mergeRecords, mergeUsage } from './merge'
import { initialState } from '../store'
import type { Message, Task } from '../types'
import { usage } from '../testkit'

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

  it('usage keeps the higher spend of the same day', () => {
    const merged = mergeUsage(usage({ day: '2026-12-11', dayUsd: 2, month: '2026-12', monthUsd: 9 }), usage({ day: '2026-12-11', dayUsd: 3, month: '2026-12', monthUsd: 8 }))
    expect([merged.dayUsd, merged.monthUsd]).toEqual([3, 9])
  })

  it('memory lines from both sides survive', () => {
    expect(mergeLines('- a\n- c\n', '- a\n- b\n')).toBe('- a\n- b\n- c\n')
    expect(mergeLines('- a\n', '- a\n- b\n')).toBe('- a\n- b\n')
  })
})
