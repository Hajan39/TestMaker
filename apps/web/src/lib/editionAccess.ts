import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, asc, count, desc, eq, gt, inArray, isNotNull, lt } from 'drizzle-orm'
import { EDITION_ID_PATTERN } from '@testmaker/core/pdf/protection'
import type { TestKind } from '@testmaker/core/schema'
import { db, pdfEditionEvents, pdfEditions, schools } from '@/db'
import { classifyAgent, type AgentLabel, type AgentSource } from './agent'
import { newId } from './ids'
import { createRateLimiter } from './rateLimit'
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
 * render gave it. Robots that run scripts and pass as a browser still slip
 * through as openings — the teacher's view says the log is no proof.
 *
 * Privacy: no address and no raw user agent are stored; the address lives
 * only inside a keyed hash with a daily salt that folds reloads into one
 * event and is cleared after a day. Events go after `RETENTION_DAYS`.
 *
 * Nothing is recorded when the school has PDF protection off — the page then
 * says nothing about recording either.
 */

export const ACCESS_SETTINGS = {
  /** Repeated requests from the same place within this window are one event. */
  dedupWindowMs: 10 * 60 * 1000,
  /** How long the page's token is good for confirming an opening. */
  tokenTtlMs: 30 * 60 * 1000,
  /** How long events are kept: a school half-year is enough to look back on a test. */
  retentionDays: 180,
  /** Dedup keys are cleared after this — they serve only the window above. */
  dedupKeyLifetimeMs: 24 * 60 * 60 * 1000,
  /**
   * Requests per address per minute (opening and robot fetches together). A
   * whole school sits behind one address, so this must let a few classes scan
   * in the same minute; the per-edition caps below do the rest.
   */
  perAddressPerMinute: 120,
  /** Events stored per edition per ten minutes — a whole class scanning at once fits. */
  perEditionPer10Minutes: 120,
  /** Events kept per edition at all; further ones are turned away. */
  maxEventsPerEdition: 1000,
  /** Clean up old events roughly once per this many writes. */
  cleanupEvery: 200,
} as const

export type AccessEventType = 'page_view' | 'repeat_visit' | 'automated_request'

export interface AccessResult {
  /** An event for this request exists (just written, or folded into a recent one). */
  recorded: boolean
  /** The edition had been opened in a browser before this opening. */
  repeated: boolean
  /** Time of the event (ISO); `null` when nothing was recorded. */
  at: string | null
  /** Turned away by the rate limit. */
  limited: boolean
}

const NOT_RECORDED: AccessResult = { recorded: false, repeated: false, at: null, limited: false }

const addressLimiter = createRateLimiter({ limit: ACCESS_SETTINGS.perAddressPerMinute, windowMs: 60_000 })
const editionLimiter = createRateLimiter({ limit: ACCESS_SETTINGS.perEditionPer10Minutes, windowMs: 10 * 60_000 })

/** Tests only: forget the counters between cases. */
export function resetAccessLimits(): void {
  addressLimiter.reset()
  editionLimiter.reset()
}

// Without AUTH_SECRET (local run) a per-process key still makes tokens and
// hashes unforgeable; they just do not survive a restart.
let fallbackSecret: string | null = null
function secret(): string {
  const configured = process.env.AUTH_SECRET
  if (configured) return `vydani:${configured}`
  fallbackSecret ??= randomBytes(32).toString('hex')
  return fallbackSecret
}

const keyed = (data: string) => createHmac('sha256', secret()).update(data).digest('base64url')

/** Token the notice page hands its script: edition and time, signed. */
export function issueVisitToken(editionId: string, now: number = Date.now()): string {
  return `${now}.${keyed(`token|${editionId}|${now}`)}`
}

export function verifyVisitToken(editionId: string, token: unknown, now: number = Date.now()): boolean {
  if (typeof token !== 'string' || token.length > 200) return false
  const [issued, signature] = token.split('.')
  const issuedAt = Number(issued)
  if (!Number.isSafeInteger(issuedAt) || !signature) return false
  if (issuedAt > now + 60_000 || now - issuedAt > ACCESS_SETTINGS.tokenTtlMs) return false
  const expected = Buffer.from(keyed(`token|${editionId}|${issuedAt}`))
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

/** Whether the edition exists and its school still has protection on. */
async function trackedEdition(editionId: string): Promise<{ schoolId: string } | null> {
  if (!EDITION_ID_PATTERN.test(editionId)) return null
  const [row] = await db
    .select({ schoolId: pdfEditions.schoolId, on: schools.pdfProtection })
    .from(pdfEditions)
    .innerJoin(schools, eq(schools.id, pdfEditions.schoolId))
    .where(eq(pdfEditions.id, editionId))
    .limit(1)
  return row?.on ? { schoolId: row.schoolId } : null
}

/**
 * Records one access to an edition's notice page.
 *
 * - `via: 'page'` — the server render. Records only a request that is not a
 *   browser (a known robot, or no recognisable user agent); a browser is left
 *   to confirm itself.
 * - `via: 'confirm'` — the page's script, with a valid token. A browser is an
 *   opening (`repeat_visit` once the edition was opened before); a robot that
 *   runs scripts and admits it stays an `automated_request`.
 */
export async function recordEditionAccess({
  editionId,
  via,
  userAgent,
  address,
  now = Date.now(),
}: {
  editionId: string
  via: 'page' | 'confirm'
  userAgent: string | null
  address: string | null
  now?: number
}): Promise<AccessResult> {
  const { source, agent } = classifyAgent(userAgent)
  if (via === 'page' && source === 'browser') return NOT_RECORDED

  // The limit comes before any query: a flood must not reach the database.
  const where = address ?? 'bez-adresy'
  if (!addressLimiter.hit(keyed(`addr|${where}`), now)) return { ...NOT_RECORDED, limited: true }

  const edition = await trackedEdition(editionId)
  if (!edition) return NOT_RECORDED

  const automated = source === 'automated' || via === 'page'
  const day = new Date(now).toISOString().slice(0, 10)

  // One key per place, device and edition for today; a robot and the page's
  // own confirmation are kept apart so a preview does not swallow the opening.
  const dedupKey = keyed(`dedup|${day}|${editionId}|${where}|${userAgent ?? ''}|${automated ? 'robot' : 'page'}`)
  const since = new Date(now - ACCESS_SETTINGS.dedupWindowMs).toISOString()
  const [recent] = await db
    .select({ at: pdfEditionEvents.createdAt, type: pdfEditionEvents.eventType })
    .from(pdfEditionEvents)
    .where(and(eq(pdfEditionEvents.dedupKey, dedupKey), gt(pdfEditionEvents.createdAt, since)))
    .orderBy(desc(pdfEditionEvents.createdAt))
    .limit(1)
  if (recent) return { recorded: true, repeated: recent.type === 'repeat_visit', at: recent.at, limited: false }

  if (!editionLimiter.hit(editionId, now)) return { ...NOT_RECORDED, limited: true }
  // The counters above live in one server instance. This cap is in the
  // database, so no amount of patience or instances can grow one edition's
  // log without bound — past it the log says nothing new anyway.
  const [{ stored } = { stored: 0 }] = await db
    .select({ stored: count() })
    .from(pdfEditionEvents)
    .where(eq(pdfEditionEvents.editionId, editionId))
  if (stored >= ACCESS_SETTINGS.maxEventsPerEdition) return { ...NOT_RECORDED, limited: true }

  let eventType: AccessEventType = 'automated_request'
  if (!automated) {
    const [earlier] = await db
      .select({ id: pdfEditionEvents.id })
      .from(pdfEditionEvents)
      .where(
        and(
          eq(pdfEditionEvents.editionId, editionId),
          inArray(pdfEditionEvents.eventType, ['page_view', 'repeat_visit']),
        ),
      )
      .limit(1)
    eventType = earlier ? 'repeat_visit' : 'page_view'
  }

  const at = new Date(now).toISOString()
  await db.insert(pdfEditionEvents).values({
    id: newId(),
    editionId,
    schoolId: edition.schoolId,
    createdAt: at,
    eventType,
    source,
    agent,
    dedupKey,
  })
  // ponytail: cleanup on write (randomly once per ~200 writes); a cron job once it is needed.
  // The event is stored by now — a failed cleanup must not turn it into an error.
  if (Math.random() < 1 / ACCESS_SETTINGS.cleanupEvery) {
    await cleanupEditionEvents(now).catch((error) => console.error('Failed to clean up edition events:', error))
  }
  return { recorded: true, repeated: eventType === 'repeat_visit', at, limited: false }
}

/** Deletes events past retention and clears day-old dedup keys; returns how many events went. */
export async function cleanupEditionEvents(now: number = Date.now()): Promise<number> {
  const cutoff = new Date(now - ACCESS_SETTINGS.retentionDays * 24 * 60 * 60 * 1000).toISOString()
  const deleted = await db
    .delete(pdfEditionEvents)
    .where(lt(pdfEditionEvents.createdAt, cutoff))
    .returning({ id: pdfEditionEvents.id })
  const keyCutoff = new Date(now - ACCESS_SETTINGS.dedupKeyLifetimeMs).toISOString()
  await db
    .update(pdfEditionEvents)
    .set({ dedupKey: null })
    .where(and(isNotNull(pdfEditionEvents.dedupKey), lt(pdfEditionEvents.createdAt, keyCutoff)))
  return deleted.length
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

/** Events shown per edition; older ones still count in the numbers. */
const EVENTS_SHOWN = 100

/**
 * Editions of one test with their access history, for whoever may see the
 * test. `null` for a test the scope cannot see — the same 404 as the test.
 */
export async function loadTestEditions(
  scope: Scope,
  testId: string,
): Promise<{ test: { id: string; title: string; kind: TestKind }; editions: EditionAccessSummary[] } | null> {
  const test = await loadTest(scope, testId)
  if (!test) return null
  const editions = await db
    .select({
      id: pdfEditions.id,
      variant: pdfEditions.variant,
      createdAt: pdfEditions.createdAt,
      copyNumber: pdfEditions.copyNumber,
      copyTotal: pdfEditions.copyTotal,
      batchId: pdfEditions.batchId,
    })
    .from(pdfEditions)
    .where(and(eq(pdfEditions.schoolId, scope.schoolId), eq(pdfEditions.testId, testId)))
    .orderBy(asc(pdfEditions.createdAt), asc(pdfEditions.id))
    .then(inPrintOrder)
  const events = editions.length
    ? await db
        .select({
          editionId: pdfEditionEvents.editionId,
          at: pdfEditionEvents.createdAt,
          type: pdfEditionEvents.eventType,
          source: pdfEditionEvents.source,
          agent: pdfEditionEvents.agent,
        })
        .from(pdfEditionEvents)
        .where(
          and(
            eq(pdfEditionEvents.schoolId, scope.schoolId),
            inArray(
              pdfEditionEvents.editionId,
              editions.map((edition) => edition.id),
            ),
          ),
        )
        .orderBy(desc(pdfEditionEvents.createdAt), desc(pdfEditionEvents.id))
    : []

  return {
    test: { id: test.id, title: test.title, kind: test.kind },
    editions: editions.map((edition) => {
      const own = events.filter((event) => event.editionId === edition.id)
      const openings = own.filter((event) => event.type !== 'automated_request')
      return {
        ...edition,
        visits: openings.filter((event) => event.source === 'browser').length,
        unknown: openings.filter((event) => event.source !== 'browser').length,
        automated: own.length - openings.length,
        lastVisitAt: openings[0]?.at ?? null,
        events: own.slice(0, EVENTS_SHOWN).map(({ at, type, source, agent }) => ({
          at,
          type,
          source,
          agent: agent as AgentLabel,
        })),
      }
    }),
  }
}
