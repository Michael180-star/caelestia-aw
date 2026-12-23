import { create } from 'zustand'
import { MAIN_THREAD } from '../core/defaults'

export type Tab = 'chat' | 'tasks' | 'make'
export type Screen = 'channels' | 'routines' | 'connections' | 'memory' | 'accounts' | 'sync' | 'settings' | 'pc'

interface Question {
  text: string
  action: string
  resolve: (ok: boolean) => void
}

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
  voice: boolean
  toast: { id: number; text: string } | null
  ask: Question | null
  signIn: { account: string | null; url: string | null; wrongCode: boolean } | null
  signInLater: string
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
  voice: false,
  toast: null,
  ask: null,
  signIn: null,
  signInLater: '',
}))

let toastTimer: ReturnType<typeof setTimeout> | undefined

export const ui = {
  set: useUi.setState,
  get: useUi.getState,
  compose(draft: string) {
    useUi.setState((s) => ({ tab: 'chat', screen: null, menu: false, draft, focus: s.focus + 1 }))
  },
  toast(text: string, ms = 3600) {
    clearTimeout(toastTimer)
    useUi.setState({ toast: { id: Date.now(), text } })
    toastTimer = setTimeout(() => useUi.setState({ toast: null }), ms)
  },
  fail(e: unknown) {
    ui.toast(e instanceof Error ? e.message : String(e))
  },
  confirm(text: string, action: string): Promise<boolean> {
    useUi.getState().ask?.resolve(false)
    return new Promise((resolve) => useUi.setState({ ask: { text, action, resolve } }))
  },
}
