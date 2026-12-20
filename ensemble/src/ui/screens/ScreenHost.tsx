import { AnimatePresence } from 'motion/react'
import { useUi } from '../state'
import { Accounts } from './Accounts'
import { Channels } from './Channels'
import { Connections } from './Connections'
import { Memory } from './Memory'
import { Routines } from './Routines'
import { Settings } from './Settings'
import { SyncCloud } from './SyncCloud'
import { ThisPc } from './ThisPc'

const SCREENS = { channels: Channels, routines: Routines, connections: Connections, memory: Memory, accounts: Accounts, sync: SyncCloud, settings: Settings, pc: ThisPc }

export function ScreenHost() {
  const screen = useUi((s) => s.screen)
  const Screen = screen ? SCREENS[screen] : null
  return <AnimatePresence>{Screen && <Screen key={screen} />}</AnimatePresence>
}
