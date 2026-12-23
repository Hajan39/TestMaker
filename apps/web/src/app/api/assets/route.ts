import { t } from '@testmaker/core/i18n'
import { ASSET_MAX_BYTES } from '@/lib/assetRules'
import { saveAsset, sniffImage } from '@/lib/assets'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'

/** Stores one question image. The body is the image itself, already shrunk in the browser. */
export async function POST(request: Request) {
  return withScope(
    async (account) => {
      if (Number(request.headers.get('content-length') ?? 0) > ASSET_MAX_BYTES) {
        return Response.json({ error: t('library:image.tooLarge') }, { status: 413 })
      }
      const bytes = new Uint8Array(await request.arrayBuffer())
      if (bytes.byteLength > ASSET_MAX_BYTES) return Response.json({ error: t('library:image.tooLarge') }, { status: 413 })
      const mimeType = sniffImage(bytes)
      if (!mimeType) return Response.json({ error: t('library:image.unreadable') }, { status: 400 })
      return Response.json({ id: await saveAsset(account, { mimeType, bytes }) })
    },
    { write: true },
  )
}
