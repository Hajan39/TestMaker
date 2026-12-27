import { expect, test, type Page } from '@playwright/test'

/**
 * Generating questions right after an upload. The model is never called:
 * `/api/generate` and the queue are answered in the browser, the upload is real.
 */

const SUBJECT = 'E2E GENEROVANI PO NAHRANI'
const file = (name: string) => ({
  name: `${name}.txt`,
  mimeType: 'text/plain',
  buffer: Buffer.from(`${name}: ptáci mají peří, křídla a duté kosti. `.repeat(20), 'utf8'),
})
const option = (page: Page) => page.getByRole('checkbox', { name: 'Rovnou vygenerovat otázky' })

async function removeSubject(page: Page, id: string) {
  await page.request.delete(`/api/library?kind=subject&id=${encodeURIComponent(id)}`)
}

test('in a topic it starts the ordinary generation, but only when ticked', async ({ page }) => {
  const create = async (kind: string, name: string, parentId?: string) =>
    ((await (await page.request.post('/api/library', { data: { kind, name, parentId } })).json()) as { id: string }).id
  const subject = await create('subject', `${SUBJECT} ${Date.now()}`)
  const topic = await create('topic', 'Ptáci', await create('grade', '7. ročník', subject))
  const sent: Record<string, unknown>[] = []
  await page.route('**/api/generate', async (route) => {
    sent.push(route.request().postDataJSON())
    const done = { type: 'done', created: 0, rejected: 0, failedCalls: 0, topicId: topic, sources: 1, models: [] }
    await route.fulfill({ contentType: 'application/x-ndjson', body: `{"type":"start"}\n${JSON.stringify(done)}\n` })
  })
  try {
    await page.goto(`/topics/${topic}`)
    await page.waitForLoadState('networkidle')
    const files = page.getByTestId('topic-material-files')
    // The empty topic offers it together with the first upload.
    await expect(option(page).first()).not.toBeChecked()
    await files.setInputFiles([file('Bez generování')])
    await expect(page.getByTestId('toast-materials-uploaded')).toBeVisible()
    expect(sent).toHaveLength(0)

    await option(page).click()
    await files.setInputFiles([file('S generováním')])
    await expect(page.getByTestId('generation-outcome')).toBeVisible()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ topicId: topic, count: 10, difficulty: 'mix' })
  } finally {
    await removeSubject(page, subject)
  }
})

test('after a bulk import it queues the imported topics', async ({ page }) => {
  const name = 'PŘÍRODOPIS'
  const queued: { topicIds: string[]; skipWithQuestions: boolean }[] = []
  let runs = 0
  await page.route('**/api/jobs', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    queued.push(route.request().postDataJSON())
    await route.fulfill({ json: { enqueued: 1, skipped: 0 } })
  })
  await page.route('**/api/jobs/run', (route) =>
    route.fulfill({
      json: (runs += 1) === 1 ? { processed: true, created: 10, requested: 10, similar: 0, remaining: 0 } : { processed: false, remaining: 0 },
    }),
  )
  await page.goto('/import')
  await page.waitForLoadState('networkidle')
  await page.getByTestId('import-files').setInputFiles([file('Ptáci po importu')])
  const group = page.getByTestId('import-group')
  await group.getByLabel('Předmět').pressSequentially(name)
  await group.getByLabel('Ročník').pressSequentially('7. ročník')
  await option(page).click()
  await page.getByRole('button', { name: 'Importovat (1)' }).click()

  await expect(page.getByTestId('import-generation')).toContainText('10')
  expect(queued).toHaveLength(1)
  expect(queued[0]!.skipWithQuestions).toBe(false)
  await page.getByRole('button', { name: /^Téma / }).click()
  await expect(page).toHaveURL(`/topics/${queued[0]!.topicIds[0]}`)

  const library = await page.request.get(`/api/library/search?q=${encodeURIComponent('Ptáci po importu')}`)
  for (const { topicId } of ((await library.json()) as { results: { topicId: string }[] }).results) {
    await page.request.delete(`/api/library?kind=topic&id=${encodeURIComponent(topicId)}`)
  }
})
