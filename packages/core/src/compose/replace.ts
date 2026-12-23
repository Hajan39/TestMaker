import type { Question } from '../schema/question'
import { hashSeed, seededRandom, shuffled } from '../pdf/shuffle'

/**
 * Different questions on the same subject matter: for a make-up test, for
 * practice before a test and for swapping one question of a draw.
 *
 * A replacement always comes from the same topic. Within it the closest one
 * wins — same type, then difficulty, then points — so the paper keeps its
 * shape. An easier or harder version of an original is never used: the pupil
 * would meet the same question in other words.
 */

/** The root shared by a question and all its easier and harder versions. */
const family = (question: Question): string => question.variantOf ?? question.id

function distance(original: Question, candidate: Question): number {
  return (
    (candidate.type === original.type ? 0 : 10) +
    Math.abs(candidate.difficulty - original.difficulty) * 4 +
    Math.min(3, Math.abs(candidate.points - original.points))
  )
}

/**
 * One replacement per original, in the same order; `null` where the topic has
 * nothing else. No question is used twice and none of `originals` (nor of
 * `avoid`) is offered. The same seed gives the same choice.
 */
export function pickReplacements(
  originals: Question[],
  pool: Question[],
  { seed, avoid = [] }: { seed: string; avoid?: Question[] },
): (Question | null)[] {
  const used = new Set([...originals, ...avoid].map(family))
  const sorted = [...pool].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const candidates = shuffled(sorted, seededRandom(hashSeed(seed)))
  return originals.map((original) => {
    let best: Question | null = null
    for (const candidate of candidates) {
      if (!original.topicId || candidate.topicId !== original.topicId || used.has(family(candidate))) continue
      if (!best || distance(original, candidate) < distance(original, best)) best = candidate
    }
    if (best) used.add(family(best))
    return best
  })
}
