import { describe, expect, it } from 'vitest'
import { passwordStore } from './keyring'

const store = (env: Record<string, string>, argv: string[] = ['ensemble', '--hidden'], platform = 'linux') => passwordStore(platform, argv, env)

describe('keyring', () => {
  it('uses the secret service on desktops the browser engine has no answer for', () => {
    expect(store({ XDG_CURRENT_DESKTOP: 'Hyprland' })).toBe('gnome-libsecret')
    expect(store({ XDG_CURRENT_DESKTOP: 'sway:wlroots' })).toBe('gnome-libsecret')
    expect(store({ DESKTOP_SESSION: 'niri' })).toBe('gnome-libsecret')
    expect(store({})).toBe('gnome-libsecret')
  })

  it('leaves the choice alone where it already works, or where someone made it', () => {
    for (const desktop of ['KDE', 'GNOME', 'ubuntu:GNOME', 'XFCE', 'X-Cinnamon', 'Unity', 'Pantheon', 'Deepin', 'DDE', 'UKUI', 'COSMIC']) expect(store({ XDG_CURRENT_DESKTOP: desktop })).toBeNull()
    expect(store({ DESKTOP_SESSION: 'plasma', KDE_FULL_SESSION: 'true' })).toBeNull()
    expect(store({ XDG_CURRENT_DESKTOP: 'Hyprland' }, ['ensemble', '--password-store=kwallet6'])).toBeNull()
    expect(store({ XDG_CURRENT_DESKTOP: 'Hyprland' }, ['ensemble'], 'win32')).toBeNull()
  })
})
