/** One expected outcome of the curriculum, as the school itself wrote it. */
export interface OutcomeLine {
  /** E.g. "M-5-1-01p"; empty when the line has none. */
  code: string
  text: string
}

export const OUTCOME_LIMITS = { lines: 300, code: 40, text: 600 } as const

/** Letters, then parts joined by hyphens with at least one digit: "ČJL-9-1-02p". */
const CODE = /^(\p{Lu}[\p{Lu}\p{N}]{0,7}(?:-[\p{L}\p{N}]{1,6}){1,6})(?=[\s:–—.]|$)[\s:–—.-]*/u

/**
 * Pasted list of outcomes, one per line. Bullets are dropped, a code at the
 * start is recognised but not required. The texts come from the school's own
 * curriculum — the app ships none, so it cannot offer an outdated or made-up one.
 */
export function parseOutcomes(pasted: string): OutcomeLine[] {
  const seen = new Map<string, OutcomeLine>()
  for (const raw of pasted.normalize('NFC').split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').replace(/^\s*[•·▪*–—-]\s*/, '').trim()
    if (!line) continue
    const match = CODE.exec(line)
    const code = match && /\d/.test(match[1]!) ? match[1]! : ''
    const text = (code ? line.slice(match![0].length) : line).trim().slice(0, OUTCOME_LIMITS.text)
    // A code alone says nothing about what to test.
    if (!text) continue
    seen.set(code || text, { code, text })
  }
  return [...seen.values()].slice(0, OUTCOME_LIMITS.lines)
}
