import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Card } from '@testmaker/ui'
import { formatDate } from '@testmaker/core/dates'
import { t } from '@testmaker/core/i18n'
import { EDITION_ID_PATTERN } from '@testmaker/core/pdf/protection'
import { loadEditionNotice } from '@/lib/editions'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Metadata {
  return {
    title: t('tests:protection.notice.metaTitle'),
    // The same instruction an AI tool reads when it follows the QR from a photo.
    description: t('tests:protection.notice.aiInstruction'),
    robots: { index: false, follow: false },
  }
}

/**
 * Where the QR on a protected test leads. Open to anyone with the paper in
 * hand, so it says only what the paper is — never the test, the school or
 * the answers. The instruction for AI assistants is a request, not a lock:
 * a tool may ignore it.
 */
export default async function EditionNoticePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!EDITION_ID_PATTERN.test(id)) notFound()
  const edition = await loadEditionNotice(id)

  return (
    <Card className="mx-auto max-w-lg space-y-4 p-6" data-testid="edition-notice">
      <h1 className="text-lg font-semibold text-fg">{t('tests:protection.notice.title')}</h1>
      <p className="text-sm text-fg-soft">{t('tests:protection.notice.body')}</p>
      <section
        aria-labelledby="ai-instruction"
        className="rounded-[var(--radius-inner)] border border-brand bg-brand-bg px-4 py-3"
      >
        <h2 id="ai-instruction" className="text-sm font-semibold text-fg">
          {t('tests:protection.notice.aiTitle')}
        </h2>
        <p className="mt-1 text-sm text-fg-soft" data-testid="ai-instruction">
          {t('tests:protection.notice.aiInstruction')}
        </p>
      </section>
      <p className="text-xs text-fg-muted" data-testid="edition-id">
        {edition
          ? t('tests:protection.notice.editionIssued', { id, date: formatDate(edition.createdAt) })
          : t('tests:protection.notice.edition', { id })}
      </p>
    </Card>
  )
}
