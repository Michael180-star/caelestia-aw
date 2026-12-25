import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import { useApp } from '../context'
import { ui } from '../state'
import { attach, type Incoming } from './attach'
import { photoName } from './photo'

function choose(photo: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: !photo, accept: photo ? 'image/*' : '', hidden: true })
    if (photo) input.setAttribute('capture', 'environment')
    const done = () => {
      input.remove()
      resolve([...(input.files ?? [])])
    }
    input.addEventListener('change', done)
    input.addEventListener('cancel', done)
    document.body.append(input)
    input.click()
  })
}

function useHasCamera(): boolean {
  const phone = useApp().platform.kind === 'android'
  const [found, setFound] = useState(false)
  useEffect(() => {
    const media = navigator.mediaDevices
    if (phone || !media) return
    const look = () => void media.enumerateDevices().then((all) => setFound(all.some((d) => d.kind === 'videoinput')), () => undefined)
    look()
    media.addEventListener('devicechange', look)
    return () => media.removeEventListener('devicechange', look)
  }, [phone])
  return phone || found
}

export function useAttach(key: string): { files: () => void; photo: (() => void) | null } {
  const t = useT()
  const app = useApp()
  const camera = useHasCamera()
  const pick = async (photo: boolean) => {
    const chosen = await choose(photo)
    const items: Incoming[] = chosen.map((file) => ({ file: photo ? new File([file], photoName(t('camera.file')), { type: file.type }) : file }))
    await attach(app, key, items)
  }
  const shoot = () => (app.platform.kind === 'android' ? void pick(true) : ui.set({ camera: key }))
  return { files: () => void pick(false), photo: camera ? shoot : null }
}
