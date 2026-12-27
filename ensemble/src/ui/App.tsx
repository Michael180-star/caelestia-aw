import { useEffect } from 'react'
import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { useEnsemble } from '../core/store'
import { goBack, useBack } from './back'
import { Chat } from './chat/Chat'
import { Ask } from './components/Ask'
import { Composer } from './components/Composer'
import { Header } from './components/Header'
import { LoginBanner } from './components/LoginBanner'
import { Orb } from './components/Orb'
import { TabBar } from './components/TabBar'
import { Camera } from './files/Camera'
import { DropZone } from './files/DropZone'
import { Viewer } from './files/Viewer'
import { Make } from './make/Make'
import { Mascots } from './mascot/Mascots'
import { useMedia } from './hooks'
import { FolderSheet, LinkSheet } from './learn/Folder'
import { NewTopic } from './learn/NewTopic'
import { Study } from './learn/round/Round'
import { Nav } from './Nav'
import { Celebration } from './plan/Celebration'
import { Onboarding } from './screens/Onboarding'
import { ScreenHost } from './screens/ScreenHost'
import { ui, useUi } from './state'
import { NewTask } from './tasks/NewTask'
import { TaskDetail } from './tasks/TaskDetail'
import { Tasks } from './tasks/Tasks'
import { useSetupFile } from './useSetupFile'
import { useTheme } from './useTheme'
import { useApp } from './context'
import { DictateSetup } from './voice/Dictate'
import { useReadAloud } from './voice/useReadAloud'
import { VoiceMode } from './voice/VoiceMode'

export function App() {
  const { platform } = useApp()
  useTheme()
  const ready = useEnsemble((s) => s.ready)
  const onboarded = useEnsemble((s) => s.settings.onboarded)
  const motionLevel = useEnsemble((s) => s.settings.motion)
  const settingUp = useUi((s) => s.settingUp)
  useSetupFile(ready)
  useEffect(() => platform.onBack?.(goBack), [platform])
  useEffect(() => platform.onNote?.(ui.follow), [platform])
  return (
    <MotionConfig reducedMotion={motionLevel === 'full' ? 'user' : 'always'}>
      <div className="titlebar" />
      {!ready ? (
        <div className="boot">
          <Orb state="working" />
        </div>
      ) : onboarded && !settingUp ? (
        <Shell />
      ) : (
        <>
          <Onboarding />
          <Toast low />
        </>
      )}
    </MotionConfig>
  )
}

function Shell() {
  const app = useApp()
  const wide = useMedia('(min-width: 900px)')
  const tab = useUi((s) => s.tab)
  const menu = useUi((s) => s.menu)
  const taskId = useUi((s) => s.taskId)
  const newTask = useUi((s) => s.newTask)
  const newTopic = useUi((s) => s.newTopic !== null)
  const folder = useUi((s) => s.folder)
  const linking = useUi((s) => s.linking)
  const study = useUi((s) => s.study)
  const talking = useUi((s) => s.voice)
  const dictateSetup = useUi((s) => s.dictateSetup)
  const camera = useUi((s) => s.camera)
  const viewer = useUi((s) => s.viewer)
  const voice = app.platform.voice
  const drawer = !wide && menu
  useReadAloud()
  useBack(drawer ? () => ui.set({ menu: false }) : null)
  return (
    <div className={`app${wide ? ' app--wide' : ''}`}>
      {wide && (
        <aside className="sidebar">
          <Nav />
        </aside>
      )}
      <main className="main">
        <Header />
        <LoginBanner />
        <div className="stage">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={tab} className="stage__view" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}>
              {tab === 'chat' ? <Chat /> : tab === 'tasks' ? <Tasks /> : <Make />}
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="dock">
          <div className="dock__lane">
            <Mascots />
            {tab === 'chat' && <Composer />}
          </div>
          <TabBar />
        </div>
      </main>
      <AnimatePresence>
        {drawer && (
          <motion.div key="drawer" className="drawer-layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            <div className="sheet-scrim" onClick={() => ui.set({ menu: false })} />
            <motion.aside className="drawer" initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: 'spring', stiffness: 420, damping: 40 }}>
              <Nav />
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
      <ScreenHost />
      <AnimatePresence>
        {taskId && <TaskDetail key={taskId} id={taskId} />}
        {newTask && <NewTask key="new-task" />}
        {newTopic && <NewTopic key="new-topic" />}
        {linking && <LinkSheet key="linking" pick={linking} />}
        {folder && <FolderSheet key={`folder-${folder.id}`} {...folder} />}
        {study && <Study key="study" session={study} />}
        {talking && voice && <VoiceMode key="voice" voice={voice} />}
        {dictateSetup && voice && <DictateSetup key="dictate-setup" voice={voice} target={dictateSetup} />}
        {camera && <Camera key="camera" target={camera} />}
        {viewer && <Viewer key="viewer" file={viewer} />}
      </AnimatePresence>
      <Celebration />
      <Ask />
      <DropZone />
      <Toast />
    </div>
  )
}

function Toast({ low }: { low?: boolean }) {
  const toast = useUi((s) => s.toast)
  return (
    <AnimatePresence>
      {toast && (
        <motion.div key={toast.id} className={`toast${low ? ' toast--low' : ''}`} role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
          <span>{toast.text}</span>
          {toast.action && (
            <button className="toast__action" onClick={toast.action.run}>
              {toast.action.label}
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
