import { and, eq, isNotNull, lt, sql } from 'drizzle-orm'
import { assets, db, pdfEditionEvents, pdfEditions, questions, rateLimits, schools, testItems } from '@/db'

/**
 * Settings and housekeeping of the edition access log (`lib/editionAccess.ts`).
 * Kept apart and free of everything but the database, so the daily
 * maintenance script (`scripts/edition-maintenance.ts`) can load it without
 * the rest of the application.
 */

export const ACCESS_SETTINGS = {
  /** How long the page's token is good for confirming an opening. */
  tokenTtlMs: 30 * 60 * 1000,
  /** How long events are kept: a school half-year is enough to look back on a test. */
  retentionDays: 180,
  /**
   * Events per edition, separately for openings and for robots — a whole class
   * scanning at once fits. Counted in the database (`lib/sharedRateLimit.ts`),
   * so it holds across server instances.
   */
  editionLimit: { limit: 120, windowMs: 10 * 60 * 1000 },
  /** Events of all editions together: far above any real use, it only bounds what a flood can write. */
  globalLimit: { limit: 3000, windowMs: 10 * 60 * 1000 },
  /** Openings, and separately robots, kept per edition at all; further ones are turned away. */
  maxEventsPerEdition: 1000,
  /** Clean up old events roughly once per this many writes (backstop of the daily job). */
  cleanupEvery: 200,
  /** A reserved edition whose PDF never finished is removed after this. */
  pendingEditionLifetimeMs: 60 * 60 * 1000,
  /** Shared request counters (`lib/sharedRateLimit.ts`) idle this long are dropped. */
  rateLimitLifetimeMs: 24 * 60 * 60 * 1000,
  /** An uploaded image no question or test uses is removed after this. */
  unusedImageDays: 30,
} as const

/** The oldest moment an event may be from and still be kept or shown. */
export function retentionCutoff(now: number): string {
  return new Date(now - ACCESS_SETTINGS.retentionDays * 24 * 60 * 60 * 1000).toISOString()
}

/**
 * Deletes events past retention; returns how many went. Also wipes keys the
 * log used to derive from the visitor's address and browser: nothing writes
 * them any more, but older rows and restored backups may still carry them.
 */
export async function cleanupEditionEvents(now: number = Date.now()): Promise<number> {
  const deleted = await db
    .delete(pdfEditionEvents)
    .where(lt(pdfEditionEvents.createdAt, retentionCutoff(now)))
    .returning({ id: pdfEditionEvents.id })
  await db
    .update(pdfEditionEvents)
    .set({ dedupKey: null })
    .where(isNotNull(pdfEditionEvents.dedupKey))
  return deleted.length
}

/**
 * Removes editions that were reserved but whose PDF never finished (the
 * function was killed mid-render, so neither the success nor the failure
 * branch ran). Nobody holds such a paper; returns how many went.
 */
export async function cleanupPendingEditions(now: number = Date.now()): Promise<number> {
  const cutoff = new Date(now - ACCESS_SETTINGS.pendingEditionLifetimeMs).toISOString()
  const deleted = await db
    .delete(pdfEditions)
    .where(and(eq(pdfEditions.status, 'pending'), lt(pdfEditions.createdAt, cutoff)))
    .returning({ id: pdfEditions.id })
  return deleted.length
}

/** Drops request counters whose window is long over; a new request starts a fresh one. */
export async function cleanupRateLimits(now: number = Date.now()): Promise<void> {
  await db.delete(rateLimits).where(lt(rateLimits.windowStartedAt, now - ACCESS_SETTINGS.rateLimitLifetimeMs))
}

/**
 * Removes images nothing refers to: uploaded into a question that was never
 * saved, or replaced by another one. Ids are looked for in the stored text of
 * the bank questions and of the copies frozen in tests, whatever the type,
 * and in the look of the schools (their logo).
 * It reads whole tables, so only the daily script runs it, never a request.
 */
export async function cleanupUnusedImages(now: number = Date.now()): Promise<number> {
  const cutoff = new Date(now - ACCESS_SETTINGS.unusedImageDays * 24 * 60 * 60 * 1000).toISOString()
  const deleted = await db
    .delete(assets)
    .where(
      and(
        lt(assets.createdAt, cutoff),
        sql`not exists (select 1 from ${questions} where instr(${questions.payload}, ${assets.id}) > 0 or instr(coalesce(${questions.blocks}, ''), ${assets.id}) > 0)`,
        sql`not exists (select 1 from ${testItems} where instr(coalesce(${testItems.questionSnapshot}, ''), ${assets.id}) > 0)`,
        sql`not exists (select 1 from ${schools} where instr(coalesce(${schools.look}, ''), ${assets.id}) > 0)`,
      ),
    )
    .returning({ id: assets.id })
  return deleted.length
}

/**
 * Everything the access log needs done regularly. Run daily by the
 * maintenance workflow (`scripts/edition-maintenance.ts`) and now and then
 * after a write; safe to run at any time and any number of times.
 */
export async function runEditionMaintenance(now: number = Date.now()): Promise<{ events: number; pendingEditions: number }> {
  const events = await cleanupEditionEvents(now)
  const pendingEditions = await cleanupPendingEditions(now)
  await cleanupRateLimits(now)
  return { events, pendingEditions }
}

