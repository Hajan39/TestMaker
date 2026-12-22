import { describe, expect, it } from 'vitest'
import { BUILT_IN_TEMPLATES } from '@testmaker/core/schema'
import { db, grades, schools, templates, testItems, tests, topics, users } from '@/db'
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

  it("prefers the topic's own grade and leaves another school's tests out of it", async () => {
    const { subjectId, gradeId, topicId } = await seedTopic()
    const otherGrade = newId()
    await db.insert(grades).values({ id: otherGrade, schoolId: TEST_SCHOOL_ID, subjectId, name: '9. ročník' })
    const far = await siblingTopic(otherGrade)
    await seedQuestion(far, { prompt: 'Ruční z devítky', source: 'manual', status: 'approved' })
    const near = await siblingTopic(gradeId)
    await seedQuestion(near, { prompt: 'Ruční z téže třídy', source: 'manual', status: 'approved' })
    const foreignUse = await seedQuestion(near, { prompt: 'Použitá jen cizí školou', source: 'ai', status: 'approved' })
    await db.insert(schools).values({ id: 'cizi-skola-styl', name: 'Cizí', slug: 'cizi-styl' }).onConflictDoNothing()
    const template = newId()
    const builtIn = BUILT_IN_TEMPLATES[0]!
    await db.insert(templates).values({ id: template, schoolId: 'cizi-skola-styl', slug: builtIn.slug, name: builtIn.name, config: builtIn.config })
    const test = newId()
    await db
      .insert(users)
      .values({ id: 'cizi-ucitelka-styl', schoolId: 'cizi-skola-styl', email: 'cizi-styl@localhost', name: 'Cizí', role: 'ucitelka' })
      .onConflictDoNothing()
    await db.insert(tests).values({
      id: test,
      schoolId: 'cizi-skola-styl',
      ownerId: 'cizi-ucitelka-styl',
      title: 'Cizí',
      templateId: template,
      header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
    })
    await db.insert(testItems).values({ id: newId(), schoolId: 'cizi-skola-styl', testId: test, position: 0, kind: 'question', questionId: foreignUse })

    const one = await loadStyleSample(ACCOUNT, topicId, 1)
    expect(one).toContain('Ruční z téže třídy')
    const all = await loadStyleSample(ACCOUNT, topicId)
    expect(all).toContain('Ruční z devítky')
    expect(all).not.toContain('Použitá jen cizí školou')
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
