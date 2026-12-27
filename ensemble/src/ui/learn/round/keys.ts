import { useEffect, useRef } from 'react'

export function useKeys(on: (key: string, e: KeyboardEvent) => boolean): void {
  const latest = useRef(on)
  latest.current = on
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.altKey || e.isComposing || document.querySelector('.sheet-layer') || (e.key === 'Enter' && el.closest('[data-own]'))) return
      const writing = el.tagName === 'TEXTAREA'
      if (writing ? !(e.key === 'Enter' && e.ctrlKey) && e.key !== 'Escape' : e.ctrlKey) return
      if (el.tagName === 'INPUT' && !(el as HTMLInputElement).readOnly && !['Enter', 'Escape'].includes(e.key)) return
      if (latest.current(e.key, e)) e.preventDefault()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
}
