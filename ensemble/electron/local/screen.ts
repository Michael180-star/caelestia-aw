import { desktopCapturer, nativeImage, screen, type NativeImage } from 'electron'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fitInside, focusedOutput } from './screenSource'

const MAX_EDGE = 1568

function run(command: string, args: string[]) {
  return new Promise<Buffer>((resolve, reject) =>
    execFile(command, args, { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, timeout: 15_000 }, (err, stdout) => (err ? reject(err) : resolve(stdout))),
  )
}

const missing = (err: unknown) => (err as NodeJS.ErrnoException | null)?.code === 'ENOENT'

function encode(image: NativeImage) {
  const size = image.getSize()
  const fit = fitInside(size.width, size.height, MAX_EDGE)
  return (fit.width < size.width ? image.resize({ ...fit, quality: 'good' }) : image).toJPEG(80).toString('base64')
}

async function focusedWaylandOutput() {
  const query = process.env.HYPRLAND_INSTANCE_SIGNATURE ? run('hyprctl', ['-j', 'monitors']) : run('swaymsg', ['-t', 'get_outputs'])
  return focusedOutput((await query.catch(() => Buffer.alloc(0))).toString('utf8'))
}

async function withGrim(active: boolean) {
  const output = active ? await focusedWaylandOutput() : null
  try {
    return [encode(nativeImage.createFromBuffer(await run('grim', [...(output ? ['-o', output] : []), '-t', 'png', '-'])))]
  } catch (err) {
    if (missing(err)) throw new Error('Unter Hyprland und Sway braucht Ensemble für Bildschirmfotos das Programm grim. Installier es über die Paketverwaltung.')
    throw err
  }
}

async function saved(file: string) {
  for (let tries = 0; tries < 25; tries++) {
    const image = nativeImage.createFromPath(file)
    if (!image.isEmpty()) return image
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('Spectacle hat kein Bild gespeichert.')
}

async function withSpectacle(active: boolean) {
  const dir = await mkdtemp(join(tmpdir(), 'ensemble-'))
  const file = join(dir, 'screen.png')
  try {
    await run('spectacle', ['-b', '-n', active ? '-m' : '-f', '-o', file])
    return [encode(await saved(file))]
  } catch (err) {
    if (missing(err)) throw new Error('Unter KDE Plasma braucht Ensemble für Bildschirmfotos Spectacle. Installier es über Discover oder die Paketverwaltung.')
    throw err
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function withElectron(active: boolean) {
  const displays = screen.getAllDisplays()
  const edge = Math.max(...displays.map((d) => Math.round(Math.max(d.size.width, d.size.height) * d.scaleFactor)))
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: edge, height: edge } })
  const target = active ? String(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id) : null
  const chosen = target ? sources.filter((s) => s.display_id === target) : sources
  const shots = (chosen.length ? chosen : sources.slice(0, 1)).filter((s) => !s.thumbnail.isEmpty())
  if (!shots.length) throw new Error(process.platform === 'darwin' ? 'macOS hat kein Bildschirmfoto freigegeben. Erlaube Ensemble die Bildschirmaufnahme in den Systemeinstellungen unter Datenschutz und Sicherheit.' : 'Das System hat kein Bildschirmfoto freigegeben.')
  return shots.map((s) => encode(s.thumbnail))
}

const kde = () => process.platform === 'linux' && (process.env.XDG_CURRENT_DESKTOP ?? '').split(':').includes('KDE')
const wlroots = () => process.platform === 'linux' && !!(process.env.HYPRLAND_INSTANCE_SIGNATURE || process.env.SWAYSOCK)

export function captureScreen(active: boolean): Promise<string[]> {
  if (kde()) return withSpectacle(active)
  return wlroots() ? withGrim(active) : withElectron(active)
}
