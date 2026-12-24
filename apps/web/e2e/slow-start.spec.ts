import { expect, test } from '@playwright/test'

/**
 * On a slow connection the page is visible and can be typed into before its
 * scripts arrive. What was typed by then must count once they do.
 */
test('a search typed before the scripts arrive is kept and searched', async ({ page }) => {
  let release = () => {}
  const arrived = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await arrived
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'commit' })
  const search = page.getByPlaceholder('Hledat v celé knihovně…')
  await expect(search).toBeVisible()
  await search.pressSequentially('Mollusca')
  release()

  const result = page.getByRole('button', { name: /Měkkýši/i }).first()
  await expect(result).toBeVisible({ timeout: 20_000 })
  await expect(search).toHaveValue('Mollusca')
})
