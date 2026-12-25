import { useT } from '../../i18n'
import type { VoiceDownload } from '../../platform/types'
import { Orb } from '../components/Orb'
import { plainError } from '../errors'

export const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`

export function VoiceSetup({ download, text, onStart }: { download: VoiceDownload; text: string; onStart: () => void }) {
  const t = useT()
  const percent = Math.round(download.progress * 100)
  return (
    <div className="voice__setup">
      <Orb state={download.state === 'downloading' ? 'working' : 'idle'} size={120} label={t('composer.voice')} />
      <p>{text}</p>
      {download.state === 'downloading' ? (
        <>
          <div className="progress">
            <span style={{ width: `${percent}%` }} />
          </div>
          <p>{t('voice.downloading', { percent })}</p>
        </>
      ) : (
        <>
          {download.state === 'error' && <p className="voice__error">{t('voice.downloadFailed', { error: plainError(t, download.error ?? '') })}</p>}
          <button className="btn btn--primary" onClick={onStart}>
            {t('voice.download')}
          </button>
        </>
      )}
    </div>
  )
}
