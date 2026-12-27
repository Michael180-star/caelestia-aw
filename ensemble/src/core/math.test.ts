import { describe, expect, it } from 'vitest'
import { hasMath, inlineParts, keepTogether, mathToCode, spoken, splitMath, tidyTex, unstyled } from './math'

const M = '\uE000'
const D = '\uE001'

describe('finding formulas', () => {
  it('splits a text into words and formulas', () => {
    expect(splitMath('Aus $\\ce{H2O}$ wird $x$.', true)).toEqual([{ text: 'Aus ' }, { tex: '\\ce{H2O}', block: false }, { text: ' wird ' }, { tex: 'x', block: false }, { text: '.' }])
    expect(splitMath('$$a = b$$', true)).toEqual([{ tex: 'a = b', block: true }])
    expect(splitMath('Nur \\ce{SO4^{2-}} hier', true)).toEqual([{ text: 'Nur ' }, { tex: '\\ce{SO4^{2-}}', block: false }, { text: ' hier' }])
  })

  it('knows the other ways to write them', () => {
    expect(splitMath('So \\(x^2\\) und \\[y\\]')).toEqual([{ text: 'So ' }, { tex: 'x^2', block: false }, { text: ' und ' }, { tex: 'y', block: true }])
  })

  it('leaves money alone in a conversation', () => {
    for (const text of ['Das kostet 5$ und das 10$.', 'Zwischen $5 und $10 im Monat', 'Kostet $20.', 'Ein \\$ und noch ein \\$']) expect(splitMath(text)).toEqual([{ text: text.replace(/\\\$/g, '$') }])
    expect(splitMath('Der Wert $x_1$ steigt')).toHaveLength(3)
  })

  it('says at once whether a text could hold any', () => {
    expect(hasMath('Hallo')).toBe(false)
    expect(['$x$', '\\ce{H2O}', '\\(a\\)'].every(hasMath)).toBe(true)
  })

  it('uses the comma as a decimal comma', () => {
    expect(tidyTex('c = 0,25')).toBe('c = 0{,}25')
    expect(tidyTex('0{,}25')).toBe('0{,}25')
    expect(tidyTex('f(a, b)')).toBe('f(a, b)')
  })
})

describe('formulas in Markdown', () => {
  it('are hidden from Markdown as code', () => {
    expect(mathToCode('**pH** $c_1 * c_2 * x$')).toBe(`**pH** \`${M}c_1 * c_2 * x\``)
    expect(mathToCode('So:\n\n$$\na\n- b\n$$\n\nEnde')).toBe(`So:\n\n\`${D}a - b\`\n\nEnde`)
  })

  it('stay as they are in code', () => {
    const text = '`$x$` und\n\n```sh\necho $HOME $PATH\n```\n\n    '
    expect(mathToCode(text)).toBe(text)
    expect(mathToCode('``a ` $x$`` $y$')).toBe(`\`\`a \` $x$\`\` \`${M}y\``)
  })

  it('do not break a table', () => {
    expect(mathToCode('| a | $|x|$ |')).toBe(`| a | \`${M}\\vert x\\vert \` |`)
    expect(mathToCode('$|x|$')).toBe(`\`${M}|x|\``)
  })
})

describe('short texts', () => {
  it('know bold, italic and code, but no lists', () => {
    expect(inlineParts('1. Ordnung **und** *mehr* `x`')).toEqual([{ text: '1. Ordnung ' }, { text: 'und', style: 'bold' }, { text: ' ' }, { text: 'mehr', style: 'italic' }, { text: ' ' }, { text: 'x', style: 'code' }])
    expect(inlineParts('2 * 3 * 4')).toEqual([{ text: '2 * 3 * 4' }])
    expect(inlineParts('**$\\ce{H+}$ ab**')).toEqual([{ tex: '\\ce{H+}', block: false, style: 'bold' }, { text: ' ab', style: 'bold' }])
  })
})

describe('texts without styles', () => {
  it('keep their formulas and lines, and signs that are no style', () => {
    expect(unstyled('Was ist **sauer**?\n- *mild*: $a_1$ und `x`\n$$b$$\n2*3*4 und 5 $')).toBe('Was ist sauer?\n- mild: $a_1$ und x\n$$b$$\n2*3*4 und 5 $')
  })
})

describe('line breaks', () => {
  const lines = (text: string) => keepTogether(inlineParts(text)).map((group) => group.map((part) => ('tex' in part ? `<${part.tex}>` : part.text)).join('|'))

  it('never come between a formula and the sign next to it', () => {
    expect(lines('Natronlauge ($c = 0{,}5$ mol/L) dazu')).toEqual(['Natronlauge ', '(|<c = 0{,}5>', ' mol/L) dazu'])
    expect(lines('Base von $\\ce{H3O+}$?')).toEqual(['Base von ', '<\\ce{H3O+}>|?'])
    expect(lines('ein $\\ce{H+}$-Ion, dann ($x$).')).toEqual(['ein ', '<\\ce{H+}>|-Ion,', ' dann ', '(|<x>|).'])
    expect(lines('$a$/$b$ und $c$')).toEqual(['<a>|/|<b>', ' und ', '<c>'])
  })

  it('may come inside a long formula, and around bold words', () => {
    const long = `$${'x + '.repeat(12)}x$`
    expect(lines(`Also ${long}.`)).toEqual(['Also ', `<${long.slice(1, -1)}>`, '.'])
    expect(lines('$x$**fett**')).toEqual(['<x>', 'fett'])
  })
})

describe('reading a formula aloud', () => {
  it('drops the commands', () => {
    expect(spoken('\\ce{H2SO4}')).toBe('H2SO4')
    expect(spoken('\\mathrm{pH} = -\\lg c(\\ce{H3O+})')).toBe('pH = -lg c(H3O+)')
    expect(spoken('\\frac{1}{2} \\cdot 0{,}5')).toBe('1/2 · 0,5')
  })
})
