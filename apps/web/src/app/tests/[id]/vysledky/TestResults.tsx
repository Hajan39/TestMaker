'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation } from '@tanstack/react-query'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { BusyButton, Button, Card, DecimalInput, DeleteButton, Input, Label, Progress, toast } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { formatDate } from '@testmaker/core/dates'
import { useCanEdit } from '@/components/Permissions'
import { useDeriveTest } from '@/components/useDeriveTest'
import { SUCCESS_SETTINGS, successRate, successVerdict } from '@/lib/questionSuccess'
import { errorMessage, jsonBody, requestJson } from '@/lib/requestJson'
import { MAX_PUPILS, resultInputSchema, type ResultInput } from '@/lib/resultSchema'
import type { ClassResult } from '@/lib/results'
import type { NumberedQuestion } from '@/lib/tests'

/** Overview first, the form only on request (or when there is nothing to show yet). */
export function TestResults({
  testId,
  questions,
  results,
}: {
  testId: string
  questions: NumberedQuestion[]
  results: ClassResult[]
}) {
  const canEdit = useCanEdit()
  /** Record being corrected, `new` for another class, `null` = no form. */
  const [editing, setEditing] = useState<string | null>(null)
  const open = editing ?? (results.length === 0 && canEdit ? 'new' : null)
  const router = useRouter()
  const remove = async (id: string) => {
    try {
      await requestJson(`/api/tests/${testId}/results?id=${encodeURIComponent(id)}`, { method: 'DELETE' }, t('tests:results.deleteFailed'))
      router.refresh()
    } catch (error) {
      toast.error(errorMessage(error, t('tests:results.deleteFailed')))
    }
  }

  return (
    <div className="space-y-5">
      {results.length > 0 ? <Overview testId={testId} questions={questions} results={results} canEdit={canEdit} /> : null}

      {results.length > 0 ? (
        <Card className="space-y-3 p-4">
          <h2 className="ui-section-title">{t('tests:results.classes')}</h2>
          <ul className="divide-y divide-line-soft">
            {results.map((result) => (
              <li key={result.id} className="flex flex-wrap items-center gap-2 py-2 text-sm" data-testid="class-result">
                <span className="min-w-0 flex-1 truncate text-fg">
                  <span className="font-medium">{result.label}</span>
                  <span className="text-fg-muted">
                    {' · '}
                    {t('tests:results.pupilCount', { count: result.pupils })}
                    {' · '}
                    {formatDate(result.createdAt)}
                  </span>
                </span>
                {canEdit ? (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(result.id)}>
                      {t('common:actions.edit')}
                    </Button>
                    <DeleteButton
                      label={t('common:actions.delete')}
                      title={t('tests:results.deleteTitle', { label: result.label })}
                      description={t('tests:results.deleteHint')}
                      onConfirm={() => remove(result.id)}
                    />
                  </>
                ) : null}
              </li>
            ))}
          </ul>
          {canEdit && open === null ? (
            <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
              {t('tests:results.addClass')}
            </Button>
          ) : null}
        </Card>
      ) : null}

      {open !== null ? (
        <ResultForm
          key={open}
          testId={testId}
          questions={questions}
          initial={results.find((result) => result.id === open)}
          onDone={() => setEditing(null)}
          cancellable={results.length > 0}
        />
      ) : null}
      {results.length === 0 && !canEdit ? <p className="text-sm text-fg-muted">{t('tests:results.empty')}</p> : null}
    </div>
  )
}

/** Questions from the worst, summed over the recorded classes. */
function Overview({
  testId,
  questions,
  results,
  canEdit,
}: {
  testId: string
  questions: NumberedQuestion[]
  results: ClassResult[]
  canEdit: boolean
}) {
  const derive = useDeriveTest(testId)
  const rows = questions
    .flatMap((question) => {
      // A question added after a class wrote the test has no count from it.
      const counted = results.filter((result) => question.id in result.wrong)
      if (counted.length === 0) return []
      const success = {
        pupils: counted.reduce((sum, result) => sum + result.pupils, 0),
        wrong: counted.reduce((sum, result) => sum + (result.wrong[question.id] ?? 0), 0),
      }
      return [{ question, rate: successRate(success), verdict: successVerdict(success) }]
    })
    .sort((a, b) => a.rate - b.rate || a.question.number - b.question.number)
  const weak = rows.filter(({ rate }) => rate < SUCCESS_SETTINGS.weak)
  if (rows.length === 0) return null

  return (
    <Card className="space-y-3 p-4" data-testid="results-overview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="ui-section-title">{t('tests:results.overview')}</h2>
          <p className="text-sm text-fg-soft" data-testid="results-summary" data-weak={weak.length}>
            {weak.length === 0 ? t('tests:results.noWeak') : t('tests:results.weak', { count: weak.length })}
          </p>
        </div>
        {canEdit && weak.length > 0 ? (
          <BusyButton
            size="sm"
            busy={derive.isPending}
            busyLabel={t('tests:derive.creating')}
            onClick={() => derive.mutate({ kind: 'practice', itemIds: weak.map(({ question }) => question.id) })}
          >
            {t('tests:results.practiseWeak')}
          </BusyButton>
        ) : null}
      </div>
      <ol className="space-y-2.5">
        {rows.map(({ question, rate, verdict }) => {
          const percent = Math.round(rate * 100)
          return (
            <li key={question.id} data-testid="result-question" data-percent={percent} data-verdict={verdict}>
              <div className="flex items-baseline gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate text-fg">
                  {question.number}. {question.prompt}
                </span>
                <span className="ui-numeric shrink-0 text-fg-soft">{percent} %</span>
              </div>
              <Progress value={percent} aria-label={t('tests:results.barLabel', { number: question.number })} className="mt-1 h-1.5" />
              {verdict === 'suspicious' || verdict === 'easy' ? (
                <p className="mt-0.5 text-xs text-fg-muted first-letter:uppercase">{t(`tests:results.verdict.${verdict}`)}</p>
              ) : null}
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

function ResultForm({
  testId,
  questions,
  initial,
  onDone,
  cancellable,
}: {
  testId: string
  questions: NumberedQuestion[]
  initial?: ClassResult
  onDone: () => void
  cancellable: boolean
}) {
  const uid = useId()
  const router = useRouter()
  const { control, register, handleSubmit, formState } = useForm<ResultInput>({
    resolver: zodResolver(resultInputSchema),
    defaultValues: {
      ...(initial ? { id: initial.id } : {}),
      label: initial?.label ?? '',
      pupils: initial?.pupils ?? 25,
      wrong: Object.fromEntries(questions.map(({ id }) => [id, initial?.wrong[id] ?? 0])),
    },
  })
  const save = useMutation({
    mutationFn: (input: ResultInput) =>
      requestJson(`/api/tests/${testId}/results`, jsonBody('POST', input), t('tests:results.saveFailed')),
    onSuccess: () => {
      toast.success(t('tests:results.saved'), { testId: 'toast-result-saved' })
      onDone()
      router.refresh()
    },
    onError: (error) => toast.error(errorMessage(error, t('tests:results.saveFailed')), { testId: 'toast-result-failed' }),
  })
  const { errors } = formState

  return (
    <Card className="p-4">
      <form className="space-y-4" onSubmit={handleSubmit((values) => save.mutate(values))} data-testid="result-form">
        <div>
          <h2 className="ui-section-title">{initial ? t('tests:results.editClass') : t('tests:results.newClass')}</h2>
          <p className="text-sm text-fg-soft">{t('tests:results.hint')}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-40 flex-1 space-y-1.5">
            <Label htmlFor={`label-${uid}`}>{t('tests:results.label')}</Label>
            <Input
              id={`label-${uid}`}
              maxLength={60}
              autoComplete="off"
              placeholder={t('tests:results.labelPlaceholder')}
              aria-invalid={errors.label ? true : undefined}
              aria-describedby={errors.label ? `label-error-${uid}` : undefined}
              defaultValue={initial?.label ?? ''}
              {...register('label')}
            />
            {errors.label ? (
              <p id={`label-error-${uid}`} role="alert" className="text-sm text-danger">
                {errors.label.message}
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`pupils-${uid}`}>{t('tests:results.pupils')}</Label>
            <Controller
              control={control}
              name="pupils"
              render={({ field }) => (
                <DecimalInput
                  id={`pupils-${uid}`}
                  className="w-24"
                  min={1}
                  max={MAX_PUPILS}
                  value={field.value}
                  onValueChange={(value) => field.onChange(Math.trunc(value))}
                  onBlur={field.onBlur}
                  aria-invalid={errors.pupils ? true : undefined}
                />
              )}
            />
          </div>
        </div>
        {errors.pupils ? (
          <p role="alert" className="text-sm text-danger" data-testid="result-count-error">
            {errors.pupils.message}
          </p>
        ) : null}

        <fieldset className="min-w-0">
          <legend className="ui-label">{t('tests:results.wrongLegend')}</legend>
          <ul className="mt-1.5 divide-y divide-line-soft">
            {questions.map((question) => (
              <li key={question.id} className="flex items-center gap-3 py-1.5">
                <label htmlFor={`${uid}-${question.id}`} className="min-w-0 flex-1 truncate text-sm text-fg-soft">
                  <span className="font-medium text-fg">
                    {question.numberB === null
                      ? `${question.number}.`
                      : t('tests:results.bothNumbers', { a: question.number, b: question.numberB })}
                  </span>{' '}
                  {question.prompt}
                </label>
                <Controller
                  control={control}
                  name={`wrong.${question.id}`}
                  render={({ field }) => (
                    <DecimalInput
                      id={`${uid}-${question.id}`}
                      className="w-16 shrink-0"
                      min={0}
                      max={MAX_PUPILS}
                      value={field.value}
                      onValueChange={(value) => field.onChange(Math.trunc(value))}
                      onFocus={(event) => event.target.select()}
                      onBlur={field.onBlur}
                    />
                  )}
                />
              </li>
            ))}
          </ul>
        </fieldset>

        <div className="flex gap-2">
          <BusyButton type="submit" busy={save.isPending} busyLabel={t('common:actions.saving')}>
            {t('common:actions.save')}
          </BusyButton>
          {cancellable ? (
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onDone}>
              {t('common:actions.cancel')}
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  )
}
