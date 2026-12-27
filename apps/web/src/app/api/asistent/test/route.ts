import { AI_SETTINGS, aiNotConfiguredMessage, isAiConfigured } from '@testmaker/core/ai'
import { t } from '@testmaker/core/i18n'
import { aiLimitResponse } from '@/lib/aiLimit'
import { AssistantError, createTestFromPlan } from '@/lib/assistant'
import { assistantPlanSchema, type AssistantEvent } from '@/lib/assistantPlan'
import { logAssistantFailure } from '@/lib/aiFailure'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'
export const maxDuration = 300

/** Makes the test from a plan the teacher's request was read into and streams the progress. */
export async function POST(request: Request) {
  return withScope(
    async (account) => {
      if (!isAiConfigured()) return Response.json({ error: aiNotConfiguredMessage() }, { status: 503 })
      const parsed = assistantPlanSchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return Response.json({ error: t('api:invalidRequest') }, { status: 400 })
      const overLimit = await aiLimitResponse(account)
      if (overLimit) return overLimit

      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        async start(controller) {
          const send = (event: AssistantEvent) => {
            try {
              controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
            } catch {
              // The teacher left the page; the test is still finished and waits in the list.
            }
          }
          // Deliberately not `request.signal`, as with worksheets.
          const deadline = AbortSignal.timeout(AI_SETTINGS.assistant.createDeadlineMs)
          try {
            send({ type: 'start' })
            const result = await createTestFromPlan(account, parsed.data, { signal: deadline, onProgress: send })
            send({ type: 'done', ...result })
          } catch (error) {
            if (error instanceof AssistantError) send({ type: 'error', message: error.message })
            else {
              const message = await logAssistantFailure(account, error)
              send({ type: 'error', message: deadline.aborted ? t('tests:assistant.errors.timedOut') : message })
            }
          } finally {
            try {
              controller.close()
            } catch {
              // Already closed by the browser.
            }
          }
        },
      })
      return new Response(stream, {
        headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' },
      })
    },
    { write: true },
  )
}
