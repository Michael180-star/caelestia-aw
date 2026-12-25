# Ensemble 0.6 (Day Plan, Week Plan, Streak, App by QR) Implementation Plan

**Goal:** Ensemble gets a day plan and a week plan that Claude can rearrange, knows school and tests from WebUntis, puts
study blocks before tests, turns finished days into a streak, installs its phone app through a QR code, and offers
dictation next to voice mode everywhere.

**Architecture:** Plan items, weekly series, feeds (school, calendar) and the streak are new collections in the existing
store and new documents in the private repo. All plan logic is pure TypeScript under `src/core/plan/` and
`src/core/school/`. Claude reads and changes the plan through two tools; the cloud script answers `list_plan` with the
same code, bundled into `.ensemble/plan.mjs`. The PC main process gets two narrow network helpers (raw requests to
WebUntis, calendar download) and one that shares the bundled APK through a draft release of the private repo.

**Spec:** `docs/specs/2026-12-25-ensemble-plan-design.md`.

## Global constraints

- Hand style: 2 spaces, no semicolons, single quotes, no formatter, comments only when unavoidable. UI copy in German and
  English, checked by the i18n script. User words: „Tagesplan“, „Wochenplan“, „Streak“, „Streak-Schutz“, „Eingang“.
- Days are strings `YYYY-MM-DD` in the device's local time. Week starts on Monday. Weekday numbers are 0–6, 0 = Sunday.
- No secrets in the repo, in logs, in links or in QR codes meant for the camera app. WebUntis credentials only in
  `platform.secrets`.
- A refused WebUntis login is never retried automatically. At most two retries for 429/5xx/network, with back-off.
- Local rules never use Claude's limits. Claude runs only on a message, the „Planen“ button or a due routine.
- Everything synced merges without losing a tick: tombstone wins, later edit wins, the later tick wins, `kept` beats
  `missed`.
- No GitHub Actions, no public release, no new repo, no server.
- Version 0.6.0, versionCode 7. The APK is signed with the existing debug key (SHA-256 `2be077da…dd31`).

## Review focus

1. Two devices act on the same item while one is offline: a tick on the phone survives a rename or move on the PC, and a
   day finished offline still counts after the PC already wrote „missed“.
2. Around midnight, noon and daylight saving changes: a day is never skipped, counted twice or closed early.
3. WebUntis answers with a login page, an empty timetable, a refused exam list or an error: old lessons stay, no login is
   repeated, the message says what to do.
4. A test is moved, cancelled or listed twice: blocks follow, vanish or exist once, and a deleted block never returns.
5. An entry the parser half understands („So, Mathe“, „Zahnarzt um 3“, „Corona-Test“): the chips show the reading before
   it is saved, and one tap takes it back.

## Tasks

### Task 1: Days, types, store, sync
Files: `src/core/plan/days.ts`, `src/core/types.ts`, `src/core/store.ts`, `src/core/sync/{docs,merge}.ts`,
`src/core/plan/actions.ts`, `src/core/defaults.ts`; tests next to them.

- [x] `days.ts`: `addDays(day, n)`, `weekday(day)`, `weekOf(day): string[]` (Mon–Sun), `daysBetween(a, b)`,
  `isDay(text)`, `dateOf(day): Date` (local midnight), `graceEnd(day)` (12:00 local on the next day). Tests cross a month
  end, a year end and both DST changes of 2026/2027.
- [x] Types `DayPart`, `PlanKind`, `PlanItem` (`day`, `part`, `time`, `minutes`, `kind`, `fixed`, `by`, `doneAt`,
  `tickAt?`, `slips?`, `series?`, `exam?`, `examDay?`, `note?`), `PlanSeries` (`days`, `from`, `until?`), `FeedEvent`,
  `Feed`, `DayResult = 'kept' | 'missed'`; `Settings.planStudy`, `Settings.planRemindAt`; `NotifyKind` gains `'plan'`.
- [x] Store collections `plan`, `series`, `feeds`, `streak` (persisted).
- [x] Docs `/plan/<YYYY-MM>.json` (UTC month of `createdAt`), `/series.json`, `/feeds/<id>.json`, `/streak.json`; shared
  settings gain the two plan settings; an older device's settings document must not erase `notify.plan`.
- [x] `mergePlan(a, b)`: `newer` plus the tick with the larger `tickAt` plus the union of `slips`. `mergeStreak`: `kept`
  wins. Feeds: larger `fetchedAt` wins.
- [x] `plan/actions.ts`: `addPlan`, `patchPlan`, `movePlan(id, day, patch?)`, `tickPlan(id, done)`, `removePlan(id)`,
  `restorePlan(item)`, `addSeries`, `patchSeries`, `endSeries(id)`, `setFeed`, `markDays`. An id `<series>@<day>` is
  turned into a real item on first touch, with `createdAt = Date.parse(day)`. Moving an overdue open item appends its
  day to `slips`. Ticking an item without a day gives it today.
- [x] Tests: `'a tick made offline survives a later rename elsewhere'`, `'two devices touching the same occurrence end up
  with one item'`, `'an older device cannot switch off the plan reminder'`.
- [x] Commit `Ensemble: plan items, series, feeds and streak in store and sync`.

### Task 2: Reading the plan
Files: `src/core/plan/view.ts`, test.

- [x] `itemsOn(s, day)`: live items of the day plus unmaterialized series occurrences.
- [x] `schoolOn(s, day): { from, to, lessons, off } | null`, `eventsOn(s, day)`, `holidayOn(s, day)`,
  `examsBetween(s, from, to): Exam[]` (feeds and `test` items, one per subject and day, `ids[]`), `sameSubject(a, b)`
  with a small table of school subjects and their short forms.
- [x] `rowsOn(s, day): PlanRow[]` sorted by time, then part (morning 08:00, afternoon 14:00, evening 19:00), then the
  rest; `overdue(s, today)`; `inbox(s)`; `progressOn(s, day): { done, total }`.
- [x] Tests: cancelled first lesson shortens the school block, all lessons cancelled, series with a moved and a deleted
  occurrence, test known twice.
- [x] Commit.

### Task 3: Entry parser
Files: `src/core/plan/parse.ts`, `src/core/phrases.ts` (shared word lists and the word-boundary helper taken out of
`parseRoutine.ts`), tests.

- [x] `parseEntry(text, now, lang): Entry` with `Entry { title, day, part, time, minutes, repeat, kind, fixed, chips }`,
  `chips: { type: 'day' | 'time' | 'part' | 'minutes' | 'repeat' | 'test', from, to }[]` and
  `parseEntry(text, now, lang, ignore)` where ignored chip types stay in the title.
- [x] Table test with at least 60 German and 25 English sentences, among them every phrase of the spec, plus sentences
  that must stay plain titles („So viel Mathe“, „do the dishes“, „Kapitel 3 lesen“, „50 Vokabeln“).
- [x] `parseEntries(text, …)` splits lines.
- [x] Routine parser tests stay green after the extraction. Commit.

### Task 4: Streak
Files: `src/core/plan/streak.ts`, `src/core/app.ts`, tests.

- [x] `resultOf(items, day, now): DayResult | 'open' | null` using `day === D || slips.includes(D)`, ticks before
  `graceEnd(D)`, items deleted before `graceEnd(D)` left out, tests left out.
- [x] `closeDays(s, now, fresh): Record<string, DayResult>` for the last 30 days; `missed` only when `fresh`; an existing
  `missed` can become `kept`, never the other way round.
- [x] `streakOf(days, today): Streak { current, best, shields, saved, reached, next, todayDone, pending }`; a shield per 7
  kept days in a row, at most 2; `MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365]`.
- [x] `Ensemble.tick` closes days; `fresh` = no repo, or the last successful pull is later than `graceEnd(D)`.
- [x] Tests: neutral days, shield use and refill, noon grace, DST, late phone, deleted and moved items. Commit.

### Task 5: Study blocks
Files: `src/core/plan/study.ts`, `src/core/app.ts`, tests.

- [x] `studyChanges(s, now, titles): { add, patch, remove }`; small test 3 blocks in the 4 days before, big one 5 blocks in
  the 7 days before; 45 min, afternoon; least loaded days, the day before the test always; ids `study-<exam>-<n>`,
  `updatedAt = 1` so any human touch wins; nothing for today after 18:00.
- [x] Moved test, cancelled test, past test, deleted block, block moved by hand, test known twice, switched off.
- [x] Runs after a sync, after feeds change and after plan changes; applies through the plan actions. Commit.

### Task 6: Claude's side
Files: `src/core/plan/{text,change}.ts`, `src/core/tools.ts`, `src/core/prompts.ts`, `src/core/memory.ts`,
`src/core/defaults.ts`, `src/core/cloud/assets/{CLOUD.md,cloud.mjs}`, `src/core/cloud/plan.ts`, `vite.config.ts`,
`src/core/github/setup.ts`, tests.

- [x] `planText(s, now, days): string` as in the spec, `planState(docs)` for the cloud.
- [x] `applyChanges(json, by): string` with `add | set | done | open | remove`, `repeat`, `force`; German result text.
- [x] Tools `list_plan` (`days` 1–28) and `change_plan` (`changes`); `update_settings` gains `study_blocks` and
  `plan_reminder`.
- [x] Vite plugin `virtual:cloud-plan` bundles `src/core/cloud/plan.ts` to text; `cloudFiles()` ships
  `.ensemble/plan.mjs`; `cloud.mjs` answers `list_plan` with it. Test: device text and cloud text are equal for the same
  state.
- [x] Memory topic `planung`; planning rules in the constant part of the system prompt; brief looks at the plan; built-in
  routine `week` (Sunday 18:00, off); `planRequest(kind, lang)` for the button. Commit.

### Task 7: WebUntis
Files: `src/core/school/{untis,totp,fake}.ts`, tests.

- [x] `findSchools(send, text)`, `readSchoolCode(text)`, `fetchSchool(send, login, now): Promise<SchoolData>`;
  `UntisError.reason: 'login' | 'locked' | 'school' | 'denied' | 'busy' | 'offline' | 'broken'`.
- [x] TOTP against the RFC 6238 test vectors (SHA-1).
- [x] Fake server with password login, key login, token, app data, timetable, exams, refusal, HTML answer, 429, empty
  days. Tests for each. Commit.

### Task 8: Calendar links
Files: `src/core/school/calendar.ts`, test; dependency `ical.js` (MPL-2.0).

- [x] `calendarUrl(text)` (`webcal:` to `https:`, only `https`), `parseCalendar(text, from, to): { name, events }`;
  repeating events with exceptions, moved single events, time zones, all-day and multi-day events, test words.
- [x] Commit.

### Task 9: Network helpers and feed engine
Files: `src/platform/types.ts`, `src/platform/{desktop,android}.ts`, `electron/{request,channels,main}.ts`,
`src/core/school/feeds.ts`, `src/core/app.ts`, `src/core/pairing.ts`, tests.

- [x] `platform.untis?(req: RawRequest): Promise<RawResponse>` (only `https://*.webuntis.com`, no redirects, all
  `Set-Cookie` values, 5 MB, 20 s) and `platform.calendar?(url): Promise<string>` (GET, `https`, at most 5 redirects, 5
  MB, must start with `BEGIN:VCALENDAR`).
- [x] `Feeds` class: `connectSchool(login)`, `connectCalendar(url)`, `disconnect(id)`, `refresh(force)`; every 2 h,
  30 min when the plan opens, one device per slot through a claim, errors in `state.feedErrors`.
- [x] Pairing code carries `untis` and `calendar`; codes are found anywhere in a scanned text; the QR text starts with a
  sentence for people who use the camera app. Commit.

### Task 10: Dictation
Files: `src/ui/voice/useDictation.ts`, `src/ui/components/Composer.tsx`, `src/ui/voice/*`, texts, styles, tests for the
pure part (`src/ui/voice/segments.ts`).

- [x] Both buttons always visible when the device has a voice bridge. First tap without model leads through the download.
- [x] Listens segment by segment until stopped; states off, loading, listening, writing. Commit.

### Task 11: Day plan
Files: `src/ui/screens/Plan.tsx`, `src/ui/plan/{DayStrip,DayList,Entry,ItemSheet,Overdue,PlanItemRow}.tsx`,
`src/ui/{state,Nav}.tsx`, `src/ui/screens/ScreenHost.tsx`, `src/styles/plan.css`, `src/i18n/*`.

- [x] Screens `day` and `week` (one page, segmented control), nav entries directly under Routinen with the number of open
  items.
- [x] Entry field with chips, dictation, „Claude“ button; list with time gutter; ticking; sheet; undo in the toast.
- [x] Check with screenshots: phone 412 px, desktop 420 px, desktop 1280 px, dark and light. Commit.

### Task 12: Week plan and settings
Files: `src/ui/plan/{WeekGrid,WeekList,PlanSettings,SchoolSetup}.tsx`, styles, texts.

- [x] Seven columns with drag and drop at ≥ 1240 px (the sidebar takes 260 px), stacked days below; inbox; add per day.
- [x] Settings sheet; school setup with search and the three ways; error texts for every `UntisError`. Commit.

### Task 13: The game
Files: `src/ui/plan/{StreakCard,StreakPage,Celebration}.tsx`, `src/ui/mascot/outfits.ts`, styles, texts.

- [x] Card in the sidebar under „Wochenplan“, page with month view, shields, milestones, rules; celebration once a day;
  outfits worn by all figures. Commit.

### Task 14: Reminders
Files: `src/core/app.ts`, `src/background/runner.ts`, `src/platform/types.ts`, tests.

- [x] PC in `tick()`, phone in the background runner (reads `plan/`, `series.json` once at the reminder time), once a day
  per device, quiet hours, `notify.plan`. Commit.

### Task 15: Phone build and home screen
Files: `android/app/build.gradle`, `android/app/src/main/java/app/ensemble/agent/{MainActivity,HomeShortcut}.java`,
`src/platform/android.ts`, onboarding and settings.

- [x] Release build, not debuggable, `arm64-v8a` and `armeabi-v7a`, signed with the debug key; `x86_64` only with
  `-PensembleEmulator`. Minify only if the emulator run proves it.
- [x] `HomeShortcut.pin()` through `ShortcutManagerCompat`; button at the end of the phone setup and in the settings.
- [x] Emulator: install over 0.5.0, start, day plan, background run, shortcut. Commit.

### Task 16: App by QR code
Files: `electron/phone.ts`, `electron/{channels,main}.ts`, `src/platform/desktop.ts`, `src/ui/screens/PhoneSetup.tsx`,
`src/ui/screens/{Pairing,SyncCloud,SetupChecklist}.tsx`, `src/ui/components/QrCode.tsx`, `electron-builder.yml`, tests.

- [x] `PhoneShare.link({ repo, token }, onProgress)`: find or create the draft release `ensemble-app`, reuse a matching
  asset (name, size, digest), delete other versions, upload, ask for the signed link without following it, check it
  without a token (`PK\x03\x04`), return `{ url, until }`; publish as prerelease only if a draft gives no link.
- [x] Page with two steps, progress, link renewal before it ends, texts for every question Android asks, fallback „APK
  zeigen“.
- [x] A decoder reads the rendered QR at camera-like size. Commit.

### Task 17: Small things
- [x] „Aktualisieren“ on the accounts page re-checks logins (`logins:list` with `fresh`). Commit.

### Task 18: Finish
- [x] `EINRICHTUNG.md`, version 0.6.0 / 7, full suites, offline desktop worlds, phone view, packaged update from 0.5.0,
  own review of the whole diff, builds (APK first), hand-over.

## Status 2026-12-25 (done)

All 18 tasks are done. Some files ended up under other names than planned: dictation is `src/ui/voice/{Dictate.tsx,dictate.ts}`,
the week is `src/ui/plan/{Week,Inbox}.tsx`, the school and calendar setup is `src/ui/plan/SourceSetup.tsx`,
the icon for the home screen is in `Shell.java`.

Checked in the container: tsc; 1135 tests; the i18n check; the real desktop app in an offline sandbox against a pretend
Claude server and a pretend GitHub; the packaged 0.6.0 over 0.5.0 (e-mail login, name, chat, saved task and connected repo
stay, a plan entry reaches the repo also when the app is closed right after it, the bundled APK is uploaded and the QR link
gives back the same file) and over 0.3.1 with a login made in the terminal; the three Linux packages hold the same
`app.asar` and the same APK. On an Android emulator: update over 0.5.0, scan link to installed app, first setup, icon on
the home screen, microphone refused and allowed, evening reminder from the background job, landscape, dictation with a
pretend recognizer.

Not checkable here: a real phone, Chrome's download warning and Play Protect, Google's own speech recognition, a real
Claude account, WebUntis itself (only a pretend server), GitHub's signed links for a private repo and its CORS answers to
the phone, layouts with a WebView from version 140 on, KWallet and gnome-keyring.

Notes for the hand-over message: the first install by QR needs the PC connected to the private repo, otherwise the APK goes
over by hand; Android asks once for the permission to install apps from the browser; developer verification for apps
outside the Play Store is announced worldwide for 2027; the wording of the WebUntis menus is from memory; later phone
versions can only replace the installed app while they are signed with the same debug key, which exists only on the build
machine.
