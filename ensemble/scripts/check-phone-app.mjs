import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const out = join(root, 'android/app/build/outputs/apk/release')

export default function check() {
  const apk = join(out, 'app-release.apk')
  if (!existsSync(apk)) return console.warn('  • no phone app found, this package comes without one (npm run android:release builds it)')
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const built = JSON.parse(readFileSync(join(out, 'output-metadata.json'), 'utf8')).elements[0].versionName
  const ear = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' }).split('\n').filter((name) => name.startsWith('assets/ear/de/'))
  if (ear.length !== 4) throw new Error('The phone app lacks the speech model that the PC uses too. Run npm run android:release first.')
  const page = execFileSync('unzip', ['-p', apk, 'assets/public/index.html'], { encoding: 'utf8' })
  if (built !== version || page !== readFileSync(join(root, 'dist/index.html'), 'utf8')) throw new Error(`The phone app (${built}) does not match this build (${version}). Run npm run android:release first.`)
}
