export interface Piece {
  at: number
  text: string
}

const PAUSE_MS = 1100
const LETTER = /[\p{L}\p{N}]/u

export const startsWord = ({ text }: Piece) => text.startsWith(' ') && LETTER.test(text)

export const lastWord = (pieces: Piece[]) => pieces.findLast((p) => LETTER.test(p.text))

export function joined(pieces: Piece[], from: number): Piece[] {
  const first = pieces.findIndex((p) => LETTER.test(p.text))
  if (first < 0) return []
  return pieces.slice(first).map(({ at, text }, i) => ({ at: at + from, text: i || text.startsWith(' ') ? text : ` ${text}` }))
}

export function written(pieces: Piece[], pause = ' '): string {
  let text = ''
  let word: Piece | undefined
  for (const p of pieces) {
    text += word && startsWord(p) && p.at - word.at >= PAUSE_MS ? pause + p.text.trimStart() : p.text
    if (LETTER.test(p.text)) word = p
  }
  return text.trim()
}
