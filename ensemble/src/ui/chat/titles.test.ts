import { describe, expect, it } from 'vitest'
import type { StudySet } from '../../core/learn/types'
import type { Task } from '../../core/types'
import { linkTitles } from './titles'

const task = (id: string, title: string, over: Partial<Task> = {}) => ({ id, title, updatedAt: 1, ...over }) as Task
const set = (id: string, title: string, over: Partial<StudySet> = {}) => ({ id, title, updatedAt: 1, ...over }) as StudySet
const all = <T extends { id: string }>(...list: T[]): Record<string, T> => Object.fromEntries(list.map((x) => [x.id, x]))

describe('titles in an answer', () => {
  it('lead to the task they name', () => {
    const tasks = all(task('t1', 'Referat'), task('t2', 'Einkauf', { deletedAt: 5 }))
    expect(linkTitles('Ich mache [[ referat ]].', [], tasks, {})).toEqual({ text: 'Ich mache [ referat ](task:t1).', linked: new Set(['t1']) })
    expect(linkTitles('[[Einkauf]]', [], tasks, {})).toEqual({ text: '**Einkauf**', linked: new Set() })
  })

  it('take the task the answer belongs to before a newer one', () => {
    const tasks = all(task('alt', 'Protokoll'), task('neu', 'Protokoll', { updatedAt: 9 }))
    expect(linkTitles('[[Protokoll]]', ['alt'], tasks, {}).text).toBe('[Protokoll](task:alt)')
    expect(linkTitles('[[Protokoll]]', [], tasks, {}).text).toBe('[Protokoll](task:neu)')
  })

  it('lead to a study set when no task has that name', () => {
    const sets = all(set('l1', 'Säuren und Basen'), set('l2', 'Puffer', { deletedAt: 3 }))
    expect(linkTitles('Fertig: [[Säuren und Basen]] und [[Puffer]]', [], {}, sets)).toEqual({ text: 'Fertig: [Säuren und Basen](set:l1) und **Puffer**', linked: new Set() })
    expect(linkTitles('[[Säuren und Basen]]', [], all(task('t1', 'Säuren und Basen')), sets).text).toBe('[Säuren und Basen](task:t1)')
  })
})
