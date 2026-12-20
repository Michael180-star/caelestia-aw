import { useEffect, useState } from 'react'
import { cloudReady } from '../core/accounts'
import { useEnsemble } from '../core/store'

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

export function useCloudCount(): { ready: number; total: number } {
  const ready = useEnsemble((s) => s.accounts.filter((a) => cloudReady(a, s.secrets) && !s.usage[a.id]?.cloudError).length)
  const total = useEnsemble((s) => s.accounts.filter((a) => a.kind === 'subscription' && !a.deletedAt).length)
  return { ready, total }
}
