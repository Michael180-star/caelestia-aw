import { create } from 'zustand'
import type { Account, AccountUsage, Connector, DayResult, Device, Feed, FeedId, FeedProblem, Job, MemoryDoc, Message, Output, PlanItem, PlanSeries, Routine, Settings, Spent, Task, Thread } from './types'
import type { ClaudeLogin, LocalStatus } from '../platform/types'
import { defaultSettings } from './defaults'
import type { Shelf } from './learn/material'
import type { Review } from './learn/recall'
import type { TeamsProblem } from './learn/teams'
import type { StudySet, StudySubject } from './learn/types'

export interface PersistedState {
  settings: Settings
  accounts: Account[]
  usage: Record<string, AccountUsage>
  threads: Record<string, Thread>
  messages: Record<string, Message>
  tasks: Record<string, Task>
  routines: Record<string, Routine>
  outputs: Record<string, Output>
  plan: Record<string, PlanItem>
  series: Record<string, PlanSeries>
  feeds: Record<string, Feed>
  streak: Record<string, DayResult>
  spent: Record<string, Spent>
  subjects: Record<string, StudySubject>
  sets: Record<string, StudySet>
  reviews: Record<string, Record<string, Review>>
  memory: Record<string, MemoryDoc>
  connectors: Connector[]
  jobs: Record<string, Job>
  devices: Record<string, Device>
  repo: RepoConfig | null
  cloudSeen: Record<string, CloudSeen>
  dirty: string[]
  synced: Record<string, SyncedRef>
  deviceId: string
  migrations: string[]
}

export type SyncProblem = 'token' | 'missing' | 'limit' | 'github' | 'network'

export interface RepoConfig {
  name: string
  branch: string
}

export interface CloudSeen {
  steps: Record<string, number>
  tools: Record<string, number>
  files: string[]
  results: string[]
}

export interface SyncedRef {
  id: string
  sha: string
  base?: string
}

export interface LiveRun {
  jobId: string
  text: string
  activity: string | null
}

export interface State extends PersistedState {
  ready: boolean
  live: Record<string, LiveRun>
  secrets: Record<string, boolean>
  logins: ClaudeLogin[]
  chatgpt: string[]
  feedStatus: Partial<Record<FeedId, FeedProblem | 'loading'>>
  shelves: Record<string, Shelf>
  shelfStatus: Record<string, TeamsProblem | 'loading'>
  syncStatus: 'off' | 'idle' | 'syncing' | 'error'
  syncError: SyncProblem | null
  localStatus: LocalStatus | null
}

export const PERSISTED_KEYS: (keyof PersistedState)[] = [
  'settings',
  'accounts',
  'usage',
  'threads',
  'messages',
  'tasks',
  'routines',
  'outputs',
  'plan',
  'series',
  'feeds',
  'streak',
  'spent',
  'subjects',
  'sets',
  'reviews',
  'memory',
  'connectors',
  'jobs',
  'devices',
  'repo',
  'cloudSeen',
  'dirty',
  'synced',
  'deviceId',
  'migrations',
]

export function initialState(): State {
  const language = typeof navigator !== 'undefined' && !navigator.language.startsWith('de') ? 'en' : 'de'
  return {
    settings: defaultSettings(language),
    accounts: [],
    usage: {},
    threads: {},
    messages: {},
    tasks: {},
    routines: {},
    outputs: {},
    plan: {},
    series: {},
    feeds: {},
    streak: {},
    spent: {},
    subjects: {},
    sets: {},
    reviews: {},
    memory: {},
    connectors: [],
    jobs: {},
    devices: {},
    repo: null,
    cloudSeen: {},
    dirty: [],
    synced: {},
    deviceId: '',
    migrations: [],
    ready: false,
    live: {},
    secrets: {},
    logins: [],
    chatgpt: [],
    feedStatus: {},
    shelves: {},
    shelfStatus: {},
    syncStatus: 'off',
    syncError: null,
    localStatus: null,
  }
}

export const useEnsemble = create<State>(() => initialState())

export const store = {
  get: useEnsemble.getState,
  set: useEnsemble.setState,
  subscribe: useEnsemble.subscribe,
}
