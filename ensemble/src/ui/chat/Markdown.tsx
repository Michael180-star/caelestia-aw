import { memo } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Task } from '../../core/types'
import { useApp } from '../context'
import { TaskChip } from './TaskChip'

const REF = /\[\[([^\]\n]{1,120})\]\]/g
const norm = (s: string) => s.trim().toLowerCase()

export function linkTasks(text: string, refs: string[], tasks: Record<string, Task>): { text: string; linked: Set<string> } {
  const linked = new Set<string>()
  const candidates = [...refs.map((id) => tasks[id]).filter(Boolean), ...Object.values(tasks).sort((a, b) => b.updatedAt - a.updatedAt)]
  const out = text.replace(REF, (_, title: string) => {
    const task = candidates.find((t) => !t.deletedAt && norm(t.title) === norm(title))
    if (!task) return `**${title}**`
    linked.add(task.id)
    return `[${title.replace(/[[\]]/g, '')}](task:${encodeURIComponent(task.id)})`
  })
  return { text: out, linked }
}

const urlTransform = (url: string) => (url.startsWith('task:') ? url : defaultUrlTransform(url))

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const app = useApp()
  const components: Components = {
    a: ({ href = '', children }) => {
      if (href.startsWith('task:')) return <TaskChip id={decodeURIComponent(href.slice(5))} label={String(children)} />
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
    table: ({ children }) => (
      <div className="md-table">
        <table>{children}</table>
      </div>
    ),
  }
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={urlTransform} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
})
