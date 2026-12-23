import { expect, test, type Page } from '@playwright/test'

async function newTopic(page: Page, subject: string): Promise<string> {
  const create = async (kind: string, title: string, parentId?: string) => {
    const response = await page.request.post('/api/library', { data: { kind, name: title, parentId } })
    expect(response.ok()).toBe(true)
    return ((await response.json()) as { id: string }).id
  }
  return create('topic', 'Příklady', await create('grade', '8. ročník', await create('subject', `${subject} ${Date.now()}`)))
}

async function newQuestion(page: Page, topicId: string, type: string) {
  await page.goto(`/topics/${topicId}`)
  await page.getByRole('button', { name: 'Napsat otázku' }).click()
  const form = page.getByTestId('new-question-form')
  await form.getByLabel('Typ', { exact: true }).click()
  await page.getByRole('option', { name: type }).click()
  return form
}

test('a word problem with changing numbers computes its own result', async ({ page }) => {
  const form = await newQuestion(page, await newTopic(page, 'FYZIKA'), 'Výpočet, slovní úloha')
  const prompt = form.getByLabel('Zadání')
  await prompt.fill('Auto jede  h rychlostí 60 km/h. Jakou dráhu ujede?')
  await prompt.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(10, 10))
  await form.getByRole('button', { name: 'Vložit měnící se číslo' }).click()
  await expect(prompt).toHaveValue('Auto jede [a] h rychlostí 60 km/h. Jakou dráhu ujede?')

  await form.getByLabel('Číslo a: Od').fill('2')
  await form.getByLabel('Číslo a: Do').fill('3')
  await form.getByLabel('Jak se výsledek spočítá').fill('a * b')
  await expect(form.getByTestId('changing-numbers-fields')).toContainText('Číslo „b“ nemá rozsah')
  await form.getByLabel('Jak se výsledek spočítá').fill('a * 60')
  await form.getByLabel('Jednotka').fill('km')

  // Two possible numbers: the papers get one each and the results match them.
  const sample = form.getByTestId('numbers-sample')
  await expect(sample).toContainText(/jede 2 h[\s\S]*120\s*km/)
  await expect(sample).toContainText(/jede 3 h[\s\S]*180\s*km/)

  await form.getByLabel('Rozepsat na zápis, výpočet a odpověď').click()
  await page.getByRole('button', { name: 'Uložit', exact: true }).click()
  await expect(form).toBeHidden()
  await expect(page.getByTestId('changing-numbers')).toBeVisible()
})

test('a fraction from the sign bar is drawn in the form and in the topic', async ({ page }) => {
  const topicId = await newTopic(page, 'MATEMATIKA')
  const form = await newQuestion(page, topicId, 'Krátká odpověď')
  const prompt = form.getByLabel('Zadání')
  await prompt.fill('Kolik je ')
  await form.getByRole('button', { name: 'Vzorce a znaky' }).click()
  await form.getByRole('button', { name: 'Zlomek' }).click()
  await page.keyboard.type('1')
  await expect(prompt).toHaveValue('Kolik je {1}/{}')
  await prompt.fill('Kolik je {1}/{2} z 10 m²?')
  await prompt.press('End')
  await form.getByRole('button', { name: 'Vložit π' }).click()
  await expect(prompt).toHaveValue('Kolik je {1}/{2} z 10 m²?π')
  await expect(form.getByTestId('formula-preview')).toContainText('Kolik je 1/2 z 10 m²?')
  await form.getByLabel('Správná odpověď').fill('5 m²')
  await page.getByRole('button', { name: 'Uložit', exact: true }).click()
  await expect(form).toBeHidden()
  await page.goto(`/topics/${topicId}`)
  await expect(page.getByRole('main')).not.toContainText('{1}')
})
