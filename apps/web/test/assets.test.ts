import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { assets, db, questions, schools, testItems, tests } from '@/db'
import { newId } from '@/lib/ids'
import { cleanupUnusedImages } from '@/lib/editionMaintenance'
import { deleteQuestionsWithAssets, insertQuestions, loadQuestion } from '@/lib/questions'
import { ASSET_MAX_BYTES } from '@/lib/assetRules'
import { loadAsset, saveAsset } from '@/lib/assets'
import { buildQuestionSnapshots, loadRenderableTest } from '@/lib/tests'
import { POST } from '@/app/api/assets/route'
import { GET } from '@/app/api/assets/[id]/route'
import { ACCOUNT, seedTemplate, seedTopic } from './helpers'

/** Images in questions: stored for the school, printed from tests, cleaned up when unused. */

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAp0AMBh2Y6OQAAAABJRU5ErkJggg==', 'base64')
const upload = (body: Uint8Array) => POST(new Request('http://x/api/assets', { method: 'POST', body: Buffer.from(body) }))
const read = (id: string) => GET(new Request(`http://x/api/assets/${id}`), { params: Promise.resolve({ id }) })
const image = () => saveAsset(ACCOUNT, { mimeType: 'image/png', bytes: PNG })
const exists = async (id: string) => (await db.select({ id: assets.id }).from(assets).where(eq(assets.id, id))).length === 1

describe('question images', () => {
  it('are stored and served back with the type found in the file', async () => {
    const response = await upload(PNG)
    expect(response.status).toBe(200)
    const { id } = (await response.json()) as { id: string }
    const served = await read(id)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(served.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await served.arrayBuffer())).toEqual(PNG)
  })

  it('refuses anything but PNG and JPEG and anything too big', async () => {
    expect((await upload(Buffer.from('<svg onload="alert(1)"/>'))).status).toBe(400)
    expect((await upload(Buffer.concat([PNG, Buffer.alloc(ASSET_MAX_BYTES)]))).status).toBe(413)
  })

  it('does not exist for another school', async () => {
    const id = await image()
    expect(await loadAsset({ ...ACCOUNT, schoolId: 'jina-skola' }, id)).toBeNull()
    expect((await read('neexistuje')).status).toBe(404)
  })

  it('are printed, deleted with the question, but kept while a test holds them', async () => {
    const { topicId } = await seedTopic()
    const templateId = await seedTemplate()
    const [printed, source, attached] = [await image(), await image(), await image()]
    const [labelled, plain] = await insertQuestions(
      ACCOUNT,
      [
        {
          type: 'label_image', points: 1, difficulty: 1, blocks: [],
          payload: { prompt: 'Popiš mapu.', assetId: printed, sourceAssetId: source, spots: [{ x: 0.5, y: 0.5 }], labels: ['Praha'], ratio: 1 },
        },
        {
          type: 'short_answer', points: 1, difficulty: 1, blocks: [{ kind: 'image', assetId: attached, widthPercent: 60, ratio: 1 }],
          payload: { prompt: 'Co je na obrázku?', answer: 'hrad', acceptedAnswers: [] },
        },
      ],
      { topicId, source: 'manual' },
    )
    const testId = newId()
    const header = { school: '', subject: '', className: '', teacher: '', date: '', note: '' }
    await db.insert(tests).values({ id: testId, schoolId: ACCOUNT.schoolId, ownerId: ACCOUNT.userId, title: 'Mapa', templateId, header })
    await db.insert(testItems).values({
      id: newId(), schoolId: ACCOUNT.schoolId, testId, position: 0, kind: 'question', questionId: labelled,
      questionSnapshot: (await buildQuestionSnapshots(ACCOUNT, [labelled!])).get(labelled!)!,
    })
    const renderable = await loadRenderableTest(ACCOUNT, testId, { variant: 'A', withKey: false })
    expect(renderable!.assets[printed]).toMatch(/^data:image\/png;base64,/)

    await deleteQuestionsWithAssets(ACCOUNT, [labelled!, plain!])
    expect(await loadQuestion(ACCOUNT, plain!)).toBeNull()
    expect(await exists(attached)).toBe(false)
    expect(await exists(printed)).toBe(true)
    expect(await exists(source)).toBe(true)
  })

  it('unused ones go after a month, used ones stay', async () => {
    const { topicId } = await seedTopic()
    const [unused, used, fresh] = [await image(), await image(), await image()]
    await insertQuestions(
      ACCOUNT,
      [{
        type: 'short_answer', points: 1, difficulty: 1, blocks: [{ kind: 'image', assetId: used, widthPercent: 60 }],
        payload: { prompt: 'Co je na obrázku?', answer: 'hrad', acceptedAnswers: [] },
      }],
      { topicId },
    )
    const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
    for (const id of [unused, used]) await db.update(assets).set({ createdAt: old }).where(eq(assets.id, id))
    // The logo of a school is used too, though no question knows about it.
    const logo = await image()
    await db.update(assets).set({ createdAt: old }).where(eq(assets.id, logo))
    await db.update(schools).set({ look: { brand: '#01608e', accent: '#ed942e', logo: { assetId: logo, ratio: 1 } } })
    await cleanupUnusedImages()
    expect(await exists(logo)).toBe(true)
    await db.update(schools).set({ look: null })
    await cleanupUnusedImages()
    expect(await exists(logo)).toBe(false)
    expect(await Promise.all([unused, used, fresh].map(exists))).toEqual([false, true, true])
    await db.delete(questions).where(eq(questions.topicId, topicId))
  })
})
