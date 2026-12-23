import 'server-only'
import { AI_SETTINGS } from '@testmaker/core/ai'
import { t } from '@testmaker/core/i18n'
import { takeFromSharedLimit } from './sharedRateLimit'
import type { Scope } from './user'

/**
 * Counts one AI request of the account; the response to send when it is over
 * the hourly limit, `null` when it may go on. Asked after the input is checked
 * and before any model is called. The scheduler's queue run is not counted —
 * its jobs were counted when a teacher enqueued them.
 */
export async function aiLimitResponse(scope: Scope): Promise<Response | null> {
  const quota = await takeFromSharedLimit(`ai:${scope.userId}`, {
    limit: AI_SETTINGS.requestsPerUserPerHour,
    windowMs: 60 * 60_000,
  })
  if (quota.allowed) return null
  return Response.json(
    { error: t('generation:userLimit', { count: Math.ceil(quota.retryAfterSeconds / 60) }) },
    { status: 429, headers: { 'retry-after': String(quota.retryAfterSeconds) } },
  )
}
