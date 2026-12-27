'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Loader2, Sparkles } from 'lucide-react'
import { AI_SETTINGS } from '@testmaker/core/ai/settings'
import { t } from '@testmaker/core/i18n'
import { formatAnswer } from '@testmaker/core/pdf/layout'
import { questionTypeLabel, type Question } from '@testmaker/core/schema'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Label,
  QuestionPreview,
  Textarea,
} from '@testmaker/ui'
import { assetUrl } from '@/lib/assetRules'
import { proposeEdit } from '@/lib/assistantClient'
import { errorMessage } from '@/lib/requestJson'
import type { TestEditChange, TestEditProposal } from '@/lib/testEditPlan'
import type { DraftItem } from './types'

const count = (changes: TestEditChange[], kind: TestEditChange['kind']) => changes.filter((change) => change.kind === kind).length

/**
 * "Upravit pomocí AI": the teacher writes what to change, sees the proposal
 * question by question and picks what to use. Only then does the outline
 * change, and nothing is saved until she saves the test herself.
 */
export function AiEditDialog({
  items,
  onApply,
}: {
  items: DraftItem[]
  onApply: (changes: TestEditChange[], keys: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [accepted, setAccepted] = useState<Set<number>>(new Set())
  const running = useRef<AbortController | null>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  // The dialog is modal, so the outline cannot change under the proposal.
  const asked = items.filter((item) => item.kind === 'question')

  const propose = useMutation({
    mutationFn: (request: { text: string; signal: AbortSignal }) =>
      proposeEdit(
        { text: request.text, questionIds: asked.map((item) => item.questionId) },
        (event) => {
          if (event.type === 'progress') setProgress({ done: event.done, total: event.total })
        },
        request.signal,
      ),
    onSuccess: (proposal) => setAccepted(new Set(proposal.changes.keys())),
  })
  const proposal: TestEditProposal | undefined = propose.data

  // Leaving the editor stops the work on the server too.
  useEffect(() => () => running.current?.abort(), [])

  function submit() {
    const request = text.trim()
    if (!request || propose.isPending) return
    running.current = new AbortController()
    setProgress(null)
    propose.mutate({ text: request, signal: running.current.signal })
  }

  function changeOpen(next: boolean) {
    setOpen(next)
    if (!next) {
      running.current?.abort()
      propose.reset()
    }
  }

  function apply(changes: TestEditChange[]) {
    onApply(changes.filter((_, index) => accepted.has(index)), asked.map((item) => item.key))
    setText('')
    changeOpen(false)
  }

  const toggle = (index: number, on: boolean) =>
    setAccepted((current) => {
      const next = new Set(current)
      if (on) next.add(index)
      else next.delete(index)
      return next
    })

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Sparkles className="size-3.5" aria-hidden />
          {t('tests:aiEdit.open')}
        </Button>
      </DialogTrigger>
      <DialogContent
        className={'flex max-h-[90dvh] flex-col max-sm:p-4 ' + (proposal ? 'sm:max-w-4xl' : 'sm:max-w-xl')}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          fieldRef.current?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{proposal ? t('tests:aiEdit.reviewTitle') : t('tests:aiEdit.title')}</DialogTitle>
          <DialogDescription>{proposal ? t('tests:aiEdit.reviewIntro') : t('tests:aiEdit.intro')}</DialogDescription>
        </DialogHeader>
        {proposal ? (
          <Review proposal={proposal} asked={asked} accepted={accepted} onToggle={toggle} onAll={(on) => setAccepted(new Set(on ? proposal.changes.keys() : []))} />
        ) : (
          <form
            id="ai-edit"
            className="flex min-h-0 flex-col gap-3 overflow-y-auto p-0.5"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <Label htmlFor="ai-edit-text">{t('tests:aiEdit.label')}</Label>
            <Textarea
              id="ai-edit-text"
              ref={fieldRef}
              rows={3}
              value={text}
              maxLength={AI_SETTINGS.assistant.briefMax}
              placeholder={t('tests:aiEdit.placeholder')}
              readOnly={propose.isPending}
              onChange={(event) => setText(event.target.value)}
            />
            {!text && !propose.isPending ? (
              <div className="flex flex-wrap gap-2">
                {t('tests:aiEdit.examples', { returnObjects: true }).map((example) => (
                  <Button
                    key={example}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-auto max-w-full shrink whitespace-normal py-1.5 text-left"
                    onClick={() => {
                      setText(example)
                      fieldRef.current?.focus()
                    }}
                  >
                    {example}
                  </Button>
                ))}
              </div>
            ) : null}
            {propose.isPending ? (
              <p role="status" data-testid="ai-edit-progress" className="flex items-center gap-2 text-sm text-fg">
                <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
                {progress ? t('tests:aiEdit.progress', progress) : t('tests:aiEdit.reading')}
              </p>
            ) : null}
            {propose.isError ? (
              <p role="alert" data-testid="ai-edit-error" className="rounded-[var(--radius-inner)] bg-draft-bg px-3 py-2 text-sm text-draft-fg">
                {errorMessage(propose.error, t('tests:aiEdit.failed'))}
              </p>
            ) : null}
          </form>
        )}
        <DialogFooter>
          {proposal ? (
            <>
              <Button variant="outline" onClick={() => changeOpen(false)}>
                {t('tests:aiEdit.reject')}
              </Button>
              <Button disabled={accepted.size === 0} onClick={() => apply(proposal.changes)}>
                {accepted.size > 0 ? t('tests:aiEdit.apply', { count: accepted.size }) : t('tests:aiEdit.applyNone')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => changeOpen(false)}>
                {t('common:actions.cancel')}
              </Button>
              <Button type="submit" form="ai-edit" disabled={!text.trim() || propose.isPending} aria-busy={propose.isPending || undefined}>
                {t('tests:aiEdit.submit')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Review({
  proposal,
  asked,
  accepted,
  onToggle,
  onAll,
}: {
  proposal: TestEditProposal
  asked: DraftItem[]
  accepted: Set<number>
  onToggle: (index: number, on: boolean) => void
  onAll: (on: boolean) => void
}) {
  const { changes, skipped, reason } = proposal
  const chosen = changes.filter((_, index) => accepted.has(index))
  const all = accepted.size === changes.length
  return (
    <div className="flex min-h-0 flex-col gap-3" data-testid="ai-edit-proposal">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <p className="text-fg-soft" data-testid="ai-edit-summary">
          {(['replace', 'add', 'remove'] as const)
            .filter((kind) => count(chosen, kind) > 0)
            .map((kind) => t(`tests:aiEdit.summary.${kind}`, { count: count(chosen, kind) }))
            .concat(t('tests:aiEdit.summary.total', { from: asked.length, to: asked.length + count(chosen, 'add') - count(chosen, 'remove') }))
            .join(' · ')}
        </p>
        {changes.length > 1 ? (
          <Label className="flex items-center gap-2">
            <Checkbox checked={all ? true : accepted.size > 0 ? 'indeterminate' : false} onCheckedChange={(next) => onAll(next === true)} />
            {t('tests:aiEdit.all')}
          </Label>
        ) : null}
      </div>
      {skipped > 0 ? (
        <p className="rounded-[var(--radius-inner)] bg-draft-bg px-3 py-2 text-sm text-draft-fg" data-testid="ai-edit-skipped">
          {t('tests:aiEdit.skipped', { count: skipped })} {reason}
        </p>
      ) : null}
      <ul className="min-h-0 space-y-3 overflow-y-auto pr-1">
        {changes.map((change, index) => {
          const before = change.kind === 'add' ? null : (asked[change.index]?.question ?? null)
          const after = change.kind === 'remove' ? null : change.question
          const title =
            change.kind === 'add' ? t('tests:aiEdit.change.add') : t(`tests:aiEdit.change.${change.kind}`, { number: change.index + 1 })
          const facts = before && after ? differences(before, after) : []
          if (change.kind !== 'remove' && change.needsCheck) facts.push(t('tests:aiEdit.facts.check'))
          return (
            <li key={index} className="rounded-[var(--radius-inner)] border border-line p-3" data-testid="ai-edit-change" data-kind={change.kind}>
              <Label className="flex items-center gap-2 font-medium">
                <Checkbox checked={accepted.has(index)} onCheckedChange={(next) => onToggle(index, next === true)} />
                {title}
              </Label>
              {facts.length > 0 ? <p className="mt-1 text-xs text-fg-muted">{facts.join(' · ')}</p> : null}
              <div className={'mt-2 grid gap-3 ' + (before && after ? 'md:grid-cols-2' : '')}>
                {before ? <Side label={after ? t('tests:aiEdit.before') : null} question={before} muted /> : null}
                {after ? <Side label={before ? t('tests:aiEdit.after') : null} question={after} /> : null}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Side({ label, question, muted = false }: { label: string | null; question: Question; muted?: boolean }) {
  return (
    <div className={'min-w-0 rounded-[var(--radius-inner)] p-2 ' + (muted ? 'bg-surface-muted' : 'border border-line-soft')}>
      {label ? <p className="mb-1 text-xs font-medium text-fg-muted">{label}</p> : null}
      <QuestionPreview question={question} assetUrl={assetUrl} />
    </div>
  )
}

/** What changes besides the wording. */
function differences(before: Question, after: Question): string[] {
  const facts: string[] = []
  if (before.type !== after.type) {
    facts.push(t('tests:aiEdit.facts.type', { from: questionTypeLabel(before.type), to: questionTypeLabel(after.type) }))
  }
  if (before.difficulty !== after.difficulty) {
    const name = (question: Question) => t(`ui:questionPreview.difficulty.${question.difficulty}`)
    facts.push(t('tests:aiEdit.facts.difficulty', { from: name(before), to: name(after) }))
  }
  if (formatAnswer(before, 'A') !== formatAnswer(after, 'A')) facts.push(t('tests:aiEdit.facts.answer'))
  return facts
}
