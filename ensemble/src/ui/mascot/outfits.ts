import type { Key } from '../../i18n'
import type { Pixel } from './sprites'

interface Outfit {
  name: Key
  behind?: Pixel[]
  on?: Pixel[]
  hat?: boolean
}

const art = (top: number, ...rows: string[]): Pixel[] => rows.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === '.' ? [] : [[x, top + y, ch] as const])))

const scarf = art(11, '.....uuuuuuuuuu.....', '.......usuusu.......', '.........uu.........')
const beanie = art(2, '.......iiiiii.......', '......iiiiiiii......', '.....iiiiiiiiii.....', '....jijijiijijij....')
const headphones = art(2, '.......mmmmmm.......', '.....mm......mm.....', '....mm........mm....', '....m..........m....', '...as..........sa...', '...as..........sa...', '...as..........sa...')
const sunglasses = art(7, '.....klkkkkklkk.....', '......kkk..kkk......')
const partyHat = art(0, '.........hh.........', '........aaaa........', '........ffff........', '.......aaaaaa.......', '......ffffffff......')
const crown = art(1, '......f......f......', '......ff.ff.ff......', '......fafrrfaf......')
const cape = art(9, '....i..........i....', '...ii..........ii...', '...iii........iii...', '..iiiij......jiiii..', '..iiiijj....jjiiii..', '.iiiijj......jjiiii.', '.iii............iii.')
const clasp = art(12, '......iiiffiii......')
const pane = '...l............l...'
const helmet = art(0, '.........ff.........', '.......llllll.......', '.....ll......ll.....', '....lw.........l....', '...lw...........l...', pane, pane, pane, pane, pane, '....l..........l....', '....llllllllllll....')

export const OUTFITS: Record<number, Outfit> = {
  3: { name: 'outfit.scarf', on: scarf },
  7: { name: 'outfit.beanie', on: beanie },
  14: { name: 'outfit.headphones', on: headphones },
  30: { name: 'outfit.sunglasses', on: sunglasses },
  50: { name: 'outfit.partyHat', on: partyHat, hat: true },
  100: { name: 'outfit.crown', on: crown },
  200: { name: 'outfit.cape', behind: cape, on: clasp },
  365: { name: 'outfit.helmet', on: helmet, hat: true },
}

export const outfitOf = (reached: number, picked: number | null): number => (picked !== null && picked <= reached ? picked : reached)
