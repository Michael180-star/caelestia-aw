import { memo, useMemo } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { DISPLAY, hasMath, INLINE, mathToCode } from '../../core/math'
import { useApp } from '../context'
import { Formula } from '../math/Formula'
import { SetChip, TaskChip } from './TaskChip'

const urlTransform = (url: string) => (/^(task|set):/.test(url) ? url : defaultUrlTransform(url))

export const Markdown = memo(function Markdown({ text, sure = false }: { text: string; sure?: boolean }) {
  const app = useApp()
  const source = useMemo(() => (hasMath(text) ? mathToCode(text, sure) : text), [text, sure])
  const components: Components = {
    a: ({ href = '', children }) => {
      if (href.startsWith('task:')) return <TaskChip id={decodeURIComponent(href.slice(5))} label={String(children)} />
      if (href.startsWith('set:')) return <SetChip id={decodeURIComponent(href.slice(4))} label={String(children)} />
      return (
        <a
          href={href}
          onClick={(e) => {
            e.preventDefault()
            if (/^https?:/.test(href)) void app.platform.openExternal(href)
          }}
        >
          {children}
        </a>
      )
    },
    code: ({ children, className }) => {
      const code = String(children)
      if (code[0] === INLINE || code[0] === DISPLAY) return <Formula tex={code.slice(1)} block={code[0] === DISPLAY} />
      return <code className={className}>{children}</code>
    },
    table: ({ children }) => (
      <div className="md-table">
        <table>{children}</table>
      </div>
    ),
  }
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={urlTransform} components={components}>
        {source}
      </ReactMarkdown>
    </div>
  )
})
