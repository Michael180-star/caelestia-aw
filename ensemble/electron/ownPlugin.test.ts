import { describe, expect, it } from 'vitest'
import { skillsOnly } from './ownPlugin'

const skill = (front: string) => `---\nname: wetter\ndescription: Holt das Wetter\n${front}---\n\nSo geht es.\n`

describe('skillsOnly', () => {
  it('accepts a manifest with skills and a readme', () => {
    expect(skillsOnly(['.claude-plugin', 'skills', 'README.md'], { name: 'wetter', description: 'x', version: '1.0.0' }, [skill('')])).toBe(true)
  })

  it('refuses hooks, MCP servers and other parts next to the skills', () => {
    expect(skillsOnly(['.claude-plugin', 'skills', 'hooks'], { name: 'wetter' }, [])).toBe(false)
    expect(skillsOnly(['.claude-plugin', '.mcp.json'], { name: 'wetter' }, [])).toBe(false)
    expect(skillsOnly(['.claude-plugin'], { name: 'wetter', mcpServers: {} }, [])).toBe(false)
  })

  it('refuses skills that grant tools or bring hooks', () => {
    expect(skillsOnly(['.claude-plugin', 'skills'], { name: 'wetter' }, [skill('allowed-tools: Bash\n')])).toBe(false)
    expect(skillsOnly(['.claude-plugin', 'skills'], { name: 'wetter' }, [skill('hooks:\n  PreToolUse: []\n')])).toBe(false)
  })
})
