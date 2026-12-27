import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AI_SETTINGS } from '@testmaker/core/ai/settings'
import { formatDate } from '@testmaker/core/dates'
import { t } from '@testmaker/core/i18n'
import { Button, Card, PageShell, StatRow } from '@testmaker/ui'
import { Assistant } from '@/components/Assistant'
import { aiStatus } from '@/lib/ai'
import { loadLibraryTree, type SubjectNode } from '@/lib/library'
import { loadOwnTestTitle, loadOverview, RECENT_DAYS } from '@/lib/overview'
import { roleCanEdit } from '@/lib/role'
import { pageAccount } from '@/lib/user'

export const dynamic = 'force-dynamic'
export function generateMetadata(): Metadata {
  return { title: t('tests:home.metaTitle') }
}

/** Requests the teacher can start from, about topics her library can really serve. */
function examples(tree: SubjectNode[]): string[] {
  const usable = tree.flatMap((subject) =>
    subject.grades.flatMap((grade) =>
      grade.topics
        .filter((topic) => topic.questionCount > 0 || !topic.lowContent)
        .map((topic) => ({ topic: topic.name, grade: [subject.name, grade.name].filter(Boolean).join(', '), ready: topic.questionCount })),
    ),
  )
  const [first, second, third] = usable.sort((a, b) => b.ready - a.ready)
  return [
    ...(first ? [t('tests:assistant.example.plain', first)] : []),
    ...(second ? [t('tests:assistant.example.short', second)] : []),
    ...(third ? [t('tests:assistant.example.hard', third)] : []),
  ]
}

/** Home: write what you need, below it what you have been working on. */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ grade?: string; vse?: string; vzor?: string }> }) {
  // The library used to live here; its old links and bookmarks still work.
  const { grade, vse, vzor } = await searchParams
  if (grade) redirect(`/tridy/${encodeURIComponent(grade)}`)
  if (vse) redirect('/rocniky')

  const account = await pageAccount()
  const canEdit = roleCanEdit(account.role)
  const [overview, tree, likeTitle] = await Promise.all([
    loadOverview(account),
    canEdit ? loadLibraryTree(account) : [],
    vzor ? loadOwnTestTitle(account, vzor) : null,
  ])
  const like = vzor && likeTitle ? { id: vzor, title: likeTitle } : null
  const { configured, problems } = aiStatus()

  return (
    <PageShell>
      <div className="mx-auto max-w-4xl space-y-8">
        <h1 className={canEdit ? 'sr-only' : 'ui-page-title'}>{t('tests:home.title')}</h1>

        {canEdit ? (
          <Assistant
            ai={{ configured, problems }} examples={like ? [t('tests:assistant.like.example')] : examples(tree)}
            briefMax={AI_SETTINGS.assistant.briefMax}
            like={like}
            // Another test chosen starts with an empty panel.
            key={like?.id}
          />
        ) : null}

        {canEdit ? (
          <section aria-labelledby="overview-stats" className="space-y-3">
            <h2 id="overview-stats" className="ui-section-title">
              {t('tests:home.stats')}
            </h2>
            <StatRow
              items={[
                { id: 'tests', value: overview.tests, label: t('tests:home.tests') },
                { id: 'tests-recent', value: overview.testsRecent, label: t('tests:home.testsRecent', { days: RECENT_DAYS }) },
                { id: 'edited-recent', value: overview.editedRecent, label: t('tests:home.editedRecent', { days: RECENT_DAYS }) },
                { id: 'questions', value: overview.questions, label: t('tests:home.questions') },
              ]}
            />
          </section>
        ) : null}

        <section aria-labelledby="overview-recent" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="overview-recent" className="ui-section-title">
              {t('tests:home.recent')}
            </h2>
            <Button asChild size="sm" variant="outline">
              <Link href="/tests">{t('tests:home.all')}</Link>
            </Button>
          </div>
          {overview.recent.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('tests:home.none')}</p>
          ) : (
            <Card className="overflow-hidden p-0">
              <ul className="divide-y divide-line-soft" data-testid="recent-tests">
                {overview.recent.map((test) => (
                  <li key={test.id} className="flex items-center gap-1 pr-2">
                    <Link
                      href={`/tests/${test.id}`}
                      className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-3 hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="min-w-0 break-words font-medium text-fg">{test.title}</span>
                      <span className="text-xs text-fg-muted">
                        {[
                          t('tests:home.questionCount', { count: test.questionCount }),
                          test.updatedAt > test.createdAt
                            ? t('tests:home.edited', { date: formatDate(test.updatedAt) })
                            : null,
                          t('tests:home.created', { date: formatDate(test.createdAt) }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </Link>
                    {canEdit && configured && test.questionCount > 0 ? (
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/?vzor=${test.id}`} aria-label={t('tests:home.similarTo', { title: test.title })}>
                          {t('tests:home.similar')}
                        </Link>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>
    </PageShell>
  )
}
