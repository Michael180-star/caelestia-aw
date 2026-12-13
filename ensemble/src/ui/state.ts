import { create } from 'zustand'
import { MAIN_THREAD } from '../core/defaults'

export type Tab = 'chat' | 'tasks' | 'make'
export type Screen = 'channels' | 'routines' | 'connections' | 'memory' | 'accounts' | 'settings' | 'pc'

interface UiState {
  tab: Tab
  screen: Screen | null
  menu: boolean
  taskId: string | null
  newTask: string | null
  threadId: string
  draft: string
  focus: number
  listening: boolean
  toast: { id: number; text: string } | null
}

export const useUi = create<UiState>(() => ({
  tab: 'chat',
  screen: null,
  menu: false,
  taskId: null,
  newTask: null,
  threadId: MAIN_THREAD,
  draft: '',
  focus: 0,
  listening: false,
  toast: null,
}))

let toastTimer: ReturnType<typeof setTimeout> | undefined

export const ui = {
  set: useUi.setState,
  get: useUi.getState,
  compose(draft: string) {
    useUi.setState((s) => ({ tab: 'chat', screen: null, menu: false, draft, focus: s.focus + 1 }))
  },
  toast(text: string) {
    clearTimeout(toastTimer)
    useUi.setState({ toast: { id: Date.now(), text } })
    toastTimer = setTimeout(() => useUi.setState({ toast: null }), 3600)
  },
}
