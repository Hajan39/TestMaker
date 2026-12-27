import { z } from 'zod'
import { t } from '../i18n'
import { objectCall, startLadder } from './ladder'
import { buildStudyTextPrompt, buildStudyTextSystemPrompt, type StudyTextRequest } from './prompts/studyText'
import { readAiLadder } from './provider'
import { AI_SETTINGS } from './settings'
import type { AssistantCallOptions } from './testBrief'

const studyTextSchema = z.object({ text: z.string() })

/**
 * A short explanation of a topic the school has no material for. It becomes an
 * ordinary material, so questions are still written from a text the teacher
 * can read and correct — not out of the model's head.
 */
export async function writeStudyText(
  request: StudyTextRequest,
  options: AssistantCallOptions<{ text: string }> = {},
): Promise<string> {
  const ladder = startLadder(options.models ?? readAiLadder(), options.signal, options.onCall)
  const call = options.callModel ?? objectCall(studyTextSchema)
  const system = buildStudyTextSystemPrompt(request)
  const prompt = buildStudyTextPrompt(request)
  const { value } = await ladder.call((config, meter) => call({ config, system, prompt, signal: options.signal, meter }), {
    nextOnBadShape: true,
  })
  const parsed = studyTextSchema.safeParse(value)
  const text = parsed.success ? parsed.data.text.trim() : ''
  if (text.length < AI_SETTINGS.assistant.studyTextAccepted) throw new Error(t('ai:assistant.studyTextTooShort'))
  return text
}
