import { z } from 'zod'
import { AI_SETTINGS, aiNotConfiguredMessage, isAiConfigured } from '@testmaker/core/ai'
import { t } from '@testmaker/core/i18n'
import { aiLimitResponse } from '@/lib/aiLimit'
import { readRequest } from '@/lib/assistant'
import { documentHintSchema } from '@/lib/assistantPlan'
import { logAssistantFailure } from '@/lib/aiFailure'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'
export const maxDuration = 60

const S = AI_SETTINGS.assistant
const bodySchema = z.object({
  text: z.string().trim().min(1).max(S.briefMax),
  /** Earlier test the teacher picked; found again among her own on the server. */
  likeTestId: z.string().min(1).optional(),
  documents: z.array(documentHintSchema).max(S.maxDocuments).optional(),
})

/** Reads the teacher's request: which topics of the library, how many questions, how hard. Writes nothing. */
export async function POST(request: Request) {
  return withScope(
    async (account) => {
      if (!isAiConfigured()) return Response.json({ error: aiNotConfiguredMessage() }, { status: 503 })
      const parsed = bodySchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) {
        return Response.json({ error: t('tests:assistant.errors.brief', { max: S.briefMax }) }, { status: 400 })
      }
      const overLimit = await aiLimitResponse(account)
      if (overLimit) return overLimit

      const deadline = AbortSignal.timeout(S.interpretDeadlineMs)
      try {
        return Response.json(await readRequest(account, parsed.data.text, { ...parsed.data, signal: deadline }))
      } catch (error) {
        const message = await logAssistantFailure(account, error)
        if (deadline.aborted) return Response.json({ error: t('tests:assistant.errors.timedOut') }, { status: 504 })
        return Response.json({ error: message }, { status: 502 })
      }
    },
    { write: true },
  )
}
