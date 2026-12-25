import { afterEach, describe, expect, it } from 'vitest'
import { patchSettings } from '../core/actions'
import { translate, type Key } from '../i18n'
import { connectError, plainError } from './errors'
import { ui } from './state'

const t = (key: Key, vars?: Record<string, string | number>) => translate('de', key, vars)

afterEach(() => {
  patchSettings({ language: 'de' })
  ui.set({ toast: null })
})

describe('errors in plain words', () => {
  it.each(['net::ERR_INTERNET_DISCONNECTED', 'net::ERR_NAME_NOT_RESOLVED', 'net::ERR_CERT_AUTHORITY_INVALID', 'fetch failed', 'getaddrinfo EAI_AGAIN registry.npmjs.org', 'read ECONNRESET'])('asks to check the connection instead of printing %s', (message) => {
    expect(plainError(t, new Error(message))).toBe(t('error.offline'))
    expect(plainError(t, message)).toBe(t('error.offline'))
    expect(connectError(t, new Error(message))).toBe(t('error.offline'))
  })

  it('explains a missing keyring', () => {
    expect(plainError(t, new Error('Error while encrypting the text provided to safeStorage.encryptString.'))).toBe(t('error.keyring'))
  })

  it('leaves every other reason as it is', () => {
    expect(plainError(t, new Error('Prüfsumme falsch: whisper/model.onnx'))).toBe('Prüfsumme falsch: whisper/model.onnx')
    expect(plainError(t, 'HTTP 503')).toBe('HTTP 503')
  })

  it('reaches the toast in the language of the app', () => {
    patchSettings({ language: 'en' })
    ui.fail(new Error('net::ERR_TIMED_OUT'))
    expect(ui.get().toast?.text).toBe(translate('en', 'error.offline'))
  })
})
