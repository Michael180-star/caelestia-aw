import { lazy, Suspense } from 'react'
import { spoken } from '../../core/math'

interface Props {
  tex: string
  block?: boolean
}

const Plain = ({ tex }: Props) => <>{spoken(tex)}</>

const Typeset = lazy(async () => {
  try {
    const { typeset } = await import('./katex')
    return {
      default: ({ tex, block = false }: Props) => {
        const html = typeset(tex, block)
        return html === null ? <Plain tex={tex} /> : <span dangerouslySetInnerHTML={{ __html: html }} />
      },
    }
  } catch {
    return { default: Plain }
  }
})

export function Formula({ tex, block }: Props) {
  const plain = <Plain tex={tex} />
  return (
    <span className={block ? 'formula formula--block' : 'formula'} role="math" aria-label={spoken(tex)}>
      <Suspense fallback={plain}>
        <Typeset tex={tex} block={block} />
      </Suspense>
    </span>
  )
}
