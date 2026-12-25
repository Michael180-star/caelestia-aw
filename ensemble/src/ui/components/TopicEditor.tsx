import { useState } from 'react'
import { setMemoryDoc } from '../../core/actions'
import { bodyOf, topicPath, withBody, type Topic } from '../../core/memory'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Section } from './Form'

export function TopicEditor({ topic, title, note, example }: { topic: Topic; title?: string; note?: string; example?: string }) {
  const t = useT()
  const content = useEnsemble((s) => s.memory[topicPath(topic)]?.content) ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const body = bodyOf(content)
  return (
    <Section title={title ?? t(`memory.${topic}`)} note={note}>
      <textarea
        className="field field--area field--doc"
        aria-label={title ?? t(`memory.${topic}`)}
        rows={Math.min(14, Math.max(3, (draft ?? body).split('\n').length + 1))}
        placeholder={example}
        value={draft ?? body}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== body) setMemoryDoc(topicPath(topic), withBody(topic, content, draft))
          setDraft(null)
        }}
      />
    </Section>
  )
}
