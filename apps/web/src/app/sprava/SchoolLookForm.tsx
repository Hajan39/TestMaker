'use client'

import { useId, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useRouter } from 'next/navigation'
import { z } from 'zod'
import { t } from '@testmaker/core/i18n'
import {
  applySchoolLook,
  BUILT_IN_TEMPLATES,
  INITIAL_SCHOOL_LOOK,
  readableOn,
  resolveQuestionStyle,
  schoolLookSchema,
  type QuestionContent,
  type SchoolLook,
} from '@testmaker/core/schema'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  BusyButton,
  Button,
  Card,
  Input,
  Label,
  PaperHeader,
  PaperQuestion,
  PaperSheet,
  toast,
} from '@testmaker/ui'
import { ImageDialog } from '@/components/ImageDialog'
import { assetUrl } from '@/lib/assetRules'
import { errorMessage, jsonBody, requestJson } from '@/lib/requestJson'

type LookInput = z.input<typeof schoolLookSchema>

const COLORS = [
  { name: 'brand', label: 'brand', hint: 'brandHint', pick: 'pickBrand' },
  { name: 'accent', label: 'accent', hint: 'accentHint', pick: 'pickAccent' },
] as const

/** The school's colours and logo for the printed templates, with the paper shown as they change. */
export function SchoolLookForm({ look, school }: { look: SchoolLook | null; school: string }) {
  const router = useRouter()
  const id = useId()
  const initial = look ?? INITIAL_SCHOOL_LOOK
  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<LookInput, unknown, SchoolLook>({ resolver: zodResolver(schoolLookSchema), defaultValues: initial })
  const values = useWatch({ control })
  const [choosingLogo, setChoosingLogo] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  // Half-typed colours leave the paper as it last was valid: the starting one.
  const colorOf = (name: 'brand' | 'accent') => schoolLookSchema.shape[name].safeParse(values[name]).data ?? initial[name]
  const logo = values.logo?.assetId && values.logo.ratio ? { assetId: values.logo.assetId, ratio: values.logo.ratio } : null
  const shown: SchoolLook = { brand: colorOf('brand'), accent: colorOf('accent'), logo }

  // `null` removes the look.
  const saveMutation = useMutation({
    mutationFn: (next: SchoolLook | null) =>
      requestJson<{ look: SchoolLook | null }>(
        '/api/sprava/vzhled',
        jsonBody('PUT', { look: next }),
        t('admin:management.look.saveFailed'),
      ),
    onSuccess: (data, next) => {
      reset(data.look ?? INITIAL_SCHOOL_LOOK)
      toast.success(next ? t('admin:management.look.saved') : t('admin:management.look.removed'), { testId: 'toast-look-saved' })
      router.refresh()
    },
    onError: (error) => toast.error(errorMessage(error, t('admin:management.look.saveFailed'))),
  })
  const saving = saveMutation.isPending && saveMutation.variables !== null
  const removing = saveMutation.isPending && saveMutation.variables === null

  return (
    <>
      <form
        className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]"
        onSubmit={handleSubmit((next) => saveMutation.mutate(next))}
        noValidate
      >
        <div className="min-w-0 space-y-4">
          <div className="space-y-1">
            <p className="max-w-3xl text-sm text-fg-soft">{t('admin:management.look.intro')}</p>
            <p className="text-sm text-fg" data-testid="school-look-status" data-set={look !== null}>
              {look ? t('admin:management.look.set') : t('admin:management.look.unset')}
            </p>
          </div>

          <Card className="space-y-3">
            <h2 className="ui-section-title">{t('admin:management.look.colors')}</h2>
            <div className="flex flex-wrap gap-x-6 gap-y-4">
              {COLORS.map(({ name, label, hint, pick }) => (
                <div key={name} className="w-56">
                  <Label htmlFor={`${id}-${name}`}>{t(`admin:management.look.${label}`)}</Label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <Input
                      type="color"
                      className="w-12 shrink-0 cursor-pointer p-1"
                      aria-label={t(`admin:management.look.${pick}`)}
                      value={shown[name]}
                      onChange={(event) => setValue(name, event.target.value, { shouldDirty: true, shouldValidate: true })}
                    />
                    <Input
                      id={`${id}-${name}`}
                      className="font-mono"
                      maxLength={7}
                      spellCheck={false}
                      aria-invalid={errors[name] ? true : undefined}
                      aria-describedby={`${id}-${name}-hint`}
                      defaultValue={initial[name]}
                      {...register(name, { setValueAs: (value: string) => value.trim() })}
                    />
                  </div>
                  <p id={`${id}-${name}-hint`} className="mt-1 text-xs text-fg-muted">
                    {t(`admin:management.look.${hint}`)}
                  </p>
                  {errors[name] ? (
                    <p className="mt-1 text-xs text-danger" role="alert" data-testid={`look-error-${name}`}>
                      {t('admin:management.look.colorInvalid')}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
            {readableOn(shown.brand) !== shown.brand ? (
              <p className="text-sm text-fg-soft" data-testid="look-darkened">
                {t('admin:management.look.darkened')}
              </p>
            ) : null}
          </Card>

          <Card className="space-y-3">
            <h2 className="ui-section-title">{t('admin:management.look.logo')}</h2>
            <p className="text-sm text-fg-soft">{t('admin:management.look.logoHint')}</p>
            <div className="flex flex-wrap items-center gap-3">
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={assetUrl(logo.assetId)}
                  alt={t('admin:management.look.logoAlt')}
                  className="h-20 max-w-48 rounded-[var(--radius-inner)] border border-line bg-paper object-contain p-1"
                />
              ) : null}
              <Button type="button" variant="outline" onClick={() => setChoosingLogo(true)}>
                {logo ? t('admin:management.look.replaceLogo') : t('admin:management.look.addLogo')}
              </Button>
              {logo ? (
                <Button type="button" variant="ghost" onClick={() => setValue('logo', null, { shouldDirty: true })}>
                  {t('admin:management.look.removeLogo')}
                </Button>
              ) : null}
            </div>
          </Card>

          <div className="flex flex-wrap gap-2">
            <BusyButton type="submit" busy={saving} busyLabel={t('actions.saving')} disabled={removing}>
              {t('actions.save')}
            </BusyButton>
            {look ? (
              <BusyButton
                type="button"
                variant="outline"
                busy={removing}
                busyLabel={t('admin:management.look.removing')}
                disabled={saving}
                onClick={() => setConfirmRemove(true)}
              >
                {t('admin:management.look.remove')}
              </BusyButton>
            ) : null}
          </div>
        </div>

        <LookPreview look={shown} school={school} />
      </form>

      {choosingLogo ? (
        <ImageDialog
          onClose={() => setChoosingLogo(false)}
          onStored={(image) => {
            setChoosingLogo(false)
            setValue('logo', image, { shouldDirty: true })
          }}
        />
      ) : null}

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('admin:management.look.removeTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('admin:management.look.removeDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('actions.cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => saveMutation.mutate(null)}>
              {t('admin:management.look.remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/** The top of a test in the school's template, drawn by the same components as the page in the builder. */
function LookPreview({ look, school }: { look: SchoolLook; school: string }) {
  const template = BUILT_IN_TEMPLATES.find(({ slug }) => slug === 'skola')!
  const config = applySchoolLook(template.config, look)
  const question: QuestionContent = {
    points: 2,
    difficulty: 2,
    blocks: [],
    type: 'true_false',
    payload: {
      prompt: t('admin:management.look.samplePrompt'),
      statements: [
        { text: t('admin:management.look.sampleTrue'), isTrue: true },
        { text: t('admin:management.look.sampleFalse'), isTrue: false },
      ],
    },
  }
  return (
    <figure className="w-full max-w-md min-w-0" data-testid="school-look-preview">
      <figcaption className="ui-section-title mb-2">{t('admin:management.look.preview')}</figcaption>
      <div className="max-h-72 overflow-hidden rounded-[var(--radius-inner)]">
        <PaperSheet config={config}>
          <PaperHeader
            title={t('admin:management.look.sampleTitle')}
            header={{ school, subject: '', className: '', teacher: '', date: '', note: '' }}
            config={config}
            graded
            totalPoints={question.points}
            assetUrl={assetUrl}
          />
          <PaperQuestion
            question={question}
            label="1"
            points={question.points}
            style={resolveQuestionStyle(config, question.type)}
            theme={config.theme}
          />
        </PaperSheet>
      </div>
    </figure>
  )
}
