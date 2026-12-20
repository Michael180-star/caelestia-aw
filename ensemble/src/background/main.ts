import type { BackgroundConfig } from '../platform/types'
import { check, configure, type RunnerEnv } from './runner'

type Handler = (resolve: (value?: object) => void, reject: (error: unknown) => void, details: unknown) => void

interface Runtime {
  addEventListener(event: string, handler: Handler): void
  fetch: RunnerEnv['fetch']
  CapacitorKV: { get(key: string): { value?: string | null } | null; set(key: string, value: string): void; remove(key: string): void }
  CapacitorNotifications: { schedule(list: object[]): void }
}

const rt = globalThis as unknown as Runtime

const env: RunnerEnv = {
  fetch: (url, init) => rt.fetch(url, init),
  get(key) {
    try {
      return rt.CapacitorKV.get(key)?.value ?? null
    } catch {
      return null
    }
  },
  set: (key, value) => rt.CapacitorKV.set(key, value),
  remove: (key) => rt.CapacitorKV.remove(key),
  notify: (n) => rt.CapacitorNotifications.schedule([{ ...n, autoCancel: true }]),
  now: () => Date.now(),
}

rt.addEventListener('configure', (resolve, reject, details) => {
  try {
    resolve(configure(env, (details ?? null) as Partial<BackgroundConfig> | null))
  } catch (e) {
    reject(e)
  }
})

rt.addEventListener('check', (resolve, reject) => {
  check(env).then(() => resolve(), reject)
})
