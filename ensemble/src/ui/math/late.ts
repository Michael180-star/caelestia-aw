export interface Late<T> {
  get(): T | null
  watch(tell: () => void): () => void
}

export function late<T>(load: () => Promise<T>): Late<T> {
  let value: T | null = null
  let busy = false
  const waiting = new Set<() => void>()
  const start = async () => {
    busy = true
    value = await load().catch(() => null)
    busy = false
    if (value !== null) waiting.forEach((tell) => tell())
  }
  return {
    get: () => value,
    watch: (tell) => {
      waiting.add(tell)
      if (value === null && !busy) void start()
      return () => void waiting.delete(tell)
    },
  }
}
