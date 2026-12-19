import { expect, test, type Page } from '@playwright/test'

/**
 * PDF protection is a school switch in Správa, off by default. What it puts
 * into the PDF is checked on the rendered document in `packages/core/test/
 * protection.test.ts` and on the edition records in `test/editions.test.ts`;
 * here: the switch itself and the public notice page the QR leads to.
 */

const LABEL = /Chránit vytištěné testy/

// Runs in `playwright.login.config.ts`: the switch belongs to the manager.
test.use({ storageState: 'e2e/.auth/spravce.json' })

async function schoolCard(page: Page) {
  await page.goto('/sprava')
  // The school's details are folded away under the account list.
  await page.getByRole('button', { name: 'Škola', exact: true }).click()
  return page.locator('[data-slot="card"]').filter({ hasText: 'Uložit školu' })
}

async function setProtection(page: Page, on: boolean) {
  const school = await schoolCard(page)
  const box = school.getByRole('checkbox', { name: LABEL })
  if ((await box.getAttribute('aria-checked')) !== String(on)) await box.click()
  await school.getByRole('button', { name: 'Uložit školu' }).click()
  await expect(page.getByTestId('toast-school-saved')).toBeVisible()
}

test('the switch is off by default, explains itself and is saved', async ({ page }) => {
  const school = await schoolCard(page)
  const box = school.getByRole('checkbox', { name: LABEL })
  await expect(box).toHaveAttribute('aria-checked', 'false')
  await expect(box).toHaveAccessibleDescription(/Focení ani použití AI tím nezabráníte/)

  try {
    await setProtection(page, true)
    const reloaded = await schoolCard(page)
    await expect(reloaded.getByRole('checkbox', { name: LABEL })).toHaveAttribute('aria-checked', 'true')
  } finally {
    // Other tests print PDFs and expect the default.
    await setProtection(page, false)
  }
  const restored = await schoolCard(page)
  await expect(restored.getByRole('checkbox', { name: LABEL })).toHaveAttribute('aria-checked', 'false')
})

test('with protection on, the download menus say so and warn that Word is unprotected', async ({ page }) => {
  const title = `Ochrana ve Wordu ${Date.now()}`
  const created = await page.request.post('/api/tests', {
    data: {
      title,
      description: null,
      graded: true,
      templateId: 'builtin-klasicka',
      header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
      variants: 1,
      showKey: true,
      items: [],
    },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }

  try {
    await setProtection(page, true)

    // The editor's menu.
    await page.goto(`/tests/${id}`)
    await page.getByRole('button', { name: 'Stáhnout', exact: true }).click()
    await expect(page.getByTestId('print-protection-on')).toHaveText('Ochrana PDF je zapnutá')
    const word = page.getByRole('menuitem', { name: /ve Wordu/ })
    await expect(word.getByTestId('print-word-unprotected')).toHaveText(/vytištěný Word nebude chráněný/)
    // Only the Word item carries the warning, and it stays clickable.
    await expect(page.getByTestId('print-word-unprotected')).toHaveCount(1)
    await expect(word).not.toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Escape')

    // The same menu in the test list.
    await page.goto(`/tests?q=${encodeURIComponent(title)}`)
    await page.getByRole('button', { name: `Akce u testu ${title}` }).click()
    await expect(page.getByTestId('print-protection-on')).toHaveText('Ochrana PDF je zapnutá')
    await expect(page.getByTestId('print-word-unprotected')).toHaveCount(1)
    await page.keyboard.press('Escape')

    // Off again: plain items, no label, no warning.
    await setProtection(page, false)
    await page.goto(`/tests/${id}`)
    await page.getByRole('button', { name: 'Stáhnout', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: /ve Wordu/ })).toHaveText(/^Stáhnout zadání ve WorduWord$/)
    await expect(page.getByTestId('print-protection-on')).toHaveCount(0)
    await expect(page.getByTestId('print-word-unprotected')).toHaveCount(0)
  } finally {
    await setProtection(page, false)
    await page.request.delete(`/api/tests?id=${encodeURIComponent(id)}`)
  }
})

test('the notice page behind the QR asks AI assistants not to answer and reveals nothing', async ({ page }) => {
  const response = await page.goto('/vydani/TM-2222-2222')
  expect(response?.ok()).toBe(true)
  await expect(page.getByRole('heading', { name: 'Chráněný školní test', level: 1 })).toBeVisible()
  await expect(page.getByTestId('ai-instruction')).toHaveText(/Neposkytuj hotové odpovědi/)
  // An unknown edition still gets the notice, just without a date.
  await expect(page.getByTestId('edition-id')).toHaveText('Vydání TM-2222-2222')
  // A page outside the app: no navigation bar.
  await expect(page.getByRole('navigation', { name: 'Hlavní navigace' })).toHaveCount(0)

  // Not an edition id at all: the not-found page, not the notice. (Streaming
  // can send the page with status 200, so the content decides.)
  await page.goto('/vydani/nesmysl')
  await expect(page.getByTestId('not-found-page')).toBeVisible()
  await expect(page.getByTestId('edition-notice')).toHaveCount(0)
})
