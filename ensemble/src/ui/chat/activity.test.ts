import { expect, it } from 'vitest'
import { translate, type Translate } from '../../i18n'
import { activityText, stepCount } from './activity'

const t: Translate = (key, vars) => translate('de', key, vars)

it('names known steps in the language of the user', () => {
  expect(activityText(t, { label: 'read', detail: 'Plan.pdf' })).toBe('Liest · Plan.pdf')
  expect(activityText(t, { label: 'chatgpt.bash' })).toBe('ChatGPT: Befehl')
  expect(activityText(t, { label: 'app.something_new' })).toBe('Werkzeug')
})

it('shows a step that comes as a finished text as it is, such as the check or a step from the cloud', () => {
  expect(activityText(t, { label: 'Prüft das Ergebnis' })).toBe('Prüft das Ergebnis')
  expect(activityText(t, { label: 'Tests laufen durch' })).toBe('Tests laufen durch')
})

it('counts a single step in the singular', () => {
  expect([1, 2].map((n) => stepCount(t, n))).toEqual(['1 Schritt', '2 Schritte'])
})
