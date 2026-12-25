export type VoicePhase = 'listening' | 'thinking' | 'cloud' | 'speaking' | 'idle' | 'closed'
export type VoiceProblem = 'denied' | 'microphone' | 'offline' | 'unavailable' | 'failed'

const KNOWN = ['denied', 'microphone', 'offline', 'unavailable'] as const

export const problemOf = (e: unknown): VoiceProblem => KNOWN.find((k) => e instanceof Error && e.message.endsWith(k)) ?? 'failed'

export interface VoiceState {
  phase: VoicePhase
  muted: boolean
  handsFree: boolean
  heard: string
  said: string
  problem: VoiceProblem | null
}

export type VoiceEvent =
  | { type: 'partial'; text: string }
  | { type: 'heard'; text: string }
  | { type: 'cloud' }
  | { type: 'speak'; text: string }
  | { type: 'done' }
  | { type: 'tap' }
  | { type: 'mute' }
  | { type: 'problem'; problem: VoiceProblem }
  | { type: 'close' }

const REPLYING = new Set<VoicePhase>(['thinking', 'cloud', 'speaking'])

export const initVoice = (handsFree: boolean): VoiceState => ({ phase: 'listening', muted: false, handsFree, heard: '', said: '', problem: null })

export function voiceReducer(s: VoiceState, e: VoiceEvent): VoiceState {
  if (s.phase === 'closed') return s
  switch (e.type) {
    case 'partial':
      return s.phase === 'listening' ? { ...s, heard: e.text, problem: null } : s
    case 'heard': {
      if (s.phase !== 'listening') return s
      const heard = e.text.trim()
      return heard ? { ...s, phase: 'thinking', heard, said: '' } : { ...s, phase: 'idle', heard: '' }
    }
    case 'cloud':
      return s.phase === 'thinking' ? { ...s, phase: 'cloud' } : s
    case 'speak':
      return REPLYING.has(s.phase) ? { ...s, phase: 'speaking', said: s.said ? `${s.said} ${e.text}` : e.text } : s
    case 'done':
      if (!REPLYING.has(s.phase)) return s
      return s.handsFree && !s.muted ? { ...s, phase: 'listening', heard: '' } : { ...s, phase: 'idle' }
    case 'tap':
      return s.phase === 'listening' ? s : { ...s, phase: 'listening', muted: false, heard: '', problem: null }
    case 'mute':
      if (!s.muted) return { ...s, muted: true, phase: s.phase === 'listening' ? 'idle' : s.phase }
      return s.phase === 'idle' ? { ...s, muted: false, phase: 'listening', heard: '', problem: null } : { ...s, muted: false }
    case 'problem':
      return { ...s, phase: 'idle', problem: e.problem }
    case 'close':
      return { ...s, phase: 'closed' }
  }
}
