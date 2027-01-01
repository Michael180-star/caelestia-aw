import { create } from 'zustand'
import { MAIN_THREAD } from '../core/defaults'
import { store } from '../core/store'
import type { Attachment } from '../core/types'
import { translate } from '../i18n'
import { plainError } from './errors'
import type { TeamsPick } from '../platform/types'
import type { Session } from './learn/session'
import type { Cheer } from './plan/cheer'

export type Tab = 'chat' | 'tasks' | 'make'
export type Screen = 'channels' | 'routines' | 'day' | 'week' | 'learn' | 'streak' | 'connections' | 'memory' | 'accounts' | 'usage' | 'sync' | 'phone' | 'settings' | 'pc'

export interface Topic {
  subject?: string
  topic?: string
}

export type LearnPlace = { type: 'subject' | 'set'; id: string } | { type: 'guide' }

interface Question {
  text: string
  action: string
  resolve: (ok: boolean) => void
}

export interface ToastAction {
  label: string
  run: () => void
}

export interface Draft {
  text: string
  files: Attachment[]
  loading: string[]
}

export const CHAT = 'chat'
export const NEW = 'new'
export const PLAN = 'plan'
export const LEARN = 'learn'
export const BLANK: Draft = { text: '', files: [], loading: [] }

export interface UiState {
  tab: Tab
  screen: Screen | null
  back: Screen | null
  menu: boolean
  taskId: string | null
  newTask: boolean
  threadId: string
  drafts: Record<string, Draft>
  focus: number
  camera: string | null
  viewer: Attachment | null
  dictation: { key: string; mic: boolean; writing: boolean } | null
  dictateSetup: string | null
  voice: boolean
  toast: { id: number; text: string; action?: ToastAction } | null
  ask: Question | null
  signIn: { account: string | null; url: string | null; wrongCode: boolean } | null
  signInLater: string
  planDay: string | null
  planJob: string | null
  cheer: Cheer | null
  learn: LearnPlace | null
  study: Session | null
  newTopic: Topic | null
  folder: { id: string; add?: boolean } | null
  linking: TeamsPick | null
  settingUp: boolean
}

export const useUi = create<UiState>(() => ({
  tab: 'chat',
  screen: null,
  back: null,
  menu: false,
  taskId: null,
  newTask: false,
  threadId: MAIN_THREAD,
  drafts: {},
  focus: 0,
  camera: null,
  viewer: null,
  dictation: null,
  dictateSetup: null,
  voice: false,
  toast: null,
  ask: null,
  signIn: null,
  signInLater: '',
  planDay: null,
  planJob: null,
  cheer: null,
  learn: null,
  study: null,
  newTopic: null,
  folder: null,
  linking: null,
  settingUp: false,
}))

export const useDraft = (key: string) => useUi((s) => s.drafts[key] ?? BLANK)

let toastTimer: ReturnType<typeof setTimeout> | undefined

export const ui = {
  set: useUi.setState,
  get: useUi.getState,
  draft: (key: string) => useUi.getState().drafts[key] ?? BLANK,
  edit(key: string, patch: Partial<Draft>) {
    useUi.setState((s) => ({ drafts: { ...s.drafts, [key]: { ...(s.drafts[key] ?? BLANK), ...patch } } }))
  },
  compose(text?: string) {
    if (text !== undefined) ui.edit(CHAT, { text })
    useUi.setState((s) => ({ tab: 'chat', screen: null, menu: false, focus: s.focus + 1 }))
  },
  openTask(draft: Partial<Draft> = {}) {
    useUi.setState((s) => ({ newTask: true, drafts: { ...s.drafts, [NEW]: { ...BLANK, ...draft } } }))
  },
  openTopic(topic: Topic = {}) {
    useUi.setState((s) => ({ newTopic: topic, drafts: { ...s.drafts, [LEARN]: { ...BLANK, text: topic.topic ?? '' } } }))
  },
  openSet(id: string) {
    useUi.setState((s) => ({ screen: 'learn', back: s.screen === 'learn' ? s.back : s.screen, learn: { type: 'set', id }, menu: false, taskId: null }))
  },
  openSubject(id: string) {
    useUi.setState((s) => ({ screen: 'learn', back: s.screen === 'learn' ? s.back : s.screen, learn: { type: 'subject', id }, menu: false }))
  },
  follow(tag: string) {
    if (tag === 'plan') useUi.setState({ screen: 'day', planDay: null, menu: false })
    else if (tag.startsWith('login-')) useUi.setState({ screen: 'accounts', menu: false })
    else if (tag.startsWith('learn-')) useUi.setState({ screen: 'learn', learn: { type: 'subject', id: tag.slice('learn-'.length) }, menu: false })
  },
  toast(text: string, more: number | ToastAction = 3600) {
    clearTimeout(toastTimer)
    const close = () => useUi.setState({ toast: null })
    const offer = typeof more === 'number' ? undefined : more
    const act = () => {
      close()
      offer?.run()
    }
    useUi.setState({ toast: { id: Date.now(), text, ...(offer ? { action: { label: offer.label, run: act } } : {}) } })
    toastTimer = setTimeout(close, typeof more === 'number' ? more : 7000)
  },
  fail(e: unknown) {
    ui.toast(plainError((key, vars) => translate(store.get().settings.language, key, vars), e))
  },
  confirm(text: string, action: string): Promise<boolean> {
    useUi.getState().ask?.resolve(false)
    return new Promise((resolve) => useUi.setState({ ask: { text, action, resolve } }))
  },
}
