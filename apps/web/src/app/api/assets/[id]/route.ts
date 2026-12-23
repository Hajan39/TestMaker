import { t } from '@testmaker/core/i18n'
import { loadAsset } from '@/lib/assets'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'

/** An image of the school. Its content never changes, so the browser may keep it. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withScope(async (account) => {
    const asset = await loadAsset(account, (await params).id)
    if (!asset) return Response.json({ error: t('api:notFound') }, { status: 404 })
    return new Response(new Uint8Array(asset.data), {
      headers: {
        'content-type': asset.mimeType,
        'cache-control': 'private, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'",
      },
    })
  })
}
