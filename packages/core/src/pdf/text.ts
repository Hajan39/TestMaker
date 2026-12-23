import { t } from '../i18n'
import { isPrintable } from './supportedChars'

/**
 * Text sanitisation before rendering into the PDF.
 *
 * A character no bundled font has would print as an empty "tofu" box, which
 * looks like a printing error. The fonts cover Czech, foreign languages,
 * Greek letters, indices and maths symbols; what is left (mostly emoji and
 * some check marks) gets a readable substitute.
 */

/** Substitutes for characters missing from the fonts that still appear in questions. */
const replacements = (): Record<string, string> => ({
  '✔': '✓',
  '✗': t('pdf:sanitize.cross'),
  '✘': t('pdf:sanitize.cross'),
  '☐': '□',
  '☑': '✓',
})

/** Joiners and emoji variation selectors: they only steer other characters and print nothing. */
const INVISIBLE = /[\u200b-\u200f\u2060\ufe00-\ufe0f\ufeff]/

/**
 * Replaces characters the fonts cannot display with a readable substitute.
 * Called on every user-supplied text (question, options, header, key…) right
 * before rendering into the PDF.
 */
export function sanitizeText(text: string): string {
  let out = ''
  let map: Record<string, string> | undefined
  for (const ch of text) {
    if (isPrintable(ch.codePointAt(0) as number)) {
      out += ch
      continue
    }
    if (INVISIBLE.test(ch)) continue
    map ??= replacements()
    // A readable question mark beats an empty box.
    out += map[ch] ?? '?'
  }
  return out
}
