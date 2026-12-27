import { expect, test, type Page } from '@playwright/test'

/**
 * On a slow connection the page is visible and can be typed into before its
 * scripts arrive. What was typed by then must count once they do.
 */

/** Opens a page whose scripts wait until the returned function lets them go. */
async function openWithoutScripts(page: Page, path: string): Promise<() => void> {
  let release = () => {}
  const arrived = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await arrived
    await route.continue()
  })
  await page.goto(path, { waitUntil: 'commit' })
  return release
}

test('a search typed before the scripts arrive is kept and searched', async ({ page }) => {
  const release = await openWithoutScripts(page, '/rocniky')
  const search = page.getByPlaceholder('Hledat v celé knihovně…')
  await expect(search).toBeVisible()
  await search.pressSequentially('Mollusca')
  release()

  const result = page.getByRole('button', { name: /Měkkýši/i }).first()
  await expect(result).toBeVisible({ timeout: 20_000 })
  await expect(search).toHaveValue('Mollusca')
})

test('a search typed while the page is coming alive loses no letter', async ({ page }) => {
  const release = await openWithoutScripts(page, '/rocniky')
  const search = page.getByPlaceholder('Hledat v celé knihovně…')
  await expect(search).toBeVisible()
  // The scripts arrive somewhere in the middle of the typing.
  const typing = search.pressSequentially('6.22 Měkkýši (Mollusca)', { delay: 100 })
  release()
  await typing
  await expect(search).toHaveValue('6.22 Měkkýši (Mollusca)')
  await expect(page.getByRole('button', { name: /Měkkýši/i }).first()).toBeVisible({ timeout: 20_000 })
})

test('edits made on the paper before the scripts arrive are saved', async ({ page }) => {
  const created = await page.request.post('/api/tests', {
    data: {
      title: `Pomalý start ${Date.now()}`,
      kind: 'pracovni_list',
      templateId: 'builtin-pracovni-list',
      header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
      items: [
        { kind: 'heading', text: 'Savci' },
        { kind: 'text', text: 'Velryba je savec.', content: { variant: 'text' } },
      ],
    },
  })
  expect(created.ok(), await created.text()).toBe(true)
  const { id } = (await created.json()) as { id: string }

  try {
    const release = await openWithoutScripts(page, `/listy/${id}`)
    const heading = page.getByRole('textbox', { name: 'Nadpis části', exact: true })
    const text = page.getByRole('textbox', { name: 'Krátký text' })
    await expect(heading).toBeVisible()
    await heading.press('End')
    await heading.pressSequentially(' a ptáci')
    await text.press('End')
    await text.pressSequentially(' Kos je pták.')
    release()

    // The page takes both edits over as unsaved changes and saves them.
    await expect(page.getByTestId('save-state')).toHaveText('Neuložené změny', { timeout: 20_000 })
    await expect(heading).toHaveValue('Savci a ptáci')
    await expect(text).toHaveValue('Velryba je savec. Kos je pták.')
    const [saved] = await Promise.all([
      page.waitForResponse((response) => response.url().includes('/api/tests') && response.request().method() !== 'GET'),
      page.getByRole('button', { name: 'Uložit', exact: true }).click(),
    ])
    expect(saved.ok()).toBe(true)
    await page.unroute(/\/_next\/static\/.*\.js/)
    await page.reload()
    await expect(heading).toHaveValue('Savci a ptáci')
    await expect(text).toHaveValue('Velryba je savec. Kos je pták.')
  } finally {
    await page.request.delete(`/api/tests?id=${encodeURIComponent(id)}`)
  }
})
