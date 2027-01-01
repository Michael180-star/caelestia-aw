# Ensemble 0.9 (Lean) Implementation Plan

**Goal:** Ensemble spends tokens on work instead of on talking to itself, understands spoken German, and is updated by
installing it over the old version.

**Architecture:** In the cloud the hooks of Claude Code do everything that used to be a model call: they hand over the job,
keep the run alive, save the answer and wait for the next job. On the PC a small session of its own replaces the full
Claude Code and can switch itself to the full one. Code answers routines that have nothing to say. Speech runs on the device
with one decoder written twice (Java for the phone, TypeScript for the PC) and checked against the same recordings.

**Spec:** `docs/specs/2027-01-01-ensemble-sparsam-design.md`.

## Global constraints

- Hand style: 2 spaces, no semicolons, single quotes, no formatter, comments only when unavoidable. UI copy in German and
  English, checked by the i18n script.
- No new step for the user: no new token, permission, sign-in or change of the routine at Claude. The routine text stays
  `ROUTINE_PROMPT` as it is.
- Devices with 0.8 and 0.9 may run side by side: new fields in cloud and sync files are optional, new settings get new keys.
- A `.claude/settings.json` that is not Ensemble's own is never touched; the old way through the guide keeps working.
- Version 0.9.0, versionCode 10, APK signed with the existing debug key (SHA-256 `2be077da…dd31`).
- Measuring and trying out only against the pretend server, never with a real account.
- Public repo: no names, no keys, no personal preferences. Test names „Alex“, „Testschule“.

## Review focus

1. The job arrives late, never, twice, or is longer than all hooks together can carry: nothing is lost, and no model call is
   made without a job.
2. Two tool calls at once: both write the state of the run, neither overwrites the other.
3. The human writes or cancels while Claude thinks, while the final check runs, and while the run waits for ChatGPT.
4. The limit is hit in the middle of a cloud job: the devices learn it at once and go on with another account or later.
5. A conversation is compacted: instructions and job are still known afterwards.
6. A device with 0.8 sends a job to a 0.9 run and the other way round.
7. A job needs Gmail although nothing in its text says so: it is done on the second try without the human noticing more than
   a delay, and a job that only mentions mail is not sent round in circles.
8. Old installation with Whisper files, own settings, several accounts: everything is still there after the update.

## Cloud files and fields

- `RunAlive`: new optional `tokens` (size of the conversation), `rest` (idle since), `limit: { text, resetsAt }`.
- `RunInfo`: new optional `gear`. `CloudJob`: new optional `state` (time and state of plan and tasks).
- `RunResult`: new optional `usage: TokenUse`, `needs` (connections Claude asked for, always with `status: 'ask'`).
- `TokenUse = { input, cacheRead, cacheWrite, output, calls }`, numbers.
- `Gear = 'lean' | 'links' | 'all'`.
- New files in the data repo: `.ensemble/ABLAUF.md` (the old guide), `.claude/agents/ensemble.md`,
  `.claude/agents/ensemble-verbindungen.md`. `.ensemble/CLOUD.md` shrinks to a pointer.

## Tasks

### 1. Cloud worker: lock and hooks (`src/core/cloud/assets/cloud.mjs`)

- `locked(fn, patience)` around every read-change-write of the state file; waits release it between two looks.
- `hook prompt <1–4>`: without `lauf=` silent; part 1 waits for the first job (at most 10 minutes), all four print one part
  of at most 9,500 characters in order, the rest of very long jobs goes to a file. No job: `decision: block`.
- `hook tool`: heartbeat, steps from tool descriptions (pushed at most every 20 s), notes and cancel (looked up at most every
  15 s).
- `hook stop`: cancelled → next; empty answer → once more; open ChatGPT order → wait and hand over; task → one final check,
  `PASST` keeps the draft; notes → back to work; otherwise result with `usage`, then wait for the next job and hand it over.
  `VERBINDUNGEN:` → `needs`, `FRAGE:` → `ask`, `FEHLGESCHLAGEN:` → `failed`.
- `hook compact <1–4>` repeats instructions and job after a compaction, `hook failure` reports a limit.
- `web <address> [from]`: readable text of a page, 12,000 characters at a time.
- Old commands keep their names and arguments; in a run with hooks they say so and never ask for `next`.
- Tests: `assets/cloud.test.ts` (old way, unchanged meaning), `assets/hooks.test.ts` (new way).

### 2. Roll-out and gears (`src/core/github/setup.ts`, `src/core/cloud/hub.ts`, `src/core/cloud/gear.ts`)

- `settingsFor(gear)`, agent files, recognition of own files old and new; `equip(repo, gear)` right before a start, not while
  a run with another gear is starting.
- `gearFor(job, settings)`: words for connections, remembered need of a task or routine, switch off → `all`.
- Hub: a job that needs connections only joins a run that has them; a heavy, cold run is passed over while starts are left; a
  run without a sign of life for 5 minutes gets no job, and a job it does not take within 5 minutes moves on.
- Runner: `needs` restarts the job with connections and remembers it; `limit` blocks the account until the reset.
- `cloudOpenMin` (45) replaces `cloudKeepAliveMin`.
- Measure: whole flow with the real program in the sandbox, 0.8 against 0.9.

### 3. PC (`electron/local/engine.ts`, `src/core/runner.ts`, `src/core/prompts.ts`, `src/core/session.ts`)

- `leanOptions(req)` and the full options as before; `load_extensions` restarts the same session with everything.
- `keepSession(last, now, account, hash)` decides between going on and starting fresh.
- Time and state travel with the message, state only when it changed.
- `taskEffort` (medium) replaces `effort`; chat and routines medium.
- Final check answers `PASST` when nothing has to change.

### 4. Routines (`src/core/rounds.ts`)

- `routineFacts(state, kind, now)` and `worthIt(kind, facts)`; a check-in without anything open is skipped by code, brief and
  week get everything they need in the message.

### 5. Speech (`electron/voice/*`, `android/…/Ear.java`, `…/speech/*.java`)

- TinyASR decoder and filter bank in TypeScript and Java, both checked against the reference output of the same recordings.
- Phone: model in the package, `AudioRecord`, text while speaking, Android's own recogniser for other languages and as a
  fallback.
- PC: Parakeet Ultra after a download in the background, TinyASR until then; old files removed once the new one works.

### 6. Usage (`src/core/spend.ts`, `src/ui/screens/…`)

- `TokenUse` per message, task and routine run; per day and kind under Settings → „Verbrauch“.

### 7. Hand-over

- Update test 0.8 → 0.9 with a filled installation, all checks, four packages, guide, report.
