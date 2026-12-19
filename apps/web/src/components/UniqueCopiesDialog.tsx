'use client'

import { useId } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { Loader2, TriangleAlert } from 'lucide-react'
import {
  Button,
  DecimalInput,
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
import { MAX_UNIQUE_COPIES, type CopiesVariant } from '@testmaker/core/pdf/protection'
import { errorMessage } from '@/lib/requestJson'

const copiesSchema = z.object({
  count: z.number().int().min(1).max(MAX_UNIQUE_COPIES),
  variant: z.enum(['A', 'B', 'stridat']),
})
type CopiesForm = z.infer<typeof copiesSchema>

/** Download URL of unique copies (`/api/tests/[id]/pdf?kopie=`). */
export function copiesHref(testId: string, count: number, variant: CopiesVariant): string {
  return `/api/tests/${testId}/pdf?kopie=${count}&varianty=${variant}`
}

/**
 * Optional export of unique copies: how many papers, which variants — one
 * file, every paper its own edition and QR. Offered only with the school's
 * PDF protection on. It says plainly that handing the copies out by a list
 * would tie a copy number to a pupil: the app keeps no such list.
 *
 * `resolveTestId` saves unsaved changes first (the builder) and answers the
 * id to print, or `null` when saving failed.
 */
export function UniqueCopiesDialog({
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
  const { control, handleSubmit, formState } = useForm<CopiesForm>({
    resolver: zodResolver(copiesSchema),
    defaultValues: { count: 25, variant: variants === 2 ? 'stridat' : 'A' },
  })
  const download = useMutation({
    mutationFn: async (values: CopiesForm) => {
      const id = await resolveTestId()
      if (!id) return false
      await downloadPdf(copiesHref(id, values.count, values.variant), 'kopie.pdf')
      return true
    },
    onSuccess: (done) => {
      if (done) onOpenChange(false)
    },
  })

  return (
    <Dialog open={open} onOpenChange={(next) => (download.isPending ? undefined : onOpenChange(next))}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('tests:copies.title')}</DialogTitle>
          <DialogDescription>{t('tests:copies.description')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={handleSubmit((values) => download.mutate(values))}
          noValidate
          data-testid="unique-copies-form"
        >
          <div className="space-y-1.5">
            <Label htmlFor={`copies-count-${uid}`}>{t('tests:copies.count')}</Label>
            <Controller
              control={control}
              name="count"
              render={({ field }) => (
                <DecimalInput
                  id={`copies-count-${uid}`}
                  min={1}
                  max={MAX_UNIQUE_COPIES}
                  value={field.value}
                  onValueChange={(value) => field.onChange(Math.trunc(value))}
                  onBlur={field.onBlur}
                  aria-describedby={`copies-count-hint-${uid}`}
                  aria-invalid={formState.errors.count ? true : undefined}
                  className="w-28"
                />
              )}
            />
            <p id={`copies-count-hint-${uid}`} className="text-xs text-fg-muted">
              {t('tests:copies.countHint', { max: MAX_UNIQUE_COPIES })}
            </p>
          </div>

          {variants === 2 ? (
            <div className="space-y-1.5">
              <Label htmlFor={`copies-variant-${uid}`}>{t('tests:copies.variants')}</Label>
              <Controller
                control={control}
                name="variant"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id={`copies-variant-${uid}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="stridat">{t('tests:copies.alternate')}</SelectItem>
                      <SelectItem value="A">{t('tests:copies.variantA')}</SelectItem>
                      <SelectItem value="B">{t('tests:copies.variantB')}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          ) : null}

          <p
            className="flex items-start gap-2 rounded-[var(--radius-inner)] bg-draft-bg px-3 py-2 text-sm text-draft-fg"
            data-testid="unique-copies-warning"
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {t('tests:copies.warning')}
          </p>

          {download.error ? (
            <p role="alert" className="text-sm text-danger" data-testid="unique-copies-error">
              {errorMessage(download.error, t('ui:print.failed'))}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={download.isPending} onClick={() => onOpenChange(false)}>
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" disabled={download.isPending} aria-busy={download.isPending || undefined}>
              {download.isPending ? (
                <>
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                  {t('tests:copies.preparing')}
                </>
              ) : (
                t('tests:copies.download')
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
