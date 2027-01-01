import { builtinPrompt } from './prompts'
import type { Builtin, Routine, Settings, Thread } from './types'
import { ALL_DAYS, WEEKDAYS } from './schedule'

export const MAIN_THREAD = 'main'
export const MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2'] as const
const DEFAULT_MODEL = 'claude-opus-5-6'
const CHAT_MODEL = 'claude-sonnet-5-6'
const SUCCESSORS = new Map([
  ['claude-opus-5-5', 'claude-opus-5-6'],
  ['claude-sonnet-5-5', 'claude-sonnet-5-6'],
])

export const REMIND_AT = '19:00'
export const NOTIFY: Settings['notify'] = { 'needs-you': true, done: true, plan: true, brief: true, checkin: false, limit: true, material: true }

export const currentModel = (id: string) => SUCCESSORS.get(id) ?? id

export function defaultSettings(language: Settings['language']): Settings {
  return {
    language,
    name: '',
    address: 'du',
    autostart: true,
    keepInTray: true,
    theme: 'dark',
    accent: '#D97757',
    chatFont: 'sans',
    customFont: '',
    fontScale: 1,
    compact: false,
    motion: 'full',
    mascots: 'sometimes',
    model: DEFAULT_MODEL,
    chatModel: CHAT_MODEL,
    taskEffort: 'medium',
    instructions: '',
    tone: 'warm',
    length: 'normal',
    proactivity: 'normal',
    quietFrom: '22:00',
    quietTo: '07:00',
    pauseAll: false,
    permission: 'auto',
    rules: [],
    folders: [],
    plugins: [],
    terminal: true,
    webTools: true,
    screen: true,
    browser: true,
    browserVisible: false,
    distribution: 'subscriptions-first',
    workWhere: 'auto',
    verifyTasks: true,
    cloudOpenMin: 45,
    thrifty: true,
    executor: true,
    executorFallback: 'claude',
    standIn: true,
    voiceHandsFree: true,
    voiceReadReplies: false,
    voiceRate: 1,
    voiceName: '',
    voiceSystem: false,
    taskBudgetUsd: 5,
    routineBudgetUsd: 2,
    notify: { ...NOTIFY },
    planStudy: true,
    planRemindAt: REMIND_AT,
    dismissed: [],
    outfit: null,
    cheered: '',
    reminded: '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Vienna',
    onboarded: false,
    updatedAt: 0,
  }
}

export function mainThread(now: number, title: string): Thread {
  return { id: MAIN_THREAD, kind: 'main', title, createdAt: now, updatedAt: now, sessions: {} }
}

export function builtinRoutines(now: number, titles: Record<Builtin, string>): Routine[] {
  const base = { prompt: '', runOn: 'auto' as const, threadId: MAIN_THREAD, lastRunAt: null, createdAt: now, updatedAt: now }
  return [
    { ...base, id: 'brief', builtin: 'brief', enabled: true, title: titles.brief, schedule: { type: 'daily', time: '07:30', days: WEEKDAYS } },
    { ...base, id: 'checkin', builtin: 'checkin', enabled: false, title: titles.checkin, schedule: { type: 'interval', everyHours: 3, from: '10:00', to: '19:00', days: ALL_DAYS } },
    { ...base, id: 'week', builtin: 'week', enabled: false, title: titles.week, prompt: builtinPrompt('week', ''), schedule: { type: 'daily', time: '18:00', days: [0] } },
  ]
}
