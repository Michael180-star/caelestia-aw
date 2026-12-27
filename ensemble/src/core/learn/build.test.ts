import { describe, expect, it } from 'vitest'
import { buildGoal, growGoal, repairGoal } from './build'

const TODAY = '2026-01-12'

describe('the order for a study set', () => {
  it('names subject, title, material, test and wishes', () => {
    const goal = buildGoal({ subject: 'AC', topic: 'Säuren und Basen', files: ['03 Säuren.pdf', 'Folien.pptx', 'Folien.pptx.md'], exam: { day: '2026-01-20', title: 'AC-Test', note: 'Kapitel 3 und 4' }, wish: 'Viele Rechnungen', today: TODAY })
    expect(goal).toContain('Bau ein Lernset zum Thema „Säuren und Basen“ im Fach „AC“')
    expect(goal).toContain('learn_guide')
    expect(goal).toContain('save_study_set')
    expect(goal).toContain('03 Säuren.pdf, Folien.pptx, Folien.pptx.md')
    expect(goal).toContain('Test am Di 20.01.: AC-Test (Kapitel 3 und 4)')
    expect(goal).toContain('Wunsch dazu: Viele Rechnungen')
  })

  it('says what to do without material', () => {
    const goal = buildGoal({ subject: 'Englisch', topic: 'Zeiten', files: [], exam: null, wish: '', today: TODAY })
    expect(goal).toContain('Es gibt keine Unterlagen')
    expect(goal).not.toContain('Test am')
    expect(goal).not.toContain('Wunsch')
  })

  it('leaves the title to Claude when the topic is long or missing', () => {
    const long = 'Alles zur Titration, vor allem Rechnungen und wie man den Äquivalenzpunkt findet'
    const goal = buildGoal({ subject: 'AC', topic: long, files: [], exam: null, wish: '', today: TODAY })
    expect(goal).toContain('Bau ein Lernset im Fach „AC“')
    expect(goal).toContain(`Thema: ${long}`)
    expect(goal).toContain('Such einen kurzen Titel aus')
    const files = buildGoal({ subject: '', topic: '', files: ['Skript.pdf'], exam: null, wish: '', today: TODAY })
    expect(files).toContain('Bau ein Lernset aus dem Stoff')
    expect(files).toContain('Das Thema ergibt sich aus dem Stoff')
    expect(files).toContain('Welches Fach es ist')
    expect(files).not.toContain('„“')
  })

  it('works new files into what is there', () => {
    const goal = growGoal({ subject: 'AC', files: ['05 Puffer.pptx', '05 Puffer.pptx.md'], from: 'Teams' })
    expect(goal).toContain('Fach „AC“')
    expect(goal).toContain('05 Puffer.pptx, 05 Puffer.pptx.md')
    expect(goal).toContain('Ergänze ein vorhandenes Lernset')
  })

  it('names the reported exercises', () => {
    const goal = repairGoal({ id: 'l1', title: 'Säuren', reported: { aaaa: 'Lösung stimmt nicht', bbbb: '' } })
    expect(goal).toContain('Lernset „Säuren“ (Kennung l1)')
    expect(goal).toContain('- #aaaa: Lösung stimmt nicht\n- #bbbb: stimmt nicht')
  })
})
