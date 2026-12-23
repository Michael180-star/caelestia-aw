const SERVED = new Set(['kde', 'gnome', 'xfce', 'x-cinnamon', 'cinnamon', 'unity', 'pantheon', 'deepin', 'dde', 'ukui', 'cosmic', 'plasma'])

export function passwordStore(platform: string, argv: string[], env: Record<string, string | undefined>): string | null {
  if (platform !== 'linux' || argv.some((a) => a.startsWith('--password-store'))) return null
  const names = (env.XDG_CURRENT_DESKTOP || env.DESKTOP_SESSION || '').toLowerCase().split(':')
  return env.KDE_FULL_SESSION || names.some((name) => SERVED.has(name)) ? null : 'gnome-libsecret'
}
