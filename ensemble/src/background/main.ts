import { check, type RunnerEnv } from './runner'

type Handler = (resolve: () => void, reject: (error: unknown) => void) => void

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

rt.addEventListener('check', (resolve, reject) => {
  check(env).then(() => resolve(), reject)
})
