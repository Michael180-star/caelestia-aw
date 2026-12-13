import { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { setMemoryDoc } from '../../core/actions'
import { defaultDoc, importSections, topicPath, TOPICS, type Topic } from '../../core/memory'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Section } from '../components/Form'
import { Page } from '../components/Page'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { ui } from '../state'

export function Memory() {
  const t = useT()
  const app = useApp()
  const docs = useEnsemble((s) => s.memory)
  const [importing, setImporting] = useState(false)

  const fromClaudeCode = async () => {
    try {
      const n = await app.importClaudeMemory()
      ui.toast(n ? t('memory.imported', { n }) : t('memory.nothingNew'))
    } catch (e) {
      ui.fail(e)
    }
  }

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(t('memory.exportPrompt'))
      ui.toast(t('memory.promptCopied'))
    } catch {
      ui.toast(t('common.copyFailed'))
    }
  }

  const reset = async () => {
    if (!(await ui.confirm(t('memory.resetConfirm'), t('memory.reset')))) return
    for (const topic of TOPICS) setMemoryDoc(topicPath(topic), defaultDoc(topic))
  }

  return (
    <Page title={t('screen.memory')} onBack={() => ui.set({ screen: null })}>
      <p className="page__intro">{t('memory.intro')}</p>
      {TOPICS.map((topic) => (
        <TopicEditor key={topic} topic={topic} content={docs[topicPath(topic)]?.content ?? defaultDoc(topic)} />
      ))}
      <Section title={t('memory.import')}>
        {app.platform.pc && (
          <button className="row-item row-item--action" onClick={() => void fromClaudeCode()}>
            {t('memory.fromClaudeCode')}
          </button>
        )}
        <button className="row-item row-item--action" onClick={() => setImporting(true)}>
          {t('memory.fromText')}
        </button>
        <button className="row-item row-item--action" onClick={() => void copyPrompt()}>
          {t('memory.copyPrompt')}
        </button>
      </Section>
      <button className="btn btn--ghost btn--danger btn--block" onClick={() => void reset()}>
        {t('memory.reset')}
      </button>
      <AnimatePresence>{importing && <ImportSheet onClose={() => setImporting(false)} />}</AnimatePresence>
    </Page>
  )
}

function TopicEditor({ topic, content }: { topic: Topic; content: string }) {
  const t = useT()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Section title={t(`memory.${topic}`)}>
      <textarea
        className="field field--area field--doc"
        rows={Math.min(14, Math.max(4, (draft ?? content).split('\n').length + 1))}
        value={draft ?? content}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== content) setMemoryDoc(topicPath(topic), draft)
          setDraft(null)
        }}
      />
    </Section>
  )
}

function ImportSheet({ onClose }: { onClose: () => void }) {
  const t = useT()
  const docs = useEnsemble((s) => s.memory)
  const [text, setText] = useState('')
  const apply = () => {
    const changed = importSections(docs, text)
    for (const [path, content] of Object.entries(changed)) setMemoryDoc(path, content)
    ui.toast(Object.keys(changed).length ? t('memory.imported', { n: Object.keys(changed).length }) : t('memory.nothingNew'))
    onClose()
  }
  return (
    <Sheet
      title={t('memory.fromText')}
      onClose={onClose}
      footer={
        <button className="btn btn--primary" disabled={!text.trim()} onClick={apply}>
          {t('memory.importAction')}
        </button>
      }
    >
      <p className="sheet__intro">{t('memory.fromTextHint')}</p>
      <textarea className="field field--area" rows={10} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
    </Sheet>
  )
}
