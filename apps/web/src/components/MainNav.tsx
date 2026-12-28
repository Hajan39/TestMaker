'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AppShell, type NavItem } from '@testmaker/ui'
import { GenerationStatus } from '@/components/GenerationStatus'
import { SchoolSwitcher } from '@/components/SchoolSwitcher'
import { UserMenu } from '@/components/UserMenu'
import { assetUrl } from '@/lib/assetRules'
import { isAdministratorRole, roleCanManage, type Role } from '@/lib/role'
import { t } from '@testmaker/core/i18n'

// Material import and the generation overview remain pages (links from the
// home page, indicator in the bar) but are no longer in the bar itself — both
// are just entries into work the teacher does rarely, not a place to return to.
function navItems(): NavItem[] {
  return [
    { href: '/', label: t('auth:nav.overview') },
    { href: '/rocniky', label: t('auth:nav.classes') },
    { href: '/tests', label: t('auth:nav.tests') },
    { href: '/listy', label: t('auth:nav.worksheets') },
    { href: '/hlavolamy', label: t('auth:nav.puzzles') },
    { href: '/templates', label: t('auth:nav.templates'), tool: true },
  ]
}

/** Items for managers only — the school's accounts, events and backups. */
function managerNavItems(): NavItem[] {
  return [{ href: '/sprava', label: t('auth:nav.management'), tool: true }]
}

/**
 * Finds the href of the nav item a path belongs to. The root path "/" must
 * match exactly, otherwise the overview would light up on every page. Other items
 * also cover their subroutes (e.g. /tests/new and /tests/<id> belong to Tests).
 */
function findActiveHref(pathname: string, nav: NavItem[]): string {
  const match = nav.find((item) => {
    if (item.href === '/') return pathname === '/'
    return pathname === item.href || pathname.startsWith(`${item.href}/`)
  })
  if (match) return match.href
  // A class page, a topic detail, material import and the generation overview
  // are all library work — they belong to Classes.
  if (['/tridy', '/topics', '/import', '/generovani'].some((prefix) => pathname.startsWith(prefix))) return '/rocniky'
  return pathname
}

/** Who is signed in, as the bar shows them. */
export interface NavAccount {
  name: string
  email: string
  role: Role
  /** The school currently being worked in. */
  school: { id: string; name: string }
  homeSchoolId: string
  /** Someone signing in only via Google has no password and cannot change it. */
  hasPassword: boolean
  /** All schools — only for an administrator, empty otherwise. */
  schools: { id: string; name: string }[]
}

/** Logo from the school's look; the name is what it says to a screen reader. */
export interface SchoolLogo {
  assetId: string
  school: string
}

/** Client app shell: picks the active nav item from the current path. */
export function MainNav({
  children,
  account,
  schoolLogo,
}: {
  children: React.ReactNode
  /** Without sign-in (local run) no name is shown in the bar. */
  account: NavAccount | null
  schoolLogo: SchoolLogo | null
}) {
  const pathname = usePathname()
  const nav = account && roleCanManage(account.role) ? [...navItems(), ...managerNavItems()] : navItems()
  const activeHref = findActiveHref(pathname, nav)

  return (
    <AppShell
      nav={nav}
      activeHref={activeHref}
      schoolMark={
        // On paper white in both modes: school logos are drawn for a white page.
        schoolLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={assetUrl(schoolLogo.assetId)}
            alt={schoolLogo.school}
            title={schoolLogo.school}
            className="h-7 max-w-24 rounded-[var(--radius-inner)] bg-paper object-contain p-0.5"
          />
        ) : null
      }
      // Generation runs in the background even after leaving the topic page;
      // this is the only place where it is visible from anywhere.
      status={
        <>
          <GenerationStatus pathname={pathname} />
          {account && isAdministratorRole(account.role) ? (
            <SchoolSwitcher school={account.school} homeSchoolId={account.homeSchoolId} schools={account.schools} />
          ) : null}
          {account ? <UserMenu name={account.name} email={account.email} role={account.role} hasPassword={account.hasPassword} /> : null}
        </>
      }
      renderLink={(item, active) => (
        <Link
          href={item.href}
          aria-current={active ? 'page' : undefined}
          className="inline-flex items-center gap-1.5"
        >
          {/* Worksheets keep their colour in the bar too. */}
          {item.href === '/listy' ? <span aria-hidden className="size-2 rounded-full bg-worksheet" /> : null}
          {item.label}
        </Link>
      )}
    >
      {children}
    </AppShell>
  )
}
