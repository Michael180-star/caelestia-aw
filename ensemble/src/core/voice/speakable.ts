import { hasMath, splitMath, spoken } from '../math'

const FENCE = /^[ \t]{0,3}(```|~~~)/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/
const ENDS_PAUSED = /[.!?:;,…]$/

const unmath = (line: string) => (hasMath(line) ? splitMath(line).map((p) => ('text' in p ? p.text : spoken(p.tex))).join('') : line)

function inline(line: string): string {
  return unmath(line)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__|~~)(?=\S)(.*?\S)\1/g, '$2')
    .replace(/(^|[^\p{L}\p{N}*_])([*_])(?=\S)([^*_]*?\S)\2(?![\p{L}\p{N}*_])/gu, '$1$3')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,!?:;])/g, '$1')
    .trim()
}

function line(raw: string): string {
  if (TABLE_RULE.test(raw) || RULE.test(raw)) return ''
  const text = raw.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s*(>\s?)+/, '').replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, '')
  if (!text.trim().startsWith('|')) return inline(text)
  return text
    .split('|')
    .map(inline)
    .filter(Boolean)
    .join(', ')
}

export function speakable(markdown: string): string {
  const lines: string[] = []
  let fence: string | null = null
  for (const raw of markdown.split('\n')) {
    const open = FENCE.exec(raw)?.[1]
    if (fence) {
      if (open === fence) fence = null
      continue
    }
    if (open) {
      fence = open
      continue
    }
    const text = line(raw)
    if (text) lines.push(text)
  }
  return lines.reduce((all, next) => (all ? `${all}${ENDS_PAUSED.test(all) ? '' : '.'} ${next}` : next), '')
}
