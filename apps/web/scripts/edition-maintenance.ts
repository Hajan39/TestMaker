/**
 * Regular maintenance of the PDF edition access log: deletes access events
 * past retention (180 days), wipes keys once derived from visitors and removes editions
 * that were reserved but never rendered. Request counters idle for a day go too,
 * and so do images uploaded a month ago that no question or test uses.
 *
 *   DATABASE_URL=… DATABASE_AUTH_TOKEN=… pnpm --filter @testmaker/web db:udrzba
 *
 * Run daily by `.github/workflows/udrzba-databaze.yml` against production.
 * It only ever deletes what the retention rule says must go, so running it
 * by hand, twice, or late is safe. The database must be named explicitly:
 * without `DATABASE_URL` the script stops instead of guessing a local file.
 */
async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set — name the database to maintain.')
  const { cleanupUnusedImages, runEditionMaintenance } = await import('../src/lib/editionMaintenance')
  const result = await runEditionMaintenance()
  const images = await cleanupUnusedImages()
  console.log(
    `Edition maintenance done: ${result.events} access events past retention deleted, ` +
      `${result.pendingEditions} unfinished editions and ${images} unused images removed.`,
  )
}

main().catch((error) => {
  console.error('Edition maintenance failed:', error instanceof Error ? error.message : error)
  process.exit(1)
})
