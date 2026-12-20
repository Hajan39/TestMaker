'use client'

import { useId } from 'react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Search } from 'lucide-react'
import { Button, Input, Label } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { EDITION_ID_PATTERN } from '@testmaker/core/pdf/protection'

/** The id as typed: any case, stray spaces. */
const normalize = (value: string) => value.trim().toUpperCase().replace(/\s+/g, '')

/**
 * Looks an edition up by the number printed on the paper — the way from a
 * photo of a leaked test to its history. The search itself happens on the
 * server (`findEditionTest`), across every test the teacher may see; this
 * only checks the shape and puts the number in the address.
 */
export function EditionSearch({ testId, initial }: { testId: string; initial: string }) {
  const uid = useId()
  const router = useRouter()
  const schema = z.object({
    edition: z.string().refine((value) => EDITION_ID_PATTERN.test(normalize(value)), {
      message: t('tests:protection.access.find.invalid'),
    }),
  })
  const { register, handleSubmit, formState } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { edition: initial },
  })
  const error = formState.errors.edition?.message

  return (
    <form
      noValidate
      onSubmit={handleSubmit(({ edition }) =>
        router.push(`/tests/${testId}/vydani?vydani=${encodeURIComponent(normalize(edition))}`),
      )}
      className="space-y-1.5"
    >
      <Label htmlFor={`${uid}-edition`}>{t('tests:protection.access.find.label')}</Label>
      <div className="flex gap-2">
        <Input
          id={`${uid}-edition`}
          defaultValue={initial}
          placeholder={t('tests:protection.access.find.placeholder')}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="max-w-56 font-mono"
          aria-invalid={error ? true : undefined}
          aria-describedby={`${uid}-hint`}
          {...register('edition')}
        />
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" className="size-4" />
          {t('tests:protection.access.find.submit')}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger" data-testid="edition-search-error">
          {error}
        </p>
      ) : null}
      <p id={`${uid}-hint`} className="text-xs text-fg-muted">
        {t('tests:protection.access.find.hint')}
      </p>
    </form>
  )
}
