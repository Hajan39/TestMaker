import { hashSeed, seededRandom } from '../pdf/shuffle'
import type { CalculationPayload, QuestionContent } from '../schema/question'
import { evaluate, expressionNames } from './expression'
import { raisePowers } from './notation'

/**
 * Calculations with different numbers on every paper. The prompt holds places
 * like `[a]`, each with a range, and a formula gives the result — so the key
 * is computed, never guessed. The numbers follow from the question, the
 * variant and the seed: a test prints the same ones every time.
 */

export type NumberVariable = NonNullable<CalculationPayload['variables']>[number]

const PLACE = /\[([\p{L}][\p{L}\d]*)\]/gu

/** Names of the places in a prompt, in reading order. */
export function placesIn(prompt: string): string[] {
  return [...new Set([...prompt.matchAll(PLACE)].map((match) => match[1] as string))]
}

export function hasChangingNumbers(question: QuestionContent): boolean {
  return question.type === 'calculation' && Boolean(question.payload.variables?.length)
}

const decimalsOf = (value: number): number => (String(value).split('.')[1] ?? '').length

/** A number the Czech way: decimal comma, a space between thousands from 10 000 up. */
export function formatNumber(value: number, decimals = 10): string {
  // Repeated steps leave dust like 0.30000000000000004.
  const [whole = '0', fraction] = String(Number(value.toFixed(decimals))).split('.')
  const grouped = whole.replace('-', '').length > 4 ? whole.replace(/\B(?=(\d{3})+$)/g, '\u00A0') : whole
  return `${grouped.replace('-', '−')}${fraction ? `,${fraction}` : ''}`
}

/** The value as a fraction in lowest terms; `null` when it is not a sensible one. */
function asFraction(value: number): { top: number; bottom: number } | null {
  for (let bottom = 1; bottom <= 10_000; bottom += 1) {
    const top = Math.round(value * bottom)
    if (Math.abs(value * bottom - top) < 1e-11 * bottom * Math.max(1, Math.abs(value))) return { top, bottom }
  }
  return null
}

/** The result as printed in the key, with its unit. `exact` is false when it had to be rounded. */
export function formatResult(payload: CalculationPayload, value: number): { text: string; exact: boolean } {
  const unit = payload.unit?.trim() ? `\u00A0${payload.unit.trim()}` : ''
  if (payload.resultAs === 'fraction') {
    const fraction = asFraction(value)
    if (fraction) {
      const { top, bottom } = fraction
      const sign = top < 0 ? '−' : ''
      return { text: `${bottom === 1 ? formatNumber(top) : `${sign}{${Math.abs(top)}}/{${bottom}}`}${unit}`, exact: true }
    }
  }
  const decimals = payload.decimals ?? 2
  const exact = Math.abs(Number(value.toFixed(decimals)) - value) < 1e-9 * Math.max(1, Math.abs(value))
  return { text: `${exact ? '' : '≈\u00A0'}${formatNumber(value, decimals)}${unit}`, exact }
}

/** How many draws to try for a set with a result that needs no rounding. */
const TRIES = 400

function drawNumbers(payload: CalculationPayload, seed: string, not?: string): Record<string, number> | null {
  const variables = payload.variables ?? []
  const random = seededRandom(hashSeed(seed))
  // From the best kind of result to the merely usable one.
  const found: (Record<string, number> | undefined)[] = [undefined, undefined, undefined, undefined]
  const positive = variables.every((variable) => variable.min >= 0)
  for (let i = 0; i < TRIES && !found[0]; i += 1) {
    const values: Record<string, number> = {}
    for (const { name, min, max, step } of variables) {
      const count = Math.floor((max - min) / step + 1e-9) + 1
      const value = min + Math.floor(random() * count) * step
      values[name] = Number(value.toFixed(Math.max(decimalsOf(min), decimalsOf(step))))
    }
    const result = evaluate(payload.formula ?? '', values)
    if (result === null) continue
    const nice = formatResult(payload, result).exact && (!positive || result >= 0)
    // Another set than on the other paper matters more than a round result.
    const rank = (JSON.stringify(values) === not ? 2 : 0) + (nice ? 0 : 1)
    found[rank] ??= values
  }
  return found.find(Boolean) ?? null
}

/** The numbers of one variant; paper B gets others than paper A whenever the ranges allow it. */
export function numbersFor(payload: CalculationPayload, variant: 'A' | 'B'): Record<string, number> | null {
  const seed = `${payload.prompt}|${payload.formula ?? ''}|${payload.seed ?? 0}`
  const a = drawNumbers(payload, `${seed}|A`)
  return variant === 'A' || !a ? a : drawNumbers(payload, `${seed}|B`, JSON.stringify(a))
}

/**
 * The question as printed: numbers in their places and the computed result as
 * the answer. The result holds no places any more, so calling it again
 * changes nothing. Every other question comes back untouched.
 */
export function withNumbers<Q extends QuestionContent>(question: Q, variant: 'A' | 'B'): Q {
  if (question.type !== 'calculation' || !question.payload.variables?.length) return question
  const values = numbersFor(question.payload, variant)
  if (!values) return question
  const result = evaluate(question.payload.formula ?? '', values)
  const fill = (text: string) =>
    raisePowers(text.replace(PLACE, (whole, name: string) => (name in values ? formatNumber(values[name] as number) : whole)))
  return {
    ...question,
    payload: {
      ...question.payload,
      prompt: fill(question.payload.prompt),
      answer: result === null ? question.payload.answer : formatResult(question.payload, result).text,
      variables: undefined,
      formula: undefined,
    },
    ...(question.explanation ? { explanation: fill(question.explanation) } : {}),
  }
}

/** The same problem with other numbers, for a make-up test or practice; `null` when the ranges allow no other. */
export function renumbered<Q extends QuestionContent>(question: Q, seed: string): Q | null {
  if (question.type !== 'calculation' || !hasChangingNumbers(question)) return null
  const payload = question.payload
  const known = (['A', 'B'] as const).map((variant) => JSON.stringify(numbersFor(payload, variant)))
  for (let i = 0; i < 20; i += 1) {
    const next = { ...payload, seed: hashSeed(`${seed}|${i}`) % 1_000_000_000 }
    if (!known.includes(JSON.stringify(numbersFor(next, 'A')))) return { ...question, payload: next }
  }
  return null
}

export type CalculationProblem = 'formula' | 'unknownName' | 'unusedPlace' | 'range' | 'noResult'

/** What stops a calculation from being printed; `detail` names the place or the variable. */
export function calculationProblem(payload: CalculationPayload): { problem: CalculationProblem; detail?: string } | null {
  const variables = payload.variables ?? []
  if (variables.length === 0) {
    return payload.formula && evaluate(payload.formula) === null ? { problem: 'formula' } : null
  }
  const known = new Set(variables.map((variable) => variable.name))
  const places = placesIn(payload.prompt)
  const missing = [...places, ...expressionNames(payload.formula ?? '')].find((name) => !known.has(name))
  if (missing) return { problem: 'unknownName', detail: missing }
  const unused = variables.find((variable) => !places.includes(variable.name))
  if (unused) return { problem: 'unusedPlace', detail: unused.name }
  const wrong = variables.find(({ min, max, step }) => min > max || step <= 0)
  if (wrong) return { problem: 'range', detail: wrong.name }
  const tried = Object.fromEntries(variables.map((variable, i) => [variable.name, 7.3 + i * 1.7]))
  if (evaluate(payload.formula ?? '', tried) === null && !numbersFor(payload, 'A')) return { problem: 'formula' }
  return numbersFor(payload, 'A') ? null : { problem: 'noResult' }
}
