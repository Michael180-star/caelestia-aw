import type { Gear } from './cloud/protocol'
import type { SessionMark } from './session'

export type Engine = 'local' | 'cloud'
export type AccountKind = 'subscription' | 'api' | 'chatgpt'
export type WorkWhere = 'auto' | 'pc' | 'cloud'
export type Distribution = 'subscriptions-first' | 'balanced' | 'ordered'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export type PermissionLevel = 'auto' | 'ask-risky' | 'ask-always' | 'full'

export interface AccountCloud {
  routineId?: string
  startsPerDay?: number
  testedAt?: number
}

export interface Account {
  id: string
  name: string
  kind: AccountKind
  enabled: boolean
  order: number
  share: number
  weeklyReservePct: number
  dailyBudgetUsd: number | null
  monthlyBudgetUsd: number | null
  email?: string
  org?: string
  existingLogin: boolean
  device?: string
  fingerprint?: string
  cloud?: AccountCloud
  createdAt: number
  updatedAt: number
  deletedAt?: number
}

export interface LimitWindow {
  utilization: number
  resetsAt: number | null
}

export interface Spend {
  day: string
  dayUsd: number
  month: string
  monthUsd: number
}

export interface TokenUse {
  input: number
  cacheRead: number
  cacheWrite: number
  output: number
  calls: number
}

export interface Spent extends TokenUse {
  id: string
  kind: JobKind
  of: string
  at: number
  updatedAt: number
}

export interface AccountUsage {
  fiveHour: LimitWindow | null
  weekly: LimitWindow | null
  blockedUntil: number | null
  spend: Record<string, Spend>
  checkedAt: number | null
  error: string | null
  errorUntil?: number
  errors?: number
  cloudBlockedUntil?: number | null
  cloudError?: string | null
  cloudCheckedAt?: number
  cloudStarts?: Record<string, { day: string; count: number }>
}

type BlockReason = 'disabled' | 'no-secret' | 'login' | 'account' | 'engine' | 'limit' | 'weekly-reserve' | 'daily-budget' | 'monthly-budget' | 'no-cloud' | 'cloud-starts'

export interface Availability {
  ok: boolean
  reason: BlockReason | null
  until: number | null
}

export interface RateLimitInfo {
  status: 'allowed' | 'allowed_warning' | 'rejected'
  window: 'five_hour' | 'weekly' | 'other'
  utilization: number | null
  resetsAt: number | null
}

export interface UsageWindowSnapshot {
  utilization: number | null
  resets_at: string | null
}

export interface UsageSnapshot {
  five_hour?: UsageWindowSnapshot | null
  seven_day?: UsageWindowSnapshot | null
  seven_day_opus?: UsageWindowSnapshot | null
  seven_day_sonnet?: UsageWindowSnapshot | null
}

export type TaskStatus = 'queued' | 'running' | 'needs-you' | 'waiting' | 'done' | 'failed' | 'saved' | 'cancelled'

export interface Activity {
  id: string
  label: string
  detail?: string
  status: 'running' | 'done' | 'error'
  at: number
}

export interface Approval {
  id: string
  tool: string
  label: string
  target: string
  detail: string
  state: 'pending' | 'allowed' | 'denied'
}

export interface Attachment {
  id: string
  name: string
  type: string
  size: number
}

type MessageKind = 'brief' | 'checkin' | 'task-update' | 'question' | 'limit' | 'approval' | 'error'

export interface Message {
  id: string
  threadId: string
  role: 'user' | 'assistant' | 'event'
  text: string
  createdAt: number
  updatedAt: number
  kind?: MessageKind
  taskRefs?: string[]
  activity?: Activity[]
  approval?: Approval
  jobId?: string
  pending?: boolean
  accountId?: string
  voice?: boolean
  files?: Attachment[]
  deletedAt?: number
}

export interface ThreadSession {
  sessionId: string
  accountId: string
  seenAt: number
  mark?: SessionMark
}

export interface Thread {
  id: string
  kind: 'main' | 'channel'
  title: string
  createdAt: number
  updatedAt: number
  sessions: Partial<Record<Engine, ThreadSession>>
  deletedAt?: number
}

export type OutputKind = 'document' | 'sheet' | 'deck' | 'site' | 'code' | 'image' | 'other'

export interface Output {
  id: string
  name: string
  kind: OutputKind
  where: { type: 'local'; path: string; device: string } | { type: 'repo'; path: string }
  createdAt: number
  updatedAt: number
  taskId?: string
}

export interface Task {
  id: string
  title: string
  goal: string
  status: TaskStatus
  threadId: string
  createdAt: number
  updatedAt: number
  finishedAt?: number
  routineId?: string
  summary?: string
  costUsd: number
  steps: Activity[]
  waitUntil?: number | null
  session?: { engine: Engine; sessionId: string; accountId: string; url?: string; mark?: SessionMark }
  startedAt?: number
  cancelledAt?: number
  files?: Attachment[]
  learn?: string
  links?: boolean
  deletedAt?: number
}

export type Schedule =
  | { type: 'daily'; time: string; days: number[] }
  | { type: 'interval'; everyHours: number; from: string; to: string; days: number[] }
  | { type: 'once'; at: number }

export type Builtin = 'brief' | 'checkin' | 'week'

export interface Routine {
  id: string
  title: string
  prompt: string
  schedule: Schedule
  runOn: 'auto' | 'pc' | 'cloud'
  enabled: boolean
  builtin?: Builtin
  threadId: string
  lastRunAt: number | null
  links?: boolean
  createdAt: number
  updatedAt: number
  deletedAt?: number
}

export type DayPart = 'morning' | 'afternoon' | 'evening'
export type PlanKind = 'todo' | 'study' | 'test'
export type DayResult = 'kept' | 'missed'

interface PlanBase {
  id: string
  title: string
  note?: string
  part: DayPart | null
  time: string | null
  minutes: number | null
  kind: PlanKind
  fixed: boolean
  by: 'me' | 'claude' | 'auto'
  createdAt: number
  updatedAt: number
  deletedAt?: number
}

export interface PlanItem extends PlanBase {
  day: string | null
  doneAt: number | null
  tickAt?: number
  slips?: string[]
  series?: string
  exam?: string
  examDay?: string
}

export interface PlanSeries extends PlanBase {
  days: number[]
  from: string
  until?: string
}

export type FeedProblem = 'login' | 'locked' | 'school' | 'many' | 'denied' | 'busy' | 'offline' | 'broken' | 'link'

export interface FeedEvent {
  id: string
  day: string
  from: string
  to: string
  title: string
  place?: string
  note?: string
  state: 'normal' | 'cancelled' | 'changed' | 'extra'
  kind: 'lesson' | 'event' | 'exam'
}

export type FeedId = 'untis' | 'calendar'

export interface Feed {
  id: FeedId
  name: string
  events: FeedEvent[]
  holidays: { name: string; from: string; to: string }[]
  fetchedAt: number
  off?: boolean
}

export interface MemoryDoc {
  path: string
  content: string
  updatedAt: number
}

export type JobKind = 'chat' | 'task' | 'routine'
export type JobState = 'pending' | 'running' | 'waiting' | 'done' | 'failed'

export interface Job {
  id: string
  kind: JobKind
  threadId: string
  taskId?: string
  routineId?: string
  prompt: string
  notes?: string
  state: JobState
  waitUntil: number | null
  engine?: Engine
  accountId?: string
  sessionId?: string
  checkpoint?: string
  attempts: number
  origin: string
  target?: 'pc'
  pin?: 'pc' | 'cloud'
  handedOver?: boolean
  holder?: string
  phase?: 'verify' | 'verifying'
  cloud?: { run: string; account: string; url?: string; redo?: number }
  links?: boolean
  whole?: boolean
  again?: boolean
  voice?: boolean
  createdAt: number
  updatedAt: number
  error?: string
}

export interface Connector {
  id: string
  name: string
  enabled: boolean
  transport: 'http' | 'sse' | 'stdio'
  url?: string
  command?: string
  args?: string[]
  source: 'ensemble' | 'claude-code' | 'claude-desktop'
}

export interface ToolSpec {
  name: string
  description: string
  input: Record<string, { type: 'string' | 'number' | 'boolean'; description: string; enum?: string[]; optional?: boolean }>
}

export interface ToolCall {
  name: string
  input: Record<string, unknown>
  threadId: string
  taskId?: string
}

export type RunEvent =
  | { type: 'session'; sessionId: string; url?: string | null }
  | { type: 'checkpoint'; checkpoint: string }
  | { type: 'text'; text: string; delta?: boolean }
  | { type: 'activity'; activity: Activity }
  | { type: 'approval'; approval: Approval }
  | { type: 'output'; output: Omit<Output, 'id' | 'createdAt' | 'updatedAt'> }
  | { type: 'budget' }
  | { type: 'cost'; usd: number }
  | { type: 'tokens'; use: TokenUse; size: number; gear?: Gear }
  | { type: 'rate-limit'; info: RateLimitInfo }
  | { type: 'limit-hit'; resetsAt: number | null; account?: string }
  | { type: 'usage'; account: string; snapshot: UsageSnapshot }
  | { type: 'executor-lost'; account: string; error: string }
  | { type: 'done'; text: string }
  | { type: 'error'; message: string; account?: string }

export interface Device {
  id: string
  name: string
  kind: 'desktop' | 'android' | 'web'
  seenAt: number
  freeSubscription: boolean
  version?: string
}

export type NotifyKind = 'needs-you' | 'done' | 'plan' | 'brief' | 'checkin' | 'limit' | 'material'
export type Theme = 'dark' | 'light' | 'system'
export type MotionLevel = 'full' | 'reduced' | 'off'
export type MascotFrequency = 'off' | 'rare' | 'sometimes' | 'often'

export interface Settings {
  language: 'de' | 'en'
  name: string
  address: 'du' | 'sie'
  autostart: boolean
  keepInTray: boolean
  theme: Theme
  accent: string
  chatFont: 'sans' | 'serif' | 'system' | 'custom'
  customFont: string
  fontScale: number
  compact: boolean
  motion: MotionLevel
  mascots: MascotFrequency
  model: string
  chatModel: string
  taskEffort: Effort
  instructions: string
  tone: 'warm' | 'neutral' | 'terse'
  length: 'short' | 'normal' | 'long'
  proactivity: 'reserved' | 'normal' | 'active'
  quietFrom: string
  quietTo: string
  pauseAll: boolean
  permission: PermissionLevel
  rules: string[]
  folders: string[]
  plugins: string[]
  terminal: boolean
  webTools: boolean
  screen: boolean
  browser: boolean
  browserVisible: boolean
  distribution: Distribution
  workWhere: WorkWhere
  verifyTasks: boolean
  cloudOpenMin: number
  thrifty: boolean
  executor: boolean
  executorFallback: 'claude' | 'wait'
  standIn: boolean
  voiceHandsFree: boolean
  voiceReadReplies: boolean
  voiceRate: number
  voiceName: string
  voiceSystem: boolean
  taskBudgetUsd: number
  routineBudgetUsd: number
  notify: Record<NotifyKind, boolean>
  planStudy: boolean
  planRemindAt: string
  dismissed: string[]
  outfit: number | null
  cheered: string
  reminded: string
  timezone: string
  onboarded: boolean
  updatedAt: number
}
