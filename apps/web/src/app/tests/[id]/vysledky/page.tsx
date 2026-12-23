import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { EmptyState, PageShell } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { pageAccount } from '@/lib/user'
import { loadTestResults } from '@/lib/results'
import { loadTest, loadTestItems, numberedQuestions } from '@/lib/tests'
import { testPath } from '../../paths'
import { TestResults } from './TestResults'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Metadata {
  return { title: t('tests:results.title') }
}

/** How the caller's classes did on the test: counts per question, no pupils. */
export default async function TestResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const account = await pageAccount()
  const test = await loadTest(account, id)
  // A worksheet is not marked, so there is nothing to count.
  if (!test || test.kind !== 'pisemka') notFound()
  const [items, results] = await Promise.all([
    loadTestItems(account, id, { ownerId: test.ownerId }),
    loadTestResults(account, id),
  ])
  const questions = numberedQuestions(test, items)

  return (
    <PageShell>
      <div className="mx-auto max-w-3xl space-y-5">
        <Link href={testPath(test.kind, id)} className="inline-flex items-center gap-1 text-sm text-fg-soft hover:text-fg">
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('tests:protection.access.back')}
        </Link>
        <header className="space-y-1">
          <h1 className="ui-page-title">{t('tests:results.title')}</h1>
          <p className="text-sm text-fg-soft">{test.title}</p>
        </header>
        {questions.length === 0 ? (
          <EmptyState title={t('tests:results.noQuestions')} />
        ) : (
          <TestResults testId={id} questions={questions} results={results} />
        )}
      </div>
    </PageShell>
  )
}
