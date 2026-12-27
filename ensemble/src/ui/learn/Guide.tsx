import guide from '../../core/learn/assets/LERNEN.md?raw'
import { useT } from '../../i18n'
import { Markdown } from '../chat/Markdown'
import { Page } from '../components/Page'
import { TopicEditor } from '../components/TopicEditor'
import { ui } from '../state'

export function Guide() {
  const t = useT()
  return (
    <Page title={t('learn.guide')} onBack={() => ui.set({ learn: null })}>
      <p className="page__intro">{t('learn.guideText')}</p>
      <TopicEditor topic="lernen" title={t('learn.wishes')} note={t('learn.wishesNote')} example={t('learn.wishesExample')} />
      <div className="card guide">
        <Markdown text={guide} />
      </div>
    </Page>
  )
}
