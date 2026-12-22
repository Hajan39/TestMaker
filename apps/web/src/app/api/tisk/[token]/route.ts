import { t } from '@testmaker/core/i18n'
import { clientAddress } from '@/lib/clientAddress'
import { renderTestPdf } from '@/lib/editions'
import { createRateLimiter } from '@/lib/rateLimit'
import { publicOrigin, resolveShareToken } from '@/lib/share'

export const runtime = 'nodejs'
export const maxDuration = 120

/**
 * Each download renders a PDF and reserves an edition number, and the address
 * needs no sign-in. A class of thirty behind one school address opening both
 * variants fits with room to spare; a loop hammering the link does not. The
 * address is asked first, so requests it refuses do not use up the test's own
 * allowance for everyone else. Per server instance, like every
 * in-memory limiter here.
 */
const addressLimiter = createRateLimiter({ limit: 90, windowMs: 60_000 })
const tokenLimiter = createRateLimiter({ limit: 200, windowMs: 10 * 60_000 })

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

  const address = clientAddress(request.headers)
  const allowed = (!address || addressLimiter.hit(address)) && tokenLimiter.hit(`${shared.scope.schoolId}:${shared.testId}`)
  if (!allowed) {
    return new Response(t('tests:share.page.tooMany'), {
      status: 429,
      headers: { 'retry-after': '60', 'content-type': 'text/plain; charset=utf-8' },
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
