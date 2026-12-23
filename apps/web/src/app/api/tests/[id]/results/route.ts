import { t } from '@testmaker/core/i18n'
import { deleteTestResult, saveTestResult } from '@/lib/results'
import { resultInputSchema } from '@/lib/resultSchema'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'

type Context = { params: Promise<{ id: string }> }

/** Saves how one class did; with `id` in the body corrects a saved record. */
export async function POST(request: Request, { params }: Context) {
  return withScope(
    async (account) => {
      const parsed = resultInputSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) {
        return Response.json({ error: parsed.error.issues[0]?.message ?? t('api:invalidRequest') }, { status: 400 })
      }
      const id = await saveTestResult(account, (await params).id, parsed.data)
      if (!id) return Response.json({ error: t('tests:api.testNotFoundShort') }, { status: 404 })
      return Response.json({ id })
    },
    { write: true },
  )
}

export async function DELETE(request: Request, { params }: Context) {
  return withScope(
    async (account) => {
      const id = new URL(request.url).searchParams.get('id')
      if (!id) return Response.json({ error: t('api:invalidRequest') }, { status: 400 })
      const deleted = await deleteTestResult(account, (await params).id, id)
      if (!deleted) return Response.json({ error: t('tests:results.notFound') }, { status: 404 })
      return Response.json({ ok: true })
    },
    { write: true },
  )
}
