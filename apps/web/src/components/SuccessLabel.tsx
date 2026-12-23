import { t } from '@testmaker/core/i18n'
import { successRate, successVerdict, type QuestionSuccess } from '@/lib/questionSuccess'

/** Small „Úspěšnost 45 %“ line under a question preview; nothing when it is not known yet. */
export function SuccessLabel({ success }: { success: QuestionSuccess | undefined }) {
  if (!success) return null
  const verdict = successVerdict(success)
  return (
    <p className="mt-1 text-xs text-fg-muted" data-testid="question-success" data-verdict={verdict}>
      {t('tests:results.success', { percent: Math.round(successRate(success) * 100), count: success.pupils })}
      {verdict === 'fine' ? null : (
        <span className={verdict === 'easy' ? undefined : 'text-draft-fg'}> · {t(`tests:results.verdict.${verdict}`)}</span>
      )}
    </p>
  )
}
