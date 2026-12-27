'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { X } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import {
  BusyButton,
  Button,
  Card,
  Input,
  Label,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { DocumentPicker, useDocuments } from '@/components/AssistantDocuments'
import { makeTest, readBrief } from '@/lib/assistantClient'
import {
  lackingTopics,
  type AssistantAnswer,
  type AssistantPlan,
  type AssistantTopic,
} from '@/lib/assistantPlan'
import { newId } from '@/lib/ids'
import { errorMessage } from '@/lib/requestJson'

type Understood = Extract<AssistantAnswer, { status: 'ok' }>
type Target = Pick<AssistantPlan, 'topicIds' | 'newTopic' | 'writeText'> & { place?: { gradeId: string; name: string } }

/** What the panel shows below the request. */
type Step =
  | { kind: 'none' }
  | { kind: 'unclear'; text: string }
  | { kind: 'whichTest'; tests: { id: string; label: string }[] }
  | { kind: 'choose'; answer: Understood }
  /** An attached document is put into the library first; the teacher confirms where. */
  | { kind: 'place'; answer: Understood }
  /** Nothing to make the test from: first offer to prepare questions. */
  | { kind: 'empty'; answer: Understood; topics: AssistantTopic[] }
  | { kind: 'making'; answer: Understood; label: string }

/** The settings as the assistant understood them — one line, so a misreading is noticed at once. */
function summary({ settings, likeTest }: Understood): string {
  return [
    likeTest ? t('tests:assistant.summary.like', { title: likeTest }) : null,
    t('tests:assistant.summary.count', { count: settings.count }),
    t(`tests:assistant.summary.difficulty.${settings.difficulty}`),
    settings.focus ? t('tests:assistant.summary.focus', { focus: settings.focus }) : null,
    settings.variants === 2 ? t('tests:assistant.summary.variants') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * From a sentence to a draft test. Not a chat: the request is read once, a
 * question is asked only when a test could come out wrong, and the result
 * opens in the ordinary editor.
 */
export function Assistant({
  ai,
  examples,
  briefMax,
  like = null,
}: {
  ai: { configured: boolean; problems: string[] }
  examples: string[]
  briefMax: number
  /** Earlier test chosen in the list below: the new one will be like it. */
  like?: { id: string; title: string } | null
}) {
  const router = useRouter()
  const { register, handleSubmit, setValue, setFocus } = useForm({ defaultValues: { text: '' } })
  const [step, setStep] = useState<Step>({ kind: 'none' })
  const [progress, setProgress] = useState<{ text: string; value: number }>({ text: '', value: 0 })
  useEffect(() => {
    if (like) setFocus('text')
  }, [like, setFocus])
  const documents = useDocuments(() => setStep({ kind: 'none' }))
  // One key per request as written: a retry continues the same test, a new text starts another.
  const key = useRef<{ text: string; likeTestId?: string; documents: string; id: string } | null>(null)
  // Clicks arrive faster than React disables the button.
  const running = useRef(false)

  const make = useMutation({
    mutationFn: async ({
      answer,
      target: { place, ...target },
      createKey,
    }: {
      answer: Understood
      target: Target
      label: string
      createKey: string
    }) => {
      let source: { topicIds: string[]; materialIds?: string[] } = { topicIds: target.topicIds }
      if (place) {
        setProgress({ text: t('tests:assistant.document.saving'), value: 0 })
        source = await documents.save(place)
      }
      return makeTest({ createKey, settings: answer.settings, ...target, ...source }, (event) => {
        if (event.type === 'text') setProgress({ text: t('tests:assistant.writingText'), value: 0 })
        if (event.type === 'questions') {
          setProgress({
            text: t('tests:assistant.progress', { done: event.done, total: event.total }),
            value: Math.round((event.done / event.total) * 100),
          })
        }
      })
    },
    onMutate: ({ answer, label }) => {
      setProgress({ text: t('tests:assistant.making'), value: 0 })
      setStep({ kind: 'making', answer, label })
    },
    onSuccess: (done, { target }) => {
      if (done.count < done.requested) {
        toast.warning(t(target.place ? 'tests:assistant.document.doneFewer' : 'tests:assistant.doneFewer', { count: done.count, requested: done.requested }), { duration: 10_000 })
      } else toast.success(t('tests:assistant.done'))
      router.push(`/tests/${done.testId}`)
    },
    onError: () => {
      running.current = false
      setStep({ kind: 'none' })
    },
  })

  /** Goes on with the chosen topics, or stops to offer preparing questions when there is nothing to use. */
  function proceed(answer: Understood, topics: AssistantTopic[]) {
    if (topics.length === 0 || lackingTopics(topics, answer.settings.count).length > 0) {
      setStep({ kind: 'empty', answer, topics })
      return
    }
    start(answer, { topicIds: topics.map((topic) => topic.id), newTopic: null, writeText: false }, topics)
  }

  function start(answer: Understood, target: Target, topics: AssistantTopic[]) {
    if (running.current || !key.current) return
    running.current = true
    const label = topics.length > 0 ? topics.map((topic) => topic.label).join(', ') : (target.place?.name ?? target.newTopic?.name ?? '')
    make.mutate({ answer, target, label, createKey: key.current.id })
  }

  const read = useMutation({
    mutationFn: readBrief,
    onError: () => {
      running.current = false
    },
    onSuccess: (answer) => {
      // Released first: going on from here starts the making of the test.
      running.current = false
      if (answer.status === 'unclear') setStep({ kind: 'unclear', text: t('tests:assistant.unclear') })
      else if (answer.status === 'noSuchTest') setStep({ kind: 'unclear', text: t('tests:assistant.noSuchTest') })
      else if (answer.status === 'whichTest') setStep({ kind: 'whichTest', tests: answer.tests })
      else if (answer.place) setStep({ kind: 'place', answer })
      else if (answer.choose) setStep({ kind: 'choose', answer })
      else proceed(answer, answer.topics)
    },
  })

  const busy = read.isPending || make.isPending || make.isSuccess
  const error = read.error ?? make.error

  const send = ({ text }: { text: string }, likeTestId = like?.id) => {
    const brief = text.trim()
    if (!brief || running.current || documents.reading) return
    running.current = true
    const attached = documents.list.map((item) => item.material.contentHash).join()
    if (key.current?.text !== brief || key.current.likeTestId !== likeTestId || key.current.documents !== attached) {
      key.current = { text: brief, likeTestId, documents: attached, id: newId() }
    }
    make.reset()
    setStep({ kind: 'none' })
    read.mutate({
      text: brief,
      likeTestId,
      ...(documents.list.length > 0 ? { documents: documents.hints() } : {}),
    })
  }

  if (!ai.configured) {
    return (
      <Card className="space-y-3 p-5" data-testid="assistant-off">
        <h2 className="ui-section-title">{t('tests:assistant.off.title')}</h2>
        {ai.problems.map((problem) => (
          <p key={problem} className="text-sm text-fg-soft">
            {problem}
          </p>
        ))}
        <Button asChild>
          <Link href="/tests/new">{t('tests:assistant.off.action')}</Link>
        </Button>
      </Card>
    )
  }

  return (
    <section aria-labelledby="assistant-title" className="space-y-3">
      <h2 id="assistant-title" className="ui-page-title">
        {t('tests:assistant.title')}
      </h2>
      <Card className="p-4">
        <form onSubmit={(event) => void handleSubmit((values) => send(values))(event)} className="space-y-3">
          <Label htmlFor="assistant-text" className="sr-only">
            {t('tests:assistant.label')}
          </Label>
          {like ? (
            <p className="flex items-center justify-between gap-2 rounded-[var(--radius-inner)] bg-surface-muted px-3 py-1.5 text-sm text-fg" data-testid="assistant-like">
              <span className="min-w-0 break-words">{t('tests:assistant.like.label', { title: like.title })}</span>
              <Button asChild size="icon-sm" variant="ghost">
                <Link href="/" replace scroll={false} aria-label={t('tests:assistant.like.remove', { title: like.title })}>
                  <X className="size-4" aria-hidden />
                </Link>
              </Button>
            </p>
          ) : null}
          <Textarea
            id="assistant-text"
            defaultValue=""
            rows={4}
            maxLength={briefMax}
            readOnly={busy}
            required
            placeholder={
              documents.list.length > 0
                ? t('tests:assistant.document.placeholder')
                : like
                  ? t('tests:assistant.like.placeholder')
                  : t('tests:assistant.placeholder')
            }
            aria-describedby="assistant-hint"
            className="min-h-28 text-base"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }
            }}
            {...register('text', {
              // What the panel offers belongs to the previous wording.
              onChange: () => setStep({ kind: 'none' }),
            })}
          />
          <DocumentPicker documents={documents} disabled={busy} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p id="assistant-hint" className="text-xs text-fg-muted">
              {t('tests:assistant.hint')}
            </p>
            <div className="ml-auto flex items-center gap-3">
              <kbd className="hidden font-sans text-xs text-fg-muted sm:inline">{t('tests:assistant.shortcut')}</kbd>
              <BusyButton
                type="submit"
                disabled={documents.reading !== null}
                busy={busy}
                busyLabel={read.isPending ? t('tests:assistant.reading') : t('tests:assistant.making')}
              >
                {t('tests:assistant.submit')}
              </BusyButton>
            </div>
          </div>
        </form>

        {/* One live region for the whole course, so a screen reader follows it. */}
        <div role="status" className="empty:hidden">
          {step.kind === 'making' ? (
            <div className="mt-4 space-y-2 border-t border-line-soft pt-4" data-testid="assistant-progress">
              <p className="text-sm font-medium text-fg">{step.label}</p>
              <p className="text-xs text-fg-muted">{summary(step.answer)}</p>
              <Progress value={progress.value} aria-label={t('tests:assistant.making')} />
              <p className="text-sm text-fg-soft">{progress.text}</p>
            </div>
          ) : null}
          {step.kind === 'unclear' ? (
            <p className="mt-4 text-sm text-fg-soft" data-testid="assistant-unclear">
              {step.text}
            </p>
          ) : null}
        </div>

        {error && !busy ? (
          <p role="alert" className="mt-4 text-sm text-danger" data-testid="assistant-error">
            {errorMessage(error, t('tests:assistant.failed'))}
          </p>
        ) : null}

        {step.kind === 'whichTest' ? (
          <Offer title={t('tests:assistant.whichTest.title')} testId="assistant-which-test">
            <ul className="flex flex-col items-start gap-2">
              {step.tests.map((test) => (
                <li key={test.id}>
                  <Button
                    variant="outline"
                    className="h-auto max-w-full shrink whitespace-normal py-2 text-left"
                    onClick={() => send({ text: key.current?.text ?? '' }, test.id)}
                  >
                    {test.label}
                  </Button>
                </li>
              ))}
            </ul>
          </Offer>
        ) : null}

        {step.kind === 'choose' ? (
          <Offer title={t('tests:assistant.choose.title')} note={summary(step.answer)} testId="assistant-choose">
            <ul className="flex flex-col items-start gap-2">
              {step.answer.topics.map((topic) => (
                <li key={topic.id}>
                  <Button
                    variant="outline"
                    className="h-auto max-w-full shrink whitespace-normal py-2 text-left"
                    onClick={() => proceed(step.answer, [topic])}
                  >
                    {topic.label}
                  </Button>
                </li>
              ))}
              {step.answer.newTopic ? (
                <li>
                  <Button
                    variant="ghost"
                    className="h-auto max-w-full shrink whitespace-normal py-2 text-left"
                    onClick={() => proceed(step.answer, [])}
                  >
                    {t('tests:assistant.choose.none', { name: step.answer.newTopic.name })}
                  </Button>
                </li>
              ) : null}
            </ul>
          </Offer>
        ) : null}

        {step.kind === 'place' ? (
          <PlaceOffer
            answer={step.answer}
            onStart={(place) => start(step.answer, { topicIds: [], newTopic: null, writeText: false, place }, [])}
          />
        ) : null}

        {step.kind === 'empty' ? <EmptyOffer key={step.topics.map((topic) => topic.id).join()} step={step} onStart={start} /> : null}
      </Card>

      {examples.length > 0 && step.kind === 'none' && !busy ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="assistant-examples">
          <span className="text-xs text-fg-muted">{t('tests:assistant.examples')}</span>
          {examples.map((example) => (
            <Button
              key={example}
              type="button"
              size="sm"
              variant="outline"
              className="h-auto max-w-full shrink whitespace-normal py-1.5 text-left font-normal"
              // Only fills the field in: sending costs a call to the model, so that stays her click.
              onClick={() => {
                setValue('text', example)
                setFocus('text')
              }}
            >
              {example}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  )
}

/** A question back to the teacher. Takes the focus, so the keyboard and a screen reader go on from it. */
function Offer({ title, note, testId, children }: { title: string; note?: string; testId: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <div className="mt-4 space-y-3 border-t border-line-soft pt-4" data-testid={testId}>
      <div>
        <h3 ref={heading} tabIndex={-1} className="ui-section-title outline-none">
          {title}
        </h3>
        {note ? <p className="text-xs text-fg-muted">{note}</p> : null}
      </div>
      {children}
    </div>
  )
}

/** The document becomes an ordinary material, so it needs its topic; what the assistant guessed can be changed. */
function PlaceOffer({ answer, onStart }: { answer: Understood; onStart: (place: { gradeId: string; name: string }) => void }) {
  const [gradeId, setGradeId] = useState(answer.place?.gradeId ?? '')
  const [name, setName] = useState(answer.place?.name ?? '')
  if (answer.grades.length === 0) {
    return (
      <Offer title={t('tests:assistant.document.place.title')} note={summary(answer)} testId="assistant-place">
        <p className="text-sm text-fg-soft">{t('tests:assistant.empty.noGrades')}</p>
        <Button asChild variant="outline">
          <Link href="/rocniky">{t('tests:assistant.empty.openGrades')}</Link>
        </Button>
      </Offer>
    )
  }
  return (
    <Offer title={t('tests:assistant.document.place.title')} note={summary(answer)} testId="assistant-place">
      <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
        <GradeSelect grades={answer.grades} value={gradeId} onChange={setGradeId} label={t('tests:assistant.document.place.grade')} />
        <div className="space-y-1">
          <Label htmlFor="assistant-topic">{t('tests:assistant.document.place.topic')}</Label>
          <Input id="assistant-topic" value={name} maxLength={200} onChange={(event) => setName(event.target.value)} />
        </div>
      </div>
      <p className="text-sm text-fg-soft">{t('tests:assistant.document.place.note')}</p>
      <Button disabled={!gradeId || !name.trim()} onClick={() => onStart({ gradeId, name: name.trim() })}>
        {t('tests:assistant.document.place.confirm')}
      </Button>
    </Offer>
  )
}

function GradeSelect({
  grades,
  value,
  onChange,
  label,
}: {
  grades: Understood['grades']
  value: string
  onChange: (id: string) => void
  label: string
}) {
  return (
    <div className="max-w-sm space-y-1">
      <Label htmlFor="assistant-grade">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="assistant-grade" className="w-full">
          <SelectValue placeholder={t('tests:assistant.empty.gradePlaceholder')} />
        </SelectTrigger>
        <SelectContent>
          {grades.map((grade) => (
            <SelectItem key={grade.id} value={grade.id}>
              {grade.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** The library has nothing (or not enough) for the topic: offer to prepare questions first. */
function EmptyOffer({
  step: { answer, topics },
  onStart,
}: {
  step: Extract<Step, { kind: 'empty' }>
  onStart: (answer: Understood, target: Target, topics: AssistantTopic[]) => void
}) {
  const fresh = topics.length === 0 ? answer.newTopic : null
  const [gradeId, setGradeId] = useState(fresh?.gradeId ?? '')
  const lacking = lackingTopics(topics, answer.settings.count)
  // What a test could be made of without writing anything new.
  const ready = topics.some((topic) => topic.hasText)
    ? 0
    : Math.min(topics.reduce((sum, topic) => sum + topic.available, 0), answer.settings.count)
  const topicIds = topics.map((topic) => topic.id)
  const noGrades = fresh !== null && answer.grades.length === 0

  return (
    <Offer
      title={ready > 0 ? t('tests:assistant.empty.titleSome') : t('tests:assistant.empty.title')}
      note={summary(answer)}
      testId="assistant-empty"
    >
      <p className="text-sm text-fg">
        {fresh
          ? t('tests:assistant.empty.newTopic', { name: fresh.name })
          : ready > 0
            ? lacking.map((topic) => topic.label).join(', ')
            : t('tests:assistant.empty.topics', { topics: lacking.map((topic) => topic.label).join(', ') })}
      </p>
      {noGrades ? (
        <>
          <p className="text-sm text-fg-soft">{t('tests:assistant.empty.noGrades')}</p>
          <Button asChild variant="outline">
            <Link href="/rocniky">{t('tests:assistant.empty.openGrades')}</Link>
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-fg-soft">{t('tests:assistant.empty.offer')}</p>
          {fresh ? (
            <GradeSelect grades={answer.grades} value={gradeId} onChange={setGradeId} label={t('tests:assistant.empty.grade')} />
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={fresh !== null && !gradeId}
              onClick={() =>
                onStart(answer, { topicIds, newTopic: fresh ? { gradeId, name: fresh.name } : null, writeText: true }, topics)
              }
            >
              {t('tests:assistant.empty.confirm')}
            </Button>
            {ready > 0 ? (
              <Button variant="outline" onClick={() => onStart(answer, { topicIds, newTopic: null, writeText: false }, topics)}>
                {t('tests:assistant.empty.onlyReady', { count: ready })}
              </Button>
            ) : null}
            <Button asChild variant="ghost">
              <Link href={lacking[0] ? `/topics/${lacking[0].id}` : '/import'}>{t('tests:assistant.empty.upload')}</Link>
            </Button>
          </div>
        </>
      )}
    </Offer>
  )
}
