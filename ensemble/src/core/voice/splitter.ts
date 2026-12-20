import { speakable } from './speakable'

const ABBREVIATIONS = new Set(['bzw', 'ca', 'dr', 'evtl', 'ggf', 'inkl', 'nr', 'usw', 'vgl', 'bspw', 'mio', 'mrd', 'prof', 'str', 'tel', 'uvm', 'mr', 'mrs', 'ms', 'vs', 'fr', 'hr', 'jh', 'jan', 'feb', 'apr', 'jun', 'jul', 'aug', 'sept', 'okt', 'nov', 'dez'])
const STOPS = '.!?…'
const TRAILING = '.!?…"\'“”„»«)]*_'
const LONG = 220
const CUTS = [', ', '; ', ': ', ' – ']

const fenceAt = (text: string, i: number) => (i === 0 || text[i - 1] === '\n') && /^[ \t]{0,3}(```|~~~)/.test(text.slice(i, i + 6))

function closingFence(text: string, from: number): number {
  const mark = text.slice(from).match(/^[ \t]{0,3}(```|~~~)/)![1]
  const open = text.indexOf('\n', from)
  if (open < 0) return -1
  const close = text.slice(open + 1).search(new RegExp(`^[ \\t]{0,3}${mark}`, 'm'))
  if (close < 0) return -1
  const end = text.indexOf('\n', open + 1 + close)
  return end < 0 ? text.length : end + 1
}

function abbreviated(text: string, dot: number): boolean {
  let start = dot
  while (start > 0 && /[\p{L}\p{N}]/u.test(text[start - 1])) start--
  const word = text.slice(start, dot)
  return word.length === 1 || /^\d+$/.test(word) || ABBREVIATIONS.has(word.toLowerCase())
}

export class SentenceSplitter {
  constructor(private at = 0) {}

  push(text: string): string[] {
    if (text.length < this.at) this.at = text.length
    const out: string[] = []
    const emit = (from: number, to: number) => {
      const piece = speakable(text.slice(from, to))
      if (/[\p{L}\p{N}]/u.test(piece)) out.push(piece)
    }
    let start = this.at
    let i = start
    let stop = text.length
    while (i < text.length) {
      if (fenceAt(text, i)) {
        const end = closingFence(text, i)
        if (end < 0) {
          stop = i
          break
        }
        emit(start, i)
        start = i = end
        continue
      }
      const ch = text[i]
      if (ch === '\n') {
        emit(start, i)
        start = i = i + 1
        continue
      }
      if (STOPS.includes(ch)) {
        let j = i + 1
        while (j < text.length && TRAILING.includes(text[j])) j++
        if (j >= text.length) break
        if (/\s/.test(text[j]) && !(ch === '.' && j === i + 1 && abbreviated(text, i))) {
          emit(start, j)
          start = j
        }
        i = j
        continue
      }
      i++
    }
    if (stop - start > LONG) {
      const head = text.slice(start, Math.min(stop, start + LONG))
      const cut = Math.max(...CUTS.map((c) => head.lastIndexOf(c)))
      if (cut > LONG / 3) {
        emit(start, start + cut + 1)
        start += cut + 1
      }
    }
    this.at = start
    return out
  }

  flush(text: string): string[] {
    const out = this.push(text)
    if (this.at < text.length) {
      const piece = speakable(text.slice(this.at))
      if (/[\p{L}\p{N}]/u.test(piece)) out.push(piece)
      this.at = text.length
    }
    return out
  }
}
