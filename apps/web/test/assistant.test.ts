import { and, eq, like } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuestionContent } from '@testmaker/core/schema'
import type { generateQuestions, interpretTestBrief, writeStudyText } from '@testmaker/core/ai'

/**
 * The assistant on the overview page. Core functions run for real, only the
 * model call itself is faked: `model.brief` answers the reading of the
 * request, `model.questions` the generation, `model.text` the study text.
 */

const model = vi.hoisted(() => ({
  configured: true,
  brief: null as unknown,
  questions: null as null | ((prompt: string) => QuestionContent[]),
  text: '',
  error: null as Error | null,
  /** Calls by what they were for. */
  calls: [] as string[],
  prompts: [] as string[],
  /** Awaited before the generation answers. */
  gate: Promise.resolve() as Promise<void>,
}))

vi.mock('@testmaker/core/ai', async (importOriginal) => {
  const original = await importOriginal<typeof import('@testmaker/core/ai')>()
  const models = [{ provider: 'google' as const, model: 'podvrzeny' }]
  const called = (what: string, { prompt, signal }: { prompt: string; signal?: AbortSignal }) => {
    if (signal?.aborted) throw signal.reason
    model.calls.push(what)
    model.prompts.push(prompt)
    if (model.error) throw model.error
  }
  return {
    ...original,
    isAiConfigured: () => model.configured,
    interpretTestBrief: ((request, options) =>
      original.interpretTestBrief(request, {
        ...options,
        models,
        callModel: async (input) => {
          called('brief', input)
          return model.brief
        },
      })) satisfies typeof interpretTestBrief,
    writeStudyText: ((request, options) =>
      original.writeStudyText(request, {
        ...options,
        models,
        callModel: async (input) => {
          called('text', input)
          return { text: model.text }
        },
      })) satisfies typeof writeStudyText,
    generateQuestions: ((request, options) =>
      original.generateQuestions(request, {
        ...options,
        models,
        callModel: async (input) => {
          await model.gate
          called('questions', input)
          return { questions: model.questions?.(input.prompt) ?? [] }
        },
      })) satisfies typeof generateQuestions,
  }
})

const { POST: readBrief } = await import('@/app/api/asistent/zadani/route')
const { POST: saveMaterials } = await import('@/app/api/materials/route')
const { POST: makeTest } = await import('@/app/api/asistent/test/route')
const { aiCalls, auditLog, db, materials, questions, rateLimits, schools, subjects, grades, topics, testItems, tests } =
  await import('@/db')
const { createTestFromPlan, readRequest } = await import('@/lib/assistant')
const { lackingTopics } = await import('@/lib/assistantPlan')
const { loadOverview } = await import('@/lib/overview')
const { recomputeTopicContent } = await import('@/lib/duplicates')
const { ACCOUNT, jsonReq, seedAccount, seedMaterial, seedQuestion, seedTemplate, seedTopic } = await import('./helpers')
const { emptyHeader } = await import('@/components/test-builder/defaults')
const { TEST_SCHOOL_ID } = await import('./setup')

const BRIEF = {
  isTestRequest: true,
  topics: [] as number[],
  useAllTopics: false,
  grade: null as number | null,
  topicName: null as string | null,
  focus: null as string | null,
  count: null as number | null,
  difficulty: null as string | null,
  types: [] as string[],
  twoVariants: null as boolean | null,
  likeTest: false,
  tests: [] as number[],
}
const SETTINGS = { count: 2, difficulty: 'mix' as const, types: [], focus: '', variants: 1 as const, likeTestId: null }
const plan = (fields: object) => ({ createKey: `klic-${++keys}-dostatecne-dlouhy`, settings: SETTINGS, topicIds: [], newTopic: null, writeText: false, materialIds: [], ...fields })
let keys = 0

const FACTS = ['Sokol loví za letu', 'Kos zpívá brzy ráno', 'Labuť plave na rybníce', 'Tučňák nelétá vůbec', 'Čáp hnízdí na komíně']
const STUDY = `${FACTS.join('. ')}. ${'Ptáci jsou teplokrevní obratlovci s peřím a křídly. '.repeat(20)}`
/** Different valid questions, one per fact. */
const written = (from = 0): QuestionContent[] =>
  FACTS.slice(from).map((fact, index) => ({
    type: 'short_answer',
    blocks: [],
    points: 1,
    difficulty: 2,
    payload: { prompt: `${fact.split(' ')[0]}: co o něm víme (${index + from})?`, answer: fact.split(' ').slice(1).join(' '), acceptedAnswers: [] },
    evidence: { fileName: 'ptaci.txt', quote: fact },
  }))

async function events(response: Response) {
  const text = await response.text()
  return text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { type: string; testId: string; message: string; count: number; written: number })
}
const make = async (body: object) => {
  return (await events(await makeTest(jsonReq('/api/asistent/test', 'POST', body)))).at(-1)!
}
const read = (text: string) => readBrief(jsonReq('/api/asistent/zadani', 'POST', { text }))

beforeEach(async () => {
  // Topics are numbered across the whole library; each test starts with its own.
  await db.delete(tests)
  await db.delete(questions)
  await db.delete(subjects)
  await db.delete(rateLimits)
  await db.delete(aiCalls)
  model.configured = true
  model.brief = BRIEF
  model.questions = () => written()
  model.text = STUDY
  model.error = null
  model.calls = []
  model.prompts = []
  model.gate = Promise.resolve()
  await seedTemplate()
})

describe('reading the request', () => {
  it('finds the topic and tells what is ready for it', async () => {
    const { topicId } = await seedTopic({ subject: 'Přírodopis', grade: '7. ročník', topic: 'Ptáci' })
    await seedQuestion(topicId)
    await seedQuestion(topicId, { status: 'rejected' })
    model.brief = { ...BRIEF, topics: [1], topicName: 'Ptáci', count: 3, focus: 'dravci' }

    const response = await read('Vytvoř test se třemi otázkami na ptáky, zaměř se na dravce.')
    expect(await response.json()).toMatchObject({
      status: 'ok',
      choose: false,
      newTopic: null,
      settings: { count: 3, focus: 'dravci', difficulty: 'mix', variants: 1 },
      topics: [{ id: topicId, label: 'Přírodopis · 7. ročník · Ptáci', available: 1, hasText: false }],
    })
    expect(model.prompts[0]).toContain('1. Přírodopis · 7. ročník · Ptáci')
    const [call] = await db.select().from(aiCalls)
    expect(call?.task).toBe('asistent')
  })

  it('lets the teacher choose when several topics match', async () => {
    await seedTopic({ topic: 'Ptáci' })
    await seedTopic({ topic: 'Ptáci u vody' })
    model.brief = { ...BRIEF, topics: [1, 2], topicName: 'Ptáci' }
    const body = await (await read('test na ptáky')).json()
    expect(body).toMatchObject({ status: 'ok', choose: true, newTopic: { name: 'Ptáci', gradeId: null } })
    expect(body.topics).toHaveLength(2)
  })

  it('offers a new topic when the library has none', async () => {
    const { gradeId } = await seedTopic({ topic: 'Savci' })
    model.brief = { ...BRIEF, topicName: 'Ptáci', grade: 1 }
    expect(await (await read('test na ptáky')).json()).toMatchObject({
      topics: [],
      choose: false,
      newTopic: { name: 'Ptáci', gradeId },
    })
  })

  it('says when the request makes no sense as a test', async () => {
    model.brief = { ...BRIEF, isTestRequest: false }
    expect(await (await read('ahoj')).json()).toEqual({ status: 'unclear' })
  })

  it('offers the model only topics of the own school', async () => {
    await seedTopic({ topic: 'Moje téma' })
    const own = await seedAccount()
    await db.insert(schools).values({ id: 'cizi', name: 'Cizí', slug: 'cizi' }).onConflictDoNothing()
    await expect(readRequest({ ...own, schoolId: 'cizi' }, 'test')).resolves.toEqual({ status: 'unclear' })
    expect(model.prompts[0]).not.toContain('Moje téma')
  })

  it('refuses an empty and an overlong request without calling the model', async () => {
    for (const text of ['   ', 'x'.repeat(1001)]) expect((await read(text)).status).toBe(400)
    expect(model.calls).toEqual([])
  })

  it('turns a broken answer, an exhausted quota and a provider failure into a Czech message', async () => {
    model.brief = { nesmysl: true }
    const broken = await read('test na ptáky')
    expect(broken.status).toBe(502)
    expect((await broken.json()).error).toContain('AI zadání nepřečetla správně')

    model.error = Object.assign(new Error('RESOURCE_EXHAUSTED'), { statusCode: 429 })
    const quota = await read('test na ptáky')
    expect(quota.status).toBe(502)
    expect((await quota.json()).error).not.toContain('RESOURCE_EXHAUSTED')

    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, 'asistent-chyba')).limit(1)
    expect(entry).toBeDefined()
    // What the teacher wrote stays out of the records.
    expect(JSON.stringify(await db.select().from(auditLog))).not.toContain('test na ptáky')
  })

  it('without a model says generation is off', async () => {
    model.configured = false
    expect((await read('test na ptáky')).status).toBe(503)
    expect((await makeTest(jsonReq('/api/asistent/test', 'POST', plan({ topicIds: ['x'] })))).status).toBe(503)
  })
})

describe('a test like an earlier one', () => {
  /** A saved test with questions about one topic. */
  async function earlier(title: string, day: number, options: { ownerId?: string; topic?: string; variants?: number } = {}) {
    const { topicId, gradeId } = await seedTopic({ topic: options.topic ?? 'Savci' })
    const ids = [await seedQuestion(topicId, { prompt: 'Čím dýchá delfín?', difficulty: 3 }), await seedQuestion(topicId, { prompt: 'Co žere vydra?', difficulty: 3 })]
    const id = `test-${title}`
    const at = new Date(Date.UTC(2026, 0, day)).toISOString()
    await db.insert(tests).values({
      id, schoolId: TEST_SCHOOL_ID, ownerId: options.ownerId ?? ACCOUNT.userId, title, templateId: await seedTemplate(), kind: 'pisemka',
      createdAt: at, updatedAt: at, visibility: 'skola', header: { ...emptyHeader(), teacher: 'Nováková', className: '7. A', date: '1. 1.' }, gradeId, variants: options.variants ?? 2, graded: false,
    })
    await db.insert(testItems).values(
      ids.map((questionId, position) => ({ id: `${id}-${position}`, schoolId: TEST_SCHOOL_ID, testId: id, position, kind: 'question' as const, questionId })),
    )
    return { id, topicId, ids }
  }

  it('offers the own tests from the newest, never those of a colleague', async () => {
    const colleague = await seedAccount()
    await earlier('Starý', 1)
    const latest = await earlier('Nový', 9)
    await earlier('Kolegyně', 10, { ownerId: colleague.userId })
    model.brief = { ...BRIEF, likeTest: true, tests: [1] }

    const body = await (await read('stejný test jako ten poslední')).json()
    expect(model.prompts[0]).toMatch(/1\. Nový[\s\S]*2\. Starý/)
    expect(model.prompts[0]).not.toContain('Kolegyně')
    // Nothing else was said: count, difficulty, types and variants come from the test.
    expect(body).toMatchObject({
      status: 'ok',
      likeTest: 'Nový',
      settings: { count: 2, difficulty: 3, types: ['single_choice'], variants: 2, likeTestId: latest.id },
      // Its two questions are used up, so nothing is ready in the topic.
      topics: [{ id: latest.topicId, available: 0 }],
    })
  })

  it('what the request says wins over the earlier test', async () => {
    await earlier('Savci', 1)
    const birds = await seedTopic({ topic: 'Ptáci' })
    model.brief = { ...BRIEF, likeTest: true, tests: [1], topicName: 'Ptáci', count: 5, twoVariants: false }
    const listed = async () => (await (await read('podobný test na ptáky')).json()) as { topics: { id: string }[] }
    await listed()
    const number = Number(/(\d+)\. .*Ptáci/.exec(model.prompts[0]!)![1])
    model.brief = { ...(model.brief as typeof BRIEF), topics: [number] }
    expect(await listed()).toMatchObject({
      topics: [{ id: birds.topicId }],
      settings: { count: 5, variants: 1, difficulty: 3, types: ['single_choice'] },
    })
  })

  it('asks which test when several fit, and says so when none does', async () => {
    const a = await earlier('Savci A', 1)
    const b = await earlier('Savci B', 2)
    model.brief = { ...BRIEF, likeTest: true, tests: [1, 2] }
    const which = await (await read('jako test o savcích')).json()
    expect(which).toMatchObject({ status: 'whichTest', tests: [{ id: b.id }, { id: a.id }] })

    // The picked one holds even though the model would still hesitate.
    const picked = await readBrief(jsonReq('/api/asistent/zadani', 'POST', { text: 'jako test o savcích', likeTestId: a.id }))
    expect(await picked.json()).toMatchObject({ status: 'ok', settings: { likeTestId: a.id } })

    model.brief = { ...BRIEF, likeTest: true, topicName: 'Ptáci' }
    expect(await (await read('jako test o rybách')).json()).toEqual({ status: 'noSuchTest' })
  })

  it('takes over the layout but none of the questions or their versions', async () => {
    const old = await earlier('Savci', 1)
    const version = await seedQuestion(old.topicId, { prompt: 'Čím dýchá plejtvák?', variantOf: old.ids[0] })
    const free = await seedQuestion(old.topicId, { prompt: 'Kde hibernuje ježek?' })
    const done = await make(plan({ topicIds: [old.topicId], settings: { ...SETTINGS, count: 3, likeTestId: old.id } }))
    // Fewer new questions rather than copied ones.
    expect(done).toMatchObject({ type: 'done', count: 1, requested: 3 })
    const items = await db.select().from(testItems).where(eq(testItems.testId, done.testId))
    expect(items.map((item) => item.questionId)).toEqual([free])
    expect(items.map((item) => item.questionId)).not.toContain(version)
    const [test] = await db.select().from(tests).where(eq(tests.id, done.testId))
    expect(test).toMatchObject({ graded: false, visibility: 'soukrome', header: { teacher: 'Nováková', className: '', date: '' } })
  })

  it("refuses a colleague's test as a model, even a shared one", async () => {
    const colleague = await seedAccount()
    const theirs = await earlier('Kolegyně', 1, { ownerId: colleague.userId })
    const direct = await readBrief(jsonReq('/api/asistent/zadani', 'POST', { text: 'podobný test', likeTestId: theirs.id }))
    expect(await direct.json()).toEqual({ status: 'noSuchTest' })
    expect(model.calls).toEqual([])
    const made = await make(plan({ topicIds: [theirs.topicId], settings: { ...SETTINGS, likeTestId: theirs.id } }))
    expect(made).toMatchObject({ type: 'error' })
    expect(await db.select().from(tests)).toHaveLength(1)
  })
})

describe('a test from an attached document', () => {
  const document = (fields: object = {}) => ({
    relativePath: 'ptaci.pptx', fileName: 'ptaci.pptx', subject: 'x', grade: null, topic: 'x', mimeType: 'text/plain',
    sizeBytes: 10, text: STUDY, pageCount: 3, needsOcr: false, contentHash: 'hash-ptaci', ...fields,
  })
  const store = async (body: object) => {
    const response = await saveMaterials(jsonReq('/api/materials', 'POST', body))
    return { status: response.status, ...((await response.json()) as { topicId: string; materialIds: string[]; duplicates: number }) }
  }

  it('finds a place for the document and tells the model only how it starts', async () => {
    const { topicId, gradeId } = await seedTopic({ topic: 'Ptáci' })
    model.brief = { ...BRIEF, isTestRequest: false, topics: [1], count: 4 }
    const response = await readBrief(
      jsonReq('/api/asistent/zadani', 'POST', { text: '4 otázky z toho', documents: [{ name: 'ptaci.pptx', start: 'Sokol' }] }),
    )
    expect(await response.json()).toMatchObject({ status: 'ok', settings: { count: 4 }, place: { gradeId, name: 'Ptáci' }, topics: [{ id: topicId }] })
    expect(model.prompts[0]).toContain('ptaci.pptx\nSokol')
  })

  it('an unknown topic is named after the document; the grade is left to the teacher', async () => {
    await seedTopic({ topic: 'Ryby' })
    model.brief = { ...BRIEF }
    const response = await readBrief(
      jsonReq('/api/asistent/zadani', 'POST', { text: 'test z přílohy', documents: [{ name: '3. Dravci.pdf', start: 'Sokol' }] }),
    )
    expect(await response.json()).toMatchObject({ status: 'ok', place: { gradeId: null, name: 'Dravci' } })
  })

  it('is stored once as a material of the topic, also when sent again', async () => {
    const { gradeId } = await seedTopic({ topic: 'Ryby' })
    const place = { gradeId, name: 'Ptáci' }
    const first = await store({ materials: [document()], place })
    const second = await store({ materials: [document()], place })
    expect(first.materialIds).toHaveLength(1)
    expect(second).toMatchObject({ topicId: first.topicId, materialIds: first.materialIds, duplicates: 1 })
    expect((await store({ materials: [document()], place: { gradeId: 'cizi', name: 'X' } })).status).toBe(404)
  })

  it('keeps another material of the same file name', async () => {
    const { topicId, gradeId } = await seedTopic({ topic: 'Ptáci' })
    await store({ materials: [document({ text: 'Materiál kolegyně. '.repeat(40), contentHash: 'hash-kolegyne' })], topicId })
    expect((await store({ materials: [document()], place: { gradeId, name: 'Ptáci' } })).materialIds).toHaveLength(1)
    expect(await db.select().from(materials).where(eq(materials.topicId, topicId))).toHaveLength(2)
  })

  it('writes only from the document, not from the rest of the topic or its questions', async () => {
    const { topicId, gradeId } = await seedTopic({ topic: 'Ptáci' })
    await seedMaterial(topicId, { fileName: 'jine.txt', text: 'Tajný jiný materiál. '.repeat(40) })
    await seedQuestion(topicId, { prompt: 'Otázka z jiného materiálu?' })
    const { materialIds } = await store({ materials: [document()], place: { gradeId, name: 'Ptáci' } })
    model.questions = () => [
      ...written(0).slice(0, 2).map((question) => ({ ...question, evidence: { fileName: 'jiny nazev', quote: question.evidence!.quote } })),
      // Without a quote nothing shows that the document says it.
      { ...written(3)[0]!, evidence: undefined },
    ]
    const done = await make(plan({ topicIds: [topicId], materialIds, settings: { ...SETTINGS, count: 3 } }))
    expect(done).toMatchObject({ type: 'done', count: 2, requested: 3 })
    expect(model.prompts.join()).toContain('Sokol loví za letu')
    expect(model.prompts.join()).not.toContain('Tajný jiný materiál')
    const used = await db
      .select({ materialId: questions.materialId, quote: questions.sourceQuote })
      .from(testItems)
      .innerJoin(questions, eq(questions.id, testItems.questionId))
      .where(eq(testItems.testId, done.testId))
    expect(used).toEqual([
      { materialId: materialIds[0], quote: FACTS[0] },
      { materialId: materialIds[0], quote: FACTS[1] },
    ])
  })

  it('too short, a scan or not there: says so and makes nothing', async () => {
    const { topicId, gradeId } = await seedTopic({ topic: 'Ptáci' })
    const place = { gradeId, name: 'Ptáci' }
    const short = await store({ materials: [document({ text: 'Pták má peří.', contentHash: 'hash-kratky' })], place })
    const scan = await store({ materials: [document({ relativePath: 'sken.pdf', fileName: 'sken.pdf', needsOcr: true, contentHash: 'hash-sken' })], place })
    for (const materialIds of [short.materialIds, scan.materialIds]) {
      expect(await make(plan({ topicIds: [topicId], materialIds }))).toMatchObject({ type: 'error', message: expect.stringContaining('málo textu') })
    }
    expect(await make(plan({ topicIds: [topicId], materialIds: ['neexistuje'] }))).toMatchObject({ type: 'error' })
    expect(model.calls).toEqual([])
    expect(await db.select().from(tests)).toEqual([])
  })

  it("a material of another topic or school cannot be slipped in", async () => {
    const mine = await seedTopic({ topic: 'Ptáci' })
    const other = await seedTopic({ topic: 'Ryby', grade: '9. ročník' })
    const { materialIds } = await store({ materials: [document()], place: { gradeId: other.gradeId, name: 'Ryby' } })
    expect(await make(plan({ topicIds: [mine.topicId], materialIds }))).toMatchObject({ type: 'error' })
    await db.insert(schools).values({ id: 'cizi-skola', name: 'Cizí', slug: 'cizi-skola' }).onConflictDoNothing()
    await db.update(materials).set({ schoolId: 'cizi-skola' }).where(eq(materials.id, materialIds[0]!))
    expect(await make(plan({ topicIds: [other.topicId], materialIds }))).toMatchObject({ type: 'error' })
    expect(model.calls).toEqual([])
  })
})

describe('making the test', () => {
  it('uses the bank first and saves an ordinary private test', async () => {
    const { topicId, gradeId } = await seedTopic({ topic: 'Ptáci' })
    for (const prompt of ['Kde žije sova?', 'Čím se živí kos?', 'Jak staví čáp hnízdo?']) await seedQuestion(topicId, { prompt })

    const done = await make(plan({ topicIds: [topicId], settings: { ...SETTINGS, variants: 2 } }))
    expect(done).toMatchObject({ type: 'done', count: 2, requested: 2, written: 0 })
    expect(model.calls).toEqual([])

    const [test] = await db.select().from(tests).where(eq(tests.id, done.testId))
    expect(test).toMatchObject({ title: 'Ptáci', kind: 'pisemka', visibility: 'soukrome', gradeId, variants: 2, ownerId: ACCOUNT.userId })
    const items = await db.select().from(testItems).where(eq(testItems.testId, done.testId))
    expect(items).toHaveLength(2)
    expect(items.every((item) => item.questionSnapshot && !item.needsCheck)).toBe(true)
  })

  it('generates only what the bank lacks, with the focus in the prompt', async () => {
    const { topicId } = await seedTopic({ topic: 'Ptáci' })
    await seedQuestion(topicId, { prompt: 'Jak loví dravci kořist?' })
    await seedQuestion(topicId, { prompt: 'Kolik vajec snáší slepice?' })
    await seedMaterial(topicId, { fileName: 'ptaci.txt', text: STUDY })
    await recomputeTopicContent(ACCOUNT, topicId)

    const done = await make(plan({ topicIds: [topicId], settings: { ...SETTINGS, count: 3, focus: 'dravci a pěvci' } }))
    expect(done).toMatchObject({ type: 'done', count: 3, written: 2 })
    expect(model.prompts[0]).toContain('dravci a pěvci')
    const texts = await db
      .select({ snapshot: testItems.questionSnapshot })
      .from(testItems)
      .where(eq(testItems.testId, done.testId))
    // The question off the focus stays out while on-topic ones could be made.
    expect(JSON.stringify(texts)).not.toContain('slepice')
  })

  it('divides new questions between topics', async () => {
    const a = await seedTopic({ topic: 'A' })
    const b = await seedTopic({ topic: 'B' })
    for (const { topicId } of [a, b]) {
      await seedMaterial(topicId, { fileName: 'ptaci.txt', text: STUDY })
      await recomputeTopicContent(ACCOUNT, topicId)
    }
    let call = 0
    model.questions = () => written(call++ * 2)
    const done = await make(plan({ topicIds: [a.topicId, b.topicId], settings: { ...SETTINGS, count: 4 } }))
    expect(done).toMatchObject({ type: 'done', count: 4, written: 4 })
    const rows = await db
      .select({ topicId: questions.topicId })
      .from(testItems)
      .innerJoin(questions, eq(questions.id, testItems.questionId))
    expect(rows.filter((row) => row.topicId === a.topicId)).toHaveLength(2)
  })

  it('for an unknown topic writes a text, stores it as a material and flags the questions', async () => {
    const { gradeId } = await seedTopic({ topic: 'Savci' })
    // The citation must name the stored file, whose name is made up on the way.
    model.questions = (prompt) => {
      const fileName = /Výklad od AI – ověř \([^)]+\)\.txt/.exec(prompt)?.[0]
      return written().map((question) => ({ ...question, evidence: { ...question.evidence!, fileName: fileName! } }))
    }
    const done = await make(plan({ newTopic: { gradeId, name: 'Ptáci' }, writeText: true }))
    expect(done).toMatchObject({ type: 'done', count: 2, written: 2 })
    expect(model.calls).toEqual(['text', 'questions'])

    const [topic] = await db.select().from(topics).where(and(eq(topics.gradeId, gradeId), eq(topics.name, 'Ptáci')))
    const stored = await db.select().from(materials).where(eq(materials.topicId, topic!.id))
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({ text: STUDY.trim(), createdBy: ACCOUNT.userId })
    const items = await db.select().from(testItems).where(eq(testItems.testId, done.testId))
    expect(items.map((item) => item.needsCheck)).toEqual([true, true])
  })

  it('never writes a text without the consent', async () => {
    const { topicId, gradeId } = await seedTopic({ topic: 'Ptáci' })
    expect(await make(plan({ topicIds: [topicId] }))).toMatchObject({ type: 'error' })
    const refused = await makeTest(
      jsonReq('/api/asistent/test', 'POST', plan({ newTopic: { gradeId, name: 'Ryby' }, writeText: false })),
    )
    expect(refused.status).toBe(400)
    expect(model.calls).toEqual([])
    expect(await db.select().from(tests)).toHaveLength(0)
  })

  it('leaves no topic behind when the text cannot be written', async () => {
    const { gradeId } = await seedTopic({ topic: 'Savci' })
    model.error = Object.assign(new Error('RESOURCE_EXHAUSTED'), { statusCode: 429 })
    expect(await make(plan({ newTopic: { gradeId, name: 'Ptáci' }, writeText: true }))).toMatchObject({ type: 'error' })
    expect(await db.select().from(topics).where(eq(topics.name, 'Ptáci'))).toHaveLength(0)
  })

  it('saves no test when generation fails, and a retry with the same key works', async () => {
    const { topicId } = await seedTopic({ topic: 'Ptáci' })
    await seedQuestion(topicId)
    await seedMaterial(topicId, { fileName: 'ptaci.txt', text: STUDY })
    await recomputeTopicContent(ACCOUNT, topicId)
    const body = plan({ topicIds: [topicId] })

    model.error = Object.assign(new Error('boom'), { statusCode: 500 })
    expect(await make(body)).toMatchObject({ type: 'error' })
    expect(await db.select().from(tests)).toHaveLength(0)

    model.error = null
    expect(await make(body)).toMatchObject({ type: 'done', count: 2 })
  })

  it('stops at the deadline without a test', async () => {
    const { topicId } = await seedTopic({ topic: 'Ptáci' })
    await seedMaterial(topicId, { fileName: 'ptaci.txt', text: STUDY })
    await recomputeTopicContent(ACCOUNT, topicId)
    await expect(createTestFromPlan(ACCOUNT, plan({ topicIds: [topicId] }), { signal: AbortSignal.abort() })).rejects.toThrow()
    expect(await db.select().from(tests)).toHaveLength(0)
  })

  it('the same request sent twice makes one test', async () => {
    const { topicId } = await seedTopic({ topic: 'Ptáci' })
    await seedMaterial(topicId, { fileName: 'ptaci.txt', text: STUDY })
    await recomputeTopicContent(ACCOUNT, topicId)
    let open = () => {}
    model.gate = new Promise((resolve) => (open = resolve))
    const body = plan({ topicIds: [topicId] })
    const first = make(body)
    // The first one is waiting for the model by now, or at least holds the lock.
    await vi.waitFor(async () => {
      expect(await db.select().from(rateLimits).where(like(rateLimits.key, 'asistent:%'))).toHaveLength(1)
    })
    expect(await make(body)).toMatchObject({ type: 'error' })
    open()
    const done = await first
    expect(done).toMatchObject({ type: 'done' })
    expect(await make(body)).toMatchObject({ type: 'done', testId: done.testId, written: 0 })
    expect(await db.select().from(tests)).toHaveLength(1)
    expect(model.calls).toEqual(['questions'])
  })

  it('refuses a topic of another school', async () => {
    await db.insert(schools).values({ id: 'cizi', name: 'Cizí', slug: 'cizi' }).onConflictDoNothing()
    await db.insert(subjects).values({ id: 'cizi-s', schoolId: 'cizi', name: 'Cizí předmět' })
    await db.insert(grades).values({ id: 'cizi-g', schoolId: 'cizi', subjectId: 'cizi-s', name: '7' })
    await db.insert(topics).values({ id: 'cizi-t', schoolId: 'cizi', gradeId: 'cizi-g', name: 'Cizí téma' })
    expect(await make(plan({ topicIds: ['cizi-t'] }))).toMatchObject({ type: 'error' })
    expect(await make(plan({ newTopic: { gradeId: 'cizi-g', name: 'Ptáci' }, writeText: true }))).toMatchObject({ type: 'error' })
    expect(model.calls).toEqual([])
  })
})

it('a topic lacks something only without a text and with too few questions', () => {
  const topic = (available: number, hasText: boolean) => ({ id: `${available}${hasText}`, label: '', available, hasText })
  expect(lackingTopics([topic(0, true)], 10)).toEqual([])
  expect(lackingTopics([topic(10, false)], 10)).toEqual([])
  expect(lackingTopics([topic(4, false), topic(5, false)], 10)).toEqual([topic(4, false)])
})

describe('overview', () => {
  it('counts and lists only the own work', async () => {
    const mine = await seedAccount()
    const colleague = await seedAccount()
    const templateId = await seedTemplate()
    const { topicId } = await seedTopic()
    const at = (day: number) => new Date(Date.UTC(2026, 0, day)).toISOString()
    const row = (id: string, ownerId: string, createdAt: string, updatedAt: string, kind: 'pisemka' | 'pracovni_list' = 'pisemka') => ({
      id, schoolId: TEST_SCHOOL_ID, ownerId, title: id, templateId, kind, createdAt, updatedAt, visibility: 'skola' as const, header: emptyHeader(),
    })
    await db.insert(tests).values([
      row('stary', mine.userId, at(1), at(1)),
      row('upraveny', mine.userId, at(2), at(58)),
      row('novy', mine.userId, at(55), at(55)),
      row('list', mine.userId, at(55), at(55), 'pracovni_list'),
      row('kolegyne', colleague.userId, at(56), at(57)),
    ])
    const questionId = await seedQuestion(topicId)
    await seedQuestion(topicId)
    await db.insert(testItems).values(
      (['question', 'question', 'heading'] as const).map((kind, position) => ({
        id: `novy-${position}`, schoolId: TEST_SCHOOL_ID, testId: 'novy', position, kind,
      })),
    )
    await db.update(questions).set({ createdBy: mine.userId }).where(eq(questions.id, questionId))

    const overview = await loadOverview(mine, Date.UTC(2026, 0, 60))
    expect(overview).toMatchObject({ tests: 3, testsRecent: 1, editedRecent: 1, questions: 1 })
    expect(overview.recent.map((test) => test.id)).toEqual(['upraveny', 'novy', 'stary'])
    expect(overview.recent.map((test) => test.questionCount)).toEqual([0, 2, 0])
  })
})
