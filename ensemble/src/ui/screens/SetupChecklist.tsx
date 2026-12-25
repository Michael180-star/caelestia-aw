import { Circle, CircleCheck } from 'lucide-react'
import guide from '../../../EINRICHTUNG.md?raw'
import { usableHere } from '../../core/accounts'
import { older, phoneVersion } from '../../core/pairing'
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
  const names = useEnsemble((s) =>
    s.accounts
      .filter((a) => a.kind === 'subscription' && !a.deletedAt && usableHere(a, s))
      .map((a) => a.email ?? a.name)
      .join(', '),
  )
  const repo = useEnsemble((s) => s.repo)
  const has = useEnsemble((s) => phoneVersion(s.devices))
  const here = useEnsemble((s) => s.devices[s.deviceId]?.version)
  const { ready, total } = useCloudCount()
  const phone = has === null ? 'setup.phoneMissing' : here && older(has, here) ? 'setup.phoneOld' : 'setup.phoneDone'
  const items: Item[] = [
    { done: !!names, label: t('setup.claude'), hint: names || t('setup.claudeMissing'), screen: 'accounts' },
    { done: !!repo, label: t('setup.repo'), hint: repo?.name ?? t('setup.repoMissing'), screen: 'sync' },
    { done: total > 0 && ready === total, label: t('setup.cloud'), hint: total ? t('setup.cloudCount', { n: ready, m: total }) : t('setup.cloudMissing'), screen: 'accounts' },
    { done: phone === 'setup.phoneDone', label: t('setup.phone'), hint: t(phone), screen: 'phone' },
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
          onClick={() => ui.set({ screen: i.screen, back: 'settings' })}
        />
      ))}
      <Row label={t('setup.copyGuide')} hint={t('setup.copyGuideHint')} onClick={() => void copy().catch(ui.fail)} />
    </Section>
  )
}
