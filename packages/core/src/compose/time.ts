import type { Question, QuestionType } from '../schema/question'
import { scoredParts } from './scoring'

/** Minutes for a question answered as a whole. */
const WHOLE: Partial<Record<QuestionType, number>> = {
  open: 4,
  draw: 5,
  calculation: 4,
  short_answer: 1.5,
  single_choice: 1,
}

/** Minutes for each part (statement, blank, pair…); `multi_choice` counts its options. */
const PER_PART = 0.5

const DIFFICULTY_FACTOR: Record<number, number> = { 1: 0.8, 2: 1, 3: 1.3 }

/**
 * Rough working time of one question in minutes. A rule of thumb, not a
 * measurement — enough to tell a ten-minute quiz from a whole lesson, and the
 * UI always says "asi".
 */
export function questionMinutes(question: Question): number {
  const parts = question.type === 'multi_choice' ? question.payload.options.length : scoredParts(question)
  const base = WHOLE[question.type] ?? Math.max(1, parts * PER_PART)
  return base * (DIFFICULTY_FACTOR[question.difficulty] ?? 1)
}

/** Whole minutes for a list of questions. */
export function testMinutes(questions: Question[]): number {
  return Math.round(questions.reduce((sum, question) => sum + questionMinutes(question), 0))
}
