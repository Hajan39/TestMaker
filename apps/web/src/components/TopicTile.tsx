'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { Badge, Card, Tooltip, TooltipContent, TooltipTrigger } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { InlineName } from '@/components/InlineName'
import type { TopicJobState } from '@/lib/library'

/**
 * A topic tile in the grade overview. Names tend to be long and without spaces
 * (`prirodopis-6_pl-bezobratli-vztahy._test_2018`), so they are truncated and
 * the full text shows on hover.
 *
 * The tile has three rows, each with one job:
 *
 * 1. the name itself and the rename pencil — nothing more, so the grade
 *    overview can be scanned by names,
 * 2. numbers: how many materials and questions the topic has,
 * 3. badges: what is stuck in the topic.
 *
 * Badges used to sit next to the name and the numbers below repeated the same.
 * The name got truncated the sooner, the more was going on in the topic.
 */
export function TopicTile({
  id,
  name,
  materialCount,
  questionCount,
  lowContent,
  jobState,
  actions,
}: {
  id: string
  name: string
  materialCount: number
  questionCount: number
  /** Too little usable text for a test — see `MIN_USABLE_TOPIC_CHARS`. */
  lowContent?: boolean
  /** Generation queue state on the class page — not looked up elsewhere. */
  jobState?: TopicJobState
  /** Extra action on the topic (on the class page "Přesunout do…"). */
  actions?: ReactNode
}) {
  return (
    <Card className="relative flex flex-col gap-1.5 p-3 hover:border-brand">
      {/* The whole tile is clickable, but for the keyboard and screen readers
          the name is its only link. Whatever has its own action sits above
          this area (`relative`), never inside a link. */}
      <Link href={`/topics/${id}`} aria-hidden tabIndex={-1} className="absolute inset-0 rounded-[inherit]" />
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="relative flex min-w-0 items-center gap-1">
            <InlineName
              kind="topic"
              id={id}
              name={name}
              href={`/topics/${id}`}
              className="text-sm font-medium text-fg"
              label={t('library:itemDialogs.topic.rename')}
            />
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-md">
          {name}
        </TooltipContent>
      </Tooltip>

      <p
        className="truncate text-xs text-fg-muted"
        data-testid="topic-tile-status"
        data-materials={materialCount}
        data-questions={questionCount}
      >
        {t('library:count.materials', { count: materialCount })}
        {questionCount > 0 ? ` · ${t('library:count.questions', { count: questionCount })}` : ''}
      </p>

      {questionCount === 0 || lowContent || jobState ? (
        <div className="flex flex-wrap items-center gap-1">
          {jobState === 'running' ? (
            <Badge variant="status">
              <Loader2 className="size-3 animate-spin" aria-hidden />
              {t('library:topicTile.generating')}
            </Badge>
          ) : null}
          {jobState === 'queued' ? <Badge variant="status">{t('library:topicTile.queued')}</Badge> : null}
          {questionCount === 0 ? <Badge variant="status">{t('library:topicTile.noQuestions')}</Badge> : null}
          {lowContent ? (
            <Badge variant="status" data-testid="topic-low-content">
              {t('library:topicTile.lowContent')}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {actions ? <div className="relative flex w-fit items-center gap-1">{actions}</div> : null}
    </Card>
  )
}
