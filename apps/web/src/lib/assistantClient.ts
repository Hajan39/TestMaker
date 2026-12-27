'use client'

import { t } from '@testmaker/core/i18n'
import type { AssistantAnswer, AssistantEvent, AssistantPlan, DocumentHint } from '@/lib/assistantPlan'
import type { TestEditEvent } from '@/lib/testEditPlan'
import { fetchOrOffline, jsonBody, readJson, requestJson, RequestError, responseError } from '@/lib/requestJson'

/** Has the request read; nothing is made yet. */
export async function readBrief(request: { text: string; likeTestId?: string; documents?: DocumentHint[] }): Promise<AssistantAnswer> {
  const answer = await requestJson<AssistantAnswer>(
    '/api/asistent/zadani',
    jsonBody('POST', request),
    t('tests:assistant.failed'),
  )
  return answer as AssistantAnswer
}

/** Has the test made and reports the progress; returns the final event. */
export async function makeTest(
  plan: Omit<AssistantPlan, 'materialIds'> & { materialIds?: string[] },
  onEvent: (event: AssistantEvent) => void,
): Promise<Extract<AssistantEvent, { type: 'done' }>> {
  return readStream<AssistantEvent>('/api/asistent/test', plan, onEvent, {
    failure: t('tests:assistant.failed'),
    interrupted: t('tests:assistant.errors.interrupted'),
  })
}

/** Has changes of the open test proposed; the test itself stays as it is. */
export async function proposeEdit(
  request: { text: string; questionIds: (string | null)[] },
  onEvent: (event: TestEditEvent) => void,
  signal: AbortSignal,
): Promise<Extract<TestEditEvent, { type: 'done' }>> {
  return readStream<TestEditEvent>('/api/asistent/uprava', request, onEvent, {
    failure: t('tests:aiEdit.failed'),
    interrupted: t('tests:aiEdit.interrupted'),
    signal,
  })
}

/** Reads an NDJSON answer line by line; resolves to its `done` event, an `error` event throws. */
async function readStream<E extends { type: string }>(
  url: string,
  body: unknown,
  onEvent: (event: E) => void,
  { failure, interrupted, signal }: { failure: string; interrupted: string; signal?: AbortSignal },
): Promise<Extract<E, { type: 'done' }>> {
  const response = await fetchOrOffline(url, { ...jsonBody('POST', body), signal }, failure)
  if (!response.ok || !response.body) throw responseError(response, await readJson(response), failure)

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let done: Extract<E, { type: 'done' }> | null = null
  const handle = (line: string) => {
    if (!line.trim()) return
    const event = JSON.parse(line) as E
    if (event.type === 'error') throw new RequestError((event as unknown as { message: string }).message, 502)
    if (event.type === 'done') done = event as Extract<E, { type: 'done' }>
    onEvent(event)
  }
  for (;;) {
    const chunk = await reader.read().catch(() => {
      throw new RequestError(interrupted, 0)
    })
    if (chunk.done) break
    buffer += chunk.value
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    lines.forEach(handle)
  }
  handle(buffer)
  if (!done) throw new RequestError(interrupted, 0)
  return done
}
