import { Delayed, LoadingCard, LoadingHeading, LoadingList, PageShell } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'

export default function OverviewLoading() {
  return (
    <PageShell>
      <Delayed label={t('common:status.loading')} className="mx-auto max-w-4xl space-y-6">
        <LoadingHeading />
        <LoadingCard />
        <LoadingList items={5} />
      </Delayed>
    </PageShell>
  )
}
