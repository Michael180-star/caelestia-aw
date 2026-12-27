import type { MemoryDoc } from './types'
import { mergeLines } from './sync/merge'
import { dayKey } from './time'

export const TOPICS = ['profil', 'vorlieben', 'planung', 'lernen', 'arbeitsweise', 'notizen'] as const
export type Topic = (typeof TOPICS)[number]

export const topicPath = (topic: Topic) => `/${topic}.md`

export function defaultDoc(topic: Topic): string {
  return `# ${topic[0].toUpperCase()}${topic.slice(1)}\n`
}

const HEADING = /^#[^\n]*(?:\n|$)/

export const bodyOf = (content: string) => content.replace(HEADING, '').trim()

export function withBody(topic: Topic, content: string, body: string): string {
  const head = HEADING.exec(content)?.[0].trim() ?? defaultDoc(topic).trim()
  return `${[head, body.trim()].filter(Boolean).join('\n')}\n`
}

export function remember(docs: Record<string, MemoryDoc>, fact: string, topic: Topic, now: number): string | null {
  const clean = fact.trim().replace(/\s+/g, ' ')
  const current = docs[topicPath(topic)]?.content ?? defaultDoc(topic)
  if (!clean || current.toLowerCase().includes(clean.toLowerCase())) return null
  return `${current.replace(/\n+$/, '')}\n- ${clean} (${dayKey(now)})\n`
}

export function forget(docs: Record<string, MemoryDoc>, text: string, topic?: Topic): { docs: Record<string, string>; removed: string[] } {
  const needle = text.trim().replace(/\s+/g, ' ').toLowerCase()
  const out = { docs: {} as Record<string, string>, removed: [] as string[] }
  if (!needle) return out
  for (const t of topic ? [topic] : TOPICS) {
    const current = docs[topicPath(t)]?.content
    if (!current) continue
    const lines = current.split('\n')
    const kept = lines.filter((line) => !(line.trim().startsWith('-') && line.replace(/\s+/g, ' ').toLowerCase().includes(needle)))
    if (kept.length === lines.length) continue
    out.docs[topicPath(t)] = kept.join('\n')
    out.removed.push(...lines.filter((line) => !kept.includes(line)).map((line) => line.trim().replace(/^-\s*/, '')))
  }
  return out
}

export function renderForPrompt(docs: Record<string, MemoryDoc>, maxChars = 24000): string {
  const parts = TOPICS.map((t) => docs[topicPath(t)]?.content.trim() ?? '').filter((c) => c.split('\n').length > 1)
  const text = parts.join('\n\n')
  if (text.length <= maxChars) return text
  const notes = docs[topicPath('notizen')]?.content.trim() ?? ''
  const rest = parts.filter((p) => p !== notes).join('\n\n')
  const room = maxChars - rest.length - 2
  return room > 200 ? `${rest}\n\n${notes.slice(-room)}` : rest.slice(0, maxChars)
}

export function importSections(docs: Record<string, MemoryDoc>, text: string): Record<string, string> {
  const out: Record<string, string> = {}
  let topic: Topic = 'notizen'
  const buckets: Record<Topic, string[]> = { profil: [], vorlieben: [], planung: [], lernen: [], arbeitsweise: [], notizen: [] }
  for (const line of text.split('\n')) {
    const heading = /^#{1,3}\s+(.+)$/.exec(line.trim())
    if (heading) {
      const name = heading[1].toLowerCase()
      const match = TOPICS.find((t) => name.includes(t))
      topic = match ?? (/(über mich|about|person)/.test(name) ? 'profil' : /(vorlieb|prefer|\bmag\b)/.test(name) ? 'vorlieben' : /(arbeit|work|projekt|project)/.test(name) ? 'arbeitsweise' : 'notizen')
      continue
    }
    if (line.trim()) buckets[topic].push(line.trim().startsWith('-') || line.trim().startsWith('*') ? line.trim().replace(/^\*/, '-') : `- ${line.trim()}`)
  }
  for (const t of TOPICS) {
    if (!buckets[t].length) continue
    const current = docs[topicPath(t)]?.content ?? defaultDoc(t)
    const merged = mergeLines(buckets[t].join('\n') + '\n', current)
    if (merged !== current) out[topicPath(t)] = merged
  }
  return out
}
