import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ScanLine } from 'lucide-react'
import { FeedError } from '../../core/school/problem'
import type { Access } from '../../core/school/feeds'
import { readSchoolCode, type School } from '../../core/school/untis'
import { useEnsemble } from '../../core/store'
import type { FeedId } from '../../core/types'
import { useT } from '../../i18n'
import { Field, Row, Segmented } from '../components/Form'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { useNow } from '../hooks'
import { SpinnerIcon } from '../icons'
import { ui } from '../state'
import { accessOf, connectProblem, feedFacts, feedHint, formOf, needsYou, problemText, type SchoolForm, type Way } from './feeds'

const PAUSE_MS = 450
const MOST = 8

export function SourceSetup({ id, onClose }: { id: FeedId; onClose: () => void }) {
  const t = useT()
  const app = useApp()
  const now = useNow()
  const lang = useEnsemble((s) => s.settings.language)
  const feed = useEnsemble((s) => s.feeds[id])
  const status = useEnsemble((s) => s.feedStatus[id])
  const known = useEnsemble((s) => !!s.secrets[id])
  const connected = !!feed && !feed.off
  const refused = status && status !== 'loading' && needsYou(status) ? status : null
  const [had] = useState(connected || known)
  const [editing, setEditing] = useState(!had || !!refused)
  const [old, setOld] = useState<Access | null | undefined>(known ? undefined : null)
  const school = id === 'untis'
  const name = connected ? feed.name : school ? 'WebUntis' : t('plan.calendar')

  useEffect(() => {
    if (known) void app.feeds.access(id).then(setOld, () => setOld(null))
  }, [app, id, known])

  const disconnect = async () => {
    await app.feeds.disconnect(id)
    ui.toast(t('feed.disconnected', { name }))
    onClose()
  }
  const off = (
    <button className="btn btn--ghost btn--danger item-sheet__remove" onClick={() => void disconnect().catch(ui.fail)}>
      {t('feed.disconnect')}
    </button>
  )

  if (!editing) {
    return (
      <Sheet
        title={name}
        onClose={onClose}
        footer={
          <>
            {off}
            {known && (
              <button className="btn btn--primary" disabled={status === 'loading'} onClick={() => void app.feeds.refresh(0)}>
                {t('feed.refresh')}
              </button>
            )}
          </>
        }
      >
        <div className="card">
          <Row label={connected ? feedFacts(feed, t) : name} hint={feedHint(id, feed, status, now, t, lang)} />
          <Row label={t('feed.change')} onClick={() => setEditing(true)} />
        </div>
      </Sheet>
    )
  }
  if (!(school ? app.platform.untis : app.platform.calendar)) {
    return (
      <Sheet title={t(school ? 'school.title' : 'calendar.title')} onClose={onClose}>
        <p className="sheet__intro">{t('feed.appOnly')}</p>
      </Sheet>
    )
  }
  if (old === undefined) return null
  const trouble = refused && problemText(refused, name, t, !!old && 'key' in old)
  return <Connect id={id} onClose={onClose} start={formOf(old, school ? 'password' : 'link')} trouble={trouble} off={had && off} />
}

function Connect({ id, onClose, start, trouble, off }: { id: FeedId; onClose: () => void; start: SchoolForm; trouble: string | null; off: ReactNode }) {
  const t = useT()
  const app = useApp()
  const [form, setForm] = useState(start)
  const [problem, setProblem] = useState(trouble)
  const [busy, setBusy] = useState(false)
  const access = accessOf(form)
  const school = id === 'untis'
  const edit = (patch: Partial<SchoolForm>) => {
    setForm((f) => ({ ...f, ...patch }))
    setProblem(null)
  }

  const connect = async (own: Access | null) => {
    if (!own || busy) return
    setBusy(true)
    setProblem(null)
    try {
      const feed = await app.feeds.connect(id, own)
      ui.toast(t('feed.done', { facts: feedFacts(feed, t) }))
      onClose()
    } catch (err) {
      setProblem(connectProblem(err, 'server' in own ? own.name : school ? 'WebUntis' : t('plan.calendar'), t, 'key' in own))
      if (err instanceof FeedError && err.reason === 'school') setForm((f) => ({ ...f, school: null }))
      setBusy(false)
    }
  }

  const scan = async () => {
    const text = await app.platform.scan?.(t('school.scanHint'))
    if (!text) return
    const code = readSchoolCode(text)
    if (code) await connect(code)
    else setProblem(t('school.notCode'))
  }

  return (
    <Sheet
      title={t(school ? 'school.title' : 'calendar.title')}
      onClose={onClose}
      footer={
        <>
          {off}
          <button className="btn btn--primary" disabled={!access || busy} onClick={() => void connect(access)}>
            {busy && <SpinnerIcon size={16} className="spin" />} {t(busy ? 'feed.connecting' : 'plan.connect')}
          </button>
        </>
      }
    >
      {school ? <SchoolFields form={form} edit={edit} onScan={app.platform.scan && (() => void scan().catch(ui.fail))} onEnter={() => void connect(access)} /> : <CalendarFields form={form} edit={edit} onEnter={() => void connect(access)} />}
      {problem && (
        <p className="form-problem" role="alert">
          {problem}
        </p>
      )}
      {form.way !== 'link' && <p className="form-note">{t('school.safe')}</p>}
    </Sheet>
  )
}

interface Fields {
  form: SchoolForm
  edit: (patch: Partial<SchoolForm>) => void
  onEnter: () => void
}

function SchoolFields({ form, edit, onEnter, onScan }: Fields & { onScan?: () => void }) {
  const t = useT()
  const enter = (e: KeyboardEvent) => e.key === 'Enter' && onEnter()
  return (
    <>
      {onScan && (
        <button className="btn btn--ghost btn--wide" onClick={onScan}>
          <ScanLine size={18} /> {t('school.scan')}
        </button>
      )}
      {form.way !== 'link' && (form.school ? <Picked school={form.school} onClear={() => edit({ school: null })} /> : <Search onPick={(school) => edit({ school })} />)}
      <Field label={t('school.way')}>
        <Segmented<Way>
          value={form.way}
          onChange={(way) => edit({ way })}
          options={[
            { value: 'password', label: t('school.password') },
            { value: 'key', label: t('school.key') },
            { value: 'link', label: t('school.link') },
          ]}
        />
      </Field>
      {form.way === 'link' ? (
        <Field label={t('school.link')} hint={t('school.linkHint')}>
          <input className="field field--mono" type="url" autoCapitalize="off" spellCheck={false} value={form.url} placeholder="https://" onChange={(e) => edit({ url: e.target.value })} onKeyDown={enter} />
        </Field>
      ) : (
        <>
          <Field label={t('school.user')}>
            <input className="field" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" value={form.user} onChange={(e) => edit({ user: e.target.value })} onKeyDown={enter} />
          </Field>
          {form.way === 'password' ? (
            <Field label={t('school.password')} hint={t('school.passwordHint')}>
              <input className="field" type="password" autoComplete="off" value={form.password} onChange={(e) => edit({ password: e.target.value })} onKeyDown={enter} />
            </Field>
          ) : (
            <Field label={t('school.key')} hint={t('school.keyHint')}>
              <input className="field field--mono" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" value={form.key} onChange={(e) => edit({ key: e.target.value })} onKeyDown={enter} />
            </Field>
          )}
        </>
      )}
    </>
  )
}

function CalendarFields({ form, edit, onEnter }: Fields) {
  const t = useT()
  return (
    <>
      <Field label={t('calendar.link')}>
        <input className="field field--mono" type="url" autoFocus autoCapitalize="off" spellCheck={false} value={form.url} placeholder="https://" onChange={(e) => edit({ url: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && onEnter()} />
      </Field>
      <Field label={t('calendar.where')}>
        <div className="card">
          <Row label="Google" hint={t('calendar.google')} />
          <Row label="Outlook" hint={t('calendar.outlook')} />
          <Row label="iCloud" hint={t('calendar.icloud')} />
        </div>
      </Field>
      <p className="form-note">{t('calendar.note')}</p>
    </>
  )
}

function Picked({ school, onClear }: { school: School; onClear: () => void }) {
  const t = useT()
  return (
    <div className="card">
      <Row label={school.name} hint={school.address}>
        <button className="btn btn--ghost btn--small" onClick={onClear}>
          {t('school.other')}
        </button>
      </Row>
    </div>
  )
}

function Search({ onPick }: { onPick: (school: School) => void }) {
  const t = useT()
  const app = useApp()
  const [text, setText] = useState('')
  const [found, setFound] = useState<School[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const latest = useRef('')

  useEffect(() => {
    const wanted = text.trim()
    latest.current = wanted
    setProblem(null)
    if (wanted.length < 3) return setFound(null)
    const timer = setTimeout(async () => {
      setBusy(true)
      try {
        const schools = await app.feeds.search(wanted)
        if (latest.current === wanted) setFound(schools)
      } catch (err) {
        if (latest.current !== wanted) return
        setFound(null)
        setProblem(connectProblem(err, 'WebUntis', t))
      } finally {
        if (latest.current === wanted) setBusy(false)
      }
    }, PAUSE_MS)
    return () => clearTimeout(timer)
  }, [app, text, t])

  return (
    <Field label={t('school.find')} hint={problem ?? (found && !found.length ? t('school.none') : t('school.findHint'))}>
      <span className="school-search">
        <input className="field" type="search" autoFocus={app.platform.kind === 'desktop'} autoCorrect="off" spellCheck={false} value={text} placeholder={t('school.findPlaceholder')} onChange={(e) => setText(e.target.value)} />
        {busy && <SpinnerIcon size={17} className="spin" />}
      </span>
      {!!found?.length && (
        <div className="card school-list">
          {found.slice(0, MOST).map((school) => (
            <Row key={`${school.server} ${school.school}`} label={school.name} hint={school.address} onClick={() => onPick(school)} />
          ))}
        </div>
      )}
    </Field>
  )
}
