import { z } from 'zod'
import { AI_SETTINGS } from '@testmaker/core/ai/settings'
import { AI_QUESTION_TYPES } from '@testmaker/core/schema'

/**
 * What the assistant and the browser pass between reading the teacher's
 * request and making the test. The plan comes back from the browser, so the
 * server checks it like any other input.
 */

const S = AI_SETTINGS.assistant

export const assistantSettingsSchema = z.object({
  count: z.number().int().min(1).max(S.maxCount),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal('mix')]),
  /** Empty = any type. */
  types: z.array(z.enum(AI_QUESTION_TYPES)),
  focus: z.string().max(S.focusMax),
  variants: z.union([z.literal(1), z.literal(2)]),
  /** Own test the new one is like: its layout is taken over, its questions are not. */
  likeTestId: z.string().min(1).nullable(),
})
export type AssistantSettings = z.infer<typeof assistantSettingsSchema>

export const assistantPlanSchema = z
  .object({
    /** Made up by the browser once per request; the same key never makes two tests. */
    createKey: z.string().min(8).max(100),
    settings: assistantSettingsSchema,
    topicIds: z
      .array(z.string().min(1))
      .max(S.maxTopics)
      .transform((ids) => [...new Set(ids)]),
    /** A topic the library does not have yet; made only together with its text. */
    newTopic: z.object({ gradeId: z.string().min(1), name: z.string().trim().min(1).max(S.topicNameMax) }).nullable(),
    /** Documents the teacher attached, already stored in the one topic; the questions come only from them. */
    materialIds: z.array(z.string().min(1)).max(S.maxDocuments).default([]),
    /** The teacher agreed that AI writes the missing text from general knowledge. */
    writeText: z.boolean(),
  })
  .refine((plan) => plan.materialIds.length === 0 || (plan.topicIds.length === 1 && !plan.writeText))
  .refine((plan) => (plan.newTopic ? plan.writeText && plan.topicIds.length === 0 : plan.topicIds.length > 0))
export type AssistantPlan = z.infer<typeof assistantPlanSchema>

/** What reading the request needs to know about an attached document. */
export const documentHintSchema = z.object({
  name: z.string().trim().min(1).max(300),
  start: z.string().max(S.documentStartMax),
})
export type DocumentHint = z.infer<typeof documentHintSchema>

export interface AssistantTopic {
  id: string
  /** `předmět · ročník · téma` */
  label: string
  /** Usable questions of the wanted types in the bank. */
  available: number
  /** Has a text to write further questions from. */
  hasText: boolean
}

export type AssistantAnswer =
  | { status: 'unclear' }
  /** The request refers to an earlier test the teacher does not have. */
  | { status: 'noSuchTest' }
  /** Several earlier tests fit; the teacher picks one and the request is read again. */
  | { status: 'whichTest'; tests: { id: string; label: string }[] }
  | {
      status: 'ok'
      settings: AssistantSettings
      /** Title of the test the new one is like. */
      likeTest: string | null
      topics: AssistantTopic[]
      /** `topics` are alternatives, the teacher picks one. */
      choose: boolean
      /** The library has no such topic, or possibly none of those offered is the right one. */
      newTopic: { name: string; gradeId: string | null } | null
      grades: { id: string; label: string }[]
      /** Where an attached document could belong; the teacher confirms or changes it. */
      place: { gradeId: string | null; name: string } | null
    }

/** Topics without enough questions for their share of the test and without a text to write them from. */
export function lackingTopics(topics: AssistantTopic[], count: number): AssistantTopic[] {
  const share = Math.ceil(count / Math.max(topics.length, 1))
  return topics.filter((topic) => !topic.hasText && topic.available < share)
}

export type AssistantEvent =
  | { type: 'start' }
  /** Writing the missing text. */
  | { type: 'text' }
  /** Questions ready so far out of the wanted count. */
  | { type: 'questions'; done: number; total: number }
  | { type: 'done'; testId: string; count: number; requested: number; written: number }
  | { type: 'error'; message: string }
