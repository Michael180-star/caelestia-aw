import type { StudySet } from '../../core/learn/types'
import type { Task } from '../../core/types'

const REF = /\[\[([^\]\n]{1,120})\]\]/g
const norm = (s: string) => s.trim().toLowerCase()
const newest = <T extends { updatedAt: number }>(all: Record<string, T>) => Object.values(all).sort((a, b) => b.updatedAt - a.updatedAt)

export function linkTitles(text: string, refs: string[], tasks: Record<string, Task>, sets: Record<string, StudySet>): { text: string; linked: Set<string> } {
  const linked = new Set<string>()
  const known = [...refs.map((id) => tasks[id]).filter(Boolean), ...newest(tasks)]
  const out = text.replace(REF, (_, title: string) => {
    const named = (x: Task | StudySet) => !x.deletedAt && norm(x.title) === norm(title)
    const task = known.find(named)
    const set = task ? undefined : newest(sets).find(named)
    if (task) linked.add(task.id)
    if (!task && !set) return `**${title}**`
    return `[${title.replace(/[[\]]/g, '')}](${task ? `task:${encodeURIComponent(task.id)}` : `set:${encodeURIComponent(set!.id)}`})`
  })
  return { text: out, linked }
}
