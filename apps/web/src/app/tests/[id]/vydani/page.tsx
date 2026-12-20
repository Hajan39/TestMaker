import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, Bot, ShieldCheck } from 'lucide-react'
import { Card, EmptyState, PageShell, StatRow } from '@testmaker/ui'
import { formatDateTime } from '@testmaker/core/dates'
import { t } from '@testmaker/core/i18n'
import { schoolProtectsPdf } from '@/lib/editions'
import {
  ACCESS_SETTINGS,
  findEditionTest,
  loadTestEditions,
  parseEditionId,
  type AccessEvent,
  type EditionAccessSummary,
} from '@/lib/editionAccess'
import { pageAccount } from '@/lib/user'
import { testPath } from '../../paths'
import { EditionSearch } from './EditionSearch'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const data = await loadTestEditions(await pageAccount(), id)
  return { title: data ? t('tests:protection.access.metaTitle', { title: data.test.title }) : undefined }
}

/**
 * Editions of one test and who-knows-what opened their QR — for anyone who
 * may see the test (`loadTest`), a 404 for anyone else. Openings in a browser,
 * unrecognised sources and robots are kept apart; the page says plainly that
 * none of it proves cheating or points at a pupil. Serves worksheets too —
 * the back link goes to the right editor.
 */
export default async function TestEditionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ vydani?: string | string[] }>
}) {
  const { id } = await params
  const account = await pageAccount()
  const [data, protectionOn] = await Promise.all([loadTestEditions(account, id), schoolProtectsPdf(account)])
  if (!data) notFound()

  // A number read off a paper: it may belong to another test of the school —
  // then the search leads there. Unknown, foreign and hidden all read alike.
  const typed = (await searchParams).vydani
  const asked = typeof typed === 'string' && typed.trim() ? typed.trim() : null
  const wanted = parseEditionId(asked)
  const here = wanted !== null && data.editions.some((edition) => edition.id === wanted)
  if (wanted && !here) {
    const elsewhere = await findEditionTest(account, wanted)
    if (elsewhere && elsewhere !== id) redirect(`/tests/${elsewhere}/vydani?vydani=${encodeURIComponent(wanted)}`)
  }
  // The found edition comes first and open; the rest keep their order.
  const editions = here
    ? [...data.editions.filter((edition) => edition.id === wanted), ...data.editions.filter((edition) => edition.id !== wanted)]
    : data.editions

  return (
    <PageShell>
      <div className="mx-auto max-w-3xl space-y-5">
        <Link
          href={testPath(data.test.kind, data.test.id)}
          className="inline-flex items-center gap-1 text-sm text-fg-soft hover:text-fg"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('tests:protection.access.back')}
        </Link>
        <header className="space-y-2">
          <h1 className="flex items-center gap-2 text-xl font-semibold text-fg">
            <ShieldCheck aria-hidden="true" className="size-5 text-brand" />
            {t('tests:protection.access.title')}
          </h1>
          <p className="text-sm text-fg-soft">{data.test.title}</p>
          <p className="text-sm text-fg-soft">
            {t('tests:protection.access.intro', { days: ACCESS_SETTINGS.retentionDays })}
          </p>
          <div className="space-y-1 rounded-[var(--radius-inner)] bg-brand-bg px-3 py-2 text-sm text-fg">
            <p className="font-medium" data-testid="access-disclaimer">
              {t('tests:protection.access.disclaimer')}
            </p>
            <p data-testid="access-approximate">{t('tests:protection.access.approximate')}</p>
          </div>
          {protectionOn ? null : (
            <p className="rounded-[var(--radius-inner)] bg-draft-bg px-3 py-2 text-sm text-draft-fg" data-testid="access-protection-off">
              {t('tests:protection.access.protectionOff')}
            </p>
          )}
          <EditionSearch key={asked ?? ''} testId={data.test.id} initial={asked ?? ''} />
          {asked && !here ? (
            <p role="status" className="rounded-[var(--radius-inner)] bg-draft-bg px-3 py-2 text-sm text-draft-fg" data-testid="edition-not-found">
              {t('tests:protection.access.find.notFound', { id: wanted ?? asked })}
            </p>
          ) : null}
        </header>

        {editions.length === 0 ? (
          <EmptyState title={t('tests:protection.access.empty')} testId="editions-empty" />
        ) : (
          <ul className="space-y-4">
            {editions.map((edition, index) => (
              <li key={edition.id}>
                <EditionCard edition={edition} open={index === 0} found={here && edition.id === wanted} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  )
}

function EditionCard({ edition, open, found }: { edition: EditionAccessSummary; open: boolean; found: boolean }) {
  const openings = edition.events.filter((event) => event.type !== 'automated_request')
  const robots = edition.events.filter((event) => event.type === 'automated_request')
  const truncated = edition.visits + edition.unknown + edition.automated > edition.events.length
  return (
    <Card
      className={`space-y-3 p-4 ${found ? 'border-brand' : ''}`}
      data-testid="edition-card"
      data-edition={edition.id}
      data-found={found || undefined}
    >
      {found ? (
        <p className="text-xs font-semibold text-brand" data-testid="edition-found">
          {t('tests:protection.access.find.found')}
        </p>
      ) : null}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-mono text-base font-semibold text-fg">
          {t('tests:protection.access.editionHeading', { id: edition.id })}
        </h2>
        <p className="text-sm text-fg-soft">
          {t('tests:protection.access.issued', { date: formatDateTime(edition.createdAt) })}
          {' · '}
          {t('tests:protection.access.variant', { variant: edition.variant })}
          {' · '}
          <span data-testid="edition-protection" data-protected={edition.protected}>
            {edition.protected ? t('tests:protection.access.protected') : t('tests:protection.access.unprotected')}
          </span>
          {edition.copyNumber && edition.copyTotal ? (
            <>
              {' · '}
              <span data-testid="edition-copy">
                {t('tests:protection.access.copy', { number: edition.copyNumber, total: edition.copyTotal })}
              </span>
            </>
          ) : null}
        </p>
      </div>
      <StatRow
        items={[
          { id: 'visits', label: t('tests:protection.access.visits'), value: edition.visits },
          { id: 'unknown', label: t('tests:protection.access.unknown'), value: edition.unknown },
          { id: 'automated', label: t('tests:protection.access.automated'), value: edition.automated },
        ]}
      />
      <p className="text-sm text-fg-soft" data-testid="last-visit">
        {t('tests:protection.access.lastVisit')}:{' '}
        <span className="text-fg">
          {edition.lastVisitAt ? formatDateTime(edition.lastVisitAt) : t('tests:protection.access.never')}
        </span>
      </p>
      <details open={open} className="group">
        <summary className="cursor-pointer text-sm font-medium text-fg">{t('tests:protection.access.timeline')}</summary>
        <div className="mt-2 space-y-3">
          {openings.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('tests:protection.access.noEvents')}</p>
          ) : (
            <EventList events={openings} testId="timeline-openings" />
          )}
          {robots.length > 0 ? (
            <section aria-label={t('tests:protection.access.automatedHeading')} className="space-y-1.5 border-t border-line-soft pt-3">
              <h3 className="flex items-center gap-1.5 text-sm font-medium text-fg-soft">
                <Bot aria-hidden="true" className="size-4" />
                {t('tests:protection.access.automatedHeading')}
              </h3>
              <p className="text-xs text-fg-muted">{t('tests:protection.access.automatedNote')}</p>
              <EventList events={robots} testId="timeline-automated" />
            </section>
          ) : null}
          {truncated ? (
            <p className="text-xs text-fg-muted">{t('tests:protection.access.more', { count: edition.events.length })}</p>
          ) : null}
        </div>
      </details>
    </Card>
  )
}

function EventList({ events, testId }: { events: AccessEvent[]; testId: string }) {
  return (
    <ol className="space-y-1 border-l-2 border-line pl-3" data-testid={testId}>
      {events.map((event, index) => (
        <li key={`${event.at}-${index}`} className="text-sm" data-testid="access-event" data-type={event.type} data-source={event.source}>
          <time dateTime={event.at} className="ui-numeric text-fg">
            {formatDateTime(event.at)}
          </time>
          <span className="text-fg-soft">
            {' — '}
            {t(`tests:protection.access.type.${event.type}`)}
            {' · '}
            {event.type === 'automated_request'
              ? t(`tests:protection.access.agent.${event.agent}`)
              : `${t(`tests:protection.access.source.${event.source}`)}, ${t(`tests:protection.access.agent.${event.agent}`)}`}
          </span>
        </li>
      ))}
    </ol>
  )
}
