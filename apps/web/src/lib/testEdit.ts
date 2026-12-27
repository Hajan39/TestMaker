import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import { AI_SETTINGS, describeAiError, interpretTestEdit, questionSummary } from '@testmaker/core/ai'
import { composeRandomTest } from '@testmaker/core/compose'
import { t } from '@testmaker/core/i18n'
import {
  AI_QUESTION_TYPES,
  questionTypeLabel,
  type AiQuestionType,
  type Question,
} from '@testmaker/core/schema'
import { db, questions, topics } from '@/db'
import { callRecorder } from './aiUsage'
import { AssistantError, onAiText } from './assistant'
import { claimTopic, generateForTopic, isTopicBusy, releaseTopic, reviseQuestion, topicBusyMessage } from './generation'
import { newId } from './ids'
import { MIN_GENERATE_CHARS } from './materials'
import { questionPrompt, toQuestion } from './questions'
import type { TestEditChange, TestEditProposal } from './testEditPlan'
import { inSchool, type Scope } from './user'

/**
 * Proposes changes to a test from the teacher's words. Nothing here touches
 * the test: new questions go to the bank like any generated ones and the
 * proposal goes back to the editor, where the teacher accepts it or not.
 */

/** A new question wanted in the test, in place of the one at `index` or on top. */
interface Demand {
  index: number | null
  topicId: string
  types: AiQuestionType[]
  /** The teacher asked for this type; otherwise it only follows the replaced question. */
  strictType: boolean
  difficulty: 1 | 2 | 3 | 'mix'
}

const isAiType = (type: string): type is AiQuestionType => (AI_QUESTION_TYPES as readonly string[]).includes(type)

function describe(question: Question | null): string {
  if (!question) return t('tests:page.questionMissing')
  let summary: string
  try {
    summary = questionSummary(question)
  } catch {
    summary = questionPrompt(question)
  }
  return `${questionTypeLabel(question.type)} · ${question.difficulty} · ${summary.slice(0, AI_SETTINGS.avoidItemMaxLength)}`
}

export async function proposeTestEdit(
  scope: Scope,
  input: { text: string; questionIds: (string | null)[] },
  options: { signal: AbortSignal; onProgress?: (done: number, total: number) => void },
): Promise<TestEditProposal> {
  const { signal } = options
  const ids = input.questionIds.filter((id): id is string => id !== null)
  const rows = ids.length
    ? await db.select().from(questions).where(and(inSchool(scope, questions), inArray(questions.id, ids)))
    : []
  const byId = new Map(rows.map((row) => [row.id, toQuestion(row)]))
  const current = input.questionIds.map((id) => (id ? (byId.get(id) ?? null) : null))
  const topicIds = [...new Set(current.flatMap((question) => question?.topicId ?? []))]
  if (topicIds.length === 0) throw new AssistantError(t('tests:aiEdit.noQuestions'))

  const plan = await interpretTestEdit(
    { request: input.text, questions: current.map(describe) },
    { signal: AbortSignal.any([signal, AbortSignal.timeout(AI_SETTINGS.assistant.interpretDeadlineMs)]), onCall: callRecorder(scope, 'asistent') },
  )
  if (!plan) throw new AssistantError(t('tests:aiEdit.unclear'))

  const gradeName = plan.grade === null ? undefined : t('tests:aiEdit.gradeName', { grade: plan.grade })
  const made = new Map<number, Question>()
  const added: Question[] = []
  const total = plan.replace.length + plan.add.reduce((sum, item) => sum + item.count, 0)
  let reason: string | null = null
  let failure: unknown = null
  const report = () => options.onProgress?.(made.size + added.length, total)
  if (total > 0) report()

  // Without materials the model has nothing to write from.
  const withText = new Set(
    (
      await db
        .select({ id: topics.id, usable: topics.usableCharCount })
        .from(topics)
        .where(and(inSchool(scope, topics), inArray(topics.id, topicIds)))
    ).flatMap((topic) => (topic.usable >= MIN_GENERATE_CHARS ? topic.id : [])),
  )

  // The same knowledge in another way: one question at a time, each from its own passage.
  const demands: Demand[] = []
  for (const { index, keepFact, type, difficulty } of plan.replace) {
    const original = current[index]
    const wantedType = type ?? (original && isAiType(original.type) ? original.type : null)
    if (!keepFact || !original?.topicId || !wantedType) {
      demands.push({
        index,
        topicId: original?.topicId ?? topicIds[0]!,
        types: wantedType ? [wantedType] : [...AI_QUESTION_TYPES],
        strictType: type !== null,
        difficulty: difficulty ?? original?.difficulty ?? 'mix',
      })
      continue
    }
    if (failure || signal.aborted) continue
    if (!withText.has(original.topicId)) {
      reason = t('tests:aiEdit.noText')
      continue
    }
    try {
      const revised = await reviseQuestion(
        scope,
        original.id,
        { type: wantedType, difficulty: difficulty ?? original.difficulty, instruction: plan.instruction, gradeName },
        { signal },
      )
      if (revised) made.set(index, revised)
      report()
    } catch (error) {
      failure = error
    }
  }

  // Other questions: new ones are shared evenly among the topics of the test.
  let turn = 0
  for (const { count, type, difficulty } of plan.add) {
    for (let i = 0; i < count; i += 1) {
      demands.push({
        index: null,
        topicId: topicIds[turn++ % topicIds.length]!,
        types: type ? [type] : [...AI_QUESTION_TYPES],
        strictType: type !== null,
        difficulty: difficulty ?? 'mix',
      })
    }
  }
  const settle = (demand: Demand, question: Question) => {
    if (demand.index === null) added.push(question)
    else made.set(demand.index, question)
  }

  let open = demands
  // Ready questions of the topics do when the teacher named no wish about their content.
  if (!plan.instruction && !gradeName && open.length > 0) {
    const root = (question: Question) => question.variantOf ?? question.id
    const taken = new Set(current.flatMap((question) => (question ? [root(question)] : [])))
    const bank = (
      await db
        .select()
        .from(questions)
        .where(and(inSchool(scope, questions), inArray(questions.topicId, topicIds), eq(questions.status, 'approved')))
    ).map(toQuestion)
    const seed = newId()
    open = open.filter((demand) => {
      const [found] = composeRandomTest(
        bank.filter((question) => question.topicId === demand.topicId && !taken.has(root(question))),
        { limit: { kind: 'count', count: 1 }, types: demand.types, difficulty: demand.difficulty, onlyApproved: true, seed },
      ).questions
      // The composer eases its demands when the bank is thin; a proposal must keep them.
      if (!found || !demand.types.includes(found.type as AiQuestionType)) return true
      if (demand.difficulty !== 'mix' && found.difficulty !== demand.difficulty) return true
      taken.add(root(found))
      settle(demand, found)
      return false
    })
    report()
  }

  const groups = Map.groupBy(open, (demand) => `${demand.topicId}|${demand.difficulty}|${demand.types.length > 1}`)
  for (const group of groups.values()) {
    if (failure || signal.aborted) break
    const { topicId, difficulty } = group[0]!
    if (!withText.has(topicId)) {
      reason = t('tests:aiEdit.noText')
      continue
    }
    const waiting = [...group]
    try {
      const jobId = await claimTopic(scope, topicId)
      if (!jobId) {
        const busy = await isTopicBusy(scope, topicId)
        throw new AssistantError(busy ? topicBusyMessage(busy.who) : t('generation:generateApi.alreadyRunning'))
      }
      try {
        const outcome = await generateForTopic(
          scope,
          topicId,
          { count: group.length, types: group.flatMap((demand) => (demand.types.length > 1 ? [] : demand.types)).concat(group[0]!.types.length > 1 ? group[0]!.types : []), difficulty, mode: 'add' },
          {
            signal,
            emphasis: plan.instruction,
            gradeName,
            onSaved: ({ questions: fresh }) => {
              for (const question of fresh) {
                const exact = waiting.findIndex((demand) => demand.types.includes(question.type as AiQuestionType))
                const at = exact !== -1 ? exact : waiting.findIndex((demand) => !demand.strictType)
                if (at !== -1) settle(waiting.splice(at, 1)[0]!, question)
              }
              report()
            },
          },
        )
        await releaseTopic(jobId, { created: outcome.created })
      } catch (error) {
        await releaseTopic(jobId, { error: t('tests:assistant.errors.generationStopped') })
        throw error
      }
    } catch (error) {
      failure = error
    }
  }

  const changes = plan.remove.length + made.size + added.length
  if (changes === 0) {
    // Out of time or limits with nothing to show: the caller explains why.
    signal.throwIfAborted()
    if (failure) throw failure
    throw new AssistantError(reason ?? t('tests:aiEdit.nothing'))
  }
  if (failure) reason = failure instanceof AssistantError ? failure.message : describeAiError(failure).message
  const toCheck = await onAiText(scope, [...made.values(), ...added].map((question) => question.id))
  const inOrder: TestEditChange[] = [
    ...plan.remove.map((index) => ({ kind: 'remove' as const, index })),
    ...[...made].map(([index, question]) => ({ kind: 'replace' as const, index, question, needsCheck: toCheck.has(question.id) })),
  ].sort((a, b) => a.index - b.index)
  return {
    changes: [...inOrder, ...added.map((question) => ({ kind: 'add' as const, question, needsCheck: toCheck.has(question.id) }))],
    skipped: total - made.size - added.length,
    reason,
  }
}
