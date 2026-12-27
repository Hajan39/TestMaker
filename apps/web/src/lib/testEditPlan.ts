import { z } from 'zod'
import type { Question } from '@testmaker/core/schema'

/**
 * Shapes of a proposed edit of a test, shared by the server and the dialog.
 * A proposal is only ever shown: it is applied to the open editor by the
 * teacher and saved by the ordinary Save.
 */

/** Longer tests than this do not come out of the app; it only bounds the request. */
const MAX_QUESTIONS = 200

export const testEditRequestSchema = z.object({
  text: z.string().trim().min(1),
  /** Bank questions of the test in order, as the editor has them; `null` = no longer in the bank. */
  questionIds: z.array(z.string().min(1).nullable()).min(1).max(MAX_QUESTIONS),
})

/** `index` points into the sent `questionIds`. */
export type TestEditChange =
  | { kind: 'replace'; index: number; question: Question; needsCheck: boolean }
  | { kind: 'add'; question: Question; needsCheck: boolean }
  | { kind: 'remove'; index: number }

export interface TestEditProposal {
  changes: TestEditChange[]
  /** Wanted changes that could not be prepared, and why when it is known. */
  skipped: number
  reason: string | null
}

export type TestEditEvent =
  | { type: 'start' }
  | { type: 'progress'; done: number; total: number }
  | ({ type: 'done' } & TestEditProposal)
  | { type: 'error'; message: string }
