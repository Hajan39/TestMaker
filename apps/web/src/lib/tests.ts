import 'server-only'
import { createHash } from 'node:crypto'
import { plainMath } from '@testmaker/core/math'
import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm'
import {
  parseItemContent,
  parseVariantOptions,
  parseWorksheetBrief,
  type WorksheetBrief,
  resolveTestItemPuzzle,
  resolveTestItemQuestion,
  serializeQuestionSnapshot,
  serializePuzzleSnapshot,
  templateConfigSchema,
  templatesFor,
  type RenderableTest,
  type ResolvedTestItem,
  type Template,
  type Test,
  type TestKind,
} from '@testmaker/core/schema'
import {
  db,
  assets,
  grades,
  puzzles,
  questions,
  subjects,
  templates,
  testItems,
  tests,
  topics,
  type TestItemRow,
} from '@/db'
import {
  combineTopicMaterials,
  generateWorksheet,
  regenerateWorksheetItem,
  type WorksheetItemDraft,
  type WorksheetRequest,
  type WorksheetTarget,
} from '@testmaker/core/ai'
import { formatList, t } from '@testmaker/core/i18n'
import { printedItems } from '@testmaker/core/pdf/layout'
import { editableTest, inSchool, visibleTest, ownedBy, type Scope } from './user'
import { loadTopicSource } from './generation'
import { newId } from './ids'
import { callRecorder } from './aiUsage'
import { toQuestion } from './questions'
import { toPuzzle } from './puzzles'
import { loadGradeScale } from './schools'

/**
 * A test is private: its author sees it and, if she shares it (`visibility`),
 * so do colleagues at the school. Someone else's test therefore behaves as
 * missing — `null` instead of a refusal, so the response doesn't reveal it exists.
 */

/**
 * Id of a test created under a key the browser made up: the same key always
 * gives the same id, so a request sent twice lands in one test. Bound to the
 * account, so nobody can aim a key at someone else's test.
 */
export function testIdFromKey(scope: Scope, key: string): string {
  return createHash('sha256').update(`${scope.schoolId}:${scope.userId}:${key}`).digest('base64url').slice(0, 22)
}

export interface TestQuery {
  /** Searches the test title and description. */
  search?: string
  templateId?: string
  /** The grade the test came from — a filter in the test overview. */
  gradeId?: string
  /** Written tests or worksheets; written tests when omitted (Tests overview). */
  kind?: TestKind
}

/**
 * Conditions for the test list. Searching happens in the database, not the
 * browser — the list used to load in full with no limit and last year's test
 * could only be found by eye.
 *
 * Case is ignored because SQLite's `like` is case-insensitive for ASCII; for
 * accented letters it is not ("Řepa" won't find "řepa"). That is enough for
 * test titles the teacher types herself — the question bank has its own
 * `search_text` column with pre-folded text for this.
 *
 * Percent signs and underscores are `like` wildcards, so they are escaped;
 * otherwise "100 %" would match everything.
 */
export function testConditions(scope: Scope, query: TestQuery): SQL[] {
  const visible = visibleTest(scope, tests)
  const conditions: SQL[] = visible ? [visible] : []
  conditions.push(eq(tests.kind, query.kind ?? 'pisemka'))
  const needle = query.search?.trim()
  if (needle) {
    const pattern = `%${needle.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
    const match = or(
      sql`${tests.title} like ${pattern} escape '\\'`,
      sql`coalesce(${tests.description}, '') like ${pattern} escape '\\'`,
    )
    if (match) conditions.push(match)
  }
  if (query.templateId) conditions.push(eq(tests.templateId, query.templateId))
  if (query.gradeId) conditions.push(eq(tests.gradeId, query.gradeId))
  return conditions
}

export interface TestGradeOption {
  id: string
  /** "Subject · grade", the same shape as elsewhere in the app. */
  label: string
}

/**
 * Grade options for the test overview filter: only grades with at least one
 * test visible to the signed-in user. A grade without tests would point the
 * filter at an empty list, so it is left out.
 */
export async function loadTestGradeOptions(scope: Scope, kind: TestKind = 'pisemka'): Promise<TestGradeOption[]> {
  const rows = await db
    .selectDistinct({ id: grades.id, subjectName: subjects.name, gradeName: grades.name })
    .from(tests)
    .innerJoin(grades, eq(grades.id, tests.gradeId))
    .innerJoin(subjects, eq(subjects.id, grades.subjectId))
    .where(and(visibleTest(scope, tests), eq(tests.kind, kind)))
    .orderBy(asc(subjects.position), asc(subjects.name), asc(grades.position), asc(grades.name))
  return rows.map((row) => ({ id: row.id, label: `${row.subjectName} · ${row.gradeName}` }))
}

export async function loadTemplates(scope: Scope): Promise<Template[]> {
  const rows = await db
    .select()
    .from(templates)
    .where(inSchool(scope, templates))
    .orderBy(asc(templates.position), asc(templates.name))
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    config: templateConfigSchema.parse(row.config),
    builtIn: row.builtIn,
  }))
}

export async function loadTest(scope: Scope, testId: string): Promise<Test | null> {
  const [row] = await db
    .select()
    .from(tests)
    .where(and(eq(tests.id, testId), visibleTest(scope, tests)))
    .limit(1)
  if (!row) return null
  return {
    id: row.id,
    ownerId: row.ownerId,
    visibility: row.visibility,
    kind: row.kind,
    topicId: row.topicId,
    brief: row.brief,
    title: row.title,
    description: row.description,
    graded: row.graded,
    templateId: row.templateId,
    gradeId: row.gradeId,
    header: row.header,
    variants: row.variants === 2 ? 2 : 1,
    variantOptions: parseVariantOptions(row.variantOptions),
    showKey: row.showKey,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** One copied test item — everything `createTestVariant` needs to adjust further. */
export interface CopiedTestItem {
  id: string
  kind: TestItemRow['kind']
  questionId: string | null
}

export interface CopyTestResult {
  id: string
  copiedFrom: string
  items: CopiedTestItem[]
}

/**
 * Copy of a finished test.
 *
 * The teacher wants to reuse last year's test, not overwrite it — hence a copy
 * rather than editing the original. **Frozen question snapshots** are copied
 * too: retaking them from the bank would give the copy today's wording instead
 * of what was printed back then, and the same key could no longer be made.
 *
 * A colleague's shared test can be copied too; the copy is then mine and
 * private. Returns `null` when the source test is not visible (foreign or
 * missing) — the caller decides whether that becomes a 404 or is silently
 * passed over.
 *
 * `title` overrides the default copy title (`"<title> (kopie)"`) — a test
 * version needs another one (`"<title> – lehčí"`), which can't be computed
 * before the source is loaded, so it is a function of the title, not a string.
 */
export async function copyTest(
  scope: Scope,
  sourceId: string,
  options: { title?: (sourceTitle: string) => string } = {},
): Promise<CopyTestResult | null> {
  const [source] = await db
    .select()
    .from(tests)
    .where(and(eq(tests.id, sourceId), visibleTest(scope, tests)))
    .limit(1)
  if (!source) return null

  const items = await db
    .select()
    .from(testItems)
    .where(and(inSchool(scope, testItems), eq(testItems.testId, sourceId)))
    .orderBy(asc(testItems.position))

  const id = newId()
  const now = new Date().toISOString()
  const insertTest = db.insert(tests).values({
    id,
    schoolId: scope.schoolId,
    ownerId: scope.userId,
    // A copy (also a test version) is shared with the school like any new test.
    visibility: 'skola',
    // A worksheet copy stays a worksheet with its brief — otherwise it would show among tests.
    kind: source.kind,
    topicId: source.topicId,
    brief: source.brief,
    title: options.title ? options.title(source.title) : t('tests:copyTitle', { title: source.title }),
    description: source.description,
    graded: source.graded,
    templateId: source.templateId,
    // The source's grade was already checked against the school when it was
    // saved; the copy takes it unchanged like the other fields.
    gradeId: source.gradeId,
    header: source.header,
    variants: source.variants,
    // The settings carry over; a shuffled B still differs, since the seed includes the test id.
    variantOptions: source.variantOptions,
    showKey: source.showKey,
    createdAt: now,
    updatedAt: now,
  })

  const newItems = items.map((item) => ({
    id: newId(),
    schoolId: scope.schoolId,
    testId: id,
    position: item.position,
    kind: item.kind,
    questionId: item.questionId,
    text: item.text,
    pointsOverride: item.pointsOverride,
    linesOverride: item.linesOverride,
    wordBankHidden: item.wordBankHidden,
    // The snapshot is taken as is — the copy must look like the original even
    // if the bank question has since changed or disappeared.
    questionSnapshot: item.questionSnapshot,
    puzzleId: item.puzzleId,
    puzzleSnapshot: item.puzzleSnapshot,
    content: item.content,
    needsCheck: item.needsCheck,
  }))
  // One batch: a copy that failed halfway would otherwise stay in the list
  // as an empty test with the original's title.
  if (newItems.length > 0) await db.batch([insertTest, db.insert(testItems).values(newItems)])
  else await insertTest

  return {
    id,
    copiedFrom: sourceId,
    items: newItems.map((item) => ({ id: item.id, kind: item.kind, questionId: item.questionId })),
  }
}

/**
 * Checks `gradeId` against the caller's school — a foreign or missing grade is
 * silently stored as `null`, so the response doesn't reveal that the grade
 * exists (in another school).
 */
export async function resolveGradeId(scope: Scope, gradeId: string | null): Promise<string | null> {
  if (!gradeId) return null
  const [row] = await db
    .select({ id: grades.id })
    .from(grades)
    .where(and(eq(grades.id, gradeId), inSchool(scope, grades)))
    .limit(1)
  return row ? row.id : null
}

/**
 * Worksheet topic checked against the school, with the grade the worksheet
 * takes from it. A foreign or deleted topic returns `null`.
 */
export async function resolveTopic(
  scope: Scope,
  topicId: string | null,
): Promise<{ id: string; gradeId: string } | null> {
  if (!topicId) return null
  const [row] = await db
    .select({ id: topics.id, gradeId: topics.gradeId })
    .from(topics)
    .where(and(eq(topics.id, topicId), inSchool(scope, topics)))
    .limit(1)
  return row ?? null
}

/**
 * Question snapshots for a test being saved. Always made on the server from
 * the current bank — if the browser sent them, test content could be forged.
 */
export async function buildQuestionSnapshots(
  scope: Scope,
  questionIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(questionIds)]
  if (ids.length === 0) return new Map()

  const rows = await db
    .select()
    .from(questions)
    .where(and(inSchool(scope, questions), inArray(questions.id, ids)))
  const snapshots = new Map<string, string>()
  for (const row of rows) {
    try {
      snapshots.set(row.id, serializeQuestionSnapshot(toQuestion(row)))
    } catch {
      // A question failing the schema (typically older data) is just not
      // frozen — saving the test must not be refused for it, and rendering
      // falls back to the live question.
    }
  }
  return snapshots
}

/**
 * Puzzle snapshots for a test being saved — same reason as for questions: what
 * went into a test must not change through later edits in the library.
 */
export async function buildPuzzleSnapshots(
  scope: Scope,
  puzzleIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(puzzleIds)]
  if (ids.length === 0) return new Map()

  // Only an own puzzle can be frozen: without this, guessing a foreign id would
  // be enough to have it in one's own test and PDF.
  const rows = await db
    .select()
    .from(puzzles)
    .where(and(ownedBy(scope, puzzles), inArray(puzzles.id, ids)))
  const snapshots = new Map<string, string>()
  for (const row of rows) {
    try {
      // `serializePuzzleSnapshot` reads the content through the schema, so
      // metadata (id, topic, timestamps) don't get into the snapshot.
      snapshots.set(row.id, serializePuzzleSnapshot(toPuzzle(row)))
    } catch {
      // A puzzle failing the schema is not frozen — saving is not refused for
      // it, and rendering falls back to the live one.
    }
  }
  return snapshots
}

/**
 * Test items with their questions, in order. The question comes from the
 * snapshot taken when the test was saved; the live bank question is used only
 * where the snapshot is missing (older tests) or broken.
 */
export async function loadTestItems(
  scope: Scope,
  testId: string,
  options: { ownerId?: string } = {},
): Promise<ResolvedTestItem[]> {
  // Items are read through the test itself, not just by `testId`: whoever may
  // not see it doesn't get its content either, even with a guessed id.
  const rows = (
    await db
      .select({ item: testItems })
      .from(testItems)
      .innerJoin(tests, eq(tests.id, testItems.testId))
      // The item's own school is checked too: an item must never ride into
      // a print on another school's test.
      .where(and(eq(testItems.testId, testId), inSchool(scope, testItems), visibleTest(scope, tests)))
      .orderBy(asc(testItems.position))
  ).map((row) => row.item)

  // The fallback for a missing snapshot comes from the whole school for
  // questions (the bank is shared), but only from the test owner for puzzles:
  // a shared test would otherwise show a puzzle as its author has since edited it.
  const testOwner = options.ownerId ?? scope.userId

  const questionIds = rows.map((row) => row.questionId).filter((id): id is string => Boolean(id))
  const questionRows =
    questionIds.length > 0
      ? await db
          .select()
          .from(questions)
          .where(and(inSchool(scope, questions), inArray(questions.id, questionIds)))
      : []
  const byId = new Map(questionRows.map((row) => [row.id, toQuestion(row)]))

  const puzzleIds = rows.map((row) => row.puzzleId).filter((id): id is string => Boolean(id))
  const puzzleRows =
    puzzleIds.length > 0
      ? await db
          .select()
          .from(puzzles)
          .where(
            and(
              inSchool(scope, puzzles),
              eq(puzzles.ownerId, testOwner),
              inArray(puzzles.id, puzzleIds),
            ),
          )
      : []
  const puzzleById = new Map(puzzleRows.map((row) => [row.id, toPuzzle(row)]))

  return rows.map((row) => {
    const live = row.questionId ? (byId.get(row.questionId) ?? null) : null
    const livePuzzle = row.puzzleId ? (puzzleById.get(row.puzzleId) ?? null) : null
    return {
      id: row.id,
      testId: row.testId,
      order: row.position,
      kind: row.kind,
      questionId: row.questionId,
      text: row.text,
      pointsOverride: row.pointsOverride,
      linesOverride: row.linesOverride,
      wordBankHidden: row.wordBankHidden,
      questionSnapshot: row.questionSnapshot,
      puzzleId: row.puzzleId,
      puzzleSnapshot: row.puzzleSnapshot,
      content: row.content,
      needsCheck: row.needsCheck,
      // Broken content gives `null` — the item shows as broken, the worksheet lives on.
      ...(row.kind === 'table' ? { table: parseItemContent('table', row.content) } : {}),
      ...(row.kind === 'text' ? { textContent: parseItemContent('text', row.content) } : {}),
      ...resolveTestItemQuestion(row.questionSnapshot, live, row.id),
      ...(row.kind === 'puzzle' ? resolveTestItemPuzzle(row.puzzleSnapshot, livePuzzle) : {}),
    }
  })
}

export interface NumberedQuestion {
  /** Id of the test item, not of the bank question. */
  id: string
  /** Number on paper A, from 1. */
  number: number
  /** Number on paper B, `null` for a test with one variant. */
  numberB: number | null
  prompt: string
}

/** The test's questions with the numbers they have on paper. */
export function numberedQuestions(test: Test, items: ResolvedTestItem[]): NumberedQuestion[] {
  const onPaper = (variant: 'A' | 'B') =>
    printedItems(items, variant, test).filter((item) => item.kind === 'question' && item.question)
  const inB = test.variants === 2 ? new Map(onPaper('B').map((item, index) => [item.id, index + 1])) : null
  return onPaper('A').map((item, index) => ({
    id: item.id,
    number: index + 1,
    numberB: inB?.get(item.id) ?? null,
    prompt: plainMath(item.question!.payload.prompt),
  }))
}

/** Images used in the test as data URLs — react-pdf embeds them directly. */
async function loadAssets(scope: Scope, items: ResolvedTestItem[]): Promise<Record<string, string>> {
  const ids = new Set<string>()
  for (const item of items) {
    for (const block of item.question?.blocks ?? []) {
      if (block.kind === 'image') ids.add(block.assetId)
    }
    if (item.question?.type === 'label_image') ids.add(item.question.payload.assetId)
  }
  if (ids.size === 0) return {}

  const rows = await db
    .select()
    .from(assets)
    .where(and(inSchool(scope, assets), inArray(assets.id, [...ids])))
  return Object.fromEntries(
    rows.map((row) => [row.id, `data:${row.mimeType};base64,${Buffer.from(row.data).toString('base64')}`]),
  )
}

/**
 * Which visible tests already contain the questions — for the "V testu: …"
 * label and the "Jen nepoužité v testu" filter on the topic question card.
 *
 * A colleague's private test must not reveal the question (review point 1 in
 * the plan), so tests are read via `visibleTest`, not mere school membership.
 * A test is listed once per question even if the question appears in it
 * several times (a warm-up, then again in another part).
 */
export async function loadTestUsageForQuestions(
  scope: Scope,
  questionIds: string[],
): Promise<Record<string, { testId: string; title: string }[]>> {
  const ids = [...new Set(questionIds)]
  if (ids.length === 0) return {}

  const rows = await db
    .select({ questionId: testItems.questionId, testId: tests.id, title: tests.title })
    .from(testItems)
    .innerJoin(tests, eq(tests.id, testItems.testId))
    .where(and(inArray(testItems.questionId, ids), visibleTest(scope, tests)))
    .orderBy(desc(tests.updatedAt))

  const usage: Record<string, { testId: string; title: string }[]> = {}
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row.questionId) continue
    const key = `${row.questionId}:${row.testId}`
    if (seen.has(key)) continue
    seen.add(key)
    ;(usage[row.questionId] ??= []).push({ testId: row.testId, title: row.title })
  }
  return usage
}

/** Everything needed to render a test to PDF. */
export async function loadRenderableTest(
  scope: Scope,
  testId: string,
  options: { variant: 'A' | 'B'; withKey: boolean; filled?: boolean },
): Promise<RenderableTest | null> {
  const test = await loadTest(scope, testId)
  if (!test) return null

  const [templateRow] = await db
    .select()
    .from(templates)
    .where(and(inSchool(scope, templates), eq(templates.id, test.templateId)))
    .limit(1)
  if (!templateRow) return null

  const items = await loadTestItems(scope, testId, { ownerId: test.ownerId })

  return {
    test,
    template: {
      id: templateRow.id,
      name: templateRow.name,
      description: templateRow.description,
      config: templateConfigSchema.parse(templateRow.config),
      builtIn: templateRow.builtIn,
    },
    items,
    variant: options.variant,
    withKey: options.withKey,
    filled: options.filled ?? false,
    assets: await loadAssets(scope, items),
    gradeScale: (await loadGradeScale(scope)).scale,
  }
}

/* ------------------------------------------------------- worksheets */

/** What a worksheet is made from: library topics (at least one) or a free-form brief. */
export type WorksheetSource = { topicIds: string[] } | { title: string; gradeId: string | null }

/**
 * Model request built from topics (materials without duplicates and skipped
 * ones, each topic under its heading; subject and grade from the first topic)
 * or from a free-form brief. Any foreign or deleted topic returns `null`;
 * a foreign grade of a free-form brief is silently dropped.
 */
export async function loadWorksheetRequest(
  scope: Scope,
  source: WorksheetSource,
  { instructions, ownText, onlyMaterials }: { instructions: string; ownText: string; onlyMaterials?: boolean },
): Promise<{ request: WorksheetRequest; topicIds: string[]; gradeId: string | null } | null> {
  // Only these fields: a saved brief also carries its old title, which must not win.
  const brief = { instructions, ownText, onlyMaterials }
  if ('topicIds' in source) {
    const loaded = []
    for (const topicId of source.topicIds) {
      const topic = await resolveTopic(scope, topicId)
      const topicSource = topic ? await loadTopicSource(scope, topic.id) : null
      if (!topic || !topicSource) return null
      loaded.push({ topic, source: topicSource })
    }
    const [first] = loaded
    if (!first) return null
    return {
      request: {
        title: formatList(loaded.map((item) => item.source.topicName)),
        subjectName: first.source.subjectName,
        gradeName: first.source.gradeName || null,
        materials: combineTopicMaterials(loaded.map((item) => ({ name: item.source.topicName, text: item.source.text }))),
        ...brief,
      },
      topicIds: loaded.map((item) => item.topic.id),
      gradeId: first.topic.gradeId,
    }
  }

  const gradeId = await resolveGradeId(scope, source.gradeId)
  const [grade] = gradeId
    ? await db
        .select({ gradeName: grades.name, subjectName: subjects.name })
        .from(grades)
        .innerJoin(subjects, eq(subjects.id, grades.subjectId))
        .where(and(eq(grades.id, gradeId), inSchool(scope, grades)))
        .limit(1)
    : []
  return {
    request: {
      title: source.title,
      subjectName: grade?.subjectName ?? null,
      gradeName: grade?.gradeName ?? null,
      materials: '',
      ...brief,
    },
    topicIds: [],
    gradeId,
  }
}

/** A model item as a `test_items` row. */
function worksheetItemRow(item: WorksheetItemDraft) {
  const base = { text: null, content: null, questionSnapshot: null, needsCheck: item.needsCheck }
  switch (item.kind) {
    case 'heading':
    case 'instruction':
      return { ...base, text: item.text }
    case 'text':
      return { ...base, text: item.text, content: item.content }
    case 'table':
      return { ...base, content: item.content }
    case 'question':
      // Word bank is off by default; the teacher turns it on per task.
      return { ...base, questionSnapshot: serializeQuestionSnapshot(item.question), wordBankHidden: true }
  }
}

/**
 * Generates a worksheet and saves it with its items in one write (`db.batch`),
 * so an error never leaves it half-saved. Tasks only go into item snapshots,
 * never into the bank. Returns `null` when the topic is not in the library.
 */
export async function createGeneratedWorksheet(
  scope: Scope,
  input: { source: WorksheetSource; instructions: string; ownText: string; onlyMaterials: boolean },
  options: { signal?: AbortSignal } = {},
): Promise<{ id: string; dropped: number; models: string[] } | null> {
  const loaded = await loadWorksheetRequest(scope, input.source, input)
  if (!loaded) return null
  // A worksheet gets the first worksheet template (a playful one), not a test layout.
  const [template] = templatesFor(await loadTemplates(scope), 'pracovni_list')
  if (!template) throw new Error(t('tests:api.schoolHasNoTemplate'))

  const result = await generateWorksheet(loaded.request, { signal: options.signal, onCall: callRecorder(scope, 'list') })

  const id = newId()
  const brief: WorksheetBrief = {
    title: loaded.request.title,
    ...(loaded.topicIds.length > 0 ? { topicIds: loaded.topicIds } : {}),
    instructions: input.instructions,
    ownText: input.ownText,
    onlyMaterials: input.onlyMaterials,
  }
  await db.batch([
    db.insert(tests).values({
      id,
      schoolId: scope.schoolId,
      ownerId: scope.userId,
      // Shared with the school like a hand-made worksheet; the author can hide it.
      visibility: 'skola',
      kind: 'pracovni_list',
      title: result.title,
      // The first topic keeps overviews and filters working; all of them are in the brief.
      topicId: loaded.topicIds[0] ?? null,
      gradeId: loaded.gradeId,
      brief: JSON.stringify(brief),
      graded: false,
      templateId: template.id,
      header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
    }),
    db.insert(testItems).values(
      result.items.map((item, position) => ({
        id: newId(),
        schoolId: scope.schoolId,
        testId: id,
        position,
        kind: item.kind,
        ...worksheetItemRow(item),
      })),
    ),
  ])
  return { id, dropped: result.dropped, models: result.models }
}

/**
 * A new version of one item of an editable worksheet — from the same brief and
 * topic materials. A foreign worksheet or a written test returns `null`.
 * Nothing is saved: the editor swaps the item and it is saved with the worksheet.
 */
export async function regenerateWorksheetPart(
  scope: Scope,
  testId: string,
  target: WorksheetTarget,
  existing: string[],
  options: { signal?: AbortSignal; onlyMaterials?: boolean } = {},
): Promise<WorksheetItemDraft | null> {
  const [row] = await db
    .select({ title: tests.title, topicId: tests.topicId, gradeId: tests.gradeId, brief: tests.brief })
    .from(tests)
    .where(and(eq(tests.id, testId), editableTest(scope, tests), eq(tests.kind, 'pracovni_list')))
    .limit(1)
  if (!row) return null
  const saved = parseWorksheetBrief(row.brief) ?? { title: '', instructions: '', ownText: '', onlyMaterials: true }
  const brief = { ...saved, onlyMaterials: options.onlyMaterials ?? saved.onlyMaterials }
  const title = brief.title || row.title
  // A deleted topic doesn't take the worksheet along (`topic_id` is cleared) —
  // the remaining topics are used; with none left it is regenerated as a
  // free-form brief from title and grade.
  const savedIds = brief.topicIds ?? (row.topicId ? [row.topicId] : [])
  const topicIds = (await Promise.all(savedIds.map((id) => resolveTopic(scope, id)))).flatMap((topic) =>
    topic ? [topic.id] : [],
  )
  const loaded =
    (topicIds.length > 0 ? await loadWorksheetRequest(scope, { topicIds }, brief) : null) ??
    (await loadWorksheetRequest(scope, { title, gradeId: row.gradeId }, brief))
  return regenerateWorksheetItem(loaded!.request, target, existing, {
    signal: options.signal,
    onCall: callRecorder(scope, 'list'),
  })
}
