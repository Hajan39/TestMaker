import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, asc, count, eq, gte, inArray, lte, max, sql } from 'drizzle-orm'
import { EDITION_ID_PATTERN } from '@testmaker/core/pdf/protection'
import type { TestKind } from '@testmaker/core/schema'
import { db, pdfEditionEvents, pdfEditions } from '@/db'
import { classifyAgent, type AgentLabel, type AgentSource } from './agent'
import { ACCESS_SETTINGS, retentionCutoff, runEditionMaintenance } from './editionMaintenance'
import { newId } from './ids'
import { takeFromSharedLimit } from './sharedRateLimit'
import { loadTest } from './tests'
import type { Scope } from './user'

/**
 * Access log of the public notice page behind the QR on a protected test.
 *
 * What counts as an opening: a plain GET proves nothing — messengers, link
 * previews and AI tools fetch a URL without anyone looking at it. So the
 * server render records only robots it recognises (`automated_request`), and
 * an opening (`page_view`, `repeat_visit`) is recorded only when the page's
 * own script reports back from a visible tab with the short-lived token the
 * render gave it (a browser with scripts off reports through an image in
 * `<noscript>` instead). Robots that run scripts and pass as a browser still
 * slip through as openings, and sorting by user agent is a guess either way —
 * the teacher's view says the log is no proof.
 *
 * Privacy: nothing here knows who is asking. The client's address is never
 * read, and the user agent only picks a coarse label (`lib/agent.ts`) — no
 * hash of either, no cookie, nothing that links two visits. Every load of the
 * page is therefore its own opening, a reload included; only the same
 * page load reporting twice is one event, because both reports carry the random
 * visit number that load was given. Floods are held off per edition and for the
 * whole application, never per visitor. Events go after `retentionDays`: a daily
 * job deletes them (`runEditionMaintenance`, `.github/workflows/udrzba-databaze.yml`),
 * writes clean up now and then as a backstop, and the teacher's view never
 * shows an event past retention even if both were late.
 *
 * Whether an edition records at all is its own property, fixed when it was
 * printed (`pdf_editions.protected`) — not the school's current switch.
 * Editions exist only for protected prints, so a school that turns protection
 * off stops making new ones while the papers already handed out keep working.
 */

export { ACCESS_SETTINGS }

export type AccessEventType = 'page_view' | 'repeat_visit' | 'automated_request'

export interface AccessResult {
  /** An event for this visit exists (just written, or by an earlier attempt of the same confirmation). */
  recorded: boolean
  /** The edition had been opened in a browser before this opening. */
  repeated: boolean
  /** Time of the event (ISO); `null` when nothing was recorded. */
  at: string | null
  /** Turned away by the rate limit. */
  limited: boolean
}

const NOT_RECORDED: AccessResult = { recorded: false, repeated: false, at: null, limited: false }

// Without AUTH_SECRET (local run) a per-process key still makes tokens
// unforgeable; they just do not survive a restart.
let fallbackSecret: string | null = null
function secret(): string {
  const configured = process.env.AUTH_SECRET
  if (configured) return `vydani:${configured}`
  fallbackSecret ??= randomBytes(32).toString('hex')
  return fallbackSecret
}

const keyed = (data: string) => createHmac('sha256', secret()).update(data).digest('base64url')

/**
 * Token the notice page hands its script: time and a random number of this
 * page load, signed together with the edition. The number says nothing about
 * the visitor and a reload gets a new one.
 */
export function issueVisitToken(editionId: string, now: number = Date.now()): string {
  const visitId = newId()
  return `${now}.${visitId}.${keyed(`token|${editionId}|${now}|${visitId}`)}`
}

/** The visit number of a valid token, `null` for anything else. */
export function readVisitToken(editionId: string, token: unknown, now: number = Date.now()): string | null {
  if (typeof token !== 'string' || token.length > 200) return null
  const [issued, visitId, signature] = token.split('.')
  const issuedAt = Number(issued)
  if (!Number.isSafeInteger(issuedAt) || !visitId || !signature) return null
  if (issuedAt > now + 60_000 || now - issuedAt > ACCESS_SETTINGS.tokenTtlMs) return null
  const expected = Buffer.from(keyed(`token|${editionId}|${issuedAt}|${visitId}`))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given) ? visitId : null
}

/** The edition when it was really issued and printed with protection — the only kind that records. */
async function trackedEdition(editionId: string): Promise<{ schoolId: string } | null> {
  if (!EDITION_ID_PATTERN.test(editionId)) return null
  const [row] = await db
    .select({ schoolId: pdfEditions.schoolId })
    .from(pdfEditions)
    .where(and(eq(pdfEditions.id, editionId), eq(pdfEditions.status, 'issued'), eq(pdfEditions.protected, true)))
    .limit(1)
  return row ?? null
}

/**
 * Records one access to an edition's notice page.
 *
 * - `via: 'page'` — the server render. Records only a request that is not a
 *   browser (a known robot, or no recognisable user agent); a browser is left
 *   to confirm itself.
 * - `via: 'confirm'` — the page's script (or its `<noscript>` image), with the
 *   visit number from a valid token. A browser is an opening (`repeat_visit`
 *   once the edition was opened before); a robot that runs scripts and admits
 *   it stays an `automated_request`.
 */
export async function recordEditionAccess({
  editionId,
  via,
  visitId,
  userAgent,
  now = Date.now(),
}: {
  editionId: string
  via: 'page' | 'confirm'
  /** Number of this page load (`readVisitToken`). */
  visitId: string
  userAgent: string | null
  now?: number
}): Promise<AccessResult> {
  const { source, agent } = classifyAgent(userAgent)
  if (via === 'page' && source === 'browser') return NOT_RECORDED

  const edition = await trackedEdition(editionId)
  if (!edition) return NOT_RECORDED

  // The event's id comes from the page load, so whatever one load reports more
  // than once — a retried confirmation, a robot seen by the render that then
  // runs the script too — can only ever be one row, however the requests
  // interleave. An opening has an id of its own, so that the render's guess
  // about an unrecognised client does not swallow its confirmation.
  const automated = source === 'automated' || via === 'page'
  const id = automated ? `${visitId}-automat` : visitId
  const alreadyStored = async (): Promise<AccessResult | null> => {
    const [event] = await db
      .select({ at: pdfEditionEvents.createdAt, type: pdfEditionEvents.eventType })
      .from(pdfEditionEvents)
      .where(and(eq(pdfEditionEvents.id, id), eq(pdfEditionEvents.editionId, editionId)))
      .limit(1)
    return event ? { recorded: true, repeated: event.type === 'repeat_visit', at: event.at, limited: false } : null
  }
  const earlierReport = await alreadyStored()
  if (earlierReport) return earlierReport

  // Robots and openings have separate allowances, so link previews cannot use
  // up the room for people. The shared windows are atomic counters across
  // server instances.
  for (const [key, limit] of [
    [`vydani:${editionId}:${automated ? 'automat' : 'otevreni'}`, ACCESS_SETTINGS.editionLimit],
    ['vydani', ACCESS_SETTINGS.globalLimit],
  ] as const) {
    if (!(await takeFromSharedLimit(key, limit, now)).allowed) return { ...NOT_RECORDED, limited: true }
  }

  // Enforce the lifetime-per-edition cap in the INSERT statement itself.
  // A separate COUNT followed by INSERT is racy: concurrent requests can all
  // observe 999 and each insert another event. SQLite/Turso serializes writes,
  // so this single INSERT ... SELECT ... WHERE ... statement admits at most
  // the configured number, across all application instances.
  const countQuery = automated
    ? "SELECT COUNT(*) FROM pdf_edition_events WHERE edition_id = ? AND event_type = 'automated_request'"
    : "SELECT COUNT(*) FROM pdf_edition_events WHERE edition_id = ? AND event_type IN ('page_view', 'repeat_visit')"
  const eventTypeExpression = automated
    ? "'automated_request'"
    : `CASE WHEN (${countQuery}) > 0 THEN 'repeat_visit' ELSE 'page_view' END`
  const at = new Date(now).toISOString()
  const args = automated
    ? [id, editionId, edition.schoolId, at, source, agent, editionId, ACCESS_SETTINGS.maxEventsPerEdition]
    : [id, editionId, edition.schoolId, at, editionId, source, agent, editionId, ACCESS_SETTINGS.maxEventsPerEdition]
  const written = await db.$client.execute({
    sql: `INSERT INTO pdf_edition_events (id, edition_id, school_id, created_at, event_type, source, agent)
          SELECT ?, ?, ?, ?, ${eventTypeExpression}, ?, ?
          WHERE (${countQuery}) < ?
          ON CONFLICT(id) DO NOTHING
          RETURNING id, event_type`,
    args,
  })
  const inserted = written.rows[0]
  if (!inserted) return (await alreadyStored()) ?? { ...NOT_RECORDED, limited: true }
  const eventType = inserted.event_type as AccessEventType

  // Backstop of the daily job. The event is stored by now — a failed cleanup
  // must not turn it into an error.
  if (Math.random() < 1 / ACCESS_SETTINGS.cleanupEvery) {
    await runEditionMaintenance(now).catch((error) => console.error('Edition maintenance failed:', error))
  }
  return { recorded: true, repeated: eventType === 'repeat_visit', at, limited: false }
}

export interface AccessEvent {
  at: string
  type: AccessEventType
  source: AgentSource
  agent: AgentLabel
}

export interface EditionAccessSummary {
  id: string
  variant: 'A' | 'B'
  createdAt: string
  /** Copy number and count for a unique copy; `null` for a plain print. */
  copyNumber: number | null
  copyTotal: number | null
  /** Export the unique copy belongs to; `null` for a plain print. */
  batchId: string | null
  /** The edition was printed with protection, so its QR records access. */
  protected: boolean
  /** Openings from a browser (first and repeated). */
  visits: number
  /** Openings whose user agent was not recognised. */
  unknown: number
  /** Robots, previews and AI tools — shown apart, never as openings. */
  automated: number
  /** Last opening (browser or unknown), not counting robots. */
  lastVisitAt: string | null
  /** Newest first. */
  events: AccessEvent[]
}

/**
 * Newest export first; the copies of one export together, from copy 1 up —
 * they were stored one after another, so their own times differ slightly.
 */
function inPrintOrder<T extends { id: string; createdAt: string; batchId: string | null; copyNumber: number | null }>(
  rows: T[],
): T[] {
  const started = new Map<string, string>()
  for (const row of rows) if (row.batchId && !started.has(row.batchId)) started.set(row.batchId, row.createdAt)
  const startOf = (row: T) => (row.batchId ? started.get(row.batchId)! : row.createdAt)
  return [...rows].sort(
    (a, b) =>
      startOf(b).localeCompare(startOf(a)) ||
      (a.batchId ?? a.id).localeCompare(b.batchId ?? b.id) ||
      (a.copyNumber ?? 0) - (b.copyNumber ?? 0),
  )
}

/** What a teacher types or reads off a photo, as an edition id — or `null` when it cannot be one. */
export function parseEditionId(input: string | null | undefined): string | null {
  const id = (input ?? '').trim().toUpperCase().replace(/\s+/g, '')
  return EDITION_ID_PATTERN.test(id) ? id : null
}

/**
 * Finds the test an edition was printed from, so a number read off a leaked
 * photo leads to its history. Only within the scope's school and only for a
 * test the scope may see — anything else is "not found", as everywhere.
 */
export async function findEditionTest(scope: Scope, editionId: string): Promise<string | null> {
  const id = parseEditionId(editionId)
  if (!id) return null
  const [edition] = await db
    .select({ testId: pdfEditions.testId })
    .from(pdfEditions)
    .where(and(eq(pdfEditions.id, id), eq(pdfEditions.schoolId, scope.schoolId), eq(pdfEditions.status, 'issued')))
    .limit(1)
  if (!edition) return null
  return (await loadTest(scope, edition.testId)) ? edition.testId : null
}

/** Events shown per edition; older ones still count in the numbers. */
const EVENTS_SHOWN = 100

/**
 * Editions of one test with their access history, for whoever may see the
 * test. `null` for a test the scope cannot see — the same 404 as the test.
 * Only issued editions, only events within retention; the numbers are counted
 * in the database, the timeline carries the newest `EVENTS_SHOWN` per edition.
 */
export async function loadTestEditions(
  scope: Scope,
  testId: string,
  now: number = Date.now(),
): Promise<{ test: { id: string; title: string; kind: TestKind }; editions: EditionAccessSummary[] } | null> {
  const test = await loadTest(scope, testId)
  if (!test) return null
  const ofTest = and(
    eq(pdfEditions.schoolId, scope.schoolId),
    eq(pdfEditions.testId, testId),
    eq(pdfEditions.status, 'issued'),
  )
  const editions = await db
    .select({
      id: pdfEditions.id,
      variant: pdfEditions.variant,
      createdAt: pdfEditions.createdAt,
      copyNumber: pdfEditions.copyNumber,
      copyTotal: pdfEditions.copyTotal,
      batchId: pdfEditions.batchId,
      protected: pdfEditions.protected,
    })
    .from(pdfEditions)
    .where(ofTest)
    .orderBy(asc(pdfEditions.createdAt), asc(pdfEditions.id))
    .then(inPrintOrder)
  if (editions.length === 0) return { test: { id: test.id, title: test.title, kind: test.kind }, editions: [] }

  // The school is checked on the events too, not only through the edition.
  const ofTestEvents = and(
    ofTest,
    eq(pdfEditionEvents.schoolId, scope.schoolId),
    gte(pdfEditionEvents.createdAt, retentionCutoff(now)),
  )
  const totals = await db
    .select({
      editionId: pdfEditionEvents.editionId,
      type: pdfEditionEvents.eventType,
      source: pdfEditionEvents.source,
      events: count(),
      last: max(pdfEditionEvents.createdAt),
    })
    .from(pdfEditionEvents)
    .innerJoin(pdfEditions, eq(pdfEditions.id, pdfEditionEvents.editionId))
    .where(ofTestEvents)
    .groupBy(pdfEditionEvents.editionId, pdfEditionEvents.eventType, pdfEditionEvents.source)

  const ranked = db
    .select({
      editionId: pdfEditionEvents.editionId,
      at: pdfEditionEvents.createdAt,
      type: pdfEditionEvents.eventType,
      source: pdfEditionEvents.source,
      agent: pdfEditionEvents.agent,
      position:
        sql<number>`row_number() over (partition by ${pdfEditionEvents.editionId} order by ${pdfEditionEvents.createdAt} desc, ${pdfEditionEvents.id} desc)`.as(
          'position',
        ),
    })
    .from(pdfEditionEvents)
    .innerJoin(pdfEditions, eq(pdfEditions.id, pdfEditionEvents.editionId))
    .where(ofTestEvents)
    .as('ranked')
  const events = await db
    .select()
    .from(ranked)
    .where(lte(ranked.position, EVENTS_SHOWN))
    .orderBy(asc(ranked.editionId), asc(ranked.position))

  return {
    test: { id: test.id, title: test.title, kind: test.kind },
    editions: editions.map((edition) => {
      const own = totals.filter((row) => row.editionId === edition.id)
      const openings = own.filter((row) => row.type !== 'automated_request')
      const sum = (rows: typeof own) => rows.reduce((total, row) => total + row.events, 0)
      return {
        ...edition,
        visits: sum(openings.filter((row) => row.source === 'browser')),
        unknown: sum(openings.filter((row) => row.source !== 'browser')),
        automated: sum(own) - sum(openings),
        lastVisitAt: openings.reduce<string | null>(
          (last, row) => (row.last && (!last || row.last > last) ? row.last : last),
          null,
        ),
        events: events
          .filter((event) => event.editionId === edition.id)
          .map(({ at, type, source, agent }) => ({ at, type, source, agent: agent as AgentLabel })),
      }
    }),
  }
}
