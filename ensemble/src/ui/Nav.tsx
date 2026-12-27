import { Fragment } from 'react'
import { Brain, Cable, CalendarCheck2, CalendarRange, GraduationCap, Hash, Monitor, Plus, Repeat, Settings2, UserRound } from 'lucide-react'
import { MAIN_THREAD } from '../core/defaults'
import { progressOn } from '../core/plan/view'
import { useEnsemble } from '../core/store'
import { dayKey } from '../core/time'
import { useT, type Key } from '../i18n'
import { useApp } from './context'
import { useNow, usePlan } from './hooks'
import { StreakCard } from './plan/StreakCard'
import { ui, useUi, type Screen } from './state'

const ITEMS: { screen: Screen; key: Key; Icon: typeof Hash; desktop?: boolean }[] = [
  { screen: 'routines', key: 'screen.routines', Icon: Repeat },
  { screen: 'day', key: 'screen.day', Icon: CalendarCheck2 },
  { screen: 'week', key: 'screen.week', Icon: CalendarRange },
  { screen: 'learn', key: 'screen.learn', Icon: GraduationCap },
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

  const today = progressOn(usePlan(), dayKey(useNow()))
  const left = today.total - today.done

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
        <button className="nav__item nav__item--quiet" onClick={() => ui.set({ screen: 'channels', back: null, menu: false })}>
          <Plus size={18} /> {t('nav.channels')}
        </button>
      </div>
      <div className="nav__group">
        {ITEMS.filter((i) => !i.desktop || app.platform.kind === 'desktop').map(({ screen: id, key, Icon }) => (
          <Fragment key={id}>
            <button className={`nav__item${screen === id ? ' is-active' : ''}`} onClick={() => ui.set({ screen: id, back: null, menu: false, planDay: null, learn: null })}>
              <Icon size={18} /> {t(key)}
              {id === 'day' && left > 0 && <span className="nav__count">{left}</span>}
            </button>
            {id === 'learn' && <StreakCard />}
          </Fragment>
        ))}
      </div>
      <button className={`nav__sync nav__sync--${cloud ? sync : 'off'}`} onClick={() => ui.set({ screen: 'sync', back: null, menu: false })}>
        <span />
        {t(`sync.${cloud ? sync : 'off'}`)}
      </button>
    </nav>
  )
}
