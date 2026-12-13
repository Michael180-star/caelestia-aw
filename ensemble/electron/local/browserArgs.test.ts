import { expect, test } from 'vitest'
import { browserArgs, lockPid } from './browserArgs'

const base = { cli: '/app/cli.js', profile: '/data/browser/profile-1', output: '/data/browser/output' }

test('runs headless with its own profile and absolute file paths', () => {
  expect(browserArgs({ ...base, headless: true, browser: { kind: 'chrome', path: '/opt/google/chrome/chrome' } })).toEqual([
    '/app/cli.js',
    '--user-data-dir',
    '/data/browser/profile-1',
    '--output-dir',
    '/data/browser/output',
    '--output-max-size',
    String(200 * 1024 * 1024),
    '--file-paths',
    'absolute',
    '--headless',
  ])
})

test('picks the browser by kind and shows the window when visible', () => {
  const tail = (kind: 'system' | 'edge' | 'bundled', path: string | null, headless = false) => browserArgs({ ...base, headless, browser: { kind, path } }).slice(9)
  expect(tail('system', '/usr/bin/chromium')).toEqual(['--executable-path', '/usr/bin/chromium'])
  expect(tail('edge', null)).toEqual(['--browser', 'msedge'])
  expect(tail('bundled', null, true)).toEqual(['--headless', '--browser', 'chromium'])
})

test('reads the process id from a Chromium profile lock', () => {
  expect(lockPid('archbox-48213')).toBe(48213)
  expect(lockPid('my-host-name-7')).toBe(7)
  expect(lockPid('archbox')).toBeNull()
  expect(lockPid(null)).toBeNull()
})
