/**
 * How a class did on a question. Free of the database so the browser can use
 * it too; the numbers themselves come from `lib/results.ts`.
 */
export interface QuestionSuccess {
  /** Pupils who had the question, over all recorded classes. */
  pupils: number
  /** Of them those without full points. */
  wrong: number
}

export const SUCCESS_SETTINGS = {
  /** With fewer pupils the bank shows no success — two absent-minded pupils would decide it. */
  minPupils: 10,
  /** Below this share the class does not know it. */
  weak: 0.5,
  /** Below this share the question itself is suspicious (unclear wording, wrong key). */
  suspicious: 0.2,
  /** From this share up the question no longer tells pupils apart. */
  easy: 0.95,
} as const

export type SuccessVerdict = 'suspicious' | 'weak' | 'fine' | 'easy'

/** Share of pupils with full points, 0–1. */
export function successRate({ pupils, wrong }: QuestionSuccess): number {
  return pupils > 0 ? Math.max(0, pupils - wrong) / pupils : 0
}

export function successVerdict(success: QuestionSuccess): SuccessVerdict {
  const rate = successRate(success)
  if (rate < SUCCESS_SETTINGS.suspicious) return 'suspicious'
  if (rate < SUCCESS_SETTINGS.weak) return 'weak'
  return rate >= SUCCESS_SETTINGS.easy ? 'easy' : 'fine'
}
