import { z } from 'zod'
import { t } from '../i18n'
import { AI_QUESTION_TYPES, type AiQuestionType } from '../schema/question'
import { objectCall, startLadder, type AiCallListener, type ObjectCall } from './ladder'
import { buildTestBriefPrompt, buildTestBriefSystemPrompt, type TestBriefRequest } from './prompts/testBrief'
import { readAiLadder, type AiConfig } from './provider'
import { AI_SETTINGS } from './settings'

/**
 * Turns what the teacher wrote into the settings of a test. The model only
 * reads the wish — it writes no questions and picks topics by their number in
 * the offered list, so it can never name one the caller did not offer.
 */

const S = AI_SETTINGS.assistant

/** The model's answer. Loose on purpose: odd values are put right below, not refused. */
export const testBriefResponseSchema = z.object({
  isTestRequest: z.boolean(),
  topics: z.array(z.number()),
  useAllTopics: z.boolean(),
  grade: z.number().nullable(),
  topicName: z.string().nullable(),
  focus: z.string().nullable(),
  count: z.number().nullable(),
  difficulty: z.enum(['easy', 'medium', 'hard', 'mix']).nullable(),
  types: z.array(z.enum(AI_QUESTION_TYPES)),
  twoVariants: z.boolean().nullable(),
  likeTest: z.boolean(),
  tests: z.array(z.number()),
})
export type TestBriefResponse = z.infer<typeof testBriefResponseSchema>

export interface TestBrief {
  /** Indices of the earlier tests the new one should be like; `null` = the request mentions none. */
  tests: number[] | null
  /** Indices into the offered topics, best first. */
  topics: number[]
  /** All `topics` belong into the test; otherwise they are alternatives. */
  useAllTopics: boolean
  /** Index into the offered classes. */
  grade: number | null
  topicName: string
  focus: string
  /** `null` in these = the request does not say. */
  count: number | null
  difficulty: 1 | 2 | 3 | 'mix' | null
  /** Empty = any type. */
  types: AiQuestionType[]
  variants: 1 | 2 | null
}

const DIFFICULTY = { easy: 1, medium: 2, hard: 3, mix: 'mix' } as const

/** Numbers from the model as indices into a list; made-up ones are dropped. */
function indices(numbers: number[], length: number): number[] {
  return [...new Set(numbers)].filter((n) => Number.isInteger(n) && n >= 1 && n <= length).map((n) => n - 1)
}

const short = (text: string | null, max: number) => (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim()

/** The answer with values kept in bounds; `null` when it is not a wish for a test. */
export function readTestBrief(raw: unknown, request: Pick<TestBriefRequest, 'topics' | 'grades' | 'tests' | 'documents'>): TestBrief | null {
  const answer = testBriefResponseSchema.parse(raw)
  const topics = indices(answer.topics, request.topics.length).slice(0, S.maxTopics)
  const topicName = short(answer.topicName, S.topicNameMax)
  const tests = answer.likeTest ? indices(answer.tests, request.tests.length).slice(0, S.maxTopics) : null
  // With a document it is clear what the test is about.
  if (request.documents.length === 0 && (!answer.isTestRequest || (topics.length === 0 && !topicName && tests === null))) return null
  const count = answer.count !== null && Number.isFinite(answer.count) ? Math.round(answer.count) : null
  return {
    tests,
    topics,
    useAllTopics: answer.useAllTopics || topics.length === 1,
    grade: answer.grade === null ? null : (indices([answer.grade], request.grades.length)[0] ?? null),
    topicName,
    focus: short(answer.focus, S.focusMax),
    count: count === null ? null : Math.min(Math.max(count, 1), S.maxCount),
    difficulty: answer.difficulty && DIFFICULTY[answer.difficulty],
    types: [...new Set(answer.types)],
    variants: answer.twoVariants === null ? null : answer.twoVariants ? 2 : 1,
  }
}

export interface AssistantCallOptions<T> {
  /** Model ladder; read from the environment (`AI_MODELS`) without it. */
  models?: AiConfig[]
  signal?: AbortSignal
  /** Fake model call for tests; not passed in the app. */
  callModel?: ObjectCall<T>
  onCall?: AiCallListener
}

export async function interpretTestBrief(
  request: TestBriefRequest,
  options: AssistantCallOptions<unknown> = {},
): Promise<TestBrief | null> {
  const ladder = startLadder(options.models ?? readAiLadder(), options.signal, options.onCall)
  const call = options.callModel ?? objectCall(testBriefResponseSchema)
  const system = buildTestBriefSystemPrompt()
  const prompt = buildTestBriefPrompt(request)
  const { value } = await ladder.call((config, meter) => call({ config, system, prompt, signal: options.signal, meter }), {
    nextOnBadShape: true,
  })
  try {
    return readTestBrief(value, request)
  } catch (cause) {
    throw new Error(t('ai:assistant.broken'), { cause })
  }
}
