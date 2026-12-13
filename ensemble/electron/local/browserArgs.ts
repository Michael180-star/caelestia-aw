import type { BrowserStatus } from '../../src/platform/types'

export const SYSTEM_BROWSERS = ['chromium', 'chromium-browser', 'google-chrome-stable', 'brave', 'brave-browser', 'microsoft-edge-stable', 'vivaldi-stable']

const OUTPUT_LIMIT = 200 * 1024 * 1024

export function browserArgs(o: { cli: string; headless: boolean; profile: string; output: string; browser: Pick<BrowserStatus, 'kind' | 'path'> }): string[] {
  const pick =
    o.browser.kind === 'system' && o.browser.path ? ['--executable-path', o.browser.path] : o.browser.kind === 'edge' ? ['--browser', 'msedge'] : o.browser.kind === 'bundled' ? ['--browser', 'chromium'] : []
  return [o.cli, '--user-data-dir', o.profile, '--output-dir', o.output, '--output-max-size', String(OUTPUT_LIMIT), '--file-paths', 'absolute', ...(o.headless ? ['--headless'] : []), ...pick]
}

export function lockPid(target: string | null): number | null {
  const pid = Number(/-(\d+)$/.exec(target ?? '')?.[1])
  return pid > 0 ? pid : null
}
