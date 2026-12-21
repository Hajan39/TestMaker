import type { ReactNode } from 'react'

/**
 * Content wrapper for pages outside the library: scrolling, padding and a
 * sensible max width. `ThreePane` handles scrolling in its own columns — this
 * component is the only path for everything else, so there are not two
 * solutions to the same thing.
 */
export function PageShell({
  children,
  scrollLabel,
}: {
  children: ReactNode
  /**
   * For a page with nothing focusable inside (a gallery of previews): the
   * scrolling area itself becomes a labelled tab stop, otherwise a keyboard
   * user in Safari could not scroll it at all.
   */
  scrollLabel?: string
}) {
  return (
    <div
      className="relative h-full overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      {...(scrollLabel ? { tabIndex: 0, role: 'region', 'aria-label': scrollLabel } : {})}
    >
      <div className="mx-auto max-w-7xl px-4 py-6">{children}</div>
    </div>
  )
}
