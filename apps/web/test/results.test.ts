import { asc, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { db, testItems, testResultItems, tests, users } from '@/db'
import { newId } from '@/lib/ids'
import { generateForTopic } from '@/lib/generation'
import { loadQuestionSuccess, loadTestResults, loadWeakSpots } from '@/lib/results'
import { buildQuestionSnapshots } from '@/lib/tests'
import { TABLE_ORDER } from '@/lib/backup'
import { DELETE, POST } from '@/app/api/tests/[id]/results/route'
import { DELETE as DELETE_TEST, PUT as PUT_TEST } from '@/app/api/tests/route'
import { ACCOUNT, jsonReq, seedAccount, seedMaterial, seedQuestion, seedTemplate, seedTopic } from './helpers'

/** How a class did: counts per question, visible to their author, summed in the bank. */

const header = { school: '', subject: '', className: '', teacher: '', date: '', note: '' }
let templateId: string
beforeAll(async () => {
  templateId = await seedTemplate()
})

async function seedTest(questionIds: string[], ownerId = ACCOUNT.userId, visibility: 'skola' | 'soukrome' = 'skola') {
  const id = newId()
  const snapshots = await buildQuestionSnapshots(ACCOUNT, questionIds)
  await db.insert(tests).values({ id, schoolId: ACCOUNT.schoolId, ownerId, visibility, title: 'Vesmír', templateId, header })
  const items = questionIds.map((questionId, position) => ({
    id: newId(), schoolId: ACCOUNT.schoolId, testId: id, position, kind: 'question' as const, questionId,
    questionSnapshot: snapshots.get(questionId)!,
  }))
  await db.insert(testItems).values(items)
  return { id, items: items.map((item) => item.id) }
}

const params = (id: string) => ({ params: Promise.resolve({ id }) })
const save = (testId: string, body: unknown) =>
  POST(jsonReq(`http://x/api/tests/${testId}/results`, 'POST', body), params(testId))

describe('results of a class', () => {
  it('are saved, corrected and deleted', async () => {
    const { topicId } = await seedTopic()
    const test = await seedTest([await seedQuestion(topicId), await seedQuestion(topicId)])
    const response = await save(test.id, { label: '6. A', pupils: 20, wrong: { [test.items[0]!]: 12, cizi: 3 } })
    expect(response.status).toBe(200)
    const { id } = (await response.json()) as { id: string }
    expect(await loadTestResults(ACCOUNT, test.id)).toMatchObject([
      { id, label: '6. A', pupils: 20, wrong: { [test.items[0]!]: 12, [test.items[1]!]: 0 } },
    ])

    expect((await save(test.id, { id, label: '6. B', pupils: 10, wrong: { [test.items[1]!]: 1 } })).status).toBe(200)
    expect(await loadTestResults(ACCOUNT, test.id)).toMatchObject([
      { id, label: '6. B', pupils: 10, wrong: { [test.items[0]!]: 0, [test.items[1]!]: 1 } },
    ])

    const remove = () => DELETE(new Request(`http://x/api/tests/${test.id}/results?id=${id}`, { method: 'DELETE' }), params(test.id))
    expect((await remove()).status).toBe(200)
    expect((await remove()).status).toBe(404)
    expect(await db.select().from(testResultItems).where(eq(testResultItems.resultId, id))).toEqual([])
  })

  it('refuses more wrong answers than pupils', async () => {
    const { topicId } = await seedTopic()
    const test = await seedTest([await seedQuestion(topicId)])
    const response = await save(test.id, { label: '6. A', pupils: 5, wrong: { [test.items[0]!]: 6 } })
    expect(response.status).toBe(400)
    expect(await loadTestResults(ACCOUNT, test.id)).toEqual([])
  })

  it('stay private to their author and out of a colleague’s private test', async () => {
    const colleague = await seedAccount({ role: 'ucitelka' })
    const { topicId } = await seedTopic()
    const shared = await seedTest([await seedQuestion(topicId)], colleague.userId)
    const hidden = await seedTest([await seedQuestion(topicId)], colleague.userId, 'soukrome')
    const mine = { ...ACCOUNT, role: 'ucitelka' as const }
    expect((await save(shared.id, { label: 'Moje', pupils: 12, wrong: {} })).status).toBe(200)
    const theirs = { ...ACCOUNT, userId: colleague.userId, role: 'ucitelka' as const }
    expect(await loadTestResults(mine, shared.id)).toHaveLength(1)
    expect(await loadTestResults(theirs, shared.id)).toEqual([])
    // The signed-in account of the tests is an administrator, so check the rule itself.
    const { saveTestResult } = await import('@/lib/results')
    expect(await saveTestResult(mine, hidden.id, { label: 'X', pupils: 12, wrong: {} })).toBeNull()
    const [record] = await loadTestResults(mine, shared.id)
    expect(await saveTestResult(theirs, shared.id, { id: record!.id, label: 'X', pupils: 1, wrong: {} })).toBeNull()
    expect((await db.select().from(users).where(eq(users.id, colleague.userId))).length).toBe(1)
  })

  it('survive saving the test again; the bank keeps the counts after the test is deleted', async () => {
    const { topicId } = await seedTopic()
    const questionId = await seedQuestion(topicId)
    const test = await seedTest([questionId])
    await save(test.id, { label: '6. A', pupils: 20, wrong: { [test.items[0]!]: 5 } })
    const [item] = await db.select().from(testItems).where(eq(testItems.testId, test.id)).orderBy(asc(testItems.position))
    const put = await PUT_TEST(
      jsonReq('/api/tests', 'PUT', {
        id: test.id, title: 'Vesmír 2', templateId, header, items: [{ id: item!.id, kind: 'question', questionId }],
      }),
    )
    expect(put.status).toBe(200)
    expect((await loadTestResults(ACCOUNT, test.id))[0]?.wrong).toEqual({ [item!.id]: 5 })
    await DELETE_TEST(new Request(`http://x/api/tests?id=${test.id}`, { method: 'DELETE' }))
    expect(await loadQuestionSuccess(ACCOUNT, topicId)).toEqual({ [questionId]: { pupils: 20, wrong: 5 } })
  })
})

describe('success of bank questions', () => {
  it('sums classes, waits for enough pupils and stays in the school', async () => {
    const { topicId } = await seedTopic()
    const [often, rarely] = [await seedQuestion(topicId), await seedQuestion(topicId)]
    const both = await seedTest([often, rarely])
    await save(both.id, { label: 'A', pupils: 6, wrong: { [both.items[0]!]: 4 } })
    expect(await loadQuestionSuccess(ACCOUNT, topicId)).toEqual({})
    const one = await seedTest([often])
    await save(one.id, { label: 'B', pupils: 6, wrong: { [one.items[0]!]: 4 } })
    expect(await loadQuestionSuccess(ACCOUNT, topicId)).toEqual({ [often]: { pupils: 12, wrong: 8 } })
    expect(await loadQuestionSuccess({ ...ACCOUNT, schoolId: 'jina-skola' }, topicId)).toEqual({})
  })

  it('weak questions reach generation, suspicious ones do not', async () => {
    const { topicId } = await seedTopic()
    await seedMaterial(topicId, { text: 'Měsíc obíhá kolem Země. '.repeat(40) })
    const weak = await seedQuestion(topicId, { prompt: 'Co obíhá kolem Země?' })
    const suspicious = await seedQuestion(topicId, { prompt: 'Co je to?' })
    const test = await seedTest([weak, suspicious])
    await save(test.id, { label: 'A', pupils: 20, wrong: { [test.items[0]!]: 12, [test.items[1]!]: 19 } })
    const spots = await loadWeakSpots(ACCOUNT, topicId)
    expect(spots).toHaveLength(1)
    expect(spots[0]).toContain('Co obíhá kolem Země?')
    let asked: string[] | undefined
    await generateForTopic(ACCOUNT, topicId, { count: 1, types: ['open'], difficulty: 'mix' } as never, {
      generate: (async (request: { weakSpots?: string[] }) => {
        asked = request.weakSpots
        return { questions: [], rejected: [], similar: 0, failedCalls: [], models: [] }
      }) as never,
    })
    expect(asked).toEqual(spots)
  })
})

it('results are part of the backup, after the tests they point at', () => {
  const at = (name: (typeof TABLE_ORDER)[number]) => TABLE_ORDER.indexOf(name)
  expect(at('tests')).toBeLessThan(at('test_results'))
  expect(at('test_results')).toBeLessThan(at('test_result_items'))
})
