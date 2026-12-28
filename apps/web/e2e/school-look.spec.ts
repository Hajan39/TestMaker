import { expect, test, type Page } from '@playwright/test'

/** The school's colours and logo: Správa → Vzhled, the templates in them, the bar and the paper. */

const reset = (page: Page) => page.request.put('/api/sprava/vzhled', { data: { look: null } })

test.beforeEach(async ({ page }) => {
  expect((await reset(page)).status()).toBe(200)
})
// Other specs count on the plain bar and the usual templates.
test.afterEach(async ({ page }) => {
  expect((await reset(page)).status()).toBe(200)
})

async function logo(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 176
    canvas.height = 157
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ed942e'
    context.fillRect(10, 10, 156, 137)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  return Buffer.from(base64, 'base64')
}

async function openLook(page: Page) {
  await page.goto('/sprava?karta=vzhled')
  await expect(page.getByTestId('school-look-status')).toBeVisible()
}

test('a manager sets colours and a logo, sees them on paper and finds them in a new test', async ({ page }) => {
  // The way in is on the templates page as long as there is no look.
  await page.goto('/templates')
  await expect(page.getByRole('heading', { name: 'Barvy školy' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Nastavit vzhled školy' }).click()
  await expect(page.getByTestId('school-look-status')).toHaveAttribute('data-set', 'false')

  // A half-written colour is refused with advice and nothing is saved.
  const brand = page.getByLabel('Hlavní barva', { exact: true })
  await brand.fill('#0160')
  await page.getByRole('button', { name: 'Uložit', exact: true }).click()
  await expect(page.getByTestId('look-error-brand')).toBeVisible()

  await brand.fill('#01608e')
  await expect(page.getByTestId('look-error-brand')).toHaveCount(0)
  await page.getByLabel('Doplňková barva', { exact: true }).fill('#ed942e')
  await page.getByRole('button', { name: 'Vložit logo' }).click()
  await page.getByLabel('Soubor s obrázkem').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await logo(page) })
  await page.getByRole('button', { name: 'Použít obrázek' }).click()

  // The paper follows the form before anything is saved.
  const preview = page.getByTestId('school-look-preview')
  await expect(preview.getByRole('heading', { name: 'Opakování' })).toHaveCSS('color', 'rgb(1, 96, 142)')
  await expect(preview.locator('[data-slot="paper-logo"]')).toBeVisible()
  // Enter in a field saves too; the button lies under the badge of the development server here.
  await brand.press('Enter')
  await expect(page.getByTestId('toast-look-saved')).toBeVisible()
  await expect(page.getByTestId('school-look-status')).toHaveAttribute('data-set', 'true')

  await page.reload()
  await expect(brand).toHaveValue('#01608e')
  // The logo in the bar, on every page.
  const mark = page.getByRole('banner').getByRole('img', { name: 'Vývoj' })
  await expect(mark).toBeVisible()
  expect(await mark.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(176)

  await page.goto('/templates')
  await expect(page.getByRole('heading', { name: 'Barvy školy' })).toHaveCount(2)
  await expect(page.getByRole('link', { name: 'Nastavit vzhled školy' })).toHaveCount(0)

  await page.goto('/tests/new')
  await page.getByRole('button', { name: 'Nastavení testu' }).click()
  await page.getByRole('dialog', { name: 'Nastavení testu' }).getByRole('button', { name: 'Barvy školy' }).click()
  await page.keyboard.press('Escape')
  const paper = page.locator('[data-slot="paper-header"]').first()
  await expect(paper.locator('[data-slot="paper-logo"]')).toBeVisible()
  await expect(paper.getByRole('heading')).toHaveCSS('color', 'rgb(1, 96, 142)')
})

test('a pale colour gets a note and removing the look asks first', async ({ page }) => {
  await page.request.put('/api/sprava/vzhled', { data: { look: { brand: '#ffe600', accent: '#ed942e', logo: null } } })
  await openLook(page)
  await expect(page.getByTestId('look-darkened')).toBeVisible()

  await page.getByRole('button', { name: 'Zrušit barvy školy' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zrušit barvy školy' }).click()
  await expect(page.getByTestId('school-look-status')).toHaveAttribute('data-set', 'false')
  await expect(page.getByTestId('look-darkened')).toHaveCount(0)
})

for (const width of [390, 820]) {
  test(`fits the screen at ${width} px with a logo`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    const stored = await page.request.post('/api/assets', { data: await logo(page), headers: { 'content-type': 'image/png' } })
    const { id } = (await stored.json()) as { id: string }
    await page.request.put('/api/sprava/vzhled', {
      data: { look: { brand: '#01608e', accent: '#ed942e', logo: { assetId: id, ratio: 1.12 } } },
    })
    await openLook(page)
    // On a tablet the bar has no room to spare, so the logo steps aside there.
    await expect(page.getByRole('banner').getByRole('img', { name: 'Vývoj' })).toBeVisible({ visible: width < 640 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBe(0)
  })
}
