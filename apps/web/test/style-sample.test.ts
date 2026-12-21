import { describe, expect, it } from 'vitest'
import { db, testItems, tests, topics } from '@/db'
import { generateForTopic } from '@/lib/generation'
import { newId } from '@/lib/ids'
import { loadStyleSample } from '@/lib/questions'
import { ACCOUNT, seedMaterial, seedQuestion, seedTemplate, seedTopic } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/**
 * The style sample for the model: questions the school's teachers evidently
 * stand behind. A plain generated question nobody touched is no model to
 * follow, and neither is anything from another subject.
 */

async function siblingTopic(gradeId: string): Promise<string> {
  const id = newId()
  await db.insert(topics).values({ id, schoolId: TEST_SCHOOL_ID, gradeId, name: `Sousední téma ${id}` })
  return id
}

describe('style sample', () => {
  it('takes hand-written questions and ones used in a test, from other topics of the subject', async () => {
    const { gradeId, topicId } = await seedTopic()
    const sibling = await siblingTopic(gradeId)
    await seedQuestion(sibling, { prompt: 'Ručně psaná otázka', source: 'manual', status: 'approved' })
    const used = await seedQuestion(sibling, { prompt: 'Otázka z písemky', source: 'ai', status: 'approved' })
    await seedQuestion(sibling, { prompt: 'Nepoužitá generovaná', source: 'ai', status: 'approved' })
    await seedQuestion(sibling, { prompt: 'Smazaná ruční', source: 'manual', status: 'rejected' })
    await seedQuestion(topicId, { prompt: 'Ruční z téhož tématu', source: 'manual', status: 'approved' })
    const other = await seedTopic()
    await seedQuestion(other.topicId, { prompt: 'Ruční z jiného předmětu', source: 'manual', status: 'approved' })

    const templateId = await seedTemplate()
    const testId = newId()
    await db.insert(tests).values({
      id: testId,
      schoolId: TEST_SCHOOL_ID,
      ownerId: ACCOUNT.userId,
      title: 'Písemka',
      templateId,
      header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
    })
    await db.insert(testItems).values({ id: newId(), schoolId: TEST_SCHOOL_ID, testId, position: 0, kind: 'question', questionId: used })

    const sample = await loadStyleSample(ACCOUNT, topicId)
    expect(sample).toContain('Ručně psaná otázka')
    expect(sample).toContain('Otázka z písemky')
    expect(sample).not.toContain('Nepoužitá generovaná')
    expect(sample).not.toContain('Smazaná ruční')
    expect(sample).not.toContain('Ruční z téhož tématu')
    expect(sample).not.toContain('Ruční z jiného předmětu')
    // Hand-written goes first.
    expect(sample!.indexOf('Ručně psaná otázka')).toBeLessThan(sample!.indexOf('Otázka z písemky'))
  })

  it('is absent while the subject has nothing to show', async () => {
    const { topicId } = await seedTopic()
    expect(await loadStyleSample(ACCOUNT, topicId)).toBeUndefined()
  })

  it('reaches the model with the generation request', async () => {
    const { gradeId, topicId } = await seedTopic()
    await seedMaterial(topicId, { text: 'Fotosyntéza probíhá v chloroplastech zelených rostlin. '.repeat(10) })
    await seedQuestion(await siblingTopic(gradeId), { prompt: 'Vzorová ruční otázka', source: 'manual', status: 'approved' })

    let seen: string | undefined
    await generateForTopic(
      ACCOUNT,
      topicId,
      { count: 1, types: ['single_choice'], difficulty: 2, mode: 'add' },
      {
        generate: async (request) => {
          seen = request.styleSample
          return { questions: [], rejected: [], chunks: 1, failedCalls: [], similar: 0, models: [] }
        },
      },
    )
    expect(seen).toContain('Vzorová ruční otázka')
  })
})
