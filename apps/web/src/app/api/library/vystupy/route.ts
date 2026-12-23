import { z } from 'zod'
import { t } from '@testmaker/core/i18n'
import { OUTCOME_LIMITS } from '@testmaker/core/schema'
import { addOutcomes, assignTopics, deleteOutcome } from '@/lib/outcomes'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'

const addSchema = z.object({
  gradeId: z.string().min(1),
  text: z.string().max(OUTCOME_LIMITS.lines * (OUTCOME_LIMITS.code + OUTCOME_LIMITS.text)),
})
const assignSchema = z.object({ outcomeId: z.string().min(1), topicIds: z.array(z.string().min(1)).max(1000) })

const invalid = () => Response.json({ error: t('api:invalidRequest') }, { status: 400 })
const gone = () => Response.json({ error: t('library:outcomes.gone') }, { status: 404 })

/** Adds outcomes pasted as text, one per line. */
export async function POST(request: Request) {
  return withScope(
    async (account) => {
      const parsed = addSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return invalid()
      const result = await addOutcomes(account, parsed.data.gradeId, parsed.data.text)
      return result ? Response.json(result) : gone()
    },
    { write: true },
  )
}

/** Sets which topics of the class cover an outcome. */
export async function PUT(request: Request) {
  return withScope(
    async (account) => {
      const parsed = assignSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return invalid()
      return (await assignTopics(account, parsed.data.outcomeId, parsed.data.topicIds)) ? Response.json({ ok: true }) : gone()
    },
    { write: true },
  )
}

export async function DELETE(request: Request) {
  return withScope(
    async (account) => {
      const id = new URL(request.url).searchParams.get('id')
      if (!id) return invalid()
      return (await deleteOutcome(account, id)) ? Response.json({ ok: true }) : gone()
    },
    { write: true },
  )
}
