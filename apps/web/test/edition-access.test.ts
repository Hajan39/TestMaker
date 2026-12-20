import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, pdfEditionEvents, pdfEditions, schools, tests } from '@/db'
import { classifyAgent } from '@/lib/agent'
import { clientAddress } from '@/lib/clientAddress'
import { cleanupEditionEvents, cleanupPendingEditions, runEditionMaintenance } from '@/lib/editionMaintenance'
import {
  ACCESS_SETTINGS,
  findEditionTest,
  issueVisitToken,
  loadTestEditions,
  parseEditionId,
  recordEditionAccess,
  resetAccessLimits,
  verifyVisitToken,
} from '@/lib/editionAccess'
import { loadEditionNotice, pdfProtectionState } from '@/lib/editions'
import { newId } from '@/lib/ids'
import { isPublicPath } from '@/lib/session'
import { jsonReq, seedAccount, seedTemplate } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/**
 * Access log of the public page behind the QR (`lib/editionAccess.ts`): what
 * counts as an opening, what as a robot, folding of reloads, limits, privacy
 * and who may read the history.
 */

const { POST: confirm, GET: pixel } = await import('@/app/api/vydani/[id]/pristup/route')

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const HEADLESS =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36'
const PREVIEW = 'facebookexternalhit/1.1 Facebot Twitterbot/1.0'
const ADDRESS = '203.0.113.7'
const SECRET = 'tajemstvi-pro-pristupy'

const FOREIGN_SCHOOL = 'skola-cizi-vydani'
let templateId: string
let author: Awaited<ReturnType<typeof seedAccount>>
let colleague: Awaited<ReturnType<typeof seedAccount>>

beforeAll(async () => {
  templateId = await seedTemplate()
  author = await seedAccount()
  colleague = await seedAccount()
  await db.insert(schools).values({ id: FOREIGN_SCHOOL, name: 'Cizí škola', slug: FOREIGN_SCHOOL }).onConflictDoNothing()
})

beforeEach(async () => {
  vi.stubEnv('AUTH_SECRET', SECRET)
  resetAccessLimits()
  await db.delete(pdfEditionEvents)
  await db.delete(pdfEditions)
  await setProtection(true)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const setProtection = (on: boolean, schoolId = TEST_SCHOOL_ID) =>
  db.update(schools).set({ pdfProtection: on }).where(eq(schools.id, schoolId))

async function seedTest(visibility: 'skola' | 'soukrome' = 'skola'): Promise<string> {
  const id = newId()
  await db.insert(tests).values({
    id,
    schoolId: TEST_SCHOOL_ID,
    ownerId: author.userId,
    title: 'Dýchací soustava',
    templateId,
    header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
    variants: 2,
    visibility,
  })
  return id
}

let editionCounter = 0
async function seedEdition(
  testId: string,
  schoolId = TEST_SCHOOL_ID,
  variant: 'A' | 'B' = 'A',
  extra: Partial<typeof pdfEditions.$inferInsert> = {},
): Promise<string> {
  editionCounter += 1
  const id = `TM-${'ABCDEFGH'[editionCounter % 8]}${String(editionCounter).padStart(3, '2').replace(/[01]/g, '9')}-2345`
  await db.insert(pdfEditions).values({ id, schoolId, testId, variant, ...extra })
  return id
}

function confirmRequest(editionId: string, { ua = IPHONE, address = ADDRESS, token }: { ua?: string; address?: string; token?: string } = {}) {
  const request = jsonReq(`/api/vydani/${editionId}/pristup`, 'POST', { token: token ?? issueVisitToken(editionId) })
  request.headers.set('user-agent', ua)
  request.headers.set('x-forwarded-for', address)
  return confirm(request, { params: Promise.resolve({ id: editionId }) })
}

const events = () => db.select().from(pdfEditionEvents)

describe('classifying a user agent', () => {
  it.each([
    [IPHONE, 'browser', 'mobil'],
    [DESKTOP, 'browser', 'pocitac'],
    ['Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'browser', 'tablet'],
    ['Mozilla/5.0 (Linux; Android 10; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36', 'browser', 'mobil'],
    // iMessage, WhatsApp, Telegram and Slack fetch a pasted link for a preview card.
    [PREVIEW, 'automated', 'nahled-odkazu'],
    ['WhatsApp/2.23.20.0', 'automated', 'nahled-odkazu'],
    // The same app name inside a full browser user agent is a pupil who
    // scanned the code in that app — an opening, not a preview.
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.20.0.40 (like Safari/8619.2.8, panda)', 'browser', 'mobil'],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Viber/21.5', 'browser', 'mobil'],
    ['Viber/21.5.0', 'automated', 'nahled-odkazu'],
    ['TelegramBot (like TwitterBot)', 'automated', 'nahled-odkazu'],
    ['Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'automated', 'nahled-odkazu'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot', 'automated', 'ai-asistent'],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', 'automated', 'ai-asistent'],
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'automated', 'vyhledavac'],
    [HEADLESS, 'automated', 'automaticky-nastroj'],
    ['curl/8.5.0', 'automated', 'automaticky-nastroj'],
    ['python-requests/2.32', 'automated', 'automaticky-nastroj'],
    ['', 'unknown', 'neznamy'],
    ['NějakýKlient/1.0', 'unknown', 'neznamy'],
  ])('%s → %s / %s', (ua, source, agent) => {
    expect(classifyAgent(ua)).toEqual({ source, agent })
  })
})

describe('visit token', () => {
  it('is valid only for its edition and for a limited time', () => {
    const now = Date.now()
    const token = issueVisitToken('TM-7K4P-29QX', now)
    expect(verifyVisitToken('TM-7K4P-29QX', token, now + 1000)).toBe(true)
    expect(verifyVisitToken('TM-H3NW-8RDM', token, now + 1000)).toBe(false)
    expect(verifyVisitToken('TM-7K4P-29QX', token, now + ACCESS_SETTINGS.tokenTtlMs + 1)).toBe(false)
    expect(verifyVisitToken('TM-7K4P-29QX', `${now + 5}.${token.split('.')[1]}`, now + 1000)).toBe(false)
    expect(verifyVisitToken('TM-7K4P-29QX', 'nesmysl', now)).toBe(false)
    expect(verifyVisitToken('TM-7K4P-29QX', undefined, now)).toBe(false)
  })

  it('without a valid token the endpoint records nothing', async () => {
    const edition = await seedEdition(await seedTest())
    const response = await confirmRequest(edition, { token: issueVisitToken('TM-H3NW-8RDM') })
    expect(response.status).toBe(400)
    expect(await events()).toEqual([])
  })
})

describe('recording access', () => {
  it('a browser opening is stored against the right edition and school, without address or user agent', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const other = await seedEdition(testId, TEST_SCHOOL_ID, 'B')

    const response = await confirmRequest(edition)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({ recorded: true, repeated: false })
    expect(Object.keys(body).sort()).toEqual(['at', 'recorded', 'repeated'])

    const rows = await events()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ editionId: edition, schoolId: TEST_SCHOOL_ID, eventType: 'page_view', source: 'browser', agent: 'mobil' })
    expect(rows[0]!.createdAt).toBe(body.at)
    expect(rows.some((row) => row.editionId === other)).toBe(false)
    // Privacy: neither the address nor the user agent can be read from the row.
    const stored = JSON.stringify(rows[0])
    expect(stored).not.toContain(ADDRESS)
    expect(stored).not.toContain('iPhone')
  })

  it('a plain page load from a browser is not an opening — only the page’s confirmation is', async () => {
    const edition = await seedEdition(await seedTest())
    const result = await recordEditionAccess({ editionId: edition, via: 'page', userAgent: IPHONE, address: ADDRESS })
    expect(result.recorded).toBe(false)
    expect(await events()).toEqual([])
  })

  it('a link preview fetching the page is an automated request, never an opening', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const result = await recordEditionAccess({ editionId: edition, via: 'page', userAgent: PREVIEW, address: ADDRESS })
    expect(result).toMatchObject({ recorded: true, repeated: false })
    // A headless browser that runs the script and confirms stays a robot too.
    await confirmRequest(edition, { ua: HEADLESS, address: '198.51.100.1' })

    const rows = await events()
    expect(rows.map((row) => [row.eventType, row.source]).sort()).toEqual([
      ['automated_request', 'automated'],
      ['automated_request', 'automated'],
    ])
    const history = await loadTestEditions(author, testId)
    const summary = history!.editions[0]!
    expect(summary).toMatchObject({ visits: 0, unknown: 0, automated: 2, lastVisitAt: null })
  })

  it('a request without a recognisable user agent is kept as unknown, apart from openings', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    await recordEditionAccess({ editionId: edition, via: 'page', userAgent: null, address: ADDRESS })
    const [row] = await events()
    expect(row).toMatchObject({ eventType: 'automated_request', source: 'unknown', agent: 'neznamy' })
    const summary = (await loadTestEditions(author, testId))!.editions[0]!
    expect(summary.visits).toBe(0)
  })

  it('reloads from the same place fold into one event; a later opening is a repeat', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const start = Date.parse('2026-12-01T08:00:00.000Z')
    const at = (minutes: number) =>
      recordEditionAccess({ editionId: edition, via: 'confirm', userAgent: IPHONE, address: ADDRESS, now: start + minutes * 60_000 })

    const first = await at(0)
    const reload = await at(2)
    expect(reload).toEqual(first)
    expect(await events()).toHaveLength(1)

    const later = await at(ACCESS_SETTINGS.dedupWindowMs / 60_000 + 5)
    expect(later).toMatchObject({ recorded: true, repeated: true })
    const rows = await events()
    expect(rows.map((row) => row.eventType).sort()).toEqual(['page_view', 'repeat_visit'])

    const summary = (await loadTestEditions(author, testId))!.editions[0]!
    expect(summary).toMatchObject({ visits: 2, automated: 0, lastVisitAt: later.at })
    expect(summary.events.map((event) => event.type)).toEqual(['repeat_visit', 'page_view'])
  })

  it('another device opening the same edition sees that it was opened before', async () => {
    const edition = await seedEdition(await seedTest())
    expect(await (await confirmRequest(edition)).json()).toMatchObject({ repeated: false })
    expect(await (await confirmRequest(edition, { ua: DESKTOP, address: '198.51.100.9' })).json()).toMatchObject({
      recorded: true,
      repeated: true,
    })
  })

  it('a preview before the opening does not make the opening a repeat', async () => {
    const edition = await seedEdition(await seedTest())
    await recordEditionAccess({ editionId: edition, via: 'page', userAgent: PREVIEW, address: ADDRESS })
    expect(await (await confirmRequest(edition)).json()).toMatchObject({ recorded: true, repeated: false })
  })

  it('switching protection off later changes nothing for papers already printed', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    await setProtection(false)

    expect((await loadEditionNotice(edition))?.tracked).toBe(true)
    expect(await (await confirmRequest(edition)).json()).toMatchObject({ recorded: true, repeated: false })
    await recordEditionAccess({ editionId: edition, via: 'page', userAgent: PREVIEW, address: ADDRESS })
    expect((await events()).map((row) => row.eventType).sort()).toEqual(['automated_request', 'page_view'])

    // The teacher still reaches the history, and the menus know to offer it.
    expect((await loadTestEditions(author, testId))!.editions[0]).toMatchObject({ visits: 1, automated: 1, protected: true })
    expect(await pdfProtectionState(author)).toEqual({ on: false, history: true })
  })

  it('a school that never printed a protected paper has no history to offer', async () => {
    await setProtection(false)
    expect(await pdfProtectionState(author)).toEqual({ on: false, history: false })
    await setProtection(true)
    expect(await pdfProtectionState(author)).toEqual({ on: true, history: true })
  })

  it('an edition whose PDF never finished records nothing and shows nowhere', async () => {
    const testId = await seedTest()
    const pending = await seedEdition(testId, TEST_SCHOOL_ID, 'A', { status: 'pending' })

    expect(await loadEditionNotice(pending)).toBeNull()
    expect(await (await confirmRequest(pending)).json()).toEqual({ recorded: false, repeated: false, at: null })
    expect(await events()).toEqual([])
    expect((await loadTestEditions(author, testId))!.editions).toEqual([])
    expect(await pdfProtectionState({ ...author })).toMatchObject({ history: true })
    await setProtection(false)
    // A pending edition is not a paper: it does not make a history.
    expect(await pdfProtectionState(author)).toEqual({ on: false, history: false })
  })

  it('an edition printed without protection records nothing', async () => {
    const edition = await seedEdition(await seedTest(), TEST_SCHOOL_ID, 'A', { protected: false })
    expect((await loadEditionNotice(edition))?.tracked).toBe(false)
    expect(await (await confirmRequest(edition)).json()).toEqual({ recorded: false, repeated: false, at: null })
    expect(await events()).toEqual([])
  })

  it('unique copies never fold into each other, even from the same phone in the same minute', async () => {
    const testId = await seedTest()
    const batchId = newId()
    const first = await seedEdition(testId, TEST_SCHOOL_ID, 'A', { batchId, copyNumber: 1, copyTotal: 2 })
    const second = await seedEdition(testId, TEST_SCHOOL_ID, 'B', { batchId, copyNumber: 2, copyTotal: 2 })

    expect(await (await confirmRequest(first)).json()).toMatchObject({ recorded: true, repeated: false })
    expect(await (await confirmRequest(second)).json()).toMatchObject({ recorded: true, repeated: false })
    const rows = await events()
    expect(rows.map((row) => row.editionId).sort()).toEqual([first, second].sort())
    expect(new Set(rows.map((row) => row.dedupKey)).size).toBe(2)

    const summary = (await loadTestEditions(author, testId))!.editions
    expect(summary.map((edition) => [edition.id, edition.visits])).toEqual([
      [first, 1],
      [second, 1],
    ])
  })

  it('requests arriving together from one source leave a single event', async () => {
    const edition = await seedEdition(await seedTest())
    const now = Date.parse('2026-12-01T08:00:00.000Z')
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        recordEditionAccess({ editionId: edition, via: 'confirm', userAgent: IPHONE, address: ADDRESS, now }),
      ),
    )
    expect(results.every((result) => result.recorded)).toBe(true)
    expect(new Set(results.map((result) => result.at)).size).toBe(1)
    expect(await events()).toHaveLength(1)
  })

  it('a browser with scripts off reports through the image in noscript', async () => {
    const edition = await seedEdition(await seedTest())
    const fetchPixel = (token: string) => {
      const request = new Request(`http://localhost/api/vydani/${edition}/pristup?token=${encodeURIComponent(token)}`)
      request.headers.set('user-agent', DESKTOP)
      request.headers.set('x-forwarded-for', ADDRESS)
      return pixel(request, { params: Promise.resolve({ id: edition }) })
    }

    const refused = await fetchPixel('neplatny')
    expect(refused.headers.get('content-type')).toBe('image/gif')
    expect(await events()).toEqual([])

    const response = await fetchPixel(issueVisitToken(edition))
    expect(response.status).toBe(200)
    // The same answer either way — the image tells nothing.
    expect(Buffer.from(await response.arrayBuffer()).equals(Buffer.from(await refused.arrayBuffer()))).toBe(true)
    expect(await events()).toMatchObject([{ eventType: 'page_view', source: 'browser', agent: 'pocitac' }])
  })

  it('an unknown edition answers like a disabled one', async () => {
    expect(await (await confirmRequest('TM-2222-2222')).json()).toEqual({ recorded: false, repeated: false, at: null })
    expect(await events()).toEqual([])
  })
})

describe('flood protection', () => {
  it('one address gets a 429 after the per-minute limit and nothing more is stored', async () => {
    const edition = await seedEdition(await seedTest())
    const statuses: number[] = []
    for (let n = 0; n < ACCESS_SETTINGS.perAddressPerMinute + 3; n += 1) {
      statuses.push((await confirmRequest(edition)).status)
    }
    expect(statuses.slice(0, ACCESS_SETTINGS.perAddressPerMinute).every((status) => status === 200)).toBe(true)
    expect(statuses.slice(ACCESS_SETTINGS.perAddressPerMinute)).toEqual([429, 429, 429])
    // Folded reloads: still just one event.
    expect(await events()).toHaveLength(1)
  })

  it('one edition stores at most its cap per ten minutes, however many addresses ask', async () => {
    const edition = await seedEdition(await seedTest())
    const cap = ACCESS_SETTINGS.perEditionPer10Minutes
    const now = Date.now()
    let limited = 0
    for (let n = 0; n < cap + 5; n += 1) {
      const result = await recordEditionAccess({ editionId: edition, via: 'confirm', userAgent: IPHONE, address: `10.0.${n >> 8}.${n & 255}`, now })
      if (result.limited) limited += 1
    }
    expect(limited).toBe(5)
    expect(await events()).toHaveLength(cap)
  })
})

describe('flood protection in the database', () => {
  it('an edition stops taking events at its total cap, whatever the in-memory counters say', async () => {
    const edition = await seedEdition(await seedTest())
    await db.insert(pdfEditionEvents).values(
      Array.from({ length: ACCESS_SETTINGS.maxEventsPerEdition }, () => ({
        id: newId(),
        editionId: edition,
        schoolId: TEST_SCHOOL_ID,
        eventType: 'repeat_visit' as const,
        source: 'browser' as const,
        agent: 'mobil',
      })),
    )
    const response = await confirmRequest(edition)
    expect(response.status).toBe(429)
    expect(await events()).toHaveLength(ACCESS_SETTINGS.maxEventsPerEdition)
  })

  it('a limited address does not reach the database at all', async () => {
    const edition = await seedEdition(await seedTest())
    for (let n = 0; n < ACCESS_SETTINGS.perAddressPerMinute; n += 1) await confirmRequest(edition)
    await db.delete(pdfEditionEvents)
    // Would be a fresh event if it got through.
    expect((await confirmRequest(edition, { ua: DESKTOP })).status).toBe(429)
    expect(await events()).toEqual([])
  })
})

describe('a class behind one school address', () => {
  it('thirty pupils scanning in the same minute are all recorded', async () => {
    const edition = await seedEdition(await seedTest())
    const statuses: number[] = []
    for (let pupil = 0; pupil < 30; pupil += 1) {
      // Same address, each phone a slightly different browser build.
      statuses.push((await confirmRequest(edition, { ua: IPHONE.replace('18_1', `18_${pupil}`) })).status)
    }
    expect(statuses.every((status) => status === 200)).toBe(true)
    expect(await events()).toHaveLength(30)
  })
})

describe('retention', () => {
  it('drops events past retention and clears day-old dedup keys', async () => {
    const edition = await seedEdition(await seedTest())
    const now = Date.parse('2026-12-19T10:00:00.000Z')
    const daysAgo = (days: number) => now - days * 24 * 60 * 60 * 1000
    for (const [days, address] of [[ACCESS_SETTINGS.retentionDays + 1, '10.0.0.1'], [2, '10.0.0.2'], [0, '10.0.0.3']] as const) {
      await recordEditionAccess({ editionId: edition, via: 'confirm', userAgent: IPHONE, address, now: daysAgo(days) })
    }
    expect(await cleanupEditionEvents(now)).toBe(1)
    const rows = (await events()).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    expect(rows).toHaveLength(2)
    expect(rows[0]!.dedupKey).toBeNull()
    expect(rows[1]!.dedupKey).not.toBeNull()
    // The edition itself stays: the paper still exists and its QR still works.
    expect(await db.select().from(pdfEditions)).toHaveLength(1)
  })

  it('the history never shows an event past retention, even before the cleanup ran', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const now = Date.parse('2026-12-19T10:00:00.000Z')
    const day = 24 * 60 * 60 * 1000
    await recordEditionAccess({ editionId: edition, via: 'confirm', userAgent: IPHONE, address: '10.0.0.1', now: now - (ACCESS_SETTINGS.retentionDays + 3) * day })
    await recordEditionAccess({ editionId: edition, via: 'confirm', userAgent: IPHONE, address: '10.0.0.2', now: now - day })
    expect(await events()).toHaveLength(2)

    const summary = (await loadTestEditions(author, testId, now))!.editions[0]!
    expect(summary.visits).toBe(1)
    expect(summary.events).toHaveLength(1)
  })

  it('the regular maintenance deletes old events and unfinished editions, and nothing else', async () => {
    const testId = await seedTest()
    const now = Date.parse('2026-12-19T10:00:00.000Z')
    const hour = 60 * 60 * 1000
    const issued = await seedEdition(testId)
    const stale = await seedEdition(testId, TEST_SCHOOL_ID, 'A', { status: 'pending', createdAt: new Date(now - 3 * hour).toISOString() })
    const rendering = await seedEdition(testId, TEST_SCHOOL_ID, 'A', { status: 'pending', createdAt: new Date(now - 60_000).toISOString() })
    await recordEditionAccess({ editionId: issued, via: 'confirm', userAgent: IPHONE, address: '10.0.0.1', now: now - (ACCESS_SETTINGS.retentionDays + 1) * 24 * hour })
    await recordEditionAccess({ editionId: issued, via: 'confirm', userAgent: IPHONE, address: '10.0.0.2', now: now - hour })

    expect(await runEditionMaintenance(now)).toEqual({ events: 1, pendingEditions: 1 })
    expect((await db.select({ id: pdfEditions.id }).from(pdfEditions)).map((row) => row.id).sort()).toEqual([issued, rendering].sort())
    expect(await events()).toHaveLength(1)
    // Running it again changes nothing.
    expect(await runEditionMaintenance(now)).toEqual({ events: 0, pendingEditions: 0 })
    expect(await cleanupPendingEditions(now)).toBe(0)
    void stale
  })
})

describe('the timeline for the teacher', () => {
  it('counts every event but carries only the newest ones', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const start = Date.parse('2026-12-01T08:00:00.000Z')
    await db.insert(pdfEditionEvents).values(
      Array.from({ length: 130 }, (_, index) => ({
        id: newId(),
        editionId: edition,
        schoolId: TEST_SCHOOL_ID,
        createdAt: new Date(start + index * 1000).toISOString(),
        eventType: index % 13 === 0 ? ('automated_request' as const) : ('repeat_visit' as const),
        source: index % 13 === 0 ? ('automated' as const) : index % 2 ? ('browser' as const) : ('unknown' as const),
        agent: 'mobil',
      })),
    )
    const summary = (await loadTestEditions(author, testId, start + 60 * 60 * 1000))!.editions[0]!
    expect(summary.visits + summary.unknown + summary.automated).toBe(130)
    expect(summary.automated).toBe(10)
    expect(summary.events).toHaveLength(100)
    expect(summary.events[0]!.at).toBe(new Date(start + 129 * 1000).toISOString())
    expect(summary.lastVisitAt).toBe(new Date(start + 129 * 1000).toISOString())
  })
})

describe('where a request came from', () => {
  const headers = (values: Record<string, string>) => new Headers(values)

  it('on Vercel only the platform’s own headers count', () => {
    const env = { VERCEL: '1' }
    expect(clientAddress(headers({ 'x-vercel-forwarded-for': '203.0.113.7', 'x-forwarded-for': '10.9.9.9' }), env)).toBe('203.0.113.7')
    expect(clientAddress(headers({ 'x-real-ip': '203.0.113.8' }), env)).toBe('203.0.113.8')
  })

  it('behind our own proxy the last entry is ours, the rest is the sender’s claim', () => {
    expect(clientAddress(headers({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 203.0.113.7' }), {})).toBe('203.0.113.7')
    expect(clientAddress(headers({ 'x-forwarded-for': '2001:DB8::1' }), {})).toBe('2001:db8::1')
  })

  it('junk never becomes a key', () => {
    expect(clientAddress(headers({ 'x-forwarded-for': '<script>alert(1)</script>' }), {})).toBeNull()
    expect(clientAddress(headers({ 'x-forwarded-for': 'a'.repeat(500) }), {})).toBeNull()
    expect(clientAddress(headers({}), {})).toBeNull()
  })

  it('a made-up forwarding header does not multiply one sender behind our proxy', async () => {
    const edition = await seedEdition(await seedTest())
    for (let n = 0; n < 5; n += 1) {
      // The sender varies its claim; the proxy appends the same real address.
      await confirmRequest(edition, { address: `10.1.1.${n}, ${ADDRESS}` })
    }
    expect(await events()).toHaveLength(1)
  })
})

describe('who sees the history', () => {
  it('the author and colleagues who may see the test; nobody for a private test of someone else', async () => {
    const shared = await seedTest('skola')
    const own = await seedTest('soukrome')
    await seedEdition(shared)
    await seedEdition(own)

    expect((await loadTestEditions(author, shared))!.editions).toHaveLength(1)
    expect((await loadTestEditions(colleague, shared))!.editions).toHaveLength(1)
    expect((await loadTestEditions(author, own))!.editions).toHaveLength(1)
    expect(await loadTestEditions(colleague, own)).toBeNull()
  })

  it('unique copies are listed together, newest export first, from copy 1 up', async () => {
    const testId = await seedTest()
    const plain = await seedEdition(testId)
    await db.update(pdfEditions).set({ createdAt: '2026-12-01T08:00:00.000Z' }).where(eq(pdfEditions.id, plain))
    const copies: string[] = []
    for (const number of [1, 2, 3]) {
      const id = await seedEdition(testId)
      await db
        .update(pdfEditions)
        .set({ batchId: 'davka', copyNumber: number, copyTotal: 3, createdAt: `2026-12-02T08:00:00.00${number}Z` })
        .where(eq(pdfEditions.id, id))
      copies.push(id)
    }
    const history = (await loadTestEditions(author, testId))!
    expect(history.editions.map((edition) => [edition.id, edition.copyNumber, edition.copyTotal])).toEqual([
      [copies[0], 1, 3],
      [copies[1], 2, 3],
      [copies[2], 3, 3],
      [plain, null, null],
    ])
  })

  it('another school sees neither the test nor its editions', async () => {
    const testId = await seedTest()
    await seedEdition(testId)
    const foreign = { ...author, schoolId: FOREIGN_SCHOOL }
    expect(await loadTestEditions(foreign, testId)).toBeNull()
  })

  it('editions of another school under the same test id never leak into the list', async () => {
    const testId = await seedTest()
    await setProtection(true, FOREIGN_SCHOOL)
    const foreignEdition = await seedEdition(testId, FOREIGN_SCHOOL)
    await confirmRequest(foreignEdition)
    const history = await loadTestEditions(author, testId)
    expect(history!.editions).toEqual([])
  })

  it('a number read off a paper leads to its test — only for someone who may see that test', async () => {
    const shared = await seedTest('skola')
    const hidden = await seedTest('soukrome')
    const sharedEdition = await seedEdition(shared)
    const hiddenEdition = await seedEdition(hidden)
    const foreignEdition = await seedEdition(shared, FOREIGN_SCHOOL)
    const unfinished = await seedEdition(shared, TEST_SCHOOL_ID, 'A', { status: 'pending' })

    // Typed the way people type: lower case, stray spaces.
    expect(parseEditionId(`  ${sharedEdition.toLowerCase()} `)).toBe(sharedEdition)
    expect(parseEditionId('TM-12')).toBeNull()
    expect(parseEditionId("TM-2345-2345' or 1=1")).toBeNull()

    expect(await findEditionTest(colleague, sharedEdition.toLowerCase())).toBe(shared)
    expect(await findEditionTest(author, hiddenEdition)).toBe(hidden)
    // Hidden, foreign, unfinished and unknown all read the same: not found.
    expect(await findEditionTest(colleague, hiddenEdition)).toBeNull()
    expect(await findEditionTest(author, foreignEdition)).toBeNull()
    expect(await findEditionTest(author, unfinished)).toBeNull()
    expect(await findEditionTest(author, 'TM-2222-2222')).toBeNull()
  })

  it('the confirm endpoint is public, the history is not', () => {
    expect(isPublicPath('/api/vydani/TM-7K4P-29QX/pristup')).toBe(true)
    expect(isPublicPath('/tests/abc/vydani')).toBe(false)
  })
})
