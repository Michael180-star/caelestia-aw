import { useEffect, useRef } from 'react'
import { MAIN_THREAD } from '../core/defaults'
import { ui } from './state'

const closers: (() => void)[] = []

export function onBack(close: () => void): () => void {
  closers.push(close)
  return () => {
    const i = closers.indexOf(close)
    if (i >= 0) closers.splice(i, 1)
  }
}

export function useBack(close: (() => void) | null): void {
  const latest = useRef(close)
  latest.current = close
  const active = !!close
  useEffect(() => (active ? onBack(() => latest.current?.()) : undefined), [active])
}

export function goBack(): boolean {
  const { tab, threadId } = ui.get()
  const close = closers.at(-1)
  if (close) close()
  else if (tab !== 'chat') ui.set({ tab: 'chat' })
  else if (threadId !== MAIN_THREAD) ui.set({ threadId: MAIN_THREAD })
  else return false
  return true
}
