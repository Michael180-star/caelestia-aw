import type { VoiceInfo, VoiceWant } from '../../src/platform/types'

export interface VoiceFile {
  url: string
  path: string
  size: number
  sha256: string
}

export interface PiperArchive extends VoiceFile {
  bin: string
}

export interface PiperVoice extends VoiceInfo {
  files: VoiceFile[]
}

export interface Plan {
  files: VoiceFile[]
  archive: PiperArchive | null
  size: number
}

type Row = [file: string, size: number, sha256: string]

const hf = (repo: string, rev: string, path: string, [file, size, sha256]: Row): VoiceFile => ({ url: `https://huggingface.co/${repo}/resolve/${rev}/${file}`, path, size, sha256 })

const EAR = {
  de: {
    rev: '9d8149b20626fcaad3590166a11b46079c709bb1',
    files: {
      encoder: ['encoder.int8.onnx', 63834398, '94158da36ca18f9c8fb0c36094a52c01d1fa5f0ca1f97f20539ff66ea96b7bf5'],
      decoder: ['decoder.onnx', 13733600, '0658e7637e2ff649219771ba575fc07f389506fb8d793ce40f145aae1a1a67e9'],
      joiner: ['joiner.int8.onnx', 1628001, '485f603ce6abd47c24d8d1460cd321df940f8cd19cc9e6fef7e3143970ff5e47'],
      tokens: ['tokens.txt', 21572, 'f9cf66a227bd4a2a6fe9bc6618de28fc90da1af2513994dcc9a563db2ff62c2e'],
    },
  },
  en: {
    rev: '8f42fbdd60a15d4ed36df49b37322de204d4058f',
    files: {
      encoder: ['encoder.int8.onnx', 63834398, '9c82d8d9d8cf6fc7377df6254888208f66ffef330815109b9692cfe762f6be99'],
      decoder: ['decoder.int8.onnx', 2132870, '38e6f0c5732a846c1063dd127b2357603693d92200f2fc1bc5a94097ae793ef4'],
      joiner: ['joiner.int8.onnx', 2693519, 'a06e5673e0348647afc8b6fdd3e892bdfa5522f6fc9e36f22dbb7c3b4ee56ce9'],
      tokens: ['tokens.txt', 43879, 'b3dccad9f3e6f492c76e189dd3d01086126e47ad5d41537ba2c12e6c73243630'],
    },
  },
} satisfies Record<string, { rev: string; files: Record<string, Row> }>

export const EAR_PARTS = ['encoder', 'decoder', 'joiner', 'tokens'] as const

const tongue = (language: string) => (language === 'en' ? 'en' : 'de')

export function earFiles(language: string): VoiceFile[] {
  const lang = tongue(language)
  const { rev, files } = EAR[lang]
  return EAR_PARTS.map((part) => hf(`csukuangfj/sherpa-onnx-tiny-asr-zipformer-${lang}-int8`, rev, `ear/${lang}/${part}.${part === 'tokens' ? 'txt' : 'onnx'}`, files[part] as Row))
}

const VOICES_REV = '375a0fe641dea077c2a47b4e9a056d6da521eed3'

function piperVoice(id: string, name: string, dir: string, onnx: [number, string], json: [number, string]): PiperVoice {
  const lang = id.slice(0, 5).replace('_', '-')
  const file = (ext: string, [size, sha256]: [number, string]) => hf('rhasspy/piper-voices', VOICES_REV, `voices/${id}${ext}`, [`${dir}/${id}${ext}`, size, sha256])
  return { id, name, lang, files: [file('.onnx', onnx), file('.onnx.json', json)] }
}

const VOICES: PiperVoice[] = [
  piperVoice('de_DE-thorsten-medium', 'Thorsten', 'de/de_DE/thorsten/medium', [63201294, '7e64762d8e5118bb578f2eea6207e1a35a8e0c30595010b666f983fc87bb7819'], [4819, '974adee790533adb273a1ac88f49027d2a1b8f0f2cf4905954a4791e79264e85']),
  piperVoice('de_DE-thorsten-high', 'Thorsten HD', 'de/de_DE/thorsten/high', [113895201, '9df1c43c61149ef9b39e618e2b861fbe41e1fcea9390b2dac62e8761573ea4f1'], [4875, '6de734444e4c3f9e33b7ebe2746dbc19b71e85f613e79c65acf623200b99a76a']),
  piperVoice('de_DE-kerstin-low', 'Kerstin', 'de/de_DE/kerstin/low', [63104526, 'd352a7641892cebf2903859af94e9ba81a141110215fe3943bcda7f7da401b7a'], [4158, '56e708556b7b9b7a53c4f8957e021421e69f11a600962bba554cffbe72cf2d47']),
  piperVoice('de_DE-ramona-low', 'Ramona', 'de/de_DE/ramona/low', [63104526, 'a1068592532aad8c49bf3d1a01b8749c11d7dba726689ee28ad64e7b627ae4c5'], [4157, '64906ab7a050ac685fa3dcea044baa798f67ed77be164f9c668a69298c6487d2']),
  piperVoice('en_US-lessac-medium', 'Lessac', 'en/en_US/lessac/medium', [63201294, '5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f'], [4885, 'efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0']),
  piperVoice('en_US-amy-medium', 'Amy', 'en/en_US/amy/medium', [63201294, 'b3a6e47b57b8c7fbe6a0ce2518161a50f59a9cdd8a50835c02cb02bdd6206c18'], [4882, '95a23eb4d42909d38df73bb9ac7f45f597dbfcde2d1bf9526fdeaf5466977d77']),
  piperVoice('en_US-ryan-medium', 'Ryan', 'en/en_US/ryan/medium', [63201294, 'abf4c274862564ed647ba0d2c47f8ee7c9b717d27bdad9219100eb310db4047a'], [4883, '44034c056cb15681b2ad494307c7f3f2e4499d1253c700c711fa0a4607ffe78d']),
  piperVoice('en_GB-alba-medium', 'Alba', 'en/en_GB/alba/medium', [63201294, '401369c4a81d09fdd86c32c5c864440811dbdcc66466cde2d64f7133a66ad03b'], [4888, 'aa965a2f02ecced632c2694e1fc72bbff6d65f265fab567ca945918c73dd89f4']),
]

const DEFAULT_VOICE = { de: 'de_DE-thorsten-medium', en: 'en_US-lessac-medium' }

export const voiceList = (): VoiceInfo[] => VOICES.map(({ id, name, lang }) => ({ id, name, lang }))

export function voiceFor({ language, voice }: Pick<VoiceWant, 'language' | 'voice'>): PiperVoice {
  const lang = tongue(language)
  return VOICES.find((v) => v.id === voice && v.lang.startsWith(lang)) ?? VOICES.find((v) => v.id === DEFAULT_VOICE[lang])!
}

const PIPER = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2'

const ARCHIVES: Record<string, Omit<PiperArchive, 'url' | 'path'> & { name: string }> = {
  'linux-x64': { name: 'piper_linux_x86_64.tar.gz', size: 26460462, sha256: 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992', bin: 'piper/piper' },
  'linux-arm64': { name: 'piper_linux_aarch64.tar.gz', size: 26004717, sha256: 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb', bin: 'piper/piper' },
  'win32-x64': { name: 'piper_windows_amd64.zip', size: 22477236, sha256: 'f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea', bin: 'piper/piper.exe' },
}

export function piperArchive(platform: string, arch: string): PiperArchive | null {
  const a = ARCHIVES[`${platform}-${arch}`]
  return a ? { url: `${PIPER}/${a.name}`, path: `downloads/${a.name}`, size: a.size, sha256: a.sha256, bin: a.bin } : null
}

export function plan(want: VoiceWant, archive: PiperArchive | null, has: (f: VoiceFile) => boolean, piperReady: boolean): Plan {
  const files = [...earFiles(want.language), ...(archive ? voiceFor(want).files : [])].filter((f) => !has(f))
  const missing = archive && !piperReady ? archive : null
  return { files, archive: missing, size: files.reduce((n, f) => n + f.size, missing?.size ?? 0) }
}
