import { useMemo, useSyncExternalStore } from 'react'
import { spoken } from '../../core/math'
import { late } from './late'

interface Props {
  tex: string
  block?: boolean
}

const setter = late(async () => (await import('./katex')).typeset)

export function Formula({ tex, block = false }: Props) {
  // Kein Suspense: Dessen Nachzeichnen kommt auf langsamen Handys nie dran, solange sich eine Figur bewegt.
  const typeset = useSyncExternalStore(setter.watch, setter.get)
  const html = useMemo(() => typeset?.(tex, block) ?? null, [typeset, tex, block])
  const words = useMemo(() => spoken(tex), [tex])
  return (
    <span className={block ? 'formula formula--block' : 'formula'} role="math" aria-label={words}>
      {html === null ? words : <span dangerouslySetInnerHTML={{ __html: html }} />}
    </span>
  )
}
