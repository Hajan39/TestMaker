import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * "Upravit pomocí AI" in the test editor. The model is never called: the
 * endpoint is answered in the browser with questions that are in the bank, so
 * the result can really be saved.
 */

interface BankQuestion {
  id: string
  topicId: string
  variantOf: string | null
  payload: { prompt?: string; text?: string }
}

/** A saved test with two questions, and two more from the same topic. */
async function createTest(request: APIRequestContext) {
  const bank = await request.get('/api/questions?status=approved&limit=200')
  const { items } = (await bank.json()) as { items: BankQuestion[] }
  const byTopic = new Map<string, BankQuestion[]>()
  for (const item of items) if (!item.variantOf) byTopic.set(item.topicId, [...(byTopic.get(item.topicId) ?? []), item])
  const topic = [...byTopic.values()].find((list) => list.length >= 4)!
  expect(topic, 'the library needs a topic with four questions').toBeTruthy()
  const created = await request.post('/api/tests', {
    data: {
      title: `Úprava ${Date.now()}`,
      templateId: 'builtin-klasicka',
      header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
      items: topic.slice(0, 2).map((question) => ({ kind: 'question', questionId: question.id })),
    },
  })
  expect(created.ok()).toBe(true)
  return { id: ((await created.json()) as { id: string }).id, inTest: topic.slice(0, 2), spare: topic.slice(2, 4) }
}

async function stub(page: Page, events: object[]) {
  const sent: { text: string; questionIds: string[] }[] = []
  await page.route('**/api/asistent/uprava', async (route) => {
    sent.push(route.request().postDataJSON())
    await route.fulfill({ contentType: 'application/x-ndjson', body: events.map((event) => JSON.stringify(event)).join('\n') })
  })
  return sent
}

const dialog = (page: Page) => page.getByRole('dialog')
async function ask(page: Page, id: string, text: string) {
  await page.goto(`/tests/${id}`)
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Upravit pomocí AI' }).click()
  await dialog(page).getByRole('textbox', { name: 'Co změnit' }).fill(text)
  await dialog(page).getByRole('button', { name: 'Navrhnout změny' }).click()
}
const count = (page: Page) => page.getByTestId('test-question-count')

test('only the accepted changes get into the test, and it is saved by the teacher', async ({ page }) => {
  const { id, inTest, spare } = await createTest(page.request)
  const sent = await stub(page, [
    { type: 'start' },
    { type: 'progress', done: 1, total: 2 },
    {
      type: 'done',
      skipped: 1,
      reason: null,
      changes: [
        { kind: 'replace', index: 0, question: spare[0], needsCheck: false },
        { kind: 'remove', index: 1 },
        { kind: 'add', question: spare[1], needsCheck: false },
      ],
    },
  ])
  await ask(page, id, 'Vyměň první otázku')
  expect(sent).toEqual([{ text: 'Vyměň první otázku', questionIds: inTest.map((question) => question.id) }])
  await expect(page.getByTestId('ai-edit-change')).toHaveCount(3)
  await expect(page.getByTestId('ai-edit-skipped')).toBeVisible()
  // Old and new next to each other.
  await expect(page.getByTestId('ai-edit-change').first().getByText('Teď', { exact: true })).toBeVisible()
  await expect(page.getByTestId('ai-edit-change').first().getByText('Návrh', { exact: true })).toBeVisible()

  await dialog(page).getByRole('checkbox', { name: 'Odebrat otázku 2' }).click()
  await dialog(page).getByRole('button', { name: 'Použít 2 změny' }).click()
  await expect(page.getByTestId('toast-ai-edit')).toBeVisible()
  await expect(count(page)).toHaveAttribute('data-count', '3')
  await expect(page.getByTestId('save-state')).toContainText('Neuložené')

  // Not a word of it is saved until she saves it.
  const saved = async () => {
    const other = await page.context().newPage()
    await other.goto(`/tests/${id}`)
    const value = await count(other).getAttribute('data-count')
    await other.close()
    return value
  }
  expect(await saved()).toBe('2')
  await page.getByRole('button', { name: 'Uložit', exact: true }).click()
  await expect(page.getByTestId('toast-saved')).toBeVisible()
  expect(await saved()).toBe('3')
})

test('a rejected proposal changes nothing', async ({ page }) => {
  const { id } = await createTest(page.request)
  await stub(page, [{ type: 'done', skipped: 0, reason: null, changes: [{ kind: 'remove', index: 0 }] }])
  await ask(page, id, 'Zkrať test')
  await expect(page.getByTestId('ai-edit-change')).toHaveCount(1)
  await dialog(page).getByRole('button', { name: 'Zahodit návrh' }).click()
  await expect(dialog(page)).toBeHidden()
  await expect(count(page)).toHaveAttribute('data-count', '2')
  await expect(page.getByTestId('save-state')).not.toContainText('Neuložené')
})

test('accepted changes can be taken back', async ({ page }) => {
  const { id } = await createTest(page.request)
  await stub(page, [{ type: 'done', skipped: 0, reason: null, changes: [{ kind: 'remove', index: 0 }] }])
  await ask(page, id, 'Zkrať test')
  await dialog(page).getByRole('button', { name: 'Použít 1 změnu' }).click()
  await expect(count(page)).toHaveAttribute('data-count', '1')
  await page.getByTestId('toast-ai-edit').getByRole('button', { name: 'Vrátit' }).click()
  await expect(count(page)).toHaveAttribute('data-count', '2')
})

test('a failure keeps the test and the wish', async ({ page }) => {
  const { id } = await createTest(page.request)
  await stub(page, [{ type: 'start' }, { type: 'error', message: 'Model neodpověděl.' }])
  await ask(page, id, 'Zjednoduš test')
  await expect(page.getByTestId('ai-edit-error')).toHaveText('Model neodpověděl.')
  await expect(dialog(page).getByRole('textbox', { name: 'Co změnit' })).toHaveValue('Zjednoduš test')
  await dialog(page).getByRole('button', { name: 'Zrušit' }).click()
  await expect(count(page)).toHaveAttribute('data-count', '2')
})

test('the proposal fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { id, spare } = await createTest(page.request)
  await stub(page, [
    { type: 'done', skipped: 0, reason: null, changes: spare.map((question, index) => ({ kind: 'replace', index, question, needsCheck: false })) },
  ])
  await ask(page, id, 'Vyměň všechny otázky')
  await expect(page.getByTestId('ai-edit-change')).toHaveCount(2)
  await expect(dialog(page).getByRole('button', { name: 'Použít 2 změny' })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
