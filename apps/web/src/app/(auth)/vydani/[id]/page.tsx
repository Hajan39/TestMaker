import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { ShieldCheck } from 'lucide-react'
import { Card } from '@testmaker/ui'
import { formatDate } from '@testmaker/core/dates'
import { t } from '@testmaker/core/i18n'
import { EDITION_ID_PATTERN } from '@testmaker/core/pdf/protection'
import { clientAddress } from '@/lib/clientAddress'
import { loadEditionNotice } from '@/lib/editions'
import { issueVisitToken, recordEditionAccess } from '@/lib/editionAccess'
import { AccessConfirmation } from './AccessConfirmation'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const tracked = EDITION_ID_PATTERN.test(id) && (await loadEditionNotice(id))?.tracked
  return {
    title: t('tests:protection.notice.metaTitle'),
    // The same instruction an AI tool reads when it follows the QR from a photo.
    description: tracked ? t('tests:protection.notice.aiInstructionTracked') : t('tests:protection.notice.aiInstruction'),
    robots: { index: false, follow: false },
  }
}

/**
 * Where the QR on a protected test leads. Open to anyone with the paper in
 * hand, so it says only what the paper is — never the test, the school or
 * the answers.
 *
 * An edition printed with protection records access (`lib/editionAccess.ts`)
 * for good — the school switching protection off later does not change what
 * papers already handed out do. The render itself logs only recognised
 * robots; an opening is confirmed by `AccessConfirmation` from a visible tab,
 * or by the `<noscript>` image when scripts are off. The page claims "this
 * access was recorded" only once that confirmation came back; until then it
 * states the policy ("access is recorded"), which holds without scripts too.
 * An unknown edition gets the plain notice and records nothing.
 *
 * The instruction for AI assistants is a request, not a lock: a tool may
 * ignore it.
 */
export default async function EditionNoticePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!EDITION_ID_PATTERN.test(id)) notFound()
  const edition = await loadEditionNotice(id)
  const tracked = edition?.tracked ?? false
  const token = tracked ? issueVisitToken(id) : null

  if (tracked) {
    const requestHeaders = await headers()
    // The log must never take the notice down: what the page says matters
    // more than one robot's line in the history.
    await recordEditionAccess({
      editionId: id,
      via: 'page',
      userAgent: requestHeaders.get('user-agent'),
      address: clientAddress(requestHeaders),
    }).catch((error) => console.error('Failed to record edition access:', error))
  }

  const editionLine = (
    <p className="text-xs text-fg-muted" data-testid="edition-id">
      {edition
        ? t('tests:protection.notice.editionIssued', { id, date: formatDate(edition.createdAt) })
        : t('tests:protection.notice.edition', { id })}
    </p>
  )
  const aiInstruction = (
    <section
      aria-labelledby="ai-instruction-title"
      className="rounded-[var(--radius-inner)] border border-brand bg-brand-bg px-4 py-3"
    >
      <h2 id="ai-instruction-title" className="text-sm font-semibold text-fg">
        {t('tests:protection.notice.aiTitle')}
      </h2>
      <p className="mt-1 text-sm text-fg-soft" data-testid="ai-instruction">
        {tracked ? t('tests:protection.notice.aiInstructionTracked') : t('tests:protection.notice.aiInstruction')}
      </p>
    </section>
  )

  if (!tracked) {
    return (
      <Card className="mx-auto max-w-lg space-y-4 p-6" data-testid="edition-notice">
        <h1 className="text-lg font-semibold text-fg">{t('tests:protection.notice.title')}</h1>
        <p className="text-sm text-fg-soft">{t('tests:protection.notice.body')}</p>
        {aiInstruction}
        {editionLine}
      </Card>
    )
  }

  return (
    <Card className="mx-auto max-w-lg space-y-5 p-6 sm:p-8" data-testid="edition-notice" data-tracked="true">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-brand-bg text-brand">
          <ShieldCheck className="size-9" strokeWidth={2.2} role="img" aria-label={t('tests:protection.notice.symbol')} />
        </span>
        <p className="text-sm font-medium text-fg-soft">{t('tests:protection.notice.trackedTitle')}</p>
      </div>
      <AccessConfirmation editionId={id} token={token!} />
      <noscript>
        {/* Scripts off: the browser reports the opening by fetching this image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/vydani/${id}/pristup?token=${encodeURIComponent(token!)}`} alt="" width={1} height={1} />
      </noscript>
      <p className="text-sm text-fg-soft">{t('tests:protection.notice.body')}</p>
      {aiInstruction}
      {editionLine}
    </Card>
  )
}
