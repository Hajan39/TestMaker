import { expect, test } from '@playwright/test'

test('outcomes of a class: paste them, assign a topic and see what no question covers', async ({ page }) => {
  // Its own class: a topic with a question, made through the API like a teacher's import.
  const stamp = Date.now()
  const create = async (kind: string, name: string, parentId?: string) => {
    const response = await page.request.post('/api/library', { data: { kind, name, parentId } })
    expect(response.ok()).toBe(true)
    return ((await response.json()) as { id: string }).id
  }
  const gradeId = await create('grade', '6. ročník', await create('subject', `E2E VÝSTUPY ${stamp}`))
  const topicId = await create('topic', 'Zlomky', gradeId)
  const question = await page.request.post('/api/questions', {
    data: {
      topicId,
      question: {
        type: 'short_answer', difficulty: 1, points: 1, blocks: [],
        payload: { prompt: `Kolik je polovina ze čtyř? ${stamp}`, answer: '2', acceptedAnswers: [] },
      },
    },
  })
  expect(question.ok()).toBe(true)

  await page.goto(`/tridy/${gradeId}`)
  // A topic tile: one link for the keyboard, no button inside it, yet clickable anywhere.
  const tile = page.getByTestId('grade-topics').getByRole('listitem')
  await expect(tile.getByRole('link')).toHaveCount(1)
  await expect(tile.locator('a button')).toHaveCount(0)
  const status = (await page.getByTestId('topic-tile-status').boundingBox())!
  await page.mouse.click(status.x + 5, status.y + status.height / 2)
  await expect(page).toHaveURL(new RegExp(`/topics/${topicId}$`))
  await page.goto(`/tridy/${gradeId}`)
  await page.getByRole('link', { name: 'Výstupy RVP' }).click()
  await page.getByRole('button', { name: 'Přidat výstupy' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible()
  await page.getByLabel('Výstupy pro tenhle ročník').fill('T-6-1-01 zkušební výstup\nT-6-1-02 druhý zkušební výstup')
  await page.getByRole('button', { name: 'Přidat výstupy' }).click()
  await expect(page.getByTestId('outcome')).toHaveCount(2)
  await expect(page.getByTestId('outcomes-summary')).toHaveAttribute('data-empty', '2')

  await page.getByRole('button', { name: 'Přiřadit témata k výstupu T-6-1-01' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Zlomky' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('outcomes-summary')).toHaveAttribute('data-empty', '1')
  await page.getByRole('checkbox', { name: 'Jen výstupy bez otázky' }).click()
  await expect(page.getByTestId('outcome')).toHaveCount(1)

  await page.goto(`/topics/${topicId}`)
  await expect(page.getByTestId('topic-outcomes')).toContainText('T-6-1-01')
})
