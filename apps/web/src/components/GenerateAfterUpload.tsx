'use client'

import { Checkbox } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'

/**
 * Generate questions as soon as the upload is saved. Off by default: every
 * run takes from the daily quota of the model.
 */
export function GenerateAfterUpload({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-fg-soft">
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={(next) => onChange(next === true)} />
      {t('generation:afterUpload.label')}
    </label>
  )
}
