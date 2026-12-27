import { z } from 'zod'
import { t } from '../i18n'
import { AI_QUESTION_TYPES, type AiQuestionType } from '../schema/question'
import { objectCall, startLadder } from './ladder'
import { buildTestEditPrompt, buildTestEditSystemPrompt, type TestEditRequest } from './prompts/testEdit'
import { readAiLadder } from './provider'
import { AI_SETTINGS } from './settings'
import type { AssistantCallOptions } from './testBrief'

/**
 * Turns a wish about an existing test into a list of changes. Like with
 * `interpretTestBrief`, the model only names questions by their number; new
 * ones are written by the ordinary generation.
 */

const S = AI_SETTINGS.assistant

const wanted = {
  type: z.enum(AI_QUESTION_TYPES).nullable(),
  difficulty: z.enum(['easy', 'medium', 'hard']).nullable(),
}

export const testEditResponseSchema = z.object({
  isEditRequest: z.boolean(),
  remove: z.array(z.number()),
  replace: z.array(z.object({ question: z.number(), keepFact: z.boolean(), ...wanted })),
  add: z.array(z.object({ count: z.number(), ...wanted })),
  grade: z.number().nullable(),
  instruction: z.string().nullable(),
})
export type TestEditResponse = z.infer<typeof testEditResponseSchema>

interface Wanted {
  /** `null` = the wish does not say. */
  type: AiQuestionType | null
  difficulty: 1 | 2 | 3 | null
}

export interface TestEditPlan {
  /** Indices of questions; one is never both removed and replaced. */
  remove: number[]
  replace: (Wanted & { index: number; keepFact: boolean })[]
  add: (Wanted & { count: number })[]
  grade: number | null
  instruction: string
}

const DIFFICULTY = { easy: 1, medium: 2, hard: 3 } as const
const level = (value: keyof typeof DIFFICULTY | null) => (value ? DIFFICULTY[value] : null)

/** The plan within bounds; `null` when nothing of the wish can be done. */
export function readTestEdit(raw: unknown, questionCount: number): TestEditPlan | null {
  const answer = testEditResponseSchema.parse(raw)
  if (!answer.isEditRequest) return null
  const taken = new Set<number>()
  const take = (number: number) => {
    if (!Number.isInteger(number) || number < 1 || number > questionCount || taken.has(number)) return false
    taken.add(number)
    return true
  }
  const remove = answer.remove.filter(take).map((number) => number - 1)
  const replace = answer.replace
    .filter(({ question }) => take(question))
    .map(({ question, keepFact, type, difficulty }) => ({ index: question - 1, keepFact, type, difficulty: level(difficulty) }))
  // No more new questions than fit into one request to the server.
  let room = S.maxCount
  const add = answer.add.flatMap(({ count, type, difficulty }) => {
    const allowed = Math.min(Number.isFinite(count) ? Math.round(count) : 0, room)
    if (allowed < 1) return []
    room -= allowed
    return [{ count: allowed, type, difficulty: level(difficulty) }]
  })
  if (remove.length + replace.length + add.length === 0) return null
  return {
    remove,
    replace,
    add,
    grade: answer.grade !== null && Number.isInteger(answer.grade) && answer.grade >= 1 && answer.grade <= 9 ? answer.grade : null,
    instruction: (answer.instruction ?? '').replace(/\s+/g, ' ').trim().slice(0, S.focusMax).trim(),
  }
}

export async function interpretTestEdit(
  request: TestEditRequest,
  options: AssistantCallOptions<unknown> = {},
): Promise<TestEditPlan | null> {
  const ladder = startLadder(options.models ?? readAiLadder(), options.signal, options.onCall)
  const call = options.callModel ?? objectCall(testEditResponseSchema)
  const system = buildTestEditSystemPrompt()
  const prompt = buildTestEditPrompt(request)
  const { value } = await ladder.call((config, meter) => call({ config, system, prompt, signal: options.signal, meter }), {
    nextOnBadShape: true,
  })
  try {
    return readTestEdit(value, request.questions.length)
  } catch (cause) {
    throw new Error(t('ai:assistant.broken'), { cause })
  }
}
