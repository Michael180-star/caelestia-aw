# Ensemble Phase 3 Implementation Plan

**Goal:** Ensemble runs on subscriptions only. Phone and PC sync through a private GitHub repo, a Claude Code routine
works in Anthropic's cloud while the PC is off, a voice mode talks back on both devices, ChatGPT (Codex) executes what
Claude plans on the PC, and the user sets up everything with simple steps, by hand or with the help of a local Claude
agent.

**Architecture:** The repo replaces Managed Agents. Devices sync state with batched commits through the Git Data API.
Cloud work is a job file in `cloud/inbox/<run>/`, a fired routine, and results on a `claude/ensemble-<run>` branch that
any device collects. The cloud session reads `.ensemble/CLOUD.md` and calls `.ensemble/cloud.mjs`. Voice and Codex live in
the Electron main process. Android gets TTS and a bundled background runner.

**Spec:** `docs/specs/2026-12-19-ensemble-phase3-design.md`.

## Global constraints

- No API keys required anywhere; API keys stay optional for the PC engine. Managed Agents, Memory Stores, deployments
  and `@anthropic-ai/sdk` are removed.
- Repo access: fine-grained PAT, one repo, Contents read and write. Ensemble refuses a public repo.
- Commit messages carry no content (`ensemble: sync`, `ensemble: claim`, `ensemble: cloud`).
- At most one content-creating GitHub request burst per sync. Sync pulls every 20 s with ETag (304 is free). It pushes
  at most every 30 s, and immediately for claims, cloud jobs and hand-over. Heartbeat every 2 min, PC counts as online
  for 5 min.
- Routine fire: `POST https://api.anthropic.com/v1/claude_code/routines/{id}/fire` with headers
  `Authorization: Bearer <token>`, `anthropic-version: 2023-06-01`,
  `anthropic-beta: experimental-cc-routine-2026-04-01`, and body `{"text":"lauf=<run>"}`. 429 blocks the account's
  cloud until `Retry-After`. 401/403 marks the routine token invalid.
- Cloud starts per account per day: default 5, counted per device and summed (UTC day).
- Hand style: 2 spaces, no semicolons, single quotes, no formatter, comments only when unavoidable. UI copy in German
  and English (i18n check script).
- No GitHub Actions, no own server, no secrets or personal data in this public repo.

## Review focus

1. Two devices push at the same moment: the losing ref update re-pulls, merges and retries, and nothing is lost.
2. A cloud run dies or never starts: the job is re-dispatched once, then fails visibly with the session link. It is
   never processed twice to completion with both results applied.
3. A result is collected by phone and PC at once: messages, tasks and tools are applied exactly once (fixed IDs,
   claims).
4. A routine is due while the phone sleeps and the PC is off: the background runner fires it once, and the app shows the
   result later without a duplicate.
5. A sentence the routine parser does not understand never produces a wrong schedule silently. The editor shows the
   chips and leaves the schedule for the user to pick.

## Tasks

### Task 1: GitHub client and fake (`src/core/github/api.ts`, `src/core/github/fake.ts`)
- `createGitHub({ repo, token, fetch }): GitHub` with `repoInfo()`, `ref(branch, etag?)` (`'unchanged'`),
  `commit(sha)`, `tree(sha)`, `blob(sha)`, `file(path, ref)`, `createTree(base, changes)` (`content` or `sha`,
  `sha: null` deletes), `createCommit`, `updateRef(branch, sha)` (`false` on non-fast-forward), `matchingRefs(prefix, etag?)`,
  `createFile(path, text, message)` (`'exists'` on 422), `deleteRef(branch)`. `GitHubError(status, message, retryAfter)`.
- `gitBlobSha(text)` (SHA-1 of `blob <len>\0<bytes>`), `base64(bytes)` without `btoa`.
- Fake: an in-memory git object store with real SHA-1s and the REST routes above, including ETags, 304, 409/422 and an
  empty repo.
- Tests: create, read, conflict on stale parent, 304 on unchanged ref, claim file exists.

### Task 2: Repo sync (`src/core/github/sync.ts`, `SyncHost` moves to `src/core/sync/host.ts`)
- `RepoSync(gh, host, { branch })`:
  - `pull()` walks only changed subtrees of `state/` and `memory/`, applies changed blobs and reports removed keys.
  - `push()` builds one commit for all dirty docs (blob SHAs computed locally, unchanged docs only marked clean) and
    retries pull plus push up to 3 times on non-fast-forward.
  - `commit(changes, message)`, `claim(key, at, device)` (`claims/<day>/<key>.json` via `createFile`),
    `expireClaims(now)`, `read(path)`.
  - One write at a time per device.
- Paths: `/x.json` becomes `state/x.json`, `memory:/t.md` becomes `memory/t.md`.
- Tests:
  - two devices editing the same task merge;
  - a memory line merge with base;
  - a removed doc;
  - a conflict retry;
  - claims won and lost;
  - unchanged ETag skips the walk.

### Task 3: Repo instead of Managed Agents (`app.ts`, `types.ts`, `store.ts`, docs, UI)
- `State.repo: { name: string; branch: string } | null` replaces `cloud`. The token is the secret `github`.
- `Ensemble.connectRepo(name, token)` validates (private, push permission) and inits `.ensemble/` via
  `src/core/github/setup.ts`. Then `syncOnce` = `pull`, `dedupeAccounts`, `push`, `collect` (Task 6) and `expireClaims`
  once a day.
- Remove `src/core/cloud/{client,engine,events,routines,setup,fakeServer}.ts`, their tests, `@anthropic-ai/sdk`,
  `CloudIds`, `Routine.deploymentId/deployed`, the API background polling and cloud file download.
  `Output.where` gains `{ type: 'repo'; path }`.
- Electron `http.ts` allows `api.github.com`.
- Tests: app sync against the fake; claim via repo.

### Task 4: Cloud protocol and helper (`src/core/cloud/protocol.ts`, `src/core/cloud/assets/{CLOUD.md,cloud.mjs}`)
- Protocol types:
  - `CloudJob { id, run, kind, title, prompt, system, threadId, taskId?, routineId?, origin, createdAt, keepAliveMin }`.
  - `RunAlive { run, at, until, current, done[] , ended }`.
  - `RunStep`, `RunResult { status: 'done' | 'ask' | 'failed', text }`, `RunTool { n, name, input }`.
- Paths: `inboxPath(run, id)`, `runBranch(run)`, `parseRun(entries)`.
- `cloud.mjs`:
  - Plain Node with no dependencies. It uses git plumbing on an orphan branch with a temporary index, so the checkout
    stays untouched.
  - Commands: `start <run>`, `next`, `progress <job> <text>`, `tool <job> <name> <json>`, `tools`,
    `file <job> <path> [name]`, `done <job> <file>`, `ask <job> <file>`.
  - Reads notes, cancel and moved markers from `origin/<branch>:cloud/inbox/<run>/`.
  - Answers `list_tasks` and `list_routines` from `state/`.
  - Heartbeat on every push, at least every 2 min while waiting.
- `CLOUD.md`: German, step by step, including the check before `done` for tasks and the Bash timeout 600000 for `next`.
- Tests: run `cloud.mjs` with node against a local bare repo (start, progress with a note, tool, file, done, next, end on
  keep-alive, cancel).

### Task 5: Dispatch and fire (`src/core/cloud/fire.ts`, `src/core/cloud/dispatch.ts`)
- `fireRoutine(fetch, routineId, token, text)` returns `{ sessionId, url }` and throws `FireError(status, retryAfter)`.
- `dispatch(job, account)`:
  - reuses an awake run (`alive.until - now > 90 s`, not ended) for that account; otherwise creates a run, commits the
    job and fires;
  - counts starts;
  - returns `{ run, fresh, sessionUrl }`.
- `note(job, text)`, `cancel(job)`, `moved(job)`.
- Tests: warm reuse, fresh fire, 429 blocks, start allowance, token error.

### Task 6: Collector (`src/core/cloud/collect.ts`)
- `collect()` lists `claude/ensemble-` refs (ETag) and reads changed runs.
- It applies, through `CloudApply`:
  - steps (task steps or the chat bubble `msg-cloud-<job>`);
  - tools (claim `cloud-tool-<job>-<n>`, `handleTool` with the job's context);
  - files (Git Data commit reusing blobs into `files/<job>/`, output `{ type: 'repo' }`);
  - results (claim `cloud-done-<job>`: chat message, task done or needs-you, `deliverRoutine`).
- It tells the local runner `cloudSettled(jobId)`.
- Dead runs:
  - no branch 10 min after fire;
  - no push for 15 min while a job is open;
  - idle past `until` + 3 min.
  - The origin device, or anyone after the origin is offline 10 min (claim `cloud-redo-<job>-<n>`), re-dispatches once
    and then fails the job.
- Cleanup: ended runs with all results claimed and older than 1 h lose branch and inbox.
- Tests: idempotent double collect, tool once across two devices, dead run re-dispatch, cleanup.

### Task 7: Runner, accounts and where to work
- Settings:
  - `workWhere: 'auto' | 'pc' | 'cloud'`, `chatModel` (default `claude-sonnet-5-5`), `verifyTasks` (true),
    `cloudKeepAliveMin` (10), all shared;
  - voice settings, device-local.
- `Account.kind` gains `'chatgpt'`. `Account.cloud?: { routineId; startsPerDay; testedAt? }`. `AccountUsage` gains
  `cloudBlockedUntil`, `cloudError`, `cloudStarts: Record<device, { day; count }>` (merged per device).
- `availability(a, u, engine, …)`: subscriptions allowed in the cloud when `a.cloud` and a routine token are here. API
  keys are local only. ChatGPT is never picked as an engine account.
- `planExecution`:
  - `pc`: desktop runs locally, phone relays and waits;
  - `cloud`: always cloud;
  - `auto`: desktop runs locally, or in the cloud if no local engine; phone relays if the PC is online, otherwise cloud.
  - Routines with `runOn: 'pc'` pin to the PC.
- `CloudEngine` adapter dispatches; `steer` writes a note, `stop` writes cancel.
- Hand-over on quit: tasks and chat go to the cloud with goal, steps and „mach weiter“.
- Verify phase: a task's first `done` resumes the session with `verifyPrompt()`; the second `done` finishes (step
  „Geprüft“).
- Chat and routines use `chatModel`. The check-in is off by default and turned off once for untouched builtins.
- Tests: plan matrix, verify flow, hand-over, cloud availability, starts.

### Task 8: Accounts and sync screens
- Accounts shows the groups „Claude“ (subscriptions, each with the slider „Ensemble darf nutzen: bis X %“, order, and one
  cloud line „Cloud bereit · n von m Abos“), „ChatGPT“ and „API-Schlüssel“.
- Cloud wizard per Claude subscription inside the editor: links, the prompt to copy, fields for ID and token, and „Testen“
  (fires a probe job, waits for the answer in the repo).
- „Abgleich & Cloud“ settings: repo name, token links, connect, status, „Handy verbinden“ (QR plus copy code), `workWhere`
  and keep-alive.
- Approval cards answerable for relayed jobs while the PC is online. Repo files open everywhere.

### Task 9: Routines like Duet (`src/core/schedule/parse.ts`, `src/ui/screens/Routines.tsx`)
- `parseRoutine(text, now, lang)` returns `{ title, prompt, schedule, understood }`. It handles daily, weekdays, weekend,
  named days, „jeden Morgen/Abend“, „alle N Stunden (von–bis)“, „morgen/übermorgen um“, „am 24.12. um 18 Uhr“,
  „in 2 Stunden“, and English equivalents.
- Editor: big text field, live preview card (sentence plus „Nächster Lauf“), chips to adjust, templates, „Mehr“ (where,
  channel). List: cards with schedule sentence, next and last run, switch.
- Tests: about 30 sentences with expected schedules, plus refusals.

### Task 10: Pairing, setup file and guide
- Pairing code `ensemble1.<base64url json>` with `{ repo, branch, github, routines: { accountId: token } }`. The PC
  shows a QR code (`qrcode`); the phone scans (`@capacitor/barcode-scanner`) or pastes.
- `ensemble --setup <file>` (zod-validated JSON: GitHub, Claude accounts with optional setup token, existing login, max %,
  routine ID and token; ChatGPT wish). It is imported once, then the file is deleted. The Settings section „Einrichtung“
  shows a checklist and „Anleitung für Claude kopieren“.
- `ensemble/EINRICHTUNG.md`: numbered steps for a local Claude agent and the human.

### Task 11: Background runner (`src/background/runner.ts`, bundled to `public/runners/background.js`)
- Config `{ repo, branch, github, device, routines[], accounts[], system, prompts, timezone, quiet, pauseAll, keepAliveMin,
  notify }`.
- On each check:
  - if no PC is online, it fires due routines in the cloud (claim, job, fire);
  - it notifies new results from run branches once.
- Tests: in a vm against the fake (due routine fired once, PC online skips, result notified once).

### Task 12: Voice mode core and UI (`src/core/voice/*`, `src/ui/voice/VoiceMode.tsx`)
- `speakable(markdown)` strips code, links and lists. `SentenceSplitter` emits complete sentences from streamed text.
- `voiceReducer` handles listening, thinking, speaking, cloud, muted and closed.
- Messages carry `voice: true`; a voice prompt suffix asks for short, natural answers without Markdown.
- `Platform.voice`: `listen(onPartial)`, `stopListening()`, `speak(sentence, opts)`, `stopSpeaking()`, `status()`,
  `prepare()`. Android uses speech-recognition and `@capacitor-community/text-to-speech`.
- Settings „Sprache & Stimme“.
- Tests: reducer, splitter, speakable.

### Task 13: Desktop voice (`electron/voice/*`)
- Whisper uses `@huggingface/transformers` with onnxruntime-node in main (`whisper-small`, `whisper-base` for fast). The
  renderer records 16 kHz mono with an RMS pause detector.
- Piper is downloaded from the GitHub release with the `de_DE-thorsten-medium` voice and sends raw PCM to the renderer
  per sentence. Downloads land in `<userData>/voice`, with progress.
- `speechSynthesis` is the fallback before the download.
- Check in the container: Piper speaks, Whisper hears it back, then WER and time.

### Task 14: Codex executor (`electron/codex/*`)
- Download `@openai/codex@0.179.0-<platform>` from the npm registry; the sha512 `dist.integrity` comes from the npm
  metadata. Unpack to `<userData>/codex/<version>`, one `CODEX_HOME` per account under `<userData>/codex/accounts/<id>`.
- Talk to Codex only through `codex app-server` (JSON-RPC over stdio, `experimentalApi`), one process per account,
  closed after 10 idle minutes:
  - login: `account/login/start {type:'chatgpt'}`, Ensemble opens the returned `authUrl`, waits for
    `account/login/completed`, then `account/read` gives e-mail and plan;
  - limits: `account/rateLimits/read` (windows by `windowDurationMins`: 5 h and week) and the
    `account/rateLimits/updated` notifications during a run;
  - runs: `thread/start` / `thread/resume` and `turn/start`, `turn/interrupt` on stop.
- Ensemble tools reach Codex as app-server dynamic tools (`item/tool/call`), so no port is opened. Codex gets
  `add_output` and, with the screen setting, `see_screen`. The background browser comes in as the same Playwright MCP
  server via `config.mcp_servers.browser`.
- Permission levels: Auto = `workspace-write` with network, approval `never`; Vollzugriff = `danger-full-access`;
  „Riskantes fragen“ = `read-only` with approval `on-request`, the approval requests become Ensemble approval cards;
  „Immer fragen“ = no executor.
- Planner mode in the local engine: Claude loses Bash, Write, Edit, MultiEdit, NotebookEdit, the browser and
  `see_screen`, and gains `ausfuehren(auftrag)`. One Codex thread per Claude session, continued on each call. Codex
  steps stream as activities with the label prefix `chatgpt.`.
- The runner picks the executor next to the Claude account (`executorFor`): settings `executor` and
  `executorFallback`, the ChatGPT account's own limits and allowance. A limit mid-run comes back as `limit-hit` with the
  ChatGPT account; the job is requeued and then runs with Claude alone or waits.
- Tests: package download and integrity, JSON-RPC client, event and limit mapping, sandbox mapping, executor choice,
  host flows against a fake app-server.

### Task 15: Verify, review, ship
- Run typecheck, tests, the i18n and CSS checks, then UI screenshots. An external review agent looks for gross bugs,
  followed by a line-by-line self-review.
- Build `dist:linux` and `android:apk`, then push.
- German hand-over with the user's outward-facing checklist.
