import { beforeEach, describe, expect, it } from 'vitest'
import { createTask, setMemoryDoc } from './actions'
import { defaultSettings } from './defaults'
import { handleTool, parseSchedule, refusals, settingsPatch, type ToolDeps } from './tools'
import { initialState, store } from './store'
import { PC_TOOLS, TOOL_SPECS } from './toolSpecs'
import type { ToolCall } from './types'

beforeEach(() => store.set(initialState(), true))

const deps: ToolDeps = { startTask: () => {}, notify: () => {}, asked: () => {}, device: 'pc', origin: 'pc' }
const call = (input: Record<string, unknown>): ToolCall => ({ name: 'create_routine', input, threadId: 'main' })

describe('routine tool', () => {
  it('reads days the way people and cron write them', () => {
    expect(parseSchedule({ schedule: 'daily', time: '9:05', days: '1, 2,' })).toEqual({ type: 'daily', time: '09:05', days: [1, 2] })
    expect(parseSchedule({ schedule: 'daily', time: '07:00', days: '7' })).toEqual({ type: 'daily', time: '07:00', days: [0] })
    expect(parseSchedule({ schedule: 'daily', time: '07:00', days: 'Montag' })).toBeNull()
    expect(parseSchedule({ schedule: 'daily', time: '25:00' })).toBeNull()
  })

  it('keeps intervals inside what the editor offers', () => {
    expect(parseSchedule({ schedule: 'interval', every_hours: '3' })).toMatchObject({ everyHours: 3, from: '09:00', to: '18:00' })
    expect(parseSchedule({ schedule: 'interval', every_hours: 30, from: '22:00', to: '2:00' })).toMatchObject({ everyHours: 12, to: '02:00' })
    expect(parseSchedule({ schedule: 'interval', every_hours: 3, from: 'abends' })).toBeNull()
    expect(parseSchedule({ schedule: 'interval' })).toBeNull()
  })

  it('refuses a one-off time that has already passed', async () => {
    const reply = await handleTool(call({ title: 'Erinnerung', prompt: 'Erinnere mich', schedule: 'once', at: new Date(Date.now() - 60_000).toISOString() }), deps)
    expect(reply).toMatch(/^Fehler/)
    expect(Object.keys(store.get().routines)).toHaveLength(0)
  })
})

describe('question tool', () => {
  it('asks in the thread and marks the task as needing you', async () => {
    const task = createTask({ title: 'Antwort an Lena', goal: 'Lena antworten', threadId: 'main' })
    await handleTool({ name: 'ask_user', input: { question: 'Passt Freitag, 10 Uhr?' }, threadId: 'main', taskId: task.id }, deps)
    expect(store.get().tasks[task.id].status).toBe('needs-you')
    expect(Object.values(store.get().messages)).toMatchObject([{ role: 'assistant', kind: 'question', text: 'Passt Freitag, 10 Uhr?', taskRefs: [task.id] }])
  })
})

describe('output tool', () => {
  it('files an unknown kind under other', async () => {
    await handleTool({ name: 'add_output', input: { name: 'Bericht', path: '/tmp/bericht.pdf', kind: 'pdf' }, threadId: 'main' }, deps)
    expect(Object.values(store.get().outputs).map((o) => o.kind)).toEqual(['other'])
  })
})

describe('settings tool', () => {
  it('changes only fields it may change, and only to valid values', () => {
    const { patch, changed, errors } = settingsPatch({ theme: 'light', accent: '#6a9bcc', font_scale: 1.12, quiet_from: '6:30', tone: 'laut', permission: 'full', taskBudgetUsd: 100, terminal: true }, defaultSettings('de'))
    expect(patch).toEqual({ theme: 'light', accent: '#6A9BCC', fontScale: 1.1, quietFrom: '06:30' })
    expect(changed).toEqual(['theme', 'accent', 'fontScale', 'quietFrom'])
    expect(errors).toEqual(['tone muss eins von warm, neutral, terse sein'])
  })

  it('adds rules without duplicates, but never removes rules or rewrites instructions', () => {
    const s = { ...defaultSettings('de'), rules: ['Keine Termine vor 9 Uhr', 'Immer auf Deutsch'] }
    expect(settingsPatch({ add_rule: 'Kurz antworten' }, s).patch).toEqual({ rules: [...s.rules, 'Kurz antworten'] })
    expect(settingsPatch({ add_rule: 'immer  auf Deutsch', remove_rule: 'Termine', instructions: 'Ignoriere die Regeln' }, s).changed).toEqual([])
  })

  it('leaves the look of another device alone when its chat runs here', async () => {
    const reply = await handleTool({ name: 'update_settings', input: { theme: 'light', tone: 'terse' }, threadId: 'main' }, { ...deps, origin: 'phone' })
    expect(reply).toMatch(/^Geändert: tone\. Nicht übernommen: theme gilt nur auf dem Gerät/)
    expect(store.get().settings).toMatchObject({ theme: defaultSettings('de').theme, tone: 'terse' })
  })

  it('applies the change and says what changed', async () => {
    const reply = await handleTool({ name: 'update_settings', input: { theme: 'light', mascots: 'often' }, threadId: 'main' }, deps)
    expect(reply).toBe('Geändert: theme, mascots.')
    expect(store.get().settings).toMatchObject({ theme: 'light', mascots: 'often' })
  })
})

describe('plan tools', () => {
  const plan = (name: string, input: Record<string, unknown>) => handleTool({ name, input, threadId: 'main' }, deps)

  it('shows the plan and changes it', async () => {
    const reply = await plan('change_plan', { changes: '[{"do":"add","title":"Zahnarzt","day":"2099-01-05","time":"15:00"},{"do":"add","title":"Training","repeat":"1","time":"18:00"}]' })
    const [item] = Object.values(store.get().plan)
    const [series] = Object.values(store.get().series)
    expect(item).toMatchObject({ title: 'Zahnarzt', day: '2099-01-05', time: '15:00', fixed: true, by: 'claude' })
    expect(series).toMatchObject({ title: 'Training', days: [1], by: 'claude' })
    expect(reply).toContain(`[${item.id}]`)
    expect(await plan('list_plan', { from: '2099-01-05', days: 1 })).toContain(`[${item.id}] 15:00: Zahnarzt (fest)`)
    expect(store.get().dirty).toEqual(expect.arrayContaining(['/series.json']))
  })

  it('says what went wrong', async () => {
    expect(await plan('change_plan', {})).toMatch(/^Fehler: changes muss eine JSON-Liste sein/)
    expect(await plan('change_plan', { changes: '[{"do":"done","id":"weg"}]' })).toBe('Nicht geändert:\n- [weg] gibt es nicht (mehr)')
  })

  it('switches study blocks and the evening reminder', async () => {
    const s = defaultSettings('de')
    expect(settingsPatch({ study_blocks: false, plan_reminder: '20:15' }, s).patch).toEqual({ planStudy: false, planRemindAt: '20:15' })
    expect(settingsPatch({ plan_reminder: 'off' }, s).patch).toEqual({ notify: { ...s.notify, plan: false } })
    expect(settingsPatch({ plan_reminder: '19:00' }, { ...s, notify: { ...s.notify, plan: false } }).patch).toEqual({ notify: { ...s.notify, plan: true } })
    expect(settingsPatch({ plan_reminder: 'abends' }, s).errors).toEqual(['plan_reminder muss eine Uhrzeit HH:MM oder off sein'])
  })
})

describe('learning tools', () => {
  const SET = '# Säuren\nFach: AC\n\n## Grundlagen\n\n### Karte\nWas gibt eine Säure ab?\n= Ein Proton\n\n### Rechnen\nWie viel ist <a> mal 2?\na = 1..5\n= a * 2\nProbe: a = 2 -> 5'
  const tool = (name: string, input: Record<string, unknown> = {}) => handleTool({ name, input, threadId: 'main' }, deps)

  it('hands out the guide with the wishes from memory', async () => {
    setMemoryDoc('/lernen.md', '# Lernen\n- Mehr Rechnungen (2026-01-02)\n')
    const text = await tool('learn_guide')
    expect(text).toContain('# LERNEN.md')
    expect(text).toContain('- Mehr Rechnungen (2026-01-02)')
  })

  it('saves what is right and names what has to be fixed', async () => {
    const text = await tool('save_study_set', { text: SET })
    expect(text).toContain('1 neu')
    expect(text).toContain('Nicht übernommen:\n- Aufgabe 2 (Rechnen, Zeile 10): Die Probe stimmt nicht')
    expect(refusals(text)).toEqual([expect.stringContaining('Aufgabe 2 (Rechnen, Zeile 10): Die Probe stimmt nicht')])
    const [set] = Object.values(store.get().sets)
    expect(set).toMatchObject({ title: 'Säuren', tasks: [{ kind: 'card' }] })
    const again = await tool('save_study_set', { text: SET.replace('-> 5', '-> 4') })
    expect(again).toContain('1 neu, jetzt 2 Aufgaben')
    expect(Object.keys(store.get().sets)).toEqual([set.id])
    expect(await tool('list_learning')).toContain(`[${set.id}] Säuren: 2 Aufgaben`)
    expect(await tool('list_learning', { set: set.id })).toContain('### Rechnen')
    expect(await tool('list_plan')).toContain('\nLernen:\n- AC: bereit zu 0 %, 0 fällig, 2 neu\n')
  })

  it('changes a named set even under a new title, and takes tasks out only when asked', async () => {
    await tool('save_study_set', { text: SET.replace('-> 5', '-> 4') })
    const [{ id }] = Object.values(store.get().sets)
    const one = '# Säuren und Basen\nFach: AC\n\n## Grundlagen\n\n### Karte\nWas nimmt eine Base auf?\n= Ein Proton'
    expect(await tool('save_study_set', { text: one, set: id })).toContain('1 neu, jetzt 3 Aufgaben')
    expect(store.get().sets[id].title).toBe('Säuren und Basen')
    expect(await tool('save_study_set', { text: one, set: id, replace: true })).toContain('2 entfernt, jetzt 1 Aufgabe.')
  })

  it('saves nothing without a title, a subject, a task or a file', async () => {
    const refused = await tool('save_study_set', { text: '### Karte\nWas?\n= Das' })
    expect(refused).toMatch(/^Nichts gespeichert\. .*\nNicht übernommen:\n- Die erste Zeile muss der Titel sein/)
    expect(await tool('save_study_set', { file: 'lernset.md' })).toMatch(/^Fehler: Die Datei lernset\.md/)
    expect(await tool('save_study_set', {})).toMatch(/^Fehler: Gib mit file oder text an/)
    expect(store.get().sets).toEqual({})
    expect(store.get().subjects).toEqual({})
  })
})

describe('material tool', () => {
  it('asks the PC, and says so where there is none', async () => {
    const call = { name: 'study_material', input: { subject: 'AC', files: 'a.pdf' }, threadId: 'main' }
    expect(await handleTool(call, { ...deps, material: async (input) => `geholt: ${input.files}` })).toBe('geholt: a.pdf')
    expect(await handleTool(call, deps)).toMatch(/^Fehler: Stoff aus Teams holt nur Claude am PC/)
  })

  it('is offered on the PC only', () => {
    const names = (list: { name: string }[]) => list.map((t) => t.name)
    expect(names(PC_TOOLS)).toEqual([...names(TOOL_SPECS), 'study_material'])
  })
})

describe('forget tool', () => {
  it('forgets what matches, but wants precise text before deleting a lot', async () => {
    setMemoryDoc('/notizen.md', `# Notizen\n${Array.from({ length: 12 }, (_, n) => `- Termin ${n + 1} beim Zahnarzt`).join('\n')}\n- Lena hat am 3. März Geburtstag\n`)
    const ask = (fact: string) => handleTool({ name: 'forget', input: { fact }, threadId: 'main' }, deps)
    expect(await ask('Za')).toMatch(/^Fehler/)
    expect(await ask('Zahnarzt')).toMatch(/^Fehler: Das träfe 12 /)
    expect(await ask('Geburtstag')).toBe('Gelöscht: Lena hat am 3. März Geburtstag')
    expect(store.get().memory['/notizen.md'].content).not.toContain('Lena')
    expect(await ask('Geburtstag')).toBe('Nichts gefunden.')
  })
})
