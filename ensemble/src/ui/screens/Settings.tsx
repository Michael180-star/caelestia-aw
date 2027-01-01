import { useState } from 'react'
import { patchSettings } from '../../core/actions'
import { MODELS, currentModel } from '../../core/defaults'
import { useEnsemble } from '../../core/store'
import type { Effort, MascotFrequency, MotionLevel, PermissionLevel, Settings as SettingsT, Theme } from '../../core/types'
import { useT } from '../../i18n'
import { Choice, Row, Section, Segmented, Select, Slider, Toggle } from '../components/Form'
import { Page } from '../components/Page'
import { useApp } from '../context'
import { plainError } from '../errors'
import { ui } from '../state'
import { megabytes } from '../voice/VoiceSetup'
import { useVoiceStatus } from '../voice/useVoiceStatus'
import { SetupChecklist } from './SetupChecklist'

const ACCENTS = ['#D97757', '#C96442', '#D4A27F', '#7A9E7E', '#6A9BCC', '#B08FD8']
const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

const modelName = (id: string) =>
  id
    .replace(/^claude-/, '')
    .replace(/-(\d+)-(\d+)$/, ' $1.$2')
    .replace(/^\w/, (c) => c.toUpperCase())

export function Settings() {
  const t = useT()
  const app = useApp()
  const s = useEnsemble((st) => st.settings)
  const set = (patch: Partial<SettingsT>) => patchSettings(patch)
  const desktop = app.platform.kind === 'desktop'
  const { pinHome } = app.platform

  return (
    <Page title={t('screen.settings')} onBack={() => ui.set({ screen: null })}>
      {desktop && <SetupChecklist />}
      <Section title={t('settings.general')}>
        <Row label={t('settings.name')}>
          <input className="field field--inline" value={s.name} placeholder={t('settings.namePlaceholder')} onChange={(e) => set({ name: e.target.value })} />
        </Row>
        <Row label={t('settings.language')}>
          <Segmented value={s.language} onChange={(language) => set({ language })} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} />
        </Row>
        <Row label={t('settings.address')}>
          <Segmented value={s.address} onChange={(address) => set({ address })} options={[{ value: 'du', label: 'Du' }, { value: 'sie', label: 'Sie' }]} />
        </Row>
        {desktop && (
          <>
            <Row label={t('settings.autostart')}>
              <Toggle on={s.autostart} onChange={(autostart) => set({ autostart })} />
            </Row>
            <Row label={t('settings.tray')} hint={t('settings.trayHint')}>
              <Toggle on={s.keepInTray} onChange={(keepInTray) => set({ keepInTray })} />
            </Row>
            <Row label={t('settings.shortcut')} hint={t('settings.shortcutHint')} onClick={() => ui.set({ screen: 'pc' })} />
          </>
        )}
        {pinHome && <Row label={t('home.pin')} hint={t('home.hint')} onClick={() => void pinHome().then((asked) => ui.toast(t(asked ? 'home.asked' : 'home.refused'), 8000), ui.fail)} />}
      </Section>

      <Section title={t('settings.look')}>
        <Row label={t('settings.theme')}>
          <Segmented<Theme>
            value={s.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { value: 'dark', label: t('settings.dark') },
              { value: 'light', label: t('settings.light') },
              { value: 'system', label: t('settings.system') },
            ]}
          />
        </Row>
        <Row label={t('settings.accent')}>
          <span className="swatches">
            {ACCENTS.map((c) => (
              <button key={c} className={`swatch${s.accent.toLowerCase() === c.toLowerCase() ? ' is-active' : ''}`} style={{ background: c }} aria-label={c} onClick={() => set({ accent: c })} />
            ))}
            <input className="swatch swatch--custom" type="color" value={s.accent} onChange={(e) => set({ accent: e.target.value })} aria-label={t('settings.customColor')} />
          </span>
        </Row>
        <Row label={t('settings.chatFont')}>
          <Select<SettingsT['chatFont']>
            value={s.chatFont}
            onChange={(chatFont) => set({ chatFont })}
            options={[
              { value: 'sans', label: 'Hanken Grotesk' },
              { value: 'serif', label: 'Source Serif' },
              { value: 'system', label: t('settings.systemFont') },
              { value: 'custom', label: t('settings.customFont') },
            ]}
          />
        </Row>
        {s.chatFont === 'custom' && (
          <Row label={t('settings.fontName')} hint={t('settings.fontNameHint')}>
            <input className="field field--inline" value={s.customFont} placeholder="Anthropic Sans" onChange={(e) => set({ customFont: e.target.value })} />
          </Row>
        )}
        <Row label={t('settings.fontSize')}>
          <Slider value={s.fontScale} min={0.85} max={1.3} step={0.05} onChange={(fontScale) => set({ fontScale })} format={(v) => `${Math.round(v * 100)} %`} />
        </Row>
        <Row label={t('settings.compact')}>
          <Toggle on={s.compact} onChange={(compact) => set({ compact })} />
        </Row>
        <Row label={t('settings.motion')}>
          <Segmented<MotionLevel>
            value={s.motion}
            onChange={(motion) => set({ motion })}
            options={[
              { value: 'full', label: t('settings.motionFull') },
              { value: 'reduced', label: t('settings.motionReduced') },
              { value: 'off', label: t('settings.off') },
            ]}
          />
        </Row>
        <Row label={t('settings.mascots')} hint={t('settings.mascotsHint')}>
          <Select<MascotFrequency>
            value={s.mascots}
            onChange={(mascots) => set({ mascots })}
            options={[
              { value: 'off', label: t('settings.off') },
              { value: 'rare', label: t('settings.rare') },
              { value: 'sometimes', label: t('settings.sometimes') },
              { value: 'often', label: t('settings.often') },
            ]}
          />
        </Row>
      </Section>

      <Section title={t('settings.agent')}>
        <Row label={t('settings.model')}>
          <Select value={currentModel(s.model)} onChange={(model) => set({ model })} options={MODELS.map((m) => ({ value: m, label: modelName(m) }))} />
        </Row>
        <Row label={t('settings.effort')} hint={t('settings.effortHint')} stack>
          <Segmented<Effort> value={s.taskEffort} onChange={(taskEffort) => set({ taskEffort })} options={EFFORTS.map((e) => ({ value: e, label: t(`effort.${e}`) }))} />
        </Row>
        <Row label={t('settings.thrifty')} hint={t('settings.thriftyHint')}>
          <Toggle on={s.thrifty} onChange={(thrifty) => set({ thrifty })} />
        </Row>
        <Row label={t('settings.tone')}>
          <Select<SettingsT['tone']>
            value={s.tone}
            onChange={(tone) => set({ tone })}
            options={[
              { value: 'warm', label: t('settings.toneWarm') },
              { value: 'neutral', label: t('settings.toneNeutral') },
              { value: 'terse', label: t('settings.toneTerse') },
            ]}
          />
        </Row>
        <Row label={t('settings.length')}>
          <Select<SettingsT['length']>
            value={s.length}
            onChange={(length) => set({ length })}
            options={[
              { value: 'short', label: t('settings.lengthShort') },
              { value: 'normal', label: t('settings.lengthNormal') },
              { value: 'long', label: t('settings.lengthLong') },
            ]}
          />
        </Row>
        <Row label={t('settings.proactivity')}>
          <Select<SettingsT['proactivity']>
            value={s.proactivity}
            onChange={(proactivity) => set({ proactivity })}
            options={[
              { value: 'reserved', label: t('settings.proactiveLow') },
              { value: 'normal', label: t('settings.proactiveNormal') },
              { value: 'active', label: t('settings.proactiveHigh') },
            ]}
          />
        </Row>
        <Row label={t('settings.verify')} hint={t('settings.verifyHint')}>
          <Toggle on={s.verifyTasks} onChange={(verifyTasks) => set({ verifyTasks })} />
        </Row>
        <div className="row-item row-item--stack">
          <span className="row-item__label">{t('settings.instructions')}</span>
          <LazyArea value={s.instructions} placeholder={t('settings.instructionsPlaceholder')} onSave={(instructions) => set({ instructions })} />
        </div>
      </Section>

      <Section title={t('settings.routines')}>
        <Row label={t('screen.routines')} hint={t('settings.routinesHint')} onClick={() => ui.set({ screen: 'routines' })} />
        <Row label={t('settings.quiet')} hint={t('settings.quietHint')} stack>
          <span className="time-range">
            <input className="field field--time" type="time" value={s.quietFrom} onChange={(e) => e.target.value && set({ quietFrom: e.target.value })} />
            <span>–</span>
            <input className="field field--time" type="time" value={s.quietTo} onChange={(e) => e.target.value && set({ quietTo: e.target.value })} />
          </span>
        </Row>
        <Row label={t('routines.pauseAll')}>
          <Toggle on={s.pauseAll} onChange={(pauseAll) => set({ pauseAll })} />
        </Row>
      </Section>

      <Section title={t('settings.permissions')} note={t(`permission.${s.permission}.hint`)}>
        <Choice<PermissionLevel>
          value={s.permission}
          onChange={(permission) => set({ permission })}
          options={[
            { value: 'auto', label: t('permission.auto') },
            { value: 'ask-risky', label: t('permission.ask-risky') },
            { value: 'ask-always', label: t('permission.ask-always') },
            { value: 'full', label: t('permission.full') },
          ]}
        />
        {desktop && (
          <>
            <Row label={t('settings.terminal')} hint={t('settings.terminalHint')}>
              <Toggle on={s.terminal} onChange={(terminal) => set({ terminal })} />
            </Row>
            <Row label={t('settings.screen')} hint={t('settings.screenHint')}>
              <Toggle on={s.screen} onChange={(screen) => set({ screen })} />
            </Row>
            <Row label={t('settings.browser')} hint={t('settings.browserHint')}>
              <Toggle on={s.browser} onChange={(browser) => set({ browser })} />
            </Row>
            {s.browser && (
              <Row label={t('settings.browserVisible')} hint={t('settings.browserVisibleHint')}>
                <Toggle on={s.browserVisible} onChange={(browserVisible) => set({ browserVisible })} />
              </Row>
            )}
            <FolderList folders={s.folders} onChange={(folders) => set({ folders })} />
          </>
        )}
        <Row label={t('settings.webTools')} hint={t('settings.webToolsHint')}>
          <Toggle on={s.webTools} onChange={(webTools) => set({ webTools })} />
        </Row>
        <div className="row-item row-item--stack">
          <span className="row-item__label">{t('settings.rules')}</span>
          <LazyArea value={s.rules.join('\n')} placeholder={t('settings.rulesPlaceholder')} onSave={(text) => set({ rules: text.split('\n').map((r) => r.trim()).filter(Boolean) })} />
        </div>
      </Section>

      <Section title={t('settings.budgets')} note={t('settings.budgetsHint')}>
        <Row label={t('settings.taskBudget')}>
          <Slider value={s.taskBudgetUsd} min={0.5} max={50} step={0.5} onChange={(taskBudgetUsd) => set({ taskBudgetUsd })} format={(v) => `$${v}`} />
        </Row>
        <Row label={t('settings.routineBudget')}>
          <Slider value={s.routineBudgetUsd} min={0.25} max={20} step={0.25} onChange={(routineBudgetUsd) => set({ routineBudgetUsd })} format={(v) => `$${v}`} />
        </Row>
      </Section>

      <Section title={t('settings.notifications')}>
        {(['needs-you', 'plan', 'done', 'brief', 'checkin', 'material', 'limit'] as const).map((kind) => (
          <Row key={kind} label={t(`notify.${kind}`)}>
            <Toggle on={s.notify[kind]} onChange={(on) => set({ notify: { ...s.notify, [kind]: on } })} />
          </Row>
        ))}
      </Section>

      <VoiceSection />
      <SyncRow />
      <DataSection />
    </Page>
  )
}

function VoiceSection() {
  const t = useT()
  const app = useApp()
  const s = useEnsemble((st) => st.settings)
  const voice = app.platform.voice
  const [status, prepare] = useVoiceStatus(voice)
  if (!voice || !status) return null
  const set = (patch: Partial<SettingsT>) => patchSettings(patch)
  const voices = status.voices.filter((v) => v.lang.toLowerCase().startsWith(s.language))
  const pack = status.download
  const percent = pack ? Math.round(pack.progress * 100) : 0
  return (
    <Section title={t('settings.voice')}>
      <Row label={t('settings.voiceHandsFree')} hint={t('settings.voiceHandsFreeHint')}>
        <Toggle on={s.voiceHandsFree} onChange={(voiceHandsFree) => set({ voiceHandsFree })} />
      </Row>
      <Row label={t('settings.voiceRead')}>
        <Toggle on={s.voiceReadReplies} onChange={(voiceReadReplies) => set({ voiceReadReplies })} />
      </Row>
      {voices.length > 0 && (
        <Row label={t('settings.voiceName')}>
          <Select value={voices.some((v) => v.id === s.voiceName) ? s.voiceName : ''} onChange={(voiceName) => set({ voiceName })} options={[{ value: '', label: t('settings.voiceDefault') }, ...voices.map((v) => ({ value: v.id, label: v.name }))]} />
        </Row>
      )}
      <Row label={t('settings.voiceRate')}>
        <Slider value={s.voiceRate} min={0.6} max={1.6} step={0.1} onChange={(voiceRate) => set({ voiceRate })} format={(v) => `${v.toFixed(1)}×`} />
      </Row>
      {pack && (
        <>
          <Row label={t('settings.voiceRecognition')}>
            <Segmented value={s.voiceFast ? 'fast' : 'accurate'} onChange={(v) => set({ voiceFast: v === 'fast' })} options={[{ value: 'fast', label: t('settings.voiceFast') }, { value: 'accurate', label: t('settings.voiceAccurate') }]} />
          </Row>
          <Row
            label={t('settings.voicePack')}
            hint={pack.state === 'ready' ? t('settings.voicePackReady') : pack.state === 'downloading' ? t('voice.downloading', { percent }) : pack.state === 'error' ? t('voice.downloadFailed', { error: plainError(t, pack.error ?? '') }) : t('settings.voicePackMissing', { size: megabytes(pack.size) })}
            onClick={pack.state === 'missing' || pack.state === 'error' ? prepare : undefined}
          />
        </>
      )}
      {status.speak && <Row label={t('settings.voiceTest')} onClick={() => void voice.speak(t('settings.voiceSample'), { language: s.language, rate: s.voiceRate, voice: s.voiceName }).catch(() => undefined)} />}
    </Section>
  )
}

function LazyArea({ value, placeholder, onSave }: { value: string; placeholder: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <textarea
      className="field field--area"
      rows={3}
      value={draft ?? value}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onSave(draft)
        setDraft(null)
      }}
    />
  )
}

function FolderList({ folders, onChange }: { folders: string[]; onChange: (f: string[]) => void }) {
  const t = useT()
  const app = useApp()
  const add = async () => {
    const folder = await app.platform.pc?.pickFolder()
    if (folder && !folders.includes(folder)) onChange([...folders, folder])
  }
  return (
    <div className="row-item row-item--stack">
      <span className="row-item__label">{t('settings.folders')}</span>
      <span className="row-item__hint">{t('settings.foldersHint')}</span>
      <span className="folder-list">
        {folders.map((f) => (
          <span key={f} className="folder">
            <span>{f}</span>
            <button className="link-btn" onClick={() => onChange(folders.filter((x) => x !== f))}>
              {t('common.remove')}
            </button>
          </span>
        ))}
        <button className="link-btn" onClick={() => void add()}>
          {t('settings.addFolder')}
        </button>
      </span>
    </div>
  )
}

function SyncRow() {
  const t = useT()
  const repo = useEnsemble((s) => s.repo)
  const status = useEnsemble((s) => s.syncStatus)
  return (
    <Section title={t('screen.sync')}>
      <Row label={repo?.name ?? t('settings.syncOff')} hint={repo ? t(`sync.${status}`) : t('settings.syncOffHint')} onClick={() => ui.set({ screen: 'sync' })} />
    </Section>
  )
}

function DataSection() {
  const t = useT()
  const app = useApp()
  const exportData = async () => {
    const path = await app.platform.saveFile(`ensemble-${new Date().toISOString().slice(0, 10)}.json`, app.exportData())
    if (path) ui.toast(t('settings.exported'))
  }
  const reset = async () => {
    if (!(await ui.confirm(t('settings.resetConfirm'), t('settings.reset')))) return
    await app.resetAll()
    location.reload()
  }
  return (
    <Section title={t('settings.data')} note={t('settings.about', { version: __APP_VERSION__ })}>
      <Row label={t('settings.export')} hint={t('settings.exportHint')} onClick={() => void exportData()} />
      <Row label={<span className="danger-text">{t('settings.reset')}</span>} hint={t('settings.resetHint')} onClick={() => void reset()} />
    </Section>
  )
}
