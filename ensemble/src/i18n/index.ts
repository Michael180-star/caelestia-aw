import { useCallback } from 'react'
import { useEnsemble } from '../core/store'
import type { Settings } from '../core/types'
import { de, type Key } from './de'
import { en } from './en'

export type { Key }
export type Vars = Record<string, string | number>
export type Translate = (key: Key, vars?: Vars) => string

const DICTS: Record<Settings['language'], Partial<Record<Key, string>>> = { de, en }

export function translate(lang: Settings['language'], key: Key, vars?: Vars): string {
  const raw = DICTS[lang][key] ?? de[key]
  return vars ? raw.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : raw
}

export function useT(): Translate {
  const lang = useEnsemble((s) => s.settings.language)
  return useCallback((key, vars) => translate(lang, key, vars), [lang])
}
