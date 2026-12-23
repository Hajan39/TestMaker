'use client'

import { useId, useState, type ReactNode } from 'react'
import { t } from '@testmaker/core/i18n'
import { cn } from './cn'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { useMatchesMedia } from './useMatchesMedia'

/**
 * Three columns per the spec. Below 1280 px the second column drops out,
 * below 1024 px a single column remains and tabs switch between columns.
 *
 * Without `second` the middle column (and its phone tab) is left out — an
 * empty column would only say there is nothing to choose yet.
 *
 * Content is rendered only once. An earlier version had both variants on the
 * page at once and hid one, which duplicated `id`s and field labels pointed at
 * the invisible copy.
 *
 * Both layouts are also one and the same tree, only styled differently, and a
 * pane behind another tab stays mounted: turning a tablet or looking at the
 * list of topics must not throw away a question the teacher is writing.
 */
export function ThreePane({
  first,
  second,
  firstLabel = t('ui:threePane.first'),
  secondLabel = t('ui:threePane.second'),
  contentLabel = t('ui:threePane.content'),
  children,
}: {
  first: ReactNode
  second?: ReactNode
  firstLabel?: string
  secondLabel?: string
  contentLabel?: string
  children: ReactNode
}) {
  const narrow = useMatchesMedia('(max-width: 1023.98px)')
  const [active, setActive] = useState('content')
  const uid = useId()
  const tabProps = (value: string) => ({ value, id: `${uid}-tab-${value}`, 'aria-controls': `${uid}-pane-${value}` })
  // A labelled column when all are in view, a tab panel when they take turns.
  const pane = (value: string, label: string, role: 'complementary' | 'region', look: { narrow: string; wide: string }) => ({
    id: `${uid}-pane-${value}`,
    ...(narrow
      ? { role: 'tabpanel', 'aria-labelledby': `${uid}-tab-${value}`, tabIndex: 0 }
      : { role, 'aria-label': label }),
    className: cn(
      'relative overflow-y-auto',
      narrow ? ['min-h-0 flex-1 outline-none', look.narrow, active !== value && 'hidden'] : look.wide,
    ),
  })

  return (
    <Tabs
      value={active}
      onValueChange={setActive}
      className={cn('flex h-full min-h-0 gap-0', narrow ? 'surface-chrome' : 'data-[orientation=horizontal]:flex-row')}
    >
      {narrow ? (
        <TabsList className="shrink-0">
          <TabsTrigger {...tabProps('first')}>{firstLabel}</TabsTrigger>
          {second ? <TabsTrigger {...tabProps('second')}>{secondLabel}</TabsTrigger> : null}
          <TabsTrigger {...tabProps('content')}>{contentLabel}</TabsTrigger>
        </TabsList>
      ) : null}
      <div
        {...pane('first', firstLabel, 'complementary', {
          narrow: 'bg-surface-muted p-3',
          wide: 'surface-chrome w-60 shrink-0 border-r border-line bg-surface-muted p-3',
        })}
      >
        {first}
      </div>
      {second ? (
        <div
          {...pane('second', secondLabel, 'complementary', {
            narrow: 'p-3',
            wide: 'surface-chrome hidden w-70 shrink-0 border-r border-line p-3 xl:block',
          })}
        >
          {second}
        </div>
      ) : null}
      <div
        {...pane('content', contentLabel, 'region', {
          narrow: 'surface-content p-5',
          wide: 'surface-content min-w-0 flex-1 p-5',
        })}
      >
        {children}
      </div>
    </Tabs>
  )
}
