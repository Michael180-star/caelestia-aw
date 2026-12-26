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

- [ ] `openPull({ title, body, head, base }): Promise<{ number, url }>`, `closePull(n)`, `comments(n, etag?)`:
  `{ comments: { id, body, bot, at }[], etag } | 'unchanged'`, `mayOpenPulls(): Promise<boolean>` (POST with a head branch
  that does not exist: 422 = yes, 403 = no).
- [ ] The fake answers `/pulls`, `/pulls/<n>`, `/issues/<n>/comments`; `pullRights = false` returns GitHub's 403;
  `answer(n, body, bot?)` writes a comment as ChatGPT would.
- [ ] `tokenUrl` asks for `pull_requests=write`.

### Task 2: Order and answer
Files: `src/core/cloud/chatgpt.ts`, `src/core/prompts.ts`, tests.

- [ ] `isGpt(run)`, `gptBranch(run)`, `orderText({ job, system, plan?, tasks? })`, `pullTitle(title)`,
  `setupMessage(repo)`, `readAnswer(comments, jobId, now)` returning `{ started, answer }`, `answerFiles(run, job, answer, at)`.
- [ ] `systemPrompt` knows `where: 'chatgpt'`.
- [ ] Tests for every loose format in the review focus, and that nothing in the module uses `Intl`.

### Task 3: Hub
Files: `src/core/cloud/{hub,protocol}.ts`, tests.

- [ ] `RunInfo.pr`; `dispatch` for `kind === 'chatgpt'`: commit, branch, pull request, then job and run info in one commit.
  A failure after the pull request closes it again. Resume is always `ResumeGone`, ChatGPT runs are never warm.
- [ ] `collectOnce` reads the comments of open ChatGPT runs, writes the step „ChatGPT arbeitet daran“ and translates the
  answer. Requests on pull requests never change the general sync status.
- [ ] Patience: 30 minutes without a sign, 3 hours after the start; then `cloudBlockedUntil` for five hours.
- [ ] `cancel`, `moved` and `cleanup` close the pull request and delete the branch.

### Task 4: Accounts and flow
Files: `src/core/{accounts,runner,app,types,defaults}.ts`, `src/core/sync/docs.ts`, tests.

- [ ] `cloudReady` for ChatGPT, `rank('cloud')` puts it last, setting `standIn` (default on), `cloudError: 'rights'`.
- [ ] `testCloud` and `cloudResult` for ChatGPT, `pullRights()` for the setup page, answers carry the ChatGPT account.

### Task 5: Claude hands over in the cloud
Files: `src/core/cloud/assets/{cloud.mjs,CLOUD.md}`, `src/core/prompts.ts`, tests.

- [ ] `chatgpt <auftrag> <datei> [titel]`, `antwort <auftrag> <nummer>`; a missing right or a failing `gh` prints that
  Claude does it itself. The job says whether ChatGPT is available. Cleanup deletes `claude/gpt-<run>-*`.

### Task 6: Android background job
Files: `src/background/runner.ts`, `src/platform/types.ts`, `src/core/app.ts`, tests.

- [ ] Due routines go to ChatGPT when no Claude account is usable. New answers are announced.

### Task 7: Setup and copy
Files: `src/ui/screens/{CloudSetup,ChatgptCloud,AccountEditor,Accounts,SetupChecklist,SyncCloud,Pairing}.tsx`,
`src/ui/chat/*`, `src/ui/hooks.ts`, `src/i18n/{de,en}.ts`, `EINRICHTUNG.md`, `README.md`.

- [ ] Guided steps on PC and phone, ChatGPT accounts can be added on the phone, counters include ChatGPT, bubbles and
  tasks show ChatGPT.

### Task 8: Check and hand over

- [ ] Offline world with a pretend ChatGPT: setup, test, chat, task with a plan change, missing right, no answer.
- [ ] Pictures at 412 px and desktop width, all tests, `tsc`, i18n, builds (APK first), update 0.6.0 → 0.7.0 with the
  packaged app, four files, short German report.

## Status

In work.
