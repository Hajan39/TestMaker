import 'server-only'
import { and, asc, count, eq, inArray, max } from 'drizzle-orm'
import { parseOutcomes } from '@testmaker/core/schema'
import { db, grades, outcomes, questions, subjects, topicOutcomes, topics } from '@/db'
import { newId } from './ids'
import { sortTopics } from './topicOrder'
import { inSchool, type Scope } from './user'

export interface OutcomeRow {
  id: string
  code: string
  text: string
  topicIds: string[]
}

export interface GradeOutcomes {
  gradeId: string
  gradeName: string
  subjectName: string
  topics: { id: string; name: string; questionCount: number }[]
  outcomes: OutcomeRow[]
}

async function loadGrade(scope: Scope, gradeId: string) {
  const [grade] = await db
    .select({ gradeId: grades.id, gradeName: grades.name, subjectName: subjects.name })
    .from(grades)
    .innerJoin(subjects, eq(subjects.id, grades.subjectId))
    .where(and(inSchool(scope, grades), eq(grades.id, gradeId)))
    .limit(1)
  return grade ?? null
}

/** Outcomes of one class with the topics that cover them; `null` for a foreign or missing class. */
export async function loadGradeOutcomes(scope: Scope, gradeId: string): Promise<GradeOutcomes | null> {
  const grade = await loadGrade(scope, gradeId)
  if (!grade) return null
  const [topicRows, counts, outcomeRows, links] = await Promise.all([
    db
      .select({ id: topics.id, name: topics.name, position: topics.position })
      .from(topics)
      .where(and(inSchool(scope, topics), eq(topics.gradeId, gradeId)))
      .then(sortTopics),
    db
      .select({ topicId: questions.topicId, value: count() })
      .from(questions)
      .innerJoin(topics, eq(topics.id, questions.topicId))
      // Only questions that can get into a test.
      .where(and(inSchool(scope, questions), eq(topics.gradeId, gradeId), eq(questions.status, 'approved')))
      .groupBy(questions.topicId),
    db
      .select({ id: outcomes.id, code: outcomes.code, text: outcomes.text })
      .from(outcomes)
      .where(and(inSchool(scope, outcomes), eq(outcomes.gradeId, gradeId)))
      .orderBy(asc(outcomes.position), asc(outcomes.id)),
    // A topic moved to another class keeps its rows, but they no longer count here.
    db
      .select({ outcomeId: topicOutcomes.outcomeId, topicId: topicOutcomes.topicId })
      .from(topicOutcomes)
      .innerJoin(topics, eq(topics.id, topicOutcomes.topicId))
      .where(and(inSchool(scope, topicOutcomes), eq(topics.gradeId, gradeId))),
  ])
  const countOf = new Map(counts.map((row) => [row.topicId, Number(row.value)]))
  return {
    ...grade,
    topics: topicRows.map(({ id, name }) => ({ id, name, questionCount: countOf.get(id) ?? 0 })),
    outcomes: outcomeRows.map((row) => ({
      ...row,
      topicIds: links.filter((link) => link.outcomeId === row.id).map((link) => link.topicId),
    })),
  }
}

/** Outcomes a topic covers — for the short line on the topic page. */
export async function loadTopicOutcomes(scope: Scope, topicId: string): Promise<{ id: string; code: string; text: string }[]> {
  return db
    .select({ id: outcomes.id, code: outcomes.code, text: outcomes.text })
    .from(topicOutcomes)
    .innerJoin(outcomes, eq(outcomes.id, topicOutcomes.outcomeId))
    .innerJoin(topics, and(eq(topics.id, topicOutcomes.topicId), eq(topics.gradeId, outcomes.gradeId)))
    .where(and(inSchool(scope, topicOutcomes), eq(topicOutcomes.topicId, topicId)))
    .orderBy(asc(outcomes.position), asc(outcomes.id))
}

/**
 * Adds pasted outcomes to a class. A code that is already there only gets the
 * new text, so pasting a corrected list again keeps the assigned topics.
 */
export async function addOutcomes(
  scope: Scope,
  gradeId: string,
  pasted: string,
): Promise<{ added: number; updated: number } | null> {
  if (!(await loadGrade(scope, gradeId))) return null
  const inGrade = and(inSchool(scope, outcomes), eq(outcomes.gradeId, gradeId))
  const existing = await db.select().from(outcomes).where(inGrade)
  const [last] = await db.select({ value: max(outcomes.position) }).from(outcomes).where(inGrade)
  const byKey = new Map(existing.map((row) => [row.code || row.text, row]))
  let position = last?.value ?? -1
  const fresh: (typeof outcomes.$inferInsert)[] = []
  const changed: { id: string; text: string }[] = []
  for (const { code, text } of parseOutcomes(pasted)) {
    const known = byKey.get(code || text)
    if (!known) fresh.push({ id: newId(), schoolId: scope.schoolId, gradeId, code, text, position: (position += 1) })
    else if (known.text !== text) changed.push({ id: known.id, text })
  }
  const writes = [
    ...(fresh.length > 0 ? [db.insert(outcomes).values(fresh)] : []),
    ...changed.map(({ id, text }) => db.update(outcomes).set({ text }).where(and(inGrade, eq(outcomes.id, id)))),
  ]
  const [first, ...rest] = writes
  if (first) await db.batch([first, ...rest])
  return { added: fresh.length, updated: changed.length }
}

/** Sets which topics cover the outcome; topics of other classes are ignored. */
export async function assignTopics(scope: Scope, outcomeId: string, topicIds: string[]): Promise<boolean> {
  const [outcome] = await db
    .select({ gradeId: outcomes.gradeId })
    .from(outcomes)
    .where(and(inSchool(scope, outcomes), eq(outcomes.id, outcomeId)))
    .limit(1)
  if (!outcome) return false
  const valid = topicIds.length
    ? await db
        .select({ id: topics.id })
        .from(topics)
        .where(and(inSchool(scope, topics), eq(topics.gradeId, outcome.gradeId), inArray(topics.id, topicIds)))
    : []
  const clear = db.delete(topicOutcomes).where(and(inSchool(scope, topicOutcomes), eq(topicOutcomes.outcomeId, outcomeId)))
  if (valid.length === 0) await clear
  else {
    await db.batch([
      clear,
      db
        .insert(topicOutcomes)
        .values(valid.map(({ id }) => ({ id: newId(), schoolId: scope.schoolId, topicId: id, outcomeId }))),
    ])
  }
  return true
}

export async function deleteOutcome(scope: Scope, outcomeId: string): Promise<boolean> {
  const deleted = await db
    .delete(outcomes)
    .where(and(inSchool(scope, outcomes), eq(outcomes.id, outcomeId)))
    .returning({ id: outcomes.id })
  return deleted.length > 0
}
