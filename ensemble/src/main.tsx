import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/jetbrains-mono'
import './styles/tokens.css'
import './styles/app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Ensemble } from './core/app'
import { store } from './core/store'
import { translate } from './i18n'
import { detectPlatform } from './platform'
import { App } from './ui/App'
import { AppContext } from './ui/context'

const TEXT = {
  mainThread: 'thread.main',
  brief: 'routine.brief',
  checkin: 'routine.checkin',
  noKey: 'error.noKey',
  noCloud: 'error.noCloud',
  runNotStarted: 'error.runNotStarted',
  paused: 'note.paused',
  pausedBody: 'note.pausedBody',
  approval: 'note.approval',
  taskDone: 'note.taskDone',
  budget: 'note.budget',
  budgetBody: 'note.budgetBody',
  needsYou: 'note.needsYou',
} as const

const app = new Ensemble(detectPlatform(), (key, vars) => translate(store.get().settings.language, TEXT[key], vars))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppContext.Provider value={app}>
      <App />
    </AppContext.Provider>
  </StrictMode>,
)

void app.start()
