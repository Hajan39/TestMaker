import { z } from 'zod'
import { t } from '@testmaker/core/i18n'
import { createPractice, createRetest } from '@/lib/derivedTest'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'

const bodySchema = z.object({
  testId: z.string().min(1),
  kind: z.enum(['retest', 'practice']),
  /** Practice only: just these items of the test. */
  itemIds: z.array(z.string().min(1)).min(1).max(500).optional(),
})

/** Makes a make-up test or a practice worksheet from a saved test, all from the bank. */
export async function POST(request: Request) {
  return withScope(
    async (account) => {
      const parsed = bodySchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return Response.json({ error: t('api:invalidRequest') }, { status: 400 })
      const { testId, kind, itemIds } = parsed.data
      const result = kind === 'retest' ? await createRetest(account, testId) : await createPractice(account, testId, itemIds)
      if (!result) return Response.json({ error: t('tests:api.testNotFoundShort') }, { status: 404 })
      if (result.replaced === 0) return Response.json({ error: t('tests:derive.nothingElse') }, { status: 409 })
      return Response.json(result)
    },
    { write: true },
  )
}
