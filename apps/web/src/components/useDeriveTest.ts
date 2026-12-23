'use client'

import { useMutation } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { toast } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { testPath } from '@/app/tests/paths'
import { errorMessage, jsonBody, requestJson } from '@/lib/requestJson'

/** Makes a make-up test or practice worksheet from a saved test and opens it. */
export function useDeriveTest(testId: string) {
  const router = useRouter()
  return useMutation({
    mutationFn: async (input: { kind: 'retest' | 'practice'; itemIds?: string[] }) => {
      const failure = t('tests:derive.failed')
      const { id, unmatched = 0 } = await requestJson<{ id: string; unmatched: number }>(
        '/api/tests/derive',
        jsonBody('POST', { testId, ...input }),
        failure,
      )
      if (!id) throw new Error(`${failure} ${t('common:errors.serverTrouble')}`)
      return { id, unmatched }
    },
    onSuccess: ({ id, unmatched }, { kind }) => {
      const retest = kind === 'retest'
      toast.success(retest ? t('tests:derive.doneRetest') : t('tests:derive.donePractice'), { testId: 'toast-derived' })
      if (unmatched > 0) {
        toast.message(
          retest ? t('tests:derive.kept', { count: unmatched }) : t('tests:derive.skipped', { count: unmatched }),
          { duration: 12_000, testId: 'toast-derived-unmatched' },
        )
      }
      router.push(testPath(retest ? 'pisemka' : 'pracovni_list', id))
    },
    onError: (error) => toast.error(errorMessage(error, t('tests:derive.failed')), { testId: 'toast-derive-failed' }),
  })
}
