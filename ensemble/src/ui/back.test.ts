import { beforeEach, expect, it } from 'vitest'
import { goBack, onBack } from './back'
import { ui } from './state'

const closed: string[] = []
const open = (name: string) => {
  const gone = onBack(() => {
    closed.push(name)
    gone()
  })
  return gone
}

beforeEach(() => {
  closed.length = 0
  ui.set({ tab: 'chat', threadId: 'main' })
})

it('closes what was opened last, one thing per press', () => {
  open('page')
  open('sheet')
  expect([goBack(), goBack(), goBack()]).toEqual([true, true, false])
  expect(closed).toEqual(['sheet', 'page'])
})

it('what was closed some other way no longer counts', () => {
  const page = open('page')
  open('sheet')
  page()
  expect([goBack(), goBack()]).toEqual([true, false])
  expect(closed).toEqual(['sheet'])
})

it('with nothing open it leads to the main chat before it leaves the app', () => {
  ui.set({ tab: 'tasks', threadId: 'c1' })
  expect(goBack()).toBe(true)
  expect(ui.get()).toMatchObject({ tab: 'chat', threadId: 'c1' })
  expect(goBack()).toBe(true)
  expect(ui.get().threadId).toBe('main')
  expect(goBack()).toBe(false)
})
