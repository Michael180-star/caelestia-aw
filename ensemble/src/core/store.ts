import { create } from 'zustand'
import type { Account, AccountUsage, CloudIds, Connector, Device, Job, MemoryDoc, Message, Output, Routine, Settings, Task, Thread } from './types'
import type { LocalStatus } from '../platform/types'
import { defaultSettings } from './defaults'

export interface PersistedState {
  settings: Settings
  accounts: Account[]
  usage: Record<string, AccountUsage>
  threads: Record<string, Thread>
  messages: Record<string, Message>
  tasks: Record<string, Task>
  routines: Record<string, Routine>
  outputs: Record<string, Output>
  memory: Record<string, MemoryDoc>
  connectors: Connector[]
  jobs: Record<string, Job>
  devices: Record<string, Device>
  cloud: CloudIds | null
  dirty: string[]
  synced: Record<string, SyncedRef>
  deviceId: string
  runsCheckedAt: number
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
  syncStatus: 'off' | 'idle' | 'syncing' | 'error'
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
  'memory',
  'connectors',
  'jobs',
  'devices',
  'cloud',
  'dirty',
  'synced',
  'deviceId',
  'runsCheckedAt',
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
    memory: {},
    connectors: [],
    jobs: {},
    devices: {},
    cloud: null,
    dirty: [],
    synced: {},
    deviceId: '',
    runsCheckedAt: 0,
    ready: false,
    live: {},
    secrets: {},
    syncStatus: 'off',
    localStatus: null,
  }
}

export const useEnsemble = create<State>(() => initialState())

export const store = {
  get: useEnsemble.getState,
  set: useEnsemble.setState,
  subscribe: useEnsemble.subscribe,
}
