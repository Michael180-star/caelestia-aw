import { z } from 'zod'
import { REPO_NAME } from './github/api'
import { ROUTINE_ID } from './cloud/fire'

const OAUTH_TOKEN = /^sk-ant-oat\d\d-[A-Za-z0-9_-]+$/
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const Claude = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    email: z.string().trim().max(200).regex(EMAIL).optional(),
    existingLogin: z.boolean().default(false),
    setupToken: z.string().trim().regex(OAUTH_TOKEN).optional(),
    allowPct: z.number().int().min(10).max(100).optional(),
    share: z.number().int().min(0).max(100).optional(),
    routine: z.object({ id: z.string().trim().regex(ROUTINE_ID), token: z.string().trim().regex(OAUTH_TOKEN), startsPerDay: z.number().int().min(1).max(50).optional() }).strict().optional(),
  })
  .strict()
  .refine((c) => !(c.existingLogin && c.setupToken), { message: 'existingLogin or setupToken, not both' })
  .refine((c) => c.email || c.existingLogin || c.setupToken || c.routine, { message: 'email, existingLogin, setupToken or routine' })

const SetupFile = z
  .object({
    ensemble: z.literal(1),
    github: z.object({ repo: z.string().trim().regex(REPO_NAME), token: z.string().trim().min(1) }).strict().optional(),
    claude: z.array(Claude).max(10).default([]),
  })
  .strict()

export type SetupFile = z.infer<typeof SetupFile>
export type ClaudeSetup = z.infer<typeof Claude>

export function readSetupFile(text: string): { file: SetupFile } | { error: string } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { error: 'JSON' }
  }
  const parsed = SetupFile.safeParse(data)
  if (parsed.success) return { file: parsed.data }
  const issue = parsed.error.issues[0]
  return { error: [issue.path.join('.'), issue.message].filter(Boolean).join(': ') }
}
