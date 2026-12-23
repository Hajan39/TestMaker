'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'

/**
 * Keeps unsaved work from being lost by leaving the page. Closing the window
 * is up to the browser (`beforeunload`, its own wording); links within the app
 * don't close the window, so clicks on them are held back and confirmed here.
 */
export function LeaveGuard({ active }: { active: boolean }) {
  const router = useRouter()
  /** Address of the link that was clicked, waiting for the decision. */
  const [target, setTarget] = useState<string | null>(null)

  useEffect(() => {
    if (!active) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    const hold = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="/"]') : null
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return
      event.preventDefault()
      event.stopPropagation()
      setTarget(link.getAttribute('href'))
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', hold, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', hold, true)
    }
  }, [active])

  return (
    <AlertDialog open={target !== null} onOpenChange={(open) => (open ? undefined : setTarget(null))}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('common:leave.title')}</AlertDialogTitle>
          <AlertDialogDescription>{t('common:leave.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common:leave.stay')}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => (target ? router.push(target) : undefined)}>
            {t('common:leave.leave')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
