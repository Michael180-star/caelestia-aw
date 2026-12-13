import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { MenuIcon } from '../icons'
import { ui, useUi } from '../state'
import { Orb, useOrbState } from './Orb'

export function Header() {
  const t = useT()
  const name = useEnsemble((s) => s.settings.name)
  const listening = useUi((s) => s.listening)
  const state = useOrbState(listening)
  const onOrb = () => (state === 'needs' ? ui.set({ tab: 'tasks' }) : ui.compose(ui.get().draft))
  return (
    <header className="header">
      <button className="round" onClick={() => ui.set({ menu: true })} aria-label={t('menu.open')}>
        <MenuIcon />
      </button>
      <Orb state={state} onClick={onOrb} />
      <button className="round avatar" onClick={() => ui.set({ screen: 'settings' })} aria-label={t('screen.settings')}>
        {(name.trim()[0] ?? 'E').toUpperCase()}
      </button>
    </header>
  )
}
