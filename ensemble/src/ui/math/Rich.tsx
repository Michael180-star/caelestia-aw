import { useMemo, type ReactNode } from 'react'
import { hasMath, inlineParts, isShort, keepTogether, splitMath, type Part } from '../../core/math'
import { Markdown } from '../chat/Markdown'
import { Formula } from './Formula'

function Piece({ part }: { part: Part }) {
  const inner: ReactNode = 'tex' in part ? <Formula tex={part.tex} block={part.block} /> : part.text
  return part.style === 'bold' ? <strong>{inner}</strong> : part.style === 'italic' ? <em>{inner}</em> : part.style === 'code' ? <code>{inner}</code> : <>{inner}</>
}

export function Rich({ text }: { text: string }) {
  const groups = useMemo(() => keepTogether(inlineParts(text)), [text])
  return (
    <>
      {groups.map((group, i) => {
        const pieces = group.map((part, k) => <Piece key={k} part={part} />)
        return group.some(isShort) ? (
          <span key={i} className="keep">
            {pieces}
          </span>
        ) : (
          <span key={i}>{pieces}</span>
        )
      })}
    </>
  )
}

export function Typed({ text }: { text: string }) {
  const parts = useMemo(() => (hasMath(text) ? splitMath(text) : null), [text])
  return <>{parts?.map((part, i) => ('tex' in part ? <Formula key={i} tex={part.tex} block={part.block} /> : part.text)) ?? text}</>
}

export function Prose({ text, className }: { text: string; className?: string }) {
  if (text.includes('\n')) return <div className={className}><Markdown text={text} sure /></div>
  return (
    <p className={className}>
      <Rich text={text} />
    </p>
  )
}
