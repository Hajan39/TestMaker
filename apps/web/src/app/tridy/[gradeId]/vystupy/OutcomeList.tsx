'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Badge,
  BusyButton,
  Button,
  Card,
  Checkbox,
  DeleteButton,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Label,
  Textarea,
  toast,
} from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { parseOutcomes } from '@testmaker/core/schema'
import { useCanEdit } from '@/components/Permissions'
import type { GradeOutcomes, OutcomeRow } from '@/lib/outcomes'
import { errorMessage, jsonBody, requestJson } from '@/lib/requestJson'

export function OutcomeList({ data }: { data: GradeOutcomes }) {
  const canEdit = useCanEdit()
  const [adding, setAdding] = useState(false)
  const [onlyEmpty, setOnlyEmpty] = useState(false)
  const countOf = new Map(data.topics.map((topic) => [topic.id, topic.questionCount]))
  const rows = data.outcomes.map((outcome) => ({
    outcome,
    questions: outcome.topicIds.reduce((sum, id) => sum + (countOf.get(id) ?? 0), 0),
  }))
  const empty = rows.filter((row) => row.questions === 0).length

  if (rows.length === 0) {
    return canEdit ? <AddForm gradeId={data.gradeId} /> : <p className="text-sm text-fg-muted">{t('library:outcomes.empty')}</p>
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm text-fg-soft" data-testid="outcomes-summary" data-empty={empty} data-total={rows.length}>
            {empty === 0
              ? t('library:outcomes.allCovered', { count: rows.length })
              : t('library:outcomes.uncovered', { count: empty, total: rows.length })}
          </p>
          <p className="text-xs text-fg-muted">{t('library:outcomes.byTopicHint')}</p>
        </div>
        {canEdit && !adding ? (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            {t('library:outcomes.addMore')}
          </Button>
        ) : null}
      </div>
      {adding ? <AddForm gradeId={data.gradeId} onDone={() => setAdding(false)} /> : null}
      {empty > 0 && empty < rows.length ? (
        <label className="flex w-fit items-center gap-2 text-sm text-fg-soft">
          <Checkbox checked={onlyEmpty} onCheckedChange={(checked) => setOnlyEmpty(checked === true)} />
          {t('library:outcomes.onlyUncovered')}
        </label>
      ) : null}
      <Card className="p-0">
        <ul className="divide-y divide-line-soft">
          {rows
            .filter((row) => !onlyEmpty || row.questions === 0)
            .map(({ outcome, questions }) => (
              <OutcomeItem key={outcome.id} outcome={outcome} questions={questions} topics={data.topics} canEdit={canEdit} />
            ))}
        </ul>
      </Card>
    </div>
  )
}

function OutcomeItem({
  outcome,
  questions,
  topics,
  canEdit,
}: {
  outcome: OutcomeRow
  questions: number
  topics: GradeOutcomes['topics']
  canEdit: boolean
}) {
  const router = useRouter()
  // Ticks show right away; the page catches up when the server confirms them.
  const [chosen, setChosen] = useState(outcome.topicIds)
  const assign = useMutation({
    mutationFn: (topicIds: string[]) =>
      requestJson('/api/library/vystupy', jsonBody('PUT', { outcomeId: outcome.id, topicIds }), t('library:outcomes.assignFailed')),
    // One after another — two quick ticks must not overtake each other.
    scope: { id: `outcome-${outcome.id}` },
    onSuccess: () => router.refresh(),
    onError: (error) => {
      setChosen(outcome.topicIds)
      toast.error(errorMessage(error, t('library:outcomes.assignFailed')))
    },
  })
  const remove = async () => {
    try {
      await requestJson(`/api/library/vystupy?id=${encodeURIComponent(outcome.id)}`, { method: 'DELETE' }, t('library:outcomes.deleteFailed'))
      router.refresh()
    } catch (error) {
      toast.error(errorMessage(error, t('library:outcomes.deleteFailed')))
    }
  }
  const name = outcome.code || outcome.text
  const covering = topics.filter((topic) => chosen.includes(topic.id))

  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 p-3" data-testid="outcome" data-questions={questions}>
      <div className="min-w-0 flex-1 basis-60 space-y-1">
        <p className="text-sm text-fg">
          {outcome.code ? <span className="font-semibold">{outcome.code} </span> : null}
          {outcome.text}
        </p>
        <p className="text-xs text-fg-muted">
          {covering.length === 0
            ? t('library:outcomes.noTopic')
            : covering.map((topic, index) => (
                <span key={topic.id}>
                  {index > 0 ? ', ' : null}
                  <Link href={`/topics/${topic.id}`} className="hover:text-brand hover:underline">
                    {topic.name}
                  </Link>
                </span>
              ))}
        </p>
      </div>
      <div className="flex items-center gap-1">
        {questions === 0 ? (
          <Badge variant="status">{t('library:outcomes.noQuestion')}</Badge>
        ) : (
          <span className="text-xs text-fg-muted">{t('library:count.questions', { count: questions })}</span>
        )}
        {canEdit ? (
          <>
            {topics.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="ghost" aria-label={t('library:outcomes.assignLabel', { name })}>
                    {t('library:outcomes.assign')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-72 max-w-80 overflow-y-auto">
                  {topics.map((topic) => (
                    <DropdownMenuCheckboxItem
                      key={topic.id}
                      checked={chosen.includes(topic.id)}
                      // Several topics are ticked in one go, so the menu stays open.
                      onSelect={(event) => event.preventDefault()}
                      onCheckedChange={(checked) => {
                        const next = checked ? [...chosen, topic.id] : chosen.filter((id) => id !== topic.id)
                        setChosen(next)
                        assign.mutate(next)
                      }}
                    >
                      {topic.name}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <DeleteButton
              iconOnly
              label={t('library:outcomes.delete')}
              title={t('library:outcomes.deleteTitle', { name })}
              description={t('library:outcomes.deleteHint')}
              onConfirm={remove}
            />
          </>
        ) : null}
      </div>
    </li>
  )
}

const addFormSchema = z.object({
  text: z.string().refine((text) => parseOutcomes(text).length > 0, { error: () => t('library:outcomes.nothingPasted') }),
})
type AddFormValues = z.infer<typeof addFormSchema>

function AddForm({ gradeId, onDone }: { gradeId: string; onDone?: () => void }) {
  const uid = useId()
  const router = useRouter()
  const { register, handleSubmit, formState } = useForm<AddFormValues>({
    resolver: zodResolver(addFormSchema),
    defaultValues: { text: '' },
  })
  const add = useMutation({
    mutationFn: ({ text }: AddFormValues) =>
      requestJson<{ added: number }>('/api/library/vystupy', jsonBody('POST', { gradeId, text }), t('library:outcomes.addFailed')),
    onSuccess: ({ added = 0 }) => {
      toast.success(t('library:outcomes.added', { count: added }), { testId: 'toast-outcomes-added' })
      onDone?.()
      router.refresh()
    },
    onError: (error) => toast.error(errorMessage(error, t('library:outcomes.addFailed'))),
  })
  const error = formState.errors.text?.message

  return (
    <Card className="p-4">
      <form className="space-y-3" onSubmit={handleSubmit((values) => add.mutate(values))}>
        <div className="space-y-1.5">
          <Label htmlFor={`outcomes-${uid}`}>{t('library:outcomes.paste')}</Label>
          <p id={`outcomes-hint-${uid}`} className="text-sm text-fg-soft">
            {t('library:outcomes.pasteHint')}
          </p>
          <Textarea
            id={`outcomes-${uid}`}
            rows={8}
            defaultValue=""
            aria-describedby={`outcomes-hint-${uid}`}
            aria-invalid={error ? true : undefined}
            {...register('text')}
          />
          {error ? (
            <p role="alert" data-testid="outcomes-error" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          <BusyButton type="submit" busy={add.isPending} busyLabel={t('common:actions.saving')}>
            {t('library:outcomes.add')}
          </BusyButton>
          {onDone ? (
            <Button type="button" variant="outline" disabled={add.isPending} onClick={onDone}>
              {t('common:actions.cancel')}
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  )
}
