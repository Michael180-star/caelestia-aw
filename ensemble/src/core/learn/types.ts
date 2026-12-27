import type { Place } from './teams'

export type Level = 1 | 2 | 3

export type Kind = 'card' | 'choice' | 'gap' | 'pairs' | 'sort' | 'order' | 'calc' | 'balance' | 'explain'

interface Base {
  id: string
  topic: string
  ask: string
  why?: string
  source?: string
  hint?: string
  level?: Level
  figure?: string
}

export interface Option {
  text: string
  right: boolean
  why?: string
}

export type Card = Base & { kind: 'card'; answer: string; group?: string }
export type Choice = Base & { kind: 'choice'; options: Option[] }
export type Gap = Base & { kind: 'gap'; wrong?: string[] }
export type Pairs = Base & { kind: 'pairs'; pairs: [string, string][] }
export type Sort = Base & { kind: 'sort'; groups: { name: string; items: string[] }[] }
export type Order = Base & { kind: 'order'; steps: string[] }
export type Calc = Base & { kind: 'calc'; values: [name: string, spec: string][]; result: string; unit?: string; tolerance: string; steps: string[]; slips: [formula: string, hint: string][]; probe: string }
export type Balance = Base & { kind: 'balance'; equation: string }
export type Explain = Base & { kind: 'explain'; points: string[]; answer?: string }

export type Exercise = Card | Choice | Gap | Pairs | Sort | Order | Calc | Balance | Explain

export interface Draft {
  subject: string
  title: string
  sources: string[]
  sheet: string
  tasks: Exercise[]
}

export interface Problem {
  line: number
  n: number | null
  kind: string
  text: string
}

export interface Folder extends Place {
  seen: string[]
  told?: string[]
}

export interface StudySubject {
  id: string
  name: string
  long?: string
  folder?: Folder
  thread?: string
  createdAt: number
  updatedAt: number
  deletedAt?: number
}

export interface StudySet {
  id: string
  subject: string
  title: string
  sources: string[]
  sheet: string
  tasks: Exercise[]
  exam?: { day: string; on: boolean }
  reported?: Record<string, string>
  createdAt: number
  updatedAt: number
  deletedAt?: number
}
