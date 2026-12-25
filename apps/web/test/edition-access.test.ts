import { eq } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, pdfEditionEvents, pdfEditions, rateLimits, schools, tests } from '@/db'
import { classifyAgent } from '@/lib/agent'
import { cleanupEditionEvents, cleanupPendingEditions, runEditionMaintenance } from '@/lib/editionMaintenance'
import {
  ACCESS_SETTINGS,
  findEditionTest,
  issueVisitToken,
  loadTestEditions,
  parseEditionId,
  recordEditionAccess,
  readVisitToken,
} from '@/lib/editionAccess'
import { loadEditionNotice, pdfProtectionState } from '@/lib/editions'
import { newId } from '@/lib/ids'
import { isPublicPath } from '@/lib/session'
import { jsonReq, seedAccount, seedTemplate } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/**
 * Access log of the public page behind the QR (`lib/editionAccess.ts`): what
 * counts as an opening, what as a robot, retries, limits, privacy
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
  await db.delete(rateLimits)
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

/** One load of the notice page confirmed by its script, at a given time. */
const open = (editionId: string, { ua = IPHONE, now = Date.now(), visitId = newId() }: { ua?: string; now?: number; visitId?: string } = {}) =>
  recordEditionAccess({ editionId, via: 'confirm', visitId, userAgent: ua, now })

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
    const [issued, visitId, signature] = token.split('.')
    expect(readVisitToken('TM-7K4P-29QX', token, now + 1000)).toBe(visitId)
    expect(readVisitToken('TM-H3NW-8RDM', token, now + 1000)).toBeNull()
    expect(readVisitToken('TM-7K4P-29QX', token, now + ACCESS_SETTINGS.tokenTtlMs + 1)).toBeNull()
    expect(readVisitToken('TM-7K4P-29QX', `${now + 5}.${visitId}.${signature}`, now + 1000)).toBeNull()
    // A made-up visit number would let one token write any number of openings.
    expect(readVisitToken('TM-7K4P-29QX', `${issued}.${newId()}.${signature}`, now + 1000)).toBeNull()
    expect(readVisitToken('TM-7K4P-29QX', 'nesmysl', now)).toBeNull()
    expect(readVisitToken('TM-7K4P-29QX', undefined, now)).toBeNull()
  })

  it('is new for every load of the page, even in the same millisecond', () => {
    const now = Date.now()
    expect(issueVisitToken('TM-7K4P-29QX', now)).not.toBe(issueVisitToken('TM-7K4P-29QX', now))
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
    const result = await recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: IPHONE })
    expect(result.recorded).toBe(false)
    expect(await events()).toEqual([])
  })

  it('a link preview fetching the page is an automated request, never an opening', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const result = await recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: PREVIEW })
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

  it('a robot that loads the page and runs its script too is one request, not two', async () => {
    const edition = await seedEdition(await seedTest())
    const token = issueVisitToken(edition)
    const visitId = readVisitToken(edition, token)!
    await recordEditionAccess({ editionId: edition, via: 'page', visitId, userAgent: HEADLESS })
    expect(await (await confirmRequest(edition, { token, ua: HEADLESS })).json()).toMatchObject({ recorded: true, repeated: false })
    expect((await events()).map((row) => row.eventType)).toEqual(['automated_request'])
  })

  it('an unrecognised client that confirms the page is an opening, whatever the render took it for', async () => {
    const edition = await seedEdition(await seedTest())
    const token = issueVisitToken(edition)
    const ua = 'NějakýKlient/1.0'
    await recordEditionAccess({ editionId: edition, via: 'page', visitId: readVisitToken(edition, token)!, userAgent: ua })
    await recordEditionAccess({ editionId: edition, via: 'confirm', visitId: readVisitToken(edition, token)!, userAgent: ua })
    expect((await events()).map((row) => [row.eventType, row.source]).sort()).toEqual([
      ['automated_request', 'unknown'],
      ['page_view', 'unknown'],
    ])
  })

  it('a request without a recognisable user agent is kept as unknown, apart from openings', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    await recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: null })
    const [row] = await events()
    expect(row).toMatchObject({ eventType: 'automated_request', source: 'unknown', agent: 'neznamy' })
    const summary = (await loadTestEditions(author, testId))!.editions[0]!
    expect(summary.visits).toBe(0)
  })

  it('every load of the page is its own opening, a reload included', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const start = Date.parse('2026-12-01T08:00:00.000Z')
    expect(await open(edition, { now: start })).toMatchObject({ recorded: true, repeated: false })
    const reload = await open(edition, { now: start + 1000 })
    expect(reload).toMatchObject({ recorded: true, repeated: true })

    const summary = (await loadTestEditions(author, testId, start + 2000))!.editions[0]!
    expect(summary).toMatchObject({ visits: 2, automated: 0, lastVisitAt: reload.at })
    expect(summary.events.map((event) => event.type)).toEqual(['repeat_visit', 'page_view'])
  })

  it('the same confirmation sent again is the same event, not a new one', async () => {
    const edition = await seedEdition(await seedTest())
    const token = issueVisitToken(edition)
    const first = await (await confirmRequest(edition, { token })).json()
    // Even from another network and browser: the page load decides, not who asks.
    expect(await (await confirmRequest(edition, { token, ua: DESKTOP, address: '198.51.100.9' })).json()).toEqual(first)
    expect(await events()).toHaveLength(1)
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
    await recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: PREVIEW })
    expect(await (await confirmRequest(edition)).json()).toMatchObject({ recorded: true, repeated: false })
  })

  it('switching protection off later changes nothing for papers already printed', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    await setProtection(false)

    expect((await loadEditionNotice(edition))?.tracked).toBe(true)
    expect(await (await confirmRequest(edition)).json()).toMatchObject({ recorded: true, repeated: false })
    await recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: PREVIEW })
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

  it('unique copies are counted apart, even from the same phone in the same minute', async () => {
    const testId = await seedTest()
    const batchId = newId()
    const first = await seedEdition(testId, TEST_SCHOOL_ID, 'A', { batchId, copyNumber: 1, copyTotal: 2 })
    const second = await seedEdition(testId, TEST_SCHOOL_ID, 'B', { batchId, copyNumber: 2, copyTotal: 2 })

    expect(await (await confirmRequest(first)).json()).toMatchObject({ recorded: true, repeated: false })
    expect(await (await confirmRequest(second)).json()).toMatchObject({ recorded: true, repeated: false })
    const rows = await events()
    expect(rows.map((row) => row.editionId).sort()).toEqual([first, second].sort())

    const summary = (await loadTestEditions(author, testId))!.editions
    expect(summary.map((edition) => [edition.id, edition.visits])).toEqual([
      [first, 1],
      [second, 1],
    ])
  })

  it('one confirmation arriving several times at once leaves a single event', async () => {
    const edition = await seedEdition(await seedTest())
    const now = Date.parse('2026-12-01T08:00:00.000Z')
    const visitId = newId()
    const results = await Promise.all(Array.from({ length: 6 }, () => open(edition, { visitId, now })))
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

describe('nobody is told apart', () => {
  it('address and user agent change nothing about what is recorded', async () => {
    // The same three loads, once from one phone and once from three strangers.
    const record = async (visitors: { ua: string; address: string }[]) => {
      const edition = await seedEdition(await seedTest())
      for (const visitor of visitors) expect((await confirmRequest(edition, visitor)).status).toBe(200)
      return (await events()).filter((row) => row.editionId === edition).map((row) => row.eventType).sort()
    }
    const onePhone = await record(Array.from({ length: 3 }, () => ({ ua: IPHONE, address: ADDRESS })))
    const strangers = await record([
      { ua: IPHONE, address: ADDRESS },
      { ua: DESKTOP, address: '198.51.100.9' },
      { ua: IPHONE.replace('18_1', '17_6'), address: '2001:db8::1' },
    ])
    expect(onePhone).toEqual(['page_view', 'repeat_visit', 'repeat_visit'])
    expect(strangers).toEqual(onePhone)
  })

  it('the client’s address is never even read', async () => {
    const edition = await seedEdition(await seedTest())
    const asked: string[] = []
    const watched = (request: Request) => {
      const get = request.headers.get.bind(request.headers)
      vi.spyOn(request.headers, 'get').mockImplementation((name) => {
        asked.push(name.toLowerCase())
        return get(name)
      })
      return request
    }
    const params = Promise.resolve({ id: edition })
    const posted = jsonReq(`/api/vydani/${edition}/pristup`, 'POST', { token: issueVisitToken(edition) })
    await confirm(watched(posted), { params })
    const image = new Request(`http://localhost/api/vydani/${edition}/pristup?token=${encodeURIComponent(issueVisitToken(edition))}`)
    await pixel(watched(image), { params })
    expect(await events()).toHaveLength(2)
    expect([...new Set(asked)]).toEqual(['user-agent'])
  })

  it('neither the events nor the counters keep anything derived from the visitor', async () => {
    const edition = await seedEdition(await seedTest())
    await confirmRequest(edition)
    await confirmRequest(edition, { ua: DESKTOP, address: '198.51.100.9' })
    expect((await events()).map((row) => row.dedupKey)).toEqual([null, null])
    const keys = (await db.select().from(rateLimits)).map((row) => [row.key, row.count])
    expect(keys.sort()).toEqual([
      ['vydani', 2],
      [`vydani:${edition}:otevreni`, 2],
    ])
  })
})

describe('flood protection', () => {
  const { limit, windowMs } = ACCESS_SETTINGS.editionLimit
  const fill = (key: string, count: number, startedAt = Date.now()) =>
    db.insert(rateLimits).values({ key, windowStartedAt: startedAt, count })

  it('one edition takes its allowance and then answers 429 until the window passes', async () => {
    const edition = await seedEdition(await seedTest())
    const now = Date.now()
    await fill(`vydani:${edition}:otevreni`, limit - 1, now)
    expect((await confirmRequest(edition)).status).toBe(200)
    const refused = await confirmRequest(edition, { ua: DESKTOP, address: '198.51.100.9' })
    expect(refused.status).toBe(429)
    expect(refused.headers.get('retry-after')).not.toBeNull()
    expect(await events()).toHaveLength(1)

    // Another paper is not affected, and this one recovers.
    const other = await seedEdition(await seedTest())
    expect((await confirmRequest(other)).status).toBe(200)
    expect((await open(edition, { now: now + windowMs + 1 })).recorded).toBe(true)
  })

  it('requests arriving together cannot overrun the allowance', async () => {
    const edition = await seedEdition(await seedTest())
    await fill(`vydani:${edition}:otevreni`, limit - 3)
    const results = await Promise.all(Array.from({ length: 10 }, () => open(edition)))
    expect(results.filter((result) => result.recorded)).toHaveLength(3)
    expect(results.filter((result) => result.limited)).toHaveLength(7)
    expect(await events()).toHaveLength(3)
  })

  it('robots cannot use up the room for people', async () => {
    const edition = await seedEdition(await seedTest())
    await fill(`vydani:${edition}:automat`, limit)
    expect(await recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: PREVIEW })).toMatchObject({ limited: true })
    expect((await confirmRequest(edition)).status).toBe(200)
  })

  it('all editions together have a limit, and a flooded edition does not eat into it', async () => {
    const flooded = await seedEdition(await seedTest())
    const calm = await seedEdition(await seedTest())
    await fill(`vydani:${flooded}:otevreni`, limit)
    await fill('vydani', ACCESS_SETTINGS.globalLimit.limit - 1)
    for (let n = 0; n < 5; n += 1) expect((await confirmRequest(flooded)).status).toBe(429)
    expect((await confirmRequest(calm)).status).toBe(200)
    expect((await confirmRequest(calm)).status).toBe(429)
  })

  it('an unknown edition leaves no counter behind', async () => {
    await confirmRequest('TM-2222-2222')
    expect(await db.select().from(rateLimits)).toEqual([])
  })

  /** Fills an edition's log up to `count` events of one kind. */
  const fillLog = (editionId: string, count: number, eventType: 'repeat_visit' | 'automated_request' = 'repeat_visit') =>
    db.insert(pdfEditionEvents).values(
      Array.from({ length: count }, () => ({
        id: newId(),
        editionId,
        schoolId: TEST_SCHOOL_ID,
        eventType,
        source: 'browser' as const,
        agent: 'mobil',
      })),
    )
  const max = ACCESS_SETTINGS.maxEventsPerEdition

  it('a full edition takes nothing more and does not use up anyone’s allowance', async () => {
    const edition = await seedEdition(await seedTest())
    await fillLog(edition, max)
    for (let n = 0; n < 3; n += 1) expect((await confirmRequest(edition)).status).toBe(429)
    expect(await events()).toHaveLength(max)
    expect(await db.select().from(rateLimits)).toEqual([])
    // Robots have room of their own.
    expect(await recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: PREVIEW })).toMatchObject({ recorded: true })
  })

  it('openings arriving together share out the last places and never go over the cap', async () => {
    const edition = await seedEdition(await seedTest())
    await fillLog(edition, max - 2)
    const results = await Promise.all(Array.from({ length: 8 }, () => open(edition)))
    expect(results.filter((result) => result.recorded)).toHaveLength(2)
    expect(results.filter((result) => result.limited)).toHaveLength(6)
    expect(await events()).toHaveLength(max)
  })

  it('robots arriving together keep to their cap as well', async () => {
    const edition = await seedEdition(await seedTest())
    await fillLog(edition, max - 1, 'automated_request')
    const results = await Promise.all(
      Array.from({ length: 5 }, () => recordEditionAccess({ editionId: edition, via: 'page', visitId: newId(), userAgent: PREVIEW })),
    )
    expect(results.filter((result) => result.recorded)).toHaveLength(1)
    expect(await events()).toHaveLength(max)
  })

  it('of several first openings at once exactly one is the first', async () => {
    const edition = await seedEdition(await seedTest())
    const results = await Promise.all(Array.from({ length: 6 }, () => open(edition)))
    expect(results.filter((result) => !result.repeated)).toHaveLength(1)
    expect((await events()).filter((row) => row.eventType === 'page_view')).toHaveLength(1)
  })
})

describe('a class behind one school address', () => {
  it('thirty pupils scanning in the same minute are all recorded', async () => {
    const edition = await seedEdition(await seedTest())
    const statuses: number[] = []
    for (let pupil = 0; pupil < 30; pupil += 1) {
      // Same address and the very same phone model: still thirty openings.
      statuses.push((await confirmRequest(edition)).status)
    }
    expect(statuses.every((status) => status === 200)).toBe(true)
    expect(await events()).toHaveLength(30)
  })
})

describe('retention', () => {
  it('drops events past retention and wipes every key once derived from a visitor', async () => {
    const edition = await seedEdition(await seedTest())
    const now = Date.parse('2026-12-19T10:00:00.000Z')
    const day = 24 * 60 * 60 * 1000
    await open(edition, { now: now - (ACCESS_SETTINGS.retentionDays + 1) * day })
    await open(edition, { now: now - 2 * day })
    await open(edition, { now })
    // As rows from before the change, or a restored backup, still have it.
    await db.update(pdfEditionEvents).set({ dedupKey: 'stary-otisk' })

    expect(await cleanupEditionEvents(now)).toBe(1)
    expect((await events()).map((row) => row.dedupKey)).toEqual([null, null])
    // The edition itself stays: the paper still exists and its QR still works.
    expect(await db.select().from(pdfEditions)).toHaveLength(1)
  })

  it('the history never shows an event past retention, even before the cleanup ran', async () => {
    const testId = await seedTest()
    const edition = await seedEdition(testId)
    const now = Date.parse('2026-12-19T10:00:00.000Z')
    const day = 24 * 60 * 60 * 1000
    await open(edition, { now: now - (ACCESS_SETTINGS.retentionDays + 3) * day })
    await open(edition, { now: now - day })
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
    await open(issued, { now: now - (ACCESS_SETTINGS.retentionDays + 1) * 24 * hour })
    await open(issued, { now: now - hour })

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
