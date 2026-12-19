import { tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { captureScreen } from './screen'

interface NativeOptions {
  screen: boolean
  handOver(instruction: string): Promise<boolean>
  reload(): Promise<string>
}

const text = (value: string, isError = false) => ({ content: [{ type: 'text' as const, text: value }], isError })
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err))

export function nativeTools(o: NativeOptions) {
  const seeScreen = tool(
    'see_screen',
    'Macht ein Bildschirmfoto dieses PCs und zeigt es dir. Nur nutzen, wenn du wirklich sehen musst, was gerade auf dem Bildschirm ist.',
    { screen: z.enum(['active', 'all']).optional().describe('active: der Bildschirm mit dem Fokus (Standard), all: alle Bildschirme') },
    async ({ screen }) => {
      try {
        const shots = await captureScreen(screen !== 'all')
        return {
          content: shots.flatMap((data, n) => [
            ...(shots.length > 1 ? [{ type: 'text' as const, text: `Bildschirm ${n + 1} von ${shots.length}` }] : []),
            { type: 'image' as const, data, mimeType: 'image/jpeg' },
          ]),
        }
      } catch (err) {
        return text(`Kein Bildschirmfoto möglich: ${reason(err)}`, true)
      }
    },
  )
  const handOver = tool(
    'hand_over',
    'Übergibt an den Menschen und wartet, bis er auf „Fertig“ tippt. Für Dinge, die nur er am PC tun kann: anmelden, ein Captcha lösen, etwas bestätigen.',
    { instruction: z.string().trim().min(1).describe('Was der Mensch tun soll, ein, zwei Sätze') },
    async ({ instruction }) => text((await o.handOver(instruction)) ? 'Der Mensch ist fertig. Mach weiter.' : 'Der Mensch hat abgebrochen.'),
  )
  const reload = tool('reload_extensions', 'Lädt Skills und Plugins neu, nachdem du welche angelegt oder geändert hast.', {}, async () => {
    try {
      return text(await o.reload())
    } catch (err) {
      return text(`Neu laden fehlgeschlagen: ${reason(err)}`, true)
    }
  })
  return o.screen ? [seeScreen, handOver, reload] : [handOver, reload]
}
