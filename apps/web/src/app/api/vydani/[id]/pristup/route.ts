import { z } from 'zod'
import { t } from '@testmaker/core/i18n'
import { recordEditionAccess, readVisitToken } from '@/lib/editionAccess'

export const runtime = 'nodejs'

const bodySchema = z.object({ token: z.string().max(200) })

/**
 * The notice page confirms an opening from a visible browser tab. Public —
 * the page behind the QR is open to anyone — so it trusts nothing but the
 * token the page's own render signed, and answers alike for an unknown
 * edition and one that does not record: nothing recorded, nothing revealed.
 * The answer never names the test or the school, and the client's address is
 * never read.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  const visitId = parsed.success ? readVisitToken(id, parsed.data.token) : null
  if (!visitId) {
    return Response.json({ error: t('tests:protection.access.invalid') }, { status: 400 })
  }
  const result = await recordEditionAccess({
    editionId: id,
    via: 'confirm',
    visitId,
    userAgent: request.headers.get('user-agent'),
  })
  if (result.limited) {
    return Response.json({ error: t('tests:protection.access.tooMany') }, { status: 429, headers: { 'retry-after': '60' } })
  }
  return Response.json(
    { recorded: result.recorded, repeated: result.repeated, at: result.at },
    { headers: { 'cache-control': 'no-store' } },
  )
}

/** A transparent 1×1 GIF. */
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

/**
 * The same confirmation for a browser with scripts off: the page carries
 * this address as an image inside `<noscript>`, so the opening is recorded
 * without a script — what the page says about recording holds there too.
 * Always the same image, whatever happened: the answer tells nothing about
 * the edition, the token or the limits.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const visitId = readVisitToken(id, new URL(request.url).searchParams.get('token'))
  if (visitId) {
    await recordEditionAccess({
      editionId: id,
      via: 'confirm',
      visitId,
      userAgent: request.headers.get('user-agent'),
    }).catch((error) => console.error('Failed to record edition access:', error))
  }
  return new Response(new Uint8Array(PIXEL), {
    headers: { 'content-type': 'image/gif', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  })
}
