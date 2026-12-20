import { Circle, CircleCheck } from 'lucide-react'
import guide from '../../../EINRICHTUNG.md?raw'
import { usableHere } from '../../core/accounts'
import { useEnsemble } from '../../core/store'
import { useT } from '../../i18n'
import { Row, Section } from '../components/Form'
import { useCloudCount } from '../hooks'
import { ui, type Screen } from '../state'

interface Item {
  done: boolean
  label: string
  hint: string
  screen: Screen
}

export function SetupChecklist() {
  const t = useT()
  const accounts = useEnsemble((s) => s.accounts)
  const secrets = useEnsemble((s) => s.secrets)
  const device = useEnsemble((s) => s.deviceId)
  const repo = useEnsemble((s) => s.repo)
  const devices = useEnsemble((s) => s.devices)
  const loggedIn = useEnsemble((s) => s.localStatus?.loggedIn ?? false)
  const { ready, total } = useCloudCount()
  const here = accounts.filter((a) => a.kind === 'subscription' && !a.deletedAt && usableHere(a, secrets, device) && (!a.existingLogin || loggedIn))
  const phone = Object.values(devices).some((d) => d.kind === 'android')
  const items: Item[] = [
    { done: here.length > 0, label: t('setup.claude'), hint: here.length ? here.map((a) => a.name).join(', ') : t('setup.claudeMissing'), screen: 'accounts' },
    { done: !!repo, label: t('setup.repo'), hint: repo?.name ?? t('setup.repoMissing'), screen: 'sync' },
    { done: total > 0 && ready === total, label: t('setup.cloud'), hint: total ? t('setup.cloudCount', { n: ready, m: total }) : t('setup.cloudMissing'), screen: 'accounts' },
    { done: phone, label: t('setup.phone'), hint: phone ? t('setup.phoneDone') : t('setup.phoneMissing'), screen: 'sync' },
  ]

  const copy = async () => {
    const status = items.map((i) => `- [${i.done ? 'x' : ' '}] ${i.label}: ${i.hint}`).join('\n')
    await navigator.clipboard.writeText(`${guide.trim()}\n\n## ${t('setup.statusTitle')}\n\n${status}\n`)
    ui.toast(t('setup.copied'))
  }

  return (
    <Section title={t('setup.title')} note={t('setup.note')}>
      {items.map((i) => (
        <Row
          key={i.label}
          label={
            <span className={`setup-item${i.done ? ' is-done' : ''}`}>
              {i.done ? <CircleCheck size={17} /> : <Circle size={17} />} {i.label}
            </span>
          }
          hint={i.hint}
          onClick={() => ui.set({ screen: i.screen })}
        />
      ))}
      <Row label={t('setup.copyGuide')} hint={t('setup.copyGuideHint')} onClick={() => void copy().catch(ui.fail)} />
    </Section>
  )
}
