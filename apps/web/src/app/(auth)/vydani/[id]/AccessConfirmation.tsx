'use client'

import { useEffect, useRef } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { formatDateTime } from '@testmaker/core/dates'
import { t } from '@testmaker/core/i18n'
import { QueryProvider } from '@/lib/query'
import { confirmEditionAccess } from '@/lib/queries'

/** How long the tab must be visible before an opening is reported. */
const VISIBLE_FOR_MS = 800

/**
 * The part of the notice page that turns "access is recorded" into "this
 * access was recorded". It reports the opening only from a visible tab (a
 * prerender or a background tab does not count) and says "recorded" only
 * after the server stored it. Until then — and for a reader without
 * scripts — it states only the policy, that access to the page is recorded
 * (a browser with scripts off reports through the page's `<noscript>` image),
 * and when the server refused or failed it says so instead of pretending.
 */
export function AccessConfirmation(props: { editionId: string; token: string }) {
  return (
    <QueryProvider>
      <Confirmation {...props} />
    </QueryProvider>
  )
}

function Confirmation({ editionId, token }: { editionId: string; token: string }) {
  const confirm = useMutation({ mutationFn: () => confirmEditionAccess(editionId, token) })
  const sent = useRef(false)
  const { mutate } = confirm

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      if (sent.current || document.visibilityState !== 'visible') return
      timer = setTimeout(() => {
        if (sent.current || document.visibilityState !== 'visible') return
        sent.current = true
        mutate()
      }, VISIBLE_FOR_MS)
    }
    const onVisibility = () => {
      clearTimeout(timer)
      arm()
    }
    arm()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [mutate])

  const result = confirm.data
  const recorded = result?.recorded === true

  return (
    <div role="status" aria-live="polite" className="space-y-3 text-center" data-testid="access-status">
      {recorded ? (
        <>
          <h1 className="text-2xl font-bold text-fg" data-testid="access-recorded">
            {t('tests:protection.notice.recordedTitle')}
          </h1>
          <p className="text-base text-fg">{t('tests:protection.notice.recordedBody')}</p>
          {result.at ? (
            <p className="text-sm font-medium text-fg" data-testid="access-time">
              {t('tests:protection.notice.recordedAt', { time: formatDateTime(result.at) })}
            </p>
          ) : null}
          {result.repeated ? (
            <div
              className="flex items-start gap-2 rounded-[var(--radius-inner)] bg-draft-bg px-4 py-3 text-left text-draft-fg"
              data-testid="access-repeat"
            >
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
              <p className="text-sm">
                <strong className="font-semibold">{t('tests:protection.notice.repeatTitle')}</strong>{' '}
                {t('tests:protection.notice.repeatBody')}
              </p>
            </div>
          ) : null}
          <p className="text-left text-sm text-fg-soft">{t('tests:protection.notice.teacherSees')}</p>
          <p className="text-left text-sm text-fg-soft" data-testid="access-merge-note">
            {t('tests:protection.notice.recordedAgain')}
          </p>
        </>
      ) : (
        <>
          <h1 className="text-2xl font-bold text-fg">{t('tests:protection.notice.trackedHeading')}</h1>
          <p className="text-base text-fg" data-testid="access-policy">
            {t('tests:protection.notice.trackedLead')}
          </p>
          {confirm.isPending ? <p className="text-sm text-fg-muted">{t('tests:protection.notice.recording')}</p> : null}
          {confirm.isError || (result && !recorded) ? (
            <p className="text-sm text-fg-muted" data-testid="access-not-recorded">
              {t('tests:protection.notice.notRecorded')}
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
