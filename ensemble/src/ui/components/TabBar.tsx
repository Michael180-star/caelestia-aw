import { motion } from 'motion/react'
import { useT } from '../../i18n'
import { ChatIcon, MakeIcon, TasksIcon } from '../icons'
import { ui, useUi, type Tab } from '../state'
import { useEnsemble } from '../../core/store'

const TABS: { id: Tab; Icon: typeof ChatIcon }[] = [
  { id: 'chat', Icon: ChatIcon },
  { id: 'tasks', Icon: TasksIcon },
  { id: 'make', Icon: MakeIcon },
]

export function TabBar() {
  const t = useT()
  const tab = useUi((s) => s.tab)
  const needs = useEnsemble((s) => Object.values(s.tasks).filter((x) => !x.deletedAt && x.status === 'needs-you').length)
  return (
    <nav className="tabbar" role="tablist">
      {TABS.map(({ id, Icon }) => (
        <button key={id} role="tab" aria-selected={tab === id} className={`tabbar__tab${tab === id ? ' is-active' : ''}`} onClick={() => ui.set({ tab: id })}>
          {tab === id && <motion.span layoutId="tab-pill" className="tabbar__pill" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
          <span className="tabbar__icon">
            <Icon size={28} />
            {id === 'tasks' && needs > 0 && <span className="tabbar__badge">{needs}</span>}
          </span>
          <span className="tabbar__label">{t(`tab.${id}`)}</span>
        </button>
      ))}
    </nav>
  )
}
