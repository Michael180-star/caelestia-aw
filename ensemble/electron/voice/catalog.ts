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

const WHISPER = {
  accurate: {
    repo: 'onnx-community/whisper-small',
    rev: '36050c46d777d46dc4b5f43f6d90574fc38f8732',
    files: [
      ['config.json', 2227, '457854d452f17661e197d74aee12b8e74fb75ba30ebfaa7426d0d61ea1e08a18'],
      ['generation_config.json', 3893, 'f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0'],
      ['preprocessor_config.json', 339, 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
      ['tokenizer.json', 2480466, '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
      ['tokenizer_config.json', 282683, '2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce'],
      ['onnx/encoder_model.onnx', 352825870, 'b37cd6625dc36f9178ec7539a1876b9680ea26a910097e092be39dc766320c7b'],
      ['onnx/decoder_model_merged_quantized.onnx', 156750845, 'ec07c3cbb64172c39791e26ee870a65ac22b458c36722bfe2776b3dbf741e0c9'],
    ] as Row[],
  },
  fast: {
    repo: 'onnx-community/whisper-base',
    rev: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
    files: [
      ['config.json', 2243, 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b'],
      ['generation_config.json', 3832, '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0'],
      ['preprocessor_config.json', 339, 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
      ['tokenizer.json', 2480466, '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566'],
      ['tokenizer_config.json', 282682, '2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573'],
      ['onnx/encoder_model.onnx', 82468078, 'a9f3b752833b49e880dec91ee5b6d936112be7c3ea07c221024ba493439f46fe'],
      ['onnx/decoder_model_merged_quantized.onnx', 53693315, 'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b'],
    ] as Row[],
  },
}

export const whisperModel = (fast: boolean) => WHISPER[fast ? 'fast' : 'accurate'].repo

export function whisperFiles(fast: boolean): VoiceFile[] {
  const { repo, rev, files } = WHISPER[fast ? 'fast' : 'accurate']
  return files.map((row) => hf(repo, rev, `whisper/${repo}/${row[0]}`, row))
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
  const lang = language === 'en' ? 'en' : 'de'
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
  const files = [...whisperFiles(want.fast), ...(archive ? voiceFor(want).files : [])].filter((f) => !has(f))
  const missing = archive && !piperReady ? archive : null
  return { files, archive: missing, size: files.reduce((n, f) => n + f.size, missing?.size ?? 0) }
}
