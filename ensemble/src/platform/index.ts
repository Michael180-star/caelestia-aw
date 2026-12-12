import { Capacitor } from '@capacitor/core'
import type { DesktopApi } from '../../electron/channels'
import type { Platform } from './types'
import { androidPlatform } from './android'
import { desktopPlatform } from './desktop'
import { webPlatform } from './web'

declare global {
  interface Window {
    ensemble?: DesktopApi
  }
}

export function detectPlatform(): Platform {
  if (window.ensemble) return desktopPlatform(window.ensemble)
  if (Capacitor.getPlatform() === 'android') return androidPlatform()
  return webPlatform()
}
