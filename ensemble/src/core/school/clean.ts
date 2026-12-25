export function line(text: unknown, max: number): string {
  const flat = [...String(text ?? '').replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/[\p{Cc}\s\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/gu, ' ').trim()]
  return flat.length > max ? `${flat.slice(0, max - 1).join('').trimEnd()}…` : flat.join('')
}

export const TITLE = 120
export const PLACE = 80
export const NOTE = 300
