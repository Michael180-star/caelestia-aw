import { beforeEach, describe, expect, it } from 'vitest'
import { byKind, byThing, cached, lastDays, onJob, onTask, spentCloud, spentLocal, total, weight } from './spend'
import { initialState, store } from './store'
import { allDocKeys, applyDoc, buildDoc, paths } from './sync/docs'
import type { Spent, TokenUse } from './types'

const at = (day: number, hour = 12) => new Date(2027, 0, day, hour).getTime()
const use = (over: Partial<TokenUse> = {}): TokenUse => ({ input: 100, cacheRead: 1000, cacheWrite: 400, output: 40, calls: 1, ...over })
const spent = (id: string, over: Partial<Spent> = {}): Spent => ({ id, kind: 'chat', of: 'main', at: at(8), updatedAt: at(8), ...use(), ...over })
const all = () => Object.values(store.get().spent)

beforeEach(() => store.set({ ...initialState(), ready: true, deviceId: 'pc' }))

describe('what a run costs', () => {
  it('counts everything as if it were newly read', () => {
    expect(weight(use())).toBe(100 + 100 + 500 + 200)
  })
})

describe('writing it down', () => {
  const job = { id: 'j1', kind: 'task' as const, threadId: 'main', taskId: 't1' }

  it('adds up the rounds of a job and files it under the task', () => {
    spentLocal(job, use(), at(8, 23))
    spentLocal(job, use({ calls: 2 }), at(9, 1))
    expect(all()).toEqual([{ id: 'j1', kind: 'task', of: 't1', at: at(8, 23), updatedAt: at(9, 1), input: 200, cacheRead: 2000, cacheWrite: 800, output: 80, calls: 3 }])
    expect(store.get().dirty).toEqual([paths.spent(at(8, 23))])
  })

  it('counts a cloud result once, no matter how many devices take it', () => {
    spentLocal(job, use(), at(8))
    for (let i = 0; i < 2; i++) spentCloud(job, use({ input: 7 }), at(9))
    expect(all().map((s) => [s.id, s.input])).toEqual([['j1', 100], ['cloud-j1', 7]])
  })

  it('knows what one answer and what a whole task took, at home and in the cloud', () => {
    spentLocal(job, use(), at(8))
    spentCloud(job, use(), at(8))
    spentLocal({ ...job, id: 'j2' }, use(), at(9))
    spentLocal({ id: 'j3', kind: 'chat', threadId: 'main' }, use(), at(9))
    const { spent } = store.get()
    expect([onJob(spent, 'j1'), onJob(spent, 'j3'), onJob(spent, 'none'), onJob(spent, undefined)]).toEqual([1800, 900, 0, 0])
    expect([onTask(spent, 't1'), onTask(spent, 'main')]).toEqual([2700, 0])
  })

  it('forgets what is older than five weeks', () => {
    spentLocal({ id: 'old', kind: 'chat', threadId: 'main' }, use(), at(1))
    spentLocal({ id: 'new', kind: 'chat', threadId: 'main' }, use(), at(37))
    expect(all().map((s) => s.id)).toEqual(['new'])
  })
})

describe('sharing it', () => {
  it('keeps one file a day and joins what other devices wrote', () => {
    store.set({ spent: { a: spent('a'), b: spent('b', { at: at(9) }) } })
    const path = paths.spent(at(8))
    expect(allDocKeys(store.get())).toContain(path)
    expect(JSON.parse(buildDoc(path, store.get())!)).toEqual([spent('a')])
    const merged = applyDoc(path, JSON.stringify([spent('c'), spent('a', { updatedAt: at(8) + 1, calls: 5 })]), store.get()).spent!
    expect(Object.values(merged).map((s) => [s.id, s.calls])).toEqual([['a', 5], ['b', 1], ['c', 1]])
  })
})

describe('looking back', () => {
  const runs = [
    spent('a'),
    spent('b', { at: at(8, 20), of: 'c1' }),
    spent('c', { kind: 'task', of: 't1', at: at(3, 1), input: 10_000 }),
    spent('d', { kind: 'routine', of: 'r1', at: at(2), input: 50_000 }),
    spent('e', { kind: 'task', of: 't1', at: at(2, 0), input: 90_000 }),
    spent('f', { kind: 'task', of: 't1', at: at(1, 23), input: 70_000 }),
  ]
  const days = lastDays(runs, at(8, 22))
  const week = days.flatMap((d) => d.runs)

  it('covers seven days, oldest first, today last', () => {
    expect(days.map((d) => [new Date(d.at).getDate(), d.runs.map((r) => r.id).join()])).toEqual([[2, 'd,e'], [3, 'c'], [4, ''], [5, ''], [6, ''], [7, ''], [8, 'a,b']])
  })

  it('says what went where', () => {
    expect(byKind(week)).toEqual([{ kind: 'task', of: 't1', weight: 101_600, runs: 2 }, { kind: 'routine', of: 'r1', weight: 50_800, runs: 1 }, { kind: 'chat', of: 'main', weight: 1800, runs: 2 }])
    expect(byThing(week).map((s) => [s.kind, s.of, s.weight])).toEqual([['task', 't1', 101_600], ['routine', 'r1', 50_800], ['chat', 'main', 900], ['chat', 'c1', 900]])
    expect(total(week)).toBe(154_200)
  })

  it('knows how much of what was read came from the cache', () => {
    expect(cached(week)).toBeCloseTo(5000 / (150_200 + 5000 + 2000), 5)
    expect(cached([])).toBe(0)
  })
})
