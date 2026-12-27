import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuestionContent } from '@testmaker/core/schema'
import type { generateQuestions, interpretTestEdit } from '@testmaker/core/ai'

/** Proposing changes to a test. Only the model call itself is faked. */

const model = vi.hoisted(() => ({
  plan: null as unknown,
  /** Answers one generation call; throwing stands for provider trouble. */
  write: (() => []) as (prompt: string) => unknown[],
  prompts: [] as string[],
}))

vi.mock('@testmaker/core/ai', async (importOriginal) => {
  const original = await importOriginal<typeof import('@testmaker/core/ai')>()
  const models = [{ provider: 'google' as const, model: 'podvrzeny' }]
  return {
    ...original,
    isAiConfigured: () => true,
    interpretTestEdit: ((request, options) =>
      original.interpretTestEdit(request, {
        ...options,
        models,
        callModel: async ({ prompt }) => {
          model.prompts.push(prompt)
          return model.plan
        },
      })) satisfies typeof interpretTestEdit,
    generateQuestions: ((request, options) =>
      original.generateQuestions(request, {
        ...options,
        models,
        callModel: async ({ prompt }) => {
          model.prompts.push(prompt)
          return { questions: model.write(prompt) as QuestionContent[] }
        },
      })) satisfies typeof generateQuestions,
  }
})

const { POST } = await import('@/app/api/asistent/uprava/route')
const { db, grades, materials, questions, rateLimits, schools, subjects, testItems, tests, topics } = await import('@/db')
const { recomputeTopicContent } = await import('@/lib/duplicates')
const { jsonReq, seedMaterial, seedQuestion, seedTopic } = await import('./helpers')
const { TEST_SCHOOL_ID } = await import('./setup')

const EMPTY = { isEditRequest: true, remove: [], replace: [], add: [], grade: null, instruction: null }
const REPLACE = { question: 1, keepFact: true, type: null, difficulty: null }
const FACTS = ['Sokol loví za letu', 'Kos zpívá brzy ráno', 'Labuť plave na rybníce', 'Tučňák nelétá vůbec']
const STUDY = `${FACTS.join('. ')}. ${'Ptáci jsou teplokrevní obratlovci s peřím a křídly. '.repeat(20)}`
const short = (fact: string): QuestionContent => ({
  type: 'short_answer', blocks: [], points: 1, difficulty: 2,
  payload: { prompt: `${fact.split(' ')[0]}: co o něm víme?`, answer: fact.split(' ').slice(1).join(' '), acceptedAnswers: [] },
  evidence: { fileName: 'ptaci.txt', quote: fact },
})
const choice = (fact: string): QuestionContent => ({
  ...short(fact), type: 'single_choice',
  payload: { prompt: `Co dělá ${fact.split(' ')[0]}?`, options: [fact.split(' ').slice(1).join(' '), 'spí v jeskyni', 'staví hráz'], correctIndex: 0 },
}) as QuestionContent

interface Event {
  type: string
  message: string
  changes: { kind: string; index?: number; question?: { id: string; type: string; difficulty: number }; needsCheck?: boolean }[]
  skipped: number
  reason: string | null
}
async function propose(questionIds: (string | null)[], text = 'uprav to'): Promise<Event> {
  const response = await POST(jsonReq('/api/asistent/uprava', 'POST', { text, questionIds }))
  expect(response.status).toBe(200)
  const lines = (await response.text()).trim().split('\n')
  return JSON.parse(lines.at(-1)!) as Event
}

/** A topic with material and three questions of its own. */
async function seed() {
  const { topicId } = await seedTopic({ topic: 'Ptáci' })
  await seedMaterial(topicId, { fileName: 'ptaci.txt', text: STUDY })
  await recomputeTopicContent({ schoolId: TEST_SCHOOL_ID } as never, topicId)
  const ids: string[] = []
  for (const prompt of ['Co je pero?', 'Kolik má pták křídel?', 'Kde hnízdí čáp?']) ids.push(await seedQuestion(topicId, { prompt, difficulty: 2 }))
  return { topicId, ids }
}

beforeEach(async () => {
  await db.delete(tests)
  await db.delete(questions)
  await db.delete(subjects)
  await db.delete(rateLimits)
  model.prompts = []
  model.write = () => []
})

describe('proposing changes', () => {
  it('removes without a single generation call', async () => {
    const { ids } = await seed()
    model.plan = { ...EMPTY, remove: [3, 1] }
    expect(await propose(ids)).toMatchObject({
      type: 'done', skipped: 0, changes: [{ kind: 'remove', index: 0 }, { kind: 'remove', index: 2 }],
    })
    expect(model.prompts).toHaveLength(1)
    expect(model.prompts[0]).toContain('2. ')
    expect(model.prompts[0]).toContain('Kolik má pták křídel?')
  })

  it('changes the difficulty of one question; the original stays untouched', async () => {
    const { ids } = await seed()
    const before = await db.select().from(questions).where(eq(questions.id, ids[2]!))
    model.plan = { ...EMPTY, replace: [{ ...REPLACE, question: 3, difficulty: 'hard' }], instruction: 'těžší' }
    model.write = () => [{ ...choice(FACTS[0]!), difficulty: 1 }]
    const done = await propose(ids, 'otázka 3 je moc lehká')
    expect(done.changes).toMatchObject([{ kind: 'replace', index: 2, needsCheck: false, question: { type: 'single_choice', difficulty: 3 } }])
    expect(await db.select().from(questions).where(eq(questions.id, ids[2]!))).toEqual(before)
    const [fresh] = await db.select().from(questions).where(eq(questions.id, done.changes[0]!.question!.id))
    expect(fresh).toMatchObject({ variantOf: ids[2], status: 'approved', sourceFile: 'ptaci.txt' })
  })

  it('takes added questions from the bank first and never one already in the test', async () => {
    const { topicId, ids } = await seed()
    const ready = await seedQuestion(topicId, { prompt: 'Čím krmí kos mláďata?' })
    model.plan = { ...EMPTY, add: [{ count: 2, type: 'single_choice', difficulty: null }] }
    model.write = () => [choice(FACTS[1]!)]
    const done = await propose(ids)
    expect(done.changes).toHaveLength(2)
    expect(done.changes[0]).toMatchObject({ kind: 'add', question: { id: ready } })
    expect(done.changes.map((change) => change.question!.id)).not.toEqual(expect.arrayContaining([ids[0]]))
    // One reading, one generation for the only one missing.
    expect(model.prompts).toHaveLength(2)
  })

  it('a wish about the content is written anew, for the class the teacher named', async () => {
    const { topicId, ids } = await seed()
    await seedQuestion(topicId, { prompt: 'Čím krmí kos mláďata?' })
    model.plan = { ...EMPTY, add: [{ count: 1, type: null, difficulty: null }], instruction: 'na porozumění', grade: 4 }
    model.write = () => [short(FACTS[1]!)]
    expect((await propose(ids)).changes).toMatchObject([{ kind: 'add', question: { type: 'short_answer' } }])
    expect(model.prompts[1]).toContain('na porozumění')
    expect(model.prompts[1]).toContain('4. ročník')
  })

  it('an invalid or unsupported question never gets into the proposal', async () => {
    const { ids } = await seed()
    const count = (await db.select().from(questions)).length
    model.plan = { ...EMPTY, remove: [1], replace: [{ ...REPLACE, question: 2 }] }
    // The answer's quote is not in the material.
    model.write = () => [{ ...choice(FACTS[0]!), evidence: { fileName: 'ptaci.txt', quote: 'Tohle v materiálu vůbec není napsané' } }]
    expect(await propose(ids)).toMatchObject({ type: 'done', skipped: 1, changes: [{ kind: 'remove', index: 0 }] })
    expect(await db.select().from(questions)).toHaveLength(count)
  })

  it('a question of another type than asked for is not passed off as the right one', async () => {
    const { ids } = await seed()
    model.plan = { ...EMPTY, add: [{ count: 1, type: 'ordering', difficulty: null }] }
    model.write = () => [short(FACTS[2]!)]
    expect(await propose(ids)).toMatchObject({ type: 'error', message: expect.stringContaining('beze změny') })
  })

  it('keeps what was ready when the model runs out midway, and says why', async () => {
    const { ids } = await seed()
    let calls = 0
    model.plan = { ...EMPTY, replace: [REPLACE, { ...REPLACE, question: 2 }, { ...REPLACE, question: 3 }], instruction: 'jinak' }
    model.write = () => {
      calls += 1
      if (calls > 1) throw new Error('quota exceeded')
      return [choice(FACTS[0]!)]
    }
    const done = await propose(ids)
    expect(done).toMatchObject({ type: 'done', skipped: 2, changes: [{ kind: 'replace', index: 0 }] })
    expect(done.reason).toBeTruthy()
    // After the first failure it stops asking.
    expect(calls).toBeLessThanOrEqual(2)
  })

  it('a test with nothing usable or a wish it cannot do ends with advice, not a proposal', async () => {
    const { ids } = await seed()
    model.plan = { ...EMPTY, isEditRequest: false }
    expect(await propose(ids)).toMatchObject({ type: 'error', message: expect.stringContaining('odebrat') })
    expect(await propose([null, 'neexistuje'])).toMatchObject({ type: 'error' })
  })

  it('a topic without materials says so', async () => {
    const { topicId, ids } = await seed()
    await db.delete(materials).where(eq(materials.topicId, topicId))
    await recomputeTopicContent({ schoolId: TEST_SCHOOL_ID } as never, topicId)
    model.plan = { ...EMPTY, replace: [REPLACE] }
    expect(await propose(ids)).toMatchObject({ type: 'error', message: expect.stringContaining('materiály') })
  })

  it("another school's questions are neither sent to the model nor changed", async () => {
    const { ids } = await seed()
    await db.insert(schools).values({ id: 'cizi-skola', name: 'Cizí', slug: 'cizi-skola' }).onConflictDoNothing()
    await db.insert(subjects).values({ id: 'cizi-p', schoolId: 'cizi-skola', name: 'X' })
    await db.insert(grades).values({ id: 'cizi-g', schoolId: 'cizi-skola', subjectId: 'cizi-p', name: '1' })
    await db.insert(topics).values({ id: 'cizi-t', schoolId: 'cizi-skola', gradeId: 'cizi-g', name: 'Tajné' })
    const foreign = await seedQuestion('cizi-t', { prompt: 'Tajná otázka?' })
    await db.update(questions).set({ schoolId: 'cizi-skola' }).where(eq(questions.id, foreign))
    model.plan = { ...EMPTY, replace: [{ ...REPLACE, question: 2 }] }
    model.write = () => [choice(FACTS[0]!)]
    await propose([ids[0]!, foreign])
    expect(model.prompts.join()).not.toContain('Tajn')
  })

  it('never writes to any test', async () => {
    const { ids } = await seed()
    model.plan = { ...EMPTY, remove: [1], replace: [{ ...REPLACE, question: 2 }], add: [{ count: 1, type: null, difficulty: null }] }
    model.write = () => [choice(FACTS[0]!)]
    await propose(ids)
    expect(await db.select().from(tests)).toEqual([])
    expect(await db.select().from(testItems)).toEqual([])
  })

  it('refuses an empty or endless request', async () => {
    for (const body of [{ text: ' ', questionIds: ['a'] }, { text: 'x'.repeat(1001), questionIds: ['a'] }, { text: 'x', questionIds: [] }]) {
      expect((await POST(jsonReq('/api/asistent/uprava', 'POST', body))).status).toBe(400)
    }
  })
})
