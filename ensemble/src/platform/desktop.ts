import type { DesktopApi, InvokeChannel } from '../../electron/channels'
import type { ProxyResponse } from '../../electron/http'
import type { Connector, RunEvent, ToolCall, UsageSnapshot } from '../core/types'
import type { BrowserStatus, ChatgptLogin, ClaudeLogin, CodexInstall, LocalStatus, LoginProgress, OwnPlugin, PhoneLink, PhoneProblem, Platform, RawResponse, SetupRequest, TeamsPick } from './types'
import { uid } from '../core/ids'
import { TeamsError, type Listing, type TeamsProblem } from '../core/learn/teams'
import { requestParts, toResponse } from './http'
import { desktopVoice } from './voice/desktop'

const NAMES: Record<string, string> = { linux: 'Linux-PC', win32: 'Windows-PC', darwin: 'Mac' }

export function desktopPlatform(api: DesktopApi): Platform {
  const invoke = <T = void>(channel: InvokeChannel, ...args: unknown[]) => api.invoke(channel, ...args) as Promise<T>

  const proxyFetch: typeof fetch = async (input, init) => {
    const { signal, ...req } = await requestParts(input, init)
    const id = uid('http')
    const abort = () => void invoke('http:abort', id)
    signal.addEventListener('abort', abort, { once: true })
    try {
      const res = await invoke<ProxyResponse>('http:fetch', id, req)
      return toResponse(res.status, res.headers, res.body, res.statusText)
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  const teams = async <T>(channel: InvokeChannel, ...args: unknown[]): Promise<T> => {
    const answer = await invoke<{ value: T } | { problem: TeamsProblem }>(channel, ...args)
    if ('problem' in answer) throw new TeamsError(answer.problem)
    return answer.value
  }

  return {
    kind: 'desktop',
    name: NAMES[api.platform] ?? 'PC',
    fetch: proxyFetch,
    files: {
      put: (id, name, data) => invoke('files:put', id, name, data),
      get: (id, name) => invoke<Uint8Array | null>('files:get', id, name),
      path: (id, name) => invoke<string | null>('files:path', id, name),
      ids: () => invoke<string[]>('files:ids'),
      remove: (ids) => invoke('files:remove', ids),
    },
    secrets: {
      get: (key) => invoke<string | null>('secrets:get', key),
      set: (key, value) => invoke('secrets:set', key, value),
      remove: (key) => invoke('secrets:remove', key),
    },
    notify: (n) => invoke('app:notify', n),
    openExternal: (url) => invoke('app:open-external', url),
    untis: (req) => invoke<RawResponse>('net:untis', req),
    calendar: (url) => invoke<RawResponse>('net:calendar', url),
    saveFile: (name, data) => invoke<string>('pc:save-file', name, data),
    onResume: (cb) => api.on('app:resume', cb),
    onNote: (open) => api.on('app:note', open),
    onQuit: (cb) => void api.on('app:quit', () => void cb().catch(() => undefined).then(() => invoke('app:quit-ready'))),
    phone: {
      app: () => invoke<{ version: string; size: number } | null>('phone:app'),
      link: (repo, token) => invoke<PhoneLink | { problem: PhoneProblem }>('phone:link', repo, token),
      onProgress: (cb) => api.on('phone:progress', (share: number) => cb(share)),
      saveApp: () => invoke<string>('phone:save-app'),
    },
    teams: {
      pick: (from, bar) => invoke<TeamsPick | null>('teams:pick', from, bar),
      list: (place) => teams<Listing>('teams:list', place),
      load: (place, path) => teams<Uint8Array>('teams:load', place, path),
      signOut: () => invoke('teams:sign-out'),
    },
    voice: desktopVoice(api),
    codex: {
      status: () => invoke<CodexInstall>('codex:status'),
      install: () => invoke<CodexInstall>('codex:install'),
      login: (account) => invoke<ChatgptLogin>('codex:login', account),
      cancelLogin: (account) => void invoke('codex:cancel-login', account),
      logout: (account) => invoke('codex:logout', account),
      account: (account) => invoke<ChatgptLogin | null>('codex:account', account),
      limits: (account) => invoke<UsageSnapshot | null>('codex:limits', account),
      forget: (account) => invoke('codex:forget', account),
      signedIn: () => invoke<string[]>('codex:signed-in'),
      onStatus: (cb) => api.on('codex:status', (s: CodexInstall) => cb(s)),
    },
    local: {
      status: () => invoke<LocalStatus>('local:status'),
      install: () => invoke<LocalStatus>('local:install'),
      start: (req) => invoke<'started' | 'gone'>('local:start', req),
      steer: (runId, text) => void invoke('local:steer', runId, text),
      stop: (runId) => void invoke('local:stop', runId),
      approve: (runId, id, allow) => void invoke('local:approve', runId, id, allow),
      probe: (kind, secret, login) => invoke<UsageSnapshot | null>('local:probe', kind, secret, login),
      logins: (check) => invoke<ClaudeLogin[]>('local:logins', check),
      login: (email) => invoke<ClaudeLogin>('local:login', email),
      loginCode: (code) => void invoke('local:login-code', code),
      cancelLogin: () => void invoke('local:cancel-login'),
      logout: (login) => invoke('local:logout', login),
      onLoginProgress: (cb) => api.on('local:login-progress', (p: LoginProgress) => cb(p)),
      onEvent: (cb) => api.on('local:event', (runId: string, e: RunEvent) => cb(runId, e)),
      onToolCall: (cb) =>
        api.on('local:tool-call', async (id: string, runId: string, call: Omit<ToolCall, 'threadId'>) => {
          const text = await cb(runId, call).catch((e: unknown) => `Fehler: ${e instanceof Error ? e.message : String(e)}`)
          void invoke('local:tool-result', id, text)
        }),
      onStatus: (cb) => api.on('local:status', (s: LocalStatus) => cb(s)),
    },
    pc: {
      outputDir: () => invoke<string>('pc:output-dir'),
      pluginsDir: () => invoke<string>('pc:plugins-dir'),
      ownPlugins: () => invoke<OwnPlugin[]>('pc:own-plugins'),
      trashPlugin: (path) => invoke('pc:trash-plugin', path),
      browser: () => invoke<BrowserStatus>('pc:browser'),
      installBrowser: () => invoke<BrowserStatus>('pc:browser-install'),
      pickFolder: () => invoke<string | null>('pc:pick-folder'),
      pathFor: (file) => api.pathFor(file),
      openPath: (path) => invoke('pc:open-path', path),
      claudeMemory: () => invoke<string>('pc:claude-memory'),
      claudeConnectors: () => invoke<Connector[]>('pc:claude-connectors'),
      setAutostart: (on) => invoke('pc:autostart', on),
      setTray: (on, labels) => invoke('app:tray', on, labels),
      setChrome: (color, symbol) => invoke('app:chrome', color, symbol),
      takeSetup: () => invoke<SetupRequest | null>('setup:take'),
      setupDone: (path, ok) => invoke('setup:done', path, ok),
      onSetup: (cb) => api.on('app:setup', cb),
    },
  }
}
