import type { Metadata } from 'next'
import { t } from '@testmaker/core/i18n'
import { TestEditorPage } from '../TestEditorPage'

export const dynamic = 'force-dynamic'
export function generateMetadata(): Metadata {
  return { title: t('tests:meta.detail') }
}

export default async function TestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tema?: string }>
}) {
  const { id } = await params
  const { tema: topic } = await searchParams
  return <TestEditorPage id={id} kind="pisemka" topic={topic} />
}
