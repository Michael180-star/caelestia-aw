# Ensemble Phase 1 (Grundsatz) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Duet-style proactive agent app ("Ensemble") for Linux/Windows desktop and Android that pools several Claude subscriptions and API keys, runs locally through the Claude Agent SDK and in the cloud through Managed Agents, and syncs between devices without a server.

**Architecture:** One React/TypeScript codebase. The renderer holds the core (state, account pool, runner, scheduler, cloud engine, sync) on both platforms; a thin `Platform` interface supplies CORS-free HTTP, secrets, notifications and, on desktop, the local engine that runs in the Electron main process. Managed Agents memory stores hold the unified memory and the sync documents.

**Tech Stack:** React 19, Vite 8, TypeScript, zustand 5, motion 15, lucide-react, react-markdown + remark-gfm, idb-keyval, Vitest 5; Electron 45 + electron-builder 26 + esbuild; Capacitor 9 (Android) with local-notifications, preferences, app, keyboard, status-bar, haptics, background-runner 4, speech-recognition, secure-storage; @anthropic-ai/sdk 1.20 (Managed Agents, memory stores); @anthropic-ai/claude-agent-sdk 0.3.346 (local engine).

**Spec:** `ensemble/docs/specs/2026-12-12-ensemble-design.md`

## Global Constraints

- App lives in `ensemble/` of the repo; nothing outside except `.github/workflows/ensemble.yml`.
- Name "Ensemble"; never ship Anthropic logos, the name "Claude Duet", Anthropic fonts or Anthropic's mascot.
- Default model `claude-opus-5-5`; selectable `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`. Effort levels `low|medium|high|xhigh|max`; UI calls `max` "Ultra". Default effort `high`.
- Subscriptions run only through the Claude Agent SDK (official Claude Code binary). Never call the Messages API with a subscription token.
- 5-hour limit: not configurable; pause until reset, then continue automatically unless the weekly reserve is reached.
- Weekly reserve per subscription account, default 10 %, range 0–90 %.
- API budgets per key: daily and monthly in USD, `null` = unlimited.
- Default permission mode `auto` (local) and permission policy `auto` (cloud). Never offered: trading securities, moving money between accounts, accessing other people's accounts.
- Dark Claude palette by default: bg `#262624`, surface `#30302E`, deep `#1F1E1D`, text `#FAF9F5`, muted `#A6A39B`, coral `#D97757`. Light palette available.
- UI copy in German by default, English switchable; code identifiers in English; comments only where a line would otherwise mislead.
- Secrets (API keys, OAuth tokens) only in the platform secret store, never in synced documents, memory or logs.

## Review Focus

1. **App restarted while a job waits for a limit reset or runs** → after restart the job resumes on its own at the reset time (local runs resume the same Claude Code session). Test: `runner.test.ts › resumes persisted waiting jobs after restart`.
2. **Every account blocked at once** (5-hour limit on all subscriptions, API budget used up) → job shows "Pausiert bis HH:MM" with the earliest reset, never errors out. Test: `accounts.test.ts › waitUntil is the earliest reset among blocked accounts`.
3. **Two devices edit the same thread/day chunk concurrently** → both messages survive. Test: `merge.test.ts › concurrent appends to the same day chunk keep both messages`.
4. **Limit info in both formats** (`utilization` 0–1 vs 0–100, `resetsAt` seconds vs ms) → normalized identically. Test: `limits.test.ts › normalizes fraction and percent utilization`.
5. **No API key configured (subscriptions only)** → app works on the PC, the phone explains it needs an API key for cloud/sync instead of failing. Test: `accounts.test.ts › cloud engine never picks a subscription account`.

---

## File Map

```
ensemble/
  package.json, tsconfig.json, vite.config.ts, index.html, capacitor.config.ts, electron-builder.yml, README.md
  build/icon.svg, build/icon.png, build/background-runner.js
  electron/
    main.ts            window, tray, single instance, IPC wiring, autostart, notifications
    preload.ts         contextBridge → window.ensembleNative (typed by src/platform/native.ts)
    secrets.ts         safeStorage-encrypted JSON in userData
    http.ts            net.fetch proxy for the renderer
    local/claude.ts    find or download the Claude Code binary
    local/engine.ts    Agent SDK runs, steering, approvals, limits probe
    local/tools.ts     in-process MCP server "ensemble" bridging app tools to the renderer
  src/
    main.tsx, App.tsx
    styles/tokens.css, styles/base.css
    i18n/index.ts, i18n/de.ts, i18n/en.ts
    platform/native.ts (IPC contract), platform/index.ts, platform/desktop.ts, platform/android.ts, platform/web.ts
    core/types.ts, core/ids.ts, core/defaults.ts
    core/accounts.ts, core/limits.ts, core/pricing.ts, core/schedule.ts
    core/store.ts, core/persist.ts, core/actions.ts
    core/runner.ts, core/scheduler.ts, core/prompts.ts, core/tools.ts, core/memory.ts, core/brief.ts
    core/local/sdkEvents.ts            SDK message → RunEvent (pure, used by electron/local/engine.ts)
    core/cloud/client.ts, core/cloud/setup.ts, core/cloud/engine.ts, core/cloud/events.ts, core/cloud/routines.ts
    core/sync/paths.ts, core/sync/merge.ts, core/sync/engine.ts
    ui/… (components and screens, see Tasks 12–17)
  android/ (generated by `npx cap add android`, committed)
```

## Shared Types (Task 2 defines, everyone uses)

```ts
type Engine = 'local' | 'cloud'
type AccountKind = 'subscription' | 'api'
interface Account { id: string; name: string; kind: AccountKind; enabled: boolean; order: number; share: number;
  weeklyReservePct: number; dailyBudgetUsd: number | null; monthlyBudgetUsd: number | null;
  existingLogin: boolean /* subscription via this PC's Claude Code login, no token */; home: boolean /* api: cloud home */ }
interface LimitWindow { utilization: number /* 0–100 */; resetsAt: number | null /* epoch ms */ }
interface AccountUsage { fiveHour: LimitWindow | null; weekly: LimitWindow | null; blockedUntil: number | null;
  day: string; dayUsd: number; month: string; monthUsd: number; checkedAt: number | null; error: string | null }
type Distribution = 'subscriptions-first' | 'balanced' | 'ordered'
type BlockReason = 'disabled' | 'no-secret' | 'engine' | 'five-hour' | 'weekly-reserve' | 'daily-budget' | 'monthly-budget'
interface Availability { ok: boolean; reason: BlockReason | null; until: number | null }
type Pick = { account: Account } | { waitUntil: number | null }

type TaskStatus = 'queued' | 'running' | 'needs-you' | 'waiting' | 'done' | 'failed' | 'saved' | 'cancelled'
interface Activity { id: string; label: string; detail?: string; status: 'running' | 'done' | 'error'; at: number }
interface Message { id: string; threadId: string; role: 'user' | 'assistant' | 'event'; text: string; createdAt: number;
  kind?: 'brief' | 'checkin' | 'task-update' | 'limit' | 'approval' | 'error'; taskRefs?: string[]; activity?: Activity[];
  approval?: Approval; pending?: boolean; accountId?: string; device?: string }
interface Thread { id: string; kind: 'main' | 'channel'; title: string; createdAt: number; updatedAt: number;
  sessions: Partial<Record<Engine, { sessionId: string; accountId: string }>> }
interface Task { id: string; title: string; goal: string; status: TaskStatus; threadId: string; createdAt: number;
  updatedAt: number; finishedAt?: number; routineId?: string; summary?: string; costUsd: number; outputs: Output[] }
interface Output { id: string; name: string; kind: 'document'|'sheet'|'deck'|'site'|'code'|'image'|'other';
  where: { type: 'local'; path: string; device: string } | { type: 'cloud'; fileId: string }; createdAt: number; taskId?: string }
type Schedule = { type: 'daily'; time: string; days: number[] } | { type: 'interval'; everyHours: number; from: string; to: string; days: number[] } | { type: 'once'; at: number }
interface Routine { id: string; title: string; prompt: string; schedule: Schedule; runOn: 'cloud' | 'pc'; enabled: boolean;
  builtin?: 'brief' | 'checkin'; threadId: string; lastRunAt: number | null; deploymentId?: string }
interface Approval { id: string; tool: string; summary: string; detail: string; state: 'pending' | 'allowed' | 'denied' }
type RunEvent =
  | { type: 'session'; sessionId: string } | { type: 'text'; text: string; delta?: boolean }
  | { type: 'activity'; activity: Activity } | { type: 'approval'; approval: Approval }
  | { type: 'output'; output: Output } | { type: 'cost'; usd: number }
  | { type: 'rate-limit'; info: RateLimitInfo } | { type: 'limit-hit'; resetsAt: number | null }
  | { type: 'done'; text: string } | { type: 'error'; message: string }
interface RateLimitInfo { status: 'allowed' | 'allowed_warning' | 'rejected'; window: 'five_hour' | 'weekly' | 'other';
  utilization: number | null; resetsAt: number | null }
interface Job { id: string; kind: 'chat' | 'task' | 'routine' | 'memory-merge'; threadId: string; taskId?: string; routineId?: string;
  prompt: string; state: 'pending' | 'running' | 'waiting' | 'done' | 'failed'; waitUntil: number | null;
  engine?: Engine; accountId?: string; sessionId?: string; attempts: number; origin: string /* device id */ }
```

---

### Task 1: Scaffold

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/styles/tokens.css`, `src/styles/base.css`, `src/i18n/*`, `.gitignore` (in `ensemble/`).

- [ ] Scripts: `dev` (vite), `build` (vite build + `node scripts/build-electron.mjs`), `test` (vitest run), `typecheck`, `electron:dev`, `dist:linux`, `dist:win`, `android:sync`, `android:apk`.
- [ ] `tokens.css` holds both palettes as CSS variables on `[data-theme=dark|light]`, radii (bubble 22px, pill 999px), font stacks, motion durations.
- [ ] `i18n`: `t(key, vars?)` with German and English dictionaries; missing English key falls back to German.
- [ ] Fonts: compare candidate free fonts against `phone-0.png`/`r1a-hero-plate.png` by screenshot and pick the closest sans and a serif; bundle via `@fontsource`.
- [ ] Verify: `npm run build` produces `dist/index.html`; `npm test` runs (no tests yet → passes with `--passWithNoTests`).
- [ ] Commit.

### Task 2: Domain types, account pool

**Files:** Create `src/core/types.ts`, `src/core/ids.ts`, `src/core/accounts.ts`; Test `src/core/accounts.test.ts`.

**Interfaces — Produces:**
- `availability(a: Account, u: AccountUsage | undefined, engine: Engine, now: number, hasSecret: boolean): Availability`
- `pickAccount(accounts: Account[], usage: Record<string, AccountUsage>, o: { engine: Engine; now: number; distribution: Distribution; hasSecret: (id: string) => boolean; recentRuns: Record<string, number> }): Pick`

- [ ] Tests:
  - `cloud engine never picks a subscription account`
  - `weekly reserve blocks at 100 - reservePct` (reserve 10, weekly 90 → blocked until weekly.resetsAt; 89.9 → ok)
  - `five-hour block lifts after resetsAt` (blockedUntil in past → ok)
  - `api daily budget blocks until next local midnight`, `monthly budget blocks until first of next month`
  - `subscriptions-first prefers subscriptions over api`, `ordered respects order`, `balanced picks the account furthest below its share`
  - `waitUntil is the earliest reset among blocked accounts`; `waitUntil is null when nothing could ever run` (no accounts, or only disabled/no-secret)
  - `existingLogin subscription needs no secret`
- [ ] Implement. A subscription `existingLogin` account is only usable by engine `local`.
- [ ] Commit.

### Task 3: Limits, pricing

**Files:** Create `src/core/limits.ts`, `src/core/pricing.ts`; Tests `limits.test.ts`, `pricing.test.ts`.

**Produces:** `normalizeRateLimit(raw: { status: string; rateLimitType?: string; utilization?: number; resetsAt?: number }): RateLimitInfo`, `applyRateLimit(u: AccountUsage, info: RateLimitInfo, now: number): AccountUsage`, `applyUsageSnapshot(u, s: { fiveHour?: { utilization: number|null; resets_at: string|null } | null; weekly?: …; modelWeekly?: … }, now): AccountUsage`, `addSpend(u, usd, now): AccountUsage`, `emptyUsage(now): AccountUsage`; `costUsd(model: string, usage: { input: number; output: number; cacheRead?: number; cacheWrite?: number }): number`.

- [ ] Tests: `normalizes fraction and percent utilization` (0.85 → 85, 85 → 85), `resetsAt seconds become ms`, `rejected five_hour sets blockedUntil`, `rejected weekly sets weekly utilization to 100`, `seven_day_opus/sonnet map to weekly and keep the max`, `addSpend rolls over day and month`, `opus 5.5 cost` (1M in + 1M out = 24 USD), `cache read priced at 0.20/M for opus 5.5`.
- [ ] Prices ($/1M in/out, cache read): opus-5-5 4/20/0.20, sonnet-5-5 2/10/0.10, haiku-5-5 0.10/0.50/0.01, fable-5-2 8/40/0.20; cache write = 1.25 × input.
- [ ] Commit.

### Task 4: Schedules

**Files:** Create `src/core/schedule.ts`; Test `schedule.test.ts`.

**Produces:** `nextRun(s: Schedule, after: number, tz: string): number | null`, `previousRun(s, before, tz): number | null`, `toCron(s: Schedule): string | null`, `describe(s, lang): string`.

- [ ] Tests: daily 07:30 Mon–Fri from Friday 08:00 → Monday 07:30 (Europe/Vienna, incl. DST change 2027-03-28); interval every 3 h 09:00–18:00 → 09,12,15,18; `toCron` daily → `30 7 * * 1-5`; interval → `0 9-18/3 * * 1-5`; once in the past → `null`.
- [ ] Commit.

### Task 5: Store, persistence, actions

**Files:** Create `src/core/defaults.ts`, `src/core/store.ts`, `src/core/persist.ts`, `src/core/actions.ts`; Test `actions.test.ts`.

**Produces:** `useEnsemble` (zustand) with state `{ settings, accounts, usage, threads, messages, tasks, routines, outputs, memory: MemoryDoc[], connectors, jobs, cloud: CloudIds | null, devices, device, ready }`; actions `appendMessage`, `patchMessage`, `createTask`, `patchTask`, `createRoutine`, `patchRoutine`, `upsertAccount`, `removeAccount`, `setUsage`, `patchSettings`, `upsertJob`, `setMemoryDoc`. Every mutation records sync dirt via `markDirty(path)` (Task 11 paths). `Settings` holds all fields named in the spec's settings section with defaults in `defaults.ts`; main thread id `main`.
- [ ] Tests: `createTask posts a task-update chip into its thread`, `appendMessage keeps createdAt order`, `persist round-trips through a fake idb`.
- [ ] Commit.

### Task 6: Platform layer + Electron shell

**Files:** Create `src/platform/{native,index,desktop,android,web}.ts`, `electron/{main,preload,secrets,http}.ts`, `scripts/build-electron.mjs`.

**Produces (`Platform`):** `kind: 'desktop'|'android'|'web'`, `fetch(input, init): Promise<Response>` (CORS-free), `secrets.get/set/delete(key)`, `notify(n: { title; body; tag? })`, `openExternal(url)`, `local?: LocalBridge`, `pc?: { pickFolder(): Promise<string|null>; readClaudeMemory(): Promise<string>; readDesktopMcp(): Promise<Connector[]> }`, `onWake(cb)`.
`LocalBridge`: `start(req: LocalRunRequest): Promise<void>`, `steer(runId, text)`, `stop(runId)`, `approve(runId, approvalId, allow: boolean)`, `probe(accountId, secret: string | null): Promise<UsageSnapshot | null>`, `binary(): Promise<{ path: string | null; downloading: boolean }>`, `onEvent(cb: (runId, e: RunEvent) => void)`, `onToolCall(cb: (call: ToolCall) => Promise<string>)`.

- [ ] Main: single instance (`--toggle` shows/hides), window 420×820 min 360×600 (remembers size), `titleBarStyle: hidden` + overlay on Windows, frameless on Linux, close → tray (setting), tray menu (Öffnen, Alles pausieren, Beenden), Linux autostart via `~/.config/autostart/ensemble.desktop`, `backgroundThrottling: false`.
- [ ] `http.ts` proxies `fetch` through `net.fetch`, whole body, only for `https://api.anthropic.com`.
- [ ] Verify: `npm run electron:dev` opens the window (xvfb in CI container), screenshot shows the app.
- [ ] Commit.

### Task 7: Local engine (desktop)

**Files:** Create `electron/local/{claude,engine,tools}.ts`, `src/core/local/sdkEvents.ts`; Test `src/core/local/sdkEvents.test.ts`.

**Produces:** `mapSdkMessage(m: unknown, state: MapState): RunEvent[]` (pure); `LocalRunRequest { runId; accountId; kind: 'subscription'|'api'; secret: string|null; prompt: string; resume?: string; model; effort; permission: 'auto'|'default'|'bypassPermissions'; systemAppend: string; cwd: string; dirs: string[]; mcp: Connector[]; tools: ToolSpec[] }`.

- [ ] Tests (fixtures shaped like SDK types): `init yields session`, `assistant text yields text`, `tool_use yields running activity with readable label` (Bash → "Führt aus: …", Read → "Liest …", WebSearch → "Sucht: …"), `tool_result marks activity done/error`, `stream_event text_delta yields delta`, `result success yields cost and done`, `rate_limit_event yields rate-limit`, `assistant error rate_limit yields limit-hit with last resetsAt`.
- [ ] `claude.ts`: search PATH, `~/.local/bin/claude`, `~/.claude/local/claude`, `%USERPROFILE%\.local\bin\claude.exe`; otherwise download `@anthropic-ai/claude-agent-sdk-<platform>-<arch>@<sdk version>` from registry.npmjs.org into userData, verify sha256 against the SDK `manifest.json`.
- [ ] `engine.ts`: `query()` with streaming input (steer = push user message), `settingSources: ['user','project']`, `systemPrompt: { type: 'preset', preset: 'claude_code', append }`, env: subscription → `CLAUDE_CODE_OAUTH_TOKEN` (unless existingLogin), drop `ANTHROPIC_API_KEY`; api → `ANTHROPIC_API_KEY`, drop the token. `canUseTool` only when permission is `default` → approval event, waits for `approve`. `probe()` opens a query with an idle input, calls the usage control request with `skipBehaviors`, aborts; 20 s timeout.
- [ ] `tools.ts`: `createSdkMcpServer({ name: 'ensemble', tools })`, each handler forwards to the renderer via IPC and returns its string.
- [ ] Commit.

### Task 8: Cloud engine

**Files:** Create `src/core/cloud/{client,setup,engine,events,routines}.ts`; Tests `events.test.ts`, `setup.test.ts`.

**Produces:** `cloudClient(apiKey): Anthropic` (SDK with `fetch: platform.fetch`); `ensureCloud(client, existing: CloudIds | null): Promise<CloudIds>` where `CloudIds { agentId; environmentId; memoryStoreId; syncStoreId; vaultId?: string; accountId }`; `mapCloudEvent(e, state): RunEvent[]`; `CloudEngine.start(req: CloudRunRequest, emit)` → `{ steer, stop, approve }`; `upsertRoutineDeployment(client, ids, routine, prompt, tz): Promise<string>`, `pauseDeployment`, `fetchNewRuns(client, routine, since): Promise<{ sessionId; createdAt }[]>`, `finalAgentText(client, sessionId): Promise<string>`.

- [ ] Read `managed-agents-events.md` and the installed SDK typings for exact shapes before coding.
- [ ] Tests: `agent.message → text`, `agent.tool_use → activity`, `tool result → done`, `custom_tool_use → handled by app tools and answered`, `session.status_idle end_turn → done`, `requires_action with evaluated_permission ask → approval`, `session.usage → cost`, `setup reuses existing ids and only creates what is missing`.
- [ ] Agent: model `{ id, effort }`, system from `prompts.ts`, toolset with permission policy `auto` (or `always_ask` when settings demand), custom tools from `core/tools.ts`, remote connectors as `mcp_servers`. Session: memory store attached read-write, `budget` = remaining daily budget, one session per thread, events polled every 1.2 s while running, 10 s idle.
- [ ] Commit.

### Task 9: Runner + scheduler

**Files:** Create `src/core/runner.ts`, `src/core/scheduler.ts`, `src/core/prompts.ts`, `src/core/tools.ts`, `src/core/brief.ts`; Tests `runner.test.ts`, `brief.test.ts`.

**Produces:** `planExecution(job: Job, ctx: PlanContext): { engine: Engine; account: Account } | { waitUntil: number | null; reason: string }` (pure; desktop prefers local, android prefers PC relay when the PC heartbeat is < 90 s old and a subscription is free, else cloud); `class Runner { send(threadId, text); startTask(taskId); steer(taskId, text); cancel(taskId); runRoutine(id); resumeDue(now) }`; `Scheduler.start()` ticks every 30 s; `parseBrief(text): { body: string; tasks: { title: string; status: 'needs-you'|'running'|'done' }[] }` reading the trailing ```` ```ensemble-tasks ```` JSON block; `appTools: ToolSpec[]` = `create_task`, `list_tasks`, `create_routine`, `list_routines`, `update_routine`, `remember`, `recall`, `notify`.

- [ ] Tests: `limit-hit switches to the next account and resumes the same session`, `limit-hit with no account sets waiting with earliest reset`, `resumes persisted waiting jobs after restart`, `running local job at startup resumes with continue prompt`, `routine due on pc runs once and records lastRunAt`, `missed pc routine runs once on start`, `parseBrief extracts tasks and strips the block`.
- [ ] Commit.

### Task 10: Unified memory

**Files:** Create `src/core/memory.ts`; Test `memory.test.ts`.

**Produces:** `MemoryDoc { path: string; content: string; updatedAt: number }`; default docs `/profil.md`, `/vorlieben.md`, `/arbeitsweise.md`, `/notizen.md`; `remember(docs, fact, topic?): MemoryDoc[]` (dated bullet, dedupe exact text); `renderForPrompt(docs, maxChars = 24000): string`; `IMPORT_PROMPT` (German text the user pastes into each Claude account); `mergePrompt(existing, imported): string` for a `memory-merge` job.
- [ ] Tests: `remember appends dated bullet to the topic doc`, `remember ignores duplicates`, `renderForPrompt truncates notes before profile`.
- [ ] Commit.

### Task 11: Sync

**Files:** Create `src/core/sync/{paths,merge,engine}.ts`; Tests `merge.test.ts`, `engine.test.ts`.

**Produces:** paths `/threads.json`, `/messages/<threadId>/<yyyy-mm-dd>.json`, `/tasks/<taskId>.json`, `/routines.json`, `/shared-settings.json`, `/devices/<deviceId>.json`, `/relay/<jobId>.json`; `mergeDoc(path, local: unknown, remote: unknown): unknown` (arrays of records merged by `id`, newer `updatedAt`/`createdAt` wins per record, deletions via `deletedAt` tombstones); `SyncEngine { tick(): Promise<void> }` using `memories.list({ view: 'basic' })`, fetch-on-sha-change, update with `content_sha256` precondition, 409 → refetch, merge, retry once.
- [ ] Tests: `concurrent appends to the same day chunk keep both messages`, `newer task status wins`, `tombstone removes a routine`, `own write is not refetched` (sha known), `409 triggers merge and retry`.
- [ ] Commit.

### Task 12: UI foundation

**Files:** Create `src/ui/theme.ts`, `src/ui/components/{Icon,Orb,Header,TabBar,Composer,Drawer,Sheet,Toggle,Segmented,Field,Row,Empty}.tsx`, `src/ui/layout/AppShell.tsx`.

- [ ] Duet layout: header with round menu button (48 px, 1 px border, subtle shadow), centered orb (72 px circle, coral 30 px dot), round avatar with initial; composer pill (`+`, "Nachricht", mic, round voice button); bottom pill tab bar Chat · Aufgaben · Erstellen with the active tab in a filled pill.
- [ ] Orb states `idle | working | listening | attention | paused | sleeping` (SVG; working = sine wave line sliding through the dot; paused shows a ring for remaining time).
- [ ] Wide layout (≥ 900 px): sidebar with channels, routines, connections, memory, accounts, settings; content column max 760 px; task detail as a right panel.
- [ ] Motion: tab change cross-fade + 8 px slide (220 ms), messages rise in (180 ms), drawer slides; all off under `motion: off` or `prefers-reduced-motion`.
- [ ] Verify: Playwright screenshots at 412×915 and 1280×800 next to the Duet references.
- [ ] Commit.

### Task 13: Chat

**Files:** Create `src/ui/screens/Chat.tsx`, `src/ui/components/{MessageList,Bubble,BriefBlock,TaskChip,ActivityLine,ApprovalCard,DateDivider,Markdown}.tsx`.

- [ ] Assistant bubbles left (surface color, radius 22, 17 px text), user bubbles right (deep color), centered dividers "Donnerstag, 7:30", brief block with "✓ Morgen-Brief" label and the curved connector, inline chips (amber ✋ needs-you, blue spinner running, grey ✓ done) that open the task, collapsed activity line "3 Schritte · Sucht im Web" expandable, approval card with action/destination/content and "Einmal erlauben", "Immer erlauben", "Ablehnen", limit notice "Pausiert bis 14:05 – geht dann von selbst weiter".
- [ ] Commit.

### Task 14: Tasks and Make

**Files:** Create `src/ui/screens/{Tasks,TaskDetail,Make}.tsx`.

- [ ] Tasks: sections Braucht dich / Aktiv / Gespeichert / Verlauf, row = status icon, title, one-line status ("Läuft · Max-Abo", "Pausiert bis 14:05"), "+ Neue Aufgabe" sheet (goal text, "Jetzt starten" / "Für später speichern").
- [ ] Task detail: title, status, steps timeline, result text, outputs, account and cost, steer input, buttons Pausieren/Abbrechen/Erneut.
- [ ] Make: quick actions Dokument, Tabelle, Präsentation, Website, Dashboard (each opens the new-task sheet with a template), list of outputs grouped by day with type icons; local files open on the PC, cloud files download.
- [ ] Commit.

### Task 15: Routines, channels, connections, memory, accounts

**Files:** Create `src/ui/screens/{Routines,RoutineEdit,Channels,Connections,Memory,Accounts,AccountEdit}.tsx`.

- [ ] Routines list with next run, toggle, where it runs; editor with schedule picker (täglich / alle N Stunden / einmalig, Uhrzeit, Wochentage), prompt, Cloud/PC.
- [ ] Accounts: cards with live meters (5 h, Woche, reserve marker), budgets, distribution selector, add flow (API key with link to console.anthropic.com; subscription: "Claude-Code-Login dieses PCs" or token from `claude setup-token` with step-by-step copy).
- [ ] Memory: docs editable, import from text/file, "Prompt für Claude-Konto kopieren", PC: "Aus Claude Code übernehmen".
- [ ] Connections: MCP list (remote URL + optional bearer, local command on PC), import from Claude Desktop/Claude Code, plugins and skills found on the PC (read-only list in phase 1).
- [ ] Commit.

### Task 16: Settings + onboarding

**Files:** Create `src/ui/screens/{Settings,Onboarding}.tsx`.

- [ ] Settings sections and fields exactly as the spec lists; every field bound to `settings` in the store.
- [ ] Onboarding: 3 steps (Willkommen → Konto verbinden → Name & Morgen-Brief) → finishes with the first assistant message in the main thread. On finish with an API key: `ensureCloud`, create builtin routines (brief 07:30 Mo–Fr in the cloud, check-ins every 3 h 09–18 in the cloud).
- [ ] Commit.

### Task 17: Mascots

**Files:** Create `src/ui/mascot/{sprites,Mascot,useMascots}.ts(x)`.

- [ ] Own 16×16 pixel character (coral body, two eyes, small feet), frames as rect lists rendered to SVG, activities: coffee, read, type, guitar, sleep, cheer, wave, water-plant; `useMascots` decides when one appears (frequency setting; guitar when effort = max and working; sleep when paused or 22–6; cheer on task done; wave with the brief), stays 6–10 s, sits on the composer's top edge or an empty state.
- [ ] Commit.

### Task 18: Android

**Files:** `capacitor.config.ts`, `android/`, `build/background-runner.js`, `src/platform/android.ts`.

- [ ] `npx cap add android`, app id `app.ensemble.agent`, name Ensemble, dark splash, status bar dark, keyboard resize.
- [ ] Background runner every 15 min: reads API key + ids from KV, lists deployment runs since last check and the sync `/devices` + `/notify` docs, posts local notifications.
- [ ] Speech: mic button dictates into the composer.
- [ ] Verify: `./gradlew assembleDebug` produces `app-debug.apk`.
- [ ] Commit.

### Task 19: Packaging, CI, README

**Files:** `electron-builder.yml`, `.github/workflows/ensemble.yml`, `ensemble/README.md`, `build/icon.*`.

- [ ] Linux AppImage, pacman, deb; Windows nsis (CI only). Exclude `@anthropic-ai/claude-agent-sdk-*` platform binaries from the package.
- [ ] Workflow: on push touching `ensemble/**` build linux, windows, android and upload artifacts; on tag `ensemble-v*` also attach them to a release.
- [ ] README in German: install (APK, AppImage/pacman, Windows), first start, where to get an API key and `claude setup-token`, Hyprland keybind `bind = SUPER, A, exec, ensemble --toggle`.
- [ ] Verify: `npm run dist:linux` produces the three packages.
- [ ] Commit.

### Task 20: Review and polish

- [ ] Fresh reviewer subagent without context searches for bugs; fix findings.
- [ ] Line-by-line self review: every line must earn its place, comments only where needed.
- [ ] Screenshot comparison with the Duet references; fix what does not match.
- [ ] Commit, push to `claude/claude-duet-rebuild-nk9vgd`.
