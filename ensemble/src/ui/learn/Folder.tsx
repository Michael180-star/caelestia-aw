import { useEffect, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { addSubject } from '../../core/learn/actions'
import { subjectsOf } from '../../core/learn/progress'
import type { TeamsFile } from '../../core/learn/teams'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import type { TeamsPick } from '../../platform/types'
import { Row } from '../components/Form'
import { Sheet } from '../components/Sheet'
import { useApp } from '../context'
import { MAX_FILES } from '../files/attach'
import { dayMonth, fileSize } from '../format'
import { useLearn, useNow } from '../hooks'
import { LEARN, ui, useDraft } from '../state'
import { countFiles, groupsOf, grow, guessSubject, pickable, type Group } from './folder'
import { Trouble } from './Material'
import { timetable } from './overview'
import { SubjectField } from './SubjectField'
import { useFolder } from './useFolder'

const LOOK_AGAIN_MS = 5 * 60_000
const LONG = 30

export function FolderSheet({ id, add }: { id: string; add?: boolean }) {
  const t = useT()
  const app = useApp()
  const { subject, shelf, problem, fresh, connect } = useFolder(id)
  const draft = useDraft(LEARN)
  const most = add ? MAX_FILES - draft.files.length : MAX_FILES
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(fresh.filter(pickable).slice(0, most).map((f) => f.path)))
  const [filter, setFilter] = useState('')
  const [done, setDone] = useState<number | null>(null)
  const files = shelf?.files ?? []
  const picked = files.filter((f) => chosen.has(f.path))
  const isNew = useMemo(() => new Set(fresh.map((f) => f.path)), [fresh])
  const found = filter.trim() ? files.filter((f) => `${f.folder} ${f.name}`.toLowerCase().includes(filter.trim().toLowerCase())) : files
  const groups = groupsOf(found)
  const close = () => ui.set({ folder: null })

  useEffect(() => void app.material.refresh(LOOK_AGAIN_MS, id), [app, id])
  useEffect(() => {
    if (!subject?.folder) close()
  }, [subject?.folder])
  if (!subject?.folder) return null

  const choose = (list: TeamsFile[], on: boolean) => {
    const next = new Set(chosen)
    let full = false
    for (const { path } of list.filter(pickable)) {
      if (!on) next.delete(path)
      else if (next.size < most) next.add(path)
      else full ||= !next.has(path)
    }
    if (full) ui.toast(t('files.tooMany', { n: MAX_FILES }))
    setChosen(next)
  }
  const bring = async () => {
    const { files: got, missed } = await app.material.take(id, picked, setDone)
    ui.edit(LEARN, { files: [...ui.draft(LEARN).files, ...got] })
    app.material.seen(id, picked.filter((f) => !missed.includes(f.name)))
    return missed
  }
  const run = async () => {
    setDone(0)
    try {
      const missed = await (add ? bring() : grow(app, id, picked, t('teams.taskTitle', { subject: subject.name }), setDone))
      if (missed.length) ui.toast(t('teams.missed', { names: missed.join(', ') }))
      if (missed.length < picked.length && ui.get().folder?.id === id) close()
    } catch (e) {
      ui.fail(e)
    } finally {
      setDone(null)
    }
  }
  const signOut = async () => {
    if (await ui.confirm(t('teams.signOutAsk'), t('teams.signOutDo'))) await app.material.signOut().catch(ui.fail)
  }
  const disconnect = () => {
    app.material.disconnect(id)
    ui.toast(t('teams.disconnected'))
  }
  const label = picked.length ? t(add ? 'teams.addSome' : 'teams.buildSome', { files: countFiles(picked.length, t) }) : t(add ? 'common.add' : 'teams.build')
  return (
    <Sheet
      title={subject.folder.name}
      onClose={close}
      footer={
        files.length > 0 && (
          <button className="btn btn--primary" disabled={!picked.length || done !== null} onClick={() => void run()}>
            {done === null ? label : t('teams.loading', { n: Math.min(done + 1, picked.length), total: picked.length })}
          </button>
        )
      }
    >
      {problem && <Trouble id={id} problem={problem} />}
      {!shelf && !problem && <p className="sheet__intro">{t('teams.looking')}</p>}
      {files.length > LONG && <input className="field" type="search" value={filter} placeholder={t('teams.filter')} aria-label={t('teams.filter')} onChange={(e) => setFilter(e.target.value)} />}
      {shelf && !files.length && <p className="sheet__intro">{t('teams.empty')}</p>}
      {files.length > 0 && !found.length && <p className="sheet__intro">{t('teams.nothing')}</p>}
      {found.length > 0 && (
        <div className="card picks">
          {groups.map((group) => (
            <GroupFold key={group.folder} group={group} open={groups.length === 1 || !!filter.trim() || group.files.some((f) => isNew.has(f.path))} chosen={chosen} isNew={isNew} onChoose={choose} />
          ))}
        </div>
      )}
      {shelf && (shelf.skipped > 0 || shelf.cut) && (
        <p className="form-note">{[shelf.skipped > 0 && t(shelf.skipped === 1 ? 'teams.skippedOne' : 'teams.skipped', { n: shelf.skipped }), shelf.cut && t('teams.cut')].filter(Boolean).join(' ')}</p>
      )}
      {!add && (
        <div className="card">
          <Row label={t('teams.other')} onClick={() => connect(null)} />
          <Row label={t('teams.disconnect')} onClick={disconnect} />
          <Row label={t('teams.signOut')} onClick={() => void signOut()} />
        </div>
      )}
    </Sheet>
  )
}

interface Picks {
  chosen: ReadonlySet<string>
  isNew: ReadonlySet<string>
  onChoose: (files: TeamsFile[], on: boolean) => void
}

function GroupFold({ group, open, chosen, isNew, onChoose }: Picks & { group: Group; open: boolean }) {
  const t = useT()
  const able = group.files.filter(pickable)
  const on = able.filter((f) => chosen.has(f.path)).length
  const news = group.files.filter((f) => isNew.has(f.path)).length
  const list = (
    <ul>
      {group.files.map((f) => (
        <FilePick key={f.path} file={f} on={chosen.has(f.path)} fresh={isNew.has(f.path)} onChoose={onChoose} />
      ))}
    </ul>
  )
  if (!group.folder) return list
  return (
    <details className="fold" open={open}>
      <summary className="row-item">
        <input
          type="checkbox"
          checked={!!on && on === able.length}
          disabled={!able.length}
          ref={(el) => {
            if (el) el.indeterminate = on > 0 && on < able.length
          }}
          onChange={() => onChoose(able, on < able.length)}
          aria-label={group.folder}
        />
        <span className="row-item__text">
          <span className="row-item__label">{group.folder}</span>
          <span className="row-item__hint">{[countFiles(group.files.length, t), news > 0 && t('learn.fresh', { n: news })].filter(Boolean).join(', ')}</span>
        </span>
        <ChevronDown size={18} className="row-item__icon" />
      </summary>
      {list}
    </details>
  )
}

function FilePick({ file, on, fresh, onChoose }: { file: TeamsFile; on: boolean; fresh: boolean; onChoose: Picks['onChoose'] }) {
  const t = useT()
  const lang = useEnsemble((s) => s.settings.language)
  const able = pickable(file)
  return (
    <li>
      <label className={`pick${able ? '' : ' is-off'}`}>
        <input type="checkbox" checked={on} disabled={!able} onChange={() => onChoose([file], !on)} />
        <span className="row-item__text">
          <span className="row-item__label">{file.name}</span>
          <span className="row-item__hint">{[file.at && dayMonth(Date.parse(file.at), lang), able ? fileSize(file.size, lang) : t('teams.tooLarge')].filter(Boolean).join(', ')}</span>
        </span>
        {fresh && <span className="badge">{t('learn.state.new')}</span>}
      </label>
    </li>
  )
}

export function LinkSheet({ pick }: { pick: TeamsPick }) {
  const t = useT()
  const app = useApp()
  const s = useLearn()
  const now = useNow()
  const names = [...new Set([...subjectsOf(s).map((x) => x.name), ...timetable(s, now)])]
  const [name, setName] = useState(() => guessSubject(names, pick.place))
  const close = () => ui.set({ linking: null })
  const link = () => {
    const { id } = addSubject(name)
    app.material.link(id, pick)
    ui.set((st) => ({ linking: null, folder: { id }, screen: 'learn', back: st.screen === 'learn' ? st.back : st.screen, learn: { type: 'subject', id } }))
  }
  return (
    <Sheet
      title={t('teams.which')}
      onClose={close}
      footer={
        <button className="btn btn--primary" disabled={!name.trim()} onClick={link}>
          {t('common.next')}
        </button>
      }
    >
      <SubjectField value={name} names={names.slice(0, 10)} hint={t('teams.whichHint', { name: pick.place.name })} onChange={setName} />
    </Sheet>
  )
}
