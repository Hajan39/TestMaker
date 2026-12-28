import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import { pickReplacements } from '@testmaker/core/compose'
import { t } from '@testmaker/core/i18n'
import { serializeQuestionSnapshot, templatesFor, type Question, type ResolvedTestItem } from '@testmaker/core/schema'
import { db, questions, testItems, tests } from '@/db'
import { newId } from './ids'
import { toQuestion } from './questions'
import { loadTemplates } from './templates'
import { copyTest, loadTest, loadTestItems } from './tests'
import { inSchool, type Scope } from './user'

/** `retest` = make-up test, `practice` = worksheet to practise on before (or after) the test. */
export type DerivedKind = 'retest' | 'practice'

export interface DerivedTest {
  id: string
  /** Questions exchanged for different ones. */
  replaced: number
  /** Questions with no other one in their topic: kept in a retest, left out of practice. */
  unmatched: number
}

type QuestionItem = ResolvedTestItem & { question: Question }

const isQuestion = (item: ResolvedTestItem): item is QuestionItem => item.kind === 'question' && Boolean(item.question)

/** Approved questions of the topics the test draws from. */
async function loadPool(scope: Scope, items: QuestionItem[]): Promise<Question[]> {
  const topicIds = [...new Set(items.flatMap((item) => item.question.topicId ?? []))]
  if (topicIds.length === 0) return []
  const rows = await db
    .select()
    .from(questions)
    .where(and(inSchool(scope, questions), inArray(questions.topicId, topicIds), eq(questions.status, 'approved')))
  return rows.map(toQuestion)
}

/**
 * Make-up test: a copy of the test with every question exchanged for a
 * different one from the same topic. Points stay as printed, so the total and
 * the grade boundaries stay too. `null` when the source is not visible.
 */
export async function createRetest(scope: Scope, sourceId: string): Promise<DerivedTest | null> {
  const source = await loadTest(scope, sourceId)
  if (!source) return null
  const all = await loadTestItems(scope, sourceId, { ownerId: source.ownerId })
  const items = all.filter(isQuestion)
  const picks = pickReplacements(
    items.map((item) => item.question),
    await loadPool(scope, items),
    { seed: newId(), renumber: true },
  )
  const replaced = picks.filter(Boolean).length
  // A copy with the very same questions is no make-up test.
  if (replaced === 0) return { id: '', replaced, unmatched: items.length }

  const copy = await copyTest(scope, sourceId, { title: (title) => t('tests:derive.titleRetest', { title }) })
  if (!copy) return null
  // `copyTest` keeps the order of items, so question items pair up by position.
  const copied = copy.items.filter((item) => item.kind === 'question')
  const pickByItem = new Map(items.map((item, index) => [item.id, picks[index] ?? null]))
  const updates = all.filter((item) => item.kind === 'question').flatMap((item, index) => {
    const pick = pickByItem.get(item.id)
    const target = copied[index]
    if (!pick || !target) return []
    return [
      db
        .update(testItems)
        .set({
          questionId: pick.id,
          questionSnapshot: serializeQuestionSnapshot(pick),
          pointsOverride: item.pointsOverride ?? item.question?.points ?? null,
          // The space for the answer was set for the old question.
          linesOverride: pick.type === item.question?.type ? item.linesOverride : null,
        })
        .where(and(inSchool(scope, testItems), eq(testItems.id, target.id))),
    ]
  })
  const [first, ...rest] = updates
  if (first) await db.batch([first, ...rest])
  return { id: copy.id, replaced, unmatched: items.length - replaced }
}

/**
 * Practice worksheet: for each question of the test a different one from the
 * same topic. A question without another one is left out — printing it would
 * give the pupils the real test in advance. `itemIds` narrows it to some
 * questions (those the class got wrong).
 */
export async function createPractice(
  scope: Scope,
  sourceId: string,
  itemIds?: string[],
): Promise<DerivedTest | null> {
  const source = await loadTest(scope, sourceId)
  if (!source) return null
  const all = (await loadTestItems(scope, sourceId, { ownerId: source.ownerId })).filter(isQuestion)
  const wanted = itemIds ? new Set(itemIds) : null
  const items = wanted ? all.filter((item) => wanted.has(item.id)) : all
  const picks = pickReplacements(
    items.map((item) => item.question),
    await loadPool(scope, items),
    { seed: newId(), renumber: true, avoid: all.map((item) => item.question) },
  )
  const chosen = picks.flatMap((pick, index) => (pick ? [{ pick, item: items[index]! }] : []))
  const unmatched = items.length - chosen.length
  if (chosen.length === 0) return { id: '', replaced: 0, unmatched }

  const [template] = templatesFor(await loadTemplates(scope), 'pracovni_list')
  if (!template) throw new Error(t('tests:api.schoolHasNoTemplate'))
  const id = newId()
  const topicIds = [...new Set(chosen.flatMap(({ pick }) => pick.topicId ?? []))]
  const title = t('tests:derive.titlePractice', { title: source.title }).slice(0, 200)
  await db.batch([
    db.insert(tests).values({
      id,
      schoolId: scope.schoolId,
      ownerId: scope.userId,
      visibility: 'skola',
      kind: 'pracovni_list',
      title,
      topicId: topicIds[0] ?? null,
      gradeId: source.gradeId,
      brief: JSON.stringify({ title, topicIds, instructions: '', ownText: '', onlyMaterials: true }),
      graded: false,
      templateId: template.id,
      header: source.header,
    }),
    db.insert(testItems).values(
      chosen.map(({ pick, item }, position) => ({
        id: newId(),
        schoolId: scope.schoolId,
        testId: id,
        position,
        kind: 'question' as const,
        // A worksheet task lives in the worksheet, not in the bank.
        questionSnapshot: serializeQuestionSnapshot(pick),
        wordBankHidden: item.wordBankHidden ?? false,
      })),
    ),
  ])
  return { id, replaced: chosen.length, unmatched }
}
