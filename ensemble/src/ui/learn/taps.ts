import type { Given, Play } from '../../core/learn/turn'

const put = <T>(list: T[], at: number, value: T) => list.map((x, i) => (i === at ? value : x))

export function usedBricks(bricks: string[], texts: string[]): boolean[] {
  const used = bricks.map(() => false)
  for (const text of texts) {
    const i = text ? bricks.findIndex((b, at) => b === text && !used[at]) : -1
    if (i !== -1) used[i] = true
  }
  return used
}

export function clear(given: Given, at: number): Given {
  if (given.type === 'sort' || given.type === 'pairs') return { ...given, to: put(given.to, at, null) }
  return given.type === 'gaps' ? { ...given, texts: put(given.texts, at, '') } : given
}

export function tap(play: Play, given: Given, i: number, at?: number): Given {
  if (play.type === 'pick' && given.type === 'pick' && i < play.options.length) {
    if (!play.many) return { ...given, picks: [i] }
    return { ...given, picks: given.picks.includes(i) ? given.picks.filter((x) => x !== i) : [...given.picks, i] }
  }
  if (play.type === 'order' && given.type === 'order' && i < play.steps.length) return { ...given, order: given.order.includes(i) ? given.order.filter((x) => x !== i) : [...given.order, i] }
  if (play.type === 'sort' && given.type === 'sort' && i < play.groups.length) return { ...given, to: put(given.to, at ?? given.to.indexOf(null), i) }
  if (play.type === 'pairs' && given.type === 'pairs' && i < play.right.length) {
    const place = at ?? given.to.indexOf(null)
    return place === -1 ? given : { ...given, to: put(given.to.map((x) => (x === i ? null : x)), place, i) }
  }
  if (play.type === 'gaps' && given.type === 'gaps' && play.bricks && i < play.bricks.length) {
    const used = usedBricks(play.bricks, given.texts)
    if (used[i]) return clear(given, given.texts.indexOf(play.bricks[i]))
    return { ...given, texts: put(given.texts, given.texts.indexOf(''), play.bricks[i]) }
  }
  return given
}
