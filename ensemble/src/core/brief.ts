import { QUIET } from './prompts'

export interface BriefTask {
  title: string
  goal: string
  status: 'needs-you' | 'running' | 'done'
}

export interface ParsedReply {
  body: string
  tasks: BriefTask[]
  quiet: boolean
}

const BLOCK = /```ensemble-tasks\s*([\s\S]*?)```/g
const STATUSES = new Set(['needs-you', 'running', 'done'])

export function parseReply(text: string): ParsedReply {
  const tasks: BriefTask[] = []
  for (const match of text.matchAll(BLOCK)) {
    try {
      const items = JSON.parse(match[1]) as unknown
      if (!Array.isArray(items)) continue
      for (const item of items as Record<string, unknown>[]) {
        if (typeof item?.title !== 'string' || !item.title.trim()) continue
        tasks.push({
          title: item.title.trim(),
          goal: typeof item.goal === 'string' && item.goal.trim() ? item.goal.trim() : item.title.trim(),
          status: STATUSES.has(item.status as string) ? (item.status as BriefTask['status']) : 'needs-you',
        })
      }
    } catch {
      continue
    }
  }
  const body = text.replace(BLOCK, '').replace(QUIET, '').trim()
  return { body, tasks, quiet: text.includes(QUIET) && !body }
}
