import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RenderableTest } from '@testmaker/core/schema'
import { EDITION_ID_PATTERN } from '@testmaker/core/pdf/protection'
import { db, pdfEditions, schools, tests } from '@/db'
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
vi.mock('@testmaker/core/pdf/node', () => ({ renderTestToBuffer: render }))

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
