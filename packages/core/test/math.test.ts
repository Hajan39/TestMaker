import { describe, expect, it } from 'vitest'
import {
  calculationProblem, evaluate, formatNumber, numbersFor, normalizeMath, parseMath, plainMath, placesIn, renumbered, withNumbers,
} from '../src/math'
import { pickReplacements } from '../src/compose'
import {
  calculationPayloadSchema, normalizeGeneratedQuestion, questionContentSchema, snapshotDiffersFromQuestion, toQuestionSnapshot,
  validateQuestionContent, type CalculationPayload,
} from '../src/schema'
import { makeQuestion } from './fixtures'

const calculation = (payload: Partial<CalculationPayload>) =>
  makeQuestion({
    type: 'calculation',
    payload: calculationPayloadSchema.parse({ prompt: 'Vypočítej.', answer: '?', ...payload }),
  })

describe('fractions and roots in text', () => {
  it('are found also inside each other, the rest stays text', () => {
    expect(parseMath('Kolik je {1}/{2} + √{{1}/{4}}?')).toEqual([
      { kind: 'text', text: 'Kolik je ' },
      { kind: 'fraction', top: [{ kind: 'text', text: '1' }], bottom: [{ kind: 'text', text: '2' }] },
      { kind: 'text', text: ' + ' },
      {
        kind: 'root', sign: '√',
        body: [{ kind: 'fraction', top: [{ kind: 'text', text: '1' }], bottom: [{ kind: 'text', text: '4' }] }],
      },
      { kind: 'text', text: '?' },
    ])
  })

  it('unfinished notation and ordinary braces stay as typed', () => {
    for (const text of ['množina {1; 2}', '{1}/{2', '{}/{2}', '√16', 'a/b', '√{}']) {
      expect(plainMath(text)).toBe(text)
      expect(parseMath(text)).toEqual([{ kind: 'text', text }])
    }
  })

  it('read on one line in lists', () => {
    expect(plainMath('{1}/{2} a {x + 1}/{3} a √{a² + b²}')).toBe('1/2 a (x + 1)/3 a √(a² + b²)')
  })
})

describe('formulas from a model', () => {
  it.each([
    ['Kolik je $\\frac{1}{2} + \\frac{3}{4}$?', 'Kolik je {1}/{2} + {3}/{4}?'],
    ['$\\sqrt{16} \\leq 5$', '√{16} ≤ 5'],
    ['H_2O, CO_{2}, v_0', 'H₂O, CO₂, v₀'],
    ['$10^{-3}$ m, x^2, 25^\\circ C', '10⁻³ m, x², 25° C'],
    ['\\rho = \\frac{m}{V}', 'ρ = {m}/{V}'],
    ['$a \\cdot b$', 'a · b'],
  ])('%s', (input, output) => expect(normalizeMath(input)).toBe(output))

  it('leaves blanks and prices alone', () => {
    for (const text of ['Voda je ___ a led ___.', 'Stojí 5 $ a 10 $.', 'soubor_a', '_____']) expect(normalizeMath(text)).toBe(text)
  })

  it('are cleaned in a generated question, not in its quote', () => {
    const question = normalizeGeneratedQuestion(
      questionContentSchema.parse({
        type: 'short_answer',
        payload: { prompt: 'Zapiš $\\frac{1}{2}$ desetinným číslem.', answer: '0,5' },
        evidence: { fileName: 'a.pdf', quote: '\\frac{1}{2}' },
      }),
    )
    expect(question.payload.prompt).toBe('Zapiš {1}/{2} desetinným číslem.')
    expect(question.evidence?.quote).toBe('\\frac{1}{2}')
  })
})

describe('arithmetic', () => {
  it.each([
    ['2 + 3 * 4', 14], ['(2 + 3) · 4', 20], ['10 : 4', 2.5], ['2^3^2', 512], ['-2^2', -4], ['3,5 * 2', 7],
    ['√(3² + 4²)', 5], ['sqrt(9) − 1', 2],
  ])('%s = %d', (text, value) => expect(evaluate(text)).toBeCloseTo(value))

  it('refuses nonsense, division by zero and anything that is not arithmetic', () => {
    for (const text of ['', '2 +', '2 3', '2a', '(1', '1 / 0', 'constructor', 'alert(1)', '√(0 - 1)', '1;2']) {
      expect(evaluate(text, { a: 1 })).toBeNull()
    }
  })
})

describe('different numbers on every paper', () => {
  const trip = () =>
    calculation({
      prompt: 'Auto jede [t] h rychlostí [v] km/h. Jakou dráhu ujede?',
      variables: [{ name: 't', min: 2, max: 5, step: 0.5 }, { name: 'v', min: 40, max: 90, step: 10 }],
      formula: 't * v',
      unit: 'km',
    })

  it('fills the prompt and computes the answer, the same every time', () => {
    const question = trip()
    const a = withNumbers(question, 'A')
    const b = withNumbers(question, 'B')
    expect(withNumbers(question, 'A')).toEqual(a)
    expect(withNumbers(a, 'B')).toEqual(a)
    expect(a.payload.prompt).not.toBe(b.payload.prompt)
    for (const [printed, variant] of [[a, 'A'], [b, 'B']] as const) {
      const { t, v } = numbersFor(question.payload as CalculationPayload, variant)!
      expect(printed.payload.prompt).toBe(`Auto jede ${formatNumber(t!)} h rychlostí ${v} km/h. Jakou dráhu ujede?`)
      expect((printed.payload as CalculationPayload).answer).toBe(`${t! * v!}\u00A0km`)
    }
  })

  it('prefers results without rounding and without a minus', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const answer = (withNumbers(
        calculation({
          prompt: '[a] : [b] − [c]', formula: 'a / b - c', decimals: 0, seed,
          variables: ['a', 'b', 'c'].map((name) => ({ name, min: 1, max: 60, step: 1 })),
        }),
        'A',
      ).payload as CalculationPayload).answer
      expect(answer).toMatch(/^\d+$/)
    }
  })

  it('writes a result as a fraction in lowest terms', () => {
    const { answer } = withNumbers(
      calculation({
        prompt: '{[a]}/{4} + {1}/{4}', formula: 'a / 4 + 1 / 4', resultAs: 'fraction',
        variables: [{ name: 'a', min: 1, max: 1, step: 1 }],
      }),
      'A',
    ).payload as CalculationPayload
    expect(answer).toBe('{1}/{2}')
  })

  it('says what is wrong with a problem', () => {
    const base = { prompt: '[a] + 1', formula: 'a + 1', variables: [{ name: 'a', min: 1, max: 5, step: 1 }] }
    const problem = (change: Partial<CalculationPayload>) =>
      calculationProblem(calculationPayloadSchema.parse({ answer: '?', ...base, ...change }))
    expect(problem({})).toBeNull()
    expect(problem({ formula: 'a + b' })).toEqual({ problem: 'unknownName', detail: 'b' })
    expect(problem({ formula: '2a' })).toEqual({ problem: 'formula' })
    expect(problem({ prompt: 'x' })).toEqual({ problem: 'unusedPlace', detail: 'a' })
    expect(problem({ variables: [{ name: 'a', min: 5, max: 1, step: 1 }] })).toEqual({ problem: 'range', detail: 'a' })
    expect(problem({ formula: 'a / (a - a)' })).toMatchObject({ problem: expect.stringMatching(/formula|noResult/) })
    expect(validateQuestionContent(calculation({ ...base, formula: 'a + b' }))[0]).toContain('„b“')
  })

  it('a make-up test gets the same problem with other numbers', () => {
    const question = trip()
    const [again] = pickReplacements([question], [], { seed: 'x', renumber: true })
    expect(again!.id).toBe(question.id)
    expect(snapshotDiffersFromQuestion(toQuestionSnapshot(again!), question)).toBe(false)
    const printed = (['A', 'B'] as const).map((variant) => withNumbers(question, variant).payload.prompt)
    expect(printed).not.toContain(withNumbers(again!, 'A').payload.prompt)
    expect(pickReplacements([question], [], { seed: 'x' })).toEqual([null])
    // One possible set of numbers leaves nothing to change.
    expect(renumbered(calculation({ prompt: '[a]', formula: 'a', variables: [{ name: 'a', min: 1, max: 1, step: 1 }] }), 'x')).toBeNull()
  })

  it('a result from the model is replaced by the computed one', () => {
    const question = normalizeGeneratedQuestion(calculation({ prompt: 'Kolik je 12 · 12?', formula: '12 * 12', unit: 'cm²', answer: '146 cm²' }))
    expect((question.payload as CalculationPayload).answer).toBe('144\u00A0cm²')
  })

  it('finds places in reading order', () => expect(placesIn('[b] a [a], pak [b] a [1]')).toEqual(['b', 'a']))
})
