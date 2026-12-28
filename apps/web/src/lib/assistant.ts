import 'server-only'
import { createHash } from 'node:crypto'
import { and, asc, count, desc, eq, inArray, like as matches, notInArray, sql, type SQL } from 'drizzle-orm'
import { interpretTestBrief, writeStudyText, AI_SETTINGS } from '@testmaker/core/ai'
import { composeRandomTest } from '@testmaker/core/compose'
import { contentWords, countSharedWords, topicFromFileName } from '@testmaker/core/extract'
import { formatDate } from '@testmaker/core/dates'
import { formatList, t } from '@testmaker/core/i18n'
import { AI_QUESTION_TYPES, templatesFor, type Question } from '@testmaker/core/schema'
import { db, grades, materials, questions, rateLimits, subjects, testItems, tests, topics } from '@/db'
import { emptyHeader } from '@/components/test-builder/defaults'
import { callRecorder } from './aiUsage'
import { lackingTopics, type AssistantAnswer, type AssistantPlan, type AssistantTopic, type DocumentHint } from './assistantPlan'
import { recomputeTopicContent } from './duplicates'
import { claimTopic, generateForTopic, isTopicBusy, releaseTopic, topicBusyMessage } from './generation'
import { newId } from './ids'
import { ensureTopicIn, loadLibraryTree } from './library'
import { MIN_GENERATE_CHARS } from './materials'
import { questionText, toQuestion } from './questions'
import { takeFromSharedLimit } from './sharedRateLimit'
import { loadTemplates } from './templates'
import { buildQuestionSnapshots, testIdFromKey } from './tests'
import { inSchool, type Scope } from './user'

/**
 * The assistant on the overview page: another way to start a test, not
 * another way to make one. The model reads the request, the questions come
 * from the bank and from the ordinary generation, and the result is an
 * ordinary test opened in the ordinary editor.
 */

const S = AI_SETTINGS.assistant

/** Marks a material written by AI (`materials.relative_path`); no uploaded file has such a path. */
const AI_TEXT_PATH = 'ai-vyklad:'

const joinLabel = (parts: string[]) => parts.filter(Boolean).join(' · ')

/** Reads the teacher's request and finds what it means in the school's library. */
export async function readRequest(
  scope: Scope,
  brief: string,
  options: {
    signal?: AbortSignal
    /** The earlier test picked by the teacher herself. */
    likeTestId?: string
    /** Attached documents; only their names and beginnings, to find their place in the library. */
    documents?: DocumentHint[]
  } = {},
): Promise<AssistantAnswer> {
  const documents = options.documents ?? []
  const [tree, ownTests] = await Promise.all([loadLibraryTree(scope), loadOwnTests(scope, options.likeTestId)])
  if (options.likeTestId && ownTests.length === 0) return { status: 'noSuchTest' }
  const gradeOptions = tree.flatMap((subject) =>
    subject.grades.map((grade) => ({ id: grade.id, label: joinLabel([subject.name, grade.name]) })),
  )
  const listed = tree.flatMap((subject) =>
    subject.grades.flatMap((grade) =>
      grade.topics.map((topic) => ({ id: topic.id, gradeId: grade.id, name: topic.name, label: joinLabel([subject.name, grade.name, topic.name]) })),
    ),
  )
  // A big library does not fit whole: topics sharing words with the request go first.
  const wanted = contentWords([brief, ...documents.map(({ name, start }) => `${name} ${start}`)].join(' '))
  const offered =
    listed.length <= S.maxListedTopics
      ? listed
      : listed
          .map((topic) => ({ topic, score: countSharedWords(wanted, contentWords(topic.label)) }))
          .sort((a, b) => b.score - a.score)
          .slice(0, S.maxListedTopics)
          .map(({ topic }) => topic)

  const read = await interpretTestBrief(
    { brief, topics: offered.map((topic) => topic.label), grades: gradeOptions.map((grade) => grade.label), tests: ownTests.map(testLabel), documents },
    { signal: options.signal, onCall: callRecorder(scope, 'asistent') },
  )
  // The teacher's own pick holds whatever the model made of the sentence.
  const like = options.likeTestId ? [0] : (read?.tests ?? null)
  if (like?.length === 0) return { status: 'noSuchTest' }
  if (like && like.length > 1) {
    return { status: 'whichTest', tests: like.map((index) => ({ id: ownTests[index]!.id, label: testLabel(ownTests[index]!) })) }
  }
  const likeTestId = like ? ownTests[like[0]!]!.id : null
  const model = likeTestId ? await describeTest(scope, likeTestId) : null
  if (!read && !model) return { status: 'unclear' }

  // What the request does not say comes from the earlier test, then from the defaults.
  const types = read?.types.length ? read.types : (model?.types ?? [])
  const sameTopics = !read || (read.topics.length === 0 && !read.topicName)
  const found = await loadTopics(
    scope,
    sameTopics ? (model?.topicIds ?? []) : read.topics.map((index) => offered[index]!.id),
    types,
    likeTestId,
  )
  if (sameTopics && found.length === 0 && documents.length === 0) return { status: 'unclear' }
  const home = documents.length > 0 && read?.topics.length ? offered[read.topics[0]!]! : null
  const choose = documents.length === 0 && !sameTopics && !read.useAllTopics && found.length > 1
  return {
    status: 'ok',
    settings: {
      count: read?.count ?? model?.count ?? S.defaultCount,
      difficulty: read?.difficulty ?? model?.difficulty ?? 'mix',
      types,
      focus: read?.focus ?? '',
      variants: read?.variants ?? model?.variants ?? 1,
      likeTestId,
    },
    likeTest: like ? ownTests[like[0]!]!.title : null,
    topics: found,
    choose,
    newTopic:
      read?.topicName && (choose || found.length === 0)
        ? { name: read.topicName, gradeId: read.grade === null ? null : gradeOptions[read.grade]!.id }
        : null,
    grades: gradeOptions,
    place:
      documents.length === 0
        ? null
        : home
          ? { gradeId: home.gradeId, name: home.name }
          : {
              gradeId: typeof read?.grade === 'number' ? gradeOptions[read.grade]!.id : null,
              name: read?.topicName || topicFromFileName(documents[0]!.name).slice(0, S.topicNameMax),
            },
  }
}

interface OwnTest {
  id: string
  title: string
  createdAt: string
  questionCount: number
}

const testLabel = (test: OwnTest) =>
  joinLabel([test.title, t('tests:home.questionCount', { count: test.questionCount }), formatDate(test.createdAt)])

/** Only the caller's own tests — not the ones colleagues share, and not a whole school for an administrator. */
const ownTest = (scope: Scope) => and(inSchool(scope, tests), eq(tests.ownerId, scope.userId), eq(tests.kind, 'pisemka'))

async function loadOwnTests(scope: Scope, only?: string): Promise<OwnTest[]> {
  return db
    .select({ id: tests.id, title: tests.title, createdAt: tests.createdAt, questionCount: count(testItems.id) })
    .from(tests)
    .innerJoin(testItems, and(eq(testItems.testId, tests.id), eq(testItems.kind, 'question')))
    .where(and(ownTest(scope), only ? eq(tests.id, only) : undefined))
    .groupBy(tests.id)
    .orderBy(desc(tests.createdAt))
    .limit(S.maxListedTests)
}

/** What a new test can take over from an earlier one. */
async function describeTest(scope: Scope, testId: string) {
  const rows = await db
    .select({
      variants: tests.variants,
      snapshot: testItems.questionSnapshot,
      topicId: questions.topicId,
      type: questions.type,
      difficulty: questions.difficulty,
    })
    .from(tests)
    .innerJoin(testItems, and(eq(testItems.testId, tests.id), eq(testItems.kind, 'question')))
    .leftJoin(questions, eq(questions.id, testItems.questionId))
    .where(and(ownTest(scope), eq(tests.id, testId)))
    .orderBy(asc(testItems.position))
  const levels = new Set(rows.flatMap((row) => row.difficulty ?? []))
  const [level] = levels
  return {
    count: Math.min(Math.max(rows.length, 1), S.maxCount),
    variants: rows[0]?.variants === 2 ? (2 as const) : (1 as const),
    difficulty: levels.size === 1 ? (level as 1 | 2 | 3) : ('mix' as const),
    // Types the model does not write (a picture to label) cannot be asked for.
    types: AI_QUESTION_TYPES.filter((type) => rows.some((row) => row.type === type)),
    topicIds: [...new Set(rows.flatMap((row) => row.topicId ?? []))].slice(0, S.maxTopics),
  }
}

/** The school's topics among `ids`, in that order, with what a test could be made from. */
async function loadTopics(scope: Scope, ids: string[], types: string[], likeTestId?: string | null): Promise<AssistantTopic[]> {
  if (ids.length === 0) return []
  const fresh = await notUsedIn(scope, likeTestId)
  const [rows, bank] = await Promise.all([
    db
      .select({
        id: topics.id,
        topic: topics.name,
        grade: grades.name,
        subject: subjects.name,
        usable: topics.usableCharCount,
      })
      .from(topics)
      .innerJoin(grades, eq(grades.id, topics.gradeId))
      .innerJoin(subjects, eq(subjects.id, grades.subjectId))
      .where(and(inSchool(scope, topics), inArray(topics.id, ids))),
    db
      .select({ topicId: questions.topicId, type: questions.type })
      .from(questions)
      .where(and(inSchool(scope, questions), inArray(questions.topicId, ids), eq(questions.status, 'approved'), fresh)),
  ])
  return ids.flatMap((id) => {
    const row = rows.find((candidate) => candidate.id === id)
    if (!row) return []
    const available = bank.filter((q) => q.topicId === id && (types.length === 0 || types.includes(q.type))).length
    return [
      {
        id,
        label: joinLabel([row.subject, row.grade, row.topic]),
        available,
        hasText: row.usable >= MIN_GENERATE_CHARS,
      },
    ]
  })
}

/** Why the test could not be made — each with a message for the teacher. */
export class AssistantError extends Error {}

export type AssistantProgress = (event: { type: 'text' } | { type: 'questions'; done: number; total: number }) => void

export interface AssistantResult {
  testId: string
  count: number
  requested: number
  /** Questions newly written for this test. */
  written: number
}

/**
 * Makes the test from a plan. Questions already in the bank come first, only
 * the missing ones are generated. The test is written at the very end in one
 * batch: when anything fails before, there is no test at all — questions
 * finished by then stay in the bank, as after any interrupted generation.
 */
export async function createTestFromPlan(
  scope: Scope,
  plan: AssistantPlan,
  options: { signal?: AbortSignal; onProgress?: AssistantProgress } = {},
): Promise<AssistantResult> {
  const testId = testIdFromKey(scope, plan.createKey)
  const existing = await finished(scope, testId, plan.settings.count)
  if (existing) return existing

  // One run per key: a request sent twice must not write the text or questions twice.
  const lock = `asistent:${testId}`
  if (!(await takeFromSharedLimit(lock, { limit: 1, windowMs: 5 * 60_000 })).allowed) {
    throw new AssistantError(t('tests:assistant.errors.running'))
  }
  try {
    return (await finished(scope, testId, plan.settings.count)) ?? (await makeTest(scope, testId, plan, options))
  } finally {
    await db.delete(rateLimits).where(eq(rateLimits.key, lock))
  }
}

async function finished(scope: Scope, testId: string, requested: number): Promise<AssistantResult | null> {
  const rows = await db
    .select({ id: tests.id })
    .from(tests)
    .innerJoin(testItems, eq(testItems.testId, tests.id))
    .where(and(inSchool(scope, tests), eq(tests.id, testId)))
  return rows.length > 0 ? { testId, count: rows.length, requested, written: 0 } : null
}

async function makeTest(
  scope: Scope,
  testId: string,
  plan: AssistantPlan,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: AssistantProgress },
): Promise<AssistantResult> {
  const { count, difficulty, focus, variants } = plan.settings
  const types = plan.settings.types.length > 0 ? plan.settings.types : [...AI_QUESTION_TYPES]

  // Taken from the earlier test here on the server; the plan carries only its id.
  const [like] = plan.settings.likeTestId
    ? await db
        .select()
        .from(tests)
        .where(and(ownTest(scope), eq(tests.id, plan.settings.likeTestId)))
        .limit(1)
    : []
  if (plan.settings.likeTestId && !like) throw new AssistantError(t('tests:assistant.noSuchTest'))
  const templates = templatesFor(await loadTemplates(scope), 'pisemka')
  const template = templates.find((candidate) => candidate.id === like?.templateId) ?? templates[0]
  if (!template) throw new AssistantError(t('tests:api.schoolHasNoTemplate'))

  let topicIds = plan.topicIds
  if (plan.newTopic) {
    onProgress?.({ type: 'text' })
    topicIds = [await addTopicWithText(scope, plan.newTopic, focus, signal)]
  }
  let used = await loadTopics(scope, topicIds, plan.settings.types, like?.id)
  if (used.length === 0 || used.length !== topicIds.length) throw new AssistantError(t('library:topicsApi.topicGone'))
  if (plan.writeText && !plan.newTopic) {
    for (const topic of lackingTopics(used, count)) {
      onProgress?.({ type: 'text' })
      await addText(scope, topic.id, focus, signal)
    }
    used = await loadTopics(scope, topicIds, plan.settings.types, like?.id)
  }

  // Attached documents: nothing but them, neither other materials nor questions of the topic.
  const only = plan.materialIds.length > 0 ? new Set(plan.materialIds) : null
  if (only) await checkDocuments(scope, topicIds[0]!, plan.materialIds)
  const fromDocuments = (question: Question) => !only || (question.materialId !== null && only.has(question.materialId))

  // From the bank: the wanted difficulty and, with a focus, only questions about it.
  const focusWords = contentWords(focus)
  const bank = (await loadBank(scope, topicIds, like?.id)).filter(fromDocuments)
  const compose = (from: Question[], limit: number, level: typeof difficulty) =>
    composeRandomTest(from, {
      limit: { kind: 'count', count: limit },
      types: plan.settings.types,
      difficulty: level,
      onlyApproved: true,
      seed: testId,
    }).questions
  const aboutFocus = (question: Question) =>
    focusWords.length === 0 || countSharedWords(focusWords, contentWords(questionText(question))) > 0
  const picked = compose(bank.filter(aboutFocus), count, difficulty)
  onProgress?.({ type: 'questions', done: picked.length, total: count })

  // The rest is generated, shared so that the topics end up even.
  const share = new Map(topicIds.map((id) => [id, picked.filter((question) => question.topicId === id).length]))
  const toWrite = new Map<string, number>()
  const writable = used.filter((topic) => topic.hasText || only).map((topic) => topic.id)
  for (let missing = count - picked.length; missing > 0 && writable.length > 0; missing -= 1) {
    const next = writable.reduce((least, id) => (share.get(id)! < share.get(least)! ? id : least))
    share.set(next, share.get(next)! + 1)
    toWrite.set(next, (toWrite.get(next) ?? 0) + 1)
  }
  let written = 0
  // The model may return more than asked; the extra must not crowd out the next topic.
  const spare: Question[] = []
  for (const [topicId, wanted] of toWrite) {
    const jobId = await claimTopic(scope, topicId)
    if (!jobId) {
      const busy = await isTopicBusy(scope, topicId)
      throw new AssistantError(busy ? topicBusyMessage(busy.who) : t('generation:generateApi.alreadyRunning'))
    }
    let open = wanted
    try {
      const outcome = await generateForTopic(
        scope,
        topicId,
        { count: wanted, types, difficulty, mode: 'add' },
        {
          signal,
          emphasis: focus,
          materialIds: only ? plan.materialIds : undefined,
          onSaved: ({ questions: saved }) => {
            // Without a quote there is nothing to show that the document really says it.
            const fresh = only ? saved.filter((question) => question.evidence?.quote && fromDocuments(question)) : saved
            const taken = fresh.slice(0, open)
            open -= taken.length
            picked.push(...taken)
            spare.push(...fresh.slice(taken.length))
            written += taken.length
            onProgress?.({ type: 'questions', done: picked.length, total: count })
          },
        },
      )
      await releaseTopic(jobId, { created: outcome.created })
    } catch (error) {
      await releaseTopic(jobId, { error: t('tests:assistant.errors.generationStopped') })
      throw error
    }
  }

  // Generation may come back with fewer; then anything else from the topics helps.
  const extra = spare.slice(0, count - picked.length)
  picked.push(...extra)
  written += extra.length
  if (picked.length < count) {
    const ids = new Set(picked.map((question) => question.id))
    picked.push(...compose(bank.filter((question) => !ids.has(question.id)), count - picked.length, 'mix'))
  }
  if (picked.length === 0) throw new AssistantError(t('tests:assistant.errors.nothing'))
  signal?.throwIfAborted()

  await saveTest(scope, testId, { topicIds, templateId: template.id, variants, picked, like })
  return { testId, count: picked.length, requested: count, written }
}

/** The documents must be the school's, in that topic, and hold enough text to ask about. */
async function checkDocuments(scope: Scope, topicId: string, ids: string[]): Promise<void> {
  const rows = await db
    .select({ charCount: materials.charCount, needsOcr: materials.needsOcr })
    .from(materials)
    .where(and(inSchool(scope, materials), eq(materials.topicId, topicId), inArray(materials.id, ids)))
  if (rows.length !== new Set(ids).size) throw new AssistantError(t('tests:assistant.document.gone'))
  const readable = rows.reduce((sum, row) => sum + (row.needsOcr ? 0 : row.charCount), 0)
  if (readable < MIN_GENERATE_CHARS) throw new AssistantError(t('tests:assistant.document.tooLittle'))
}

/**
 * Leaves out the questions of the test the new one is like, with their easier
 * and harder versions: a similar test must not repeat what pupils have seen.
 */
async function notUsedIn(scope: Scope, likeTestId?: string | null): Promise<SQL | undefined> {
  if (!likeTestId) return undefined
  const root = sql<string>`coalesce(${questions.variantOf}, ${questions.id})`
  const used = await db
    .select({ root })
    .from(testItems)
    .innerJoin(questions, eq(questions.id, testItems.questionId))
    .where(and(inSchool(scope, testItems), eq(testItems.testId, likeTestId)))
  return used.length > 0 ? notInArray(root, used.map((row) => row.root)) : undefined
}

/** Usable questions of the topics, without those of the test the new one is like. */
async function loadBank(scope: Scope, topicIds: string[], likeTestId?: string): Promise<Question[]> {
  const rows = await db
    .select()
    .from(questions)
    .where(and(inSchool(scope, questions), inArray(questions.topicId, topicIds), eq(questions.status, 'approved'), await notUsedIn(scope, likeTestId)))
  return rows.map(toQuestion)
}

/** Which of the questions stand on a text AI wrote; in a test they carry the "ověř" flag. */
export async function onAiText(scope: Scope, ids: string[]): Promise<Set<string>> {
  const rows = await db
    .select({ id: questions.id })
    .from(questions)
    .innerJoin(materials, eq(materials.id, questions.materialId))
    .where(and(inSchool(scope, questions), inArray(questions.id, ids), matches(materials.relativePath, `${AI_TEXT_PATH}%`)))
  return new Set(rows.map((row) => row.id))
}

async function saveTest(
  scope: Scope,
  testId: string,
  {
    topicIds,
    templateId,
    variants,
    picked,
    like,
  }: { topicIds: string[]; templateId: string; variants: 1 | 2; picked: Question[]; like?: typeof tests.$inferSelect },
): Promise<void> {
  const ids = picked.map((question) => question.id)
  const [snapshots, toCheck, topicRows] = await Promise.all([
    buildQuestionSnapshots(scope, ids),
    onAiText(scope, ids),
    db
      .select({ id: topics.id, name: topics.name, gradeId: topics.gradeId })
      .from(topics)
      .where(and(inSchool(scope, topics), inArray(topics.id, topicIds))),
  ])
  const ordered = topicIds.flatMap((id) => topicRows.find((row) => row.id === id) ?? [])
  await db.batch([
    db.insert(tests).values({
      id: testId,
      schoolId: scope.schoolId,
      ownerId: scope.userId,
      // Nobody else sees it until the teacher has looked it through and shares it.
      visibility: 'soukrome',
      kind: 'pisemka',
      title: formatList(ordered.map((topic) => topic.name)).slice(0, 200),
      templateId,
      gradeId: ordered[0]?.gradeId ?? null,
      // The class and the date belong to the earlier printing, not to the new test.
      header: like ? { ...like.header, className: '', date: '' } : emptyHeader(),
      ...(like ? { graded: like.graded, variantOptions: like.variantOptions } : {}),
      variants,
    }),
    db.insert(testItems).values(
      ids.map((questionId, position) => ({
        id: newId(),
        schoolId: scope.schoolId,
        testId,
        position,
        kind: 'question' as const,
        questionId,
        questionSnapshot: snapshots.get(questionId) ?? null,
        needsCheck: toCheck.has(questionId),
      })),
    ),
  ])
}

/** The text comes first: when the model fails, no empty topic is left behind. */
async function addTopicWithText(
  scope: Scope,
  { gradeId, name }: { gradeId: string; name: string },
  focus: string,
  signal?: AbortSignal,
): Promise<string> {
  const [grade] = await db
    .select({ gradeName: grades.name, subjectName: subjects.name })
    .from(grades)
    .innerJoin(subjects, eq(subjects.id, grades.subjectId))
    .where(and(inSchool(scope, grades), eq(grades.id, gradeId)))
    .limit(1)
  if (!grade) throw new AssistantError(t('library:libraryItems.parentGradeMissing'))
  // A second try after a failed generation finds the topic and its text already there.
  const [ready] = await db
    .select({ id: topics.id, usable: topics.usableCharCount })
    .from(topics)
    .where(and(inSchool(scope, topics), eq(topics.gradeId, gradeId), eq(topics.name, name)))
    .limit(1)
  if (ready && ready.usable >= MIN_GENERATE_CHARS) return ready.id
  const text = await writeText(scope, { ...grade, topicName: name, focus }, signal)
  const topicId = await ensureTopicIn(scope, gradeId, name, { group: false })
  await storeText(scope, topicId, text)
  return topicId
}

async function addText(scope: Scope, topicId: string, focus: string, signal?: AbortSignal): Promise<void> {
  const [topic] = await db
    .select({ topicName: topics.name, gradeName: grades.name, subjectName: subjects.name })
    .from(topics)
    .innerJoin(grades, eq(grades.id, topics.gradeId))
    .innerJoin(subjects, eq(subjects.id, grades.subjectId))
    .where(and(inSchool(scope, topics), eq(topics.id, topicId)))
    .limit(1)
  if (!topic) throw new AssistantError(t('library:topicsApi.topicGone'))
  await storeText(scope, topicId, await writeText(scope, { ...topic, focus }, signal))
}

function writeText(
  scope: Scope,
  request: { topicName: string; gradeName: string; subjectName: string; focus: string },
  signal?: AbortSignal,
): Promise<string> {
  return writeStudyText(
    { ...request, gradeName: request.gradeName || null },
    { signal, onCall: callRecorder(scope, 'asistent') },
  )
}

/** Stores the text as an ordinary material: the teacher sees it in the topic, may read it, exclude it or delete it. */
async function storeText(scope: Scope, topicId: string, text: string): Promise<void> {
  const id = newId()
  await db
    .insert(materials)
    .values({
      id,
      schoolId: scope.schoolId,
      createdBy: scope.userId,
      topicId,
      // Unique within the topic: a question finds its material by the file name.
      fileName: t('tests:assistant.textFileName', { id: id.slice(0, 4) }),
      relativePath: `${AI_TEXT_PATH}${id}`,
      mimeType: 'text/plain',
      sizeBytes: Buffer.byteLength(text),
      text,
      charCount: text.length,
      contentHash: createHash('sha256').update(text).digest('hex'),
    })
    .onConflictDoNothing()
  await recomputeTopicContent(scope, topicId)
}
