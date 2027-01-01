import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/source-serif-4'
import '@fontsource-variable/jetbrains-mono'
import './styles/tokens.css'
import './styles/app.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Ensemble } from './core/app'
import { store } from './core/store'
import { translate, type Translate } from './i18n'
import { detectPlatform } from './platform'
import { App } from './ui/App'
import { activityLabel } from './ui/chat/activity'
import { AppContext } from './ui/context'

const TEXT = {
  mainThread: 'thread.main',
  brief: 'routine.brief',
  checkin: 'routine.checkin',
  week: 'routine.week',
  noCloud: 'error.noCloud',
  subscription: 'accounts.defaultSubName',
  paused: 'note.paused',
  pausedBody: 'note.pausedBody',
  approval: 'note.approval',
  handOver: 'note.handOver',
  taskDone: 'note.taskDone',
  budget: 'note.budget',
  budgetBody: 'note.budgetBody',
  needsYou: 'note.needsYou',
  checking: 'note.checking',
  checked: 'note.checked',
  cloudLost: 'note.cloudLost',
  cloudLostChat: 'note.cloudLostChat',
  cloudNeeds: 'note.cloudNeeds',
  cloudNeedsSoon: 'note.cloudNeedsSoon',
  gptWorking: 'note.gptWorking',
  gptSilent: 'note.gptSilent',
  gptHelper: 'note.gptHelper',
  gptLost: 'note.gptLost',
  gptLostChat: 'note.gptLostChat',
  gptUnread: 'note.gptUnread',
  gptRefused: 'note.gptRefused',
  reply: 'note.reply',
  planOpen: 'note.planOpen',
  planStart: 'note.planStart',
  loginSoon: 'note.loginSoon',
  loginSoonBody: 'note.loginSoonBody',
  loginEnded: 'note.loginEnded',
  loginEndedBody: 'note.loginEndedBody',
  newMaterial: 'note.newMaterial',
  more: 'note.more',
  'study-overview': 'plan.study.overview',
  'study-practice': 'plan.study.practice',
  'study-trial': 'plan.study.trial',
  'study-review': 'plan.study.review',
} as const

const say: Translate = (key, vars) => translate(store.get().settings.language, key, vars)
const app = new Ensemble(detectPlatform(), (key, vars) => (key === 'action' ? activityLabel(say, vars?.label ?? 'tool') : say(TEXT[key], vars)))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppContext.Provider value={app}>
      <App />
    </AppContext.Provider>
  </StrictMode>,
)

void app.start()
