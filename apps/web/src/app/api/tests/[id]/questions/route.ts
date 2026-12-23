import { t } from '@testmaker/core/i18n'
import { loadTest, loadTestItems, numberedQuestions } from '@/lib/tests'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'

/** Questions of a saved test as numbered on paper (variant A) — for picking some of them. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withScope(async (account) => {
    const { id } = await params
    const test = await loadTest(account, id)
    if (!test) return Response.json({ error: t('tests:api.testNotFoundShort') }, { status: 404 })
    return Response.json({ questions: numberedQuestions(await loadTestItems(account, id, { ownerId: test.ownerId })) })
  })
}
