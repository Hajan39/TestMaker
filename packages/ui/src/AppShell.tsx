import { Fragment, type ReactNode } from 'react'
import { t } from '@testmaker/core/i18n'
import { cn } from './cn'
import { Mark } from './Mark'
import { ThemeToggle } from './ThemeToggle'

export interface NavItem {
  href: string
  label: string
  /**
   * A supporting tool (templates, management) rather than an area of daily
   * work — set apart from the work areas by a divider.
   */
  tool?: boolean
}

/**
 * The app's single shell: a bar with the logo and the area switcher, the
 * workspace below. The caller renders the links so the package does not depend
 * on a router.
 */
export function AppShell({
  nav,
  activeHref,
  renderLink,
  schoolMark,
  status,
  children,
}: {
  nav: NavItem[]
  activeHref: string
  renderLink: (item: NavItem, active: boolean) => ReactNode
  /** The school's own logo beside the app's; nothing when it has none. */
  schoolMark?: ReactNode
  /**
   * A quiet indicator on the right of the bar, next to the theme toggle — e.g.
   * that questions are being generated in the background. The app renders it;
   * the package knows nothing about its content.
   */
  status?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="relative flex h-dvh flex-col bg-surface">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-[var(--radius-inner)] focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-brand focus:ring-2 focus:ring-ring"
      >
        {t('ui:appShell.skipToContent')}
      </a>
      <header className="surface-chrome flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-surface-muted px-4 py-2.5">
        <span className="flex items-center gap-2 text-sm font-bold tracking-tight text-fg">
          <Mark />
          TestMaker
          {schoolMark ? (
            // On a phone the nav has its own row, on a wide screen there is room;
            // in between the mark would push the toggle onto a second row.
            <span data-slot="school-mark" className="ml-1 flex items-center gap-2 sm:max-xl:hidden">
              <span aria-hidden="true" className="h-5 w-px bg-line" />
              {schoolMark}
            </span>
          ) : null}
        </span>
        {/* On a phone the nav takes its own scrolling second row, so the logo
            and the toggle/user stay together on the first one. The right edge
            fades out there, so items cut off by the screen read as "scroll
            for more"; the end padding lets the last item scroll clear of it and
            the inner padding keeps the focus outline from being clipped. */}
        <nav
          aria-label={t('ui:appShell.mainNav')}
          className="order-last flex w-full flex-nowrap items-center gap-1 overflow-x-auto p-1 pr-8 text-sm [mask-image:linear-gradient(to_right,#000_calc(100%-2rem),transparent)] sm:order-none sm:w-auto sm:flex-wrap sm:p-0 sm:[mask-image:none]"
        >
          {nav.map((item, index) => {
            const active = item.href === activeHref
            const firstTool = item.tool && !nav[index - 1]?.tool && index > 0
            return (
              <Fragment key={item.href}>
                {firstTool ? <span aria-hidden="true" className="mx-1.5 h-4 w-px shrink-0 bg-line" /> : null}
                {/* The padding sits on the link, so the whole pill is clickable. */}
                <span
                  className={cn(
                    'flex shrink-0 whitespace-nowrap rounded-[var(--radius-inner)] [&>a]:rounded-[var(--radius-inner)] [&>a]:px-2.5 [&>a]:py-1.5',
                    active ? 'bg-brand-bg font-semibold text-brand' : 'text-fg-muted hover:bg-accent hover:text-fg',
                  )}
                >
                  {renderLink(item, active)}
                </span>
              </Fragment>
            )
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {status}
          <ThemeToggle />
        </div>
      </header>
      {/* `--bottom-overlay`: height of a bar floating over the bottom of the
          page (the question cart). The padding keeps the end of the content,
          and of the panes filling `main`, above it instead of under it. */}
      <main id="main" tabIndex={-1} className="surface-content relative outline-none min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-[var(--bottom-overlay,0px)]">{children}</main>
    </div>
  )
}
