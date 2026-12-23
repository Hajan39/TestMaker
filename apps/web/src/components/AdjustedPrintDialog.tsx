'use client'

import { useId } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Loader2 } from 'lucide-react'
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  downloadPdf,
} from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { fetchTestQuestions, queryKeys } from '@/lib/queries'
import { errorMessage } from '@/lib/requestJson'

const adjustedSchema = z.object({
  size: z.enum(['100', '125', '150']),
  space: z.boolean(),
  variant: z.enum(['A', 'B']),
  omit: z.array(z.string()),
})
type AdjustedForm = z.infer<typeof adjustedSchema>

/**
 * The same paper for a pupil with support measures: larger print, more room,
 * fewer tasks. Chosen for one download and remembered nowhere, so no record
 * of who needed it can arise. Task numbers stay as on the regular paper.
 *
 * `resolveTestId` saves unsaved changes first (the builder) and answers the
 * id, or `null` when saving failed.
 */
export function AdjustedPrintDialog({
  open,
  onOpenChange,
  variants,
  resolveTestId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  variants: number
  resolveTestId: () => Promise<string | null>
}) {
  const uid = useId()
  const { control, handleSubmit } = useForm<AdjustedForm>({
    resolver: zodResolver(adjustedSchema),
    defaultValues: { size: '125', space: true, variant: 'A', omit: [] },
  })
  // Loaded anew on every opening: the test may have been edited in between.
  const questions = useQuery({
    queryKey: queryKeys.tests.questions(uid),
    queryFn: async () => {
      const id = await resolveTestId()
      return id ? { id, list: await fetchTestQuestions(id) } : null
    },
    enabled: open,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  })
  const onB = useWatch({ control, name: 'variant' }) === 'B'
  const list = (questions.data?.list ?? [])
    .map((question) => ({ ...question, number: (onB ? question.numberB : null) ?? question.number }))
    .sort((a, b) => a.number - b.number)
  const download = useMutation({
    mutationFn: async (values: AdjustedForm) => {
      const id = questions.data?.id
      if (!id) return
      const known = new Set(list.map((question) => question.id))
      const query = new URLSearchParams({ variant: variants === 2 ? values.variant : 'A', pismo: values.size })
      if (values.space) query.set('misto', '1')
      const omit = values.omit.filter((itemId) => known.has(itemId))
      if (omit.length > 0) query.set('bez', omit.join(','))
      await downloadPdf(`/api/tests/${id}/pdf?${query}`)
    },
    onSuccess: () => onOpenChange(false),
  })
  const error = questions.error ?? download.error

  return (
    <Dialog open={open} onOpenChange={(next) => (download.isPending ? undefined : onOpenChange(next))}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('tests:adjusted.title')}</DialogTitle>
          <DialogDescription>{t('tests:adjusted.description')}</DialogDescription>
        </DialogHeader>
        <form className="min-w-0 space-y-4" onSubmit={handleSubmit((values) => download.mutate(values))} data-testid="adjusted-form">
          <div className="flex flex-wrap gap-3">
            <div className="min-w-40 flex-1 space-y-1.5">
              <Label htmlFor={`size-${uid}`}>{t('tests:adjusted.size')}</Label>
              <Controller
                control={control}
                name="size"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id={`size-${uid}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="100">{t('tests:adjusted.sizeSame')}</SelectItem>
                      <SelectItem value="125">{t('tests:adjusted.sizeLarger')}</SelectItem>
                      <SelectItem value="150">{t('tests:adjusted.sizeLargest')}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            {variants === 2 ? (
              <div className="min-w-32 flex-1 space-y-1.5">
                <Label htmlFor={`variant-${uid}`}>{t('tests:adjusted.variant')}</Label>
                <Controller
                  control={control}
                  name="variant"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id={`variant-${uid}`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="A">{t('tests:builder.variantTab', { variant: 'A' })}</SelectItem>
                        <SelectItem value="B">{t('tests:builder.variantTab', { variant: 'B' })}</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            ) : null}
          </div>

          <Controller
            control={control}
            name="space"
            render={({ field }) => (
              <label className="flex items-center gap-2 text-sm text-fg-soft">
                <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
                {t('tests:adjusted.space')}
              </label>
            )}
          />

          <Controller
            control={control}
            name="omit"
            render={({ field }) => (
              <fieldset className="min-w-0 space-y-1.5">
                <legend className="ui-label">{t('tests:adjusted.tasks')}</legend>
                <p className="text-xs text-fg-muted">{t('tests:adjusted.tasksHint')}</p>
                {questions.isPending ? (
                  <p className="text-sm text-fg-muted">{t('common:status.loading')}</p>
                ) : (
                  <ul className="max-h-56 space-y-1 overflow-y-auto rounded-[var(--radius-inner)] border border-line-soft p-2">
                    {list.map((question) => (
                      <li key={question.id}>
                        <label className="flex items-start gap-2 text-sm text-fg-soft">
                          <Checkbox
                            className="mt-0.5"
                            checked={!field.value.includes(question.id)}
                            onCheckedChange={(checked) =>
                              field.onChange(
                                checked === true
                                  ? field.value.filter((itemId) => itemId !== question.id)
                                  : [...field.value, question.id],
                              )
                            }
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {question.number}. {question.prompt}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </fieldset>
            )}
          />

          {error ? (
            <p role="alert" className="text-sm text-danger" data-testid="adjusted-error">
              {errorMessage(error, t('ui:print.failed'))}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={download.isPending} onClick={() => onOpenChange(false)}>
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" disabled={download.isPending || !questions.data} aria-busy={download.isPending || undefined}>
              {download.isPending ? (
                <>
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                  {t('tests:print.preparingPdf')}
                </>
              ) : (
                t('tests:adjusted.download')
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
