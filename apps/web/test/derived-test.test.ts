import { asc, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { parseQuestionSnapshot } from '@testmaker/core/schema'
import { db, testItems, tests } from '@/db'
import { createPractice, createRetest } from '@/lib/derivedTest'
import { newId } from '@/lib/ids'
import { buildQuestionSnapshots } from '@/lib/tests'
import { POST } from '@/app/api/tests/derive/route'
import { ACCOUNT, jsonReq, seedAccount, seedQuestion, seedTemplate, seedTopic } from './helpers'

/** Make-up test and practice worksheet, both made of the bank without a model. */

const header = { school: '', subject: '', className: '', teacher: '', date: '', note: '' }
let templateId: string
beforeAll(async () => {
  templateId = await seedTemplate()
  await seedTemplate('pracovni-list')
})

async function seedTest(questionIds: string[], overrides: { ownerId?: string; visibility?: 'soukrome' | 'skola' } = {}) {
  const id = newId()
  const snapshots = await buildQuestionSnapshots(ACCOUNT, questionIds)
  await db.insert(tests).values({
    id, schoolId: ACCOUNT.schoolId, ownerId: overrides.ownerId ?? ACCOUNT.userId,
    visibility: overrides.visibility ?? 'skola', title: 'Vesmír', templateId, header,
  })
  await db.insert(testItems).values([
    { id: newId(), schoolId: ACCOUNT.schoolId, testId: id, position: 0, kind: 'heading' as const, text: 'Část 1' },
    ...questionIds.map((questionId, index) => ({
      id: newId(), schoolId: ACCOUNT.schoolId, testId: id, position: index + 1, kind: 'question' as const,
      questionId, questionSnapshot: snapshots.get(questionId)!,
    })),
  ])
  return id
}

const itemsOf = (testId: string) =>
  db.select().from(testItems).where(eq(testItems.testId, testId)).orderBy(asc(testItems.position))

describe('make-up test', () => {
  it('has other questions from the same topics and the same points', async () => {
    const [one, two] = [await seedTopic(), await seedTopic()]
    const originals = [await seedQuestion(one.topicId, { points: 3 }), await seedQuestion(two.topicId, { points: 2 })]
    const others = [await seedQuestion(one.topicId, { points: 1 }), await seedQuestion(two.topicId, { points: 2 })]
    await seedQuestion(one.topicId, { points: 3, status: 'rejected' })
    const source = await seedTest(originals)

    const result = await createRetest(ACCOUNT, source)
    expect(result).toMatchObject({ replaced: 2, unmatched: 0 })
    const items = await itemsOf(result!.id)
    expect(items.map((item) => item.kind)).toEqual(['heading', 'question', 'question'])
    expect(items.slice(1).map((item) => item.questionId)).toEqual(others)
    expect(items.slice(1).map((item) => item.pointsOverride)).toEqual([3, 2])
    expect((await itemsOf(source)).slice(1).map((item) => item.questionId)).toEqual(originals)
    const [test] = await db.select().from(tests).where(eq(tests.id, result!.id))
    expect(test?.title).toBe('Vesmír – opravná')
  })

  it('keeps a question the topic has no other for, and says so', async () => {
    const [one, two] = [await seedTopic(), await seedTopic()]
    const lonely = await seedQuestion(one.topicId)
    const replaceable = await seedQuestion(two.topicId)
    await seedQuestion(two.topicId)
    const result = await createRetest(ACCOUNT, await seedTest([lonely, replaceable]))
    expect(result).toMatchObject({ replaced: 1, unmatched: 1 })
    expect((await itemsOf(result!.id))[1]?.questionId).toBe(lonely)
  })
})

describe('practice worksheet', () => {
  it('never carries a question of the test, not even an easier version of it', async () => {
    const { topicId } = await seedTopic()
    const original = await seedQuestion(topicId, { prompt: 'Ostrá' })
    await seedQuestion(topicId, { prompt: 'Lehčí ostrá', variantOf: original, difficulty: 1 })
    const second = await seedQuestion(topicId, { prompt: 'Druhá ostrá' })
    await seedQuestion(topicId, { prompt: 'Jiná' })
    const result = await createPractice(ACCOUNT, await seedTest([original, second]))
    expect(result).toMatchObject({ replaced: 1, unmatched: 1 })
    const items = await itemsOf(result!.id)
    expect(items.map((item) => parseQuestionSnapshot(item.questionSnapshot)?.payload.prompt)).toEqual(['Jiná'])
    const [sheet] = await db.select().from(tests).where(eq(tests.id, result!.id))
    expect(sheet).toMatchObject({ kind: 'pracovni_list', graded: false, topicId })
  })

  it('can be narrowed to some items', async () => {
    const [one, two] = [await seedTopic(), await seedTopic()]
    const source = await seedTest([await seedQuestion(one.topicId), await seedQuestion(two.topicId)])
    await seedQuestion(one.topicId, { prompt: 'Z první' })
    await seedQuestion(two.topicId, { prompt: 'Z druhé' })
    const result = await createPractice(ACCOUNT, source, [(await itemsOf(source))[2]!.id])
    const items = await itemsOf(result!.id)
    expect(items.map((item) => parseQuestionSnapshot(item.questionSnapshot)?.payload.prompt)).toEqual(['Z druhé'])
  })
})

describe('POST /api/tests/derive', () => {
  const call = (body: object) => POST(jsonReq('/api/tests/derive', 'POST', body))

  it('creates nothing when the bank has nothing else', async () => {
    const { topicId } = await seedTopic()
    const source = await seedTest([await seedQuestion(topicId)])
    const before = (await db.select({ id: tests.id }).from(tests)).length
    for (const kind of ['retest', 'practice']) expect((await call({ testId: source, kind })).status).toBe(409)
    expect((await db.select({ id: tests.id }).from(tests)).length).toBe(before)
  })

  it("a colleague's private test does not exist", async () => {
    const colleague = await seedAccount()
    // The caller here is a manager; privacy is about the scope, so the library is asked directly.
    const { topicId } = await seedTopic()
    const source = await seedTest([await seedQuestion(topicId)], { visibility: 'soukrome' })
    await seedQuestion(topicId)
    expect(await createRetest(colleague, source)).toBeNull()
    expect(await createPractice(colleague, source)).toBeNull()
    expect((await call({ testId: 'neexistuje', kind: 'retest' })).status).toBe(404)
  })
})
