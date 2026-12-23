import { and, eq, inArray } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AI_SETTINGS } from '@testmaker/core/ai'
import { db, generationJobs, materials, puzzles, questions, rateLimits, testItems, tests, topics, users } from '@/db'
import { newId } from '@/lib/ids'
import { resolveShareToken, signShareToken } from '@/lib/share'
import { createSession } from '@/lib/user'
import { ACCOUNT, jsonReq, req, seedAccount, seedMaterial, seedQuestion, seedTemplate, seedTopic } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/** The items the final review left open; each used to fail as described. */

let cookie: string | undefined
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }),
  headers: async () => new Headers(),
}))

const testsRoute = await import('@/app/api/tests/route')
const topicsRoute = await import('@/app/api/topics/route')
const jobsRoute = await import('@/app/api/jobs/route')
const materialsRoute = await import('@/app/api/materials/route')
const questionsRoute = await import('@/app/api/questions/route')
const loginRoute = await import('@/app/api/login/route')
const password = await import('@/lib/password')

let templateId: string
beforeAll(async () => {
  templateId = await seedTemplate()
})
afterEach(async () => {
  cookie = undefined
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await db.delete(rateLimits)
})

const header = { school: '', subject: '', className: '', teacher: '', date: '', note: '' }
const body = (overrides: object = {}) => ({ title: 'Test', templateId, header, items: [], ...overrides })
const save = async (overrides: object) => {
  const response = await testsRoute.POST(jsonReq('/api/tests', 'POST', body(overrides)))
  return { status: response.status, id: ((await response.json()) as { id: string }).id }
}

describe('first save of a test', () => {
  it('sent twice at once makes one test with one set of items', async () => {
    const { topicId } = await seedTopic()
    const questionId = await seedQuestion(topicId)
    const createKey = newId()
    const items = [{ kind: 'question', questionId }, { kind: 'heading', text: 'Část' }]
    const [a, b] = await Promise.all([save({ createKey, items }), save({ createKey, items })])
    expect([a.status, b.status]).toEqual([200, 200])
    expect(a.id).toBe(b.id)
    expect(await db.select().from(testItems).where(eq(testItems.testId, a.id))).toHaveLength(2)
  })

  it('a retry with newer content wins; a different key or no key is another test', async () => {
    const createKey = newId()
    const first = await save({ createKey, title: 'Původní' })
    const retry = await save({ createKey, title: 'Novější' })
    expect(retry.id).toBe(first.id)
    const [row] = await db.select().from(tests).where(eq(tests.id, first.id))
    expect(row?.title).toBe('Novější')
    expect((await save({ createKey: newId() })).id).not.toBe(first.id)
    expect((await save({})).id).not.toBe((await save({})).id)
  })

  it("the same key of another account never touches the first one's test", async () => {
    const [a, b] = [await seedAccount(), await seedAccount()]
    const createKey = newId()
    vi.stubEnv('AUTH_SECRET', 'tajemstvi')
    const as = async (userId: string) => (cookie = /tm_relace=([^;]+)/.exec(await createSession(userId))?.[1])
    await as(a.userId)
    const mine = await save({ createKey, title: 'Moje' })
    await as(b.userId)
    const theirs = await save({ createKey, title: 'Cizí' })
    expect(theirs.id).not.toBe(mine.id)
    const [row] = await db.select().from(tests).where(eq(tests.id, mine.id))
    expect(row).toMatchObject({ title: 'Moje', ownerId: a.userId })
  })

  it('refuses a request with an absurd number of items', async () => {
    const items = Array.from({ length: 501 }, () => ({ kind: 'heading', text: 'x' }))
    expect((await save({ items })).status).toBe(400)
  })
})

describe('print link and the author', () => {
  it('stops with a blocked account, survives hiding the test', async () => {
    vi.stubEnv('AUTH_SECRET', 'tajemstvi')
    const { userId } = await seedAccount()
    const id = newId()
    await db.insert(tests).values({ id, schoolId: TEST_SCHOOL_ID, ownerId: userId, title: 'T', templateId, header })
    const token = await signShareToken({ t: id, s: TEST_SCHOOL_ID, exp: Date.now() + 60_000 }, 'tajemstvi')
    await db.update(tests).set({ visibility: 'soukrome' }).where(eq(tests.id, id))
    expect(await resolveShareToken(token)).not.toBeNull()
    await db.update(users).set({ status: 'zablokovany' as never }).where(eq(users.id, userId))
    expect(await resolveShareToken(token)).toBeNull()
  })
})

describe('merging topics', () => {
  const merge = (sourceId: string, targetId: string) =>
    topicsRoute.POST(jsonReq('/api/topics', 'POST', { sourceId, targetId }))

  it('hands links of a dropped copy to its twin and keeps worksheets and puzzles', async () => {
    const source = await seedTopic({ topic: 'Zdroj' })
    const target = await seedTopic({ topic: 'Cíl' })
    const twin = await seedMaterial(target.topicId, { contentHash: 'stejny-obsah' })
    const copy = await seedMaterial(source.topicId, { contentHash: 'stejny-obsah' })
    const duplicate = await seedMaterial(source.topicId, { contentHash: 'jiny-format' })
    await db.update(materials).set({ duplicateOfId: copy, duplicateScore: 0.9 }).where(eq(materials.id, duplicate))
    const questionId = await seedQuestion(source.topicId)
    await db.update(questions).set({ materialId: copy }).where(eq(questions.id, questionId))
    const worksheet = newId()
    await db.insert(tests).values({
      id: worksheet, schoolId: TEST_SCHOOL_ID, ownerId: ACCOUNT.userId, title: 'List', kind: 'pracovni_list',
      topicId: source.topicId, templateId, header,
    })

    expect((await merge(source.topicId, target.topicId)).status).toBe(200)
    const rows = await db.select().from(materials).where(eq(materials.topicId, target.topicId))
    expect(rows.map((row) => row.id).sort()).toEqual([twin, duplicate].sort())
    expect(rows.find((row) => row.id === duplicate)?.duplicateOfId).toBe(twin)
    const [question] = await db.select().from(questions).where(eq(questions.id, questionId))
    expect(question).toMatchObject({ topicId: target.topicId, materialId: twin })
    const [list] = await db.select().from(tests).where(eq(tests.id, worksheet))
    expect(list?.topicId).toBe(target.topicId)
    expect(await db.select().from(puzzles).where(eq(puzzles.topicId, source.topicId))).toHaveLength(0)
    expect(await db.select().from(topics).where(eq(topics.id, source.topicId))).toHaveLength(0)
  })

  it.each(['source', 'target'] as const)('is refused while generation runs over the %s', async (side) => {
    const source = await seedTopic()
    const target = await seedTopic()
    const topicId = side === 'source' ? source.topicId : target.topicId
    const enqueue = { id: newId(), schoolId: TEST_SCHOOL_ID, requestedBy: ACCOUNT.userId, topicId }
    await db.insert(generationJobs).values({ ...enqueue, params: { count: 1, types: ['open'], difficulty: 1 } })
    expect((await merge(source.topicId, target.topicId)).status).toBe(409)
    expect(await db.select().from(topics).where(eq(topics.id, source.topicId))).toHaveLength(1)
  })
})

describe('queue', () => {
  it('the same topics enqueued several times at once wait only once', async () => {
    const seeded = [await seedTopic(), await seedTopic()].map((topic) => topic.topicId)
    for (const id of seeded) await seedMaterial(id)
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => jobsRoute.POST(jsonReq('/api/jobs', 'POST', { topicIds: seeded }))),
    )
    const enqueued = await Promise.all(answers.map(async (a) => ((await a.json()) as { enqueued: number }).enqueued))
    expect(enqueued.reduce((sum, count) => sum + count, 0)).toBe(2)
    const jobs = await db.select().from(generationJobs).where(inArray(generationJobs.topicId, seeded))
    expect(jobs).toHaveLength(2)
    expect(jobs[0]?.params).toMatchObject({ count: expect.any(Number), mode: 'add' })
  })
})

describe('AI requests of one account', () => {
  it('stop at the hourly limit without affecting a colleague', async () => {
    const limit = AI_SETTINGS.requestsPerUserPerHour
    await db.insert(rateLimits).values({ key: `ai:${ACCOUNT.userId}`, windowStartedAt: Date.now(), count: limit - 1 })
    const enqueue = () => jobsRoute.POST(jsonReq('/api/jobs', 'POST', { topicIds: ['nic'] }))
    expect((await enqueue()).status).toBe(200)
    const refused = await enqueue()
    expect(refused.status).toBe(429)
    expect(((await refused.json()) as { error: string }).error).toContain('60 minut')

    vi.stubEnv('AUTH_SECRET', 'tajemstvi')
    const colleague = await seedAccount()
    cookie = /tm_relace=([^;]+)/.exec(await createSession(colleague.userId))?.[1]
    expect((await enqueue()).status).toBe(200)
  })
})

const VERSION_1 = '1'.repeat(64)
const VERSION_2 = '2'.repeat(64)

describe('re-import of a changed file', () => {
  it('keeps the old version when the new one cannot be stored', async () => {
    const { topicId } = await seedTopic()
    const file = (contentHash: string, text: string) => ({
      topicId,
      materials: [{
        relativePath: 'zapis.txt', fileName: 'zapis.txt', subject: 'X', grade: 'Y', topic: 'Z', mimeType: 'text/plain',
        sizeBytes: 10, text, charCount: text.length, pageCount: null, needsOcr: false, contentHash,
      }],
    })
    const upload = (payload: object) => materialsRoute.POST(jsonReq('/api/materials', 'POST', payload))
    expect((await upload(file(VERSION_1, 'První verze. '.repeat(30)))).status).toBe(200)

    await db.run(`create trigger odmitni before insert on materials when new.content_hash = '${VERSION_2}' begin select raise(abort, 'nejde'); end`)
    await upload(file(VERSION_2, 'Druhá verze. '.repeat(30))).catch(() => undefined)
    await db.run('drop trigger odmitni')
    const inTopic = () => db.select().from(materials).where(eq(materials.topicId, topicId))
    expect((await inTopic()).map((row) => row.contentHash)).toEqual([VERSION_1])

    expect((await upload(file(VERSION_2, 'Druhá verze. '.repeat(30)))).status).toBe(200)
    expect((await inTopic()).map((row) => row.contentHash)).toEqual([VERSION_2])
  })
})

describe('deleting a question that is not there', () => {
  it('is 404; a partly successful bulk delete reports the real number', async () => {
    const { topicId } = await seedTopic()
    const id = await seedQuestion(topicId)
    const remove = (query: string) => questionsRoute.DELETE(req(`/api/questions?${query}`, { method: 'DELETE' }))
    expect((await remove('id=neexistuje')).status).toBe(404)
    expect(await (await remove(`id=${id}&id=neexistuje`)).json()).toEqual({ deleted: 1 })
  })
})

describe('login', () => {
  it('an unknown e-mail costs the same work as a wrong password', async () => {
    const verify = vi.spyOn(password, 'verifyPassword')
    vi.stubEnv('AUTH_SECRET', 'tajemstvi')
    await loginRoute.POST(jsonReq('/api/login', 'POST', { email: `${newId()}@localhost`, password: 'spatne-heslo' }))
    verify.mockRestore()
    const time = async (entry: string | null) => {
      const startedAt = performance.now()
      for (let i = 0; i < 5; i++) await password.verifyPassword('spatne-heslo', entry, { constantWork: true })
      return performance.now() - startedAt
    }
    const real = await time(await password.hashPassword('spravne-heslo'))
    expect(await time(null)).toBeGreaterThan(real / 3)
  })

  it('wrong guesses sent at once are all counted and lock the account', async () => {
    vi.stubEnv('AUTH_SECRET', 'tajemstvi')
    const { userId } = await seedAccount()
    const email = `${newId().toLowerCase()}@localhost`
    await db.update(users).set({ email, passwordHash: await password.hashPassword('spravne-heslo') }).where(eq(users.id, userId))
    // Different addresses, so the per-address brake in memory does not step in.
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        loginRoute.POST(
          new Request('http://localhost/api/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': `192.0.2.${i}` },
            body: JSON.stringify({ email, password: 'spatne-heslo' }),
          }),
        ),
      ),
    )
    const [row] = await db.select().from(users).where(and(eq(users.id, userId)))
    expect(row?.failedLogins).toBe(10)
    expect(row?.lockedUntil).not.toBeNull()
  })
})
