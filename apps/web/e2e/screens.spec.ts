import { expect, test, type Page } from '@playwright/test'
import { testGradeQuery, testTopicPath } from './fixtures'

/**
 * Takes screenshots of the main screens into `e2e/screenshots` so the look,
 * which neither the code nor the HTML reveals, can be judged. Not part of a normal run.
 *
 * A screenshot asserts nothing by itself, so each screen is also checked to
 * have actually rendered: an empty or broken page would otherwise end up as a
 * nicely named picture of nothing.
 */
test.describe('screenshots', () => {
  test.skip(!process.env.SCREENSHOTS, 'runs only with the SCREENSHOTS variable')

  const screens = [
    { path: () => '/', name: 'prehled' },
    { path: () => '/rocniky', name: 'knihovna' },
    { path: (page: Page) => testGradeQuery(page.request), name: 'rocnik' },
    { path: (page: Page) => testTopicPath(page.request), name: 'tema' },
    { path: () => '/import', name: 'import' },
    { path: () => '/generovani', name: 'generovani' },
    { path: () => '/tests', name: 'testy' },
    { path: () => '/tests/new', name: 'skladani-testu' },
    { path: () => '/listy', name: 'listy' },
    { path: () => '/listy/new', name: 'novy-list' },
    { path: () => '/listy/e2e-pracovni-list', name: 'list' },
    { path: () => '/hlavolamy', name: 'hlavolamy' },
    { path: () => '/templates', name: 'sablony' },
    { path: () => '/sprava', name: 'sprava' },
    { path: () => '/zaloha', name: 'zaloha' },
  ]
  // Every screen on a desktop in both themes, plus a phone in the light theme.
  const variants = [
    { width: 1440, theme: 'light' as const },
    { width: 1440, theme: 'dark' as const },
    { width: 390, theme: 'light' as const },
  ]
  const shots = screens.flatMap((screen) => variants.map((variant) => ({ ...screen, ...variant })))

  for (const shot of shots) {
    const file = `${shot.name}-${shot.theme}-${shot.width}`
    test(`screenshot: ${file}`, async ({ page }) => {
      // The theme follows the system unless the teacher picked one, so emulating it is enough.
      await page.emulateMedia({ colorScheme: shot.theme })
      await page.setViewportSize({ width: shot.width, height: 900 })
      const response = await page.goto(await shot.path(page))
      expect(response?.ok(), `${file}: page did not load`).toBe(true)
      await page.waitForLoadState('networkidle')

      // The page must have content — otherwise the screenshot would be a nicely
      // named picture of nothing. (`nextjs-portal` is useless for this: the dev
      // overlay stays in the DOM even when everything is fine.)
      await expect(page.locator('main')).toBeVisible()
      const text = (await page.locator('main').innerText()).trim()
      expect(text.length, `${file}: screen is empty`).toBeGreaterThan(20)

      await page.screenshot({ path: `e2e/screenshots/${file}.png`, fullPage: true })
    })
  }

  /**
   * The everyday path a teacher takes: class → topic → pick questions → build
   * the test → turn on variant B → check both → save → print. Screenshots of
   * every step land in `e2e/screenshots/scenar-*` and each click is counted,
   * so a layout change can be judged by the steps it saves, not by taste.
   */
  for (const width of [1440, 390]) {
    test(`scenario: teacher prepares a test (${width})`, async ({ page, request }) => {
      const shot = (name: string) => page.screenshot({ path: `e2e/screenshots/scenar-${width}-${name}.png`, fullPage: true })
      let clicks = 0
      const click = async (target: ReturnType<Page['getByRole']>) => {
        clicks += 1
        await target.click()
      }
      const topicPath = await testTopicPath(request)
      await page.setViewportSize({ width, height: 900 })

      // 1. Open the class — from home, as the teacher does every morning.
      await page.goto('/rocniky')
      await page.waitForLoadState('networkidle')
      await shot('1-domu')
      await click(page.getByRole('link', { name: /E2E ročník/ }).first())
      await expect(page).toHaveURL(/\/tridy\//, { timeout: 30_000 })
      await shot('2-trida')

      // 2. Choose the topic.
      await click(page.getByRole('link', { name: /Zkušební téma/ }).first())
      await expect(page).toHaveURL(new RegExp(topicPath), { timeout: 30_000 })
      await shot('3-tema')

      // 3. Pick questions from the topic into the cart.
      const pick = page.getByRole('checkbox', { name: 'Vybrat do testu' })
      // Questions load after the page — counting before they arrive would pick none.
      await expect(pick.first()).toBeVisible()
      const pickCount = await pick.count()
      for (let index = 0; index < pickCount; index += 1) await click(pick.nth(index))

      // 4. Build the test.
      await click(page.getByRole('button', { name: 'Vytvořit test' }))
      // The first editor visit compiles the route in the dev server — give it time.
      await expect(page).toHaveURL(/\/tests\/[^/]+/, { timeout: 30_000 })
      await expect(page.getByRole('textbox', { name: 'Název testu' })).toBeVisible({ timeout: 30_000 })
      // Top up from other topics so the page holds a realistic 10–15 questions.
      if (width < 1024) await click(page.getByRole('tab', { name: 'Banka' }))
      const grade = page.getByRole('combobox', { name: 'Ročník' })
      await click(grade)
      await click(page.getByRole('option', { name: 'Všechny ročníky' }))
      const topicBoxes = page.getByRole('checkbox', { name: /^Vybrat všechny otázky tématu/ })
      for (let index = 0; index < (await topicBoxes.count()); index += 1) {
        if ((await page.getByTestId('question-used-count').count()) >= 12) break
        if ((await topicBoxes.nth(index).getAttribute('data-state')) === 'unchecked') await click(topicBoxes.nth(index))
      }
      await shot('4-editor-banka')
      if (width < 1024) await click(page.getByRole('tab', { name: /Stránka|Test/ }))
      await shot('5-editor-stranka')

      // 5. Turn on variant B.
      await click(page.getByRole('button', { name: 'Nastavení testu' }))
      const settings = page.getByRole('dialog', { name: 'Nastavení testu' })
      await shot('6-nastaveni')
      await click(settings.getByRole('combobox', { name: 'Varianty' }))
      await click(page.getByRole('option', { name: 'A i B' }))
      clicks += 1
      await page.keyboard.press('Escape')

      // 6. Save, then check both variants (B exists only after the first save).
      await click(page.getByRole('button', { name: 'Uložit', exact: true }))
      await expect(page.getByTestId('toast-saved')).toBeVisible()
      await shot('7-varianta-a')
      await click(page.getByRole('tab', { name: 'Varianta B' }))
      await expect(page.getByRole('tab', { name: 'Varianta B' })).toHaveAttribute('aria-selected', 'true')
      await shot('8-varianta-b')

      // 7. Print — the menu is opened, the PDF itself is covered by print.spec.
      await click(page.getByRole('button', { name: 'Stáhnout', exact: true }))
      await expect(page.getByRole('menuitem', { name: /Stáhnout zadání pro žáky, varianta B/ })).toBeVisible()
      await shot('9-tisk')
      await page.keyboard.press('Escape')

      test.info().annotations.push({ type: 'clicks', description: String(clicks) })
      console.log(`scenario ${width}: ${clicks} clicks`)
    })
  }
})
