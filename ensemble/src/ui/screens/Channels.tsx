import { useState } from 'react'
import { Hash, Trash2 } from 'lucide-react'
import { createChannel, upsertThread } from '../../core/actions'
import { useEnsemble } from '../../core/store'
import type { Thread } from '../../core/types'
import { useT } from '../../i18n'
import { Section } from '../components/Form'
import { Page } from '../components/Page'
import { ui } from '../state'

export function Channels() {
  const t = useT()
  const threads = useEnsemble((s) => s.threads)
  const [title, setTitle] = useState('')
  const channels = Object.values(threads)
    .filter((th) => th.kind === 'channel' && !th.deletedAt)
    .sort((a, b) => a.createdAt - b.createdAt)

  const add = () => {
    const name = title.trim()
    if (!name) return
    const thread = createChannel(name)
    setTitle('')
    ui.set({ threadId: thread.id, tab: 'chat', screen: null })
  }

  const rename = (channel: Thread, value: string) => {
    const name = value.trim()
    if (name && name !== channel.title) upsertThread({ ...channel, title: name })
  }

  const remove = async (channel: Thread) => {
    if (await ui.confirm(t('channels.deleteConfirm', { title: channel.title }), t('common.delete'))) upsertThread({ ...channel, deletedAt: Date.now() })
  }

  return (
    <Page title={t('screen.channels')} onBack={() => ui.set({ screen: null })}>
      <p className="page__intro">{t('channels.intro')}</p>
      <div className="inline-form">
        <input className="field" value={title} placeholder={t('channels.placeholder')} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn btn--primary" disabled={!title.trim()} onClick={add}>
          {t('common.add')}
        </button>
      </div>
      {channels.length > 0 && (
        <Section>
          {channels.map((c) => (
            <div key={c.id} className="row-item">
              <Hash size={17} className="row-item__icon" />
              <input className="field field--bare" defaultValue={c.title} onBlur={(e) => rename(c, e.target.value)} />
              <button className="icon-btn" aria-label={t('common.delete')} onClick={() => void remove(c)}>
                <Trash2 size={17} />
              </button>
            </div>
          ))}
        </Section>
      )}
    </Page>
  )
}
