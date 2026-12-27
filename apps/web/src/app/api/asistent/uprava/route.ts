import { AI_SETTINGS, aiNotConfiguredMessage, isAiConfigured } from '@testmaker/core/ai'
import { t } from '@testmaker/core/i18n'
import { aiLimitResponse } from '@/lib/aiLimit'
import { AssistantError } from '@/lib/assistant'
import { logAssistantFailure } from '@/lib/aiFailure'
import { proposeTestEdit } from '@/lib/testEdit'
import { testEditRequestSchema, type TestEditEvent } from '@/lib/testEditPlan'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'
export const maxDuration = 300

const bodySchema = testEditRequestSchema.refine((body) => body.text.length <= AI_SETTINGS.assistant.briefMax)

/** Proposes changes to the test open in the editor and streams the progress; the test itself is not touched. */
export async function POST(request: Request) {
  return withScope(
    async (account) => {
      if (!isAiConfigured()) return Response.json({ error: aiNotConfiguredMessage() }, { status: 503 })
      const parsed = bodySchema.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return Response.json({ error: t('api:invalidRequest') }, { status: 400 })
      const overLimit = await aiLimitResponse(account)
      if (overLimit) return overLimit

      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        async start(controller) {
          const send = (event: TestEditEvent) => {
            try {
              controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
            } catch {
              // The dialog was closed.
            }
          }
          const deadline = AbortSignal.timeout(AI_SETTINGS.assistant.createDeadlineMs)
          try {
            send({ type: 'start' })
            const proposal = await proposeTestEdit(account, parsed.data, {
              // Nobody would ever see a proposal for a closed dialog, so leaving stops the work.
              signal: AbortSignal.any([request.signal, deadline]),
              onProgress: (done, total) => send({ type: 'progress', done, total }),
            })
            send({ type: 'done', ...proposal })
          } catch (error) {
            if (request.signal.aborted) return
            if (error instanceof AssistantError) send({ type: 'error', message: error.message })
            else {
              const message = await logAssistantFailure(account, error)
              const late = deadline.aborted || (error instanceof Error && error.name === 'TimeoutError')
              send({ type: 'error', message: late ? t('tests:aiEdit.timedOut') : message })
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
