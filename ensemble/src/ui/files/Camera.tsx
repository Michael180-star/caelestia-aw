import { useEffect, useRef, useState } from 'react'
import { SwitchCamera } from 'lucide-react'
import { useT } from '../../i18n'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { ui } from '../state'
import { attach } from './attach'
import { photoName } from './photo'

const stop = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop())

export function Camera({ target }: { target: string }) {
  const t = useT()
  const app = useApp()
  const video = useRef<HTMLVideoElement>(null)
  const [cameras, setCameras] = useState<string[]>([])
  const [camera, setCamera] = useState<string | null>(null)
  const [state, setState] = useState<'starting' | 'ready' | 'failed'>('starting')
  const close = () => ui.set({ camera: null })

  useEffect(() => {
    let live = true
    let stream: MediaStream | null = null
    const start = async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: camera ? { exact: camera } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      if (!live) return stop(stream)
      video.current!.srcObject = stream
      const all = await navigator.mediaDevices.enumerateDevices()
      if (live) setCameras(all.filter((d) => d.kind === 'videoinput').map((d) => d.deviceId))
    }
    start().catch(() => live && setState('failed'))
    return () => {
      live = false
      stop(stream)
    }
  }, [camera])

  const next = () => {
    const now = (video.current?.srcObject as MediaStream | null)?.getVideoTracks()[0]?.getSettings().deviceId
    setState('starting')
    setCamera(cameras[(cameras.indexOf(now ?? '') + 1) % cameras.length])
  }

  const shoot = async () => {
    const el = video.current!
    const canvas = new OffscreenCanvas(el.videoWidth, el.videoHeight)
    canvas.getContext('2d')!.drawImage(el, 0, 0)
    const photo = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
    close()
    await attach(app, target, [{ file: new File([photo], photoName(t('camera.file')), { type: photo.type }) }])
  }

  return (
    <Sheet
      title={t('files.photo')}
      onClose={close}
      footer={
        <>
          {cameras.length > 1 && (
            <button className="btn btn--ghost" onClick={next} disabled={state === 'starting'}>
              <SwitchCamera size={18} /> {t('camera.switch')}
            </button>
          )}
          <button className="btn btn--primary" onClick={() => void shoot()} disabled={state !== 'ready'}>
            {t('camera.shoot')}
          </button>
        </>
      }
    >
      {state === 'failed' ? <p className="sheet__intro">{t('camera.failed')}</p> : <video ref={video} className="camera" autoPlay muted playsInline onPlaying={() => setState('ready')} />}
    </Sheet>
  )
}
