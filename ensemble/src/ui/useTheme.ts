import { useEffect, useState } from 'react'
import { useEnsemble } from '../core/store'
import { useT } from '../i18n'
import { useApp } from './context'

const FONTS = { sans: 'var(--font-sans)', serif: 'var(--font-serif)', system: 'system-ui, sans-serif' } as const

function useSystemDark() {
  const query = '(prefers-color-scheme: dark)'
  const [dark, setDark] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query)
    const on = () => setDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return dark
}

export function useTheme() {
  const t = useT()
  const app = useApp()
  const s = useEnsemble((st) => st.settings)
  const systemDark = useSystemDark()
  const theme = s.theme === 'system' ? (systemDark ? 'dark' : 'light') : s.theme

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.dataset.motion = s.motion
    root.dataset.compact = String(s.compact)
    root.lang = s.language
    root.style.setProperty('--accent', s.accent)
    root.style.setProperty('--scale', String(s.fontScale))
    root.style.setProperty('--font-chat', s.chatFont === 'custom' ? `"${s.customFont.replace(/"/g, '')}", var(--font-sans)` : FONTS[s.chatFont])
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
    const fg = getComputedStyle(root).getPropertyValue('--text').trim()
    void app.platform.pc?.setChrome(bg, fg)
    void app.platform.paint?.(theme === 'dark')
  }, [app, theme, s.motion, s.compact, s.language, s.accent, s.fontScale, s.chatFont, s.customFont])

  useEffect(() => {
    void app.platform.pc?.setTray(s.keepInTray, { open: t('tray.open'), quit: t('tray.quit') })
  }, [app, s.keepInTray, t])

  useEffect(() => {
    if (s.onboarded) void app.platform.pc?.setAutostart(s.autostart)
  }, [app, s.autostart, s.onboarded])
}
