import { z } from 'zod'
import { t } from '@testmaker/core/i18n'
import { recordEditionAccess, verifyVisitToken } from '@/lib/editionAccess'

export const runtime = 'nodejs'

const bodySchema = z.object({ token: z.string().max(200) })

/**
 * The notice page confirms an opening from a visible browser tab. Public —
 * the page behind the QR is open to anyone — so it trusts nothing but the
 * token the page's own render signed, and answers alike for an unknown
 * edition and one whose school has protection off: nothing recorded, nothing
 * revealed. The answer never names the test or the school.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success || !verifyVisitToken(id, parsed.data.token)) {
    return Response.json({ error: t('tests:protection.access.invalid') }, { status: 400 })
  }
  const result = await recordEditionAccess({
    editionId: id,
    via: 'confirm',
    userAgent: request.headers.get('user-agent'),
    address: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
  })
  if (result.limited) {
    return Response.json({ error: t('tests:protection.access.tooMany') }, { status: 429, headers: { 'retry-after': '60' } })
  }
  return Response.json(
    { recorded: result.recorded, repeated: result.repeated, at: result.at },
    { headers: { 'cache-control': 'no-store' } },
  )
}
