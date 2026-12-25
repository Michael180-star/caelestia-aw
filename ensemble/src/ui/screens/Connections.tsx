import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { FolderPlus, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { patchSettings, removeConnector, upsertConnector } from '../../core/actions'
import { uid } from '../../core/ids'
import { useEnsemble } from '../../core/store'
import type { Connector, FeedId } from '../../core/types'
import type { OwnPlugin } from '../../platform/types'
import { useT } from '../../i18n'
import { Field, Row, Section, Segmented, Toggle } from '../components/Form'
import { Page } from '../components/Page'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { SourceRows } from '../plan/PlanSettings'
import { SourceSetup } from '../plan/SourceSetup'
import { ui } from '../state'

const describe = (c: Connector) => (c.transport === 'stdio' ? [c.command, ...(c.args ?? [])].filter(Boolean).join(' ') : (c.url ?? ''))

export function Connections() {
  const t = useT()
  const app = useApp()
  const connectors = useEnsemble((s) => s.connectors)
  const plugins = useEnsemble((s) => s.settings.plugins)
  const [adding, setAdding] = useState(false)
  const [source, setSource] = useState<FeedId | null>(null)
  const [own, setOwn] = useState<OwnPlugin[]>([])
  const pc = app.platform.pc
  const loadOwn = useCallback(() => void pc?.ownPlugins().then(setOwn, ui.fail), [pc])

  useEffect(loadOwn, [loadOwn])
  const bySource = (source: Connector['source']) => connectors.filter((c) => c.source === source)

  const addPlugin = async () => {
    const folder = await pc?.pickFolder()
    if (folder && !plugins.includes(folder)) patchSettings({ plugins: [...plugins, folder] })
  }

  const trash = async (path: string) => {
    try {
      await pc?.trashPlugin(path)
      if (plugins.includes(path)) patchSettings({ plugins: plugins.filter((x) => x !== path) })
      ui.toast(t('connections.trashed'))
      loadOwn()
    } catch (e) {
      ui.fail(e)
    }
  }

  const list = (items: Connector[], removable: boolean) =>
    items.map((c) => (
      <Row key={c.id} label={c.name} hint={describe(c)}>
        {removable && (
          <button className="icon-btn" aria-label={t('common.delete')} onClick={() => removeConnector(c.id)}>
            <Trash2 size={17} />
          </button>
        )}
        <Toggle on={c.enabled} onChange={(enabled) => upsertConnector({ ...c, enabled })} />
      </Row>
    ))

  return (
    <Page
      title={t('screen.connections')}
      onBack={() => ui.set({ screen: null })}
      action={
        pc && (
          <button className="round round--small" aria-label={t('connections.rescan')} onClick={() => void app.refreshConnectors().then(() => ui.toast(t('connections.rescanned')), ui.fail)}>
            <RefreshCw size={18} />
          </button>
        )
      }
    >
      <p className="page__intro">{pc ? t('connections.intro') : t('connections.introPhone')}</p>
      <Section title={t('connections.own')}>
        {list(bySource('ensemble'), true)}
        <button className="row-item row-item--action row-item--add" onClick={() => setAdding(true)}>
          <Plus size={18} /> {t('connections.add')}
        </button>
      </Section>
      <SourceRows onOpen={setSource} />
      {pc && bySource('claude-desktop').length > 0 && <Section title={t('connections.desktop')}>{list(bySource('claude-desktop'), false)}</Section>}
      {pc && bySource('claude-code').length > 0 && (
        <Section title={t('connections.code')} note={t('connections.codeNote')}>
          {bySource('claude-code').map((c) => (
            <Row key={c.id} label={c.name} hint={describe(c)} />
          ))}
        </Section>
      )}
      {pc && (
        <Section title={t('connections.plugins')} note={t('connections.pluginsNote')}>
          {own.map((p) => {
            const allowed = p.skillsOnly || plugins.includes(p.path)
            return (
              <Row key={p.path} label={p.name} hint={t(allowed ? 'connections.builtByClaude' : 'connections.waiting')}>
                {!allowed && (
                  <button className="btn btn--ghost btn--small" onClick={() => patchSettings({ plugins: [...plugins, p.path] })}>
                    {t('approval.allow')}
                  </button>
                )}
                <button className="icon-btn" aria-label={t('common.delete')} onClick={() => void trash(p.path)}>
                  <Trash2 size={17} />
                </button>
              </Row>
            )
          })}
          {plugins.filter((p) => !own.some((o) => o.path === p)).map((p) => (
            <Row key={p} label={p.split(/[\\/]/).pop() ?? p} hint={p}>
              <button className="icon-btn" aria-label={t('common.delete')} onClick={() => patchSettings({ plugins: plugins.filter((x) => x !== p) })}>
                <Trash2 size={17} />
              </button>
            </Row>
          ))}
          <button className="row-item row-item--action row-item--add" onClick={() => void addPlugin()}>
            <FolderPlus size={18} /> {t('connections.addPlugin')}
          </button>
        </Section>
      )}
      <AnimatePresence>
        {adding && <AddConnector key="add" onClose={() => setAdding(false)} local={!!pc} />}
        {source && <SourceSetup key={source} id={source} onClose={() => setSource(null)} />}
      </AnimatePresence>
    </Page>
  )
}

function AddConnector({ onClose, local }: { onClose: () => void; local: boolean }) {
  const t = useT()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'remote' | 'local'>('remote')
  const [target, setTarget] = useState('')
  const clean = name.trim().replace(/[^\w-]+/g, '-')
  const valid = clean && (kind === 'remote' ? /^https:\/\/\S+$/.test(target.trim()) : target.trim())

  const save = () => {
    const [command, ...args] = target.trim().split(/\s+/)
    upsertConnector(
      kind === 'remote'
        ? { id: uid('mcp'), name: clean, enabled: true, source: 'ensemble', transport: target.includes('/sse') ? 'sse' : 'http', url: target.trim() }
        : { id: uid('mcp'), name: clean, enabled: true, source: 'ensemble', transport: 'stdio', command, args },
    )
    onClose()
  }

  return (
    <Sheet
      title={t('connections.add')}
      onClose={onClose}
      footer={
        <button className="btn btn--primary" disabled={!valid} onClick={save}>
          {t('common.add')}
        </button>
      }
    >
      <Field label={t('connections.name')}>
        <input className="field" autoFocus value={name} placeholder="github" onChange={(e) => setName(e.target.value)} />
      </Field>
      {local && (
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'remote', label: t('connections.remote') },
            { value: 'local', label: t('connections.local') },
          ]}
        />
      )}
      <Field label={kind === 'remote' ? t('connections.url') : t('connections.command')}>
        <input className="field field--mono" value={target} placeholder={kind === 'remote' ? 'https://…/mcp' : 'npx -y @modelcontextprotocol/server-filesystem ~/Dokumente'} onChange={(e) => setTarget(e.target.value)} />
      </Field>
    </Sheet>
  )
}
