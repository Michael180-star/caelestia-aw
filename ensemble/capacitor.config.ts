import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'app.ensemble.agent',
  appName: 'Ensemble',
  webDir: 'dist',
  backgroundColor: '#262624',
  plugins: {
    SystemBars: { insetsHandling: 'native', initialViewportFitValueHint: 'cover', style: 'DARK' },
    LocalNotifications: { smallIcon: 'ic_stat_ensemble', iconColor: '#D97757' },
    BackgroundRunner: { label: 'app.ensemble.agent.check', src: 'runners/background.js', event: 'check', repeat: true, interval: 15, autoStart: true },
  },
}

export default config
