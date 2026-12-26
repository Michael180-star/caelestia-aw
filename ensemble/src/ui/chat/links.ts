export interface TextPart {
  text: string
  url?: string
}

const LINK = /(https:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]])/

export const splitLinks = (text: string): TextPart[] =>
  text
    .split(LINK)
    .map((part, i) => (i % 2 ? { text: part.slice('https://'.length), url: part } : { text: part }))
    .filter((part) => part.text)
