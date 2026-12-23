import { z } from 'zod'
import { aiNotConfiguredMessage, AI_SETTINGS, isAiConfigured } from '@testmaker/core/ai'
import { t } from '@testmaker/core/i18n'
import { aiLimitResponse } from '@/lib/aiLimit'
import { createGeneratedWorksheet } from '@/lib/tests'
import { withScope } from '@/lib/user'
import { reportAiFailure } from '@/lib/aiFailure'

export const runtime = 'nodejs'
// One call that writes a whole worksheet; a long brief ("na 4 stránky") with
// model retries easily takes over two minutes. Same limit as question generation.
export const maxDuration = 300

const S = AI_SETTINGS.worksheet

const brief = {
  /** The teacher's wishes ("více tabulek, na 20 minut"). */
  instructions: z.string().max(S.instructionsMax).default(''),
  /** Own text pasted into the brief — text only, files are never sent to the server. */
  ownText: z.string().max(S.ownTextMax).default(''),
  /** Keep to the supplied text; `false` lets the model add its own examples and knowledge. */
  onlyMaterials: z.boolean().default(true),
}

const bodySchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('topic'),
    /** One or more topics; repeated ids count once. */
    topicIds: z
      .array(z.string().min(1))
      .min(1)
      .max(S.maxTopics)
      .transform((ids) => [...new Set(ids)]),
    ...brief,
  }),
  z.object({
    source: z.literal('free'),
    title: z.string().trim().min(1).max(200),
    gradeId: z.string().min(1).nullable().default(null),
    ...brief,
  }),
])

/**
 * Generates a worksheet with a single model call and saves it with its items.
 * Returns the worksheet id and how many items the model did not return intact.
 */
export async function POST(request: Request) {
  return withScope(
    async (account) => {
      if (!isAiConfigured()) {
        return Response.json(
          { error: `${aiNotConfiguredMessage()} ${t('worksheets:api.createEmptyInstead')}` },
          { status: 503 },
        )
      }
      const parsed = bodySchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) {
        return Response.json(
          {
            error: t('worksheets:api.briefIncomplete'),
            detail: parsed.error.issues,
          },
          { status: 400 },
        )
      }
      const overLimit = await aiLimitResponse(account)
      if (overLimit) return overLimit
      const body = parsed.data
      const source = body.source === 'topic' ? { topicIds: body.topicIds } : { title: body.title, gradeId: body.gradeId }

      // Deliberately not `request.signal`: if the teacher closes the page, the
      // worksheet still finishes, is saved and shows up in the overview. Only our
      // own deadline stops it, before the platform would.
      const deadline = AbortSignal.timeout(S.deadlineMs)
      try {
        const result = await createGeneratedWorksheet(
          account,
          {
            source,
            instructions: body.instructions.trim(),
            ownText: body.ownText.trim(),
            onlyMaterials: body.onlyMaterials,
          },
          { signal: deadline },
        )
        if (!result) return Response.json({ error: t('worksheets:api.topicGone') }, { status: 404 })
        return Response.json(result)
      } catch (error) {
        // The teacher gets advice in Czech; the manager sees the technical detail in Správa.
        const message = await reportAiFailure(account, {
          action: 'list-chyba',
          entity: 'topic',
          entityId: body.source === 'topic' ? body.topicIds[0]! : null,
          error,
        })
        if (deadline.aborted) return Response.json({ error: t('worksheets:api.timedOut') }, { status: 504 })
        return Response.json({ error: message }, { status: 502 })
      }
    },
    { write: true },
  )
}
