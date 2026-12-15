'use client'

import { useEffect, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { t } from '@testmaker/core/i18n'

/** Base of the `localStorage` key for the last opened class — without the user. */
const LAST_CLASS_KEY_BASE = 'testmaker-last-class'

/**
 * The key is per user — otherwise a shared device (or a local run without
 * sign-in, where `userId` is always the same default id) would mix up who
 * opened which class last and offer one teacher another's class.
 */
function lastClassKey(userId: string): string {
  return `${LAST_CLASS_KEY_BASE}:${userId}`
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    // Private window without storage — nothing is remembered.
    return null
  }
}

const noSubscribe = () => () => {}

type RememberClassProps =
  | {
      /** Class or topic page: just remembers where the teacher was. */
      gradeId: string
      classes?: undefined
      userId: string
    }
  | {
      /**
       * Home: offers to continue in the remembered class if it's still in the
       * library. `classes` are all classes home just rendered — they give the
       * label and tell whether the remembered class has disappeared meanwhile.
       */
      gradeId?: undefined
      classes: { id: string; label: string }[]
      userId: string
    }

/**
 * Remembers the last opened class (class page and topic page) and offers it
 * on home as "continue where you left off". Home used to redirect straight to
 * it, which hid the overview: the teacher landed in a class without knowing
 * why, and getting to another one needed a special link.
 */
export function RememberClass(props: RememberClassProps) {
  const key = lastClassKey(props.userId)
  const { gradeId, classes } = props

  useEffect(() => {
    if (!gradeId) return
    try {
      localStorage.setItem(key, gradeId)
    } catch {
      // Private window without storage — nothing gets remembered.
    }
  }, [gradeId, key])

  // Read during render on the client, `null` on the server — no flash of a
  // wrong class and no state set in an effect.
  const stored = useSyncExternalStore(noSubscribe, () => (classes ? readStored(key) : null), () => null)
  const remembered = stored ? classes?.find((candidate) => candidate.id === stored) : undefined

  useEffect(() => {
    // The class has gone (deleted grade) — the remembered link would lead to a 404.
    if (!stored || !classes || remembered) return
    try {
      localStorage.removeItem(key)
    } catch {
      // Nothing to forget without storage.
    }
  }, [stored, classes, remembered, key])

  if (!remembered) return null
  return (
    <Link
      href={`/tridy/${remembered.id}`}
      data-testid="continue-class"
      className="flex items-center gap-3 rounded-[var(--radius-outer)] border border-brand bg-brand-bg px-4 py-3 text-fg hover:bg-brand-bg/70"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-fg-muted">{t('library:continueClass.label')}</span>
        <span className="block truncate font-semibold">{remembered.label}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-brand">
        {t('library:continueClass.action')}
        <ArrowRight aria-hidden="true" className="size-4" />
      </span>
    </Link>
  )
}
