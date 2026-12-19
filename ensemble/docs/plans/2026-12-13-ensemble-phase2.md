# Ensemble Phase 2 Implementation Plan

**Goal:** On the PC, Claude can look at the screen, drive its own browser in the background (visible on request, with a
hand-over to the human), and rebuild itself on request: settings, memory, skills and plugins, reloaded in the running
session.

**Architecture:** Screen, browser and hand-over are PC-only and live in the Electron main process next to the Claude Code
run they belong to. Settings and memory changes are in-app tools like the Phase 1 tools, so both engines get them.
The browser is Microsoft's Playwright MCP server, shipped inside the app and started by Claude Code with Electron's own
Node, so nothing has to be installed besides a Chromium-type browser.

**Spec:** `docs/specs/2026-12-12-ensemble-design.md`, section "Phase 2".

## Decisions

- **Screen:** tool `see_screen` (`active` = screen with the focus, `all`). KDE Plasma, the user's desktop:
  `spectacle -b -n -m|-f -o <file>`. Hyprland and Sway: `grim -o <focused output> -` (focused output from
  `hyprctl -j monitors` or `swaymsg -t get_outputs`). Elsewhere Electron's `desktopCapturer`. Images are scaled to at most
  1568 px on the long edge and sent as JPEG. Setting `screen`, on by default, only on the PC.
- **Browser:** `@playwright/mcp` (pinned) plus `playwright-core`, copied to `resources/browser` by electron-builder. MCP server
  name `browser`, so its tools are `mcp__browser__browser_*`. Browser choice: Google Chrome via Playwright's default
  channel; else the first Chromium-type browser on `PATH` (`chromium`, `google-chrome-stable`, `brave`, …) via
  `--executable-path`; else Playwright's own Chromium (`--browser chromium`), which the PC screen installs into `<userData>/browser/downloads`
  (own `PLAYWRIGHT_BROWSERS_PATH`, `install-browser --no-shell chromium`). Profiles live
  under `<userData>/browser/profile-<n>`; each running run holds its own slot, so parallel tasks never share a locked
  profile and logins stay in slot 1. Headless unless `browserVisible` is on. Settings `browser` (on) and `browserVisible`
  (off), device-local like other PC settings.
- **Hand-over:** tool `hand_over` (instruction text) shows a card "Du bist dran" with "Fertig" and "Abbrechen" and waits;
  it reuses the approval path (`approval` event, `respondApproval`), so it works with every permission level and shows up
  as "braucht dich".
- **Adaptive:** in-app tools `update_settings` (appearance, tone, length, proactivity, address, language, quiet hours,
  instructions, rules) and `forget` (memory lines containing a text). Permissions, terminal, folders, plugins, budgets,
  model, accounts and the PC switches stay with the human. On the PC, skills go to `~/.claude/skills/<name>/SKILL.md`,
  plugins to `<userData>/plugins/<name>/` (Claude Code plugin format); every plugin there is loaded on each run, and
  `reload_extensions` loads new ones and re-reads skills inside the running session (`reloadSkills`, `reloadPlugins`).
  The Connections screen lists these plugins and can move one to the trash.
- **Claude Code sessions on the PC** (listing and resuming them) stay out of this phase.

## Tasks

### Task 1: Settings and run request
- `Settings`: `screen: boolean`, `browser: boolean`, `browserVisible: boolean`; defaults `true`, `true`, `false`.
- `LocalRunRequest`: `screen: boolean`, `browser: { visible: boolean } | null`; `LocalEngine` fills them from settings.
- Settings screen, permissions section on desktop: three toggles; "Browser sichtbar" only while the browser is on.

### Task 2: Screen (`electron/local/screen.ts`)
- `captureScreen(which: 'active' | 'all'): Promise<{ data: string; width: number; height: number }[]>` (base64 JPEG).
- Pure helper in `electron/local/screenSource.ts`: `focusedOutput(hyprctlJson: string): string | null`, tested.

### Task 3: Browser (`electron/local/browser.ts`, pure parts in `electron/local/browserArgs.ts`)
- `browserArgs(o: { headless: boolean; profile: string; output: string; executable: string | null; fallback: boolean }): string[]`, tested.
- `findBrowser(): Promise<{ kind: 'chrome' | 'system' | 'bundled' | 'none'; path: string | null }>`.
- `browserServer(slot: number, visible: boolean): Promise<McpStdioServerConfig>`; `installBrowser(report)`.
- IPC `pc:browser` (status) and `pc:browser-install`; the PC screen shows which browser is used and offers the install.
- `electron-builder.yml` `extraResources` for `@playwright/mcp` and `playwright-core`.

### Task 4: Native tools in the run (`electron/local/native.ts`)
- `see_screen`, `hand_over`, `reload_extensions` registered on the `ensemble` MCP server next to the app tools.
- `LocalRuns` keeps the `Query` and the browser slot per run; hand-over resolves through `approve(runId, id, allow)`.
- Approval card: hand-over variant (title, buttons, states).

### Task 5: Adaptive tools
- `forget(docs, text, topic?) → Record<path, content>` in `memory.ts`; tool `forget`.
- `settingsPatch(input, settings) → { patch, changed, errors }` in `tools.ts`; tool `update_settings`.
- `pluginsDir()`, `ownPlugins()`, `trashPlugin(path)` in `electron/pc.ts`; own plugins load on every run.
- Prompt: section "Dich selbst umbauen"; on the PC, capabilities and paths for screen, browser, skills and plugins.

### Task 6: Labels, docs, checks
- Activity labels for the new tools and for `mcp__browser__*` (host or element as detail).
- i18n de/en, README.
- `tsc`, `vitest`, Electron build, `dist:linux` with the browser resources, APK.

## Review Focus

- A second task starting while the first one has the browser open must not fail on a locked profile.
- Spectacle or `grim` missing, `hyprctl` missing, or another Wayland compositor: the screen tool still answers.
- No Chromium-type browser on the PC: the tool error says what to do, the PC screen offers the install.
- `update_settings` must never widen what the agent may do (permissions, budgets, folders, model).
- `forget` must reach other devices: the line has to disappear in the three-way merge, not come back.

## Status 2026-12-13 (paused)

Paused on request to keep some usage limit. Everything below "Done" is in the WIP commit; tsc is clean and all 139 tests pass.

Done:
- Settings `screen`, `browser`, `browserVisible` with toggles; `LocalRunRequest.screen` and `.browser`.
- Screen capture in `electron/local/screen.ts` and `screenSource.ts`: grim on Hyprland and Sway, desktopCapturer elsewhere; tests.
- Browser in `electron/local/browser.ts` and `browserArgs.ts`: Chrome, Edge on Windows, Chromium-type browsers on PATH, else the bundled Chromium in `<userData>/browser/downloads` (`install-browser --no-shell chromium`, own `PLAYWRIGHT_BROWSERS_PATH`); profile slots; tests. Checked in the container: `--browser chromium --headless` with that cache starts and returns snapshots.
- Native tools in `electron/local/native.ts` (`see_screen`, `hand_over`, `reload_extensions`), wired in `engine.ts`: browser MCP server per run with its own profile slot, browser output folder in `additionalDirectories`, a prompt note when no browser is installed, hand-over as an approval with id `handover-…`, reload as `reloadPlugins` (adds new own plugins) then `reloadSkills`. Reload checked with a dry run against the bundled Claude Code, without key or network.
- Tools `update_settings` and `forget` with tests; `pluginsDir`, `ownPlugins`, `trashPlugin` in `electron/pc.ts`, not yet over IPC.
- UI: hand-over card („Du bist dran“, Fertig/Abbrechen), task line, notification, activity labels for the browser and the new tools in de and en, test for the browser labels.

Next, in this order:
1. Prompts: replace `outputDir` in `PromptContext` and `RunnerDeps` with `dirs?: { output: string; plugins: string }`; `app.ts` fills both from the PC bridge. Section „Dich selbst anpassen“ (remember, forget, „arbeitsweise“, what `update_settings` may change and what only the human sets) replaces the two remember bullets. Section „Auf diesem PC“: output folder, `see_screen` when `screen`, the browser visible or hidden when `browser`, `hand_over` (with a hidden browser: ask with `ask_user` to switch on „Browser sichtbar“, it applies from the next message), plugins in `dirs.plugins/<name>/` with `.claude-plugin/plugin.json` and `skills/<skill>/SKILL.md`, then `reload_extensions`. New `src/core/prompts.test.ts`.
2. IPC `pc:plugins-dir`, `pc:own-plugins`, `pc:trash-plugin`, `pc:browser`, `pc:browser-install` in `channels.ts`, `main.ts`, `desktop.ts` and `PcBridge` (`BrowserStatus` exists).
3. UI: This PC gets a Browser section (name per kind, path; when nothing is found: Install, about 400 MB, „Wird installiert …“); Connections lists the plugins Claude built, with a trash button.
4. `electron-builder.yml` `extraResources`: `node_modules/@playwright/mcp` and `node_modules/playwright-core` to `browser/node_modules/…`; check in `release/linux-unpacked/resources` and run the CLI there with `ELECTRON_RUN_AS_NODE=1 … --version`.
5. README: grim for screenshots on Hyprland and Sway, the browser and its install, the plugins folder.
6. tsc, vitest, i18n and CSS checks, builds; outside review agent on the phase 2 diff, then a line-by-line self-review; commit, push, `dist:linux` and APK, hand-over message.

Notes for the hand-over message: several subscriptions in one app are at the user's own risk; the cloud needs an API key and costs money; web search costs $10 per 1000 searches; subscription tokens come from `claude setup-token`; secrets stay on each device; Actions must be enabled in the fork for the builds; the Hyprland bind for the shortcut; Android is untested on a real phone; no connectors in the cloud; Linux needs gnome-keyring or another Secret Service; the Android background key sits in SharedPreferences; there is no "always allow"; only safe file types open directly; a relay continues at the next PC start; PC engine errors are German only; several PCs can work in parallel; the limit query uses an experimental SDK function; approvals only work on the device running the job; no voice mode; Hanken Grotesk stands in for the original font; the Claude Code session list was not built; grim is needed on Hyprland and Sway; the browser profile is separate from the user's own browser; plugins and skills Claude builds live on that PC only.
