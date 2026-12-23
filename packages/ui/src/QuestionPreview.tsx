import type { Question, QuestionContent } from '@testmaker/core/schema'
import { questionTypeLabel } from '@testmaker/core/schema'
import { t } from '@testmaker/core/i18n'
import { displayOrder } from '@testmaker/core/pdf/layout'
import { Check } from 'lucide-react'
import { Badge } from './ui/badge'
import { hasChangingNumbers, plainMath, withNumbers } from '@testmaker/core/math'
import { cn } from './cn'
import { MathText } from './MathText'

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']

/** In-app question preview — visually close to what ends up in the PDF. */
export function QuestionPreview({
  question: stored,
  showAnswers = true,
  showStatus = false,
  assetUrl,
  className,
}: {
  question: Question | QuestionContent
  showAnswers?: boolean
  /** Status badge (approved/draft/rejected) — only where the status still
   *  matters (the review queue). Elsewhere it would just take space, since a
   *  question in a topic or the bank is always usable. */
  showStatus?: boolean
  /** Address of an uploaded image; without it images are left out. */
  assetUrl?: (assetId: string) => string
  className?: string
}) {
  // A problem with changing numbers is shown with those of paper A.
  const question = withNumbers(stored, 'A')
  const payload = question.payload as { prompt?: string; text?: string }
  const images = question.blocks.flatMap((block) => (block.kind === 'image' ? [block.assetId] : []))
  if (question.type === 'label_image' && question.payload.assetId) images.push(question.payload.assetId)
  return (
    <div className={cn('text-sm', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="secondary">{questionTypeLabel(question.type)}</Badge>
        <Badge variant="secondary">{t('ui:questionPreview.points', { points: question.points })}</Badge>
        <Badge variant="secondary">{t(`ui:questionPreview.difficulty.${question.difficulty}`)}</Badge>
        {/* A status, not an action: brand green belongs to buttons. The badge is
            also shown only where `showStatus` says the status still matters
            (the review queue) — elsewhere the question is always usable and the
            badge would just take space. */}
        {showStatus && 'status' in question && question.status === 'approved' ? (
          <Badge variant="status">{t('ui:questionPreview.status.approved')}</Badge>
        ) : null}
        {showStatus && 'status' in question && question.status === 'draft' ? (
          <Badge variant="draft">{t('ui:questionPreview.status.draft')}</Badge>
        ) : null}
        {showStatus && 'status' in question && question.status === 'rejected' ? (
          <Badge variant="destructive">{t('ui:questionPreview.status.rejected')}</Badge>
        ) : null}
        {'source' in question && question.source === 'manual' ? <Badge variant="secondary">{t('ui:questionPreview.manual')}</Badge> : null}
      </div>
      <p className="mt-2 font-medium text-fg">
        <MathText text={payload.prompt ?? payload.text ?? ''} />
      </p>
      {hasChangingNumbers(stored) ? (
        <p className="mt-1 text-xs text-fg-muted" data-testid="changing-numbers">{t('ui:questionPreview.changingNumbers')}</p>
      ) : null}
      {assetUrl && images.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {images.map((assetId) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={assetId}
              src={assetUrl(assetId)}
              alt={t('ui:paper.question.image')}
              loading="lazy"
              className="max-h-32 max-w-full rounded-[var(--radius-inner)] border border-line bg-paper object-contain"
            />
          ))}
        </div>
      ) : null}
      <Body question={question} showAnswers={showAnswers} />
      {showAnswers && question.explanation ? (
        <p className="mt-2 text-xs text-fg-muted">{t('ui:questionPreview.keyNote', { note: plainMath(question.explanation) })}</p>
      ) : null}
    </div>
  )
}

function Body({
  question,
  showAnswers,
}: {
  question: Question | QuestionContent
  showAnswers: boolean
}) {
  switch (question.type) {
    case 'open':
      return showAnswers ? (
        <Answer label={t('ui:questionPreview.modelAnswer', { lines: question.payload.lines })}>{question.payload.answer}</Answer>
      ) : null

    case 'draw':
      return showAnswers ? (
        <Answer label={t('ui:questionPreview.drawingContent', { lines: question.payload.lines })}>{question.payload.answer}</Answer>
      ) : null

    case 'short_answer':
    case 'calculation':
      return showAnswers ? <Answer label={t('ui:questionPreview.answer')}>{question.payload.answer}</Answer> : null

    case 'single_choice':
      return (
        <ul className="mt-1.5 space-y-0.5">
          {question.payload.options.map((option, i) => (
            <li
              key={i}
              className={cn(
                'text-fg-soft',
                showAnswers && i === question.payload.correctIndex && 'font-medium text-brand',
              )}
            >
              {LETTERS[i]}) <MathText text={option} />
              {showAnswers && i === question.payload.correctIndex ? <CorrectMark /> : null}
            </li>
          ))}
        </ul>
      )

    case 'multi_choice':
      return (
        <ul className="mt-1.5 space-y-0.5">
          {question.payload.options.map((option, i) => (
            <li
              key={i}
              className={cn(
                'text-fg-soft',
                showAnswers && question.payload.correctIndices.includes(i) && 'font-medium text-brand',
              )}
            >
              {showAnswers && question.payload.correctIndices.includes(i) ? '☑' : '☐'} <MathText text={option} />
              {showAnswers && question.payload.correctIndices.includes(i) ? (
                <span className="sr-only"> – {t('ui:questionPreview.correct')}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )

    case 'true_false':
      return (
        <ul className="mt-1.5 space-y-0.5">
          {question.payload.statements.map((statement, i) => (
            <li key={i} className="text-fg-soft">
              <MathText text={statement.text} />
              {showAnswers ? (
                <span className="ml-2 font-medium text-brand">
                  {statement.isTrue ? t('ui:questionPreview.yes') : t('ui:questionPreview.no')}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )

    case 'fill_blank':
      return (
        <div className="mt-1.5 text-fg-soft">
          <p>
            <MathText text={question.payload.text} />
          </p>
          {showAnswers ? (
            <Answer label={t('ui:questionPreview.fill')}>{question.payload.blanks.join(' · ')}</Answer>
          ) : null}
        </div>
      )

    case 'matching':
      return (
        <div className="mt-1.5 grid gap-x-6 gap-y-0.5 sm:grid-cols-2">
          <ul className="space-y-0.5">
            {question.payload.left.map((item, i) => (
              <li key={i} className="text-fg-soft">
                {i + 1}. <MathText text={item} />
              </li>
            ))}
          </ul>
          <ul className="space-y-0.5">
            {question.payload.right.map((item, i) => (
              <li key={i} className="text-fg-soft">
                {LETTERS[i]}) <MathText text={item} />
              </li>
            ))}
          </ul>
          {showAnswers ? (
            <Answer label={t('ui:questionPreview.pairs')} className="sm:col-span-2">
              {question.payload.pairs.map(([l, r]) => `${l + 1}–${LETTERS[r]}`).join(', ')}
            </Answer>
          ) : null}
        </div>
      )

    case 'ordering':
      // Items in shuffled order as on paper (variant A); with answers each
      // shows its position in the correct order.
      return (
        <ul className="mt-1.5 space-y-0.5 text-fg-soft">
          {displayOrder(question, 'A').map((sourceIndex) => (
            <li key={sourceIndex}>
              {showAnswers ? <span className="mr-1.5 font-medium text-brand">{sourceIndex + 1}.</span> : null}
              <MathText text={question.payload.items[sourceIndex] ?? ''} />
            </li>
          ))}
        </ul>
      )

    case 'table_fill':
      return (
        <div className="mt-1.5 overflow-x-auto">
          <table className="min-w-full border border-line text-left text-xs">
            <thead className="bg-surface-muted">
              <tr>
                {question.payload.headers.map((header, i) => (
                  <th key={i} className="border border-line px-2 py-1 font-medium">
                    <MathText text={header} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {question.payload.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} className="border border-line px-2 py-1 text-fg-soft">
                      {cell !== null ? <MathText text={cell} /> : <span className="text-fg-muted">………</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {showAnswers ? <Answer label={t('ui:questionPreview.fill')}>{question.payload.answers.join(' · ')}</Answer> : null}
        </div>
      )

    case 'label_image':
      return showAnswers ? <Answer label={t('ui:questionPreview.labels')}>{question.payload.labels.join(' · ')}</Answer> : null

    default:
      return null
  }
}

function Answer({
  label,
  children,
  className,
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <p className={cn('mt-1.5 text-xs text-fg-soft', className)}>
      <span className="font-medium text-fg-muted">{label}: </span>
      {typeof children === 'string' ? <MathText text={children} /> : children}
    </p>
  )
}

/** Marks the correct option by more than colour alone. */
function CorrectMark() {
  return (
    <>
      <Check aria-hidden className="ml-1.5 inline size-3.5 align-[-0.125em]" />
      <span className="sr-only"> – {t('ui:questionPreview.correct')}</span>
    </>
  )
}
