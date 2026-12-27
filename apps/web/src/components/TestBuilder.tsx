'use client'

import { useMemo, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { parseVariantOptions, parseWorksheetBrief, type Question, type QuestionContent, type ResolvedTestItem, type Template, type Test } from '@testmaker/core/schema'
import type { WorksheetItemDraft, WorksheetTarget } from '@testmaker/core/ai'
import { buildVariant } from '@testmaker/core/pdf/layout'
import {
  Button,
  Input,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
  useMatchesMedia,
} from '@testmaker/ui'
import { newId } from '@/lib/ids'
import type { Role } from '@/lib/role'
import type { TestEditChange } from '@/lib/testEditPlan'
import type { PickerTopic } from '@/lib/questionPicker'
import { errorMessage, jsonBody, requestJson } from '@/lib/requestJson'
import { t } from '@testmaker/core/i18n'
import { LeaveGuard } from '@/components/LeaveGuard'
import { PrintMenu } from '@/components/PrintMenu'
import { QuestionEditor } from '@/components/QuestionEditor'
import { testPath } from '@/app/tests/paths'
import { emptyTable } from '@/components/test-builder/WorksheetItems'
import { AiEditDialog } from '@/components/test-builder/AiEditDialog'
import { TestVariantMenu } from '@/components/TestVariantMenu'
import { BankPanel } from '@/components/test-builder/BankPanel'
import { resolveDraft, TestPage } from '@/components/test-builder/TestPage'
import { VariantOptionsFields } from '@/components/test-builder/VariantOptionsFields'
import { RandomDialog, type InsertMode } from '@/components/test-builder/RandomDialog'
import { TestSettings } from '@/components/test-builder/TestSettings'
import {
  nextDraftKey,
  type BankFilters,
  type DraftItem,
  type TestSettingsValue,
  type WorksheetAddKind,
} from '@/components/test-builder/types'
import { defaultTemplateId, emptyHeader } from '@/components/test-builder/defaults'
import { KindMark } from '@/components/KindMark'

/** Default text of a newly inserted structural item. */
function structuralText(kind: 'heading' | 'instruction' | 'page_break'): string | null {
  if (kind === 'heading') return t('tests:builder.newSection')
  if (kind === 'instruction') return t('tests:page.instructionField')
  return null
}

/**
 * The test builder. It holds the state; both columns — the question bank on
 * the left and the test page on the right — are controlled components.
 *
 * The page is both preview and workspace: there used to be a rough preview
 * next to a separate outline, so the teacher built in one column and guessed
 * the result from the other.
 */
export function TestBuilder({
  topics,
  templates,
  test,
  items,
  gradeId,
  gradeLabel,
  backTopic,
  role,
  ai,
  dropped = 0,
  mine = true,
  share,
  pdfProtection = false,
  accessHistory = pdfProtection,
}: {
  topics: PickerTopic[]
  templates: Template[]
  test: Test | null
  items: ResolvedTestItem[]
  /** The test's grade (`gradeId` from `loadTest`) — pre-filters the bank. */
  gradeId?: string | null
  /** Grade label for the header, e.g. "Přírodopis · 6. ročník". */
  gradeLabel?: string | null
  /** The topic the test came from (`?tema=`) — only when it belongs to the school. */
  backTopic?: { id: string; name: string } | null
  /** Role of the signed-in user — the preview role must not see test versions at all. */
  role?: Role
  /**
   * Is generation configured (`aiStatus()` from the page)? Without a model no
   * test version can be made — the menu says so instead of buttons that would
   * only fail.
   */
  ai: { configured: boolean; problems: string[] }
  /** How many items the model skipped when generating the worksheet (`?vynechano=`). */
  dropped?: number
  /**
   * Does the test belong to the signed-in user? The server won't let anyone
   * overwrite a colleague's shared test, so it is only read and printed, and a
   * copy is offered for edits — unless it is shared for editing (`skola_uprava`).
   */
  mine?: boolean
  /** Print link settings from the server (`shareSecret()`, `isMailConfigured()`); offered only to the author. */
  share?: { available: boolean; mail: boolean }
  /** The school protects test PDFs — the download menu says so. */
  pdfProtection?: boolean
  /** Offer the access history in the download menu (papers printed earlier still record). */
  accessHistory?: boolean
}) {
  const router = useRouter()
  // A colleague's test shared for editing (`skola_uprava`) is edited like one's
  // own; only its visibility and the print link stay with the author.
  const colleagueEdit = !mine && test?.visibility === 'skola_uprava'
  const readOnly = !mine && !colleagueEdit
  const narrow = useMatchesMedia('(max-width: 1023.98px)')
  // A worksheet is always created from the "Nový pracovní list" form, so it
  // arrives in the editor already saved and its kind comes from the test.
  const worksheet = test?.kind === 'pracovni_list'
  // Results are per class and only make sense for a saved written test.
  const showResults = Boolean(test) && !worksheet
  const kind = test?.kind ?? 'pisemka'
  const [settings, setSettings] = useState<TestSettingsValue>(() => ({
    title: test?.title ?? '',
    description: test?.description ?? '',
    graded: test?.graded ?? true,
    templateId: test?.templateId ?? defaultTemplateId(templates, kind),
    header: test?.header ?? emptyHeader(),
    variants: test?.variants ?? 1,
    variantOptions: parseVariantOptions(test?.variantOptions),
    // The key is no longer set on the test but chosen at print time ("Zadání
    // pro žáky" / "Vyplněná pro mě"). The DB column stays; nothing changes it.
    showKey: test?.showKey ?? true,
    // A test is shared with the school by default — colleagues can read, print
    // and copy it; only the author edits. She can hide it in the settings.
    visibility: test?.visibility ?? 'skola',
    // A worksheet keeps to its materials unless the teacher allowed more.
    onlyMaterials: parseWorksheetBrief(test?.brief)?.onlyMaterials ?? true,
  }))
  const [draft, setDraft] = useState<DraftItem[]>(() =>
    items.map((item) => ({
      key: nextDraftKey(),
      id: item.id,
      kind: item.kind,
      questionId: item.questionId,
      text: item.text,
      pointsOverride: item.pointsOverride,
      linesOverride: item.linesOverride ?? null,
      wordBankHidden: item.wordBankHidden ?? false,
      question: item.question ?? null,
      questionEdited: item.questionEdited,
      questionMissing: item.questionMissing,
      puzzleId: item.puzzleId ?? null,
      puzzle: item.puzzle ?? null,
      table: item.table ?? null,
      textContent: item.textContent ?? null,
      needsCheck: item.needsCheck ?? false,
    })),
  )
  // No status filter here: the server only sends approved questions to the
  // bank, so a draft has no way into a real test.
  //
  // Default grade filter = the test's grade — whoever builds a test for 6. B
  // wants to see 6. B first. Switching to "Všechny ročníky" allows picking from
  // other grades, which is how a cross-topic review test is made. A test
  // without a grade (older or created without a topic) offers everything.
  const [filters, setFilters] = useState<BankFilters>({
    search: '',
    subject: '',
    // Pre-filtering to the test's grade only makes sense if the bank has
    // anything from that grade — otherwise the Select would show an empty label
    // over an empty bank and the teacher would not know the filter is to blame.
    grade: gradeId && topics.some((topic) => topic.gradeId === gradeId) ? gradeId : '',
    type: '',
  })
  // Only the title error — it belongs to the field; other action errors go to toasts.
  const [error, setError] = useState<string | null>(null)
  const [savedId, setSavedId] = useState<string | null>(test?.id ?? null)
  // A missing title used to be reported at the bar while the field was hidden
  // in the settings panel. Now the field is in the header and gets focus on error.
  const titleRef = useRef<HTMLInputElement>(null)
  const [titleInvalid, setTitleInvalid] = useState(false)

  /**
   * How many times each question is in the outline. The same question may
   * appear more than once (a warm-up, then again in another part), so it is
   * counted, not just flagged as present.
   */
  const usedCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of draft) {
      if (!item.questionId) continue
      counts.set(item.questionId, (counts.get(item.questionId) ?? 0) + 1)
    }
    return counts
  }, [draft])
  const questionCount = draft.filter((item) => item.kind === 'question').length
  const template = templates.find((candidate) => candidate.id === settings.templateId) ?? templates[0] ?? null

  function questionItem(question: Question): DraftItem {
    return {
      key: nextDraftKey(),
      id: null,
      kind: 'question',
      questionId: question.id,
      text: null,
      pointsOverride: null,
      linesOverride: null,
      // Word bank is off by default; the teacher turns it on per question.
      wordBankHidden: true,
      question,
      puzzleId: null,
      puzzle: null,
      table: null,
      textContent: null,
      needsCheck: false,
    }
  }

  /** Another occurrence of the same question at the end of the outline — others stay. */
  function addQuestion(question: Question) {
    setDraft((current) => [...current, questionItem(question)])
  }

  /** Bank checkbox: either adds the question or removes all its occurrences. */
  function toggleQuestion(question: Question) {
    setDraft((current) =>
      usedCounts.has(question.id)
        ? current.filter((item) => item.questionId !== question.id)
        : [...current, questionItem(question)],
    )
  }

  /**
   * Ticking a whole group. Only questions not yet in the outline are added, so
   * a bulk pick does not duplicate selected ones; removing drops the whole
   * group at once.
   */
  function toggleMany(list: Question[], add: boolean) {
    setDraft((current) => {
      if (!add) {
        const removed = new Set(list.map((question) => question.id))
        return current.filter((item) => !item.questionId || !removed.has(item.questionId))
      }
      const present = new Set(current.map((item) => item.questionId).filter(Boolean) as string[])
      const added = list.filter((question) => !present.has(question.id)).map(questionItem)
      return [...current, ...added]
    })
  }

  /**
   * A drawn test into the outline. Work in progress must not be lost silently:
   * `append` adds the drawn questions at the end, `replace` replaces the whole
   * outline, and the teacher picks in the dialog. Nothing is saved — that is
   * still the Save button's job.
   */
  function insertRandom(questions: Question[], mode: InsertMode) {
    setDraft((current) => {
      const added = questions.map(questionItem)
      return mode === 'replace' ? added : [...current, ...added]
    })
  }

  /**
   * Accepted changes of an AI proposal go into the outline, never into the
   * saved test. `keys` are the items the proposal was made for, by its index.
   */
  function applyProposal(changes: TestEditChange[], keys: string[]) {
    const before = draft
    const removed = new Set(changes.flatMap((change) => (change.kind === 'remove' ? [keys[change.index]] : [])))
    const replaced = new Map(changes.flatMap((change) => (change.kind === 'replace' ? [[keys[change.index], change] as const] : [])))
    setDraft([
      ...before
        .filter((item) => !removed.has(item.key))
        .map((item) => {
          const change = replaced.get(item.key)
          // The points she set for this place in the test stay; the old question's lines do not.
          return change
            ? { ...questionItem(change.question), key: item.key, pointsOverride: item.pointsOverride, needsCheck: change.needsCheck }
            : item
        }),
      ...changes.flatMap((change) =>
        change.kind === 'add' ? [{ ...questionItem(change.question), needsCheck: change.needsCheck }] : [],
      ),
    ])
    toast.success(t('tests:aiEdit.applied'), {
      testId: 'toast-ai-edit',
      duration: 10_000,
      action: { label: t('common:actions.undo'), onClick: () => setDraft(before) },
    })
  }

  /**
   * Headings, instructions and page breaks can be inserted anywhere: `index` is
   * where the item goes (0 = very top). Without it, it is appended.
   */
  function addStructural(kind: 'heading' | 'instruction' | 'page_break', index?: number) {
    setDraft((current) => {
      const item: DraftItem = {
        key: nextDraftKey(),
        id: null,
        kind,
        questionId: null,
        text: structuralText(kind),
        pointsOverride: null,
        linesOverride: null,
        question: null,
        puzzleId: null,
        puzzle: null,
        table: null,
        textContent: null,
        needsCheck: false,
      }
      const at = Math.min(Math.max(index ?? current.length, 0), current.length)
      const next = [...current]
      next.splice(at, 0, item)
      return next
    })
  }

  function reorder(from: number, to: number) {
    setDraft((current) => {
      const next = [...current]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved as DraftItem)
      return next
    })
  }

  /** Removing is immediate, so the toast offers to put the item back where it was. */
  function removeItem(key: string) {
    const index = draft.findIndex((item) => item.key === key)
    const removed = draft[index]
    if (!removed) return
    setDraft((current) => current.filter((item) => item.key !== key))
    toast.success(t('tests:page.removed'), {
      duration: 10_000,
      action: { label: t('common:actions.undo'), onClick: () => insertAt(removed, index) },
    })
  }

  function patchItem(key: string, patch: Partial<DraftItem>) {
    setDraft((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))
  }

  // Bank question opened for editing from the test, with the item it came from.
  const [bankEdit, setBankEdit] = useState<{ key: string; question: Question } | null>(null)

  // `key` is the item being reloaded (none after a bank edit, which updates every item).
  const bankQuestionMutation = useMutation({
    mutationFn: async ({ questionId }: { questionId: string; key?: string }) => {
      const data = await requestJson<{ question: Question }>(
        `/api/questions/${encodeURIComponent(questionId)}`,
        undefined,
        t('tests:page.reloadFailed'),
      )
      if (!data.question) throw new Error(t('tests:page.reloadFailed'))
      return data.question
    },
  })
  const reloading = bankQuestionMutation.isPending ? (bankQuestionMutation.variables.key ?? null) : null

  /**
   * Opens the bank question for editing — the current bank version, not the
   * frozen one, so saving cannot undo edits made in the bank meanwhile.
   */
  async function editBankQuestion(key: string) {
    const item = draft.find((candidate) => candidate.key === key)
    if (!item?.questionId) return
    try {
      setBankEdit({ key, question: await bankQuestionMutation.mutateAsync({ questionId: item.questionId, key }) })
    } catch (loadError) {
      toast.error(errorMessage(loadError, t('tests:page.reloadFailed')))
    }
  }

  /** After a bank edit every item with that question takes the new version. */
  async function afterBankEdit(questionId: string) {
    setBankEdit(null)
    try {
      const question = await bankQuestionMutation.mutateAsync({ questionId })
      setDraft((current) =>
        current.map((item) =>
          item.questionId === questionId && item.kind === 'question'
            ? { ...item, question, questionEdited: false, id: null, reloaded: true }
            : item,
        ),
      )
      toast.success(t('tests:page.editedInBank'))
    } catch (reloadError) {
      toast.error(errorMessage(reloadError, t('tests:page.reloadFailed')))
    }
  }

  /**
   * Replaces the frozen question of an item with the current bank version.
   * Only the preview changes here; dropping the item id makes the next save
   * take a fresh snapshot on the server, as for a newly added question.
   */
  async function reloadQuestion(key: string) {
    const item = draft.find((candidate) => candidate.key === key)
    if (!item?.questionId) return
    try {
      const question = await bankQuestionMutation.mutateAsync({ questionId: item.questionId, key })
      patchItem(key, { question, questionEdited: false, id: null, reloaded: true })
      toast.success(t('tests:page.reloaded'))
    } catch (reloadError) {
      toast.error(errorMessage(reloadError, t('tests:page.reloadFailed')))
    }
  }

  /* --------------------------------------------------- worksheet */

  // Worksheet task editor: `key` of the edited item, or the slot for a new one.
  const [questionDialog, setQuestionDialog] = useState<{ key: string | null; index?: number } | null>(null)

  function insertAt(item: DraftItem, index?: number) {
    setDraft((current) => {
      const at = Math.min(Math.max(index ?? current.length, 0), current.length)
      const next = [...current]
      next.splice(at, 0, item)
      return next
    })
  }

  /** A worksheet task as a question for the preview; bank metadata mean nothing here. */
  function worksheetQuestion(content: QuestionContent): Question {
    return {
      ...content,
      id: nextDraftKey(),
      topicId: null,
      materialId: null,
      source: 'manual',
      status: 'approved',
      createdAt: '',
      variantOf: null,
    } as Question
  }

  const blankItem = (kind: DraftItem['kind']): DraftItem => ({
    key: nextDraftKey(),
    id: null,
    kind,
    questionId: null,
    text: null,
    pointsOverride: null,
    linesOverride: null,
    question: null,
    puzzleId: null,
    puzzle: null,
    table: null,
    textContent: null,
    needsCheck: false,
  })

  function addWorksheetItem(kind: WorksheetAddKind, index?: number) {
    if (kind === 'question') return setQuestionDialog({ key: null, index })
    if (kind === 'table') return insertAt({ ...blankItem('table'), table: emptyTable() }, index)
    insertAt({ ...blankItem('text'), text: '', textContent: { variant: kind } }, index)
  }

  function submitQuestion(content: QuestionContent) {
    if (!questionDialog) return
    if (questionDialog.key) patchItem(questionDialog.key, { question: worksheetQuestion(content) })
    else insertAt({ ...blankItem('question'), question: worksheetQuestion(content) }, questionDialog.index)
    setQuestionDialog(null)
  }

  /** A model item as an editor item; key and id stay the same. */
  function fromModel(item: WorksheetItemDraft, previous: DraftItem): DraftItem {
    const base = { ...blankItem(item.kind), key: previous.key, id: previous.id, needsCheck: item.needsCheck }
    switch (item.kind) {
      case 'heading':
      case 'instruction':
        return { ...base, text: item.text }
      case 'text':
        return { ...base, text: item.text, textContent: item.content }
      case 'table':
        return { ...base, table: item.content }
      case 'question':
        // A regenerated task keeps the teacher's word bank choice; a new one starts without it.
        return { ...base, wordBankHidden: previous.wordBankHidden ?? true, question: worksheetQuestion(item.question) }
    }
  }

  function targetOf(item: DraftItem): WorksheetTarget | null {
    if (item.kind === 'heading' || item.kind === 'instruction' || item.kind === 'table') return { kind: item.kind }
    if (item.kind === 'text') return { kind: item.textContent?.variant ?? 'text' }
    if (item.kind === 'question' && item.question) return { kind: 'question', questionType: item.question.type }
    return null
  }

  /** Item text for the "already on the worksheet" list. */
  function summaryOf(item: DraftItem): string {
    if (item.kind === 'question') return (item.question?.payload as { prompt?: string } | undefined)?.prompt ?? ''
    if (item.kind === 'table') return item.table ? t('worksheets:builder.tableSummary', { columns: item.table.header.join(', ') }) : ''
    return item.text ?? ''
  }

  /**
   * A new version of one item from the model, in the same place. It is not
   * saved by itself — the worksheet is saved with the Save button like after
   * any other edit.
   */
  const regenerateMutation = useMutation({
    mutationFn: async (args: { key: string; id: string; target: WorksheetTarget; existing: string[] }) => {
      const failure = t('worksheets:builder.regenerateFailed')
      const data = await requestJson<{ item: WorksheetItemDraft }>(
        `/api/worksheets/${encodeURIComponent(savedId ?? '')}/items/${encodeURIComponent(args.id)}/regenerate`,
        // The current toggle wins over the saved brief, so a change applies before saving.
        jsonBody('POST', { target: args.target, existing: args.existing, onlyMaterials: settings.onlyMaterials }),
        failure,
      )
      if (!data.item) throw new Error(`${failure} ${t('common:errors.serverTrouble')}`)
      return data.item
    },
  })
  const regenerating = regenerateMutation.isPending ? regenerateMutation.variables.key : null

  async function regenerate(key: string) {
    const item = draft.find((candidate) => candidate.key === key)
    const target = item ? targetOf(item) : null
    if (!item || !target || !savedId) return
    try {
      const modelItem = await regenerateMutation.mutateAsync({
        key,
        id: item.id ?? key,
        target,
        existing: draft.filter((other) => other.key !== key).map(summaryOf).filter(Boolean),
      })
      const replacement = fromModel(modelItem, item)
      setDraft((current) => current.map((candidate) => (candidate.key === key ? replacement : candidate)))
      // The new version overwrites manual edits too — the original can still be restored.
      toast.success(t('worksheets:builder.regenerated'), {
        duration: 10_000,
        action: {
          label: t('common:actions.undo'),
          onClick: () => setDraft((current) => current.map((candidate) => (candidate.key === key ? item : candidate))),
        },
      })
    } catch (regenerateError) {
      toast.error(errorMessage(regenerateError, t('worksheets:builder.regenerateFailed')))
    }
  }

  const toCheck = draft.filter((item) => item.needsCheck).length

  /** Fingerprint of what is actually saved — comparing it reveals unsaved changes. */
  const fingerprint = useMemo(
    () =>
      JSON.stringify({
        settings,
        items: draft.map((item) => ({
          kind: item.kind,
          questionId: item.questionId,
          puzzleId: item.puzzleId,
          text: item.text,
          pointsOverride: item.pointsOverride,
          linesOverride: item.linesOverride,
          wordBankHidden: item.wordBankHidden ?? false,
          table: item.table,
          textContent: item.textContent,
          needsCheck: item.needsCheck,
          // A reloaded question changes what prints even though nothing else did.
          reloaded: item.reloaded ?? false,
          // A worksheet task lives only in its item — editing it changes the worksheet.
          question: worksheet && !item.questionId ? item.question : null,
        })),
      }),
    [settings, draft, worksheet],
  )
  // Fingerprint of the last saved state. In state, not a ref — refs must not be
  // read during render and React warns about it. An untouched new test is not
  // dirty either; `savedId` alone says whether it was ever saved.
  const [savedFingerprint, setSavedFingerprint] = useState(fingerprint)
  // Marks this new test: a first save sent twice must not create two tests.
  const [createKey] = useState(newId)
  // A shared test cannot be saved, so there is nothing to lose.
  const dirty = !readOnly && savedFingerprint !== fingerprint

  /** Copy of a shared test — which the author then edits her own way. */
  const copyMutation = useMutation({
    mutationFn: async (id: string) => {
      const failure = t('tests:row.copyFailed')
      const data = await requestJson<{ id: string }>(
        `/api/tests?copyOf=${encodeURIComponent(id)}`,
        { method: 'POST' },
        failure,
      )
      if (!data.id) throw new Error(`${failure} ${t('common:errors.serverTrouble')}`)
      return data.id
    },
    onSuccess: (id) => {
      toast.success(t('tests:builder.copied'))
      router.push(testPath(kind, id))
    },
    onError: (copyError) => toast.error(errorMessage(copyError, t('tests:row.copyFailed'))),
  })
  // Stays busy after success until the copy's page loads — no second copy by a double click.
  const copying = copyMutation.isPending || copyMutation.isSuccess

  const saveMutation = useMutation({
    // `quiet` leaves the "saved" toast to the caller (printing says it its own way).
    mutationFn: async ({ body }: { body: Record<string, unknown>; quiet?: boolean }) => {
      const failure = worksheet ? t('worksheets:builder.saveFailed') : t('tests:builder.saveFailed')
      const result = await requestJson<{ id: string; itemIds: string[] }>(
        '/api/tests',
        jsonBody(savedId ? 'PUT' : 'POST', body),
        failure,
      )
      if (!result.id) throw new Error(`${failure} ${t('common:errors.serverTrouble')}`)
      return { id: result.id, itemIds: result.itemIds }
    },
    onSuccess: ({ id, itemIds }, { quiet }) => {
      // Without ids from the save the next save would not recognise the items
      // and their frozen snapshots would be retaken from the current bank.
      if (itemIds) setDraft((current) => current.map((item, index) => ({ ...item, id: itemIds[index] ?? item.id })))
      setSavedFingerprint(fingerprint)
      setSavedId(id)
      if (!quiet) toast.success(t('common:status.saved'), { testId: 'toast-saved' })
      // `?vynechano=` only belongs to a freshly generated worksheet — after a save
      // the skipped-items notice would linger, so the URL drops it.
      if (!test || dropped > 0) router.replace(testPath(kind, id))
      else router.refresh()
    },
    onError: (saveError) =>
      toast.error(errorMessage(saveError, worksheet ? t('worksheets:builder.saveFailed') : t('tests:builder.saveFailed'))),
  })
  const saving = saveMutation.isPending

  /** Saves the test; resolves to its id, or `null` when it could not be saved (the reason is shown). */
  async function save({ quiet = false }: { quiet?: boolean } = {}): Promise<string | null> {
    setError(null)
    setTitleInvalid(false)
    if (!settings.title.trim()) {
      setTitleInvalid(true)
      titleRef.current?.focus()
      setError(worksheet ? t('worksheets:builder.titleRequired') : t('tests:builder.titleRequired'))
      return null
    }
    if (worksheet ? draft.length === 0 : questionCount === 0) {
      toast.error(worksheet ? t('worksheets:builder.itemRequired') : t('tests:builder.questionRequired'))
      return null
    }

    const body = {
      ...(savedId ? { id: savedId } : { createKey }),
      title: settings.title.trim(),
      description: settings.description.trim() || null,
      graded: settings.graded,
      templateId: settings.templateId,
      // The test's grade is not changed in the editor — it is only carried so the
      // first save (POST or PUT) does not clear it by omitting the field.
      gradeId: gradeId ?? null,
      header: settings.header,
      variants: settings.variants,
      variantOptions: settings.variantOptions,
      showKey: settings.showKey,
      visibility: settings.visibility,
      ...(worksheet ? { onlyMaterials: settings.onlyMaterials } : {}),
      items: draft.map((item) => ({
        id: item.id,
        kind: item.kind,
        questionId: item.questionId,
        // A puzzle is added to a test from the Puzzles screen; here it is only
        // carried along so re-saving the outline does not delete it.
        puzzleId: item.puzzleId,
        text: item.text,
        pointsOverride: item.pointsOverride,
        linesOverride: item.linesOverride,
        wordBankHidden: item.wordBankHidden ?? false,
        content: item.kind === 'table' ? item.table : item.kind === 'text' ? item.textContent : undefined,
        needsCheck: item.needsCheck,
        // A worksheet task is not in the bank — its content goes with the item snapshot.
        question: worksheet && item.kind === 'question' && !item.questionId ? item.question : null,
      })),
    }

    try {
      return (await saveMutation.mutateAsync({ body, quiet })).id
    } catch {
      // The mutation's `onError` has already told the teacher why.
      return null
    }
  }

  /** The PDF renders from the saved state, so unsaved work is saved before printing. */
  async function savedForPrint(): Promise<string | null> {
    if (savedId && !dirty) return savedId
    const id = await save({ quiet: true })
    if (id) toast.success(t('tests:print.savedAndPrinting'), { testId: 'toast-saved' })
    return id
  }

  // A test with variants A and B shows both pages: A to work on, B read-only,
  // so the teacher sees what pupils with B get before she prints it.
  const twoVariants = !worksheet && settings.variants === 2
  const [variantTab, setVariantTab] = useState<'A' | 'B'>('A')
  const pageTitle = (variant: 'A' | 'B') =>
    twoVariants && settings.title.trim()
      ? t('tests:builder.variantTitle', { title: settings.title, variant })
      : settings.title
  const bank = (
    <BankPanel
      topics={topics}
      filters={filters}
      onFiltersChange={setFilters}
      usedCounts={usedCounts}
      onToggle={toggleQuestion}
      onAddAgain={addQuestion}
      onToggleMany={toggleMany}
    />
  )
  const sheet = (
    <TestPage
      items={draft}
      title={pageTitle('A')}
      description={settings.description}
      header={settings.header}
      graded={settings.graded}
      template={template}
      onReorder={reorder}
      onRemove={removeItem}
      onPatch={patchItem}
      onAdd={addStructural}
      onReloadQuestion={readOnly || worksheet ? undefined : (key) => void reloadQuestion(key)}
      onEditBankQuestion={readOnly || worksheet || role === 'nahled' ? undefined : (key) => void editBankQuestion(key)}
      reloading={reloading}
      worksheet={
        worksheet
          ? {
              onAdd: addWorksheetItem,
              onEditQuestion: (key) => setQuestionDialog({ key }),
              // Regenerating needs a configured model and a saved worksheet (its
              // brief is on the server); the preview role changes nothing.
              onRegenerate: ai.configured && savedId && role !== 'nahled' ? (key) => void regenerate(key) : undefined,
              regenerating,
            }
          : undefined
      }
    />
  )
  // Computed from the current draft and options, so unsaved edits show at once.
  // The seed is the saved test id — the same one the PDF uses.
  const variantItems = useMemo(() => {
    if (!twoVariants || !savedId) return null
    const byKey = new Map(draft.map((item) => [item.key, item]))
    return buildVariant(resolveDraft(draft), 'B', savedId, settings.variantOptions).map((item) => ({
      ...(byKey.get(item.id) as DraftItem),
      question: item.question ?? null,
    }))
  }, [twoVariants, savedId, draft, settings.variantOptions])
  const ignore = () => {}
  const variantSheet = twoVariants ? (
    // A compact switch right above the paper. The B options sit only with B —
    // they change nothing on A, and next to A they pushed the page down by four
    // rows on a phone. Switching never loses work: the draft lives in the
    // builder, not in the panels.
    <Tabs value={variantTab} onValueChange={(next) => setVariantTab(next === 'B' ? 'B' : 'A')} className="h-full gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <TabsList aria-label={t('tests:builder.variantTabs')} className="h-8">
          <TabsTrigger value="A" className="px-3">{t('tests:builder.variantTab', { variant: 'A' })}</TabsTrigger>
          <TabsTrigger value="B" className="px-3">{t('tests:builder.variantTab', { variant: 'B' })}</TabsTrigger>
        </TabsList>
        <p className="text-xs text-fg-muted" data-testid="variant-hint">
          {variantTab === 'A' ? t('tests:builder.variantHintA') : t('tests:builder.variantHintB')}
        </p>
      </div>
      <TabsContent value="A" className="min-h-0">
        {readOnly ? <fieldset disabled className="contents">{sheet}</fieldset> : sheet}
      </TabsContent>
      <TabsContent value="B" className="flex min-h-0 flex-col gap-2">
        <VariantOptionsFields
          value={settings.variantOptions}
          disabled={readOnly}
          onChange={(variantOptions) => setSettings({ ...settings, variantOptions })}
        />
        {variantItems ? (
          // B is derived from A — it is changed through A and the options above, never directly.
          <fieldset disabled className="min-h-0 min-w-0 flex-1">
            <TestPage
              items={variantItems}
              title={pageTitle('B')}
              description={settings.description}
              header={settings.header}
              graded={settings.graded}
              template={template}
              onReorder={ignore}
              onRemove={ignore}
              onPatch={ignore}
              onAdd={ignore}
              variant="B"
            />
          </fieldset>
        ) : (
          <p className="text-sm text-fg-muted" data-testid="variant-b-unsaved">
            {t('tests:builder.variantBUnsaved')}
          </p>
        )}
      </TabsContent>
    </Tabs>
  ) : null
  const narrowHint = <p className="text-sm text-fg-muted">{t('tests:builder.narrowHint')}</p>
  const editedQuestion = questionDialog?.key
    ? (draft.find((item) => item.key === questionDialog.key)?.question ?? null)
    : null
  return (
    // Bottom room on a phone so the fixed Save/Print bar never covers the end of the page.
    <div className="space-y-4 pb-14 sm:pb-0">
      <LeaveGuard active={dirty} />
      <div>
        {/* On a phone the heading only repeats the title field under it — it
            stays for screen readers, the paper gets the room. */}
        <h1 className="ui-page-title flex items-center gap-2 max-sm:sr-only">
          <KindMark kind={kind} />
          {worksheet ? t('worksheets:builder.editTitle') : test ? t('tests:builder.editTitle') : t('tests:builder.newTitle')}
        </h1>
        {gradeLabel || backTopic || showResults ? (
          <p className="text-sm text-fg-muted sm:mt-1">
            {showResults ? (
              <>
                <Link href={`/tests/${test!.id}/vysledky`} className="underline hover:no-underline">
                  {t('tests:results.title')}
                </Link>
                {gradeLabel || backTopic ? ' · ' : null}
              </>
            ) : null}
            {gradeLabel}
            {gradeLabel && backTopic ? ' · ' : null}
            {backTopic ? (
              <Link href={`/topics/${backTopic.id}`} className="underline hover:no-underline">
                {t('tests:builder.backToTopic', { topic: backTopic.name })}
              </Link>
            ) : null}
          </p>
        ) : null}
      </div>

      {/* From a tablet up the bar stays at the top while the bank or the page
          scrolls — Save used to scroll away with them. The title is part of it:
          without a title the test can't be saved, so it belongs in plain sight,
          not in the settings panel. Secondary tools sit on the left; Save and
          Print, where the work ends, on the right — on a phone they move to a
          bar fixed at the bottom instead, because a sticky top bar with the
          title would cover a fifth of the screen. Counts (questions, points,
          page estimate) live only in the footer under the page, so two places
          can never contradict each other. */}
      <div
        data-testid="builder-toolbar"
        className="flex flex-wrap items-end gap-x-3 gap-y-2 border-b border-line-soft bg-surface pb-3 sm:sticky sm:top-0 sm:z-20 sm:pt-3"
      >
        <div className="min-w-0 flex-1 basis-56 sm:max-w-md">
          <Label htmlFor="test-title">{worksheet ? t('worksheets:builder.titleLabel') : t('tests:builder.titleLabel')}</Label>
          <Input
            id="test-title"
            ref={titleRef}
            value={settings.title}
            maxLength={200}
            readOnly={readOnly}
            placeholder={worksheet ? t('worksheets:builder.titlePlaceholder') : t('tests:builder.titlePlaceholder')}
            aria-invalid={titleInvalid || undefined}
            aria-describedby={titleInvalid ? 'test-title-error' : undefined}
            onChange={(event) => {
              setTitleInvalid(false)
              setSettings({ ...settings, title: event.target.value })
            }}
          />
        </div>
        {/* Tighter on a phone so the three tools fit one row instead of two. */}
        <div className="flex flex-wrap items-center gap-2 max-sm:gap-1 max-sm:[&_button]:px-2 max-sm:[&_button]:text-[13px]">
          {/* A test version is made from the saved state — without a saved test
              (new test, preview role) the button has nothing to do. */}
          {savedId && role !== 'nahled' && !worksheet && !readOnly ? (
            <TestVariantMenu
              testId={savedId}
              ai={ai}
              dirty={dirty}
              onDirty={() => toast.error(t('tests:derive.saveFirst'), { testId: 'toast-save-before-variant' })}
            />
          ) : null}
          {ai.configured && role !== 'nahled' && !worksheet && !readOnly && questionCount > 0 ? (
            <AiEditDialog items={draft} onApply={applyProposal} />
          ) : null}
          {/* Random draw and bank belong to a written test — worksheet tasks don't come from the bank. */}
          {readOnly || worksheet ? null : <RandomDialog topics={topics} hasDraft={draft.length > 0} onInsert={insertRandom} />}
          {readOnly ? null : (
            <TestSettings
              value={settings}
              templates={templates}
              onChange={setSettings}
              worksheet={worksheet}
              visibilityLocked={colleagueEdit}
            />
          )}
        </div>
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-end gap-2 border-t border-line bg-surface px-4 py-2 sm:static sm:z-auto sm:ml-auto sm:flex-wrap sm:border-0 sm:bg-transparent sm:p-0">
          {readOnly ? null : (
            <span
              role="status"
              data-testid="save-state"
              className={'inline-flex items-center gap-1 text-sm ' + (dirty ? 'text-draft-fg' : 'text-fg-muted')}
            >
              {dirty ? (
                <>
                  <span aria-hidden="true" className="size-2 rounded-full bg-draft-fg" />
                  {t('common:status.unsavedChanges')}
                </>
              ) : savedId ? (
                <>
                  <Check aria-hidden="true" className="size-3.5" />
                  {t('common:status.allSaved')}
                </>
              ) : null}
            </span>
          )}
          {readOnly ? (
            <Button size="sm" variant="outline" disabled={copying} aria-busy={copying || undefined} onClick={() => savedId && copyMutation.mutate(savedId)}>
              {copying ? t('tests:row.copying') : t('tests:row.copy')}
            </Button>
          ) : (
            <Button size="sm" disabled={saving} aria-busy={saving || undefined} onClick={() => void save()}>
              {saving ? t('common:actions.saving') : t('common:actions.save')}
            </Button>
          )}
          <PrintMenu
            testId={savedId}
            variants={settings.variants}
            unsaved={!readOnly && (dirty || !savedId)}
            ensureSaved={savedForPrint}
            share={mine ? share : undefined}
            pdfProtection={pdfProtection}
            accessHistory={accessHistory}
          />
        </div>
      </div>

      {readOnly ? (
        <p className="rounded-[var(--radius-inner)] bg-surface-muted px-3 py-2 text-sm text-fg-soft">
          {t('tests:builder.sharedReadOnly')}
        </p>
      ) : null}
      {colleagueEdit ? (
        <p
          className="rounded-[var(--radius-inner)] bg-surface-muted px-3 py-2 text-sm text-fg-soft"
          data-testid="colleague-edit-note"
        >
          {t('tests:builder.colleagueEdit')}
        </p>
      ) : null}

      {error ? (
        <p id="test-title-error" role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {worksheet && dropped > 0 ? (
        <p className="text-sm text-fg-muted" data-testid="worksheet-dropped" data-count={dropped}>
          {t('worksheets:builder.dropped', { count: dropped })}
        </p>
      ) : null}
      {worksheet && toCheck > 0 ? (
        // A subtle notice; it does not block printing.
        <p className="rounded-[var(--radius-inner)] bg-draft-bg px-3 py-2 text-sm text-draft-fg" data-slot="ke-kontrole" data-testid="worksheet-to-check" data-count={toCheck}>
          {t('worksheets:builder.toCheck', { count: toCheck })}
        </p>
      ) : null}

      {questionDialog ? (
        <QuestionEditor
          topicId={test?.topicId ?? ''}
          question={editedQuestion}
          title={editedQuestion ? t('worksheets:builder.editTask') : t('worksheets:builder.newTask')}
          onClose={() => setQuestionDialog(null)}
          onSaved={() => setQuestionDialog(null)}
          onSubmit={submitQuestion}
        />
      ) : null}

      {bankEdit ? (
        <QuestionEditor
          topicId={bankEdit.question.topicId ?? ''}
          question={bankEdit.question}
          title={t('tests:page.editInBankTitle')}
          onClose={() => setBankEdit(null)}
          onSaved={() => void afterBankEdit(bankEdit.question.id)}
        />
      ) : null}

      {/* Only one layout is rendered. Both at once (one hidden) meant duplicate
          filter `id`s and a duplicate "Vybrat vše" checkbox. */}
      {readOnly ? (
        // A shared test is view-only: the bank would be useless and
        // `fieldset disabled` turns off all page controls at once.
        variantSheet ? (
          <div className="h-[75vh]">{variantSheet}</div>
        ) : (
          <fieldset disabled className="contents">
            <div className="h-[75vh]">{sheet}</div>
          </fieldset>
        )
      ) : worksheet ? (
        // A worksheet has no bank — the page gets the full width. On a phone the
        // page scrolls with the window; a nested scroller there traps the finger.
        narrow ? (
          <div className="space-y-2">
            {narrowHint}
            {sheet}
          </div>
        ) : (
          <div className="h-[75vh]">{sheet}</div>
        )
      ) : narrow ? (
        // Below 1024 px: one column with tabs, scrolling with the window.
        <Tabs defaultValue="banka">
          <TabsList>
            <TabsTrigger value="banka">{t('tests:builder.tabBank')}</TabsTrigger>
            <TabsTrigger value="stranka">{t('tests:builder.tabPage', { count: questionCount })}</TabsTrigger>
          </TabsList>
          <TabsContent value="banka">{bank}</TabsContent>
          <TabsContent value="stranka" className="space-y-2">
            {narrowHint}
            {variantSheet ?? sheet}
          </TabsContent>
        </Tabs>
      ) : (
        // From 1024 px side by side: bank left, page right. The page gets more
        // room — it shows how the test prints and is where the work happens.
        <div className="grid h-[70vh] gap-4 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <div className="min-h-0">{bank}</div>
          <div className="min-h-0">{variantSheet ?? sheet}</div>
        </div>
      )}
    </div>
  )
}
