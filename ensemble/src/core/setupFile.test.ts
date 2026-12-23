import { describe, expect, it } from 'vitest'
import guide from '../../EINRICHTUNG.md?raw'
import { ROUTINE_PROMPT } from './cloud/protocol'
import { readSetupFile } from './setupFile'

const token = 'sk-ant-oat01-Geheim_123'

describe('setup file', () => {
  it('reads GitHub, subscriptions and their cloud access', () => {
    const text = JSON.stringify({
      ensemble: 1,
      github: { repo: 'alex/ensemble-daten', token: 'github_pat_11AAAAAAAAAAAAAAAAAAAA' },
      claude: [{ existingLogin: true, allowPct: 80, routine: { id: 'trig_01ABC', token } }, { name: 'Zweitabo', setupToken: token, share: 30 }],
    })
    expect(readSetupFile(text)).toEqual({
      file: {
        ensemble: 1,
        github: { repo: 'alex/ensemble-daten', token: 'github_pat_11AAAAAAAAAAAAAAAAAAAA' },
        claude: [
          { existingLogin: true, allowPct: 80, routine: { id: 'trig_01ABC', token } },
          { name: 'Zweitabo', existingLogin: false, setupToken: token, share: 30 },
        ],
      },
    })
    expect(readSetupFile('{"ensemble":1}')).toEqual({ file: { ensemble: 1, claude: [] } })
  })

  it('a subscription can be named by its e-mail alone', () => {
    expect(readSetupFile(JSON.stringify({ ensemble: 1, claude: [{ email: ' alex@example.test ' }] }))).toEqual({ file: { ensemble: 1, claude: [{ email: 'alex@example.test', existingLogin: false }] } })
    expect(readSetupFile(JSON.stringify({ ensemble: 1, claude: [{ email: 'alex' }] }))).toMatchObject({ error: expect.stringContaining('claude.0.email') })
    expect(readSetupFile(JSON.stringify({ ensemble: 1, claude: [{ name: 'Pro' }] }))).toHaveProperty('error')
  })

  it('names the wrong field without repeating a secret', () => {
    const typo = readSetupFile(JSON.stringify({ ensemble: 1, claude: [{ setuptoken: token }] }))
    expect(typo).toMatchObject({ error: expect.stringContaining('claude.0') })
    expect(JSON.stringify(typo)).not.toContain('Geheim')
    expect(readSetupFile(JSON.stringify({ ensemble: 1, claude: [{ existingLogin: true, setupToken: token }] }))).toHaveProperty('error')
    expect(readSetupFile(JSON.stringify({ ensemble: 1, claude: [{ routine: { id: 'trig 1', token } }] }))).toMatchObject({ error: expect.stringContaining('claude.0.routine.id') })
    expect(readSetupFile(JSON.stringify({ ensemble: 2 }))).toHaveProperty('error')
    expect(readSetupFile('nicht json')).toEqual({ error: 'JSON' })
  })

  it('the guide for Claude Code has a valid example and the current routine prompt', () => {
    const example = /```json\n([\s\S]+?)```/.exec(guide)![1].replace(/…/g, 'abc')
    expect(readSetupFile(example)).toHaveProperty('file')
    expect(guide).toContain(ROUTINE_PROMPT)
  })
})
