import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { db, generationJobs, questions, schools, subjects, grades, templates, testItems, tests, topics, users } from '@/db'
import { newId } from '@/lib/ids'
import { createSession } from '@/lib/user'
import { BUILT_IN_TEMPLATES } from '@testmaker/core/schema'
import { ACCOUNT, jsonReq, req, seedAccount, seedQuestion, seedTemplate, seedTopic } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/**
 * Regressions from the whole-application audit: places where a request with a
 * forged or stale id reached across a school, leaked a title, or ended in a
 * raw database error instead of a Czech message.
 */

/** The session cookie the mocked `cookies()` hands to `currentUser`. */
let cookie: string | undefined
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }),
  headers: async () => new Headers(),
}))

const testsRoute = await import('@/app/api/tests/route')
const topicsRoute = await import('@/app/api/topics/route')
const questionsRoute = await import('@/app/api/questions/route')
const libraryRoute = await import('@/app/api/library/route')
const jobsRunRoute = await import('@/app/api/jobs/run/route')
const { claimTopic } = await import('@/lib/generation')
const { loadTestItems } = await import('@/lib/tests')

const FOREIGN_SCHOOL = 'skola-cizi-audit'
const header = { school: '', subject: '', className: '', teacher: '', date: '', note: '' }

let templateId: string
let foreignTemplateId: string
let foreignTopicId: string

beforeAll(async () => {
  templateId = await seedTemplate()
  await db.insert(schools).values({ id: FOREIGN_SCHOOL, name: 'Cizí škola', slug: 'cizi-audit' }).onConflictDoNothing()
  const builtIn = BUILT_IN_TEMPLATES[0]!
  foreignTemplateId = newId()
  await db.insert(templates).values({
    id: foreignTemplateId,
    schoolId: FOREIGN_SCHOOL,
    slug: builtIn.slug,
    name: builtIn.name,
    description: builtIn.description,
    config: builtIn.config,
    builtIn: true,
    position: 0,
  })
  const subjectId = newId()
  const gradeId = newId()
  foreignTopicId = newId()
  await db.insert(subjects).values({ id: subjectId, schoolId: FOREIGN_SCHOOL, name: 'Cizí předmět' })
  await db.insert(grades).values({ id: gradeId, schoolId: FOREIGN_SCHOOL, subjectId, name: 'Cizí ročník' })
  await db.insert(topics).values({ id: foreignTopicId, schoolId: FOREIGN_SCHOOL, gradeId, name: 'Cizí téma' })
})

afterEach(() => {
  cookie = undefined
  vi.unstubAllEnvs()
})

async function signIn(userId: string): Promise<void> {
  vi.stubEnv('AUTH_SECRET', 'tajemstvi-pro-audit')
  const session = await createSession(userId)
  cookie = /tm_relace=([^;]+)/.exec(session)?.[1]
}

function testBody(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Písemka',
    description: null,
    graded: true,
    templateId,
    header,
    variants: 1,
    showKey: true,
    items: [],
    ...overrides,
  }
}

describe('a test and its template', () => {
  it("another school's template is refused on create and on re-save, nothing is written", async () => {
    const created = await testsRoute.POST(jsonReq('/api/tests', 'POST', testBody({ templateId: foreignTemplateId })))
    expect(created.status).toBe(400)

    const ok = await testsRoute.POST(jsonReq('/api/tests', 'POST', testBody()))
    const { id } = (await ok.json()) as { id: string }
    const saved = await testsRoute.PUT(jsonReq('/api/tests', 'PUT', testBody({ id, templateId: foreignTemplateId })))
    expect(saved.status).toBe(400)
    const [row] = await db.select().from(tests).where(eq(tests.id, id)).limit(1)
    expect(row?.templateId).toBe(templateId)
  })

  it('an item id re-sent as a plain text item does not carry the question snapshot along', async () => {
    const { topicId } = await seedTopic()
    const first = await seedQuestion(topicId, { prompt: 'Zmrazené znění' })
    const ok = await testsRoute.POST(
      jsonReq('/api/tests', 'POST', testBody({ items: [{ kind: 'question', questionId: first }] })),
    )
    const { id } = (await ok.json()) as { id: string }
    const [item] = await loadTestItems(ACCOUNT, id)

    const saved = await testsRoute.PUT(
      jsonReq('/api/tests', 'PUT', testBody({ id, items: [{ id: item!.id, kind: 'heading', text: 'Část A' }] })),
    )
    expect(saved.status).toBe(200)
    const [row] = await db.select().from(testItems).where(eq(testItems.testId, id))
    expect(row?.kind).toBe('heading')
    expect(row?.questionSnapshot).toBeNull()
  })

  it('an item id re-sent with a different question gets that question frozen, not the old one', async () => {
    const { topicId } = await seedTopic()
    const first = await seedQuestion(topicId, { prompt: 'První znění' })
    const second = await seedQuestion(topicId, { prompt: 'Druhé znění' })
    const ok = await testsRoute.POST(
      jsonReq('/api/tests', 'POST', testBody({ items: [{ kind: 'question', questionId: first }] })),
    )
    const { id } = (await ok.json()) as { id: string }
    const [item] = await loadTestItems(ACCOUNT, id)

    const saved = await testsRoute.PUT(
      jsonReq('/api/tests', 'PUT', testBody({ id, items: [{ id: item!.id, kind: 'question', questionId: second }] })),
    )
    expect(saved.status).toBe(200)
    const [after] = await loadTestItems(ACCOUNT, id)
    expect(after?.questionId).toBe(second)
    expect(after?.question?.payload).toMatchObject({ prompt: 'Druhé znění' })
  })
})

describe('topic names', () => {
  it('renaming onto a name the grade already has is 409 with a message, not a server error', async () => {
    const { gradeId, topicId } = await seedTopic({ topic: 'Dýchání' })
    const other = newId()
    await db.insert(topics).values({ id: other, schoolId: TEST_SCHOOL_ID, gradeId, name: 'Trávení' })

    const response = await topicsRoute.PATCH(jsonReq('/api/topics', 'PATCH', { id: other, name: 'Dýchání' }))
    expect(response.status).toBe(409)
    expect(((await response.json()) as { error: string }).error).toBeTruthy()
    const [row] = await db.select().from(topics).where(eq(topics.id, other)).limit(1)
    expect(row?.name).toBe('Trávení')
    expect(topicId).not.toBe(other)
  })
})

describe('questions', () => {
  const question = {
    type: 'single_choice',
    payload: { prompt: 'Kolik je 1 + 1?', options: ['1', '2'], correctIndex: 1 },
    blocks: [],
    points: 1,
    difficulty: 1,
  }

  it("a question cannot be added into another school's topic", async () => {
    const response = await questionsRoute.POST(jsonReq('/api/questions', 'POST', { topicId: foreignTopicId, question }))
    expect(response.status).toBe(404)
    expect(await db.select().from(questions).where(eq(questions.topicId, foreignTopicId))).toHaveLength(0)
  })

  it("another school's question cannot be put into a test, and editing it is 404", async () => {
    const foreign = newId()
    await db.insert(questions).values({
      id: foreign,
      schoolId: FOREIGN_SCHOOL,
      topicId: foreignTopicId,
      type: 'single_choice',
      payload: question.payload,
      blocks: [],
      points: 1,
      difficulty: 1,
      status: 'approved',
      source: 'manual',
      searchText: 'cizi',
    })

    const created = await testsRoute.POST(
      jsonReq('/api/tests', 'POST', testBody({ items: [{ kind: 'question', questionId: foreign }] })),
    )
    expect(created.status).toBe(400)
    expect(await db.select().from(testItems).where(eq(testItems.questionId, foreign))).toHaveLength(0)

    const edited = await questionsRoute.PATCH(jsonReq('/api/questions', 'PATCH', { id: foreign, status: 'rejected' }))
    expect(edited.status).toBe(404)
    const [row] = await db.select().from(questions).where(eq(questions.id, foreign)).limit(1)
    expect(row?.status).toBe('approved')
  })

  it('an update that changes nothing is 400', async () => {
    const { topicId } = await seedTopic()
    const id = await seedQuestion(topicId)
    const response = await questionsRoute.PATCH(jsonReq('/api/questions', 'PATCH', { id }))
    expect(response.status).toBe(400)
  })
})

describe('generation', () => {
  it("another school's topic cannot be claimed and no job is left behind", async () => {
    expect(await claimTopic(ACCOUNT, foreignTopicId)).toBeNull()
    expect(await db.select().from(generationJobs).where(eq(generationJobs.topicId, foreignTopicId))).toHaveLength(0)
  })

  it('a read-only account cannot run the queue', async () => {
    const viewer = await seedAccount({ role: 'nahled' })
    await signIn(viewer.userId)
    const response = await jobsRunRoute.POST(req('/api/jobs/run', { method: 'POST' }))
    expect(response.status).toBe(403)
  })
})

describe('queue runner signed in', () => {
  it("leaves another school's queued job alone", async () => {
    const jobId = newId()
    await db.insert(users).values({ id: 'cizi-ucitelka-audit', schoolId: FOREIGN_SCHOOL, email: 'cizi-audit@localhost', name: 'Cizí', role: 'ucitelka' }).onConflictDoNothing()
    await db.insert(generationJobs).values({
      id: jobId,
      schoolId: FOREIGN_SCHOOL,
      requestedBy: 'cizi-ucitelka-audit',
      topicId: foreignTopicId,
      params: { count: 1, types: ['single_choice'], difficulty: 2, mode: 'add' },
      status: 'queued',
    })
    vi.stubEnv('AI_MODELS', 'google:test')
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'test')

    const teacher = await seedAccount()
    await signIn(teacher.userId)
    const response = await jobsRunRoute.POST(req('/api/jobs/run', { method: 'POST' }))
    const body = (await response.json()) as { processed: boolean; remaining: number; jobId?: string }
    expect(body).toMatchObject({ processed: false, remaining: 0 })
    const [job] = await db.select().from(generationJobs).where(eq(generationJobs.id, jobId)).limit(1)
    expect(job?.status).toBe('queued')
    await db.delete(generationJobs).where(eq(generationJobs.id, jobId))
  })
})

describe('moving a topic', () => {
  it('a move refused for a taken name does not leave a new empty grade behind', async () => {
    const { subjectId, gradeId, topicId } = await seedTopic({ topic: 'Savci' })
    const targetGrade = newId()
    await db.insert(grades).values({ id: targetGrade, schoolId: TEST_SCHOOL_ID, subjectId, name: '9. ročník' })
    await db.insert(topics).values({ id: newId(), schoolId: TEST_SCHOOL_ID, gradeId: targetGrade, name: 'Savci' })

    const refused = await topicsRoute.PATCH(jsonReq('/api/topics', 'PATCH', { id: topicId, gradeName: '9. ročník' }))
    expect(refused.status).toBe(409)
    const [row] = await db.select().from(topics).where(eq(topics.id, topicId)).limit(1)
    expect(row?.gradeId).toBe(gradeId)

    // A grade that does not exist yet is created only for a move that goes through.
    const moved = await topicsRoute.PATCH(jsonReq('/api/topics', 'PATCH', { id: topicId, gradeName: '5. ročník' }))
    expect(moved.status).toBe(200)
    const created = await db.select().from(grades).where(eq(grades.subjectId, subjectId))
    expect(created.map((grade) => grade.name).sort()).toEqual(['5. ročník', '8. ročník', '9. ročník'])
  })
})

describe('direct generation', () => {
  it('a topic that is not there is 404, not "already running"', async () => {
    vi.stubEnv('AI_MODELS', 'google:test')
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'test')
    const { POST } = await import('@/app/api/generate/route')
    const response = await POST(jsonReq('/api/generate', 'POST', { topicId: foreignTopicId }))
    expect(response.status).toBe(404)
  })
})

describe('deletion preview', () => {
  it("does not name a colleague's private test", async () => {
    const author = await seedAccount()
    const colleague = await seedAccount()
    const { topicId } = await seedTopic()
    const questionId = await seedQuestion(topicId)
    for (const [title, visibility] of [
      ['Soukromá písemka', 'soukrome'],
      ['Sdílená písemka', 'skola'],
    ] as const) {
      const id = newId()
      await db.insert(tests).values({ id, schoolId: TEST_SCHOOL_ID, ownerId: author.userId, visibility, title, templateId, header })
      await db.insert(testItems).values({ id: newId(), schoolId: TEST_SCHOOL_ID, testId: id, position: 0, kind: 'question', questionId })
    }

    await signIn(colleague.userId)
    const response = await libraryRoute.GET(req(`/api/library?kind=topic&id=${topicId}`))
    const body = (await response.json()) as { affectedTests: string[] }
    expect(body.affectedTests).toEqual(['Sdílená písemka'])
  })
})
