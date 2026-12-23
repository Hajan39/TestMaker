import 'server-only'
import { sql } from 'drizzle-orm'
import { db, rateLimits } from '@/db'

/**
 * Fixed-window counter in the database: every server instance counts into the
 * same row, so the limit holds for the whole deployment (`rateLimit.ts` counts
 * per instance only). The key names the thing being protected, never the
 * person asking — no address and nothing derived from one belongs here.
 *
 * The whole decision is one statement, so simultaneous requests cannot both
 * take the last place. A refused request changes nothing: it neither uses up
 * the allowance nor prolongs the window.
 */
export interface SharedLimit {
  limit: number
  windowMs: number
}

export type SharedLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number }

export async function takeFromSharedLimit(
  key: string,
  { limit, windowMs }: SharedLimit,
  now: number = Date.now(),
): Promise<SharedLimitResult> {
  const expired = sql`${rateLimits.windowStartedAt} <= ${now - windowMs}`
  const taken = await db
    .insert(rateLimits)
    .values({ key, windowStartedAt: now, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        windowStartedAt: sql`case when ${expired} then ${now} else ${rateLimits.windowStartedAt} end`,
      },
      setWhere: sql`${expired} or ${rateLimits.count} < ${limit}`,
    })
    .returning({ key: rateLimits.key })
  if (taken.length > 0) return { allowed: true }

  const [row] = await db
    .select({ startedAt: rateLimits.windowStartedAt })
    .from(rateLimits)
    .where(sql`${rateLimits.key} = ${key}`)
    .limit(1)
  const leftMs = row ? row.startedAt + windowMs - now : 0
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(leftMs / 1000)) }
}
