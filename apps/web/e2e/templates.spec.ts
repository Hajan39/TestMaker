import { expect, test } from '@playwright/test'

/**
 * Template previews are drawn into a canvas with pdf.js: a PDF in an iframe
 * shows nothing in Chrome on Android, and Safari never reported its load, so
 * the placeholder stayed on top of the finished preview.
 */
test.describe('template previews', () => {
  test('each preview draws the real page and the placeholder goes away', async ({ page }) => {
    await page.goto('/templates')

    const previews = page.getByRole('img', { name: 'Náhled šablony' })
    expect(await previews.count()).toBeGreaterThanOrEqual(3)

    const first = previews.first()
    await expect(first).toHaveAttribute('data-state', 'ready', { timeout: 30_000 })
    // Its placeholder is gone (previews further down wait until scrolled to).
    await expect(first.locator('..').getByText('Připravuji náhled šablony…')).toHaveCount(0)

    // Not an empty canvas: some pixels carry ink (title, lines of the header).
    const inked = await first.evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let dark = 0
      for (let i = 0; i < data.length; i += 4) if (data[i]! < 128 && data[i + 3]! > 0) dark += 1
      return { width: canvas.width, dark }
    })
    expect(inked.width).toBeGreaterThan(100)
    expect(inked.dark).toBeGreaterThan(200)
  })

  test('previews further down are drawn once scrolled to', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/templates')
    const last = page.getByRole('img', { name: 'Náhled šablony' }).last()
    await last.scrollIntoViewIfNeeded()
    await expect(last).toHaveAttribute('data-state', 'ready', { timeout: 30_000 })
  })
})
