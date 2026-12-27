'use client'

import { t } from '@testmaker/core/i18n'
import type { AssistantAnswer, AssistantEvent, AssistantPlan } from '@/lib/assistantPlan'
import { fetchOrOffline, jsonBody, readJson, requestJson, RequestError, responseError } from '@/lib/requestJson'

/** Has the request read; nothing is made yet. */
export async function readBrief(text: string, likeTestId?: string): Promise<AssistantAnswer> {
  const answer = await requestJson<AssistantAnswer>(
    '/api/asistent/zadani',
    jsonBody('POST', { text, likeTestId }),
    t('tests:assistant.failed'),
  )
  return answer as AssistantAnswer
}

/** Has the test made and reports the progress; returns the final event. */
export async function makeTest(
  plan: AssistantPlan,
  onEvent: (event: AssistantEvent) => void,
): Promise<Extract<AssistantEvent, { type: 'done' }>> {
  const failure = t('tests:assistant.failed')
  const response = await fetchOrOffline('/api/asistent/test', jsonBody('POST', plan), failure)
  if (!response.ok || !response.body) throw responseError(response, await readJson(response), failure)

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let done: Extract<AssistantEvent, { type: 'done' }> | null = null
  const handle = (line: string) => {
    if (!line.trim()) return
    const event = JSON.parse(line) as AssistantEvent
    if (event.type === 'error') throw new RequestError(event.message, 502)
    if (event.type === 'done') done = event
    onEvent(event)
  }
  for (;;) {
    const chunk = await reader.read().catch(() => {
      throw new RequestError(t('tests:assistant.errors.interrupted'), 0)
    })
    if (chunk.done) break
    buffer += chunk.value
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    lines.forEach(handle)
  }
  handle(buffer)
  if (!done) throw new RequestError(t('tests:assistant.errors.interrupted'), 0)
  return done
}
