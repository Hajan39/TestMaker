import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RenderableTest } from '@testmaker/core/schema'
import { EDITION_ID_PATTERN } from '@testmaker/core/pdf/protection'
import { MAX_UNIQUE_COPIES } from '@testmaker/core/pdf/protection'
import { db, pdfEditions, schools, testItems, tests } from '@/db'
import { findEditionTest, loadTestEditions } from '@/lib/editionAccess'
import { MAX_COPIES_BYTES } from '@/lib/editions'
import { newId } from '@/lib/ids'
import { loadEditionNotice } from '@/lib/editions'
import { signShareToken } from '@/lib/share'
import { isPublicPath } from '@/lib/session'
import { createSession } from '@/lib/user'
import { req, seedAccount, seedTemplate } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/**
 * PDF protection: a school switch (off by default) that makes every printed
 * test carry an edition id. Both ways a test becomes a PDF — the signed-in
 * print and the public print link — must issue an edition when it is on and
 * leave the PDF untouched when it is off.
 */

let cookie: string | undefined
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }),
  headers: async () => new Headers(),
}))

const render = vi.hoisted(() => vi.fn<(renderable: RenderableTest) => Promise<Buffer>>(async () => Buffer.from('%PDF-1.4 fake')))
const renderCopies = vi.hoisted(() =>
  vi.fn<(copies: RenderableTest[]) => Promise<Buffer>>(async () => Buffer.from('%PDF-1.4 copies')),
)
vi.mock('@testmaker/core/pdf/node', () => ({ renderTestToBuffer: render, renderCopiesToBuffer: renderCopies }))

const { GET: printPdf } = await import('@/app/api/tests/[id]/pdf/route')
const { GET: publicPdf } = await import('@/app/api/tisk/[token]/route')

const SECRET = 'tajemstvi-pro-vydani'
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) })

let templateId: string
let author: Awaited<ReturnType<typeof seedAccount>>

beforeAll(async () => {
  templateId = await seedTemplate()
  author = await seedAccount()
})

beforeEach(async () => {
  vi.stubEnv('AUTH_SECRET', SECRET)
  vi.stubEnv('APP_URL', 'https://testmaker.skola.cz')
  await db.delete(pdfEditions)
  await db.update(schools).set({ pdfProtection: false }).where(eq(schools.id, TEST_SCHOOL_ID))
  cookie = /tm_relace=([^;]+)/.exec(await createSession(author.userId))?.[1]
})

afterEach(() => {
  cookie = undefined
  render.mockClear()
  renderCopies.mockClear()
  vi.unstubAllEnvs()
})

async function seedTest(): Promise<string> {
  const id = newId()
  await db.insert(tests).values({
    id,
    schoolId: TEST_SCHOOL_ID,
    ownerId: author.userId,
    title: 'Dýchací soustava',
    templateId,
    header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
    variants: 2,
    visibility: 'skola',
  })
  return id
}

const protectOn = () => db.update(schools).set({ pdfProtection: true }).where(eq(schools.id, TEST_SCHOOL_ID))
const lastRendered = () => render.mock.calls.at(-1)![0]

describe('PDF protection', () => {
  it('is off by default: the PDF renders without protection and no edition is stored', async () => {
    const id = await seedTest()
    const response = await printPdf(req(`/api/tests/${id}/pdf?variant=A`), params({ id }))
    expect(response.status).toBe(200)
    expect(lastRendered().protection).toBeUndefined()
    expect(await db.select().from(pdfEditions)).toEqual([])
  })

  it('when on, every print issues its own edition — id, test, school, variant, no content', async () => {
    await protectOn()
    const id = await seedTest()

    await printPdf(req(`/api/tests/${id}/pdf?variant=A`), params({ id }))
    const first = lastRendered().protection!
    await printPdf(req(`/api/tests/${id}/pdf?variant=B&filled=1`), params({ id }))
    const second = lastRendered().protection!

    expect(first.editionId).toMatch(EDITION_ID_PATTERN)
    expect(second.editionId).not.toBe(first.editionId)
    expect(first.verifyUrl).toBe(`https://testmaker.skola.cz/vydani/${first.editionId}`)
    const [school] = await db.select({ name: schools.name }).from(schools).where(eq(schools.id, TEST_SCHOOL_ID))
    expect(first.schoolName).toBe(school!.name)

    const rows = await db.select().from(pdfEditions)
    expect(rows.map(({ id: editionId, schoolId, testId, variant }) => ({ editionId, schoolId, testId, variant })).sort((a, b) => a.variant.localeCompare(b.variant))).toEqual([
      { editionId: first.editionId, schoolId: TEST_SCHOOL_ID, testId: id, variant: 'A' },
      { editionId: second.editionId, schoolId: TEST_SCHOOL_ID, testId: id, variant: 'B' },
    ])
  })

  it('the public print link is protected the same way', async () => {
    await protectOn()
    const id = await seedTest()
    const token = await signShareToken({ t: id, s: TEST_SCHOOL_ID, exp: Date.now() + 60_000 }, SECRET)
    cookie = undefined

    const response = await publicPdf(req(`/api/tisk/${token}?varianta=B`), params({ token }))
    expect(response.status).toBe(200)
    const { editionId } = lastRendered().protection!
    const [row] = await db.select().from(pdfEditions).where(eq(pdfEditions.id, editionId))
    expect(row).toMatchObject({ testId: id, schoolId: TEST_SCHOOL_ID, variant: 'B' })
  })

  it('the edition is only reserved while the PDF renders and issued once the file exists', async () => {
    await protectOn()
    const id = await seedTest()
    let during: string | undefined
    render.mockImplementationOnce(async (renderable) => {
      const [row] = await db.select().from(pdfEditions).where(eq(pdfEditions.id, renderable.protection!.editionId))
      during = row?.status
      return Buffer.from('%PDF-1.4 fake')
    })

    expect((await printPdf(req(`/api/tests/${id}/pdf`), params({ id }))).status).toBe(200)
    expect(during).toBe('pending')
    expect(await db.select().from(pdfEditions)).toMatchObject([{ status: 'issued', protected: true }])
  })

  it('prints at the same moment each get their own edition', async () => {
    await protectOn()
    const id = await seedTest()
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, index) => printPdf(req(`/api/tests/${id}/pdf?variant=${index % 2 ? 'B' : 'A'}`), params({ id }))),
    )
    expect(responses.every((response) => response.status === 200)).toBe(true)
    const rows = await db.select().from(pdfEditions)
    expect(new Set(rows.map((row) => row.id)).size).toBe(8)
    expect(rows.every((row) => row.status === 'issued')).toBe(true)
    expect(rows.filter((row) => row.variant === 'B')).toHaveLength(4)
    // Every PDF carries exactly the id that was stored for it.
    expect(render.mock.calls.map(([renderable]) => renderable.protection!.editionId).sort()).toEqual(rows.map((row) => row.id).sort())
  })

  it('a failed render leaves no edition behind', async () => {
    await protectOn()
    const id = await seedTest()
    render.mockRejectedValueOnce(new Error('font missing'))

    const response = await printPdf(req(`/api/tests/${id}/pdf?variant=A`), params({ id }))
    expect(response.status).toBe(500)
    expect(lastRendered().protection!.editionId).toMatch(EDITION_ID_PATTERN)
    expect(await db.select().from(pdfEditions)).toEqual([])
  })

  it('a test the scope cannot see issues no edition', async () => {
    await protectOn()
    const response = await printPdf(req('/api/tests/neexistuje/pdf'), params({ id: 'neexistuje' }))
    expect(response.status).toBe(404)
    expect(render).not.toHaveBeenCalled()
    expect(await db.select().from(pdfEditions)).toEqual([])
  })
})

describe('what an edition number tells', () => {
  const headings = async (testId: string, texts: string[]) => {
    await db.delete(testItems).where(eq(testItems.testId, testId))
    await db.insert(testItems).values(
      texts.map((text, position) => ({ id: newId(), schoolId: TEST_SCHOOL_ID, testId, position, kind: 'heading' as const, text })),
    )
  }
  const print = async (id: string, variant: 'A' | 'B') => {
    expect((await printPdf(req(`/api/tests/${id}/pdf?variant=${variant}`), params({ id }))).status).toBe(200)
    return lastRendered()
  }

  it('leads to the very test and variant that was printed, also after the test was rearranged', async () => {
    await protectOn()
    const id = await seedTest()
    await headings(id, ['Savci', 'Ptáci'])
    const papers = [await print(id, 'A'), await print(id, 'B')]
    await headings(id, ['Ptáci', 'Savci'])
    papers.push(await print(id, 'B'), await print(id, 'A'))
    // The papers really differ: headings keep their place in both variants.
    expect(papers.map((paper) => paper.items.map((item) => item.text).join())).toEqual([
      'Savci,Ptáci',
      'Savci,Ptáci',
      'Ptáci,Savci',
      'Ptáci,Savci',
    ])

    for (const paper of papers) {
      const editionId = paper.protection!.editionId
      expect(await findEditionTest(author, editionId)).toBe(id)
      const [row] = await db.select().from(pdfEditions).where(eq(pdfEditions.id, editionId))
      expect(row!.variant).toBe(paper.variant)
    }
  })

  it('printing the same thing again is another edition of the same test, not another test', async () => {
    await protectOn()
    const id = await seedTest()
    const numbers = [await print(id, 'A'), await print(id, 'A'), await print(id, 'A')].map((paper) => paper.protection!.editionId)
    expect(new Set(numbers).size).toBe(3)
    const history = (await loadTestEditions(author, id))!
    expect(history.editions.map((edition) => edition.id).sort()).toEqual([...numbers].sort())
    // A plain download may be printed any number of times; it claims no copy number.
    expect(history.editions.every((edition) => edition.copyNumber === null && edition.batchId === null)).toBe(true)
  })

  it('the paper and the public page give away neither the test’s id nor its author', async () => {
    await protectOn()
    const id = await seedTest()
    const { protection } = await print(id, 'B')
    expect(Object.keys(protection!).sort()).toEqual(['editionId', 'schoolName', 'verifyUrl'])
    const printed = JSON.stringify(protection)
    for (const secret of [id, author.userId, TEST_SCHOOL_ID]) expect(printed).not.toContain(secret)
    expect(Object.keys((await loadEditionNotice(protection!.editionId))!).sort()).toEqual(['createdAt', 'tracked'])
  })
})

describe('unique copies', () => {
  const copiesReq = (id: string, query: string) => printPdf(req(`/api/tests/${id}/pdf?${query}`), params({ id }))
  const lastCopies = () => renderCopies.mock.calls.at(-1)![0]

  it('one file of N copies, each its own edition with a copy number, the variants alternating', async () => {
    await protectOn()
    const id = await seedTest()
    const response = await copiesReq(id, 'kopie=5&varianty=stridat')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain(encodeURIComponent('5 unikátních kopií'))

    const copies = lastCopies()
    expect(copies).toHaveLength(5)
    expect(copies.map((copy) => copy.variant)).toEqual(['A', 'B', 'A', 'B', 'A'])
    expect(copies.map((copy) => copy.protection!.copy)).toEqual([1, 2, 3, 4, 5].map((number) => ({ number, total: 5 })))
    // Only the pupil version: no key, nothing filled in.
    expect(copies.every((copy) => !copy.withKey && !copy.filled)).toBe(true)
    const ids = copies.map((copy) => copy.protection!.editionId)
    expect(new Set(ids).size).toBe(5)

    const rows = await db.select().from(pdfEditions)
    expect(rows).toHaveLength(5)
    expect(new Set(rows.map((row) => row.batchId)).size).toBe(1)
    expect(rows.map((row) => [row.id, row.copyNumber, row.copyTotal, row.variant]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual(
      ids.map((editionId, index) => [editionId, index + 1, 5, index % 2 ? 'B' : 'A']),
    )
  })

  it('all copies in one chosen variant', async () => {
    await protectOn()
    const id = await seedTest()
    await copiesReq(id, 'kopie=3&varianty=B')
    expect(lastCopies().map((copy) => copy.variant)).toEqual(['B', 'B', 'B'])
  })

  it('without the school’s protection there are no unique copies — and no editions', async () => {
    const id = await seedTest()
    const response = await copiesReq(id, 'kopie=3')
    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/zapnutou ochranu PDF/)
    expect(renderCopies).not.toHaveBeenCalled()
    expect(await db.select().from(pdfEditions)).toEqual([])
  })

  it.each(['0', String(MAX_UNIQUE_COPIES + 1), 'nesmysl', '2.5'])('kopie=%s is refused', async (count) => {
    await protectOn()
    const id = await seedTest()
    const response = await copiesReq(id, `kopie=${count}`)
    expect(response.status).toBe(400)
    expect(await db.select().from(pdfEditions)).toEqual([])
  })

  it('the whole batch is issued together once the file exists', async () => {
    await protectOn()
    const id = await seedTest()
    let during: string[] = []
    renderCopies.mockImplementationOnce(async () => {
      during = (await db.select().from(pdfEditions)).map((row) => row.status)
      return Buffer.from('%PDF-1.4 copies')
    })
    expect((await copiesReq(id, 'kopie=5&varianty=stridat')).status).toBe(200)
    expect(during).toEqual(Array(5).fill('pending'))
    const rows = await db.select().from(pdfEditions)
    expect(rows.map((row) => row.status)).toEqual(Array(5).fill('issued'))
    expect(new Set(rows.map((row) => row.id)).size).toBe(5)
    // Each copy's QR leads to its own edition.
    const urls = renderCopies.mock.calls.at(-1)![0].map((copy) => copy.protection!.verifyUrl)
    expect(urls.sort()).toEqual(rows.map((row) => `https://testmaker.skola.cz/vydani/${row.id}`).sort())
  })

  it('a failed render or a file too big leaves no edition of the batch behind', async () => {
    await protectOn()
    const id = await seedTest()
    renderCopies.mockRejectedValueOnce(new Error('font missing'))
    expect((await copiesReq(id, 'kopie=4')).status).toBe(500)
    expect(await db.select().from(pdfEditions)).toEqual([])

    renderCopies.mockResolvedValueOnce(Buffer.alloc(MAX_COPIES_BYTES * 2))
    const tooBig = await copiesReq(id, 'kopie=30')
    expect(tooBig.status).toBe(413)
    expect((await tooBig.json()).error).toMatch(/nejvýš po 15/)
    expect(await db.select().from(pdfEditions)).toEqual([])
  })

  it('a test the scope cannot see makes no copies', async () => {
    await protectOn()
    const response = await copiesReq('neexistuje', 'kopie=3')
    expect(response.status).toBe(404)
    expect(await db.select().from(pdfEditions)).toEqual([])
  })
})

describe('public notice page', () => {
  it('knows only whether an edition exists and when it was issued', async () => {
    await protectOn()
    const id = await seedTest()
    await printPdf(req(`/api/tests/${id}/pdf`), params({ id }))
    const { editionId } = lastRendered().protection!

    const notice = await loadEditionNotice(editionId)
    expect(Object.keys(notice!).sort()).toEqual(['createdAt', 'tracked'])
    expect(await loadEditionNotice('TM-2222-2222')).toBeNull()
    expect(await loadEditionNotice("TM-7K4P-29QX' or 1=1")).toBeNull()
  })

  it('is reachable without sign-in, nothing next to it is', () => {
    expect(isPublicPath('/vydani/TM-7K4P-29QX')).toBe(true)
    expect(isPublicPath('/vydani')).toBe(false)
    expect(isPublicPath('/vydanikniha')).toBe(false)
  })
})
