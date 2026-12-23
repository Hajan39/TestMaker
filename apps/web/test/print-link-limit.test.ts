import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, rateLimits, tests } from '@/db'
import { cleanupRateLimits } from '@/lib/editionMaintenance'
import { newId } from '@/lib/ids'
import { signShareToken } from '@/lib/share'
import { takeFromSharedLimit } from '@/lib/sharedRateLimit'
import { req, seedAccount, seedTemplate } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/**
 * The public print link renders a PDF for anyone holding it. Its allowance is
 * per test, common to all server instances, and must not know who is asking.
 */

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }))
const render = vi.hoisted(() => vi.fn(async () => Buffer.from('%PDF-1.4 fake')))
vi.mock('@testmaker/core/pdf/node', () => ({ renderTestToBuffer: render }))

const { GET } = await import('@/app/api/tisk/[token]/route')

const LIMIT = 150
const WINDOW_MS = 5 * 60_000
const SECRET = 'tajemstvi-pro-limity'

beforeEach(() => vi.stubEnv('AUTH_SECRET', SECRET))
afterEach(async () => {
  render.mockClear()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  await db.delete(rateLimits)
})

async function printableTest(): Promise<{ id: string; token: string; key: string }> {
  const { userId } = await seedAccount()
  const id = newId()
  await db.insert(tests).values({
    id,
    schoolId: TEST_SCHOOL_ID,
    ownerId: userId,
    title: 'Savci',
    templateId: await seedTemplate(),
    header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
    variants: 2,
  })
  const token = await signShareToken({ t: id, s: TEST_SCHOOL_ID, exp: Date.now() + 60 * 60_000 }, SECRET)
  return { id, token, key: `tisk:${TEST_SCHOOL_ID}:${id}` }
}

const download = (token: string, variant: 'A' | 'B' = 'A', headers: Record<string, string> = {}, get = GET) =>
  get(req(`/api/tisk/${token}?varianta=${variant}`, { headers }), { params: Promise.resolve({ token }) })

/** Fills the test's window up to `count` without rendering that many times. */
const fill = (key: string, count: number, startedAt = Date.now()) =>
  db.insert(rateLimits).values({ key, windowStartedAt: startedAt, count })

describe('print link limit', () => {
  it('lets a whole class take both variants', async () => {
    const { token } = await printableTest()
    const answers = await Promise.all(
      Array.from({ length: 60 }, (_, index) => download(token, index % 2 ? 'B' : 'A')),
    )
    expect(answers.map((answer) => answer.status)).toEqual(Array(60).fill(200))
    expect(answers[0]!.headers.get('content-type')).toBe('application/pdf')
  })

  it('the last place is a PDF, the next request is 429 with the time left', async () => {
    const { token, key } = await printableTest()
    await fill(key, LIMIT - 1, Date.now() - 60_000)
    expect((await download(token)).status).toBe(200)

    render.mockClear()
    const refused = await download(token)
    expect(refused.status).toBe(429)
    const wait = Number(refused.headers.get('retry-after'))
    expect(wait).toBeGreaterThan(230)
    expect(wait).toBeLessThanOrEqual(240)
    expect(await refused.text()).toContain('stažení')
    expect(render).not.toHaveBeenCalled()
  })

  it('refused requests use up nothing, prolong nothing and touch no other test', async () => {
    const { token, key } = await printableTest()
    const other = await printableTest()
    const startedAt = Date.now() - 1000
    await fill(key, LIMIT, startedAt)
    for (let i = 0; i < 5; i++) expect((await download(token)).status).toBe(429)
    const [row] = await db.select().from(rateLimits).where(eq(rateLimits.key, key))
    expect(row).toMatchObject({ count: LIMIT, windowStartedAt: startedAt })
    expect((await download(other.token)).status).toBe(200)
  })

  it('an invalid link is turned away before any counting', async () => {
    expect((await download('nesmysl.podpis')).status).toBe(404)
    expect(await db.select().from(rateLimits)).toHaveLength(0)
  })

  it('another server instance shares the same allowance', async () => {
    const { token, key } = await printableTest()
    await fill(key, LIMIT - 1)
    vi.resetModules()
    const secondInstance = await import('@/app/api/tisk/[token]/route')
    expect(secondInstance.GET).not.toBe(GET)
    expect((await download(token)).status).toBe(200)
    expect((await download(token, 'A', {}, secondInstance.GET)).status).toBe(429)
  })

  it('the sender address changes nothing and is stored nowhere', async () => {
    const { token, key } = await printableTest()
    await fill(key, LIMIT - 1)
    expect((await download(token, 'A', { 'x-forwarded-for': '192.0.2.1' })).status).toBe(200)
    expect((await download(token, 'A', { 'x-forwarded-for': '192.0.2.2' })).status).toBe(429)
    expect(JSON.stringify(await db.select().from(rateLimits))).not.toContain('192.0.2')
  })
})

describe('shared limit', () => {
  const rule = { limit: 3, windowMs: 1000 }

  it('gives out exactly the limit to simultaneous requests', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () => takeFromSharedLimit('soubeh', rule, 5000)))
    expect(results.filter((result) => result.allowed)).toHaveLength(3)
  })

  it('still holds a millisecond before the window ends and starts over right at its end', async () => {
    for (let i = 0; i < 3; i++) await takeFromSharedLimit('okno', rule, 5000)
    expect(await takeFromSharedLimit('okno', rule, 5999)).toEqual({ allowed: false, retryAfterSeconds: 1 })
    expect(await takeFromSharedLimit('okno', rule, 6000)).toEqual({ allowed: true })
    const [row] = await db.select().from(rateLimits).where(eq(rateLimits.key, 'okno'))
    expect(row).toMatchObject({ count: 1, windowStartedAt: 6000 })
  })

  it('maintenance drops only counters idle for a day', async () => {
    const now = Date.now()
    await fill('stary', 1, now - 25 * 60 * 60_000)
    await fill('cerstvy', 1, now - WINDOW_MS)
    await cleanupRateLimits(now)
    expect((await db.select().from(rateLimits)).map((row) => row.key)).toEqual(['cerstvy'])
  })
})
