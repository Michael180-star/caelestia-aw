const NOISE = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪+/g
const MADE_UP = /^(untertitel\b.*|.*amara\.org.*|.*\bzdf\b.*|vielen dank (fürs|für's|für das) zu(schauen|sehen)\W*|thanks? (you )?for watching\W*)$/i

export function clean(text: string): string {
  return text
    .replace(NOISE, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s && !MADE_UP.test(s))
    .join(' ')
    .replace(/\s+/g, ' ')
}
