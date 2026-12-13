import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notificationId } from '../core/ids'
import type { BackgroundConfig } from './types'

type Listener = (resolve: () => void, reject: (e: unknown) => void, details?: unknown) => void
type Shown = { id: number; title: string; body: string }

const source = readFileSync(new URL('../../public/runners/background.js', import.meta.url), 'utf8')
const now = new Date('2026-12-14T10:00:00').getTime()
const MIN = 60_000

function backgroundRunner(api: (path: string) => unknown) {
  const kv = new Map<string, string>()
  const shown: Shown[] = []
  const listeners = new Map<string, Listener>()
  runInNewContext(source, {
    Date,
    addEventListener: (name: string, fn: Listener) => listeners.set(name, fn),
    CapacitorKV: { get: (k: string) => (kv.has(k) ? { value: kv.get(k) } : undefined), set: (k: string, v: string) => kv.set(k, v), remove: (k: string) => kv.delete(k) },
    CapacitorNotifications: { schedule: (list: Shown[]) => shown.push(...list) },
    fetch: async (url: string) => {
      const u = new URL(url)
      return new Response(JSON.stringify(api(u.pathname + u.search)))
    },
  })
  const fire = (event: string, details?: unknown) => new Promise<void>((resolve, reject) => listeners.get(event)!(resolve, reject, details))
  return { fire, shown }
}

function config(over: Partial<BackgroundConfig> = {}): BackgroundConfig {
  return { key: 'sk', since: now - 60 * MIN, routines: { dep_1: { title: 'Morgenbrief', notify: true } }, quietFrom: '22:00', quietTo: '07:00', ...over }
}

function cloud(runs: { id: string; at: number; status?: string; text?: string }[]) {
  return (path: string) => {
    if (path.startsWith('/v1/deployment_runs')) {
      const since = Date.parse(new URLSearchParams(path.split('?')[1]).get('created_at[gt]')!)
      return { data: runs.filter((r) => r.at > since).map((r) => ({ id: r.id, deployment_id: 'dep_1', session_id: `sesn_${r.id}`, created_at: new Date(r.at).toISOString(), error: null })) }
    }
    const run = runs.find((r) => path.startsWith(`/v1/sessions/sesn_${r.id}`))!
    if (path.includes('/events')) return { data: [{ type: 'agent.message', content: [{ type: 'text', text: run.text ?? '' }] }] }
    return { status: run.status ?? 'idle' }
  }
}

beforeEach(() => vi.useFakeTimers({ now, toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

describe('background check', () => {
  it('tells about a finished routine with the start of its reply, once', async () => {
    const r = backgroundRunner(cloud([{ id: 'run_1', at: now - 5 * MIN, text: '## Guten Morgen\n\nHeute drei Termine.' }]))
    await r.fire('configure', config())
    await r.fire('check')
    await r.fire('check')
    expect(r.shown).toEqual([expect.objectContaining({ id: notificationId('run-run_1'), title: 'Morgenbrief', body: 'Guten Morgen' })])
  })

  it('keeps quiet replies and quiet hours silent', async () => {
    const runs = [
      { id: 'run_1', at: now - 9 * MIN, text: '<ruhig/>' },
      { id: 'run_2', at: now - 5 * MIN, text: 'Neue Rechnung da.' },
    ]
    const day = backgroundRunner(cloud(runs))
    await day.fire('configure', config())
    await day.fire('check')
    expect(day.shown.map((s) => s.body)).toEqual(['Neue Rechnung da.'])
    const night = backgroundRunner(cloud(runs))
    await night.fire('configure', config({ quietFrom: '09:00', quietTo: '11:00' }))
    await night.fire('check')
    expect(night.shown).toEqual([])
  })

  it('comes back to a run that was still going', async () => {
    const runs = [
      { id: 'run_1', at: now - 9 * MIN, status: 'running', text: 'Erledigt.' },
      { id: 'run_2', at: now - 5 * MIN, text: 'Auch erledigt.' },
    ]
    const r = backgroundRunner(cloud(runs))
    await r.fire('configure', config())
    await r.fire('check')
    expect(r.shown.map((s) => s.body)).toEqual(['Auch erledigt.'])
    runs[0].status = 'idle'
    await r.fire('check')
    expect(r.shown.map((s) => s.body)).toEqual(['Auch erledigt.', 'Erledigt.'])
  })

  it('stops checking once the app hands over nothing', async () => {
    const api = vi.fn(cloud([{ id: 'run_1', at: now - 5 * MIN, text: 'Hallo' }]))
    const r = backgroundRunner(api)
    await r.fire('configure', config())
    await r.fire('configure', {})
    await r.fire('check')
    expect(api).not.toHaveBeenCalled()
  })
})
