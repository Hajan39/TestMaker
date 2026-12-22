import { and, asc, eq, sql } from 'drizzle-orm'
import { aiNotConfiguredMessage, describeAiError, isAiConfigured } from '@testmaker/core/ai'
import { db, generationJobs } from '@/db'
import { callRecorder } from '@/lib/aiUsage'
import { generateForTopic } from '@/lib/generation'
import { scopeFromJob, withScope, writeAudit } from '@/lib/user'
import { technicalDetail } from '@/lib/aiFailure'
import { expireStaleJobs } from '@/lib/jobs'

export const runtime = 'nodejs'
export const maxDuration = 300

/**
 * Processes one job from the queue. The UI calls the endpoint in a loop while it
 * returns `remaining > 0` — that keeps us within the function time limit on Vercel too.
 */
export async function POST(request: Request) {
  return authorised(request)
}

/** The same for a scheduler (Vercel Cron, cron on Synology), which sends `CRON_SECRET`. */
export async function GET(request: Request) {
  return authorised(request)
}

/**
 * The gate lets a signed cookie through without looking at the database, so
 * the decision is made again here: either the scheduler's shared secret, or
 * an account that may write — a read-only or blocked account must not be able
 * to spend the school's AI quota by calling this address.
 */
async function authorised(request: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && request.headers.get('authorization') === `Bearer ${cronSecret}`) return runOne(null)
  // A signed-in teacher drains her own school's queue only: the scheduler is
  // the one runner that works for everyone. Otherwise her browser would be
  // handed other schools' job ids and error texts and would keep looping
  // until every school's queue was empty.
  return withScope((account) => runOne(account.schoolId), { write: true })
}

async function runOne(schoolId: string | null) {
  const mine = schoolId ? eq(generationJobs.schoolId, schoolId) : undefined
  if (!isAiConfigured()) {
    return Response.json({ error: aiNotConfiguredMessage() }, { status: 503 })
  }

  // First collect what an interrupted run left behind (`expireStaleJobs`).
  const { requeued: revived } = await expireStaleJobs(null)

  /*
   * Which job is next. Not simply the oldest in the whole queue: whoever
   * enqueues a whole grade should delay others by one job, not by an hour.
   * So a requester with nothing running goes first, and only then does job age decide.
   */
  const [job] = await db
    .select()
    .from(generationJobs)
    .where(and(eq(generationJobs.status, 'queued'), mine))
    .orderBy(
      sql`(select count(*) from ${generationJobs} active
            where active.requested_by = ${generationJobs.requestedBy} and active.status = 'running')`,
      asc(generationJobs.createdAt),
    )
    .limit(1)

  if (!job) return Response.json({ processed: false, remaining: 0, revived })

  // Mark as running; if that fails, another run took the job.
  const claimed = await db
    .update(generationJobs)
    .set({ status: 'running', startedAt: new Date().toISOString() })
    .where(and(eq(generationJobs.id, job.id), eq(generationJobs.status, 'queued')))
    .returning({ id: generationJobs.id })

  if (claimed.length === 0) return Response.json({ processed: false, remaining: await remaining(schoolId) })

  try {
    const outcome = await generateForTopic(scopeFromJob(job), job.topicId, job.params, {
      // The queue runs without a signed-in person — no user in the AI usage overview.
      onCall: callRecorder({ schoolId: job.schoolId, userId: null }, 'otazky'),
    })
    await db
      .update(generationJobs)
      .set({
        status: 'done',
        producedCount: outcome.created,
        finishedAt: new Date().toISOString(),
      })
      .where(eq(generationJobs.id, job.id))
    return Response.json({
      processed: true,
      jobId: job.id,
      created: outcome.created,
      // For the run summary: many repeats mean the topics' materials are running out.
      requested: outcome.requested,
      similar: outcome.similar,
      remaining: await remaining(schoolId),
    })
  } catch (error) {
    // The queue stores the user-facing message — the teacher sees it on the stopped job.
    const { message } = describeAiError(error)
    await db
      .update(generationJobs)
      .set({ status: 'error', error: message, finishedAt: new Date().toISOString() })
      .where(eq(generationJobs.id, job.id))
    await writeAudit({
      schoolId: job.schoolId,
      userId: job.requestedBy,
      action: 'fronta-chyba',
      entity: 'topic',
      entityId: job.topicId,
      detail: { message, technicky: technicalDetail(error) },
      severity: 'chyba',
    })
    return Response.json({
      processed: true,
      jobId: job.id,
      error: message,
      remaining: await remaining(schoolId),
    })
  }
}

async function remaining(schoolId: string | null): Promise<number> {
  const rows = await db
    .select({ id: generationJobs.id })
    .from(generationJobs)
    .where(and(eq(generationJobs.status, 'queued'), schoolId ? eq(generationJobs.schoolId, schoolId) : undefined))
  return rows.length
}
