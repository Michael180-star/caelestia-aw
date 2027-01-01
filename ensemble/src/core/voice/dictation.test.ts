import { describe, expect, it } from 'vitest'
import { Field, linePerSentence, sentences } from './dictation'

describe('the text field while dictating', () => {
  it('puts what was heard behind the text that is there', () => {
    expect(new Field('').next('', 'Zahnarzt')).toBe('Zahnarzt')
    expect(new Field('Morgen:').next('Morgen:', 'Zahnarzt')).toBe('Morgen: Zahnarzt')
    expect(new Field('Morgen:\n').next('Morgen:\n', 'Zahnarzt')).toBe('Morgen:\nZahnarzt')
    expect(new Field('Morgen:').next('Morgen:', '')).toBe('Morgen:')
  })

  it('replaces a guess with the better one', () => {
    const field = new Field('Bitte')
    const now = field.next('Bitte', 'zahn')
    expect(now).toBe('Bitte zahn')
    expect(field.next(now, 'Zahnarzt am Donnerstag')).toBe('Bitte Zahnarzt am Donnerstag')
  })

  it('keeps a correction made by hand and goes on behind it', () => {
    const field = new Field('')
    field.next('', 'Zahnarzt am Donnerstag.')
    expect(field.next('Zahnarzt am Freitag.', 'Zahnarzt am Donnerstag. Danach Gym.')).toBe('Zahnarzt am Freitag. Danach Gym.')
    expect(field.next('Zahnarzt am Freitag. Danach Gym.', 'Zahnarzt am Donnerstag. Danach Gym. Und lernen.')).toBe('Zahnarzt am Freitag. Danach Gym. Und lernen.')
  })

  it('finishes a word that was half heard when the hand came in', () => {
    const field = new Field('')
    field.next('', 'ich habe mor')
    expect(field.next('Ich habe mor', 'ich habe morgen Zeit')).toBe('Ich habe morgen Zeit')
  })

  it('does not repeat words when an earlier guess changes afterwards', () => {
    const field = new Field('')
    field.next('', 'ich habe zahn arzt')
    expect(field.next('Ich habe Zahnarzt', 'Ich habe Zahn Arzt um drei')).toBe('Ich habe Zahnarzt um drei')
  })

  it('keeps a correction in the middle while the words behind it still get better', () => {
    const field = new Field('')
    field.next('', 'Kann ich mit dem Bankberater sprechen, meine Karte wird abgelenkt')
    const now = field.next('Kann ich mit dem Berater sprechen, meine Karte wird abgelenkt', 'Kann ich mit dem Bank berater sprechen? Meine Karte wird abgelehnt.')
    expect(now).toBe('Kann ich mit dem Berater sprechen? Meine Karte wird abgelehnt.')
    expect(field.next(now, 'Kann ich mit dem Bankberater sprechen? Meine Karte wird abgelehnt. Hallo')).toBe('Kann ich mit dem Berater sprechen? Meine Karte wird abgelehnt. Hallo')
  })

  it('neither repeats nor loses a word when the corrected one is split or joined later', () => {
    const split = new Field('')
    split.next('', 'Termin mit der Bankberaterin')
    expect(split.next('Termin mit der Beraterin', 'Termin mit der Bank Beraterin am Montag')).toBe('Termin mit der Beraterin am Montag')
    const join = new Field('')
    join.next('', 'Ich gehe ins Güm')
    expect(join.next('Ich gehe ins Gym', 'Ich gehe ins Günt und lerne')).toBe('Ich gehe ins Gym und lerne')
  })

  it('goes on behind words that were typed at the end', () => {
    const field = new Field('')
    field.next('', 'Zahnarzt')
    expect(field.next('Zahnarzt um 5.', 'Zahnarzt. Danach Gym')).toBe('Zahnarzt um 5. Danach Gym')
  })

  it('keeps listening as before when only the text in front was changed', () => {
    const field = new Field('Morgen:')
    field.next('Morgen:', 'zahn')
    expect(field.next('Übermorgen: zahn', 'Zahnarzt')).toBe('Übermorgen: Zahnarzt')
    const word = new Field('')
    word.next('', 'Arzt am')
    expect(word.next('ZahnArzt am', 'Arzt am Montag')).toBe('ZahnArzt am Montag')
  })

  it('can start a new line for everything that is said', () => {
    const field = new Field('Gym', '\n')
    const now = field.next('Gym', 'Zahnarzt am Donnerstag')
    expect(now).toBe('Gym\nZahnarzt am Donnerstag')
    expect(field.next(now, 'Zahnarzt am Donnerstag\nOma')).toBe('Gym\nZahnarzt am Donnerstag\nOma')
    expect(field.next('Gym\nZahnarzt am Freitag\nOma', 'Zahnarzt am Donnerstag\nOma anrufen')).toBe('Gym\nZahnarzt am Freitag\nOma anrufen')
    expect(field.next('Gym\nZahnarzt am Freitag\nOma anrufen', 'Zahnarzt am Donnerstag\nOma anrufen\nMüll')).toBe('Gym\nZahnarzt am Freitag\nOma anrufen\nMüll')
  })

  it('starts over when the field was emptied', () => {
    const field = new Field('')
    field.next('', 'Erster Satz.')
    expect(field.next('', 'Erster Satz! Zweiter Satz.')).toBe('Zweiter Satz.')
    const half = new Field('')
    half.next('', 'Ich habe mor')
    expect(half.next('', 'Ich habe morgen Zeit')).toBe('Zeit')
  })
})

describe('sentence by sentence on the phone', () => {
  const run = async (rounds: (string | Error)[], stopAfter = Infinity) => {
    const texts: string[] = []
    let round = 0
    const listen = async (onPartial: (text: string) => void) => {
      const said = rounds[round++]
      if (said instanceof Error) throw said
      if (said) onPartial(said.slice(0, 3))
      return said ?? ''
    }
    const result = await sentences(listen, () => round >= stopAfter, (text) => texts.push(text)).catch((e: Error) => e)
    return { result, texts, round }
  }

  it('listens again after every sentence until stopped', async () => {
    expect(await run(['Zahnarzt am Donnerstag', 'danach Gym', 'nie gehört'], 2)).toEqual({ result: 'Zahnarzt am Donnerstag\ndanach Gym', texts: ['Zah', 'Zahnarzt am Donnerstag', 'Zahnarzt am Donnerstag\ndan', 'Zahnarzt am Donnerstag\ndanach Gym'], round: 2 })
  })

  it('stops by itself when nothing is said any more', async () => {
    const { result, round } = await run(['Zahnarzt', '', 'Gym', '', '', '', 'zu spät'])
    expect(result).toBe('Zahnarzt\nGym')
    expect(round).toBe(6)
  })

  it('keeps what it has when listening breaks, and says so when there is nothing', async () => {
    expect((await run(['Zahnarzt', new Error('unavailable')])).result).toBe('Zahnarzt')
    expect((await run([new Error('denied')])).result).toEqual(new Error('denied'))
  })
})

describe('a line for every sentence', () => {
  it.each([
    ['Zahnarzt am Donnerstag um 15 Uhr. Oma anrufen.', 'Zahnarzt am Donnerstag um 15 Uhr.\nOma anrufen.'],
    ['Termin bei Dr. Müller. Danach Gym!\nÜben', 'Termin bei Dr. Müller.\nDanach Gym!\nÜben'],
    ['Mathe S. 45 Nr. 3 am 14. Jänner', 'Mathe S. 45 Nr. 3 am 14. Jänner'],
    ['Milch, z. B. Hafermilch, usw. Kaufen', 'Milch, z. B. Hafermilch, usw. Kaufen'],
    ['Um 7.30 laufen', 'Um 7.30 laufen'],
  ])('%s', (text, lines) => {
    expect(linePerSentence(text)).toBe(lines)
  })
})
