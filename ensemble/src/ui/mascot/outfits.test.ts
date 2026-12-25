import { describe, expect, it } from 'vitest'
import { MILESTONES } from '../../core/plan/streak'
import { outfitOf, OUTFITS } from './outfits'
import { ACTIVITIES, drawn, HEIGHT, WIDTH } from './sprites'

const shown = (...args: Parameters<typeof drawn>) => Object.fromEntries(drawn(...args).map(([x, y, color]) => [`${x},${y}`, color]))

describe('outfits', () => {
  it('there is one for every milestone', () => {
    expect(Object.keys(OUTFITS).map(Number)).toEqual(MILESTONES)
    const looks = [0, ...MILESTONES].map((m) => JSON.stringify(shown('wave', 0, m)))
    expect(new Set(looks).size).toBe(MILESTONES.length + 1)
  })

  it('wears the newest one, or the one that was picked', () => {
    expect(outfitOf(0, null)).toBe(0)
    expect(outfitOf(14, null)).toBe(14)
    expect(outfitOf(14, 3)).toBe(3)
    expect(outfitOf(14, 0)).toBe(0)
    expect(outfitOf(14, 100)).toBe(14)
  })

  it('stays inside the picture and never hides eyes, hands or things', () => {
    for (const activity of ACTIVITIES)
      for (const frame of [0, 1]) {
        const plain = shown(activity, frame, 0)
        for (const m of MILESTONES) {
          const pixels = drawn(activity, frame, m)
          for (const [x, y] of pixels) expect(x >= 0 && x < WIDTH && y >= -1 && y < HEIGHT, `${m} ${x},${y}`).toBe(true)
          const dressed = shown(activity, frame, m)
          for (const [at, color] of Object.entries(plain)) if (!'cdg'.includes(color)) expect(dressed[at], `${activity} ${frame} ${m} ${at}`).toBe(color)
        }
      }
  })
})
