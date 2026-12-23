import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { duplicateCheck, onlyAiTypes } from '../src/ai/generate'
import { buildSystemPrompt } from '../src/ai/prompts/questions'
import { buildWorksheetSystemPrompt, worksheetQuestionTypes } from '../src/ai/prompts/worksheet'
import { AI_QUESTION_TYPES, aiQuestionSchema, calculationPayloadSchema, subjectProfile, tidyPayload } from '../src/schema'
import { makeQuestion } from './fixtures'

describe('what a subject needs, from its name', () => {
  it.each([
    ['Anglický jazyk', 'en'], ['ANGLIČTINA', 'en'], ['AJ', 'en'], ['Konverzace v angličtině', 'en'],
    ['Německý jazyk', 'de'], ['NJ', 'de'], ['Francouzština', 'fr'], ['Španělský jazyk', 'es'], ['Ruština', 'ru'],
  ])('%s is a language', (name, language) => expect(subjectProfile(name)).toEqual({ kind: 'language', language }))

  it.each([
    ['Matematika', 'math'], ['M', 'math'], ['Geometrie', 'math'], ['FYZIKA', 'science'], ['Chemie', 'science'],
    ['Český jazyk', 'general'], ['Dějepis', 'general'], ['Dějiny Francie', 'general'], ['PŘÍRODOPIS', 'general'],
    ['Hudební výchova', 'general'], ['Zeměpis', 'general'], ['Mediální výchova', 'general'], ['Informatika', 'general'],
    ['Finanční gramotnost', 'general'], ['', 'general'], [null, 'general'],
  ])('%s is %s', (name, kind) => expect(subjectProfile(name).kind).toBe(kind))
})

describe('generation by subject', () => {
  it('calculations come only where the subject has them, in mathematics every other question', () => {
    const all = [...AI_QUESTION_TYPES]
    expect(onlyAiTypes(all, 'Dějepis')).not.toContain('calculation')
    expect(onlyAiTypes(all, 'Fyzika').filter((type) => type === 'calculation')).toHaveLength(1)
    expect(onlyAiTypes(all, 'Matematika').slice(0, 4)).toEqual(['calculation', 'single_choice', 'calculation', 'open'])
    expect(onlyAiTypes(['calculation'], 'Dějepis')).toEqual(['calculation'])
    expect(worksheetQuestionTypes('Matematika')).toContain('calculation')
    expect(worksheetQuestionTypes('Dějepis')).not.toContain('calculation')
  })

  it('a general subject keeps to the material, a language is asked in that language', () => {
    expect(buildSystemPrompt('8. ročník', [], 'Dějepis')).toBe(buildSystemPrompt('8. ročník'))
    const german = buildSystemPrompt('8. ročník', [], 'Německý jazyk')
    expect(german).toContain('piš německy')
    expect(german).not.toContain('Vycházej výhradně z dodaného materiálu')
    expect(buildSystemPrompt('8. ročník', [], 'Fyzika')).toContain('LaTeX nepoužívej')
    expect(buildWorksheetSystemPrompt(null, 'Angličtina')).toContain('anglicky')
  })

  it('the model gets a calculation without ranges of numbers', () => {
    const json = JSON.stringify(z.toJSONSchema(aiQuestionSchema(AI_QUESTION_TYPES), { io: 'input' }))
    expect(json).toContain('"calculation"')
    expect(json).not.toContain('"variables"')
  })

  it('examples with the same words and other numbers or signs are not repeats', () => {
    const example = (prompt: string) =>
      makeQuestion({ type: 'calculation', payload: calculationPayloadSchema.parse({ prompt, answer: '7' }) })
    const repeats = duplicateCheck(['Vypočítej 1 + 1. → 2'])
    expect(['Vypočítej 1 + 1.', 'Vypočítej 3 + 4.', 'Vypočítej 3 · 4.', 'Vypočítej 3+4.'].map((p) => repeats(example(p)))).toEqual([
      true, false, false, true,
    ])
  })
})

describe('a calculation from the form', () => {
  it('numbers follow the places in the prompt and the result is computed', () => {
    const tidy = tidyPayload('calculation', {
      prompt: 'Kolik je [a] · 2?', lines: 4, formula: 'a * 2', unit: '', answer: '',
      variables: [{ name: 'a', min: 3, max: 3, step: 1 }, { name: 'b', min: 1, max: 2, step: 1 }],
    })
    expect(tidy).toMatchObject({ answer: '6', variables: [{ name: 'a', min: 3, max: 3, step: 1 }] })
    expect(tidy).not.toHaveProperty('unit')
  })

  it('without changing numbers it is a prompt and an answer', () => {
    const tidy = tidyPayload('calculation', {
      prompt: 'Kolik je 2 + 2?', lines: 4, answer: '4', formula: 'a * 2', variables: [{ name: 'a', min: 3, max: 3, step: 1 }],
    })
    expect(tidy).toEqual({ prompt: 'Kolik je 2 + 2?', lines: 4, answer: '4' })
  })
})
