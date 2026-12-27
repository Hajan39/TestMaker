import { expect, test, type Page } from '@playwright/test'

/**
 * The overview page with the assistant. The model is never called: both of
 * the assistant's endpoints are answered in the browser, so the tests check
 * what the teacher sees and what is sent.
 */

const SETTINGS = { count: 3, difficulty: 'mix', types: [], focus: 'dravci', variants: 1, likeTestId: null }
const TOPIC = { id: 'tema-ptaci', label: 'PŘÍRODOPIS · 7. ročník · Ptáci', available: 9, hasText: true }
const answer = (fields: object) => ({
  status: 'ok',
  settings: SETTINGS,
  likeTest: null,
  place: null,
  topics: [TOPIC],
  choose: false,
  newTopic: null,
  grades: [{ id: 'rocnik-7', label: 'PŘÍRODOPIS · 7. ročník' }],
  ...fields,
})

/** Answers both endpoints and records what was sent to them. */
async function stub(page: Page, read: object, make: { events?: object[]; status?: number; body?: object } = {}) {
  const sent = { read: [] as unknown[], make: [] as Record<string, unknown>[] }
  await page.route('**/api/asistent/zadani', async (route) => {
    sent.read.push(route.request().postDataJSON())
    await route.fulfill({ json: read })
  })
  await page.route('**/api/asistent/test', async (route) => {
    sent.make.push(route.request().postDataJSON())
    if (make.status) return route.fulfill({ status: make.status, json: make.body })
    const events = make.events ?? [{ type: 'start' }, { type: 'done', testId: 'e2e-test', count: 3, requested: 3, written: 0 }]
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: events.map((event) => JSON.stringify(event)).join('\n'),
    })
  })
  return sent
}

const field = (page: Page) => page.getByRole('textbox', { name: 'Zadání testu' })
const submit = (page: Page) => page.getByRole('button', { name: 'Vytvořit test' })

async function open(page: Page) {
  await page.goto('/')
  // Typing before the scripts arrive is covered elsewhere; here the form must be alive.
  await page.waitForLoadState('networkidle')
}

test('is the home page, shows own work and leads to the tests', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('link', { name: 'Přehled', exact: true })).toHaveAttribute('aria-current', 'page')
  for (const id of ['tests', 'tests-recent', 'edited-recent', 'questions']) {
    await expect(page.getByTestId(`stat-${id}`)).toHaveText(/\d+/)
  }
  await page.getByRole('link', { name: 'Všechny testy' }).click()
  await expect(page).toHaveURL('/tests')
})

test('old library links still work', async ({ page }) => {
  await page.goto('/?vse=1')
  await expect(page).toHaveURL('/rocniky')
})

test('an example only fills the field in', async ({ page }) => {
  const sent = await stub(page, answer({}))
  await open(page)
  await page.getByTestId('assistant-examples').getByRole('button').first().click()
  await expect(field(page)).toHaveValue(/Vytvoř test/)
  await expect(field(page)).toBeFocused()
  expect(sent.read).toHaveLength(0)
})

test('from a sentence to the editor, by keyboard and only once', async ({ page }) => {
  const sent = await stub(page, answer({}))
  await open(page)
  await field(page).fill('Vytvoř test se třemi otázkami na ptáky.')
  await field(page).press('Control+Enter')
  await field(page).press('Control+Enter')
  await expect(page).toHaveURL('/tests/e2e-test')
  expect(sent.read).toEqual([{ text: 'Vytvoř test se třemi otázkami na ptáky.' }])
  expect(sent.make).toHaveLength(1)
  expect(sent.make[0]).toMatchObject({ topicIds: [TOPIC.id], newTopic: null, writeText: false, settings: SETTINGS })
})

test('several matching topics: the teacher picks one', async ({ page }) => {
  const second = { ...TOPIC, id: 'tema-voda', label: 'PŘÍRODOPIS · 7. ročník · Ptáci u vody' }
  const sent = await stub(page, answer({ choose: true, topics: [TOPIC, second], newTopic: { name: 'Ptáci', gradeId: null } }))
  await open(page)
  await field(page).fill('test na ptáky')
  await submit(page).click()
  await page.getByTestId('assistant-choose').getByRole('button', { name: second.label }).click()
  await expect(page).toHaveURL('/tests/e2e-test')
  expect(sent.make[0]).toMatchObject({ topicIds: [second.id] })
})

test('an unknown topic: questions are offered first and made only after the consent', async ({ page }) => {
  const sent = await stub(page, answer({ topics: [], newTopic: { name: 'Ptáci', gradeId: null } }))
  await open(page)
  await field(page).fill('test na ptáky')
  await submit(page).click()
  const offer = page.getByTestId('assistant-empty')
  const confirm = offer.getByRole('button', { name: 'Připravit otázky a test' })
  await expect(confirm).toBeDisabled()
  expect(sent.make).toHaveLength(0)

  await offer.getByRole('combobox', { name: 'Kam téma zařadit' }).click()
  await page.getByRole('option', { name: 'PŘÍRODOPIS · 7. ročník' }).click()
  await confirm.click()
  await expect(page).toHaveURL('/tests/e2e-test')
  expect(sent.make[0]).toMatchObject({ topicIds: [], newTopic: { gradeId: 'rocnik-7', name: 'Ptáci' }, writeText: true })
})

test('a similar test: from the list of recent ones, with the model test sent along', async ({ page }) => {
  const sent = await stub(page, answer({ likeTest: 'Vzor' }))
  await open(page)
  const link = page.getByTestId('recent-tests').getByRole('link', { name: /^Připravit podobný test/ }).first()
  await link.click()
  await expect(page.getByTestId('assistant-like')).toBeVisible()
  const id = new URL(page.url()).searchParams.get('vzor')
  await field(page).fill('Podobný test, ale na ptáky.')
  await submit(page).click()
  await expect(page).toHaveURL('/tests/e2e-test')
  expect(sent.read).toEqual([{ text: 'Podobný test, ale na ptáky.', likeTestId: id }])
})

test('several earlier tests fit: the picked one is sent with the same request', async ({ page }) => {
  const sent = await stub(page, { status: 'whichTest', tests: [{ id: 'a', label: 'Savci · 1' }, { id: 'b', label: 'Savci · 2' }] })
  await open(page)
  await field(page).fill('jako test o savcích')
  await submit(page).click()
  await page.getByTestId('assistant-which-test').getByRole('button', { name: 'Savci · 2' }).click()
  await expect.poll(() => sent.read.length).toBe(2)
  expect(sent.read[1]).toEqual({ text: 'jako test o savcích', likeTestId: 'b' })
})

const TEXT = 'Sokol loví za letu a kořist chytá pařáty. '.repeat(20)

test('an attached document: read, placed by the teacher, and only then saved', async ({ page }) => {
  const sent = await stub(page, answer({ topics: [], newTopic: null, place: { gradeId: 'rocnik-7', name: 'Dravci' } }))
  const stored: Record<string, unknown>[] = []
  await page.route('**/api/materials', async (route) => {
    stored.push(route.request().postDataJSON())
    await route.fulfill({ json: { imported: 1, duplicates: 0, created: [], topicIds: ['tema'], topicId: 'tema', materialIds: ['podklad'] } })
  })
  await open(page)
  await page.getByLabel('Přidat podklad').first().setInputFiles({ name: 'dravci.txt', mimeType: 'text/plain', buffer: Buffer.from(TEXT) })
  await expect(page.getByTestId('assistant-document')).toContainText('dravci.txt')
  await field(page).fill('Tři otázky z přílohy')
  await submit(page).click()

  await expect(page.getByTestId('assistant-place')).toBeVisible()
  expect(sent.read).toEqual([{ text: 'Tři otázky z přílohy', documents: [{ name: 'dravci.txt', start: TEXT.slice(0, 600) }] }])
  expect(stored).toEqual([])
  await page.getByRole('textbox', { name: 'Téma' }).fill('Dravci a sovy')
  await page.getByRole('button', { name: 'Uložit a vytvořit test' }).click()
  await expect(page).toHaveURL('/tests/e2e-test')
  expect(stored).toHaveLength(1)
  expect(stored[0]).toMatchObject({ place: { gradeId: 'rocnik-7', name: 'Dravci a sovy' }, materials: [{ fileName: 'dravci.txt' }] })
  expect(sent.make).toHaveLength(1)
  expect(sent.make[0]).toMatchObject({ topicIds: ['tema'], materialIds: ['podklad'], writeText: false })
})

test('a document that cannot be used says why and does not attach', async ({ page }) => {
  await stub(page, answer({}))
  await open(page)
  const problem = page.getByTestId('assistant-document-problem')
  const pick = (name: string, content: string | Buffer) =>
    page.getByLabel('Přidat podklad').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) })
  for (const [name, content, reason] of [
    ['hra.exe', 'MZ', 'neumím'],
    ['prazdny.txt', 'Nic.', 'není skoro žádný text'],
    ['prejmenovany.docx', '%PDF-1.7', 'neodpovídá příponě'],
    ['poskozeny.pdf', '%PDF-1.7 konec', 'poškozený'],
  ] as const) {
    await pick(name, content)
    await expect(problem).toContainText(name)
    await expect(problem).toContainText(reason)
  }
  await expect(page.getByTestId('assistant-document')).toHaveCount(0)
})

test('an unclear request says what to add', async ({ page }) => {
  await stub(page, { status: 'unclear' })
  await open(page)
  await field(page).fill('ahoj')
  await submit(page).click()
  await expect(page.getByTestId('assistant-unclear')).toBeVisible()
  await field(page).fill('test na ptáky')
  await expect(page.getByTestId('assistant-unclear')).toHaveCount(0)
})

test('an error keeps the text and a retry continues the same test', async ({ page }) => {
  const sent = await stub(page, answer({}), { events: [{ type: 'start' }, { type: 'error', message: 'Denní limit AI je vyčerpaný.' }] })
  await open(page)
  await field(page).fill('test na ptáky')
  await submit(page).click()
  await expect(page.getByTestId('assistant-error')).toHaveText('Denní limit AI je vyčerpaný.')
  await expect(field(page)).toHaveValue('test na ptáky')

  await submit(page).click()
  await expect.poll(() => sent.make.length).toBe(2)
  expect(sent.make[1]!.createKey).toBe(sent.make[0]!.createKey)

  await expect(submit(page)).toBeEnabled()
  await field(page).fill('test na savce')
  await submit(page).click()
  await expect.poll(() => sent.make.length).toBe(3)
  expect(sent.make[2]!.createKey).not.toBe(sent.make[0]!.createKey)
})

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stub(page, answer({ topics: [], newTopic: { name: 'Ptáci', gradeId: 'rocnik-7' } }))
  await open(page)
  // The examples wrap instead of running out of the screen.
  for (const example of await page.getByTestId('assistant-examples').getByRole('button').all()) {
    const box = (await example.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(390)
  }
  await field(page).fill('test na ptáky')
  await submit(page).click()
  await expect(page.getByTestId('assistant-empty')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
})
