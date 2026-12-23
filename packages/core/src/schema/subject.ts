/**
 * What kind of questions a subject needs, read from its name: a language is
 * tested in that language, mathematics and physics on new examples. There is
 * nothing to set — the names of school subjects say it.
 */

export const SUBJECT_LANGUAGES = ['en', 'de', 'fr', 'es', 'ru', 'it', 'la'] as const
export type SubjectLanguage = (typeof SUBJECT_LANGUAGES)[number]

export type SubjectProfile =
  | { kind: 'general' }
  /** Mostly examples to calculate. */
  | { kind: 'math' }
  /** Facts together with formulas and examples (physics, chemistry). */
  | { kind: 'science' }
  | { kind: 'language'; language: SubjectLanguage }

const LANGUAGES: [SubjectLanguage, RegExp][] = [
  ['en', /^(angl|english|aj\b|anj\b)|\bangli/],
  ['de', /^(nemec|nemcin|deutsch|nj\b)|\bnemec|\bnemcin/],
  ['fr', /^(franc|fj\b)|\bfranc/],
  ['es', /^(spanel|sj\b|spj\b)|\bspanel/],
  ['ru', /^(rus|rj\b)|\brustin|\brusk/],
  ['it', /\bital/],
  ['la', /\blatin/],
]

export function subjectProfile(name: string | null | undefined): SubjectProfile {
  const plain = (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
  // „Dějiny Francie“ or „Ruská literatura“ is taught in Czech; the history and literature decide.
  if (!/dejin|dejep|zemep|literat/.test(plain)) {
    const language = LANGUAGES.find(([, pattern]) => pattern.test(plain))?.[0]
    if (language) return { kind: 'language', language }
  }
  if (/matem|geometr|aritmet|algebr|pocty|pocit?ani|^m$|^ma\b|^mat\b/.test(plain)) return { kind: 'math' }
  if (/fyzik|chemi|^fy?$|^ch$|^che$/.test(plain)) return { kind: 'science' }
  return { kind: 'general' }
}

/** Does the subject have examples to calculate? */
export function hasCalculations(name: string | null | undefined): boolean {
  const { kind } = subjectProfile(name)
  return kind === 'math' || kind === 'science'
}
