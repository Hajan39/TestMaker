import type { Metadata } from 'next'
import { t } from '@testmaker/core/i18n'
import { TestsOverview, type OverviewParams } from './TestsOverview'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Metadata {
  return { title: t('tests:meta.list') }
}

export default async function TestsPage({ searchParams }: { searchParams: Promise<OverviewParams> }) {
  return <TestsOverview kind="pisemka" params={await searchParams} />
}
