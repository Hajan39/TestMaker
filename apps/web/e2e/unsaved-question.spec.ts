import { expect, test } from '@playwright/test'
import { testTopicPath } from './fixtures'

test('a question being written survives turning a tablet and a look at the grades', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  await page.goto(await testTopicPath(page.request))
  await page.getByRole('button', { name: 'Nová otázka' }).click()
  const prompt = page.getByTestId('new-question-form').getByLabel('Zadání')
  await prompt.fill('Rozepsaná otázka')

  await page.setViewportSize({ width: 820, height: 1180 })
  await expect(page.getByRole('tab', { name: 'Předměty a ročníky' })).toBeVisible()
  await expect(prompt).toHaveValue('Rozepsaná otázka')

  await page.getByRole('tab', { name: 'Předměty a ročníky' }).click()
  await expect(page.getByRole('link', { name: '6. ročník' }).first()).toBeVisible()
  await expect(prompt).toBeHidden()
  await page.getByRole('tab', { name: 'Obsah tématu' }).click()
  await expect(prompt).toBeVisible()
  await expect(prompt).toHaveValue('Rozepsaná otázka')

  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(page.getByRole('tab', { name: 'Obsah tématu' })).toBeHidden()
  await expect(prompt).toHaveValue('Rozepsaná otázka')
})
