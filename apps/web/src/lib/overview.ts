import 'server-only'
import { and, count, desc, eq, gte, ne, sql } from 'drizzle-orm'
import { isoAgo } from '@testmaker/core/dates'
import { db, questions, testItems, tests } from '@/db'
import { inSchool, type Scope } from './user'

/** Days the "recent" numbers look back. */
export const RECENT_DAYS = 30
const RECENT_TESTS = 5

export interface Overview {
  tests: number
  testsRecent: number
  editedRecent: number
  questions: number
  recent: { id: string; title: string; createdAt: string; updatedAt: string; questionCount: number }[]
}

/**
 * The signed-in person's own work. Deliberately not `ownedBy`: an
 * administrator may open every test of the school, but these are "mine" only.
 */
export async function loadOverview(scope: Scope, now: number = Date.now()): Promise<Overview> {
  const since = isoAgo(RECENT_DAYS, 'day', now)
  const mine = and(inSchool(scope, tests), eq(tests.ownerId, scope.userId), eq(tests.kind, 'pisemka'))
  const countWhere = (condition: ReturnType<typeof sql>) =>
    sql<number>`coalesce(sum(case when ${condition} then 1 else 0 end), 0)`.mapWith(Number)

  const [[counts], [bank], recent] = await Promise.all([
    db
      .select({
        tests: sql<number>`count(*)`.mapWith(Number),
        testsRecent: countWhere(sql`${gte(tests.createdAt, since)}`),
        // Saved again after it was made; a new test alone is not an edit.
        editedRecent: countWhere(sql`${gte(tests.updatedAt, since)} and ${tests.updatedAt} > ${tests.createdAt}`),
      })
      .from(tests)
      .where(mine),
    db
      .select({ value: sql<number>`count(*)`.mapWith(Number) })
      .from(questions)
      .where(and(inSchool(scope, questions), eq(questions.createdBy, scope.userId), ne(questions.status, 'rejected'))),
    db
      .select({
        id: tests.id,
        title: tests.title,
        createdAt: tests.createdAt,
        updatedAt: tests.updatedAt,
        questionCount: count(testItems.id),
      })
      .from(tests)
      .leftJoin(testItems, and(eq(testItems.testId, tests.id), eq(testItems.kind, 'question')))
      .where(mine)
      .groupBy(tests.id)
      .orderBy(desc(tests.updatedAt))
      .limit(RECENT_TESTS),
  ])
  return {
    tests: counts?.tests ?? 0,
    testsRecent: counts?.testsRecent ?? 0,
    editedRecent: counts?.editedRecent ?? 0,
    questions: bank?.value ?? 0,
    recent,
  }
}

/** Title of one of the caller's own tests; `null` for anyone else's or a missing one. */
export async function loadOwnTestTitle(scope: Scope, testId: string): Promise<string | null> {
  const [row] = await db
    .select({ title: tests.title })
    .from(tests)
    .where(and(inSchool(scope, tests), eq(tests.ownerId, scope.userId), eq(tests.kind, 'pisemka'), eq(tests.id, testId)))
    .limit(1)
  return row?.title ?? null
}
