import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { db, topicOutcomes, topics } from '@/db'
import { TABLE_ORDER } from '@/lib/backup'
import { addOutcomes, assignTopics, deleteOutcome, loadGradeOutcomes, loadTopicOutcomes } from '@/lib/outcomes'
import { POST as MERGE } from '@/app/api/topics/route'
import { newId } from '@/lib/ids'
import { ACCOUNT, jsonReq, seedQuestion, seedTopic } from './helpers'

/** Expected outcomes of a class: pasted by the school, covered through topics. */

async function gradeOf(topicId: string) {
  const [row] = await db.select({ gradeId: topics.gradeId }).from(topics).where(eq(topics.id, topicId))
  return row!.gradeId
}
const foreign = { ...ACCOUNT, schoolId: 'jina-skola' }

describe('outcomes of a class', () => {
  it('are added, and pasting again corrects the text but keeps the topics', async () => {
    const { topicId } = await seedTopic()
    const gradeId = await gradeOf(topicId)
    expect(await addOutcomes(ACCOUNT, gradeId, 'X-9-1-01 první\nX-9-1-02 druhý')).toEqual({ added: 2, updated: 0 })
    const [first] = (await loadGradeOutcomes(ACCOUNT, gradeId))!.outcomes
    expect(await assignTopics(ACCOUNT, first!.id, [topicId])).toBe(true)
    expect(await addOutcomes(ACCOUNT, gradeId, 'X-9-1-01 opravený\nX-9-1-03 třetí')).toEqual({ added: 1, updated: 1 })
    const { outcomes } = (await loadGradeOutcomes(ACCOUNT, gradeId))!
    expect(outcomes.map(({ code, text, topicIds }) => [code, text, topicIds])).toEqual([
      ['X-9-1-01', 'opravený', [topicId]],
      ['X-9-1-02', 'druhý', []],
      ['X-9-1-03', 'třetí', []],
    ])
  })

  it('count approved questions of the topics and take topics of this class only', async () => {
    const [here, elsewhere] = [await seedTopic(), await seedTopic({ subject: 'JINÝ PŘEDMĚT', topic: 'Jinde' })]
    const gradeId = await gradeOf(here.topicId)
    await seedQuestion(here.topicId)
    await seedQuestion(here.topicId, { status: 'rejected' })
    await addOutcomes(ACCOUNT, gradeId, 'jen text výstupu')
    const outcome = (await loadGradeOutcomes(ACCOUNT, gradeId))!.outcomes.find((row) => row.text === 'jen text výstupu')!
    await assignTopics(ACCOUNT, outcome.id, [here.topicId, elsewhere.topicId])
    const data = (await loadGradeOutcomes(ACCOUNT, gradeId))!
    expect(data.outcomes.find((row) => row.id === outcome.id)?.topicIds).toEqual([here.topicId])
    expect(data.topics.find((topic) => topic.id === here.topicId)?.questionCount).toBe(1)
    expect((await loadTopicOutcomes(ACCOUNT, here.topicId)).map((row) => row.id)).toEqual([outcome.id])
  })

  it('look missing to another school', async () => {
    const { topicId } = await seedTopic()
    const gradeId = await gradeOf(topicId)
    await addOutcomes(ACCOUNT, gradeId, 'Z-1-1-01 cizí')
    const outcome = (await loadGradeOutcomes(ACCOUNT, gradeId))!.outcomes.at(-1)!
    expect(await loadGradeOutcomes(foreign, gradeId)).toBeNull()
    expect(await addOutcomes(foreign, gradeId, 'Z-1-1-02 nic')).toBeNull()
    expect(await assignTopics(foreign, outcome.id, [topicId])).toBe(false)
    expect(await deleteOutcome(foreign, outcome.id)).toBe(false)
    expect(await deleteOutcome(ACCOUNT, outcome.id)).toBe(true)
  })

  it('follow the questions when topics are merged', async () => {
    const { topicId: target } = await seedTopic()
    const gradeId = await gradeOf(target)
    const source = newId()
    await db.insert(topics).values({ id: source, schoolId: ACCOUNT.schoolId, gradeId, name: `Zdroj ${source}` })
    await addOutcomes(ACCOUNT, gradeId, `S-1-1-01 společný ${source}\nS-1-1-02 jen zdroj ${source}`)
    const rows = (await loadGradeOutcomes(ACCOUNT, gradeId))!.outcomes.filter((row) => row.text.includes(source))
    await assignTopics(ACCOUNT, rows[0]!.id, [source, target])
    await assignTopics(ACCOUNT, rows[1]!.id, [source])
    expect((await MERGE(jsonReq('/api/topics', 'POST', { sourceId: source, targetId: target }))).status).toBe(200)
    const links = await db.select().from(topicOutcomes).where(eq(topicOutcomes.topicId, target))
    expect(links.filter((link) => rows.some((row) => row.id === link.outcomeId))).toHaveLength(2)
  })

  it('are backed up after the topics', () => {
    expect(TABLE_ORDER.indexOf('topics')).toBeLessThan(TABLE_ORDER.indexOf('outcomes'))
    expect(TABLE_ORDER.indexOf('outcomes')).toBeLessThan(TABLE_ORDER.indexOf('topic_outcomes'))
  })
})
