import { expect, test, type Page } from '@playwright/test'

/**
 * The paper for pupils must not hand the solutions out.
 *
 * "Přiložit klíč" used to be on by default for a test and the builder's print
 * button attached the key based on it, while the button of the same name in the
 * test list never attached it. Now the files are named after who they are for —
 * "zadání pro žáky" and "vyplněná pro mě" — and they must behave the same in
 * both places. The app only downloads; there is no separate print action.
 *
 * What the server actually sent is told by the file name in the
 * `content-disposition` header (see `src/app/api/tests/[id]/pdf/route.ts`): the
 * filled-in copy gets "vyplněná" in the name.
 */

const TITLE = 'Zkouška tisku klíče'

/** File name from the `content-disposition` header in the form `filename*=UTF-8''…`. */
function fileName(header: string | undefined): string {
  const match = /filename\*=UTF-8''([^;]+)/i.exec(header ?? '')
  expect(match, `content-disposition header carries no file name: ${header}`).not.toBeNull()
  return decodeURIComponent(match![1]!)
}

/** Clicks a menu item and returns the file name the server sent. */
async function fileNameAfterClick(page: Page, testId: string, item: string, format: 'pdf' | 'docx' = 'pdf'): Promise<string> {
  const response = page.waitForResponse(
    (candidate) => candidate.url().includes(`/api/tests/${testId}/${format}`),
    { timeout: 30_000 },
  )
  await page.getByRole('menuitem', { name: item }).click()
  return fileName((await response).headers()['content-disposition'])
}

test.describe('downloading the assignment and the key', () => {
  let testId: string

  test.beforeEach(async ({ page }) => {
    const created = await page.request.post('/api/tests', {
      data: {
        title: TITLE,
        description: null,
        graded: true,
        templateId: 'builtin-klasicka',
        header: { school: '', subject: '', className: '', teacher: '', date: '', note: '' },
        variants: 1,
        items: [{ kind: 'heading', questionId: null, text: 'Část A', pointsOverride: null }],
      },
    })
    expect(created.ok(), 'failed to create the test fixture').toBe(true)
    testId = ((await created.json()) as { id: string }).id
  })

  test.afterEach(async ({ page }) => {
    await page.request.delete(`/api/tests?id=${encodeURIComponent(testId)}`)
  })

  test('builder: the assignment has no key, the teacher copy is filled in', async ({ page }) => {
    await page.goto(`/tests/${testId}`)

    await page.getByRole('button', { name: 'Stáhnout', exact: true }).click()
    // Download only: two PDFs and the Word file, no separate print items.
    // Each item names its file type; no protection warning while the school has it off.
    await expect(page.getByRole('menuitem', { name: /^Stáhnout/ })).toHaveText([
      /^Stáhnout zadání pro žákyPDF$/,
      /^Stáhnout vyplněnou pro měPDF$/,
      /^Stáhnout zadání ve WorduWord$/,
    ])
    await expect(page.getByTestId('print-word-unprotected')).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: /Vytisknout/ })).toHaveCount(0)
    const assignment = await fileNameAfterClick(page, testId, 'Stáhnout zadání pro žáky')
    expect(assignment).toBe(`${TITLE} A.pdf`)

    await page.getByRole('button', { name: 'Stáhnout', exact: true }).click()
    const key = await fileNameAfterClick(page, testId, 'Stáhnout vyplněnou pro mě')
    expect(key).toBe(`${TITLE} A vyplněná.pdf`)
  })

  test('builder: the assignment can be downloaded as a Word document', async ({ page }) => {
    await page.goto(`/tests/${testId}`)

    await page.getByRole('button', { name: 'Stáhnout', exact: true }).click()
    const download = page.waitForEvent('download')
    const name = await fileNameAfterClick(page, testId, 'Stáhnout zadání ve Wordu', 'docx')
    expect(name).toBe(`${TITLE} A.docx`)
    // The browser saves it under that name — a `.docx`, not the PDF fallback name.
    // WebKit hands the name out decomposed, the way macOS stores file names.
    expect((await download).suggestedFilename().normalize('NFC')).toBe(`${TITLE} A.docx`)
  })

  test('test list: the same actions give the same result', async ({ page }) => {
    await page.goto('/tests')
    const row = page.getByRole('row').filter({ hasText: TITLE })
    await expect(row).toHaveCount(1)

    await row.getByRole('button', { name: 'Akce' }).click()
    const assignment = await fileNameAfterClick(page, testId, 'Stáhnout zadání pro žáky')
    expect(assignment).toBe(`${TITLE} A.pdf`)

    // The menu closes after the click and a spinner shows in place of the button for a while.
    await expect(row.getByRole('button', { name: 'Akce' })).toBeVisible({ timeout: 30_000 })
    await row.getByRole('button', { name: 'Akce' }).click()
    const key = await fileNameAfterClick(page, testId, 'Stáhnout vyplněnou pro mě')
    expect(key).toBe(`${TITLE} A vyplněná.pdf`)
  })

  test('builder: unsaved changes are saved before the download, and an unsavable test is not rendered', async ({ page }) => {
    await page.goto(`/tests/${testId}`)
    let pdfRequested = false
    page.on('request', (request) => {
      if (request.url().includes(`/api/tests/${testId}/pdf`)) pdfRequested = true
    })

    // An empty title cannot be saved — so nothing may render from the stale saved state.
    const title = page.getByLabel('Název testu')
    await title.fill('')
    await page.getByRole('button', { name: 'Stáhnout', exact: true }).click()
    await expect(page.getByTestId('print-save-first')).toBeVisible()
    await page.getByRole('menuitem', { name: 'Stáhnout zadání pro žáky' }).click()
    await expect(title).toHaveAttribute('aria-invalid', 'true')
    expect(pdfRequested).toBe(false)
  })
})
