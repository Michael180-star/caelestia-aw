import { expect, it } from 'vitest'
import { parseReply } from './brief'

it('parseReply extracts tasks and strips the block', () => {
  const text = 'Guten Morgen. Drei Dinge brauchen dich heute.\n\n```ensemble-tasks\n[{"title":"Rechnung prüfen","status":"needs-you"},{"title":"Flüge vergleichen","goal":"Wien–Lissabon im März","status":"running"},{"title":""}]\n```'
  const r = parseReply(text)
  expect(r.body).toBe('Guten Morgen. Drei Dinge brauchen dich heute.')
  expect(r.tasks).toEqual([
    { title: 'Rechnung prüfen', goal: 'Rechnung prüfen', status: 'needs-you' },
    { title: 'Flüge vergleichen', goal: 'Wien–Lissabon im März', status: 'running' },
  ])
  expect(r.quiet).toBe(false)
})

it('a quiet check-in stays silent', () => {
  expect(parseReply('<ruhig/>')).toEqual({ body: '', tasks: [], quiet: true })
})

it('broken json is ignored', () => {
  expect(parseReply('Hallo\n```ensemble-tasks\n[{nope\n```').tasks).toEqual([])
})
