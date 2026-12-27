# Ensemble 0.8 (Learning) Implementation Plan

**Goal:** A native learning tool in Ensemble: study sets in a readable text format, short offline rounds with nine kinds of
exercises, repetition aimed at the exam day, sets built by Claude or ChatGPT from the user's files or a Teams folder, and a
guideline file that keeps every set good.

**Architecture:** Everything that decides something is a pure module in `src/core/learn/` (format, chemistry, calculator,
answer check, FSRS, round, progress). The store gets `subjects`, `sets` and `reviews`, synced as documents under
`state/learn/`. Three Ensemble tools connect the model to it; in the cloud `cloud.mjs` uses the same code, bundled as
`learn.mjs`. The page, the round and the editor live in `src/ui/learn/`. Teams files come through an own browser window
with its own session in `electron/teams.ts`.

**Spec:** `docs/specs/2026-12-26-ensemble-lernen-design.md`.

## Global constraints

- Hand style: 2 spaces, no semicolons, single quotes, no formatter, comments only when unavoidable. UI copy in German and
  English, checked by the i18n script.
- Existing data keeps working without any step. Version 0.8.0, versionCode 9, APK signed with the existing debug key
  (SHA-256 `2be077da…dd31`).
- `src/core/learn/*` runs in the app, in Node 22 (`learn.mjs`) and without `Intl` surprises: numbers are formatted by own
  code.
- Public repo: no names, no school, no personal preferences that identify someone. Test names „Alex“, „Testschule“.
- Set ids `l…`, subject ids `f…`, exercise ids four characters `[0-9a-z]`.
- Limits: 200 exercises per set, 300 KB per set, 12 tasks per round, SVG up to 20 KB.

## Review focus

1. A right answer in another notation (decimal comma, `·10^-3`, subscripts, synonyms, extra spaces) counts as right; a wrong
   chemical name with one letter of difference (`Sulfit` for `Sulfat`) does not.
2. A set arrives with broken parts (missing marker, wrong `Probe`, unbalanceable equation, unknown value, LaTeX with braces,
   Windows line ends, a code fence around everything): good exercises are kept, each problem names line and reason.
3. The same set is saved again after small edits, on another device, or while a round is running: ids and progress survive,
   nothing is doubled.
4. Exam today, exam moved, exam over, no exam, subject only typed in: due dates and „Bereit“ stay sensible, never NaN.
5. Teams: login page instead of an answer, expired session, folder renamed or deleted, 500 files, names with `#`, `%`, `'`
   and umlauts, a link that is not a folder: a clear text, no crash, no file taken twice.

## Tasks

### Task 1: Chemistry and calculator
Files: `src/core/learn/{chem,calc}.ts`, tests.

- [x] `readFormula(text): { atoms, charge } | null` (brackets, `^2-`, `·5 H2O`, sub- and superscripts, state in brackets,
  `e-`), `molarMass(text): number | null`, `readEquation(text): { left, right } | null` with `{ text, n, atoms, charge }`,
  `balance(eq): number[] | null`, `tally(eq, coefficients)`: per element and charge left and right.
- [x] Atomic masses compared with `periodictable` and `chemical-elements` in the scratchpad.
- [x] `readNumber(text)`, `evaluate(expression, values)`, `showNumber(x, digits)`; functions `ln log lg exp sqrt abs min max`,
  constants `R F NA`, `M(...)` with a formula or a text value.

### Task 2: Format
Files: `src/core/learn/{types,format}.ts`, `src/core/learn/examples/*.md`, tests.

- [x] `readSet(text): { set: Draft, problems: Problem[] }`, `printSet(set)`, `printExercise(ex)`, `readExercise(text)`,
  `fill(text, values)` for `<…>`, `draw(ex, random)` for the numbers of a calculation.
- [x] Every rule from the table in the spec is one test. `readSet(printSet(set))` returns the same set.

### Task 3: Answers
Files: `src/core/learn/check.ts`, tests.

- [x] `sameText(given, wanted[], words)`: `'right' | 'typo' | 'wrong'`, `checkGap`, `checkCalc` with hints, `checkBalance`,
  `checkOrder`, `checkSort`, `checkChoice`.

### Task 4: Repetition and round
Files: `src/core/learn/{recall,progress,round}.ts`, tests.

- [x] `review(state | null, grade, now)`, `recall(state, at)` equal to `ts-fsrs` 5.4.2 on recorded sequences.
- [x] `examOf(s, subject, now)`, `inExam(set, exam)`, `dueAt(review, examDay)`, `ready(set, reviews, at)`, `nextStep(s, now)`.
- [x] `startRound({ sets, reviews, mode, now, examDay, seed })`, `answered(round, result)`, `formOf(ex, review, set)`.

### Task 5: Store and sync
Files: `src/core/{types,store}.ts`, `src/core/sync/{docs,merge}.ts`, `src/core/learn/actions.ts`, tests.

- [x] `subjects`, `sets`, `reviews`; `/learn/subjects.json`, `/learn/sets/<id>.json`, `/learn/progress/<id>.json`; the newer
  review wins per exercise; deleted sets take their progress along.
- [x] `saveSet(draft, { replace })` keeps ids (own id, else same question), returns added, changed, unchanged.

### Task 6: Tools and guideline
Files: `src/core/{toolSpecs,tools,prompts,memory}.ts`, `src/core/learn/{text,build}.ts`, `src/core/learn/assets/LERNEN.md`,
`src/core/cloud/{learn,bundle,chatgpt}.ts`, `src/core/cloud/assets/{cloud.mjs,CLOUD.md}`, `src/core/github/setup.ts`,
`electron/local/engine.ts`, tests.

- [x] `learn_guide`, `list_learning(set?)`, `save_study_set(file | text, replace?)` on the PC, in the cloud and for ChatGPT.
- [x] Every example in `LERNEN.md` passes `readSet` without problems (test).
- [x] Memory topic `lernen`.

### Task 7: Formulas
Files: `src/ui/math/*`, `src/ui/chat/Markdown.tsx`, `vite.config.ts`.

- [x] KaTeX with mhchem, loaded on demand, only woff2 fonts; `Rich` for exercise text, formulas in chat and cheat sheet.

### Task 8: Page
Files: `src/ui/learn/*`, `src/ui/{Nav,App,state}.tsx`, `src/ui/screens/ScreenHost.tsx`, `src/styles/learn.css`, texts.

- [x] Overview, subject, set, new topic, editor, cheat sheet, guideline page.

### Task 9: Round
Files: `src/ui/learn/round/*`, tests for the reducer parts.

- [x] All nine kinds, feedback, repeat until right, trial exam, end screen, keyboard, reduced motion, 412 px and desktop.

### Task 10: Office text
Files: `src/core/learn/office.ts`, `src/ui/files/attach.ts`, tests.

- [x] `officeText(name, bytes)` for PPTX, DOCX and XLSX; attached next to the original when a set is built.

### Task 11: Teams
Files: `electron/teams.ts`, `src/core/learn/teams.ts`, `src/platform/*`, `src/ui/learn/Material.tsx`, tests.

- [x] `folderOf(url)`, `listFolder`, `loadFile` against a pretend SharePoint; window with bar; silent renewal; new files.

### Task 12: Plan, streak, Claude
Files: `src/core/learn/{plan,ask}.ts`, `src/core/plan/text.ts`, `src/ui/plan/*`, tests.

- [x] Study block opens the round, a round ticks the block or adds a done entry, explanation and grading by Claude in the
  subject's channel, dictation, learning line in `list_plan`.

### Task 13: Hand-over
- [x] README, EINRICHTUNG, all checks, pictures, offline worlds, builds (APK first), update 0.7.0 → 0.8.0, four files.

## Status 2026-12-27 (done)

All 13 tasks are done. Differences from the plan:

- „Genauer erklären“ and „Claude prüfen lassen“ live in `src/core/learn/ask.ts`. Everything about a subject goes into one
  channel („Lernen: …“). After an hour of rest it starts a fresh conversation, so a question about today's topic does not
  carry weeks of history along. What only Claude needs to know stays out of the chat (`aside` in `runner.send`).
- In the app the exercises are called „Fragen“, because „Aufgaben“ already means work Claude does.
- `Folder.seen` holds hashes of path and date, not the names, so a folder with hundreds of files stays small in the sync.

Checked in the container: tsc; 1561 tests; the i18n check; FSRS against `ts-fsrs` 5.4.2; every page and round at 412 px and
1280 px in both themes, and a round with the keyboard alone; the real desktop app in an offline sandbox against a pretend
Claude server, a pretend GitHub and a pretend Microsoft (sign-in, folder, building a set, new files, expired sign-in,
sign-out, a round with questions to Claude and marking); the phone background job in QuickJS; the packaged update
0.7.0 → 0.8.0 with a second device that stays on 0.7.0; the phone app in an emulator, updated from 0.6.0, with a round
played by real taps and the on-screen keyboard.

Found in the emulator: formulas stayed plain text for minutes on a slow phone. React's retries after `Suspense` never
expire, and every step of a moving figure interrupted them. Formulas now load through a small store (`late.ts`), whose
updates cannot be interrupted.

Not checkable here: a real Microsoft school account and what a school allows, real SharePoint answers, a real phone, and how
good a set, an explanation or a mark by the real Claude is.

Left for later: a round that Android kills in the background starts anew (answers given so far are kept, except in a trial
exam).
