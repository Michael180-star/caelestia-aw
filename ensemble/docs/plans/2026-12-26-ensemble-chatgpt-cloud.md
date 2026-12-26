# Ensemble 0.7 (ChatGPT in the Cloud) Implementation Plan

**Goal:** ChatGPT works in the cloud through the private data repo: it stands in when no Claude subscription is free, and
Claude hands it pieces of a task and checks the result. The update keeps every login, account and pairing.

**Architecture:** One pull request per order. A scheduled task in ChatGPT, started by "pull request opened", reads the
order from the description and answers with a marked comment. The first device that sees the answer translates it into
the existing run format on `claude/ensemble-<run>`, so claims, tools, files, results and cleanup stay as they are. Orders
and answers are pure text functions in `src/core/cloud/chatgpt.ts`, shared by the app and the Android background job.
In Claude's cloud, `cloud.mjs` opens the pull request and polls the comments through `gh api`.

**Spec:** `docs/specs/2026-12-26-ensemble-chatgpt-cloud-design.md`.

## Global constraints

- Hand style: 2 spaces, no semicolons, single quotes, no formatter, comments only when unavoidable. UI copy in German and
  English, checked by the i18n script.
- Existing data, tokens, routines and pairings keep working without any step. Version 0.7.0, versionCode 8, APK signed
  with the existing debug key (SHA-256 `2be077da…dd31`).
- Subscriptions only: no API key, no copied login, no server, no GitHub Actions.
- Run ids of ChatGPT start with `gpt-`; heads are `ensemble/chatgpt-<run>`, from Claude's cloud `claude/gpt-<run>-<n>`.
- Titles start with `Ensemble: `. Pull request bodies stay under 60,000 characters.
- `ENSEMBLE-START <job>` and `ENSEMBLE-ANTWORT <job> FERTIG|FRAGE|FEHLER` are the only markers.
- ChatGPT receives orders only after a passed test (`account.cloud.testedAt`).

## Review focus

1. Two devices see the same answer at the same moment: tools run once, one bubble appears, nothing is lost if the winner
   dies right after creating the branch.
2. ChatGPT formats loosely: text before the marker, bold marker, everything inside one code block, broken JSON, no marker
   at all, a second answer after a correction.
3. The token lacks the pull request right, or loses it later: general sync keeps running and says nothing wrong, the
   ChatGPT account says what to do, waiting work goes elsewhere.
4. ChatGPT never answers, or answers after the order was given to someone else: no double work, no second bubble.
5. The user cancels, disconnects the repo or removes the account while an order is open: the pull request is closed.

## Tasks

### Task 1: GitHub client
Files: `src/core/github/{api,fake,setup}.ts`, tests.

- [x] `openPull({ title, body, head, base }): Promise<{ number, url }>`, `closePull(n)`, `comments(n, etag?)`:
  `{ comments: { id, body, bot, at }[], etag } | 'unchanged'`, `mayOpenPulls(): Promise<boolean>` (POST with a head branch
  that does not exist: 422 = yes, 403 = no).
- [x] The fake answers `/pulls`, `/pulls/<n>`, `/issues/<n>/comments`; `pullRights = false` returns GitHub's 403;
  `answer(n, body, bot?)` writes a comment as ChatGPT would.
- [x] `tokenUrl` asks for `pull_requests=write`.

### Task 2: Order and answer
Files: `src/core/cloud/chatgpt.ts`, `src/core/prompts.ts`, tests.

- [x] `isGpt(run)`, `gptBranch(run)`, `orderText({ job, system, plan?, tasks? })`, `pullTitle(title)`,
  `setupMessage(repo)`, `readAnswer(comments, jobId, now)` returning `{ started, answer }`, `answerFiles(run, job, answer, at)`.
- [x] `systemPrompt` knows `where: 'chatgpt'`.
- [x] Tests for every loose format in the review focus, and that nothing in the module uses `Intl`.

### Task 3: Hub
Files: `src/core/cloud/{hub,protocol}.ts`, tests.

- [x] `RunInfo.pr`; `dispatch` for `kind === 'chatgpt'`: commit, branch, pull request, then job and run info in one commit.
  A failure after the pull request closes it again. Resume is always `ResumeGone`, ChatGPT runs are never warm.
- [x] `collectOnce` reads the comments of open ChatGPT runs, writes the step „ChatGPT arbeitet daran“ and translates the
  answer. Requests on pull requests never change the general sync status.
- [x] Patience: 30 minutes without a sign, 3 hours after the start; then `cloudBlockedUntil` for five hours.
- [x] `cancel`, `moved` and `cleanup` close the pull request and delete the branch.

### Task 4: Accounts and flow
Files: `src/core/{accounts,runner,app,types,defaults}.ts`, `src/core/sync/docs.ts`, tests.

- [x] `cloudReady` for ChatGPT, `rank('cloud')` puts it last, setting `standIn` (default on), `cloudError: 'rights'`.
- [x] `testCloud` and `cloudResult` for ChatGPT, `pullRights()` for the setup page, answers carry the ChatGPT account.

### Task 5: Claude hands over in the cloud
Files: `src/core/cloud/assets/{cloud.mjs,CLOUD.md}`, `src/core/prompts.ts`, tests.

- [x] `chatgpt <auftrag> <datei> [titel]`, `antwort <auftrag> <nummer>`; a missing right or a failing `gh` prints that
  Claude does it itself. The job says whether ChatGPT is available. Cleanup deletes `claude/gpt-<run>-*`.

### Task 6: Android background job
Files: `src/background/runner.ts`, `src/platform/types.ts`, `src/core/app.ts`, tests.

- [x] Due routines go to ChatGPT when no Claude account is usable. New answers are announced.

### Task 7: Setup and copy
Files: `src/ui/screens/{CloudSetup,ChatgptCloud,AccountEditor,Accounts,SetupChecklist,SyncCloud,Pairing}.tsx`,
`src/ui/chat/*`, `src/ui/hooks.ts`, `src/i18n/{de,en}.ts`, `EINRICHTUNG.md`, `README.md`.

- [x] Guided steps on PC and phone, ChatGPT accounts can be added on the phone, counters include ChatGPT, bubbles and
  tasks show ChatGPT.

### Task 8: Check and hand over

- [x] Offline world with a pretend ChatGPT: setup, test, chat, task with a plan change, missing right, no answer.
- [x] Pictures at 412 px and desktop width, all tests, `tsc`, i18n, builds (APK first), update 0.6.0 → 0.7.0 with the
  packaged app, four files, short German report.

## Status 2026-12-26 (done)

All 8 tasks are done. Differences from the plan:

- The task text for ChatGPT, the order and the answer live in `src/core/cloud/chatgpt.ts` as `setupMessage`, `order`,
  `helperOrder`, `readAnswer` and `runFiles`. The pull request right is checked by `app.mayOpenPulls()`.
- What the setup page says is decided by pure functions in `src/ui/screens/cloudStatus.ts`.
- Found while walking through the desktop app: jobs that wait for a limit no longer show typing dots, the account card
  shows a cloud pause on the PC too, notices link to the pull request.

Checked in the container: tsc; 1238 tests; the i18n check; the real desktop app in an offline sandbox against a pretend
Claude server, a pretend GitHub and a pretend ChatGPT (missing right, setup, test, chat with a plan change and a memory,
task with a file, question and answer, failure, silence for 31 minutes); the walk-throughs of 0.6.0 again; the packaged
0.7.0 over 0.6.0 (login, name, chat, plan, routines, accounts and connected repo stay, ChatGPT can then be set up and
answers, the QR link gives back the bundled APK); the three Linux packages hold the same `app.asar` and the same APK. The
background job from the APK ran in QuickJS without `Intl`: due routine to ChatGPT, answer, one notification.

Not checkable here: a real ChatGPT account and its scheduled task (how long it takes to start, whether it comments without
asking after "Always allow", whether it reads pictures from the repo), whether Claude's cloud may open pull requests in the
data repo (if not, Claude does the work itself), a real phone.

Notes for the hand-over message: ChatGPT needs Plus or higher; the token needs "Pull requests: Read and write"; ChatGPT can
read everything in the data repo; work in ChatGPT counts towards the same limits as Codex; all devices should be updated,
because 0.6.0 may take over an order that ChatGPT is still working on.
