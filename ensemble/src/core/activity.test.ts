import { expect, it } from 'vitest'
import { describeTool } from './activity'

it('describes local and cloud tools the same way', () => {
  expect(describeTool('Bash', { command: 'ls -la' })).toEqual({ label: 'bash', detail: 'ls -la' })
  expect(describeTool('bash', { command: 'ls -la' })).toEqual({ label: 'bash', detail: 'ls -la' })
  expect(describeTool('Read', { file_path: '/home/m/notes/plan.md' })).toEqual({ label: 'read', detail: 'plan.md' })
  expect(describeTool('WebSearch', { query: 'Flüge Wien Lissabon' })).toEqual({ label: 'web_search', detail: 'Flüge Wien Lissabon' })
  expect(describeTool('web_fetch', { url: 'https://example.com/a' })).toEqual({ label: 'web_fetch', detail: 'example.com' })
  expect(describeTool('mcp__ensemble__create_task', {})).toEqual({ label: 'app.create_task', detail: '' })
  expect(describeTool('mcp__github__list_issues', {})).toEqual({ label: 'mcp', detail: 'github · list_issues' })
  expect(describeTool('Mystery', {})).toEqual({ label: 'tool', detail: 'Mystery' })
})
