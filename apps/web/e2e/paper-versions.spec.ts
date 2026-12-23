import { expect, test, type APIRequestContext } from '@playwright/test'

/** New papers made of a saved test: make-up test, practice, adjusted copy; and the brief dialog. */

async function createTest(request: APIRequestContext, title: string, count = 2): Promise<string> {
  // From one topic, leaving the rest of it as replacements.
  const bank = await request.get('/api/questions?status=approved&limit=200')
  const { items } = (await bank.json()) as { items: { id: string; topicId: string; variantOf: string | null }[] }
  const byTopic = new Map<string, string[]>()
  for (const item of items) {
    if (!item.variantOf) byTopic.set(item.topicId, [...(byTopic.get(item.topicId) ?? []), item.id])
  }
  const topic = [...byTopic.values()].find((ids) => ids.length >= count * 2)
  expect(topic, 'the library needs a topic with enough questions').toBeTruthy()
  const created = await request.post('/api/tests', {
    data: {
      title,
      templateId: 'builtin-klasicka',
      header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
      items: topic!.slice(0, count).map((questionId) => ({ kind: 'question', questionId })),
    },
  })
  expect(created.ok()).toBe(true)
  return ((await created.json()) as { id: string }).id
}

test('a make-up test opens with other questions', async ({ page }) => {
  const title = `Vesmír ${Date.now()}`
  const id = await createTest(page.request, title)
  await page.goto(`/tests/${id}`)
  await expect(page.getByTestId('question-prompt')).toHaveCount(2)
  await page.getByRole('button', { name: 'Vytvořit z testu' }).click()
  await page.getByRole('menuitem', { name: 'Opravná písemka' }).click()
  await expect(page.getByTestId('toast-derived')).toBeVisible()
  await expect(page).not.toHaveURL(new RegExp(`${id}$`))
  await expect(page.getByLabel('Název testu')).toHaveValue(`${title} – opravná`)
  await expect(page.getByTestId('test-question-count')).toHaveAttribute('data-count', '2')
})

test('practice opens as a worksheet', async ({ page }) => {
  const id = await createTest(page.request, `Procvič ${Date.now()}`)
  await page.goto(`/tests/${id}`)
  await page.getByRole('button', { name: 'Vytvořit z testu' }).click()
  await page.getByRole('menuitem', { name: 'Procvičování před písemkou' }).click()
  await expect(page).toHaveURL(/\/listy\/[^/]+$/)
  await expect(page.getByTestId('question-prompt')).toHaveCount(2)
})

test('the adjusted copy asks for exactly what was chosen', async ({ page }) => {
  const id = await createTest(page.request, `Upravené ${Date.now()}`)
  const { questions } = (await (await page.request.get(`/api/tests/${id}/questions`)).json()) as {
    questions: { id: string }[]
  }
  await page.goto(`/tests/${id}`)
  await page.getByRole('button', { name: 'Stáhnout', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Upravené zadání pro žáka…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Upravené zadání pro žáka' })
  const tasks = dialog.getByRole('group', { name: 'Úlohy' }).getByRole('checkbox')
  await tasks.first().click()
  // Long prompts must be cut off, not push the dialog off a phone screen.
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  await page.setViewportSize(size)
  const answer = page.waitForResponse((response) => response.url().includes('/pdf?'))
  await dialog.getByRole('button', { name: 'Stáhnout PDF' }).click()
  const response = await answer
  const query = new URL(response.url()).searchParams
  expect(response.headers()['content-type']).toBe('application/pdf')
  expect([query.get('pismo'), query.get('misto'), query.get('bez')]).toEqual(['125', '1', questions[0]!.id])
  await expect(dialog).toBeHidden()
})

test('results of a class: from the numbers to practice of what went badly', async ({ page }) => {
  const id = await createTest(page.request, `Výsledky ${Date.now()}`)
  await page.goto(`/tests/${id}`)
  await page.getByRole('link', { name: 'Výsledky třídy' }).click()
  const form = page.getByTestId('result-form')
  await form.getByLabel('Třída', { exact: true }).fill('6. A')
  await form.getByLabel('Počet žáků').fill('20')
  await form.getByLabel(/^1\. /).fill('15')
  await form.getByLabel(/^2\. /).fill('25')
  await form.getByRole('button', { name: 'Uložit' }).click()
  await expect(page.getByTestId('result-count-error')).toBeVisible()
  await form.getByLabel(/^2\. /).fill('1')
  await form.getByRole('button', { name: 'Uložit' }).click()

  await expect(form).toBeHidden()
  await expect(page.getByTestId('results-summary')).toHaveAttribute('data-weak', '1')
  // The worst first.
  const rows = page.getByTestId('result-question')
  await expect(rows.first()).toHaveAttribute('data-percent', '25')
  await expect(rows.nth(1)).toHaveAttribute('data-percent', '95')

  await page.getByRole('button', { name: 'Procvičit, co se nepovedlo' }).click()
  await expect(page).toHaveURL(/\/listy\/[^/]+$/)
  await expect(page.getByTestId('question-prompt')).toHaveCount(1)

  // The record can go again; the success then leaves the bank too.
  await page.goto(`/tests/${id}/vysledky`)
  await page.getByTestId('class-result').getByRole('button', { name: 'Smazat' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat' }).click()
  await expect(page.getByTestId('class-result')).toBeHidden()
  await expect(page.getByTestId('result-form')).toBeVisible()
})

test('a test from a brief: by time, from easy to hard, with one question swapped', async ({ page }) => {
  await page.goto('/tests/new')
  await page.getByRole('button', { name: 'Sestavit podle zadání' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Vybrat vše' }).click()
  await dialog.getByRole('combobox', { name: 'Rozsah testu' }).click()
  await page.getByRole('option', { name: 'Čas na vypracování' }).click()
  await dialog.getByLabel('Minut', { exact: true }).fill('10')
  await expect(dialog.getByTestId('random-summary')).toContainText('min')
  const drawn = () => dialog.locator('ol > li').allInnerTexts()
  const before = await drawn()
  expect(before.length).toBeGreaterThan(1)
  // A small topic may have nothing to swap for — that is a message, not a change.
  const swaps = dialog.getByRole('button', { name: /^Vyměnit otázku/ })
  const changed = async () => (await drawn()).filter((text) => !before.includes(text)).length
  for (let i = 0; i < before.length && (await changed()) === 0; i++) await swaps.nth(i).click()
  // One question left and one came; the rest of the draw stays.
  await expect.poll(changed).toBe(1)
  expect(await drawn()).toHaveLength(before.length)
})

test('leaving with unsaved changes asks in the app, not in a browser window', async ({ page }) => {
  const id = await createTest(page.request, `Odchod ${Date.now()}`)
  await page.goto(`/tests/${id}`)
  await page.getByLabel('Název testu').fill('Neuloženo')
  await page.getByRole('link', { name: 'Šablony' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Odejít bez uložení?' })
  await dialog.getByRole('button', { name: 'Zůstat' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/tests/${id}$`))
  await expect(page.getByLabel('Název testu')).toHaveValue('Neuloženo')
  await page.getByRole('link', { name: 'Šablony' }).click()
  await dialog.getByRole('button', { name: 'Odejít bez uložení' }).click()
  await expect(page).toHaveURL(/\/templates$/)
})
