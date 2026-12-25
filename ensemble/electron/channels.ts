export const INVOKE = [
  'secrets:get',
  'secrets:set',
  'secrets:remove',
  'http:fetch',
  'http:abort',
  'net:untis',
  'net:calendar',
  'app:notify',
  'app:open-external',
  'app:tray',
  'app:chrome',
  'app:quit-ready',
  'setup:take',
  'setup:done',
  'files:put',
  'files:get',
  'files:path',
  'files:ids',
  'files:remove',
  'pc:output-dir',
  'pc:plugins-dir',
  'pc:own-plugins',
  'pc:trash-plugin',
  'pc:browser',
  'pc:browser-install',
  'pc:pick-folder',
  'pc:open-path',
  'pc:save-file',
  'pc:claude-memory',
  'pc:claude-connectors',
  'pc:autostart',
  'phone:app',
  'phone:link',
  'phone:save-app',
  'local:status',
  'local:install',
  'local:start',
  'local:steer',
  'local:stop',
  'local:approve',
  'local:probe',
  'local:logins',
  'local:login',
  'local:login-code',
  'local:cancel-login',
  'local:logout',
  'local:tool-result',
  'voice:status',
  'voice:prepare',
  'voice:transcribe',
  'voice:speak',
  'codex:status',
  'codex:install',
  'codex:login',
  'codex:cancel-login',
  'codex:logout',
  'codex:account',
  'codex:limits',
  'codex:forget',
  'codex:signed-in',
] as const

export const EVENTS = ['local:event', 'local:tool-call', 'local:status', 'local:login-progress', 'app:resume', 'app:note', 'app:quit', 'app:setup', 'phone:progress', 'voice:status', 'codex:status'] as const

export type InvokeChannel = (typeof INVOKE)[number]
export type EventChannel = (typeof EVENTS)[number]

export interface DesktopApi {
  platform: string
  pathFor(file: File): string
  invoke(channel: InvokeChannel, ...args: unknown[]): Promise<unknown>
  on(channel: EventChannel, cb: (...args: never[]) => void): () => void
}
