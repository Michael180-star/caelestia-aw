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
  (off), device-local like other PC settings. On Linux, Playwright MCP switches Chromium's sandbox off for its own build;
  Ensemble switches it back on (`PLAYWRIGHT_MCP_SANDBOX`) when one test launch per app start shows it works.
  `browser_run_code_unsafe`, which runs code in the server process, is always disallowed.
- **Hand-over:** tool `hand_over` (instruction text) shows a card "Du bist dran" with "Fertig" and "Abbrechen" and waits;
  it reuses the approval path (`approval` event, `respondApproval`), so it works with every permission level and shows up
  as "braucht dich".
- **Adaptive:** in-app tools `update_settings` (appearance, tone, length, proactivity, address, language, quiet hours,
  adding rules) and `forget` (memory lines containing a text). Removing rules, instructions, permissions, terminal,
  folders, plugins, budgets, model, accounts and the PC switches stay with the human. A chat relayed from another device
  cannot change this device's look. On the PC, Claude builds plugins in `<userData>/plugins/<name>/` (Claude Code plugin
  format). Those that hold only skills (no hooks, MCP servers, agents, commands or `allowed-tools`) load on each run, and
  `reload_extensions` loads new ones and re-reads skills inside the running session (`reloadSkills`, `reloadPlugins`);
  anything more waits until the human allows it in Connections, where these plugins can also be moved to the trash.
  `forget` and `see_screen` go through the normal permission check, the other app tools are allowed up front.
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

## Status 2026-12-19 (done)

All six tasks are done. The user's desktop is KDE Plasma, so screenshots go through Spectacle there; Hyprland and Sway keep
`grim`, everything else uses Electron's `desktopCapturer`. The phone has no screen tool.

Checked in the container: tsc; all tests; i18n and CSS checks; `dist:linux` and the APK; the packaged Playwright MCP CLI
(`--version` 0.0.87) and a navigate plus snapshot with the packaged copy, run by Electron's own Node; `reloadPlugins` and
`reloadSkills` against the bundled Claude Code without a key; the browser helpers against real processes (snap wrapper
skipped, a stale profile lock whose PID was reused frees the slot, a live one does not, the sandbox only when the test
launch works).

Not checkable here: the real Chromium download (cdn.playwright.dev is blocked in the container), Spectacle and KWallet on
KDE, a sandboxed Chromium launch (the container runs as root), `desktopCapturer` on Windows and macOS, the APK on a phone.

Review: an outside agent read the phase 2 diff without context, then a line-by-line self-review. Fixed from both:
`browser_run_code_unsafe` disallowed; Claude-built plugins with more than skills wait for the human; `forget` and
`see_screen` no longer allowed up front; `update_settings` no longer removes rules or rewrites instructions and leaves
another device's look alone; typed browser text kept out of approval details; Ubuntu's snap wrapper skipped; profile locks
checked against the owner's command line; the downloaded Chromium sandboxed where possible; credentials blanked for the
browser process; a failed start no longer keeps a profile slot; an empty hand-over is refused.

Notes for the hand-over message: several subscriptions in one app are at the user's own risk; the cloud needs an API key
and costs money; web search costs $10 per 1000 searches; subscription tokens come from `claude setup-token`; secrets stay
on each device; Actions must be enabled in the fork for the builds; the shortcut goes in KDE's System Settings; Android is
untested on a real phone; no connectors in the cloud; KWallet on KDE, otherwise gnome-keyring or another Secret Service;
the Android background key sits in SharedPreferences; there is no "always allow"; only safe file types open directly; a
relay continues at the next PC start; PC engine errors are German only; several PCs can work in parallel; the limit query
uses an experimental SDK function; approvals only work on the device running the job; no voice mode; Hanken Grotesk
stands in for the original font; the Claude Code session list was not built; Spectacle is needed on KDE; the browser
profile is separate from the user's own browser; plugins and skills Claude builds live on that PC only.
