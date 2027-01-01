import type { ComponentType } from 'react'
import { AnimatePresence } from 'motion/react'
import { Learn } from '../learn/Learn'
import { useUi, type Screen } from '../state'
import { Accounts } from './Accounts'
import { Channels } from './Channels'
import { Connections } from './Connections'
import { Memory } from './Memory'
import { PhoneSetup } from './PhoneSetup'
import { Plan } from './Plan'
import { Routines } from './Routines'
import { Settings } from './Settings'
import { StreakPage } from './StreakPage'
import { SyncCloud } from './SyncCloud'
import { ThisPc } from './ThisPc'
import { Usage } from './Usage'

const SCREENS: Record<Exclude<Screen, 'day' | 'week'>, ComponentType> = {
  channels: Channels, routines: Routines, learn: Learn, streak: StreakPage, connections: Connections, memory: Memory, accounts: Accounts, usage: Usage, sync: SyncCloud, phone: PhoneSetup, settings: Settings, pc: ThisPc,
}

function shown(screen: Screen | null) {
  if (!screen) return null
  if (screen === 'day' || screen === 'week') return <Plan key="plan" view={screen} />
  const Current = SCREENS[screen]
  return <Current key={screen} />
}

export function ScreenHost() {
  const screen = useUi((s) => s.screen)
  return <AnimatePresence>{shown(screen)}</AnimatePresence>
}
