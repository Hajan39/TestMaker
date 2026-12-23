import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { t } from '@testmaker/core/i18n'
import { loadGradeOutcomes } from '@/lib/outcomes'
import { pageAccount } from '@/lib/user'
import { OutcomeList } from './OutcomeList'

export const dynamic = 'force-dynamic'
export function generateMetadata(): Metadata {
  return { title: t('library:outcomes.title') }
}

/** Expected outcomes of a class and which of them no question covers yet. */
export default async function OutcomesPage({ params }: { params: Promise<{ gradeId: string }> }) {
  const { gradeId } = await params
  const data = await loadGradeOutcomes(await pageAccount(), gradeId)
  if (!data) notFound()
  return (
    <div className="space-y-5">
      <Link href={`/tridy/${gradeId}`} className="text-sm text-fg-muted hover:text-brand">
        ← {data.subjectName} · {data.gradeName || t('library:labels.noGrade')}
      </Link>
      <h1 className="ui-page-title">{t('library:outcomes.title')}</h1>
      <OutcomeList data={data} />
    </div>
  )
}
