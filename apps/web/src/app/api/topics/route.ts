import { and, asc, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { db, grades, materials, puzzles, questions, tests, topicOutcomes, topics } from '@/db'
import { recomputeTopicContent } from '@/lib/duplicates'
import { isTopicBusy, topicBusyMessage } from '@/lib/generation'
import { newId } from '@/lib/ids'
import { deleteOriginals } from '@/lib/originals'
import { inSchool, withScope, type Scope } from '@/lib/user'
import { t } from '@testmaker/core/i18n'

export const runtime = 'nodejs'

const patchSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(200).optional(),
    /** Grade name; an empty string means "no grade". The grade is created if it doesn't exist yet. */
    gradeName: z.string().max(60).optional(),
  })
  .refine((value) => value.name !== undefined || value.gradeName !== undefined, {
    message: 'Nothing to change',
  })

const mergeSchema = z.object({ sourceId: z.string().min(1), targetId: z.string().min(1) })
const moveSchema = z.object({ materialId: z.string().min(1), topicId: z.string().min(1) })

/**
 * Options for managing a group.
 * `siblingsOf` returns the other topics of the same grade (for merging and moving a material),
 * `gradesOf` returns the grades of the same subject (for re-assigning the topic).
 */
export async function GET(request: Request) {
  return withScope(async (account) => {
  const params = new URL(request.url).searchParams
  const siblingsOf = params.get('siblingsOf')
  const gradesOf = params.get('gradesOf')
  const topicId = siblingsOf ?? gradesOf
  if (!topicId) return Response.json({ topics: [], grades: [] })

  const [current] = await db
    .select({ gradeId: topics.gradeId, subjectId: grades.subjectId, gradeName: grades.name })
    .from(topics)
    .innerJoin(grades, eq(grades.id, topics.gradeId))
    .where(and(inSchool(account, topics), eq(topics.id, topicId)))
    .limit(1)
  if (!current) return Response.json({ topics: [], grades: [] })

  if (gradesOf) {
    const rows = await db
      .select({ id: grades.id, name: grades.name })
      .from(grades)
      .where(and(inSchool(account, grades), eq(grades.subjectId, current.subjectId)))
      .orderBy(asc(grades.position), asc(grades.name))
    return Response.json({ grades: rows, currentGrade: current.gradeName })
  }

  const rows = await db
    .select({ id: topics.id, name: topics.name })
    .from(topics)
    .where(and(inSchool(account, topics), eq(topics.gradeId, current.gradeId), ne(topics.id, topicId)))
    .orderBy(asc(topics.name))

  return Response.json({ topics: rows })
  })
}

/** Renames a group, moves it to another grade, or both. */
export async function PATCH(request: Request) {
  return withScope(async (account) => {
  const parsed = patchSchema.safeParse(await request.json())
  if (!parsed.success) return Response.json({ error: t('api:invalidRequest') }, { status: 400 })
  const { id, name, gradeName } = parsed.data

  const update: { name?: string; gradeId?: string } = {}
  if (name !== undefined) update.name = name.trim()
  let targetGrade: { subjectId: string; name: string } | null = null
  let existingGradeId: string | null = null

  if (gradeName !== undefined) {
    const [current] = await db
      .select({ subjectId: grades.subjectId })
      .from(topics)
      .innerJoin(grades, eq(grades.id, topics.gradeId))
      .where(and(inSchool(account, topics), eq(topics.id, id)))
      .limit(1)
    if (!current) return topicNotFound()
    targetGrade = { subjectId: current.subjectId, name: gradeName.trim() }
    // Only looked up here: a grade is created after the name check below, so a
    // refused move does not leave an empty new grade behind.
    const [found] = await db
      .select({ id: grades.id })
      .from(grades)
      .where(and(inSchool(account, grades), eq(grades.subjectId, current.subjectId), eq(grades.name, targetGrade.name)))
      .limit(1)
    existingGradeId = found?.id ?? null
  }

  // A grade holds a topic name once. Without this check the move or rename
  // would fail on the unique index and the teacher would see a server error.
  const [self] = await db
    .select({ name: topics.name, gradeId: topics.gradeId })
    .from(topics)
    .where(and(inSchool(account, topics), eq(topics.id, id)))
    .limit(1)
  if (!self) return topicNotFound()
  // A grade that does not exist yet cannot hold a topic of that name.
  const checkedGrade = targetGrade ? existingGradeId : self.gradeId
  const [taken] = checkedGrade
    ? await db
        .select({ id: topics.id })
        .from(topics)
        .where(
          and(
            inSchool(account, topics),
            eq(topics.gradeId, checkedGrade),
            eq(topics.name, update.name ?? self.name),
            ne(topics.id, id),
          ),
        )
        .limit(1)
    : []
  if (taken) return Response.json({ error: t('library:topicsApi.nameTakenInGrade') }, { status: 409 })
  if (targetGrade) update.gradeId = existingGradeId ?? (await ensureGrade(account, targetGrade.subjectId, targetGrade.name))

  await db.update(topics).set(update).where(and(inSchool(account, topics), eq(topics.id, id)))
  return Response.json({ ok: true })
  }, { write: true })
}

/** Moves a material to another group. */
export async function PUT(request: Request) {
  return withScope(async (account) => {
  const parsed = moveSchema.safeParse(await request.json())
  if (!parsed.success) return Response.json({ error: t('api:invalidRequest') }, { status: 400 })
  const { materialId, topicId } = parsed.data

  const [current] = await db
    .select({ topicId: materials.topicId, contentHash: materials.contentHash })
    .from(materials)
    .where(and(inSchool(account, materials), eq(materials.id, materialId)))
    .limit(1)
  if (!current) return Response.json({ error: t('library:topicsApi.materialGone') }, { status: 404 })
  if (!(await schoolTopic(account, topicId))) return topicNotFound()

  // The same content may be in a topic only once — otherwise the move would
  // fail on the unique index and the teacher would see only a server error.
  const [alreadyThere] = await db
    .select({ id: materials.id })
    .from(materials)
    .where(
      and(
        inSchool(account, materials),
        eq(materials.topicId, topicId),
        eq(materials.contentHash, current.contentHash),
        ne(materials.id, materialId),
      ),
    )
    .limit(1)
  if (alreadyThere) {
    return Response.json(
      { error: t('library:topicsApi.sameFileInTarget') },
      { status: 409 },
    )
  }

  // All three writes in one batch: a failure in between would leave the
  // material in the new topic and its questions in the old one, and a retry
  // could no longer tell which questions were meant to follow.
  await db.batch([
    db
    .update(materials)
    .set({ topicId, duplicateOfId: null, duplicateScore: null })
    .where(and(inSchool(account, materials), eq(materials.id, materialId))),

  // Materials that marked the moved one as their original would point outside
  // their topic after the move — generation would skip them forever because of it.
  // So the link is dropped; any new duplicate is detected by the next import.
    db
    .update(materials)
    .set({ duplicateOfId: null, duplicateScore: null })
    .where(and(inSchool(account, materials), eq(materials.duplicateOfId, materialId))),

  // Questions follow their material, in every status including approved:
  // staying in the original topic would mean asking in a test about content
  // that is no longer there. Questions without a material link (missing
  // evidence, or the file name repeated in the topic) stay — moving them
  // blindly would carry other people's work out of the topic.
    db
    .update(questions)
    .set({ topicId })
    .where(
      and(
        inSchool(account, questions),
        eq(questions.materialId, materialId),
        eq(questions.topicId, current.topicId),
      ),
    ),
  ])

  for (const affected of new Set([current.topicId, topicId])) {
    await recomputeTopicContent(account, affected)
  }
  return Response.json({ ok: true })
  }, { write: true })
}

/** Merges a topic into another: moves materials and questions and deletes the original topic. */
export async function POST(request: Request) {
  return withScope(async (account) => {
  const parsed = mergeSchema.safeParse(await request.json())
  if (!parsed.success) return Response.json({ error: t('api:invalidRequest') }, { status: 400 })
  const { sourceId, targetId } = parsed.data
  if (sourceId === targetId) {
    return Response.json({ error: t('library:topicsApi.mergeIntoSelf') }, { status: 400 })
  }
  if (!(await schoolTopic(account, sourceId)) || !(await schoolTopic(account, targetId))) return topicNotFound()

  // A running generation writes into the topic it claimed; merging it away
  // would cut the run off or throw its queued job out without a word.
  const busy = (await isTopicBusy(account, sourceId)) ?? (await isTopicBusy(account, targetId))
  if (busy) return Response.json({ error: topicBusyMessage(busy.who) }, { status: 409 })

  // Content the target topic already has won't fit a second time (the same
  // content may be in a topic only once) — so it's dropped from the removed
  // topic. What pointed at the dropped copy is moved to its twin first:
  // otherwise the foreign key would clear the link, a duplicate would start
  // counting as new material and questions would lose their source.
  const [sourceMaterials, targetMaterials] = await Promise.all(
    [sourceId, targetId].map((topicId) =>
      db
        .select({
          id: materials.id,
          hash: materials.contentHash,
          duplicateOfId: materials.duplicateOfId,
          pathname: materials.originalPathname,
        })
        .from(materials)
        .where(and(inSchool(account, materials), eq(materials.topicId, topicId))),
    ),
  )
  const twins = new Map(targetMaterials!.map((row) => [row.hash, row]))
  const dropped = sourceMaterials!.flatMap((row) => {
    const twin = twins.get(row.hash)
    return twin ? [{ ...row, twin }] : []
  })

  const links = await db
    .select({ outcomeId: topicOutcomes.outcomeId })
    .from(topicOutcomes)
    .where(and(inSchool(account, topicOutcomes), eq(topicOutcomes.topicId, sourceId)))

  // One batch: a failure in between must not leave the topic half merged.
  await db.batch([
    db
      .update(questions)
      .set({ topicId: targetId })
      .where(and(inSchool(account, questions), eq(questions.topicId, sourceId))),
    ...dropped.flatMap(({ id, twin }) => [
      db
        .update(materials)
        .set({ duplicateOfId: twin.duplicateOfId ?? twin.id })
        .where(and(inSchool(account, materials), eq(materials.duplicateOfId, id))),
      db
        .update(questions)
        .set({ materialId: twin.id })
        .where(and(inSchool(account, questions), eq(questions.materialId, id))),
      db.delete(materials).where(and(inSchool(account, materials), eq(materials.id, id))),
    ]),
    db
      .update(materials)
      .set({ topicId: targetId })
      .where(and(inSchool(account, materials), eq(materials.topicId, sourceId))),
    // Worksheets and puzzles made from the topic keep belonging to it.
    db
      .update(tests)
      .set({ topicId: targetId })
      .where(and(inSchool(account, tests), eq(tests.topicId, sourceId))),
    db
      .update(puzzles)
      .set({ topicId: targetId })
      .where(and(inSchool(account, puzzles), eq(puzzles.topicId, sourceId))),
    // The questions now count towards the target topic, so its outcomes do too.
    ...links.map(({ outcomeId }) =>
      db
        .insert(topicOutcomes)
        .values({ id: newId(), schoolId: account.schoolId, topicId: targetId, outcomeId })
        .onConflictDoNothing(),
    ),
    db.delete(topics).where(and(inSchool(account, topics), eq(topics.id, sourceId))),
  ])
  await deleteOriginals(dropped.map((row) => row.pathname))

  await recomputeTopicContent(account, targetId)

  return Response.json({ ok: true })
  }, { write: true })
}

const topicNotFound = () =>
  Response.json(
  { error: t('library:topicsApi.topicGone') },
  { status: 404 },
)

/** Is the topic in my school? A foreign move target looks non-existent. */
async function schoolTopic(scope: Scope, id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: topics.id })
    .from(topics)
    .where(and(inSchool(scope, topics), eq(topics.id, id)))
    .limit(1)
  return Boolean(row)
}

/** Finds a grade with the given name in a subject, or creates it. */
async function ensureGrade(scope: Scope, subjectId: string, name: string): Promise<string> {
  const [existing] = await db
    .select({ id: grades.id })
    .from(grades)
    .where(and(inSchool(scope, grades), eq(grades.subjectId, subjectId), eq(grades.name, name)))
    .limit(1)
  if (existing) return existing.id

  const id = newId()
  await db
    .insert(grades)
    .values({
      id,
      schoolId: scope.schoolId,
      createdBy: scope.userId,
      subjectId,
      name,
      position: gradePosition(name),
    })
    .onConflictDoNothing()
  const [created] = await db
    .select({ id: grades.id })
    .from(grades)
    .where(and(inSchool(scope, grades), eq(grades.subjectId, subjectId), eq(grades.name, name)))
    .limit(1)
  return created?.id ?? id
}

/** Grades sort numerically; "no grade" goes first. */
function gradePosition(name: string): number {
  const match = /^(\d+)/.exec(name)
  return match ? Number(match[1]) : 0
}
