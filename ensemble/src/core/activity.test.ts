import { expect, it } from 'vitest'
import { approvalFor, describeTool } from './activity'

it('describes local and cloud tools the same way', () => {
  expect(describeTool('Bash', { command: 'ls -la' })).toEqual({ label: 'bash', detail: 'ls -la' })
  expect(describeTool('bash', { command: 'ls -la' })).toEqual({ label: 'bash', detail: 'ls -la' })
  expect(describeTool('Read', { file_path: '/home/m/notes/plan.md' })).toEqual({ label: 'read', detail: 'plan.md' })
  expect(describeTool('WebSearch', { query: 'Flüge Wien Lissabon' })).toEqual({ label: 'web_search', detail: 'Flüge Wien Lissabon' })
  expect(describeTool('web_fetch', { url: 'https://example.com/a' })).toEqual({ label: 'web_fetch', detail: 'example.com' })
  expect(describeTool('mcp__ensemble__create_task', {})).toEqual({ label: 'app.create_task', detail: '' })
  expect(describeTool('mcp__ensemble__read_page', { url: 'https://example.com/a' })).toEqual({ label: 'app.read_page', detail: 'example.com' })
  expect(describeTool('mcp__github__list_issues', {})).toEqual({ label: 'mcp', detail: 'github · list_issues' })
  expect(describeTool('Mystery', {})).toEqual({ label: 'tool', detail: 'Mystery' })
})

it('shows where the browser is without what it types', () => {
  expect(describeTool('mcp__browser__browser_navigate', { url: 'https://shop.example.com/cart' })).toEqual({ label: 'browser', detail: 'shop.example.com' })
  expect(describeTool('mcp__browser__browser_type', { element: 'Passwort', ref: 'e12', text: 'geheim123' })).toEqual({ label: 'browser', detail: 'Passwort' })
  expect(describeTool('mcp__browser__browser_snapshot', {})).toEqual({ label: 'browser', detail: '' })
  expect(approvalFor('a', 'mcp__browser__browser_type', { element: 'Passwort', ref: 'e12', text: 'geheim123' }).detail).not.toContain('geheim123')
  const form = approvalFor('b', 'mcp__browser__browser_fill_form', { fields: [{ name: 'IBAN', type: 'textbox', ref: 'e3', value: 'AT611904300234573201' }] }).detail
  expect(form).toContain('IBAN')
  expect(form).not.toContain('AT61')
})
