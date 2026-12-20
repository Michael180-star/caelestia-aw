import { Brain, Cable, Hash, Monitor, Plus, Repeat, Settings2, UserRound } from 'lucide-react'
import { MAIN_THREAD } from '../core/defaults'
import { useEnsemble } from '../core/store'
import { useT, type Key } from '../i18n'
import { useApp } from './context'
import { ui, useUi, type Screen } from './state'

const ITEMS: { screen: Screen; key: Key; Icon: typeof Hash; desktop?: boolean }[] = [
  { screen: 'routines', key: 'screen.routines', Icon: Repeat },
  { screen: 'connections', key: 'screen.connections', Icon: Cable },
  { screen: 'memory', key: 'screen.memory', Icon: Brain },
  { screen: 'accounts', key: 'screen.accounts', Icon: UserRound },
  { screen: 'settings', key: 'screen.settings', Icon: Settings2 },
  { screen: 'pc', key: 'screen.pc', Icon: Monitor, desktop: true },
]

export function Nav() {
  const t = useT()
  const app = useApp()
  const threads = useEnsemble((s) => s.threads)
  const sync = useEnsemble((s) => s.syncStatus)
  const cloud = useEnsemble((s) => s.repo !== null)
  const threadId = useUi((s) => s.threadId)
  const screen = useUi((s) => s.screen)
  const channels = Object.values(threads)
    .filter((th) => th.kind === 'channel' && !th.deletedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const openThread = (id: string) => ui.set({ threadId: id, tab: 'chat', screen: null, menu: false })

  return (
    <nav className="nav">
      <div className="nav__brand">Ensemble</div>
      <div className="nav__group">
        <button className={`nav__item${threadId === MAIN_THREAD && !screen ? ' is-active' : ''}`} onClick={() => openThread(MAIN_THREAD)}>
          <Hash size={18} /> {t('thread.main')}
        </button>
        {channels.map((c) => (
          <button key={c.id} className={`nav__item${threadId === c.id && !screen ? ' is-active' : ''}`} onClick={() => openThread(c.id)}>
            <Hash size={18} /> {c.title}
          </button>
        ))}
        <button className="nav__item nav__item--quiet" onClick={() => ui.set({ screen: 'channels', menu: false })}>
          <Plus size={18} /> {t('nav.channels')}
        </button>
      </div>
      <div className="nav__group">
        {ITEMS.filter((i) => !i.desktop || app.platform.kind === 'desktop').map(({ screen: id, key, Icon }) => (
          <button key={id} className={`nav__item${screen === id ? ' is-active' : ''}`} onClick={() => ui.set({ screen: id, menu: false })}>
            <Icon size={18} /> {t(key)}
          </button>
        ))}
      </div>
      <button className={`nav__sync nav__sync--${cloud ? sync : 'off'}`} onClick={() => ui.set({ screen: 'sync', menu: false })}>
        <span />
        {t(`sync.${cloud ? sync : 'off'}`)}
      </button>
    </nav>
  )
}
