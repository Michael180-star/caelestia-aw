import type { Settings } from '../types'

const SUBJECTS: Record<string, string[]> = {
  math: ['m', 'am', 'mat', 'mathe', 'mathematik', 'math', 'maths', 'mathematics'],
  german: ['d', 'deu', 'deutsch', 'german'],
  english: ['e', 'eng', 'englisch', 'english'],
  french: ['f', 'fr', 'fra', 'franz', 'französisch', 'french'],
  latin: ['l', 'lat', 'latein', 'latin'],
  spanish: ['s', 'sp', 'spa', 'spanisch', 'spanish'],
  italian: ['i', 'it', 'ita', 'italienisch', 'italian'],
  biology: ['b', 'bi', 'bio', 'bu', 'buk', 'biologie', 'biology'],
  physics: ['p', 'ph', 'phy', 'physik', 'physics'],
  chemistry: ['c', 'ch', 'che', 'chemie', 'chemistry'],
  history: ['g', 'ge', 'gs', 'gsk', 'gpb', 'geschichte', 'history'],
  geography: ['gg', 'gw', 'gwk', 'gwb', 'geo', 'ek', 'geographie', 'geografie', 'erdkunde', 'geography'],
  computing: ['inf', 'info', 'informatik', 'dgb', 'cs', 'computing'],
  music: ['mu', 'me', 'musik', 'music'],
  art: ['be', 'bk', 'ku', 'kunst', 'kug', 'art'],
  religion: ['r', 'rel', 'rk', 'rev', 'religion'],
  ethics: ['eth', 'et', 'ethik', 'ethics'],
  philosophy: ['pp', 'pup', 'phi', 'philosophie', 'philosophy', 'psychologie', 'psychology'],
  sport: ['bsp', 'spo', 'bus', 'sport', 'turnen', 'pe'],
  accounting: ['rw', 'uco', 'rechnungswesen', 'accounting'],
  business: ['bw', 'bwl', 'wi', 'wr', 'wirtschaft', 'business', 'economics'],
}

const KEYS = new Map(Object.entries(SUBJECTS).flatMap(([key, names]) => names.map((name) => [name, key] as const)))

export const TEST_NOUN = '(?:schularbeit(?:en)?|klassenarbeit(?:en)?|schulaufgabe|stegreifaufgabe|kurzarbeit|lernzielkontrolle|lernkontrolle|leistungskontrolle|klausur(?:en)?|prüfung(?:en)?|test(?:s)?|quiz|diktat|midterm|exams?)'
const NOUN = new RegExp(`^(.*?)(?:s?${TEST_NOUN}|lzk|lek)$`, 'iu')
const CODE = /^(?:SA|KA|LK)$/
const KINDS = new Set(['', 'kurz', 'vokabel', 'vokabeln', 'grammatik', 'probe', 'wiederholungs', 'abschluss', 'zwischen', 'final'])
const FILLER = new Set(['in', 'im', 'über', 'zum', 'zur', 'für', 'am', 'der', 'die', 'das', 'den', 'dem', 'von', 'ein', 'eine', 'nächste', 'nächster', 'mündliche', 'mündlicher', 'schriftliche', 'schriftlicher', 'final', 'a', 'an', 'the', 'for', 'of'])

export function subjectOf(title: string): string {
  return title
    .split(/[\s/–—-]+/)
    .flatMap((word) => {
      const bare = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
      if (!bare || CODE.test(bare) || /^\d+$/.test(bare) || FILLER.has(bare.toLowerCase())) return []
      const noun = NOUN.exec(bare)
      if (!noun) return [bare]
      return KINDS.has(noun[1].toLowerCase()) ? [] : [noun[1]]
    })
    .join(' ')
}

function subjectKey(title: string): string {
  const words = subjectOf(title).toLowerCase().split(' ').filter(Boolean)
  if (words.length === 1) return KEYS.get(words[0]) ?? words[0]
  for (const word of words) if (word.length > 3 && KEYS.has(word)) return KEYS.get(word)!
  return words.join(' ')
}

export function sameSubject(a: string, b: string): boolean {
  const key = subjectKey(a)
  return key !== '' && key === subjectKey(b)
}

const WORK = /(?<!\p{L})(?:(?:nach)?lernen|üben|vorbereiten|vorbereitung|wiederholen|verbessern|verbesserung|berichtigen|korrigieren|unterschreiben|unterschrift|zurückgeben|ausdrucken|anmelden|study|studying|revise|revision|learn|practi[cs]e|prepare|review|correct|sign|print|register)(?!\p{L})/iu

export function isTest(title: string, lang: Settings['language']): boolean {
  if (WORK.test(title)) return false
  return title.split(/[\s/–—-]+/).some((word) => {
    const bare = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    if (CODE.test(bare)) return true
    const noun = NOUN.exec(bare)
    return !!noun && (lang === 'en' ? !noun[1] : !/^(?:at|pro|con|la|grea|über)$/i.test(noun[1]))
  })
}

export const isBig = (text: string): boolean => /schularbeit|klassenarbeit|schulaufgabe|klausur|(?<!über)prüfung|matura|abitur|midterm|\bexams?\b/iu.test(text) || /\b(?:SA|KA)\b/.test(text)
