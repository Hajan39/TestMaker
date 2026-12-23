import 'server-only'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { questionSummary } from '@testmaker/core/ai'
import { AI_SETTINGS } from '@testmaker/core/ai/settings'
import type { QuestionContent } from '@testmaker/core/schema'
import { db, questions, testItems, testResultItems, testResults } from '@/db'
import { newId } from './ids'
import { SUCCESS_SETTINGS, type QuestionSuccess } from './questionSuccess'
import type { ResultInput } from './resultSchema'
import { loadTest } from './tests'
import { inSchool, type Scope } from './user'

export interface ClassResult {
  id: string
  label: string
  pupils: number
  createdAt: string
  /** Test item id → pupils without full points. */
  wrong: Record<string, number>
}

/**
 * Only one's own records, even for an administrator: a shared test must not
 * turn into a comparison of colleagues' classes.
 */
const ownResult = (scope: Scope) => and(inSchool(scope, testResults), eq(testResults.ownerId, scope.userId))

/** Classes the caller recorded for the test, oldest first. */
export async function loadTestResults(scope: Scope, testId: string): Promise<ClassResult[]> {
  const rows = await db
    .select({ result: testResults, itemId: testResultItems.itemId, wrong: testResultItems.wrong })
    .from(testResults)
    .leftJoin(testResultItems, eq(testResultItems.resultId, testResults.id))
    .where(and(ownResult(scope), eq(testResults.testId, testId)))
    .orderBy(asc(testResults.createdAt), asc(testResults.id))
  const byId = new Map<string, ClassResult>()
  for (const { result, itemId, wrong } of rows) {
    let entry = byId.get(result.id)
    if (!entry) {
      entry = { id: result.id, label: result.label, pupils: result.pupils, createdAt: result.createdAt, wrong: {} }
      byId.set(result.id, entry)
    }
    if (itemId !== null && wrong !== null) entry.wrong[itemId] = wrong
  }
  return [...byId.values()]
}

/** Saves a class's result, or corrects one (`input.id`). `null` = no such test or record for the caller. */
export async function saveTestResult(scope: Scope, testId: string, input: ResultInput): Promise<string | null> {
  const test = await loadTest(scope, testId)
  if (!test || test.kind !== 'pisemka') return null
  const items = await db
    .select({ id: testItems.id, questionId: testItems.questionId })
    .from(testItems)
    .where(and(inSchool(scope, testItems), eq(testItems.testId, testId), eq(testItems.kind, 'question')))
  if (items.length === 0) return null
  if (input.id) {
    const [existing] = await db
      .select({ id: testResults.id })
      .from(testResults)
      .where(and(ownResult(scope), eq(testResults.id, input.id), eq(testResults.testId, testId)))
      .limit(1)
    if (!existing) return null
  }

  const id = input.id ?? newId()
  const values = { label: input.label, pupils: input.pupils }
  await db.batch([
    input.id
      ? db.update(testResults).set(values).where(and(ownResult(scope), eq(testResults.id, id)))
      : db.insert(testResults).values({ id, schoolId: scope.schoolId, ownerId: scope.userId, testId, ...values }),
    db.delete(testResultItems).where(and(inSchool(scope, testResultItems), eq(testResultItems.resultId, id))),
    db.insert(testResultItems).values(
      items.map((item) => ({
        id: newId(),
        schoolId: scope.schoolId,
        resultId: id,
        itemId: item.id,
        questionId: item.questionId,
        wrong: input.wrong[item.id] ?? 0,
      })),
    ),
  ])
  return id
}

export async function deleteTestResult(scope: Scope, testId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(testResults)
    .where(and(ownResult(scope), eq(testResults.testId, testId), eq(testResults.id, id)))
    .returning({ id: testResults.id })
  return deleted.length > 0
}

const pupilSum = sql<number>`sum(${testResults.pupils})`
const wrongSum = sql<number>`sum(${testResultItems.wrong})`

/**
 * Success of bank questions summed over the whole school — only once enough
 * pupils had them. It names neither the test nor the class.
 */
export async function loadQuestionSuccess(scope: Scope, topicId?: string): Promise<Record<string, QuestionSuccess>> {
  const rows = await db
    .select({ questionId: questions.id, pupils: pupilSum, wrong: wrongSum })
    .from(testResultItems)
    .innerJoin(testResults, eq(testResults.id, testResultItems.resultId))
    .innerJoin(questions, eq(questions.id, testResultItems.questionId))
    .where(
      and(
        inSchool(scope, testResultItems),
        inSchool(scope, questions),
        topicId === undefined ? undefined : eq(questions.topicId, topicId),
      ),
    )
    .groupBy(questions.id)
    .having(sql`${pupilSum} >= ${SUCCESS_SETTINGS.minPupils}`)
  return Object.fromEntries(rows.map((row) => [row.questionId, { pupils: Number(row.pupils), wrong: Number(row.wrong) }]))
}

/**
 * What pupils got wrong most in the topic, as one-line summaries for the
 * model. Suspiciously failed questions are left out — there the fault may be
 * in the question, not in what the class knows.
 */
export async function loadWeakSpots(scope: Scope, topicId: string): Promise<string[]> {
  const success = await loadQuestionSuccess(scope, topicId)
  const weak = Object.entries(success)
    .map(([id, { pupils, wrong }]) => ({ id, rate: 1 - wrong / pupils }))
    .filter(({ rate }) => rate < SUCCESS_SETTINGS.weak && rate >= SUCCESS_SETTINGS.suspicious)
    .sort((a, b) => a.rate - b.rate)
    .slice(0, AI_SETTINGS.weakSpots)
  if (weak.length === 0) return []
  const rows = await db
    .select({ id: questions.id, type: questions.type, payload: questions.payload })
    .from(questions)
    .where(and(inSchool(scope, questions), eq(questions.status, 'approved'), inArray(questions.id, weak.map(({ id }) => id))))
  const byId = new Map(rows.map((row) => [row.id, row]))
  return weak.flatMap(({ id }) => {
    const row = byId.get(id)
    return row ? [questionSummary(row as unknown as QuestionContent)] : []
  })
}
