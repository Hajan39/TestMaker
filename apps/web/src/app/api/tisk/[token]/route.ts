import { t } from '@testmaker/core/i18n'
import { renderTestPdf } from '@/lib/editions'
import { publicOrigin, resolveShareToken } from '@/lib/share'
import { takeFromSharedLimit } from '@/lib/sharedRateLimit'

export const runtime = 'nodejs'
export const maxDuration = 120

/**
 * Each download renders a PDF and reserves an edition number, and the address
 * needs no sign-in, so downloads are limited — per test, counted in the
 * database so that all server instances share one allowance. Deliberately not
 * per address: pupils open this link and nothing may tell them apart.
 *
 * Two classes of thirty taking both variants at once fit. The window is short
 * because the allowance is common: whoever hammers the link holds the others
 * up for minutes at most.
 */
const PRINT_LIMIT = { limit: 150, windowMs: 5 * 60_000 }

/**
 * PDF behind a print link — without sign-in, the token is the permission.
 * Always the blank pupil version: `withKey` and `filled` are fixed here, no
 * query parameter can ask for the solutions. `varianta=A|B` picks the variant.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const shared = await resolveShareToken(token)
  const expired = () => new Response(t('tests:share.page.expiredTitle'), { status: 404 })
  if (!shared) return expired()

  const quota = await takeFromSharedLimit(`tisk:${shared.scope.schoolId}:${shared.testId}`, PRINT_LIMIT)
  if (!quota.allowed) {
    return new Response(t('tests:share.page.tooMany'), {
      status: 429,
      headers: { 'retry-after': String(quota.retryAfterSeconds), 'content-type': 'text/plain; charset=utf-8' },
    })
  }

  const variant = new URL(request.url).searchParams.get('varianta') === 'B' ? 'B' : 'A'
  const pdf = await renderTestPdf(shared.scope, shared.testId, {
    variant,
    withKey: false,
    filled: false,
    origin: publicOrigin(request),
  })
  if (!pdf) return expired()

  const { buffer } = pdf
  const safeTitle = pdf.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'test'
  const fileName = `${safeTitle} ${variant}.pdf`
  return new Response(new Uint8Array(buffer), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'cache-control': 'no-store',
    },
  })
}
