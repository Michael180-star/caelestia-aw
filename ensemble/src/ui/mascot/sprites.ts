import { OUTFITS } from './outfits'

export type Activity = 'coffee' | 'read' | 'type' | 'guitar' | 'sleep' | 'cheer' | 'wave' | 'water'
export type Pixel = readonly [x: number, y: number, color: string]

export const WIDTH = 20
export const HEIGHT = 16

export const COLORS: Record<string, string> = {
  c: 'var(--accent)',
  d: 'color-mix(in srgb, var(--accent) 66%, #000)',
  k: '#1f1e1d',
  g: '#7fb685',
  w: 'color-mix(in srgb, var(--text) 14%, #f4f1ea)',
  b: '#6b4a3a',
  v: 'var(--faint)',
  p: '#ede6d6',
  q: '#c9bfa9',
  u: '#6a9bcc',
  l: '#8a8780',
  m: '#5f5d58',
  y: '#c9954b',
  o: '#5a3d24',
  n: 'var(--muted)',
  r: '#a85a3a',
  a: '#6f9fe8',
  f: '#e0a84b',
  h: '#f0cd86',
  i: '#8570d6',
  j: '#5f4bb0',
  s: '#4d6fae',
}

const BODY = [
  '........gg......',
  '.......gg.......',
  '.......d........',
  '.....cccccc.....',
  '....cccccccc....',
  '...cccccccccc...',
  '...cccccccccc...',
  '...cccccccccc...',
  '...cccccccccc...',
  '...cccccccccc...',
  '...cccccccccc...',
  '...cccccccccc...',
  '....cccccccc....',
  '.....cccccc.....',
  '.....dd..dd.....',
]

const body: Pixel[] = BODY.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === '.' ? [] : [[x + 2, y, ch] as const])))
const SPROUT_ROWS = 3

export const px = (color: string, ...points: [number, number][]): Pixel[] => points.map(([x, y]) => [x, y, color] as const)
const lift = (pixels: Pixel[], dy: number): Pixel[] => pixels.map(([x, y, c]) => [x, y + dy, c] as const)

const EYES = {
  open: px('k', [7, 7], [7, 8], [12, 7], [12, 8]),
  down: px('k', [7, 8], [7, 9], [12, 8], [12, 9]),
  closed: px('k', [6, 8], [7, 8], [12, 8], [13, 8]),
}

const SMILE = px('d', [9, 10], [10, 10])
const OPEN_MOUTH = px('k', [9, 10], [10, 10], [9, 11], [10, 11])

const ARMS = {
  down: px('d', [4, 10], [4, 11], [15, 10], [15, 11]),
  up: px('d', [4, 5], [4, 6], [15, 5], [15, 6]),
  front: px('d', [6, 11], [13, 11]),
  left: px('d', [4, 10], [4, 11]),
}

interface Frame {
  front: Pixel[]
  around: Pixel[]
  dy: number
}

const figure = (eyes: Pixel[], ...extra: Pixel[][]): Frame => ({ front: [...eyes, ...extra.flat()], around: [], dy: 0 })

const CUP = (dy: number) =>
  lift([...px('w', [16, 10], [18, 10], [16, 11], [17, 11], [18, 11], [19, 11], [16, 12], [17, 12], [18, 12]), ...px('b', [17, 10])], dy)

const BOOK = [...px('p', [5, 11], [6, 11], [7, 11], [8, 11], [11, 11], [12, 11], [13, 11], [14, 11], [5, 12], [6, 12], [7, 12], [8, 12], [11, 12], [12, 12], [13, 12], [14, 12]), ...px('q', [9, 11], [10, 11], [9, 12], [10, 12]), ...px('u', [5, 13], [6, 13], [7, 13], [8, 13], [9, 13], [10, 13], [11, 13], [12, 13], [13, 13], [14, 13])]

const LAPTOP = [
  ...px('l', ...Array.from({ length: 8 }, (_, i) => [6 + i, 10] as [number, number]), ...Array.from({ length: 8 }, (_, i) => [6 + i, 11] as [number, number]), ...Array.from({ length: 8 }, (_, i) => [6 + i, 12] as [number, number])),
  ...px('m', ...Array.from({ length: 12 }, (_, i) => [4 + i, 13] as [number, number])),
]

const GUITAR = [
  ...px('y', [5, 10], [6, 10], [7, 10], [4, 11], [5, 11], [7, 11], [8, 11], [4, 12], [5, 12], [6, 12], [7, 12], [8, 12], [5, 13], [6, 13], [7, 13]),
  ...px('o', [6, 11], [9, 10], [10, 9], [11, 8], [12, 7], [13, 6], [14, 5], [15, 4]),
]

const NOTE = (dx: number, dy: number) => px('n', [16 + dx, 2 + dy], [16 + dx, 3 + dy], [17 + dx, 2 + dy], [15 + dx, 4 + dy], [16 + dx, 4 + dy])
const ZED = (x: number, y: number) => px('n', [x, y], [x + 1, y], [x + 2, y], [x + 1, y + 1], [x, y + 2], [x + 1, y + 2], [x + 2, y + 2])

const POT = [...px('r', [16, 12], [17, 12], [18, 12], [19, 12], [16, 13], [17, 13], [18, 13], [19, 13], [17, 14], [18, 14]), ...px('g', [17, 11], [18, 11], [18, 10], [17, 9])]
const CAN = [...px('d', [15, 8]), ...px('a', [16, 7], [17, 7], [16, 8], [17, 8], [18, 7], [19, 6])]

const FRAMES: Record<Activity, Frame[]> = {
  coffee: [
    figure(EYES.open, SMILE, ARMS.left, px('d', [15, 11]), CUP(0), px('v', [17, 8], [18, 7])),
    figure(EYES.closed, SMILE, ARMS.left, px('d', [15, 9], [15, 10]), CUP(-3), px('v', [17, 5], [16, 4])),
  ],
  read: [figure(EYES.down, ARMS.front, BOOK), figure(EYES.down, ARMS.front, BOOK, px('p', [12, 10], [13, 10]))],
  type: [figure(EYES.down, LAPTOP, px('d', [5, 12], [14, 13])), figure(EYES.down, LAPTOP, px('d', [5, 13], [14, 12]))],
  guitar: [figure(EYES.open, SMILE, GUITAR, px('d', [13, 7], [8, 10]), NOTE(0, 0)), figure(EYES.closed, SMILE, GUITAR, px('d', [13, 7], [8, 12]), NOTE(1, -1))],
  sleep: [figure(EYES.closed, ARMS.down, ZED(15, 3)), figure(EYES.closed, ARMS.down, ZED(17, 0))],
  cheer: [
    figure(EYES.closed, OPEN_MOUTH, ARMS.up, px('f', [2, 2], [18, 6]), px('a', [17, 1]), px('g', [3, 7])),
    { ...figure(EYES.closed, OPEN_MOUTH, ARMS.up), around: [...px('f', [1, 9], [17, 3]), ...px('a', [2, 4]), ...px('g', [18, 8])], dy: -1 },
  ],
  wave: [figure(EYES.open, SMILE, ARMS.left, px('d', [15, 7], [16, 6], [16, 5])), figure(EYES.open, SMILE, ARMS.left, px('d', [15, 7], [15, 6], [15, 5]))],
  water: [figure(EYES.open, SMILE, ARMS.left, POT, CAN, px('a', [19, 8])), figure(EYES.open, SMILE, ARMS.left, POT, CAN, px('a', [19, 9]))],
}

export const ACTIVITIES = Object.keys(FRAMES) as Activity[]

export function drawn(activity: Activity, frame: number, outfit: number): Pixel[] {
  const { front, around, dy } = FRAMES[activity][frame % FRAMES[activity].length]
  const { behind = [], on = [], hat } = OUTFITS[outfit] ?? {}
  const plain = hat ? body.filter(([, y]) => y >= SPROUT_ROWS) : body
  return [...lift([...behind, ...plain, ...on, ...front], dy), ...around]
}
